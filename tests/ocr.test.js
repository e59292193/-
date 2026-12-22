/* 运行：node tests/ocr.test.js —— 校验货单文字解析（供应商 / 日期 / 金额 / 货品 / 付款状态），不联网 */
'use strict';

const assert = require('assert');
const O = require('../assets/js/ocr.js');

const TODAY = '2026-12-22';
let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    console.error('  ✗ ' + name);
    throw err;
  }
}
function parse(text, suppliers) {
  return O.parseReceiptText(text, { today: TODAY, suppliers: suppliers || [] });
}

console.log('货单照片识别 · 文字解析');

test('典型送货单：店名、日期、合计金额、货品明细都认出来', () => {
  const r = parse(`鲜丰蔬菜批发部
送货单
客户：幸福饭店
日期：2026-12-21
序号 品名 数量 单价 金额
1 大米 10袋 50 500.00
2 食用油 4桶 60 240.00
合计金额（大写）：柒佰肆拾元整
¥740.00
电话：13800138000`);
  assert.strictEqual(r.supplier, '鲜丰蔬菜批发部');
  assert.strictEqual(r.date, '2026-12-21');
  assert.strictEqual(r.amount, 740);
  assert.strictEqual(r.paid, false);
  assert.strictEqual(r.payDate, '');
  assert.strictEqual(r.note, '大米 10袋、食用油 4桶');
  assert.deepStrictEqual(r.items, [
    { name: '大米', qty: 10, unit: '袋', price: 50 },
    { name: '食用油', qty: 4, unit: '桶', price: 60 }
  ]);
});

test('OCR 在字和数字之间插空格、中文年月日也能认；写着“已结清”算已付款', () => {
  const r = parse(`鑫源粮油商行 销货清单
开单日期 2026 年 12 月 20 日
品名 数量 单价 金额
东北大米 20 袋 48 960
花生油 6 桶 65 390
合 计 1350 元
已结清`);
  assert.strictEqual(r.supplier, '鑫源粮油商行');
  assert.strictEqual(r.date, '2026-12-20');
  assert.strictEqual(r.amount, 1350);
  assert.strictEqual(r.note, '东北大米 20袋、花生油 6桶');
  assert.deepStrictEqual(r.items, [
    { name: '东北大米', qty: 20, unit: '袋', price: 48 },
    { name: '花生油', qty: 6, unit: '桶', price: 65 }
  ]);
  assert.strictEqual(r.paid, true);
  assert.strictEqual(r.payDate, TODAY);
});

test('合计、优惠、实付都有时，取最后的实付金额；日期斜杠格式', () => {
  const r = parse(`好又多食品有限公司
送货日期：2026/12/19  单号：No.20261219
合计 1200 元 优惠 50 元 实付 1150 元`);
  assert.strictEqual(r.supplier, '好又多食品有限公司');
  assert.strictEqual(r.date, '2026-12-19');
  assert.strictEqual(r.amount, 1150);
});

test('已经建档的供应商优先匹配（OCR 把名字拆开带空格也能认）', () => {
  const r = parse(`李记 批发 送货单
12月18日
合计 88.5元`, ['李记批发']);
  assert.strictEqual(r.supplier, '李记批发');
  assert.strictEqual(r.date, '2026-12-18');
  assert.strictEqual(r.amount, 88.5);
});

test('带“供应商：”标签的行优先作为供应商', () => {
  const r = parse(`供应商：旺旺副食
日期：2026-12-22
合计：¥268.50`);
  assert.strictEqual(r.supplier, '旺旺副食');
  assert.strictEqual(r.amount, 268.5);
  assert.strictEqual(r.date, TODAY);
});

test('货物有多行是“名称 数量 单价 金额”没有单位时，也能整理出货品', () => {
  const r = parse(`1 大米 10 50 500
2 豆油 4 60 240
合计 740 元`);
  assert.strictEqual(r.amount, 740);
  assert.strictEqual(r.note, '大米 10、豆油 4');
});

test('没有单位、只有“名称 数量 单价 金额”的表格也能认出每种货和单价', () => {
  const r = parse(`1 大米 10 50 500
2 豆油 4 60 240
合计 740 元`);
  assert.strictEqual(r.amount, 740);
  assert.strictEqual(r.note, '大米 10、豆油 4');
  assert.deepStrictEqual(r.items, [
    { name: '大米', qty: 10, unit: '', price: 50 },
    { name: '豆油', qty: 4, unit: '', price: 60 }
  ]);
});

test('表头只有“单价”列时，单个数字按单价认；只有“金额”列时，按金额÷数量算单价', () => {
  const r1 = parse(`旺旺副食
日期：2026-12-22
品名 数量 单价
大米 2袋 45
豆油 1桶 60
合计 150 元`);
  assert.deepStrictEqual(r1.items, [
    { name: '大米', qty: 2, unit: '袋', price: 45 },
    { name: '豆油', qty: 1, unit: '桶', price: 60 }
  ]);
  const r2 = parse(`旺旺副食
品名 数量 金额
大米 2袋 90
合计 90 元`);
  assert.deepStrictEqual(r2.items, [
    { name: '大米', qty: 2, unit: '袋', price: 45 }
  ]);
});

test('OCR 把字拆开加空格（合 计 金 额、大 米、单 价）也能认出金额和每种货', () => {
  const r = parse(`北 京 奔 源 益 盛 商 贸 有 限 公 司
送 货 单
日 期 ： 2026-12-21
品 名 数 量 单 位 单 价 金 额
大 米 20 袋 120 2400
面 粉 5 袋 95 475
合 计 金 额 （ 大 写 ） ： 贰 仟 捌 佰 柒 拾 伍 元 整
小 写 ： ¥ 2,875.00`);
  assert.strictEqual(r.supplier, '北京奔源益盛商贸有限公司');
  assert.strictEqual(r.date, '2026-12-21');
  assert.strictEqual(r.amount, 2875);
  assert.deepStrictEqual(r.items, [
    { name: '大米', qty: 20, unit: '袋', price: 120 },
    { name: '面粉', qty: 5, unit: '袋', price: 95 }
  ]);
});

test('数字金额没认出来时，用中文大写金额兜底（贰仟肆佰元整 → 2400）', () => {
  const r = parse(`北京奔源益盛商贸有限公司
日期：2026-12-21
品名 数量 单价 金额
大米 20袋 120 2400
合计：贰仟肆佰元整`);
  assert.strictEqual(r.amount, 2400);
  assert.deepStrictEqual(r.items, [{ name: '大米', qty: 20, unit: '袋', price: 120 }]);
});

test('名称和数量之间没空格（大米20袋 120 2400）也能认出每种货和单价', () => {
  const r = parse(`北京奔源益盛商贸有限公司
日期 2026年12月21日
品名 数量 单位 单价 金额
大米20袋 120 2400
面粉5袋 95 475
合计2875元`);
  assert.strictEqual(r.supplier, '北京奔源益盛商贸有限公司');
  assert.strictEqual(r.date, '2026-12-21');
  assert.strictEqual(r.amount, 2875);
  assert.deepStrictEqual(r.items, [
    { name: '大米', qty: 20, unit: '袋', price: 120 },
    { name: '面粉', qty: 5, unit: '袋', price: 95 }
  ]);
});

test('全角数字和符号（１２３４．５）也能认', () => {
  const r = parse(`幸福超市
日期：２０２６－１２－２０
合计：￥１２３４．５０`);
  assert.strictEqual(r.supplier, '幸福超市');
  assert.strictEqual(r.date, '2026-12-20');
  assert.strictEqual(r.amount, 1234.5);
});

test('认不出来时返回空供应商 / 0 金额 / 今天日期，不瞎编', () => {
  const r = parse('看不清的乱码 123');
  assert.strictEqual(r.supplier, '');
  assert.strictEqual(r.amount, 0);
  assert.strictEqual(r.date, TODAY);
  assert.strictEqual(r.note, '');
  assert.strictEqual(r.paid, false);
});

test('写着“未付款”不会被当成已付款', () => {
  const r = parse(`旺旺副食
日期：2026-12-22
未付款
合计：100 元`);
  assert.strictEqual(r.paid, false);
});

test('日期是未来的（OCR 认错年份）时回退到今天', () => {
  const r = parse(`幸福超市
日期：2027-01-05
合计：50 元`);
  assert.strictEqual(r.date, TODAY);
});

console.log('\n全部 ' + passed + ' 项货单识别解析测试通过');
