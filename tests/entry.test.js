/* 运行：node tests/entry.test.js —— 校验「一句话记账」本机解析，不联网 */
'use strict';

const assert = require('assert');
const E = require('../assets/js/entry.js');

const TODAY = '2026-12-22';
const CUSTOMERS = ['老王', '李记饭店', '老李', '王姐'];
const SUPPLIERS = ['鲜丰蔬菜'];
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

function parse(text, extra) {
  return E.parse(text, Object.assign({ today: TODAY, customers: CUSTOMERS, suppliers: SUPPLIERS }, extra || {})).entries;
}

console.log('一句话记账 · 本机解析');

test('分项报收入：总数 + 微信/支付宝/现金 → 一条收入', () => {
  const r = parse('今天卖了2860，微信1800，支付宝600，现金460');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].type, 'income');
  assert.strictEqual(r[0].date, TODAY);
  assert.strictEqual(r[0].wechat, 1800);
  assert.strictEqual(r[0].alipay, 600);
  assert.strictEqual(r[0].cash, 460);
  assert.strictEqual(r[0].other, 0);
  assert.strictEqual(r[0].mismatch, false);
  assert.strictEqual(r[0].unsplit, false);
});

test('只报总数：没说收款方式 → 先记在现金并标记未拆分', () => {
  const r = parse('今天卖了2860');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].cash, 2860);
  assert.strictEqual(r[0].wechat, 0);
  assert.strictEqual(r[0].unsplit, true);
});

test('总数 + 部分分项：差额补进未提到的现金', () => {
  const r = parse('今天卖了2860，微信1800');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].wechat, 1800);
  assert.strictEqual(r[0].cash, 1060);
});

test('没有总数只有分项：各归各的', () => {
  const r = parse('微信2000，支付宝500，现金300');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].wechat, 2000);
  assert.strictEqual(r[0].alipay, 500);
  assert.strictEqual(r[0].cash, 300);
});

test('昨天：日期用昨天', () => {
  const r = parse('昨天卖了3200，微信2000，现金1200');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].date, '2026-12-21');
  assert.strictEqual(r[0].wechat, 2000);
  assert.strictEqual(r[0].cash, 1200);
});

test('具体日期：12月20号 → 2026-12-20', () => {
  const r = parse('12月20号卖了1500，现金800，微信700');
  assert.strictEqual(r[0].date, '2026-12-20');
  assert.strictEqual(r[0].cash, 800);
  assert.strictEqual(r[0].wechat, 700);
});

test('不带标点连写：卖了2860微信1800支付宝600现金460', () => {
  const r = parse('今天卖了2860微信1800支付宝600现金460');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].wechat, 1800);
  assert.strictEqual(r[0].alipay, 600);
  assert.strictEqual(r[0].cash, 460);
  assert.strictEqual(r[0].mismatch, false);
});

test('中文数字：卖了三千二，微信两千，现金一千二', () => {
  const r = parse('今天卖了三千二，微信两千，现金一千二');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].statedTotal, 3200);
  assert.strictEqual(r[0].wechat, 2000);
  assert.strictEqual(r[0].cash, 1200);
});

test('口语简写：2千8 / 1万2', () => {
  assert.strictEqual(E.parseCnNumber('三千二'), 3200);
  assert.strictEqual(E.parseCnNumber('一万二'), 12000);
  assert.strictEqual(E.parseCnNumber('两千八百六'), 2860);
  assert.strictEqual(E.parseCnNumber('一百零五'), 105);
  assert.strictEqual(E.parseCnNumber('两百五'), 250);
  const r = parse('卖了2千8，微信1千5，现金1千3');
  assert.strictEqual(r[0].wechat, 1500);
  assert.strictEqual(r[0].cash, 1300);
  assert.strictEqual(r[0].statedTotal, 2800);
});

test('2块5 / 12块8 这种带毛的金额', () => {
  const r = parse('卖了12块5，现金12块5');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].cash, 12.5);
});

test('总数和分项对不上：保留分项并标记 mismatch', () => {
  const r = parse('卖了2860，微信1800，支付宝600，现金960');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].wechat, 1800);
  assert.strictEqual(r[0].alipay, 600);
  assert.strictEqual(r[0].cash, 960);
  assert.strictEqual(r[0].mismatch, true);
});

test('送货未结清：给老王送了320，还没给钱', () => {
  const r = parse('今天给老王送了320，还没给钱');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].type, 'delivery');
  assert.strictEqual(r[0].customer, '老王');
  assert.strictEqual(r[0].amount, 320);
  assert.strictEqual(r[0].settled, false);
  assert.strictEqual(r[0].settleDate, '');
});

test('送货已结清：给李记饭店送了500块钱，已经结了', () => {
  const r = parse('今天给李记饭店送了500块钱，已经结了');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].type, 'delivery');
  assert.strictEqual(r[0].customer, '李记饭店');
  assert.strictEqual(r[0].amount, 500);
  assert.strictEqual(r[0].settled, true);
  assert.strictEqual(r[0].settleDate, TODAY);
});

test('不进客户档案的名字也能认出来（无标点）：给张老板送了260', () => {
  const r = parse('给张老板送了260块钱，没结账', { customers: [] });
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].customer, '张老板');
  assert.strictEqual(r[0].amount, 260);
  assert.strictEqual(r[0].settled, false);
});

test('部分付款：给老王送了320，收了100 → 送货未结清并备注已收', () => {
  const r = parse('给老王送了320，收了100');
  assert.strictEqual(r.length, 1, '「收了100」不应被当成收入');
  assert.strictEqual(r[0].type, 'delivery');
  assert.strictEqual(r[0].amount, 320);
  assert.strictEqual(r[0].settled, false);
  assert.strictEqual(r[0].note, '已收100');
});

test('下一句「给了320」→ 当场结清；「还没给」→ 未结清', () => {
  let r = parse('给老王送了320，给了320');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].settled, true);
  r = parse('给老王送了320，还没给');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].settled, false);
});

test('连续两笔送货：给老王送了320给老李送了150', () => {
  const r = parse('给老王送了320给老李送了150');
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].customer, '老王');
  assert.strictEqual(r[0].amount, 320);
  assert.strictEqual(r[1].customer, '老李');
  assert.strictEqual(r[1].amount, 150);
});

test('送货数量不是金额：给老王送了3箱啤酒240块', () => {
  const r = parse('给老王送了3箱啤酒240块，还没给钱');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].amount, 240);
});

test('进货未付款：从鲜丰蔬菜进了1800块钱货，还没付', () => {
  const r = parse('从鲜丰蔬菜进了1800块钱货，还没付');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].type, 'purchase');
  assert.strictEqual(r[0].supplier, '鲜丰蔬菜');
  assert.strictEqual(r[0].amount, 1800);
  assert.strictEqual(r[0].paid, false);
});

test('进货已付款、没说供应商：进货2000，已经付了', () => {
  const r = parse('进货2000，已经付了');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].type, 'purchase');
  assert.strictEqual(r[0].supplier, '');
  assert.strictEqual(r[0].amount, 2000);
  assert.strictEqual(r[0].paid, true);
});

test('收欠款：老王还了320 / 老王把上次的320结了', () => {
  let r = parse('老王还了320');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].type, 'settle');
  assert.strictEqual(r[0].customer, '老王');
  assert.strictEqual(r[0].amount, 320);
  r = parse('老王把上次的320结了');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].type, 'settle');
  assert.strictEqual(r[0].customer, '老王');
  assert.strictEqual(r[0].amount, 320);
});

test('一句话记多笔：收入 + 送货 + 进货', () => {
  const r = parse('今天卖了2860，微信1800，现金1060，给老王送了320还没给钱，从鲜丰蔬菜进了500块钱货还没付');
  assert.strictEqual(r.length, 3);
  const types = r.map((x) => x.type).sort().join(',');
  assert.strictEqual(types, 'delivery,income,purchase');
  const inc = r.find((x) => x.type === 'income');
  assert.strictEqual(inc.wechat, 1800);
  assert.strictEqual(inc.cash, 1060);
  const del = r.find((x) => x.type === 'delivery');
  assert.strictEqual(del.customer, '老王');
  assert.strictEqual(del.amount, 320);
  assert.strictEqual(del.settled, false);
  const pur = r.find((x) => x.type === 'purchase');
  assert.strictEqual(pur.supplier, '鲜丰蔬菜');
  assert.strictEqual(pur.amount, 500);
  assert.strictEqual(pur.paid, false);
});

test('不同日期的收入分成两条；同一天的多句收入会合并', () => {
  let r = parse('今天卖了2860，昨天卖了3100');
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].date, TODAY);
  assert.strictEqual(r[1].date, '2026-12-21');
  assert.strictEqual(r[1].cash, 3100);
  r = parse('今天卖了2860，微信1800。现金460，支付宝600');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].cash, 460);
  assert.strictEqual(r[0].alipay, 600);
  assert.strictEqual(r[0].wechat, 1800);
});

test('听不懂的话返回空，不瞎记', () => {
  assert.deepStrictEqual(parse('今天天气不错'), []);
  assert.deepStrictEqual(parse(''), []);
  assert.deepStrictEqual(parse('随便说点什么吧'), []);
});

test('千分位和数量单位不误判：卖了2,860，进了10袋大米', () => {
  const r = parse('今天卖了2,860');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].cash, 2860);
  // 只有数量、没有金额时不应瞎记
  const r2 = parse('进了10袋大米', { suppliers: [] });
  assert.strictEqual(r2.length, 0);
  // 数量后面的金额照常认出来
  const r3 = parse('从批发市场进了10袋大米一共500块，还没给钱', { suppliers: [] });
  assert.strictEqual(r3.length, 1);
  assert.strictEqual(r3[0].amount, 500);
  assert.strictEqual(r3[0].supplier, '批发市场');
});

test('口语补充：「今天收了2860」「现金结的」「微信付的」', () => {
  let r = parse('今天收了2860');
  assert.strictEqual(r.length, 1);
  assert.strictEqual(r[0].type, 'income');
  assert.strictEqual(r[0].cash, 2860);
  r = parse('给李记饭店送了500，现金结的');
  assert.strictEqual(r[0].settled, true);
  r = parse('进货2000，微信付的');
  assert.strictEqual(r[0].paid, true);
});

console.log('\n全部 ' + passed + ' 项一句话解析测试通过');
