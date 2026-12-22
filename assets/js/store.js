/*!
 * 我家超市账本 · 数据层
 * 负责日期/金额格式化、账本读写、统计口径、示例数据与导入导出。
 * 同时支持浏览器（window.SMStore）与 Node（module.exports），方便自动化测试。
 */
(function (global) {
  'use strict';

  var DEFAULT_STORAGE_KEY = 'family-supermarket-book-v1';
  var STORAGE_KEY = DEFAULT_STORAGE_KEY;
  var APP_ID = 'family-supermarket-book';
  var DATA_VERSION = 1;

  /* ============================================================
   * 一、日期工具（全部使用本地日期，避免时区偏移导致差一天）
   * ============================================================ */

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toYMD(d) {
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }

  function parseYMD(s) {
    var p = String(s).split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }

  function isValidYMD(s) {
    if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    var d = parseYMD(s);
    return !isNaN(d.getTime()) && toYMD(d) === s;
  }

  function todayYMD(now) {
    return toYMD(now || new Date());
  }

  function addDays(ymd, n) {
    var d = parseYMD(ymd);
    d.setDate(d.getDate() + n);
    return toYMD(d);
  }

  function utcMs(ymd) {
    var p = ymd.split('-');
    return Date.UTC(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  }

  /** b - a 的天数差（按自然日） */
  function daysBetween(a, b) {
    return Math.round((utcMs(b) - utcMs(a)) / 86400000);
  }

  function monthOf(ymd) {
    return String(ymd).slice(0, 7);
  }

  function addMonths(ym, n) {
    var p = ym.split('-');
    var total = Number(p[0]) * 12 + (Number(p[1]) - 1) + n;
    return Math.floor(total / 12) + '-' + pad2((total % 12) + 1);
  }

  function daysInMonth(ym) {
    var p = ym.split('-');
    return new Date(Number(p[0]), Number(p[1]), 0).getDate();
  }

  var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

  function weekdayCN(ymd) {
    return WEEKDAYS[parseYMD(ymd).getDay()];
  }

  function dateCN(ymd) {
    var p = ymd.split('-');
    return Number(p[1]) + '月' + Number(p[2]) + '日';
  }

  function dateFullCN(ymd) {
    var p = ymd.split('-');
    return p[0] + '年' + Number(p[1]) + '月' + Number(p[2]) + '日';
  }

  function monthCN(ym) {
    var p = ym.split('-');
    return p[0] + '年' + Number(p[1]) + '月';
  }

  function monthShortCN(ym) {
    return Number(ym.split('-')[1]) + '月';
  }

  function relDayCN(ymd, today) {
    if (ymd === today) return '今天';
    if (ymd === addDays(today, -1)) return '昨天';
    if (ymd === addDays(today, 1)) return '明天';
    return dateCN(ymd);
  }

  /* ============================================================
   * 二、金额工具
   * ============================================================ */

  function round2(n) {
    n = Number(n);
    if (!isFinite(n)) return 0;
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  function withThousands(intStr) {
    return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  /** 固定两位小数、带千分位，不带 ¥：1,286.50 */
  function fmtNum(n) {
    var v = round2(Math.abs(Number(n) || 0));
    var s = v.toFixed(2);
    var parts = s.split('.');
    return withThousands(parts[0]) + '.' + parts[1];
  }

  /** 带 ¥，恒两位小数：¥1,286.50 / -¥12.00 */
  function fmtMoney(n) {
    var num = Number(n) || 0;
    return (num < 0 && round2(num) !== 0 ? '-¥' : '¥') + fmtNum(num);
  }

  /** 智能小数位：整数不带小数，否则最多两位：¥1,286 / ¥1,286.5 */
  function fmtMoneyShort(n) {
    var num = round2(Number(n) || 0);
    var neg = num < 0;
    var v = Math.abs(num);
    var s = v.toFixed(2).replace(/\.?0+$/, '');
    var parts = s.split('.');
    return (neg ? '-¥' : '¥') + withThousands(parts[0]) + (parts[1] ? '.' + parts[1] : '');
  }

  /** 坐标轴/图表用的紧凑写法：12,800 → 1.3万；850 → 850 */
  function fmtCompact(n) {
    var num = Number(n) || 0;
    var neg = num < 0;
    var v = Math.abs(num);
    var out;
    if (v >= 10000) {
      out = (v / 10000).toFixed(1).replace(/\.0$/, '') + '万';
    } else {
      out = withThousands(String(Math.round(v)));
    }
    return (neg ? '-' : '') + out;
  }

  /** 金额输入框回填：去掉多余的 0，最多两位小数 */
  function fmtInput(n) {
    var v = round2(Number(n) || 0);
    if (v === 0) return '';
    return String(v.toFixed(2)).replace(/\.?0+$/, '');
  }

  /** 解析用户输入的金额，支持全角数字、千分位逗号；非法返回 NaN */
  function parseAmount(input) {
    if (typeof input === 'number') return isFinite(input) ? round2(Math.max(0, input)) : NaN;
    var s = String(input == null ? '' : input).trim();
    if (!s) return NaN;
    // 全角转半角
    s = s.replace(/[\uFF10-\uFF19]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    });
    s = s.replace(/\uFF0E|\u3002/g, '.').replace(/[\uFF0C,，\s¥￥]/g, '');
    if (!/^\d+(\.\d{0,2})?$/.test(s)) return NaN;
    var v = parseFloat(s);
    if (!isFinite(v) || v < 0) return NaN;
    return round2(v);
  }

  function fmtPercent(x, digits) {
    if (x == null || !isFinite(x)) return '';
    var d = digits == null ? 1 : digits;
    var v = (x * 100).toFixed(d).replace(/\.0+$/, '');
    return (x > 0 ? '+' : '') + v + '%';
  }

  /* ============================================================
   * 三、账本结构、规范化与存取
   * ============================================================ */

  var _uidSeq = 0;
  function uid(prefix) {
    _uidSeq = (_uidSeq + 1) % 1296;
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + _uidSeq.toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function emptyState(nowIso) {
    var ts = nowIso || new Date().toISOString();
    return {
      version: DATA_VERSION,
      shopName: '我家超市',
      onboarded: false,
      createdAt: ts,
      updatedAt: ts,
      lastBackupAt: '',
      deliveries: [],
      daily: {},
      customers: [],
      suppliers: [],
      purchases: []
    };
  }

  function cloneState(state) {
    return JSON.parse(JSON.stringify(state));
  }

  function toAmount(v) {
    var n = Number(v);
    if (!isFinite(n) || n < 0) return 0;
    return round2(n);
  }

  /** 把任意来源的数据整理成合法账本（用于读取缓存与导入备份） */
  function normalizeState(raw) {
    var base = emptyState();
    if (!raw || typeof raw !== 'object') return base;

    var s = base;
    if (typeof raw.shopName === 'string' && raw.shopName.trim()) {
      s.shopName = raw.shopName.trim().slice(0, 20);
    }
    s.onboarded = !!raw.onboarded;
    if (typeof raw.createdAt === 'string' && raw.createdAt) s.createdAt = raw.createdAt;
    if (typeof raw.updatedAt === 'string' && raw.updatedAt) s.updatedAt = raw.updatedAt;
    if (typeof raw.lastBackupAt === 'string' && raw.lastBackupAt) s.lastBackupAt = raw.lastBackupAt;

    // 送货记录
    var seen = {};
    var list = Array.isArray(raw.deliveries) ? raw.deliveries : [];
    for (var i = 0; i < list.length; i++) {
      var r = list[i];
      if (!r || typeof r !== 'object') continue;
      if (!isValidYMD(r.date)) continue;
      var customer = typeof r.customer === 'string' ? r.customer.trim().slice(0, 30) : '';
      if (!customer) continue;
      var amount = round2(Number(r.amount));
      if (!isFinite(amount) || amount <= 0) continue;

      var settled = !!r.settled;
      var settleDate = '';
      if (settled) settleDate = isValidYMD(r.settleDate) ? r.settleDate : r.date;

      var id = typeof r.id === 'string' && r.id ? r.id.slice(0, 64) : uid('d');
      if (seen[id]) id = uid('d');
      seen[id] = true;

      s.deliveries.push({
        id: id,
        date: r.date,
        customer: customer,
        amount: round2(amount),
        settled: settled,
        settleDate: settleDate,
        note: typeof r.note === 'string' ? r.note.trim().slice(0, 120) : '',
        createdAt: typeof r.createdAt === 'string' && r.createdAt ? r.createdAt : r.date + 'T08:00:00.000Z'
      });
    }

    // 每日收入（手动填写的门店收入 / 其他收入 / 备注）
    if (raw.daily && typeof raw.daily === 'object' && !Array.isArray(raw.daily)) {
      Object.keys(raw.daily).forEach(function (ymd) {
        var rec = raw.daily[ymd];
        if (!isValidYMD(ymd) || !rec || typeof rec !== 'object') return;
        var cash = toAmount(rec.cash);
        var wechat = toAmount(rec.wechat);
        var alipay = toAmount(rec.alipay);
        var store = toAmount(rec.store);
        // 兼容旧备份：以前只有一个“门店收入”，现在默认归到现金
        if (cash + wechat + alipay <= 0 && store > 0) {
          cash = store; wechat = 0; alipay = 0;
        }
        store = round2(cash + wechat + alipay);
        var other = toAmount(rec.other);
        var note = typeof rec.note === 'string' ? rec.note.trim().slice(0, 120) : '';
        if (store <= 0 && other <= 0 && !note) return;
        s.daily[ymd] = {
          cash: cash,
          wechat: wechat,
          alipay: alipay,
          store: store,
          other: other,
          note: note,
          updatedAt: typeof rec.updatedAt === 'string' && rec.updatedAt ? rec.updatedAt : new Date().toISOString()
        };
      });
    }

    // 客户 / 供应商档案（按名字去重）
    function normalizeProfiles(list, kind, seen) {
      var out = [];
      if (!Array.isArray(list)) return out;
      var names = {};
      for (var i = 0; i < list.length; i++) {
        var p = list[i];
        if (!p || typeof p !== 'object') continue;
        var name = typeof p.name === 'string' ? p.name.trim().slice(0, 30) : '';
        if (!name || names[name]) continue;
        names[name] = true;
        var id = typeof p.id === 'string' && p.id ? p.id.slice(0, 64) : uid(kind);
        if (seen[id]) id = uid(kind);
        seen[id] = true;
        var rec = {
          id: id,
          name: name,
          phone: typeof p.phone === 'string' ? p.phone.trim().slice(0, 30) : '',
          address: typeof p.address === 'string' ? p.address.trim().slice(0, 80) : '',
          note: typeof p.note === 'string' ? p.note.trim().slice(0, 160) : '',
          createdAt: typeof p.createdAt === 'string' && p.createdAt ? p.createdAt : new Date().toISOString()
        };
        if (kind === 's') rec.contact = typeof p.contact === 'string' ? p.contact.trim().slice(0, 30) : '';
        out.push(rec);
      }
      return out;
    }
    s.customers = normalizeProfiles(raw.customers, 'c', {});
    s.suppliers = normalizeProfiles(raw.suppliers, 's', {});

    // 进货记录（与送货记录对称，未付款自动汇总为应付账款）
    var seenP = {};
    var purchases = Array.isArray(raw.purchases) ? raw.purchases : [];
    for (var j = 0; j < purchases.length; j++) {
      var q = purchases[j];
      if (!q || typeof q !== 'object') continue;
      if (!isValidYMD(q.date)) continue;
      var supplier = typeof q.supplier === 'string' ? q.supplier.trim().slice(0, 30) : '';
      if (!supplier) continue;
      var amt = round2(Number(q.amount));
      if (!isFinite(amt) || amt <= 0) continue;
      var pid = typeof q.id === 'string' && q.id ? q.id.slice(0, 64) : uid('p');
      if (seenP[pid]) pid = uid('p');
      seenP[pid] = true;
      var paid = !!q.paid;
      // 货品明细：每种货 {name, qty, unit, price}，老记录没有 items 时为空数组
      var items = [];
      var rawItems = Array.isArray(q.items) ? q.items : [];
      for (var ii = 0; ii < rawItems.length && items.length < 30; ii++) {
        var it = rawItems[ii];
        if (!it || typeof it !== 'object') continue;
        var iname = typeof it.name === 'string' ? it.name.trim().slice(0, 20) : '';
        if (!iname) continue;
        var iqty = round2(Number(it.qty));
        if (!isFinite(iqty) || iqty <= 0) continue;
        var iprice = round2(Number(it.price));
        if (!isFinite(iprice) || iprice < 0 || iprice > 99999999) iprice = 0;
        var iunit = typeof it.unit === 'string' ? it.unit.trim().slice(0, 4) : '';
        items.push({ name: iname, qty: iqty, unit: iunit, price: iprice });
      }
      s.purchases.push({
        id: pid,
        date: q.date,
        supplier: supplier,
        amount: amt,
        paid: paid,
        payDate: paid ? (isValidYMD(q.payDate) ? q.payDate : q.date) : '',
        note: typeof q.note === 'string' ? q.note.trim().slice(0, 120) : '',
        items: items,
        createdAt: typeof q.createdAt === 'string' && q.createdAt ? q.createdAt : q.date + 'T08:00:00.000Z'
      });
    }
    return s;
  }

  function loadState(storage) {
    try {
      var st = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
      if (!st) return null;
      var raw = st.getItem(STORAGE_KEY);
      if (!raw) return null;
      return normalizeState(JSON.parse(raw));
    } catch (e) {
      return null;
    }
  }

  function saveState(state, storage) {
    var st = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!st) return false;
    try {
      st.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      return false;
    }
  }

  /** 货品明细的简短文字，例如：大米 10袋 × ¥50、食用油 4桶 × ¥60 */
  function purchaseItemsSummary(items) {
    if (!Array.isArray(items) || !items.length) return '';
    return items.map(function (it) {
      var q = (Number(it.qty) || 0) + (it.unit || '');
      return it.name + ' ' + q + (Number(it.price) > 0 ? ' × ' + fmtMoneyShort(it.price) : '');
    }).join('、');
  }

  /** 按货品明细算合计（数量 × 单价 之和） */
  function purchaseItemsTotal(items) {
    var sum = 0;
    (items || []).forEach(function (it) {
      sum += (Number(it.qty) || 0) * (Number(it.price) || 0);
    });
    return round2(sum);
  }

  /** 切换当前使用的账本存储键（家庭账号 / 测试账号的账本分开存放，互不影响） */
  function setStorageKey(key) {
    STORAGE_KEY = (typeof key === 'string' && key) ? key : DEFAULT_STORAGE_KEY;
  }

  function getStorageKey() { return STORAGE_KEY; }

  /* ============================================================
   * 四、统计口径
   *   · 当日收入 = 门店收入 + 其他收入 + 外送收款
   *   · 外送收款 = 结清日期为当天的已结清送货金额（自动汇总，不手填）
   *   · 某月总收入 = 该月每日门店/其他收入 + 结清日期在该月的外送收款
   *   · 某月送货金额 = 送货日期在该月的送货金额合计
   *   · 未收欠款 = 所有未结清送货金额，按客户汇总
   * ============================================================ */

  function getDaily(state, ymd) {
    return (state.daily && state.daily[ymd]) || null;
  }

  function manualTotal(rec) {
    return rec ? round2((Number(rec.store) || 0) + (Number(rec.other) || 0)) : 0;
  }

  function settledOn(state, ymd) {
    var out = [];
    for (var i = 0; i < state.deliveries.length; i++) {
      var d = state.deliveries[i];
      if (d.settled && d.settleDate === ymd) out.push(d);
    }
    out.sort(function (a, b) {
      return String(a.createdAt).localeCompare(String(b.createdAt));
    });
    return out;
  }

  function receivedOn(state, ymd) {
    var total = 0;
    var items = settledOn(state, ymd);
    for (var i = 0; i < items.length; i++) total += items[i].amount;
    return round2(total);
  }

  /** 某一天的完整收入信息 */
  function dayInfo(state, ymd) {
    var rec = getDaily(state, ymd);
    var items = settledOn(state, ymd);
    var received = 0;
    for (var i = 0; i < items.length; i++) received += items[i].amount;
    var cash = rec ? round2(rec.cash || 0) : 0;
    var wechat = rec ? round2(rec.wechat || 0) : 0;
    var alipay = rec ? round2(rec.alipay || 0) : 0;
    var store = rec ? round2(rec.store || 0) : round2(cash + wechat + alipay);
    var other = rec ? round2(rec.other || 0) : 0;
    received = round2(received);
    return {
      date: ymd,
      rec: rec,
      items: items,
      cash: cash,
      wechat: wechat,
      alipay: alipay,
      store: store,
      other: other,
      received: received,
      total: round2(store + other + received),
      hasManual: !!rec
    };
  }

  /** 任意日期区间的合计（含两端） */
  function rangeTotals(state, fromYmd, toYmd) {
    var store = 0, cash = 0, wechat = 0, alipay = 0, other = 0, received = 0, manualDays = 0, settledCount = 0, deliveryTotal = 0, deliveryCount = 0;
    var i, d;
    Object.keys(state.daily).forEach(function (ymd) {
      if (ymd >= fromYmd && ymd <= toYmd) {
        var rec = state.daily[ymd];
        cash += rec.cash || 0;
        wechat += rec.wechat || 0;
        alipay += rec.alipay || 0;
        store += rec.store || 0;
        other += rec.other || 0;
        manualDays++;
      }
    });
    for (i = 0; i < state.deliveries.length; i++) {
      d = state.deliveries[i];
      if (d.settled && d.settleDate >= fromYmd && d.settleDate <= toYmd) {
        received += d.amount;
        settledCount++;
      }
      if (d.date >= fromYmd && d.date <= toYmd) {
        deliveryTotal += d.amount;
        deliveryCount++;
      }
    }
    store = round2(store);
    cash = round2(cash);
    wechat = round2(wechat);
    alipay = round2(alipay);
    other = round2(other);
    received = round2(received);
    return {
      from: fromYmd,
      to: toYmd,
      store: store,
      cash: cash,
      wechat: wechat,
      alipay: alipay,
      other: other,
      received: received,
      total: round2(store + other + received),
      manualDays: manualDays,
      settledCount: settledCount,
      deliveryTotal: round2(deliveryTotal),
      deliveryCount: deliveryCount
    };
  }

  /** 某个月的经营统计 */
  function monthStats(state, ym) {
    var from = ym + '-01';
    var to = ym + '-' + pad2(daysInMonth(ym));
    var t = rangeTotals(state, from, to);
    var unpaidAmount = 0, unpaidCount = 0, settledInMonthByDelivery = 0, settledCountByDelivery = 0;
    for (var i = 0; i < state.deliveries.length; i++) {
      var d = state.deliveries[i];
      if (d.date >= from && d.date <= to) {
        if (d.settled) {
          settledInMonthByDelivery += d.amount;
          settledCountByDelivery++;
        } else {
          unpaidAmount += d.amount;
          unpaidCount++;
        }
      }
    }
    t.ym = ym;
    t.unpaidAmount = round2(unpaidAmount);
    t.unpaidCount = unpaidCount;
    t.settledInMonthByDelivery = round2(settledInMonthByDelivery);
    t.settledCountByDelivery = settledCountByDelivery;
    return t;
  }

  /* ------------------------------------------------------------
   * 客户 / 供应商模块统计
   * ---------------------------------------------------------- */

  /** 单个客户的送货与欠款情况 */
  function customerStats(state, name, today) {
    var t = today || todayYMD();
    var out = { name: name, count: 0, total: 0, debt: 0, openCount: 0, settledCount: 0, firstDate: '', lastDate: '', ageDays: 0 };
    var list = state.deliveries || [];
    for (var i = 0; i < list.length; i++) {
      var d = list[i];
      if (d.customer !== name) continue;
      out.count++;
      out.total = round2(out.total + d.amount);
      if (!out.firstDate || d.date < out.firstDate) out.firstDate = d.date;
      if (!out.lastDate || d.date > out.lastDate) out.lastDate = d.date;
      if (d.settled) out.settledCount++;
      else {
        out.openCount++;
        out.debt = round2(out.debt + d.amount);
        var age = daysBetween(d.date, t);
        if (age > out.ageDays) out.ageDays = age;
      }
    }
    return out;
  }

  /** 客户列表：档案里有的 + 送货记录里出现过但还没建档的 */
  function customerProfiles(state, today) {
    var t = today || todayYMD();
    var map = {};
    (state.customers || []).forEach(function (c) {
      map[c.name] = { id: c.id, name: c.name, phone: c.phone || '', address: c.address || '', note: c.note || '', createdAt: c.createdAt || '' };
    });
    (state.deliveries || []).forEach(function (d) {
      if (!map[d.customer]) map[d.customer] = { id: '', name: d.customer, phone: '', address: '', note: '', createdAt: d.createdAt || '' };
    });
    return Object.keys(map).map(function (name) {
      var p = map[name], st = customerStats(state, name, t);
      return {
        id: p.id, name: p.name, phone: p.phone, address: p.address, note: p.note, createdAt: p.createdAt,
        count: st.count, total: st.total, debt: st.debt, openCount: st.openCount,
        settledCount: st.settledCount, firstDate: st.firstDate, lastDate: st.lastDate, ageDays: st.ageDays
      };
    }).sort(function (a, b) {
      if (b.debt !== a.debt) return b.debt - a.debt;
      return String(a.name).localeCompare(String(b.name), 'zh');
    });
  }

  /** 单个供应商的进货与应付情况 */
  function supplierStats(state, name, today) {
    var t = today || todayYMD();
    var out = { name: name, count: 0, total: 0, payable: 0, openCount: 0, paidCount: 0, firstDate: '', lastDate: '', ageDays: 0 };
    var list = state.purchases || [];
    for (var i = 0; i < list.length; i++) {
      var p = list[i];
      if (p.supplier !== name) continue;
      out.count++;
      out.total = round2(out.total + p.amount);
      if (!out.firstDate || p.date < out.firstDate) out.firstDate = p.date;
      if (!out.lastDate || p.date > out.lastDate) out.lastDate = p.date;
      if (p.paid) out.paidCount++;
      else {
        out.openCount++;
        out.payable = round2(out.payable + p.amount);
        var age = daysBetween(p.date, t);
        if (age > out.ageDays) out.ageDays = age;
      }
    }
    return out;
  }

  /** 供应商列表：档案里有的 + 进货记录里出现过但还没建档的 */
  function supplierProfiles(state, today) {
    var t = today || todayYMD();
    var map = {};
    (state.suppliers || []).forEach(function (s) {
      map[s.name] = { id: s.id, name: s.name, contact: s.contact || '', phone: s.phone || '', address: s.address || '', note: s.note || '', createdAt: s.createdAt || '' };
    });
    (state.purchases || []).forEach(function (p) {
      if (!map[p.supplier]) map[p.supplier] = { id: '', name: p.supplier, contact: '', phone: '', address: '', note: '', createdAt: p.createdAt || '' };
    });
    return Object.keys(map).map(function (name) {
      var p = map[name], st = supplierStats(state, name, t);
      return {
        id: p.id, name: p.name, contact: p.contact, phone: p.phone, address: p.address, note: p.note, createdAt: p.createdAt,
        count: st.count, total: st.total, payable: st.payable, openCount: st.openCount,
        paidCount: st.paidCount, firstDate: st.firstDate, lastDate: st.lastDate, ageDays: st.ageDays
      };
    }).sort(function (a, b) {
      if (b.payable !== a.payable) return b.payable - a.payable;
      return String(a.name).localeCompare(String(b.name), 'zh');
    });
  }

  /** 应付账款汇总 */
  function payablesSummary(state, today) {
    var list = supplierProfiles(state, today);
    var out = { total: 0, suppliers: 0, count: 0, list: [] };
    list.forEach(function (s) {
      if (s.payable > 0) {
        out.total = round2(out.total + s.payable);
        out.suppliers++;
        out.count += s.openCount;
        out.list.push(s);
      }
    });
    out.list.sort(function (a, b) { return b.payable - a.payable; });
    return out;
  }

  /** 本月 / 指定月进货金额 */
  function purchaseMonthTotal(state, ym) {
    var sum = 0;
    (state.purchases || []).forEach(function (p) {
      if (String(p.date).slice(0, 7) === ym) sum = round2(sum + p.amount);
    });
    return sum;
  }

  /** 最近 N 天（含结束日）的逐日数据，从早到晚 */
  function dailySeries(state, endYmd, days) {
    var out = [];
    for (var i = days - 1; i >= 0; i--) {
      var ymd = addDays(endYmd, -i);
      var info = dayInfo(state, ymd);
      out.push({
        date: ymd,
        store: info.store,
        other: info.other,
        received: info.received,
        total: info.total,
        hasManual: info.hasManual,
        receivedCount: info.items.length
      });
    }
    return out;
  }

  /** 最近 N 个月（含结束月）的逐月数据，从早到晚 */
  function monthSeries(state, endYm, count) {
    var out = [];
    for (var i = count - 1; i >= 0; i--) {
      var ym = addMonths(endYm, -i);
      var st = monthStats(state, ym);
      out.push({
        ym: ym,
        label: monthShortCN(ym),
        store: st.store,
        other: st.other,
        received: st.received,
        total: st.total,
        deliveryTotal: st.deliveryTotal,
        deliveryCount: st.deliveryCount,
        unpaidAmount: st.unpaidAmount
      });
    }
    return out;
  }

  /** 送货记录筛选与排序：日期倒序、同日按录入时间倒序 */
  function deliveryList(state, opts) {
    opts = opts || {};
    var status = opts.status || 'all';
    var month = opts.month || 'all';
    var kw = (opts.keyword || '').trim().toLowerCase();
    var out = state.deliveries.filter(function (d) {
      if (status === 'unsettled' && d.settled) return false;
      if (status === 'settled' && !d.settled) return false;
      if (month !== 'all' && monthOf(d.date) !== month) return false;
      if (kw) {
        var hay = (d.customer + ' ' + d.note + ' ' + d.amount).toLowerCase();
        if (hay.indexOf(kw) === -1) return false;
      }
      return true;
    });
    out.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });
    return out;
  }

  /** 根据历史记录推荐客户（最近送过货的排前面） */
  function customerSuggestions(state, limit) {
    var map = {};
    state.deliveries.forEach(function (d) {
      var m = map[d.customer] || (map[d.customer] = { name: d.customer, count: 0, lastDate: '', total: 0 });
      m.count++;
      m.total = round2(m.total + d.amount);
      if (d.date > m.lastDate) m.lastDate = d.date;
    });
    var arr = Object.keys(map).map(function (k) { return map[k]; });
    arr.sort(function (a, b) {
      if (a.lastDate !== b.lastDate) return a.lastDate < b.lastDate ? 1 : -1;
      return b.count - a.count;
    });
    return arr.slice(0, limit || 8);
  }

  /** 欠款按客户汇总，欠得多的排前面 */
  function debtsByCustomer(state, today) {
    var todayStr = today || todayYMD();
    var map = {};
    state.deliveries.forEach(function (d) {
      if (d.settled) return;
      var m = map[d.customer];
      if (!m) m = map[d.customer] = { customer: d.customer, amount: 0, count: 0, oldestDate: d.date, latestDate: d.date, items: [] };
      m.amount = round2(m.amount + d.amount);
      m.count++;
      m.items.push(d);
      if (d.date < m.oldestDate) m.oldestDate = d.date;
      if (d.date > m.latestDate) m.latestDate = d.date;
    });
    var arr = Object.keys(map).map(function (k) {
      var m = map[k];
      m.items.sort(function (a, b) {
        if (a.date !== b.date) return a.date < b.date ? -1 : 1;
        return String(a.createdAt).localeCompare(String(b.createdAt));
      });
      m.ageDays = Math.max(0, daysBetween(m.oldestDate, todayStr));
      return m;
    });
    arr.sort(function (a, b) {
      if (b.amount !== a.amount) return b.amount - a.amount;
      return b.ageDays - a.ageDays;
    });
    return arr;
  }

  function debtSummary(state, today) {
    var list = debtsByCustomer(state, today);
    var total = 0, count = 0;
    list.forEach(function (c) { total += c.amount; count += c.count; });
    return { total: round2(total), count: count, customers: list.length, list: list };
  }

  /** 欠款账龄分布：30 天内 / 31–60 天 / 60 天以上 */
  function agingBuckets(state, today) {
    var todayStr = today || todayYMD();
    var buckets = [
      { key: 'd30', label: '30 天内', amount: 0, count: 0 },
      { key: 'd60', label: '31–60 天', amount: 0, count: 0 },
      { key: 'd90', label: '60 天以上', amount: 0, count: 0 }
    ];
    state.deliveries.forEach(function (d) {
      if (d.settled) return;
      var age = Math.max(0, daysBetween(d.date, todayStr));
      var idx = age <= 30 ? 0 : age <= 60 ? 1 : 2;
      buckets[idx].amount = round2(buckets[idx].amount + d.amount);
      buckets[idx].count++;
    });
    return buckets;
  }

  /** 账本整体情况（首次使用清单等地方用） */
  function overallStats(state, today) {
    var todayStr = today || todayYMD();
    var debt = debtSummary(state, todayStr);
    var ym = monthOf(todayStr);
    var m = monthStats(state, ym);
    return {
      deliveryCount: state.deliveries.length,
      settledCount: state.deliveries.filter(function (d) { return d.settled; }).length,
      unsettledCount: state.deliveries.filter(function (d) { return !d.settled; }).length,
      manualDays: Object.keys(state.daily).length,
      totalRecords: state.deliveries.length + Object.keys(state.daily).length,
      debtTotal: debt.total,
      debtCustomers: debt.customers,
      monthTotal: m.total
    };
  }

  /* ============================================================
   * 五、示例数据（只在“示例预览”里使用，不会写入本地账本）
   * ============================================================ */

  function mulberry32(a) {
    return function () {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pickWeighted(rnd, list, weightOf) {
    var total = 0, i;
    for (i = 0; i < list.length; i++) total += weightOf(list[i]);
    var r = rnd() * total;
    for (i = 0; i < list.length; i++) {
      r -= weightOf(list[i]);
      if (r <= 0) return list[i];
    }
    return list[list.length - 1];
  }

  function generateSampleData(todayYmd) {
    var today = todayYmd || todayYMD();
    var rnd = mulberry32(20261221);
    var state = emptyState(new Date().toISOString());
    state.shopName = '我家超市';
    state.onboarded = true;
    state.deliveries = [];
    state.daily = {};

    var CUSTOMERS = [
      {
        name: '李记饭店', weight: 5, low: 260, high: 520, lateRate: 0.1,
        notes: ['啤酒 12 箱、饮料 8 件', '大米 4 袋、食用油 2 桶', '调味料一批', '矿泉水 15 箱、可乐 6 件']
      },
      {
        name: '工地食堂（张叔）', weight: 4, low: 480, high: 960, lateRate: 0.34,
        notes: ['大米 10 袋、油 4 桶', '面粉 8 袋、挂面 3 箱', '蔬菜筐 6 箱、调料一批', '矿泉水 20 箱']
      },
      {
        name: '刘姐早餐店', weight: 3, low: 120, high: 280, lateRate: 0.12,
        notes: ['豆浆粉 2 箱、白糖 1 袋', '鸡蛋 3 箱', '面粉 4 袋、酵母 1 箱']
      },
      {
        name: '王阿姨', weight: 2.5, low: 45, high: 150, lateRate: 0.22,
        notes: ['酱油、醋各 1 箱', '洗衣粉 2 袋、牙膏 2 盒', '给孙子带的零食', '食用油 2 桶']
      },
      {
        name: '陈师傅', weight: 2, low: 90, high: 260, lateRate: 0.15,
        notes: ['烟酒一批', '矿泉水 5 箱、可乐 3 件', '茶叶 2 盒、饮料 4 件']
      },
      {
        name: '幸福小区门卫', weight: 1.5, low: 60, high: 160, lateRate: 0.1,
        notes: ['桶装水 6 桶', '方便面 2 箱、火腿肠 1 箱']
      }
    ];

    var dayNotes = ['', '', '', '', '', '', '', '', '', '', '进了新货，卖得不错', '周末人多', '旁边学校放学，人多', '下雨，人少一些'];
    var DAYS_BACK = 176;
    var i, d;

    // ---- 1. 每日门店收入（近半年，带缓慢增长、周末与节令波动）----
    for (i = DAYS_BACK; i >= 0; i--) {
      var ymd = addDays(today, -i);
      var dt = parseYMD(ymd);
      var dow = dt.getDay();
      var monthNum = dt.getMonth() + 1;
      var weekend = dow === 0 || dow === 6;
      var growth = 1 + ((DAYS_BACK - i) / DAYS_BACK) * 0.16;
      var season = monthNum === 12 ? 1.08 : (monthNum === 11 ? 1.03 : (monthNum === 7 || monthNum === 8 ? 1.05 : 1));
      var base = 1060 * growth * season * (weekend ? 1.24 : (dow === 5 ? 1.1 : (dow === 1 ? 0.93 : 1)));
      var store = i === 0 ? 1268 : Math.round(base * (0.86 + rnd() * 0.3));
      var cash = Math.round(store * (0.28 + rnd() * 0.14));
      var wechat = Math.round((store - cash) * (0.6 + rnd() * 0.2));
      var alipay = store - cash - wechat;
      var other = rnd() < 0.16 ? Math.round((15 + rnd() * 60) / 5) * 5 : 0;
      var note = dayNotes[Math.floor(rnd() * dayNotes.length)];
      state.daily[ymd] = {
        cash: cash,
        wechat: wechat,
        alipay: alipay,
        store: store,
        other: other,
        note: note,
        updatedAt: ymd + 'T20:30:00.000Z'
      };
    }

    // ---- 2. 送货记录（近半年，约八成已结清，留有少量旧账和新欠）----
    var seq = 0;
    var forceCount = {};
    function makeId() {
      seq++;
      return 's_' + String(seq).padStart(4, '0');
    }
    function addDelivery(rec) {
      state.deliveries.push({
        id: makeId(),
        date: rec.date,
        customer: rec.customer,
        amount: round2(rec.amount),
        settled: rec.settled,
        settleDate: rec.settled ? rec.settleDate : '',
        note: rec.note || '',
        createdAt: rec.date + 'T' + pad2(rec.hour || 9) + ':' + pad2(rec.minute || 0) + ':00.000Z'
      });
    }

    for (var ago = 172; ago >= 0; ago--) {
      var dDate = addDays(today, -ago);
      var dd = parseYMD(dDate);
      var isWeekend = dd.getDay() === 0 || dd.getDay() === 6;
      var p = isWeekend ? 0.82 : 0.56;
      var count = 0;
      if (rnd() < p) count = 1;
      if (rnd() < p * 0.22) count = 2;

      for (var k = 0; k < count; k++) {
        var c = pickWeighted(rnd, CUSTOMERS, function (x) { return x.weight; });
        var amount = Math.round((c.low + rnd() * (c.high - c.low)) / 10) * 10;
        var noteIdx = Math.floor(rnd() * c.notes.length);
        var settled = false;
        var settleDate = '';

        var delay = 1 + Math.floor(rnd() * 11); // 送货后 1–11 天结清
        var delay = 1 + Math.floor(rnd() * 11); // 送货后 1–11 天结清
        var forceOldDebt = false;
        // 每家最多留 1–2 笔故意拖欠的账，用来演示“欠款汇总”的账龄提醒
        var forced = forceCount[c.name] || 0;
        if (c.name === '工地食堂（张叔）' && ago >= 36 && ago <= 66 && forced < 1 && rnd() < 0.06) {
          forceOldDebt = true; forceCount[c.name] = forced + 1;
        } else if (c.name === '王阿姨' && ago >= 10 && ago <= 22 && forced < 2 && rnd() < 0.06) {
          forceOldDebt = true; forceCount[c.name] = forced + 1;
        } else if (c.name === '李记饭店' && ago >= 31 && ago <= 55 && forced < 1 && rnd() < 0.05) {
          forceOldDebt = true; forceCount[c.name] = forced + 1;
        }

        if (!forceOldDebt) {
          if (ago === 0) {
            settled = rnd() < 0.42;
            settleDate = settled ? dDate : '';
          } else if (delay <= ago) {
            settled = ago > 100 ? true : rnd() < (1 - c.lateRate * 0.12);
            if (settled) settleDate = addDays(dDate, delay);
          }
        }

        addDelivery({
          date: dDate,
          customer: c.name,
          amount: amount,
          settled: settled,
          settleDate: settleDate,
          note: c.notes[noteIdx],
          hour: 8 + k * 3 + Math.floor(rnd() * 3),
          minute: Math.floor(rnd() * 4) * 15
        });
      }
    }

    // ---- 3. 保证今天有内容可看：两笔今天到账、一笔今天新送未结 ----
    addDelivery({
      date: addDays(today, -2),
      customer: '李记饭店',
      amount: 360,
      settled: true,
      settleDate: today,
      note: '啤酒 10 箱、饮料 6 件',
      hour: 10, minute: 20
    });
    addDelivery({
      date: addDays(today, -1),
      customer: '刘姐早餐店',
      amount: 168,
      settled: true,
      settleDate: today,
      note: '鸡蛋 2 箱、面粉 3 袋',
      hour: 9, minute: 10
    });
    addDelivery({
      date: today,
      customer: '王阿姨',
      amount: 86,
      settled: false,
      settleDate: '',
      note: '酱油、洗衣液等日用品',
      hour: 15, minute: 30
    });

    // ---- 4. 客户档案：从送货记录自动生成，带联系方式 ----
    var custNames = [];
    state.deliveries.forEach(function (d) {
      if (custNames.indexOf(d.customer) < 0) custNames.push(d.customer);
    });
    var custPhones = ['13800138000', '13900139000', '13700137000', '13600136000', '13500135000'];
    var custNotes = ['常来，送货前先打电话', '喜欢月底一起结', '一般上午送货', '备注：门口有小台阶', ''];
    state.customers = custNames.map(function (name, idx) {
      return {
        id: 'c_' + String(idx + 1).padStart(3, '0'),
        name: name,
        phone: custPhones[idx % custPhones.length],
        address: '幸福小区 ' + (idx + 1) + ' 号',
        note: custNotes[idx % custNotes.length],
        createdAt: state.createdAt
      };
    });

    // ---- 5. 供应商档案 ----
    var suppDefs = [
      { name: '福源批发部', low: 420, high: 1600, note: '粮油烟酒，周一周四送货' },
      { name: '文具日用百货', low: 180, high: 720, note: '小百货，可微信下单' },
      { name: '鲜果蔬菜直供', low: 260, high: 980, note: '当天到货，隔天结' },
      { name: '饮料冷饮批发', low: 380, high: 1280, note: '夏天送得多' },
      { name: '恒信调味品', low: 150, high: 640, note: '调料、干货' }
    ];
    state.suppliers = suppDefs.map(function (s, idx) {
      return {
        id: 's_' + String(idx + 1).padStart(3, '0'),
        name: s.name,
        contact: ['王经理', '李老板', '陈师傅', '刘姐', '赵经理'][idx],
        phone: custPhones[(idx + 2) % custPhones.length],
        address: '批发市场 ' + (idx + 1) + ' 排',
        note: s.note,
        createdAt: state.createdAt
      };
    });

    // ---- 6. 进货记录：近半年，大部分已付款，留少量应付；每笔带 2–3 种货品明细 ----
    var purchaseNotes = ['大米 10 袋、油 4 桶', '饮料 8 箱', '蔬菜一批', '调味品补货', '纸巾洗化用品', '文具小百货'];
    var suppGoods = {
      '福源批发部': [['大米', '袋', 118], ['食用油', '桶', 72], ['面粉', '袋', 98], ['挂面', '箱', 55]],
      '文具日用百货': [['抽纸', '提', 26], ['洗衣液', '桶', 42], ['牙膏', '盒', 15], ['洗洁精', '桶', 18], ['笔记本', '本', 6]],
      '鲜果蔬菜直供': [['土豆', '袋', 65], ['白菜', '筐', 48], ['西红柿', '筐', 85], ['黄瓜', '筐', 60], ['鸡蛋', '箱', 128]],
      '饮料冷饮批发': [['矿泉水', '箱', 28], ['可乐', '箱', 58], ['果汁', '箱', 62], ['冰红茶', '箱', 48], ['雪糕', '箱', 95]],
      '恒信调味品': [['酱油', '箱', 75], ['陈醋', '箱', 65], ['食盐', '袋', 35], ['白糖', '袋', 42], ['味精', '袋', 58]]
    };
    var pseq = 0;
    for (var ago2 = 170; ago2 >= 0; ago2--) {
      if (rnd() < 0.55) continue;
      var pDate = addDays(today, -ago2);
      var def = suppDefs[Math.floor(rnd() * suppDefs.length)];
      var goods = suppGoods[def.name] || suppGoods['福源批发部'];
      var itemCount = 2 + Math.floor(rnd() * 2);
      var picked = {};
      var items = [];
      while (items.length < itemCount) {
        var gi = Math.floor(rnd() * goods.length);
        if (picked[gi]) continue;
        picked[gi] = true;
        var g = goods[gi];
        items.push({ name: g[0], qty: 1 + Math.floor(rnd() * 8), unit: g[1], price: g[2] });
      }
      var amt = round2(items.reduce(function (sum, it) { return sum + it.qty * it.price; }, 0));
      var delay = 1 + Math.floor(rnd() * 12);
      var paid = ago2 > delay ? rnd() < 0.74 : rnd() < 0.25;
      var payDate = '';
      if (paid) {
        payDate = addDays(pDate, delay);
        if (payDate > today) payDate = today;
      }
      pseq++;
      state.purchases.push({
        id: 'p_' + String(pseq).padStart(4, '0'),
        date: pDate,
        supplier: def.name,
        amount: amt,
        paid: paid,
        payDate: payDate,
        note: purchaseNotes[Math.floor(rnd() * purchaseNotes.length)],
        items: items,
        createdAt: pDate + 'T' + pad2(8 + Math.floor(rnd() * 8)) + ':' + pad2(Math.floor(rnd() * 4) * 15) + ':00.000Z'
      });
    }

    return state;
  }

  /* ============================================================
   * 六、导出 / 导入
   * ============================================================ */

  function csvCell(v) {
    var s = v == null ? '' : String(v);
    if (/[",\r\n]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  function toCSV(rows) {
    return '\uFEFF' + rows.map(function (r) {
      return r.map(csvCell).join(',');
    }).join('\r\n') + '\r\n';
  }

  /** 送货记录表：字段与原始表格一致（未收金额自动计算） */
  function csvDeliveries(state) {
    var rows = [['日期', '客户名', '送货金额', '是否结清', '结清日期', '未收金额', '备注']];
    var list = state.deliveries.slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return String(a.createdAt).localeCompare(String(b.createdAt));
    });
    list.forEach(function (d) {
      rows.push([
        d.date,
        d.customer,
        d.amount.toFixed(2),
        d.settled ? '已结清' : '未结清',
        d.settled ? d.settleDate : '',
        d.settled ? '0.00' : d.amount.toFixed(2),
        d.note || ''
      ]);
    });
    return toCSV(rows);
  }

  /** 每日收入表：含自动汇总的外送收款 */
  function csvDaily(state) {
    var rows = [['日期', '现金', '微信收款', '支付宝收款', '门店收入合计', '其他收入', '外送收款', '当日合计', '备注']];
    var dates = {};
    Object.keys(state.daily).forEach(function (ymd) { dates[ymd] = true; });
    state.deliveries.forEach(function (d) {
      if (d.settled && d.settleDate) dates[d.settleDate] = true;
    });
    Object.keys(dates).sort().forEach(function (ymd) {
      var info = dayInfo(state, ymd);
      rows.push([
        ymd,
        info.cash.toFixed(2),
        info.wechat.toFixed(2),
        info.alipay.toFixed(2),
        info.store.toFixed(2),
        info.other.toFixed(2),
        info.received.toFixed(2),
        info.total.toFixed(2),
        info.rec && info.rec.note ? info.rec.note : ''
      ]);
    });
    return toCSV(rows);
  }

  /** 进货记录表：未付金额自动计算 */
  function csvPurchases(state) {
    var rows = [['日期', '供应商', '进货金额', '是否付款', '付款日期', '未付金额', '备注']];
    var list = (state.purchases || []).slice().sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return String(a.createdAt).localeCompare(String(b.createdAt));
    });
    list.forEach(function (p) {
      rows.push([
        p.date, p.supplier, p.amount.toFixed(2), p.paid ? '已付款' : '未付款',
        p.paid ? p.payDate : '', p.paid ? '0.00' : p.amount.toFixed(2), p.note || ''
      ]);
    });
    return toCSV(rows);
  }

  function buildBackup(state) {
    return {
      app: APP_ID,
      version: DATA_VERSION,
      exportedAt: new Date().toISOString(),
      data: cloneState(state)
    };
  }

  /** 解析备份文本，失败时抛出带中文说明的错误 */
  function parseBackup(text) {
    var parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      throw new Error('这个文件不是有效的备份文件');
    }
    var candidate = parsed && parsed.app === APP_ID && parsed.data ? parsed.data : parsed;
    if (!candidate || typeof candidate !== 'object' || (!Array.isArray(candidate.deliveries) && (!candidate.daily || typeof candidate.daily !== 'object'))) {
      throw new Error('备份文件里没有找到账本数据');
    }
    var state = normalizeState(candidate);
    state.onboarded = true;
    return state;
  }

  /* ============================================================
   * 七、头像配色（按客户名固定取色）
   * ============================================================ */

  var AVATAR_COLORS = [
    { bg: '#FDE3D3', fg: '#A8431A' },
    { bg: '#E2F4EA', fg: '#0E6B45' },
    { bg: '#E6EEFC', fg: '#2A55A6' },
    { bg: '#FCEFD2', fg: '#855607' },
    { bg: '#F1E6FA', fg: '#663594' },
    { bg: '#FCE3EC', fg: '#A02C56' },
    { bg: '#E0F3F5', fg: '#0B6470' }
  ];

  function avatarColor(name) {
    var s = String(name || '');
    var h = 0;
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return AVATAR_COLORS[h % AVATAR_COLORS.length];
  }

  /* ============================================================
   * 导出 API
   * ============================================================ */

  var api = {
    STORAGE_KEY: STORAGE_KEY, DEFAULT_STORAGE_KEY: DEFAULT_STORAGE_KEY,
    setStorageKey: setStorageKey, getStorageKey: getStorageKey,
    APP_ID: APP_ID,
    DATA_VERSION: DATA_VERSION,
    // 日期
    pad2: pad2, toYMD: toYMD, parseYMD: parseYMD, isValidYMD: isValidYMD, todayYMD: todayYMD,
    addDays: addDays, daysBetween: daysBetween, monthOf: monthOf, addMonths: addMonths,
    daysInMonth: daysInMonth, weekdayCN: weekdayCN, dateCN: dateCN, dateFullCN: dateFullCN,
    monthCN: monthCN, monthShortCN: monthShortCN, relDayCN: relDayCN,
    // 金额
    round2: round2, fmtNum: fmtNum, fmtMoney: fmtMoney, fmtMoneyShort: fmtMoneyShort,
    fmtCompact: fmtCompact, fmtInput: fmtInput, parseAmount: parseAmount, fmtPercent: fmtPercent,
    // 账本
    uid: uid, emptyState: emptyState, cloneState: cloneState, normalizeState: normalizeState,
    loadState: loadState, saveState: saveState,
    // 统计
    getDaily: getDaily, manualTotal: manualTotal, settledOn: settledOn, receivedOn: receivedOn,
    dayInfo: dayInfo, rangeTotals: rangeTotals, monthStats: monthStats, dailySeries: dailySeries,
    monthSeries: monthSeries, deliveryList: deliveryList, customerSuggestions: customerSuggestions,
    debtsByCustomer: debtsByCustomer, debtSummary: debtSummary, agingBuckets: agingBuckets,
    overallStats: overallStats,
    // 客户 / 供应商 / 进货
    customerStats: customerStats, customerProfiles: customerProfiles,
    supplierStats: supplierStats, supplierProfiles: supplierProfiles,
    payablesSummary: payablesSummary, purchaseMonthTotal: purchaseMonthTotal,
    purchaseItemsSummary: purchaseItemsSummary, purchaseItemsTotal: purchaseItemsTotal,
    // 示例与导入导出
    generateSampleData: generateSampleData, csvDeliveries: csvDeliveries, csvDaily: csvDaily,
    csvPurchases: csvPurchases, buildBackup: buildBackup, parseBackup: parseBackup, avatarColor: avatarColor
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.SMStore = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
