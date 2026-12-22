/* 运行：node tests/store.test.js —— 校验统计口径、金额解析、导入导出与示例数据 */
'use strict';

const assert = require('assert');
const S = require('../assets/js/store.js');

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

console.log('日期与金额工具');
test('日期加减与跨月', () => {
  assert.strictEqual(S.addDays('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(S.addDays('2026-03-01', -1), '2026-02-28');
  assert.strictEqual(S.daysBetween('2026-11-20', '2026-12-21'), 31);
  assert.strictEqual(S.addMonths('2026-12', 1), '2027-01');
  assert.strictEqual(S.addMonths('2027-01', -1), '2026-12');
  assert.strictEqual(S.daysInMonth('2027-02'), 28);
  assert.strictEqual(S.weekdayCN('2026-12-21'), '周一');
  assert.strictEqual(S.isValidYMD('2026-02-30'), false);
  assert.strictEqual(S.isValidYMD('2026-12-21'), true);
});

test('金额解析', () => {
  assert.strictEqual(S.parseAmount('1,280.5'), 1280.5);
  assert.strictEqual(S.parseAmount('１２８'), 128);
  assert.strictEqual(S.parseAmount('¥ 88.8'), 88.8);
  assert.strictEqual(S.parseAmount('0'), 0);
  assert.ok(Number.isNaN(S.parseAmount('')));
  assert.ok(Number.isNaN(S.parseAmount('12.345')));
  assert.ok(Number.isNaN(S.parseAmount('abc')));
  assert.ok(Number.isNaN(S.parseAmount('-5')));
  assert.strictEqual(S.parseAmount('0.1') + S.parseAmount('0.2'), 0.30000000000000004);
  assert.strictEqual(S.round2(S.parseAmount('0.1') + S.parseAmount('0.2')), 0.3);
});

test('金额格式化', () => {
  assert.strictEqual(S.fmtMoney(1286.5), '¥1,286.50');
  assert.strictEqual(S.fmtMoney(-12), '-¥12.00');
  assert.strictEqual(S.fmtMoney(0), '¥0.00');
  assert.strictEqual(S.fmtMoneyShort(1286), '¥1,286');
  assert.strictEqual(S.fmtMoneyShort(1286.5), '¥1,286.5');
  assert.strictEqual(S.fmtCompact(12800), '1.3万');
  assert.strictEqual(S.fmtCompact(850), '850');
  assert.strictEqual(S.fmtInput(1280), '1280');
  assert.strictEqual(S.fmtInput(86.5), '86.5');
  assert.strictEqual(S.fmtInput(0), '');
  assert.strictEqual(S.fmtPercent(0.125), '+12.5%');
  assert.strictEqual(S.fmtPercent(-0.2), '-20%');
});

function fixture() {
  const state = S.emptyState('2026-12-01T00:00:00.000Z');
  state.daily = {
    '2026-12-01': { cash: 300, wechat: 400, alipay: 100, store: 800, other: 20, note: '开门红', updatedAt: '' },
    '2026-12-02': { cash: 500, wechat: 300, alipay: 100, store: 900, other: 0, note: '', updatedAt: '' }
  };
  state.deliveries = [
    { id: 'a', date: '2026-12-01', customer: '李叔', amount: 200, settled: true, settleDate: '2026-12-02', note: '', createdAt: '2026-12-01T08:00:00.000Z' },
    { id: 'b', date: '2026-12-01', customer: '李叔', amount: 100, settled: false, settleDate: '', note: '烟酒', createdAt: '2026-12-01T09:00:00.000Z' },
    { id: 'c', date: '2026-12-02', customer: '王姨', amount: 50, settled: true, settleDate: '2026-12-02', note: '', createdAt: '2026-12-02T08:00:00.000Z' },
    { id: 'd', date: '2026-11-20', customer: '李叔', amount: 400, settled: false, settleDate: '', note: '', createdAt: '2026-11-20T08:00:00.000Z' },
    { id: 'e', date: '2026-11-25', customer: '王姨', amount: 80, settled: true, settleDate: '2026-12-01', note: '', createdAt: '2026-11-25T08:00:00.000Z' }
  ];
  state.customers = [
    { id: 'c1', name: '李叔', phone: '13800000001', address: '小区 1 号', note: '常客', createdAt: '2026-11-01T00:00:00.000Z' },
    { id: 'c2', name: '王姨', phone: '', address: '', note: '', createdAt: '2026-11-01T00:00:00.000Z' }
  ];
  state.suppliers = [
    { id: 's1', name: '福源批发', contact: '王经理', phone: '13900000001', address: '批发市场', note: '周一周四送货', createdAt: '2026-11-01T00:00:00.000Z' }
  ];
  state.purchases = [
    { id: 'p1', date: '2026-12-01', supplier: '福源批发', amount: 300, paid: false, payDate: '', note: '大米', createdAt: '2026-12-01T08:00:00.000Z' },
    { id: 'p2', date: '2026-11-28', supplier: '福源批发', amount: 200, paid: true, payDate: '2026-12-01', note: '', createdAt: '2026-11-28T08:00:00.000Z' }
  ];
  return state;
}

console.log('统计口径');
test('单日收入 = 门店 + 其他 + 当天结清的外送收款', () => {
  const s = fixture();
  const d2 = S.dayInfo(s, '2026-12-02');
  assert.strictEqual(d2.store, 900);
  assert.strictEqual(d2.received, 250); // a(200, 12-02) + c(50, 12-02)
  assert.strictEqual(d2.total, 1150);
  assert.strictEqual(d2.items.length, 2);
  const empty = S.dayInfo(s, '2026-12-03');
  assert.strictEqual(empty.total, 0);
  assert.strictEqual(empty.hasManual, false);
});

test('月度统计：收入按日期、外送收款按结清日期、送货额按送货日期', () => {
  const s = fixture();
  const m = S.monthStats(s, '2026-12');
  assert.strictEqual(m.store, 1700);
  assert.strictEqual(m.other, 20);
  assert.strictEqual(m.received, 330); // 12-01 的 e(80) + 12-02 的 a(200)+c(50)
  assert.strictEqual(m.total, 2050);
  assert.strictEqual(m.deliveryTotal, 350); // 12 月送出的 a+b+c
  assert.strictEqual(m.deliveryCount, 3);
  assert.strictEqual(m.unpaidAmount, 100);
  assert.strictEqual(m.unpaidCount, 1);
  assert.strictEqual(m.settledCount, 3);
  assert.strictEqual(m.manualDays, 2);

  const nov = S.monthStats(s, '2026-11');
  assert.strictEqual(nov.received, 0);
  assert.strictEqual(nov.deliveryTotal, 480);
  assert.strictEqual(nov.unpaidAmount, 400);
});

test('按客户汇总欠款与账龄', () => {
  const s = fixture();
  const debt = S.debtSummary(s, '2026-12-21');
  assert.strictEqual(debt.total, 500);
  assert.strictEqual(debt.count, 2);
  assert.strictEqual(debt.customers, 1);
  const li = debt.list[0];
  assert.strictEqual(li.customer, '李叔');
  assert.strictEqual(li.amount, 500);
  assert.strictEqual(li.count, 2);
  assert.strictEqual(li.oldestDate, '2026-11-20');
  assert.strictEqual(li.ageDays, 31);
  assert.deepStrictEqual(li.items.map(x => x.id), ['d', 'b']);

  const buckets = S.agingBuckets(s, '2026-12-21');
  assert.deepStrictEqual(buckets.map(b => b.amount), [100, 400, 0]);
  assert.deepStrictEqual(buckets.map(b => b.count), [1, 1, 0]);
});

test('时间序列与区间合计', () => {
  const s = fixture();
  const days = S.dailySeries(s, '2026-12-02', 3);
  assert.deepStrictEqual(days.map(d => d.date), ['2026-11-30', '2026-12-01', '2026-12-02']);
  assert.deepStrictEqual(days.map(d => d.total), [0, 900, 1150]);

  const months = S.monthSeries(s, '2026-12', 3);
  assert.deepStrictEqual(months.map(m => m.ym), ['2026-10', '2026-11', '2026-12']);
  assert.strictEqual(months[2].total, 2050);

  const range = S.rangeTotals(s, '2026-12-01', '2026-12-01');
  assert.strictEqual(range.total, 900);
  assert.strictEqual(range.received, 80);
});

test('送货筛选与客户推荐', () => {
  const s = fixture();
  assert.deepStrictEqual(S.deliveryList(s, { status: 'unsettled' }).map(d => d.id), ['b', 'd']);
  assert.deepStrictEqual(S.deliveryList(s, { month: '2026-12', status: 'settled' }).map(d => d.id), ['c', 'a']);
  assert.deepStrictEqual(S.deliveryList(s, { keyword: '烟酒' }).map(d => d.id), ['b']);
  assert.strictEqual(S.customerSuggestions(s, 5)[0].name, '王姨');
});

console.log('规范化与导入导出');
test('规范化：丢弃非法记录，已结清缺日期时回落到送货日期', () => {
  const raw = {
    shopName: ' 测试超市 ',
    deliveries: [
      { date: '2026-12-01', customer: ' 张三 ', amount: '120.50', settled: true, settleDate: '' },
      { date: 'bad', customer: '李四', amount: 10 },
      { date: '2026-12-01', customer: '', amount: 10 },
      { date: '2026-12-01', customer: '王五', amount: -3 }
    ],
    daily: {
      '2026-12-01': { store: '500', other: 'x', note: 'ok' },
      'bad': { store: 100 },
      '2026-12-02': { store: 0, other: 0, note: '' }
    }
  };
  const s = S.normalizeState(raw);
  assert.strictEqual(s.shopName, '测试超市');
  assert.strictEqual(s.deliveries.length, 1);
  assert.deepStrictEqual(s.deliveries[0], {
    id: s.deliveries[0].id,
    date: '2026-12-01', customer: '张三', amount: 120.5, settled: true, settleDate: '2026-12-01',
    note: '', createdAt: '2026-12-01T08:00:00.000Z'
  });
  assert.strictEqual(Object.keys(s.daily).length, 1);
  assert.strictEqual(s.daily['2026-12-01'].store, 500);
  assert.strictEqual(s.daily['2026-12-01'].other, 0);
});

test('备份导入导出往返一致，坏文件报错', () => {
  const s = fixture();
  const backup = S.buildBackup(s);
  assert.strictEqual(backup.app, S.APP_ID);
  const restored = S.parseBackup(JSON.stringify(backup));
  assert.strictEqual(restored.deliveries.length, 5);
  assert.strictEqual(Object.keys(restored.daily).length, 2);
  assert.strictEqual(restored.daily['2026-12-01'].store, 800);
  assert.strictEqual(restored.daily['2026-12-01'].other, 20);
  assert.strictEqual(restored.daily['2026-12-01'].note, '开门红');
  assert.strictEqual(restored.daily['2026-12-02'].store, 900);
  assert.strictEqual(restored.onboarded, true);
  assert.throws(() => S.parseBackup('not json'), /不是有效的备份文件/);
  assert.throws(() => S.parseBackup('{"foo":1}'), /没有找到账本数据/);
});

test('CSV 导出带 BOM、表头与自动计算的未收金额', () => {
  const s = fixture();
  const csv = S.csvDeliveries(s);
  assert.ok(csv.startsWith('\uFEFF'));
  const lines = csv.trim().split('\r\n');
  assert.strictEqual(lines[0], '日期,客户名,送货金额,是否结清,结清日期,未收金额,备注');
  assert.ok(lines.some(l => l === '2026-12-01,李叔,100.00,未结清,,100.00,烟酒'));
  assert.ok(lines.some(l => l === '2026-12-02,王姨,50.00,已结清,2026-12-02,0.00,'));
  const daily = S.csvDaily(s);
  const dl = daily.trim().split('\r\n');
  assert.strictEqual(dl[0], '日期,现金,微信收款,支付宝收款,门店收入合计,其他收入,外送收款,当日合计,备注');
  assert.ok(dl.includes('2026-12-02,500.00,300.00,100.00,900.00,0.00,250.00,1150.00,'));
  assert.ok(dl.includes('2026-12-01,300.00,400.00,100.00,800.00,20.00,80.00,900.00,开门红'));
});

console.log('门店收款方式');
test('现金 / 微信 / 支付宝拆分与合计', () => {
  const s = fixture();
  const info = S.dayInfo(s, '2026-12-01');
  assert.strictEqual(info.cash, 300);
  assert.strictEqual(info.wechat, 400);
  assert.strictEqual(info.alipay, 100);
  assert.strictEqual(info.store, 800);
  const range = S.rangeTotals(s, '2026-12-01', '2026-12-02');
  assert.strictEqual(range.cash, 800);
  assert.strictEqual(range.wechat, 700);
  assert.strictEqual(range.alipay, 200);
  assert.strictEqual(range.store, 1700);
});

test('旧备份只有 store 时归到现金，合计不变', () => {
  const s = S.normalizeState({ daily: { '2026-12-01': { store: 120, other: 0, note: '' } } });
  const rec = s.daily['2026-12-01'];
  assert.strictEqual(rec.cash, 120);
  assert.strictEqual(rec.wechat, 0);
  assert.strictEqual(rec.alipay, 0);
  assert.strictEqual(rec.store, 120);
});

console.log('客户 / 供应商 / 进货');
test('客户档案与送货数据联动', () => {
  const s = fixture();
  const list = S.customerProfiles(s, '2026-12-21');
  assert.strictEqual(list.length, 2);
  const li = list.find(x => x.name === '李叔');
  assert.strictEqual(li.phone, '13800000001');
  assert.strictEqual(li.count, 3);
  assert.strictEqual(li.debt, 500);
  assert.strictEqual(li.ageDays, 31);
  const wang = list.find(x => x.name === '王姨');
  assert.strictEqual(wang.debt, 0);
  assert.strictEqual(wang.count, 2);
});

test('供应商应付账款与进货统计', () => {
  const s = fixture();
  const pay = S.payablesSummary(s, '2026-12-21');
  assert.strictEqual(pay.total, 300);
  assert.strictEqual(pay.suppliers, 1);
  assert.strictEqual(pay.count, 1);
  const sup = S.supplierProfiles(s, '2026-12-21')[0];
  assert.strictEqual(sup.name, '福源批发');
  assert.strictEqual(sup.contact, '王经理');
  assert.strictEqual(sup.total, 500);
  assert.strictEqual(sup.payable, 300);
  assert.strictEqual(S.purchaseMonthTotal(s, '2026-12'), 300);
});

test('新数据规范化、备份往返与进货 CSV', () => {
  const raw = S.emptyState();
  raw.customers = [{ id: 'c1', name: ' 李叔 ', phone: ' 13800000001 ' }, { id: 'c1', name: '李叔' }, { name: '' }];
  raw.suppliers = [{ id: 's1', name: '福源批发', contact: '王经理' }];
  raw.purchases = [
    { id: 'p1', date: '2026-12-21', supplier: '福源批发', amount: 88.5, paid: true, payDate: '', note: '补货' },
    { id: 'p2', date: '2026-02-30', supplier: '福源批发', amount: 10, paid: false, payDate: '' },
    { id: 'p3', date: '2026-12-20', supplier: '', amount: 20, paid: false, payDate: '' }
  ];
  const s = S.normalizeState(raw);
  assert.strictEqual(s.customers.length, 1);
  assert.strictEqual(s.customers[0].name, '李叔');
  assert.strictEqual(s.suppliers[0].contact, '王经理');
  assert.strictEqual(s.purchases.length, 1);
  assert.strictEqual(s.purchases[0].payDate, '2026-12-21');
  const restored = S.parseBackup(JSON.stringify(S.buildBackup(s)));
  assert.strictEqual(restored.customers.length, 1);
  assert.strictEqual(restored.purchases[0].amount, 88.5);
  const csv = S.csvPurchases(s).trim().split('\r\n');
  assert.strictEqual(csv[0], '日期,供应商,进货金额,是否付款,付款日期,未付金额,备注');
  assert.ok(csv.includes('2026-12-21,福源批发,88.50,已付款,2026-12-21,0.00,补货'));
});

console.log('示例数据');
test('示例数据不变量与规模', () => {
  const today = '2026-12-21';
  const s = S.generateSampleData(today);
  assert.ok(s.deliveries.length > 80, '送货记录数量 ' + s.deliveries.length);
  s.deliveries.forEach(d => {
    assert.ok(S.isValidYMD(d.date) && d.date <= today, 'date ' + d.date);
    assert.ok(d.customer && d.amount > 0);
    if (d.settled) {
      assert.ok(S.isValidYMD(d.settleDate), 'settleDate ' + d.settleDate);
      assert.ok(d.settleDate >= d.date && d.settleDate <= today, 'settle range ' + d.date + ' → ' + d.settleDate);
    } else {
      assert.strictEqual(d.settleDate, '');
    }
  });
  const todayInfo = S.dayInfo(s, today);
  assert.ok(todayInfo.store > 0, '今天门店收入');
  assert.strictEqual(S.round2(todayInfo.cash + todayInfo.wechat + todayInfo.alipay), todayInfo.store, '三种收款之和等于门店合计');
  Object.keys(s.daily).forEach(k => {
    const rec = s.daily[k];
    assert.strictEqual(S.round2(rec.cash + rec.wechat + rec.alipay), rec.store, '拆分合计 ' + k);
  });
  assert.ok(todayInfo.received > 0, '今天外送收款');
  const debt = S.debtSummary(s, today);
  assert.ok(debt.total > 0 && debt.customers >= 3, '欠款 ' + debt.total + ' / ' + debt.customers);
  const buckets = S.agingBuckets(s, today);
  assert.ok(buckets[2].count >= 1, '应有 60 天以上旧账');
  const months = S.monthSeries(s, S.monthOf(today), 6);
  assert.ok(months.every(m => m.total > 0), '近 6 个月均有收入');
  assert.ok(s.customers.length >= 4 && s.suppliers.length >= 4 && s.purchases.length > 30, '示例应包含客户/供应商/进货');
  assert.ok(S.payablesSummary(s, today).total > 0, '示例应有应付货款');
  assert.ok(s.purchases.every(p => Array.isArray(p.items) && p.items.length >= 2), '示例进货应带 2 种以上货品明细');
  assert.ok(s.purchases.every(p => Math.abs(S.purchaseItemsTotal(p.items) - p.amount) < 0.01), '示例进货的明细合计应等于进货金额');
  const st = S.monthStats(s, S.monthOf(today));
  console.log('    示例规模：送货 ' + s.deliveries.length + ' 笔，日收入 ' + Object.keys(s.daily).length + ' 天，本月合计 ' + S.fmtMoney(st.total) + '，欠款 ' + S.fmtMoney(debt.total) + '（' + debt.customers + ' 位客户），近 6 月：' + months.map(m => S.fmtCompact(m.total)).join(' / '));
});

test('进货货品明细：规范化、自动合计与文字摘要', () => {
  const st = S.normalizeState({
    deliveries: [], daily: {}, shopName: '我家超市', onboarded: true,
    purchases: [
      {
        id: 'p1', date: '2026-12-22', supplier: '鲜丰蔬菜批发部', amount: 740, paid: false,
        items: [
          { name: ' 大米 ', qty: '10', unit: ' 袋 ', price: '50' },
          { name: '食用油', qty: 4, unit: '桶', price: 60 },
          { name: '', qty: 1, price: 2 },
          { name: '坏数据', qty: 0, price: 5 },
          { name: '零元赠品', qty: 2, unit: '包', price: -3 }
        ]
      },
      { id: 'p2', date: '2026-12-21', supplier: '老供应商', amount: 88, paid: true, note: '老记录没有 items' }
    ]
  });
  assert.strictEqual(st.purchases.length, 2);
  const p1 = st.purchases.find((p) => p.id === 'p1');
  assert.deepStrictEqual(p1.items, [
    { name: '大米', qty: 10, unit: '袋', price: 50 },
    { name: '食用油', qty: 4, unit: '桶', price: 60 },
    { name: '零元赠品', qty: 2, unit: '包', price: 0 }
  ]);
  assert.strictEqual(S.purchaseItemsTotal(p1.items), 740);
  assert.strictEqual(S.purchaseItemsSummary(p1.items), '大米 10袋 × ¥50、食用油 4桶 × ¥60、零元赠品 2包');
  const p2 = st.purchases.find((p) => p.id === 'p2');
  assert.deepStrictEqual(p2.items, [], '老记录没有 items 时补空数组');
  assert.strictEqual(S.purchaseItemsTotal(p2.items), 0);
  assert.strictEqual(S.purchaseItemsSummary(p2.items), '');
});

test('账号切换：家庭账号与测试账号的账本分开存储，互不影响', () => {
  const mem = {};
  const fake = {
    getItem: (k) => (k in mem ? mem[k] : null),
    setItem: (k, v) => { mem[k] = String(v); },
    removeItem: (k) => { delete mem[k]; }
  };
  const family = S.emptyState('2026-12-01T00:00:00.000Z');
  family.onboarded = true; family.shopName = '家庭超市';
  const test = S.emptyState('2026-12-01T00:00:00.000Z');
  test.onboarded = true; test.shopName = '测试超市';

  S.setStorageKey(S.DEFAULT_STORAGE_KEY);
  assert.strictEqual(S.saveState(family, fake), true);
  S.setStorageKey('family-supermarket-book-test-v1');
  assert.strictEqual(S.loadState(fake), null, '测试账号第一次用还没有数据');
  assert.strictEqual(S.saveState(test, fake), true);
  assert.strictEqual(S.loadState(fake).shopName, '测试超市');
  S.setStorageKey(S.DEFAULT_STORAGE_KEY);
  assert.strictEqual(S.loadState(fake).shopName, '家庭超市', '切回家庭账号，原来的账本不变');
  assert.strictEqual(Object.keys(mem).length, 2, '两份账本各存各的键');
});

console.log('\n全部 ' + passed + ' 项测试通过');
