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
    '2026-12-01': { store: 800, other: 20, note: '开门红', updatedAt: '' },
    '2026-12-02': { store: 900, other: 0, note: '', updatedAt: '' }
  };
  state.deliveries = [
    { id: 'a', date: '2026-12-01', customer: '李叔', amount: 200, settled: true, settleDate: '2026-12-02', note: '', createdAt: '2026-12-01T08:00:00.000Z' },
    { id: 'b', date: '2026-12-01', customer: '李叔', amount: 100, settled: false, settleDate: '', note: '烟酒', createdAt: '2026-12-01T09:00:00.000Z' },
    { id: 'c', date: '2026-12-02', customer: '王姨', amount: 50, settled: true, settleDate: '2026-12-02', note: '', createdAt: '2026-12-02T08:00:00.000Z' },
    { id: 'd', date: '2026-11-20', customer: '李叔', amount: 400, settled: false, settleDate: '', note: '', createdAt: '2026-11-20T08:00:00.000Z' },
    { id: 'e', date: '2026-11-25', customer: '王姨', amount: 80, settled: true, settleDate: '2026-12-01', note: '', createdAt: '2026-11-25T08:00:00.000Z' }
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
  assert.strictEqual(dl[0], '日期,门店收入,其他收入,外送收款,当日合计,备注');
  assert.ok(dl.includes('2026-12-02,900.00,0.00,250.00,1150.00,'));
  assert.ok(dl.includes('2026-12-01,800.00,20.00,80.00,900.00,开门红'));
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
  assert.ok(todayInfo.received > 0, '今天外送收款');
  const debt = S.debtSummary(s, today);
  assert.ok(debt.total > 0 && debt.customers >= 3, '欠款 ' + debt.total + ' / ' + debt.customers);
  const buckets = S.agingBuckets(s, today);
  assert.ok(buckets[2].count >= 1, '应有 60 天以上旧账');
  const months = S.monthSeries(s, S.monthOf(today), 6);
  assert.ok(months.every(m => m.total > 0), '近 6 个月均有收入');
  const st = S.monthStats(s, S.monthOf(today));
  console.log('    示例规模：送货 ' + s.deliveries.length + ' 笔，日收入 ' + Object.keys(s.daily).length + ' 天，本月合计 ' + S.fmtMoney(st.total) + '，欠款 ' + S.fmtMoney(debt.total) + '（' + debt.customers + ' 位客户），近 6 月：' + months.map(m => S.fmtCompact(m.total)).join(' / '));
});

console.log('\n全部 ' + passed + ' 项测试通过');
