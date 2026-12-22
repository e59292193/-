/*!
 * 我家超市账本 · 页面与交互
 * 纯原生 JS，无需构建；数据保存在浏览器 localStorage，打开页面自动登录家庭固定账号并同步到云端，示例模式只在内存中。
 */
(function () {
  'use strict';

  var S = window.SMStore;
  var C = window.SMCharts;

  /* ============================================================
   * 0. 基础工具
   * ============================================================ */

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function icon(name, extraClass) {
    return '<svg class="ico' + (extraClass ? ' ' + extraClass : '') + '" aria-hidden="true"><use href="#i-' + name + '"></use></svg>';
  }

  function getToday() { return S.todayYMD(); }
  function nowIso() { return new Date().toISOString(); }

  var isFinePointer = false;
  try { isFinePointer = !!(window.matchMedia && window.matchMedia('(pointer: fine)').matches); } catch (e) { isFinePointer = false; }

  function splitMoney(n) {
    var parts = S.fmtNum(n).split('.');
    return { main: parts[0], dec: parts[1] === '00' ? '' : parts[1] };
  }

  function pctAbs(x) {
    return (Math.abs(x) * 100).toFixed(1).replace(/\.0$/, '') + '%';
  }

  function sharePct(v, total) {
    if (!(total > 0) || !(v > 0)) return '0%';
    var p = (v / total) * 100;
    var txt = p.toFixed(1).replace(/\.0$/, '');
    if (txt === '0' && p > 0) txt = '0.1';
    return txt + '%';
  }

  function centerMoney(total) {
    if (total >= 100000) return '¥' + S.fmtCompact(total);
    return S.fmtMoneyShort(total);
  }

  function kpiMoney(n) {
    if (n >= 1000000) return '¥' + S.fmtCompact(n);
    return S.fmtMoneyShort(n);
  }

  function avatarHTML(name, cls) {
    var color = S.avatarColor(name);
    var ch = '客';
    try {
      var arr = Array.from(String(name || '').trim());
      if (arr.length) ch = arr[0];
    } catch (e) { ch = String(name || '客').charAt(0) || '客'; }
    return '<span class="avatar' + (cls ? ' ' + cls : '') + '" style="background:' + color.bg + ';color:' + color.fg + '" aria-hidden="true">' + esc(ch) + '</span>';
  }

  function ageText(days) { return days <= 0 ? '今天送的' : '已欠 ' + days + ' 天'; }
  function ageClass(days) { return days > 30 ? 'age-danger' : (days > 14 ? 'age-warn' : ''); }

  /* 空状态插画（内联 SVG，离线也能显示） */
  var ART = {
    chart: '<svg viewBox="0 0 160 96" fill="none" aria-hidden="true">' +
      '<rect x="18" y="58" width="18" height="28" rx="6" fill="#FAD9C6"/>' +
      '<rect x="44" y="42" width="18" height="44" rx="6" fill="#F6BE9E"/>' +
      '<rect x="70" y="50" width="18" height="36" rx="6" fill="#CBE7D7"/>' +
      '<rect x="96" y="28" width="18" height="58" rx="6" fill="#F26B38"/>' +
      '<rect x="122" y="38" width="18" height="48" rx="6" fill="#CBE7D7"/>' +
      '<path d="M12 88h136" stroke="#E6DACB" stroke-width="2" stroke-linecap="round" stroke-dasharray="2 6"/>' +
      '<circle cx="128" cy="17" r="10" fill="#FFF1E7"/>' +
      '<path d="M124 17h8M128 13v8" stroke="#E8632A" stroke-width="2.2" stroke-linecap="round"/></svg>',
    receipt: '<svg viewBox="0 0 140 116" fill="none" aria-hidden="true">' +
      '<ellipse cx="70" cy="104" rx="46" ry="7" fill="#EFE5D7"/>' +
      '<rect x="34" y="14" width="72" height="84" rx="12" fill="#fff" stroke="#EADCCC" stroke-width="2.5"/>' +
      '<path d="M46 32h48M46 44h30M46 68h48M46 80h22" stroke="#E4D7C7" stroke-width="4" stroke-linecap="round"/>' +
      '<circle cx="90" cy="64" r="22" fill="#FFF1E7" stroke="#F8C9AD" stroke-width="2"/>' +
      '<text x="90" y="71.5" text-anchor="middle" font-size="23" font-weight="800" fill="#E8632A">¥</text>' +
      '<path d="M22 26c1.2 6.4 4 9.2 10.4 10.4C26 37.6 23.2 40.4 22 46.8 20.8 40.4 18 37.6 11.6 36.4 18 35.2 20.8 32.4 22 26Z" fill="#F6C6A6"/></svg>',
    box: '<svg viewBox="0 0 140 116" fill="none" aria-hidden="true">' +
      '<ellipse cx="70" cy="104" rx="48" ry="7" fill="#EFE5D7"/>' +
      '<path d="M30 48 70 30l40 18v42L70 108 30 90V48Z" fill="#FFF4E7" stroke="#EBD7C2" stroke-width="2.5" stroke-linejoin="round"/>' +
      '<path d="M30 48l40 18 40-18M70 66v42" stroke="#EBD7C2" stroke-width="2.5" stroke-linejoin="round"/>' +
      '<path d="M50 39l40 18" stroke="#F26B38" stroke-width="5" stroke-linecap="round"/>' +
      '<rect x="82" y="58" width="26" height="18" rx="6" fill="#fff" stroke="#F3D5BF" stroke-width="2"/>' +
      '<path d="M89 67h12" stroke="#E8632A" stroke-width="2.4" stroke-linecap="round"/></svg>',
    check: '<svg viewBox="0 0 140 116" fill="none" aria-hidden="true">' +
      '<ellipse cx="70" cy="104" rx="44" ry="7" fill="#E3F1E8"/>' +
      '<circle cx="70" cy="56" r="38" fill="#E5F5EC"/>' +
      '<circle cx="70" cy="56" r="27" fill="#fff" stroke="#BFE3D1" stroke-width="2.5"/>' +
      '<path d="m58 56.5 8.5 8.5L83 48.5" stroke="#178C5C" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M112 24c1.3 6.8 4.3 9.8 11.1 11.1-6.8 1.3-9.8 4.3-11.1 11.1-1.3-6.8-4.3-9.8-11.1-11.1 6.8-1.3 9.8-4.3 11.1-11.1Z" fill="#F5C78A"/>' +
      '<circle cx="24" cy="38" r="5" fill="#FAD9C6"/>' +
      '<circle cx="116" cy="80" r="4" fill="#CBE7D7"/></svg>',
    search: '<svg viewBox="0 0 140 116" fill="none" aria-hidden="true">' +
      '<ellipse cx="70" cy="104" rx="44" ry="7" fill="#EFE5D7"/>' +
      '<rect x="30" y="34" width="80" height="62" rx="14" fill="#FFF7EE" stroke="#EBD9C5" stroke-width="2.5"/>' +
      '<path d="M44 54h52M44 68h34M44 82h22" stroke="#E7D6C3" stroke-width="4" stroke-linecap="round"/>' +
      '<circle cx="88" cy="66" r="20" fill="#fff" stroke="#F1B58F" stroke-width="4"/>' +
      '<path d="m103 81 13 13" stroke="#E8632A" stroke-width="5" stroke-linecap="round"/>' +
      '<path d="M82 66h12" stroke="#E8632A" stroke-width="3" stroke-linecap="round"/></svg>'
  };

  function emptyHTML(o) {
    return '<div class="empty">' +
      '<div class="empty-art">' + o.art + '</div>' +
      '<div class="empty-title">' + esc(o.title) + '</div>' +
      (o.text ? '<p class="empty-text">' + esc(o.text) + '</p>' : '') +
      (o.actions ? '<div class="empty-actions">' + o.actions + '</div>' : '') +
      '</div>';
  }

  /* ============================================================
   * 1. 应用状态
   * ============================================================ */

  var ROUTES = ['home', 'income', 'deliveries', 'debts', 'customers', 'suppliers', 'more'];

  var realState = null;   // 真正保存在本机的账本
  var state = null;       // 当前展示的账本（示例模式下是内存副本）
  var isDemo = false;
  var route = 'home';
  var sheetOpen = false;
  var sheetLastFocus = null;
  var undoSnapshot = null;
  var toastTimer = null;
  var scan = null;          // 货单照片识别状态（只在当前页面内存里，不上传照片）
  var scanPreviewUrl = '';
  var scanSeq = 0;          // 每次重新选照片都换新编号，旧的识别结果/超时回调自动作废
  var pendingScanEditId = ''; // 从“修改进货记录”里点拍照时记住正在改哪一笔，识别后填回同一笔

  // 账号（两本账分开保存在 localStorage，互不影响）
  var ACCOUNT_KEY = 'family-supermarket-book-account-v1';
  var FAMILY_STORAGE_KEY = 'family-supermarket-book-v1';
  var TEST_STORAGE_KEY = 'family-supermarket-book-test-v1';
  var TEST_SEED_KEY = 'family-supermarket-book-test-seed-v1';
  var TEST_SEED_VERSION = 'sample-2';
  var currentAccount = 'family'; // 'family' 家庭账号（同步云端） | 'test' 测试账号（只存本机，不同步）

  /** 测试账号示例账本：近半年每日收入、送货、欠款、客户/供应商、带货品明细的进货记录 */
  function buildTestSampleState() {
    var s = S.generateSampleData(getToday());
    s.shopName = '测试超市';
    s.onboarded = true;
    s.createdAt = nowIso();
    s.updatedAt = nowIso();
    s.lastBackupAt = '';
    return s;
  }

  function readTestSeed() {
    try { return localStorage.getItem(TEST_SEED_KEY) || ''; } catch (e) { return ''; }
  }

  function markTestSeeded() {
    try { localStorage.setItem(TEST_SEED_KEY, TEST_SEED_VERSION); } catch (e) {}
  }

  /** 读取测试账号账本：第一次用（或旧版测试数据还没换）时，自动填入一份完整示例数据 */
  function loadTestState() {
    var saved = S.loadState();
    if (saved && saved.onboarded && readTestSeed() === TEST_SEED_VERSION) return saved;
    saved = buildTestSampleState();
    S.saveState(saved);
    markTestSeeded();
    return saved;
  }

  function readAccountPref() {
    try { return localStorage.getItem(ACCOUNT_KEY) === 'test' ? 'test' : 'family'; } catch (e) { return 'family'; }
  }
  function saveAccountPref(name) {
    try { localStorage.setItem(ACCOUNT_KEY, name); } catch (e) {}
  }

  // 货单识别方式：'cloud' AI 高精度（DeepSeek，需联网） | 'local' 仅本机识字（照片不上传）
  var SCAN_MODE_KEY = 'family-supermarket-book-scan-mode-v1';
  function getScanMode() {
    try { return localStorage.getItem(SCAN_MODE_KEY) === 'local' ? 'local' : 'cloud'; } catch (e) { return 'cloud'; }
  }
  function setScanMode(mode) {
    try { localStorage.setItem(SCAN_MODE_KEY, mode === 'local' ? 'local' : 'cloud'); } catch (e) {}
  }

  var ui = {
    incomeMonth: S.monthOf(getToday()),
    trendRange: '14',
    deliveryStatus: 'all',
    deliveryMonth: 'all',
    deliveryKeyword: '',
    deliveryLimit: 30,
    customerKeyword: '',
    supplierKeyword: '',
    supplierTab: 'suppliers',
    supplierStatus: 'all',
    supplierLimit: 30,
    debtOpen: {},
    debtInit: false,
    hideChecklist: false,
    hideNudge: false
  };

  function currentRoute() {
    var h = String(location.hash || '').replace(/^#\/?/, '').split('?')[0];
    return ROUTES.indexOf(h) >= 0 ? h : 'home';
  }

  function resetUiAfterDataChange() {
    ui.incomeMonth = S.monthOf(getToday());
    ui.deliveryStatus = 'all';
    ui.deliveryMonth = 'all';
    ui.deliveryKeyword = '';
    ui.deliveryLimit = 30;
    ui.customerKeyword = '';
    ui.supplierKeyword = '';
    ui.supplierTab = 'suppliers';
    ui.supplierStatus = 'all';
    ui.supplierLimit = 30;
    ui.debtOpen = {};
    ui.debtInit = false;
    ui.hideChecklist = false;
    ui.hideNudge = false;
  }

  function findDelivery(id) {
    for (var i = 0; i < state.deliveries.length; i++) {
      if (state.deliveries[i].id === id) return state.deliveries[i];
    }
    return null;
  }

  function findPurchase(id) {
    var list = state.purchases || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === id) return list[i];
    }
    return null;
  }

  function findProfile(kind, id, name) {
    var list = state[kind] || [];
    for (var i = 0; i < list.length; i++) {
      if (id && list[i].id === id) return list[i];
      if (!id && name && list[i].name === name) return list[i];
    }
    return null;
  }

  /** 记送货 / 记进货时自动建档，避免档案和账本对不上 */
  function ensureProfile(kind, name) {
    var key = kind === 'customer' ? 'customers' : 'suppliers';
    if (!state[key]) state[key] = [];
    for (var i = 0; i < state[key].length; i++) {
      if (state[key][i].name === name) return state[key][i];
    }
    var p = {
      id: S.uid(kind === 'customer' ? 'c' : 's'),
      name: name,
      phone: '', address: '', note: '',
      createdAt: nowIso()
    };
    if (kind === 'supplier') p.contact = '';
    state[key].push(p);
    return p;
  }

  /* ============================================================
   * 2. 提示条 Toast 与撤销
   * ============================================================ */

  function dismissToast() {
    var root = $('#toastRoot');
    if (root) root.innerHTML = '';
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
  }

  function toast(msg, opts) {
    opts = opts || {};
    var root = $('#toastRoot');
    if (!root) return;
    if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
    var acts = opts.actions || [];
    var actsHtml = '';
    if (acts.length) {
      actsHtml = '<div class="toast-actions">' + acts.map(function (a, i) {
        return '<button type="button" class="toast-act" data-toast-act="' + i + '">' + esc(a.label) + '</button>';
      }).join('') + '</div>';
    }
    root.innerHTML = '<div class="toast" role="status">' +
      '<span class="toast-ico' + (opts.type === 'error' ? ' err' : '') + '">' + icon(opts.type === 'error' ? 'close' : 'check') + '</span>' +
      '<span class="toast-msg">' + esc(msg) + '</span>' + actsHtml +
      '</div>';
    if (acts.length) {
      $$('.toast-act', root).forEach(function (btn) {
        btn.addEventListener('click', function () {
          var a = acts[Number(btn.getAttribute('data-toast-act'))];
          dismissToast();
          if (a && typeof a.fn === 'function') a.fn();
        });
      });
    }
    var dur = opts.duration || (acts.length ? 7500 : 3600);
    toastTimer = setTimeout(dismissToast, dur);
  }

  function snapshot() {
    undoSnapshot = S.cloneState(state);
  }

  function undoLast() {
    if (!undoSnapshot) { toast('没有可以撤销的操作'); return; }
    state = undoSnapshot;
    undoSnapshot = null;
    if (!isDemo) realState = state;
    ui.debtInit = false;
    persistAndRender();
    toast('已撤销，恢复成操作前的样子');
  }

  /** 改动后：保存到本机（示例模式不保存）+ 重新渲染当前页 */
  function persistAndRender() {
    if (!isDemo) {
      state.updatedAt = nowIso();
      realState = state;
      var ok = S.saveState(state);
      if (!ok) toast('保存失败：浏览器存储不可用或空间不足，请尽快导出备份', { type: 'error', duration: 5000 });
      if (window.SMCloud && SMCloud.isConfigured()) SMCloud.markDirty();
    }
    renderPage();
  }

  /* ============================================================
   * 3. 弹层（底部上滑 / 桌面居中）
   * ============================================================ */

  function openSheet(opts) {
    closeSheet(true);
    dismissToast();
    var root = $('#sheetRoot');
    root.innerHTML =
      '<div class="sheet-backdrop" data-sheet-backdrop></div>' +
      '<section class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheetTitle" tabindex="-1">' +
        '<div class="sheet-grab"></div>' +
        '<header class="sheet-head">' +
          '<div class="sheet-titles"><h2 id="sheetTitle">' + opts.title + '</h2>' +
            (opts.sub ? '<p class="sheet-sub">' + opts.sub + '</p>' : '') +
          '</div>' +
          '<button type="button" class="icon-btn sheet-x" data-sheet-close aria-label="关闭">' + icon('close') + '</button>' +
        '</header>' +
        '<div class="sheet-body">' + opts.body + '</div>' +
        (opts.foot ? '<div class="sheet-foot">' + opts.foot + '</div>' : '') +
      '</section>';
    root.hidden = false;
    document.body.classList.add('sheet-open');
    sheetOpen = true;
    sheetLastFocus = document.activeElement;
    var sheet = root.querySelector('.sheet');
    if (opts.onMount) opts.onMount(sheet, root);
    setTimeout(function () {
      if (!sheetOpen) return;
      var current = $('#sheetRoot .sheet');
      if (!current) return;
      var f = isFinePointer ? (current.querySelector('[data-autofocus]') || current) : current;
      try { f.focus({ preventScroll: true }); } catch (e) { try { f.focus(); } catch (e2) {} }
    }, 80);
  }

  function closeSheet(silent) {
    if (!sheetOpen) return;
    sheetOpen = false;
    var root = $('#sheetRoot');
    root.hidden = true;
    root.innerHTML = '';
    stopVoiceListening();
    document.body.classList.remove('sheet-open');
    if (!silent && sheetLastFocus && document.contains(sheetLastFocus)) {
      try { sheetLastFocus.focus({ preventScroll: true }); } catch (e) {}
    }
    sheetLastFocus = null;
  }

  function openConfirm(opts) {
    var body = '<div class="confirm-box">' +
      '<div class="confirm-ico' + (opts.tone === 'warn' ? ' warn' : '') + '">' + icon(opts.icon || 'info') + '</div>' +
      '<p class="confirm-text">' + opts.text + '</p>' +
      (opts.note ? '<p class="confirm-note">' + opts.note + '</p>' : '') +
      '</div>';
    var foot = '<div class="confirm-actions">' +
      '<button type="button" class="btn btn-ghost" data-confirm-cancel>' + esc(opts.cancelText || '取消') + '</button>' +
      '<button type="button" class="btn ' + (opts.danger ? 'btn-danger' : 'btn-primary') + '" data-confirm-ok>' + esc(opts.confirmText || '确定') + '</button>' +
      '</div>';
    openSheet({
      title: opts.title, sub: opts.sub || '', body: body, foot: foot,
      onMount: function (sheet) {
        $('[data-confirm-cancel]', sheet).addEventListener('click', function () { closeSheet(); });
        $('[data-confirm-ok]', sheet).addEventListener('click', function () {
          closeSheet(true);
          if (typeof opts.onConfirm === 'function') opts.onConfirm();
        });
      }
    });
  }

  /* ============================================================
   * 4. 外壳：品牌名、角标、导航
   * ============================================================ */

  function updateChrome() {
    if (!state) return;
    var name = state.shopName || '我家超市';
    var side = $('#sideShopName'), top = $('#topShopName');
    if (side) side.textContent = name;
    if (top) top.textContent = name;
    document.title = name + ' · 账本';

    var t = getToday();
    var dateEl = $('#topDate');
    if (dateEl) dateEl.textContent = S.dateCN(t) + ' ' + S.weekdayCN(t);

    var debt = S.debtSummary(state, t);
    var badge = debt.count;
    ['navDebtBadge', 'tabDebtBadge'].forEach(function (id) {
      var el = document.getElementById(id);
      if (!el) return;
      if (badge > 0) { el.hidden = false; el.textContent = badge > 99 ? '99+' : String(badge); }
      else { el.hidden = true; }
    });

    var pay = S.payablesSummary(state, t);
    var pb = document.getElementById('navPayableBadge');
    if (pb) {
      if (pay.count > 0) { pb.hidden = false; pb.textContent = pay.count > 99 ? '99+' : String(pay.count); }
      else pb.hidden = true;
    }

    var bt = $('#sideBackupText');
    if (bt) {
      if (state.lastBackupAt) {
        var d = new Date(state.lastBackupAt);
        if (!isNaN(d.getTime())) {
          bt.textContent = '上次备份 ' + (d.getMonth() + 1) + '月' + d.getDate() + '日';
        } else {
          bt.textContent = '已备份过';
        }
      } else {
        var total = state.deliveries.length + Object.keys(state.daily).length;
        bt.textContent = total > 0 ? '还没备份过' : '记满几笔记得备份';
      }
    }
  }

  function setActiveNav(r) {
    $$('[data-nav]').forEach(function (el) {
      el.classList.toggle('active', el.getAttribute('data-nav') === r);
    });
  }

  function navigate(name) {
    if (currentRoute() === name) {
      closeSheet(true);
      renderPage();
      window.scrollTo(0, 0);
    } else {
      location.hash = '#/' + name;
    }
  }

  function showWelcome() {
    var w = $('#welcome');
    if (!w) return;
    w.hidden = false;
    document.body.classList.add('welcome-open');
    setTimeout(function () {
      var b = w.querySelector('[data-action="welcome-start"]');
      if (b) { try { b.focus({ preventScroll: true }); } catch (e) {} }
    }, 80);
  }

  function hideWelcome() {
    var w = $('#welcome');
    if (w) w.hidden = true;
    document.body.classList.remove('welcome-open');
  }

  function showDemoBanner() { var el = $('#demoBanner'); if (el) el.hidden = false; }
  function hideDemoBanner() { var el = $('#demoBanner'); if (el) el.hidden = true; }
  function showTestBanner() { var el = $('#testBanner'); if (el) el.hidden = false; }
  function hideTestBanner() { var el = $('#testBanner'); if (el) el.hidden = true; }

  /** 一键切换账号：家庭账号（同步云端） ↔ 测试账号（只存本机，不同步云端） */
  function switchAccount(name) {
    if (name !== 'test' && name !== 'family') return;
    if (name === currentAccount) {
      toast(name === 'test' ? '现在就在测试账号' : '现在就在家庭账号');
      return;
    }
    closeSheet(true);
    currentAccount = name;
    saveAccountPref(name);
    isDemo = false;
    hideDemoBanner();
    S.setStorageKey(name === 'test' ? TEST_STORAGE_KEY : FAMILY_STORAGE_KEY);

    if (name === 'test') {
      // 先暂停云端同步，再切换账本，保证测试数据不会传到云端
      if (window.SMCloud && typeof SMCloud.suspend === 'function') SMCloud.suspend();
      var savedT = loadTestState();
      realState = savedT;
      state = savedT;
      undoSnapshot = null;
      hideWelcome();
      showTestBanner();
      resetUiAfterDataChange();
      renderPage();
      window.scrollTo(0, 0);
      toast('已切到测试账号：已填好一份示例数据（只保存在本机，不会同步到云端）', { duration: 4500 });
    } else {
      hideTestBanner();
      var saved = S.loadState();
      if (saved && saved.onboarded) {
        realState = saved;
        state = saved;
        hideWelcome();
        resetUiAfterDataChange();
        renderPage();
      } else {
        realState = saved || null;
        state = saved || S.emptyState(nowIso());
        resetUiAfterDataChange();
        renderPage();
        showWelcome();
      }
      undoSnapshot = null;
      if (window.SMCloud && typeof SMCloud.resume === 'function') SMCloud.resume();
      toast('已切回家庭账号，正在同步云端…', { duration: 3500 });
    }
  }

  /** 测试账号：一键恢复成完整示例数据（不影响家庭账号和云端） */
  function resetTestSample() {
    if (currentAccount !== 'test') return;
    openConfirm({
      title: '重新填充示例数据？',
      text: '测试账号里现在的记录会被替换成一份完整的示例账本（近半年收入、送货、欠款、供应商和进货明细）。家庭账号和云端账本不受影响。',
      confirmText: '重新填充',
      onConfirm: function () {
        var s = buildTestSampleState();
        realState = s;
        state = s;
        undoSnapshot = null;
        S.saveState(s);
        markTestSeeded();
        resetUiAfterDataChange();
        renderPage();
        window.scrollTo(0, 0);
        toast('已重新填充测试数据', { duration: 3000 });
      }
    });
  }

  function startReal() {
    if (!realState) realState = S.emptyState(nowIso());
    realState.onboarded = true;
    realState.updatedAt = nowIso();
    state = realState;
    isDemo = false;
    S.saveState(state);
    hideWelcome();
    hideDemoBanner();
    if (!location.hash) { try { history.replaceState(null, '', '#/home'); } catch (e) { location.hash = '#/home'; } }
    renderPage();
    window.scrollTo(0, 0);
  }

  function enterDemo() {
    state = S.generateSampleData(getToday());
    isDemo = true;
    hideWelcome();
    showDemoBanner();
    if (!location.hash) { try { history.replaceState(null, '', '#/home'); } catch (e) { location.hash = '#/home'; } }
    renderPage();
    window.scrollTo(0, 0);
    toast('这是示例账本，随便点一点看看效果');
  }

  function exitDemo() {
    var saved = S.loadState();
    realState = saved || realState || S.emptyState(nowIso());
    realState.onboarded = true;
    realState.updatedAt = nowIso();
    state = realState;
    isDemo = false;
    S.saveState(state);
    hideDemoBanner();
    resetUiAfterDataChange();
    if (currentRoute() !== 'home') {
      location.hash = '#/home';
    } else {
      renderPage();
      window.scrollTo(0, 0);
    }
    toast('已退出示例，开始记自己的账吧');
  }

  /* ============================================================
   * 5. 页面渲染入口
   * ============================================================ */

  function renderPage() {
    C.disposeAll();
    route = currentRoute();
    var view = $('#view');
    if (!view) return;
    var html;
    if (route === 'home') html = renderHome();
    else if (route === 'income') html = renderIncome();
    else if (route === 'deliveries') html = renderDeliveries();
    else if (route === 'debts') html = renderDebts();
    else if (route === 'customers') html = renderCustomers();
    else if (route === 'suppliers') html = renderSuppliers();
    else html = renderMore();
    view.innerHTML = html;
    setActiveNav(route);
    updateChrome();
    if (route === 'home') afterHome();
    else if (route === 'income') afterIncome();
    else if (route === 'debts') afterDebts();
  }

  /* ============================================================
   * 6. 总览页
   * ============================================================ */

  function renderChecklist() {
    if (isDemo || ui.hideChecklist) return '';
    var o = S.overallStats(state, getToday());
    var d1 = o.manualDays > 0, d2 = o.deliveryCount > 0, d3 = o.settledCount > 0;
    if (d1 && d2 && d3) return '';
    var cta, action;
    if (!d1) { cta = '记今天的收入'; action = 'add-income'; }
    else if (!d2) { cta = '记第一笔送货'; action = 'add-delivery'; }
    else { cta = '去收款'; action = 'go-debts'; }
    function step(done, label) {
      return '<span class="check-step' + (done ? ' done' : '') + '"><span class="dot">' + icon('check') + '</span><span class="label">' + label + '</span></span>';
    }
    return '<section class="checklist">' +
      '<div class="checklist-main">' +
        '<div class="checklist-title">' + icon('spark') + '三步上手，只要一分钟</div>' +
        '<div class="checklist-steps">' + step(d1, '记一笔收入') + step(d2, '记一笔送货') + step(d3, '收到钱点“已收款”') + '</div>' +
      '</div>' +
      '<div class="checklist-actions">' +
        '<button type="button" class="btn btn-primary btn-sm" data-action="' + action + '">' + cta + '</button>' +
        '<button type="button" class="checklist-close" data-action="checklist-dismiss" aria-label="关闭新手引导">' + icon('close') + '</button>' +
      '</div>' +
    '</section>';
  }

  function renderBackupNudge() {
    if (isDemo || ui.hideNudge) return '';
    var total = state.deliveries.length + Object.keys(state.daily).length;
    if (total < 7) return '';
    var days = null;
    if (state.lastBackupAt) {
      var d = new Date(state.lastBackupAt);
      if (!isNaN(d.getTime())) days = Math.max(0, S.daysBetween(S.toYMD(d), getToday()));
    }
    if (days !== null && days < 14) return '';
    var msg = days === null
      ? '<b>账本还没备份过。</b>换手机或清理浏览器会丢失，建议现在导出一份。'
      : '<b>上次备份是 ' + days + ' 天前。</b>花半分钟再导出一份，更安心。';
    return '<div class="nudge">' + icon('shield') +
      '<div class="nudge-text">' + msg + '</div>' +
      '<div class="nudge-actions">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="go-more">去备份</button>' +
        '<button type="button" class="nudge-close" data-action="nudge-dismiss" aria-label="关闭备份提醒">' + icon('close') + '</button>' +
      '</div></div>';
  }

  function trendLegendHTML(range, series) {
    if (range === '6m') {
      return '<div class="legend">' +
        '<span class="legend-item"><i class="legend-dot" style="background:#E8632A"></i>本月总收入</span>' +
        '<span class="legend-item"><i class="legend-dot" style="background:#F4BE9F"></i>往月</span>' +
        '</div>';
    }
    var hasOther = series.some(function (d) { return d.other > 0; });
    return '<div class="legend">' +
      '<span class="legend-item"><i class="legend-dot" style="background:#F26B38"></i>门店收入</span>' +
      '<span class="legend-item"><i class="legend-dot" style="background:#1E9E6A"></i>外送收款</span>' +
      (hasOther ? '<span class="legend-item"><i class="legend-dot" style="background:#E6B24A"></i>其他收入</span>' : '') +
      '</div>';
  }

  function renderHome() {
    var t = getToday();
    var ym = S.monthOf(t);
    var info = S.dayInfo(state, t);
    var ms = S.monthStats(state, ym);
    var debt = S.debtSummary(state, t);
    var pay = S.payablesSummary(state, t);

    // 较上月同期
    var prevYm = S.addMonths(ym, -1);
    var dayNum = Number(t.slice(8, 10));
    var prevTo = prevYm + '-' + S.pad2(Math.min(dayNum, S.daysInMonth(prevYm)));
    var curRange = S.rangeTotals(state, ym + '-01', t);
    var prevRange = S.rangeTotals(state, prevYm + '-01', prevTo);
    var delta = prevRange.total > 0 ? (curRange.total - prevRange.total) / prevRange.total : null;
    var deltaHtml;
    if (delta === null) deltaHtml = '<span>本月 1 日到今天的累计</span>';
    else if (Math.abs(delta) < 0.0005) deltaHtml = '<span class="delta delta-flat">与上月同期持平</span>';
    else deltaHtml = '<span class="delta ' + (delta > 0 ? 'delta-up' : 'delta-down') + '">' + (delta > 0 ? '↑' : '↓') + ' ' + pctAbs(delta) + '</span><span>较上月同期</span>';

    var hour = new Date().getHours();
    var greet = hour < 5 ? '夜深了' : hour < 11 ? '早上好' : hour < 13 ? '中午好' : hour < 18 ? '下午好' : '晚上好';

    // ---- 主视觉 ----
    var heroMain;
    if (info.total > 0 || info.hasManual) {
      var parts = splitMoney(info.total);
      var label = info.hasManual ? '今天的总收入' : '今天的外送收款（已到账）';
      heroMain = '<div class="hero-main">' +
        '<div class="hero-label">' + label + '</div>' +
        '<div class="hero-amount' + (parts.main.length > 7 ? ' long' : '') + '"><span class="cur">¥</span><span class="val">' + parts.main + '</span>' +
          (parts.dec ? '<span class="dec">.' + parts.dec + '</span>' : '') + '</div>' +
        '<div class="hero-breakdown">' +
          '<span class="hero-bd-item"><i class="hero-dot"></i>门店 <b>' + S.fmtMoneyShort(info.store) + '</b></span>' +
          '<span class="hero-bd-item"><i class="hero-dot green"></i>外送收款 <b>' + S.fmtMoneyShort(info.received) + '</b></span>' +
          (info.other > 0 ? '<span class="hero-bd-item"><i class="hero-dot"></i>其他 <b>' + S.fmtMoneyShort(info.other) + '</b></span>' : '') +
        '</div>' +
      '</div>';
    } else {
      heroMain = '<div class="hero-main">' +
        '<div class="hero-empty-title">今天还没记账</div>' +
        '<div class="hero-empty-sub">卖了多少、送了哪些货，点一下就能记；外送收款会自动算进来。</div>' +
      '</div>' +
      '<svg class="hero-empty-art" viewBox="0 0 180 150" fill="none" aria-hidden="true">' +
        '<circle cx="118" cy="76" r="62" fill="rgba(255,255,255,.12)"/>' +
        '<g transform="rotate(7 110 70)">' +
          '<rect x="72" y="16" width="76" height="108" rx="13" fill="#FFF9F2"/>' +
          '<rect x="88" y="34" width="44" height="8" rx="4" fill="#F6C6A6"/>' +
          '<rect x="88" y="50" width="30" height="7" rx="3.5" fill="#F9D9C4"/>' +
          '<rect x="88" y="82" width="44" height="7" rx="3.5" fill="#F9D9C4"/>' +
          '<rect x="88" y="96" width="24" height="7" rx="3.5" fill="#F9D9C4"/>' +
          '<circle cx="113" cy="65" r="16" fill="#FFEBD7"/>' +
          '<text x="113" y="72" text-anchor="middle" font-size="20" font-weight="800" fill="#E8632A">¥</text>' +
        '</g>' +
        '<circle cx="48" cy="108" r="24" fill="#FFD28F"/>' +
        '<circle cx="48" cy="108" r="18" fill="none" stroke="#EFA94F" stroke-width="2"/>' +
        '<text x="48" y="116" text-anchor="middle" font-size="23" font-weight="800" fill="#A6511B">¥</text>' +
        '<circle cx="148" cy="122" r="16" fill="#FFE3BC"/>' +
        '<text x="148" y="128" text-anchor="middle" font-size="17" font-weight="800" fill="#A6511B">¥</text>' +
        '<path d="M26 38c1.5 8.5 5.3 12.3 13.8 13.8C31.3 53.3 27.5 57.1 26 65.6 24.5 57.1 20.7 53.3 12.2 51.8 20.7 50.3 24.5 46.5 26 38Z" fill="#FFE3A6"/>' +
        '<circle cx="158" cy="42" r="5" fill="#FFE3A6" opacity=".8"/>' +
      '</svg>';
    }
    var hero = '<section class="hero">' +
      '<div class="hero-top"><span class="hero-date">' + icon('calendar') + '今天 · ' + S.dateCN(t) + ' ' + S.weekdayCN(t) + '</span>' +
      '<span class="hero-greet">' + greet + '</span></div>' +
      heroMain +
      '<div class="hero-actions">' +
        '<button type="button" class="hero-btn" data-action="add-income">' + icon('wallet') + (info.hasManual ? '改今日收入' : '记今日收入') + '</button>' +
        '<button type="button" class="hero-btn hero-btn-ghost" data-action="add-delivery">' + icon('plus') + '记一笔送货</button>' +
      '</div>' +
      '<button type="button" class="hero-voice" data-action="add-voice">' + icon('mic') + '<span><b>一句话记账</b>：说一句或打一句，自动帮你分好类</span>' + icon('chev-right') + '</button>' +
    '</section>';

    // ---- 四个关键数字 ----
    var kpis = '<div class="kpi-grid">' +
      '<button type="button" class="kpi" data-action="go-income">' +
        '<span class="kpi-top"><span class="kpi-icon orange">' + icon('wallet') + '</span><span class="kpi-label">本月总收入</span></span>' +
        '<span class="kpi-value">' + kpiMoney(ms.total) + '</span>' +
        '<span class="kpi-sub">' + deltaHtml + '</span>' +
      '</button>' +
      '<button type="button" class="kpi" data-action="go-deliveries">' +
        '<span class="kpi-top"><span class="kpi-icon blue">' + icon('truck') + '</span><span class="kpi-label">本月送货金额</span></span>' +
        '<span class="kpi-value">' + kpiMoney(ms.deliveryTotal) + '</span>' +
        '<span class="kpi-sub"><span>共 ' + ms.deliveryCount + ' 笔' + (ms.unpaidCount > 0 ? ' · ' + ms.unpaidCount + ' 笔未收' : '') + '</span></span>' +
      '</button>' +
      '<button type="button" class="kpi" data-action="go-deliveries">' +
        '<span class="kpi-top"><span class="kpi-icon green">' + icon('coins') + '</span><span class="kpi-label">本月外送已收</span></span>' +
        '<span class="kpi-value">' + kpiMoney(ms.received) + '</span>' +
        '<span class="kpi-sub"><span>已结清 ' + ms.settledCount + ' 笔</span></span>' +
      '</button>' +
      '<button type="button" class="kpi" data-action="go-debts">' +
        '<span class="kpi-top"><span class="kpi-icon red">' + icon('coin') + '</span><span class="kpi-label">未收欠款</span></span>' +
        '<span class="kpi-value' + (debt.total > 0 ? ' red' : '') + '">' + kpiMoney(debt.total) + '</span>' +
        '<span class="kpi-sub"><span>' + (debt.count > 0 ? debt.customers + ' 位客户 · ' + debt.count + ' 笔' : (state.deliveries.length ? '全部收清啦' : '没有欠款')) + '</span></span>' +
      '</button>' +
    '</div>';

    // ---- 收入趋势 ----
    var range = String(ui.trendRange || '14');
    var trendDesc, trendSeries, trendHas;
    if (range === '6m') {
      trendSeries = S.monthSeries(state, ym, 6);
      trendHas = trendSeries.some(function (m) { return m.total > 0; });
      trendDesc = '近 6 个月 · 每月总收入';
    } else {
      var daysN = Number(range) || 14;
      trendSeries = S.dailySeries(state, t, daysN);
      trendHas = trendSeries.some(function (d) { return d.total > 0; });
      trendDesc = '近 ' + daysN + ' 天 · 门店、外送与其他收入';
    }
    function rangeBtn(val, label) {
      return '<button type="button" data-action="trend-range" data-range="' + val + '"' + (range === val ? ' class="on"' : '') + '>' + label + '</button>';
    }
    var trendCard = '<section class="card">' +
      '<div class="card-head">' +
        '<div><h3 class="card-title">收入趋势</h3><p class="card-desc">' + trendDesc + '</p></div>' +
        '<div class="seg" role="group" aria-label="选择趋势时间范围">' + rangeBtn('7', '7天') + rangeBtn('14', '14天') + rangeBtn('30', '30天') + rangeBtn('6m', '6个月') + '</div>' +
      '</div>' +
      trendLegendHTML(range, trendSeries) +
      '<div class="chart" id="trendChart" hidden></div>' +
      '<div class="chart-empty" id="trendEmpty" hidden>' + ART.chart + '<b>还没有可看的走势</b><small>记几笔收入和送货，这里就会画出每天的生意</small></div>' +
    '</section>';

    // ---- 收入构成 ----
    var bdItems = [
      { name: '门店收入', val: ms.store, color: '#F26B38' },
      { name: '外送收款', val: ms.received, color: '#1E9E6A' },
      { name: '其他收入', val: ms.other, color: '#E6B24A' }
    ];
    var bdRows = bdItems.map(function (it) {
      return '<div class="bd-row"><i class="bd-dot" style="background:' + it.color + '"></i>' +
        '<span class="bd-name">' + it.name + '</span>' +
        '<span class="bd-amt">' + S.fmtMoney(it.val) + '</span>' +
        '<span class="bd-pct">' + sharePct(it.val, ms.total) + '</span></div>';
    }).join('');
    var donutCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">收入构成</h3><p class="card-desc">' + S.monthCN(ym) + ' · 钱都是从哪里来的</p></div></div>' +
      '<div class="donut-wrap" id="donutWrap" hidden>' +
        '<div class="donut-box">' +
          '<div class="chart-donut" id="donutChart"></div>' +
          '<div class="donut-center" id="donutCenter"><span>本月合计</span><b>' + centerMoney(ms.total) + '</b></div>' +
        '</div>' +
        '<div class="breakdown">' + bdRows + '</div>' +
        '<div class="donut-foot"><span>已记账 <b class="num">' + ms.manualDays + '</b> 天</span><span>外送结清 <b class="num">' + ms.settledCount + '</b> 笔</span></div>' +
      '</div>' +
      '<div class="chart-empty" id="donutEmpty" hidden>' + ART.chart + '<b>本月还没有收入记录</b><small>记几笔收入和送货，这里会画出收入构成</small></div>' +
    '</section>';

    // ---- 欠款排行 ----
    var debtCard;
    if (debt.list.length) {
      var maxAmt = debt.list[0].amount || 1;
      var topRows = debt.list.slice(0, 4).map(function (c) {
        var w = Math.max(6, Math.round((c.amount / maxAmt) * 100));
        var chipCls = c.ageDays > 30 ? 'chip-danger' : (c.ageDays > 14 ? 'chip-warn' : 'chip-neutral');
        return '<button type="button" class="debt-row" data-action="go-debts">' +
          avatarHTML(c.customer, 'avatar-sm') +
          '<span class="debt-main">' +
            '<span class="debt-line"><b>' + esc(c.customer) + '</b><span class="chip ' + chipCls + '">' + ageText(c.ageDays) + '</span></span>' +
            '<span class="bar"><i style="width:' + w + '%"></i></span>' +
          '</span>' +
          '<span class="debt-amt">' + S.fmtMoney(c.amount) + '</span>' +
        '</button>';
      }).join('');
      debtCard = '<section class="card">' +
        '<div class="card-head">' +
          '<div><h3 class="card-title">谁还欠着钱</h3><p class="card-desc">共 ' + debt.customers + ' 位客户 · ' + debt.count + ' 笔未结清</p></div>' +
          '<span class="chip chip-danger">合计 ' + S.fmtMoney(debt.total) + '</span>' +
        '</div>' +
        '<div class="debt-list">' + topRows + '</div>' +
        '<button type="button" class="card-link" data-action="go-debts">查看全部欠款，去收款 ' + icon('arrow-right') + '</button>' +
      '</section>';
    } else {
      debtCard = '<section class="card">' +
        '<div class="card-head"><div><h3 class="card-title">谁还欠着钱</h3><p class="card-desc">未结清的送货会自动汇总在这里</p></div></div>' +
        emptyHTML({
          art: ART.check, title: '没有欠款，真不错',
          text: state.deliveries.length ? '送出去的货都收到钱了，一分不欠。' : '记送货时如果还没收钱，选“未结清”，这里就会自动帮你记住。'
        }) +
      '</section>';
    }

    // ---- 最近送货 ----
    var recent = S.deliveryList(state, { status: 'all', month: 'all', keyword: '' }).slice(0, 4);
    var recentInner;
    if (recent.length) {
      recentInner = '<div class="mini-list">' + recent.map(function (d) {
        var sub = S.dateCN(d.date) + (d.note ? ' · ' + esc(d.note) : '');
        return '<button type="button" class="mini-row" data-action="edit-delivery" data-id="' + d.id + '">' +
          avatarHTML(d.customer, 'avatar-sm') +
          '<span class="mini-main"><b>' + esc(d.customer) + '</b><span class="mini-sub">' + sub + '</span></span>' +
          '<span class="mini-side"><span class="mini-amt">' + S.fmtMoney(d.amount) + '</span>' +
            '<span class="chip ' + (d.settled ? 'chip-ok' : 'chip-warn') + '">' + (d.settled ? '已结清' : '未结清') + '</span></span>' +
        '</button>';
      }).join('') + '</div>' +
      '<button type="button" class="card-link" data-action="go-deliveries">查看全部送货记录 ' + icon('arrow-right') + '</button>';
    } else {
      recentInner = emptyHTML({
        art: ART.box, title: '还没有送货记录',
        text: '每送一次货记一笔，收没收到钱都清清楚楚。',
        actions: '<button type="button" class="btn btn-primary btn-sm" data-action="add-delivery">' + icon('plus') + '记第一笔送货</button>'
      });
    }
    var recentCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">最近送货</h3><p class="card-desc">点一条可以查看或修改</p></div></div>' +
      recentInner +
    '</section>';

    return '<div class="page">' +
      '<div class="dash-top">' + hero + kpis + '</div>' +
      renderChecklist() +
      '<div class="dash-mid">' + trendCard + donutCard + '</div>' +
      '<button type="button" class="supplier-strip" data-action="go-suppliers">' + icon('box') +
        '<span><b>进货与货款</b><small>本月进货 ' + S.fmtMoney(S.purchaseMonthTotal(state, ym)) + ' · 未付 ' + S.fmtMoney(pay.total) + '</small></span>' + icon('arrow-right') +
      '</button>' +
      '<div class="dash-bottom">' + debtCard + recentCard + '</div>' +
      renderBackupNudge() +
    '</div>';
  }

  function afterHome() {
    var t = getToday();
    var ym = S.monthOf(t);
    var range = String(ui.trendRange || '14');
    var chartEl = document.getElementById('trendChart');
    var emptyEl = document.getElementById('trendEmpty');
    if (chartEl && emptyEl) {
      var series, has;
      if (range === '6m') {
        series = S.monthSeries(state, ym, 6);
        has = series.some(function (m) { return m.total > 0; });
      } else {
        series = S.dailySeries(state, t, Number(range) || 14);
        has = series.some(function (d) { return d.total > 0; });
      }
      if (has) {
        chartEl.hidden = false;
        emptyEl.hidden = true;
        if (range === '6m') C.monthlyTrend('trendChart', series);
        else C.dailyTrend('trendChart', series);
      } else {
        chartEl.hidden = true;
        emptyEl.hidden = false;
      }
    }

    var ms = S.monthStats(state, ym);
    var wrap = document.getElementById('donutWrap');
    var dEmpty = document.getElementById('donutEmpty');
    var dChart = document.getElementById('donutChart');
    if (wrap && dEmpty && dChart) {
      if (ms.total > 0) {
        wrap.hidden = false;
        dEmpty.hidden = true;
        C.donut('donutChart', ms);
      } else {
        wrap.hidden = true;
        dEmpty.hidden = false;
      }
    }
  }

  /* ============================================================
   * 7. 每日收入页
   * ============================================================ */

  function buildMonthSeries(ym) {
    var days = S.daysInMonth(ym);
    var out = [];
    for (var d = 1; d <= days; d++) {
      var ymd = ym + '-' + S.pad2(d);
      var info = S.dayInfo(state, ymd);
      out.push({ date: ymd, store: info.store, other: info.other, received: info.received, total: info.total, hasManual: info.hasManual });
    }
    return out;
  }

  function renderIncome() {
    var t = getToday();
    var curYm = S.monthOf(t);
    if (!/^\d{4}-\d{2}$/.test(ui.incomeMonth || '')) ui.incomeMonth = curYm;
    if (ui.incomeMonth > curYm) ui.incomeMonth = curYm;
    var ym = ui.incomeMonth;
    var isCur = ym === curYm;
    var ms = S.monthStats(state, ym);
    var days = S.daysInMonth(ym);
    var series = buildMonthSeries(ym);
    var rows = series.filter(function (d) { return d.total > 0 || d.hasManual; }).reverse();

    var monthStrip = '<section class="month-strip">' +
      '<div class="month-switch">' +
        '<button type="button" class="month-nav" data-action="income-prev" aria-label="上个月">' + icon('chev-left') + '</button>' +
        '<div class="month-label"><b>' + S.monthCN(ym) + '</b>' + (isCur ? '<span>本月</span>' : '') + '</div>' +
        '<button type="button" class="month-nav" data-action="income-next" aria-label="下个月"' + (ym < curYm ? '' : ' disabled') + '>' + icon('chev-right') + '</button>' +
        (!isCur ? '<button type="button" class="month-now" data-action="income-current">回到本月</button>' : '') +
      '</div>' +
      '<div class="month-total">' +
        '<span class="month-total-label">' + (isCur ? '本月总收入' : '当月总收入') + '</span>' +
        '<span class="month-total-val">' + S.fmtMoney(ms.total) + '</span>' +
        '<div class="month-breakdown">' +
          '<span class="mb-item"><i class="mb-dot" style="background:#F26B38"></i>门店 <b>' + S.fmtMoneyShort(ms.store) + '</b></span>' +
          '<span class="mb-item"><i class="mb-dot" style="background:#1E9E6A"></i>外送收款 <b>' + S.fmtMoneyShort(ms.received) + '</b></span>' +
          (ms.other > 0 ? '<span class="mb-item"><i class="mb-dot" style="background:#E6B24A"></i>其他 <b>' + S.fmtMoneyShort(ms.other) + '</b></span>' : '') +
        '</div>' +
      '</div>' +
    '</section>';

    var hasOther = series.some(function (d) { return d.other > 0; });
    var legend = '<div class="legend">' +
      '<span class="legend-item"><i class="legend-dot" style="background:#F26B38"></i>门店收入</span>' +
      '<span class="legend-item"><i class="legend-dot" style="background:#1E9E6A"></i>外送收款</span>' +
      (hasOther ? '<span class="legend-item"><i class="legend-dot" style="background:#E6B24A"></i>其他收入</span>' : '') +
      '</div>';

    var chartCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">每天的收入</h3><p class="card-desc">点一下某天的柱子，就能补记或修改那天的收入</p></div></div>' +
      legend +
      '<div class="chart chart-sm" id="incomeChart" hidden></div>' +
      '<div class="chart-empty" id="incomeChartEmpty" hidden>' + ART.chart + '<b>这个月还没有收入记录</b><small>点右上角“记一笔收入”，或者直接点中间的“＋”开始记</small></div>' +
    '</section>';

    // 明细列表
    var listInner;
    if (rows.length) {
      listInner = '<div class="income-list">' + rows.map(function (d) {
        var info = S.dayInfo(state, d.date);
        var subParts = [];
        if (info.store > 0) {
          var payParts = [];
          if (info.cash > 0) payParts.push('现金 ' + S.fmtMoneyShort(info.cash));
          if (info.wechat > 0) payParts.push('微信 ' + S.fmtMoneyShort(info.wechat));
          if (info.alipay > 0) payParts.push('支付宝 ' + S.fmtMoneyShort(info.alipay));
          subParts.push(payParts.length ? payParts.join(' / ') : '门店 ' + S.fmtMoneyShort(info.store));
        }
        if (info.other > 0) subParts.push('其他 ' + S.fmtMoneyShort(info.other));
        if (info.received > 0) subParts.push('外送 ' + S.fmtMoneyShort(info.received));
        if (!subParts.length) subParts.push('—');
        var title = S.relDayCN(d.date, t);
        var chip = (!info.hasManual && info.received > 0) ? '<span class="chip chip-auto">外送自动入账</span>' : '';
        if (info.hasManual && info.received > 0) chip = '<span class="chip chip-ok">含外送 ' + S.fmtMoneyShort(info.received) + '</span>';
        return '<button type="button" class="income-row" data-action="edit-income" data-date="' + d.date + '">' +
          '<span class="date-badge' + (d.date === t ? ' today' : '') + '"><b>' + Number(d.date.slice(8, 10)) + '</b><small>' + S.weekdayCN(d.date) + '</small></span>' +
          '<span class="income-row-main">' +
            '<span class="income-row-title">' + title + chip + '</span>' +
            '<span class="income-row-sub">' + subParts.join(' · ') + '</span>' +
            (info.rec && info.rec.note ? '<span class="income-row-note">备注：' + esc(info.rec.note) + '</span>' : '') +
          '</span>' +
          '<span class="income-row-right"><span class="income-row-amt">' + S.fmtMoney(info.total) + '</span>' + icon('chev-right') + '</span>' +
        '</button>';
      }).join('') + '</div>';
    } else {
      listInner = emptyHTML({
        art: ART.receipt, title: '这个月还没有收入记录',
        text: '每天关店前花半分钟，把门店收入和送货收款记下来，月底一看就明白。',
        actions: '<button type="button" class="btn btn-primary" data-action="add-income">' + icon('plus') + '记一笔收入</button>'
      });
    }
    var listCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">收入明细</h3><p class="card-desc">' + (rows.length ? '共 ' + rows.length + ' 天有记录 · 点某一天可以修改' : S.monthCN(ym)) + '</p></div></div>' +
      listInner +
    '</section>';

    // 右侧栏：小提示
    var tipCard = '<section class="card tip-card">' +
      '<h3 class="card-title">' + icon('spark') + '记收入的小窍门</h3>' +
      '<ul class="tip-list">' +
        '<li><span class="tip-n">1</span><span><b>门店收入</b>：现金、微信、支付宝分别填，合计自动算，每天只记一条。</span></li>' +
        '<li><span class="tip-n">2</span><span><b>外送收款不用手填</b>：送货收到钱后点“已收款”，会自动算进那天的外送收款。</span></li>' +
        '<li><span class="tip-n">3</span><span><b>记错了</b>：在下面列表里点那一天，或者点图上的柱子，随时能改。</span></li>' +
      '</ul>' +
      '<button type="button" class="btn btn-primary btn-lg" data-action="add-income">' + icon('plus') + '记一笔收入</button>' +
    '</section>';

    // 外送收款来源
    var settledInMonth = state.deliveries.filter(function (d) {
      return d.settled && S.monthOf(d.settleDate) === ym;
    }).sort(function (a, b) {
      if (a.settleDate !== b.settleDate) return a.settleDate < b.settleDate ? 1 : -1;
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });
    var settledCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">外送收款从哪来</h3><p class="card-desc">已结清的送货，自动计入结清当天</p></div></div>' +
      (settledInMonth.length
        ? '<div class="settled-mini">' + settledInMonth.slice(0, 5).map(function (d) {
            return '<div class="settled-mini-row">' + avatarHTML(d.customer, 'avatar-sm') +
              '<span class="settled-main"><span class="name">' + esc(d.customer) + '</span>' +
              '<span class="date">' + S.dateCN(d.settleDate) + '结清</span></span>' +
              '<span class="amt">' + S.fmtMoney(d.amount) + '</span>' +
            '</div>';
          }).join('') + '</div>' +
          (settledInMonth.length > 5 ? '<p class="field-hint" style="margin-top:8px">还有 ' + (settledInMonth.length - 5) + ' 笔，去送货记录里看全部。</p>' : '') +
          '<button type="button" class="card-link" data-action="go-deliveries">查看送货记录 ' + icon('arrow-right') + '</button>'
        : '<p class="field-hint" style="margin-top:2px">这个月还没有外送收款。记送货时选“已结清”，或者之后在送货记录里点“已收款”，就会自动出现在这里。</p>') +
    '</section>';

    return '<div class="page">' +
      '<div class="page-head">' +
        '<div><h1 class="page-title">每日收入</h1><p class="page-sub">每天门店卖了多少钱，随手记一笔</p></div>' +
        '<div class="page-head-actions"><button type="button" class="btn btn-primary" data-action="add-income">' + icon('plus') + '记一笔收入</button></div>' +
      '</div>' +
      monthStrip +
      '<div class="income-layout">' +
        '<div class="income-main">' + chartCard + listCard + '</div>' +
        '<div class="income-side">' + tipCard + settledCard + '</div>' +
      '</div>' +
    '</div>';
  }

  function afterIncome() {
    var ym = ui.incomeMonth;
    var t = getToday();
    var days = S.daysInMonth(ym);
    var ms = S.monthStats(state, ym);
    var chartEl = document.getElementById('incomeChart');
    var emptyEl = document.getElementById('incomeChartEmpty');
    if (!chartEl || !emptyEl) return;
    if (!(ms.total > 0)) {
      chartEl.hidden = true;
      emptyEl.hidden = false;
      return;
    }
    chartEl.hidden = false;
    emptyEl.hidden = true;
    var series = buildMonthSeries(ym);
    var curYm = S.monthOf(t);
    var elapsed = ym === curYm ? Math.max(1, Number(t.slice(8, 10))) : days;
    var avg = S.round2(ms.total / elapsed);
    C.monthDays('incomeChart', days, series, {
      avg: avg,
      onClick: function (date) { openIncomeSheet(date); }
    });
  }

  /* ============================================================
   * 8. 送货记录页
   * ============================================================ */

  function deliveryMonthOptions() {
    var set = {};
    var cur = S.monthOf(getToday());
    set[cur] = true;
    for (var i = 1; i < 6; i++) set[S.addMonths(cur, -i)] = true;
    state.deliveries.forEach(function (d) { set[S.monthOf(d.date)] = true; });
    return Object.keys(set).sort().reverse().slice(0, 24);
  }

  function computeDeliveryFiltered() {
    var base = S.deliveryList(state, { status: 'all', month: ui.deliveryMonth, keyword: ui.deliveryKeyword });
    var counts = {
      all: base.length,
      unsettled: base.filter(function (d) { return !d.settled; }).length,
      settled: base.filter(function (d) { return d.settled; }).length
    };
    var list = base;
    if (ui.deliveryStatus === 'unsettled') list = base.filter(function (d) { return !d.settled; });
    else if (ui.deliveryStatus === 'settled') list = base.filter(function (d) { return d.settled; });
    return { counts: counts, list: list };
  }

  function deliveryCardHTML(d, t) {
    var age = Math.max(0, S.daysBetween(d.date, t));
    var meta = S.dateCN(d.date) + ' ' + S.weekdayCN(d.date) + (d.note ? ' · ' + esc(d.note) : '');
    var foot;
    if (d.settled) {
      foot = '<span class="delivery-note ok">' + icon('check') + '已结清于 ' + S.dateCN(d.settleDate) + ' · 已计入当天外送收款</span>' +
        '<div class="delivery-actions"><button type="button" class="delivery-edit" data-action="edit-delivery" data-id="' + d.id + '">' + icon('edit') + '修改</button></div>';
    } else {
      foot = '<span class="delivery-note warn">' + icon('clock') + '还没收款 · ' + (age <= 0 ? '今天送的' : '已欠 ' + age + ' 天') + '</span>' +
        '<div class="delivery-actions">' +
          '<button type="button" class="delivery-edit" data-action="edit-delivery" data-id="' + d.id + '">' + icon('edit') + '修改</button>' +
          '<button type="button" class="btn btn-green btn-settle" data-action="settle" data-id="' + d.id + '">' + icon('check') + '已收款</button>' +
        '</div>';
    }
    return '<article class="delivery-card ' + (d.settled ? 'settled' : 'unsettled') + '" data-action="edit-delivery" data-id="' + d.id + '">' +
      '<div class="delivery-top">' + avatarHTML(d.customer) +
        '<div class="delivery-main">' +
          '<div class="delivery-name">' + esc(d.customer) + '<span class="chip ' + (d.settled ? 'chip-ok' : 'chip-warn') + '">' + (d.settled ? '已结清' : '未结清') + '</span></div>' +
          '<div class="delivery-meta">' + meta + '</div>' +
        '</div>' +
        '<div class="delivery-amt num">' + S.fmtMoney(d.amount) + '</div>' +
      '</div>' +
      '<div class="delivery-foot">' + foot + '</div>' +
    '</article>';
  }

  function renderDeliveryResults() {
    var t = getToday();
    var list = computeDeliveryFiltered().list;
    var total = 0, unpaid = 0;
    list.forEach(function (d) { total += d.amount; if (!d.settled) unpaid += d.amount; });
    total = S.round2(total);
    unpaid = S.round2(unpaid);

    var html = '<div class="result-line">' +
      '<span>找到 <b>' + list.length + '</b> 笔</span><i class="sep"></i>' +
      '<span>送货合计 <b>' + S.fmtMoney(total) + '</b></span><i class="sep"></i>' +
      '<span class="red">未收 <b>' + S.fmtMoney(unpaid) + '</b></span>' +
    '</div>';

    if (!list.length) {
      if (!state.deliveries.length) {
        return html + '<div class="card">' + emptyHTML({
          art: ART.box, title: '还没有送货记录',
          text: '送出去的货，不管收没收到钱，都记一笔。没给钱就选“未结清”，会自动记进欠款。',
          actions: '<button type="button" class="btn btn-primary" data-action="add-delivery">' + icon('plus') + '记第一笔送货</button>'
        }) + '</div>';
      }
      return html + '<div class="card">' + emptyHTML({
        art: ART.search, title: '没有找到符合条件的记录',
        text: '换个筛选条件试试，或者把搜索框清空。',
        actions: '<button type="button" class="btn btn-ghost" data-action="delivery-clear-filters">清空筛选条件</button>'
      }) + '</div>';
    }

    var shown = list.slice(0, ui.deliveryLimit);
    var groups = [], map = {};
    shown.forEach(function (d) {
      var ym = S.monthOf(d.date);
      if (!map[ym]) { map[ym] = { ym: ym, items: [], total: 0, unpaid: 0 }; groups.push(map[ym]); }
      map[ym].items.push(d);
      map[ym].total += d.amount;
      if (!d.settled) map[ym].unpaid += d.amount;
    });

    groups.forEach(function (g) {
      html += '<section class="month-group">' +
        '<div class="group-head">' +
          '<h3 class="group-title">' + S.monthCN(g.ym) + '</h3>' +
          '<span class="group-meta">送货合计 <b>' + S.fmtMoney(g.total) + '</b>' +
            (g.unpaid > 0 ? ' · <span class="unpaid">未收 <b>' + S.fmtMoney(g.unpaid) + '</b></span>' : '') +
          '</span>' +
        '</div>' +
        '<div class="delivery-list">' + g.items.map(function (d) { return deliveryCardHTML(d, t); }).join('') + '</div>' +
      '</section>';
    });

    if (list.length > shown.length) {
      html += '<div class="load-more"><button type="button" class="btn btn-ghost" data-action="delivery-more">显示更多（还有 ' + (list.length - shown.length) + ' 笔）</button></div>';
    }
    return html;
  }

  function renderDeliveries() {
    var months = deliveryMonthOptions();
    if (ui.deliveryMonth !== 'all' && months.indexOf(ui.deliveryMonth) === -1) ui.deliveryMonth = 'all';
    var f = computeDeliveryFiltered();
    var kw = ui.deliveryKeyword || '';

    function statusBtn(val, label, n) {
      return '<button type="button" data-action="delivery-status" data-status="' + val + '"' + (ui.deliveryStatus === val ? ' class="on"' : '') + '>' + label + ' ' + n + '</button>';
    }
    var monthOpts = '<option value="all"' + (ui.deliveryMonth === 'all' ? ' selected' : '') + '>全部月份</option>' +
      months.map(function (ym) {
        return '<option value="' + ym + '"' + (ui.deliveryMonth === ym ? ' selected' : '') + '>' + S.monthCN(ym) + '</option>';
      }).join('');

    var toolbar = '<div class="toolbar">' +
      '<div class="search-box">' + icon('search') +
        '<input type="text" inputmode="search" enterkeyhint="search" autocomplete="off" placeholder="搜客户名、备注或金额" value="' + esc(kw) + '" data-delivery-search aria-label="搜索送货记录">' +
        '<button type="button" class="search-clear" data-action="delivery-search-clear" aria-label="清空搜索"' + (kw ? '' : ' hidden') + '>' + icon('close') + '</button>' +
      '</div>' +
      '<div class="toolbar-row">' +
        '<div class="seg" role="group" aria-label="按结清状态筛选">' +
          statusBtn('all', '全部', f.counts.all) +
          statusBtn('unsettled', '未结清', f.counts.unsettled) +
          statusBtn('settled', '已结清', f.counts.settled) +
        '</div>' +
        '<div class="select-wrap"><select class="input-select" data-delivery-month aria-label="按月份筛选">' + monthOpts + '</select></div>' +
      '</div>' +
    '</div>';

    return '<div class="page">' +
      '<div class="page-head">' +
        '<div><h1 class="page-title">送货记录</h1><p class="page-sub">每送一次货记一行，收没收到钱都清楚</p></div>' +
        '<div class="page-head-actions"><button type="button" class="btn btn-primary" data-action="add-delivery">' + icon('plus') + '记送货</button></div>' +
      '</div>' +
      toolbar +
      '<div id="deliveryResults">' + renderDeliveryResults() + '</div>' +
    '</div>';
  }

  /* ============================================================
   * 9. 欠款汇总页
   * ============================================================ */

  var AGING_COLORS = { d30: '#F0BC5E', d60: '#EE8A4B', d90: '#D4554D' };

  function debtCustomerHTML(c, idx, t) {
    var isOpen = !!ui.debtOpen[c.customer];
    var ageTxt = c.ageDays > 0 ? '已欠 ' + c.ageDays + ' 天' : '今天送的';
    var itemsHtml = c.items.map(function (d) {
      var age = Math.max(0, S.daysBetween(d.date, t));
      return '<div class="debt-item">' +
        '<div class="debt-item-info"><b>' + S.dateCN(d.date) + ' ' + S.weekdayCN(d.date) + '</b>' +
          '<small>' + (d.note ? esc(d.note) : '送货') + ' · ' + (age > 0 ? '已欠 ' + age + ' 天' : '今天送的') + '</small></div>' +
        '<div class="debt-item-right">' +
          '<span class="debt-item-amt num">' + S.fmtMoney(d.amount) + '</span>' +
          '<button type="button" class="btn btn-green btn-settle" data-action="settle" data-id="' + d.id + '">' + icon('check') + '已收款</button>' +
        '</div>' +
      '</div>';
    }).join('');
    return '<article class="debt-cust' + (isOpen ? ' open' : '') + '">' +
      '<button type="button" class="debt-cust-head" data-action="toggle-debt" data-name="' + esc(c.customer) + '" aria-expanded="' + isOpen + '">' +
        '<span class="rank">' + (idx + 1) + '</span>' +
        avatarHTML(c.customer) +
        '<span class="debt-cust-main">' +
          '<span class="debt-cust-name">' + esc(c.customer) + '</span>' +
          '<span class="debt-cust-meta">' + c.count + ' 笔 · 最早 ' + S.dateCN(c.oldestDate) + ' · <span class="' + ageClass(c.ageDays) + '">' + ageTxt + '</span></span>' +
        '</span>' +
        '<span class="debt-cust-right">' +
          '<b class="debt-cust-amt num">' + S.fmtMoney(c.amount) + '</b>' +
          '<span class="debts-toggle">' + (isOpen ? '收起' : '查看明细') + icon('chev-down') + '</span>' +
        '</span>' +
      '</button>' +
      '<div class="debt-items"><div class="debt-items-inner"><div class="debt-items-pad">' + itemsHtml +
        '<button type="button" class="card-link" data-action="settle-all-customer" data-name="' + esc(c.customer) + '">一键收齐这位客户的欠款</button>' +
        '<button type="button" class="card-link" data-action="open-customer-by-name" data-name="' + esc(c.customer) + '">查看客户档案 ' + icon('arrow-right') + '</button>' +
      '</div></div></div>' +
    '</article>';
  }

  function renderDebts() {
    var t = getToday();
    var debt = S.debtSummary(state, t);

    if (!debt.list.length) {
      var noDelivery = state.deliveries.length === 0;
      return '<div class="page">' +
        '<div class="page-head"><div><h1 class="page-title">欠款汇总</h1><p class="page-sub">谁欠了钱、欠了多久，一目了然</p></div></div>' +
        '<div class="card">' + emptyHTML({
          art: ART.check, title: '没有欠款，真棒！',
          text: noDelivery ? '记送货时如果还没收钱，选“未结清”，这里就会自动帮你按客户记着。' : '送出去的货都收到钱了，一分不欠。以后有未结清的送货，会自动汇总到这里。',
          actions: noDelivery
            ? '<button type="button" class="btn btn-primary" data-action="add-delivery">' + icon('plus') + '记一笔送货</button>'
            : '<button type="button" class="btn btn-ghost" data-action="go-deliveries">查看送货记录</button>'
        }) + '</div>' +
      '</div>';
    }

    if (!ui.debtInit) {
      ui.debtOpen = {};
      ui.debtOpen[debt.list[0].customer] = true;
      ui.debtInit = true;
    }

    var buckets = S.agingBuckets(state, t);
    var maxAge = 0, oldestName = '';
    debt.list.forEach(function (c) { if (c.ageDays > maxAge) { maxAge = c.ageDays; oldestName = c.customer; } });
    var over60 = buckets[2];

    var hero = '<section class="debt-hero">' +
      '<div class="debt-hero-label">' + icon('coins') + '别人还欠我（未收欠款）</div>' +
      '<div class="debt-hero-val">' + S.fmtMoney(debt.total) + '</div>' +
      '<div class="debt-hero-sub"><span>' + debt.customers + ' 位客户</span><span>·</span><span>' + debt.count + ' 笔送货还没结清</span></div>' +
      '<div class="debt-hero-chips">' +
        '<span class="dh-chip">' + icon('clock') + (maxAge > 0 ? '最久一笔已欠 <b>' + maxAge + '</b> 天' : '都是今天送的') + '</span>' +
        '<span class="dh-chip">' + (over60.amount > 0
          ? '其中 60 天以上 <b>' + S.fmtMoney(over60.amount) + '</b>'
          : (buckets[1].amount > 0 ? '其中 31–60 天 <b>' + S.fmtMoney(buckets[1].amount) + '</b>' : '全部在 30 天内')) + '</span>' +
      '</div>' +
    '</section>';

    var totalB = debt.total || 1;
    var segs = buckets.map(function (b) {
      if (!(b.amount > 0)) return '';
      return '<span class="aging-seg" style="width:' + Math.max(3, (b.amount / totalB) * 100).toFixed(1) + '%;background:' + AGING_COLORS[b.key] + '"></span>';
    }).join('');
    var agingRows = buckets.map(function (b) {
      var zero = !(b.amount > 0);
      return '<div class="aging-item">' +
        '<i class="aging-dot" style="background:' + AGING_COLORS[b.key] + '"></i>' +
        '<span class="aging-info"><b>' + b.label + '</b><small>' + b.count + ' 笔 · 占 ' + sharePct(b.amount, debt.total) + '</small></span>' +
        '<span class="aging-amt' + (zero ? ' zero' : '') + '">' + S.fmtMoney(b.amount) + '</span>' +
      '</div>';
    }).join('');
    var agingCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">欠款账龄</h3><p class="card-desc">欠了多久，一眼就能看出来</p></div></div>' +
      '<div class="aging-bar" role="img" aria-label="欠款账龄分布">' + segs + '</div>' +
      '<div class="aging-legend">' + agingRows + '</div>' +
    '</section>';

    var topCount = Math.min(6, debt.list.length);
    var rankHeight = Math.max(112, topCount * 46 + 14);
    var rankCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">谁欠得最多</h3><p class="card-desc">按客户汇总' + (debt.list.length > 6 ? ' · 显示前 6 位' : '') + (oldestName ? ' · 最久的是 ' + esc(oldestName) : '') + '</p></div></div>' +
      '<div class="chart" id="debtRankChart" style="height:' + rankHeight + 'px"></div>' +
    '</section>';

    var custHtml = debt.list.map(function (c, i) { return debtCustomerHTML(c, i, t); }).join('');

    return '<div class="page">' +
      '<div class="page-head"><div><h1 class="page-title">欠款汇总</h1><p class="page-sub">点开客户，收到一笔就点一笔“已收款”</p></div>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="go-customers">' + icon('users') + '客户管理</button></div>' +
      hero +
      '<div class="debt-charts">' + agingCard + rankCard + '</div>' +
      '<div class="card-head" style="margin:4px 4px 10px"><div><h3 class="card-title">按客户看明细</h3><p class="card-desc">共 ' + debt.customers + ' 位客户 · 点客户名字展开或收起</p></div></div>' +
      '<div class="debt-cust-list">' + custHtml + '</div>' +
    '</div>';
  }

  function afterDebts() {
    var debt = S.debtSummary(state, getToday());
    if (debt.total > 0 && debt.list.length && document.getElementById('debtRankChart')) {
      C.debtRanking('debtRankChart', debt.list);
    }
  }

  /* ============================================================
   * 9.5 客户管理 / 供应商与进货
   * ============================================================ */

  function filteredCustomers() {
    var all = S.customerProfiles(state, getToday());
    var kw = (ui.customerKeyword || '').trim().toLowerCase();
    if (!kw) return all;
    return all.filter(function (c) {
      return (c.name + ' ' + c.phone + ' ' + c.address + ' ' + c.note).toLowerCase().indexOf(kw) >= 0;
    });
  }

  function customerRowsHTML(list) {
    if (!list.length) {
      return emptyHTML({
        art: ART.users || ART.check,
        title: ui.customerKeyword ? '没找到这个客户' : '还没有客户',
        text: ui.customerKeyword ? '换个名字或手机号再搜搜看。' : '记一笔送货时填客户名字，就会自动生成客户档案。',
        actions: ui.customerKeyword ? '' : '<button type="button" class="btn btn-primary btn-sm" data-action="add-customer">' + icon('plus') + '新增客户</button>'
      });
    }
    return list.map(function (c) {
      var key = c.id ? 'data-id="' + esc(c.id) + '"' : 'data-name="' + esc(c.name) + '"';
      var sub = c.count ? c.count + ' 笔送货 · 最近 ' + S.dateCN(c.lastDate) : '还没有送货记录';
      if (c.phone) sub = c.phone + ' · ' + sub;
      return '<button type="button" class="profile-row" data-action="open-customer" ' + key + '>' +
        avatarHTML(c.name) +
        '<span class="profile-main"><b>' + esc(c.name) + '</b><small>' + esc(sub) + '</small></span>' +
        '<span class="profile-right">' +
          (c.debt > 0
            ? '<b class="num red">' + S.fmtMoney(c.debt) + '</b><small>未收欠款</small>'
            : '<b class="num">' + S.fmtMoney(c.total) + '</b><small>累计送货</small>') +
        '</span>' + icon('chev-right') +
      '</button>';
    }).join('');
  }

  function renderCustomers() {
    var t = getToday();
    var all = S.customerProfiles(state, t);
    var debt = S.debtSummary(state, t);
    var withDebt = all.filter(function (c) { return c.debt > 0; }).length;
    var list = filteredCustomers();
    var hero = '<section class="card profile-hero">' +
      '<div class="profile-stat"><span>客户总数</span><b class="num">' + all.length + '</b><small>位</small></div>' +
      '<div class="profile-stat"><span>有欠款的客户</span><b class="num red">' + withDebt + '</b><small>位</small></div>' +
      '<div class="profile-stat"><span>合计未收欠款</span><b class="num red">' + S.fmtMoney(debt.total) + '</b><small>记送货时自动算</small></div>' +
    '</section>';
    var tools = '<div class="list-tools">' +
      '<input type="search" class="input" data-customer-search placeholder="搜客户名字或手机号" value="' + esc(ui.customerKeyword || '') + '" aria-label="搜索客户">' +
      '<button type="button" class="btn btn-ghost btn-sm" data-action="customer-search-clear"' + (ui.customerKeyword ? '' : ' hidden') + '>清空</button>' +
      '<button type="button" class="btn btn-primary" data-action="add-customer">' + icon('plus') + '新增客户</button>' +
    '</div>';
    return '<div class="page">' +
      '<div class="page-head"><div><h1 class="page-title">客户管理</h1><p class="page-sub">客户档案、送货记录和欠款，都在这里</p></div>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="add-delivery">' + icon('plus') + '记送货</button></div>' +
      hero + tools + '<div class="profile-list" id="customerList">' + customerRowsHTML(list) + '</div>' +
    '</div>';
  }

  function filteredPurchases() {
    var list = (state.purchases || []).slice();
    var status = ui.supplierStatus || 'all';
    var kw = (ui.supplierKeyword || '').trim().toLowerCase();
    list = list.filter(function (p) {
      if (status === 'unpaid' && p.paid) return false;
      if (status === 'paid' && !p.paid) return false;
      if (kw) {
        var hay = (p.supplier + ' ' + p.note + ' ' + p.amount).toLowerCase();
        if (hay.indexOf(kw) < 0) return false;
      }
      return true;
    });
    list.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? 1 : -1;
      return String(b.createdAt).localeCompare(String(a.createdAt));
    });
    return list;
  }

  function purchaseRowsHTML(list) {
    if (!list.length) {
      return emptyHTML({
        art: ART.box,
        title: ui.supplierKeyword || ui.supplierStatus !== 'all' ? '没有符合条件的进货' : '还没有进货记录',
        text: '记一笔进货，付没付钱都清清楚楚，没付的会自动算进应付货款。',
        actions: '<button type="button" class="btn btn-primary btn-sm" data-action="add-purchase">' + icon('plus') + '记一笔进货</button>'
      });
    }
    var shown = list.slice(0, ui.supplierLimit || 30);
    var html = shown.map(function (p) {
      var itemsText = S.purchaseItemsSummary(p.items);
      var sub = itemsText ? (p.note ? itemsText + ' · ' + p.note : itemsText) : (p.note || (p.paid ? '已付款' : '未付款'));
      return '<div class="purchase-row">' +
        '<button type="button" class="purchase-main" data-action="edit-purchase" data-id="' + esc(p.id) + '">' +
          '<span class="purchase-date">' + S.dateCN(p.date) + '</span>' +
          '<span class="purchase-info"><b>' + esc(p.supplier) + '</b><small>' + esc(sub) + '</small></span>' +
          '<span class="purchase-amt num">' + S.fmtMoney(p.amount) + '</span>' +
          '<span class="status-pill ' + (p.paid ? 'ok' : 'warn') + '">' + (p.paid ? '已付款' : '未付款') + '</span>' +
        '</button>' +
        (p.paid ? '' : '<button type="button" class="btn btn-green btn-sm" data-action="pay-purchase" data-id="' + esc(p.id) + '">已付款</button>') +
      '</div>';
    }).join('');
    if (list.length > shown.length) {
      html += '<button type="button" class="card-link" data-action="supplier-more">再看 ' + Math.min(30, list.length - shown.length) + ' 笔 ' + icon('chev-down') + '</button>';
    }
    return html;
  }

  function filteredSuppliers() {
    var all = S.supplierProfiles(state, getToday());
    var kw = (ui.supplierKeyword || '').trim().toLowerCase();
    if (!kw) return all;
    return all.filter(function (s) {
      return (s.name + ' ' + s.contact + ' ' + s.phone + ' ' + s.note).toLowerCase().indexOf(kw) >= 0;
    });
  }

  function supplierRowsHTML(list) {
    if (!list.length) {
      return emptyHTML({
        art: ART.box,
        title: ui.supplierKeyword ? '没找到这个供应商' : '还没有供应商',
        text: ui.supplierKeyword ? '换个名字再搜搜看。' : '记一笔进货时填供应商名字，就会自动生成档案。',
        actions: ui.supplierKeyword ? '' : '<button type="button" class="btn btn-primary btn-sm" data-action="add-supplier">' + icon('plus') + '新增供应商</button>'
      });
    }
    return list.map(function (s) {
      var key = s.id ? 'data-id="' + esc(s.id) + '"' : 'data-name="' + esc(s.name) + '"';
      var sub = s.count ? s.count + ' 笔进货 · 最近 ' + S.dateCN(s.lastDate) : '还没有进货记录';
      if (s.contact) sub = s.contact + ' · ' + sub;
      return '<button type="button" class="profile-row" data-action="open-supplier" ' + key + '>' +
        avatarHTML(s.name) +
        '<span class="profile-main"><b>' + esc(s.name) + '</b><small>' + esc(sub) + '</small></span>' +
        '<span class="profile-right">' +
          (s.payable > 0
            ? '<b class="num red">' + S.fmtMoney(s.payable) + '</b><small>未付货款</small>'
            : '<b class="num">' + S.fmtMoney(s.total) + '</b><small>累计进货</small>') +
        '</span>' + icon('chev-right') +
      '</button>';
    }).join('');
  }

  function renderSuppliers() {
    var t = getToday();
    var ym = S.monthOf(t);
    var all = S.supplierProfiles(state, t);
    var pay = S.payablesSummary(state, t);
    var purchased = S.purchaseMonthTotal(state, ym);
    var tab = ui.supplierTab === 'purchases' ? 'purchases' : 'suppliers';
    var hero = '<section class="card profile-hero">' +
      '<div class="profile-stat"><span>供应商</span><b class="num">' + all.length + '</b><small>家</small></div>' +
      '<div class="profile-stat"><span>本月进货</span><b class="num">' + S.fmtMoney(purchased) + '</b><small>按进货日期算</small></div>' +
      '<div class="profile-stat"><span>未付货款</span><b class="num red">' + S.fmtMoney(pay.total) + '</b><small>' + pay.count + ' 笔 · ' + pay.suppliers + ' 家</small></div>' +
    '</section>';
    var tabs = '<div class="seg supplier-tabs" role="group" aria-label="切换供应商与进货记录">' +
      '<button type="button" data-action="supplier-tab" data-tab="suppliers"' + (tab === 'suppliers' ? ' class="on"' : '') + '>供应商</button>' +
      '<button type="button" data-action="supplier-tab" data-tab="purchases"' + (tab === 'purchases' ? ' class="on"' : '') + '>进货记录</button>' +
    '</div>';
    var tools;
    if (tab === 'purchases') {
      tools = '<div class="list-tools">' +
        '<input type="search" class="input" data-supplier-search placeholder="搜供应商或备注" value="' + esc(ui.supplierKeyword || '') + '" aria-label="搜索进货记录">' +
        '<button type="button" class="btn btn-ghost" data-action="supplier-search-clear"' + (ui.supplierKeyword ? '' : ' hidden') + '>清空</button>' +
        '<button type="button" class="btn btn-ghost" data-action="scan-purchase">' + icon('file') + '拍进货单识别</button>' +
        '<button type="button" class="btn btn-primary" data-action="add-purchase">' + icon('plus') + '记进货</button></div>' +
        '<div class="seg small-seg" role="group" aria-label="筛选付款状态">' +
          '<button type="button" data-action="supplier-status" data-status="all"' + (ui.supplierStatus === 'all' ? ' class="on"' : '') + '>全部</button>' +
          '<button type="button" data-action="supplier-status" data-status="unpaid"' + (ui.supplierStatus === 'unpaid' ? ' class="on"' : '') + '>未付款</button>' +
          '<button type="button" data-action="supplier-status" data-status="paid"' + (ui.supplierStatus === 'paid' ? ' class="on"' : '') + '>已付款</button>' +
        '</div>';
    } else {
      tools = '<div class="list-tools">' +
        '<input type="search" class="input" data-supplier-search placeholder="搜供应商名字或联系人" value="' + esc(ui.supplierKeyword || '') + '" aria-label="搜索供应商">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="supplier-search-clear"' + (ui.supplierKeyword ? '' : ' hidden') + '>清空</button>' +
        '<button type="button" class="btn btn-primary" data-action="add-supplier">' + icon('plus') + '新增供应商</button></div>';
    }
    var body = tab === 'purchases'
      ? '<div class="purchase-list" id="supplierList">' + purchaseRowsHTML(filteredPurchases()) + '</div>'
      : '<div class="profile-list" id="supplierList">' + supplierRowsHTML(filteredSuppliers()) + '</div>';
    return '<div class="page">' +
      '<div class="page-head"><div><h1 class="page-title">供应商与进货</h1><p class="page-sub">谁供的货、欠多少货款，心里有数</p></div></div>' +
      hero + tabs + tools + body +
    '</div>';
  }

  /** 客户档案：新建 / 查看 / 修改，并与送货、欠款联动 */
  function openCustomerSheet(id, presetName) {
    var c = findProfile('customers', id, presetName);
    var editing = !!c;
    var t = getToday();
    var st = editing ? S.customerStats(state, c.name, t) : null;
    var body = '<form id="customerForm" novalidate autocomplete="off">' +
      '<div class="field"><div class="field-label"><span>客户名字</span></div>' +
        '<input type="text" class="input" id="custName" maxlength="20" value="' + esc(editing ? c.name : (presetName || '')) + '" placeholder="比如：李记饭店" data-autofocus></div>' +
      '<div class="field"><div class="field-label"><span>手机号</span><small>选填</small></div>' +
        '<input type="tel" class="input" id="custPhone" maxlength="20" value="' + esc(editing ? c.phone : '') + '" placeholder="方便送货时联系"></div>' +
      '<div class="field"><div class="field-label"><span>地址</span><small>选填</small></div>' +
        '<input type="text" class="input" id="custAddress" maxlength="60" value="' + esc(editing ? c.address : '') + '" placeholder="送货到哪里"></div>' +
      '<div class="field"><div class="field-label"><span>备注</span><small>选填</small></div>' +
        '<input type="text" class="input" id="custNote" maxlength="80" value="' + esc(editing ? c.note : '') + '" placeholder="比如：月底统一结账"></div>' +
      '<p class="form-error" id="custError" role="alert" hidden></p>' +
    '</form>';
    if (editing) {
      var items = (state.deliveries || []).filter(function (d) { return d.customer === c.name; })
        .sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 6);
      var itemsHtml = items.map(function (d) {
        return '<div class="mini-row"><span>' + S.dateCN(d.date) + ' · ' + esc(d.note || '送货') + '</span>' +
          '<b class="num">' + S.fmtMoney(d.amount) + '</b>' +
          (d.settled ? '<span class="status-pill ok">已收</span>' : '<button type="button" class="btn btn-green btn-sm" data-action="settle" data-id="' + esc(d.id) + '">已收款</button>') +
        '</div>';
      }).join('');
      body += '<div class="profile-detail">' +
        '<div class="detail-stats"><div><b class="num">' + st.count + '</b><small>笔送货</small></div>' +
          '<div><b class="num">' + S.fmtMoney(st.total) + '</b><small>累计送货</small></div>' +
          '<div><b class="num red">' + S.fmtMoney(st.debt) + '</b><small>未收欠款</small></div></div>' +
        '<div class="card-title" style="margin-top:14px">最近送货</div>' +
        (itemsHtml || '<p class="field-hint">还没有送货记录。</p>') +
        '<button type="button" class="card-link" data-action="go-customer-deliveries" data-name="' + esc(c.name) + '">查看这个客户的全部送货 ' + icon('arrow-right') + '</button>' +
      '</div>';
    }
    var foot = '<button type="submit" form="customerForm" class="btn btn-primary btn-lg">保存档案</button>' +
      (editing ? '<button type="button" class="btn btn-ghost" data-action="customer-add-delivery" data-name="' + esc(c.name) + '">记一笔送货</button>' : '');
    openSheet({
      title: editing ? '客户档案 · ' + c.name : '新增客户',
      sub: editing ? '档案和送货记录按名字自动关联' : '也可以不新增，直接记送货时填名字',
      body: body, foot: foot,
      onMount: function (sheet) {
        var form = $('#customerForm', sheet), err = $('#custError', sheet);
        var nameEl = $('#custName', sheet);
        function showErr(msg) { err.textContent = msg; err.hidden = false; }
        nameEl.addEventListener('input', function () { err.hidden = true; });
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var name = nameEl.value.trim().replace(/\s+/g, ' ').slice(0, 20);
          if (!name) { showErr('请填写客户名字'); return; }
          var dup = findProfile('customers', '', name);
          if (dup && dup !== c) { showErr('已经有这位客户了，请从列表里打开'); return; }
          snapshot();
          if (editing) {
            c.name = name;
            c.phone = $('#custPhone', sheet).value.trim().slice(0, 20);
            c.address = $('#custAddress', sheet).value.trim().slice(0, 60);
            c.note = $('#custNote', sheet).value.trim().slice(0, 80);
            toast('已保存客户档案');
          } else {
            state.customers.push({
              id: S.uid('c'), name: name,
              phone: $('#custPhone', sheet).value.trim().slice(0, 20),
              address: $('#custAddress', sheet).value.trim().slice(0, 60),
              note: $('#custNote', sheet).value.trim().slice(0, 80),
              createdAt: nowIso()
            });
            toast('已新增客户：' + name);
          }
          closeSheet(true);
          persistAndRender();
        });
      }
    });
  }

  /** 供应商档案：新建 / 查看 / 修改，并与进货、应付账款联动 */
  function openSupplierSheet(id, presetName) {
    var s = findProfile('suppliers', id, presetName);
    var editing = !!s;
    var t = getToday();
    var st = editing ? S.supplierStats(state, s.name, t) : null;
    var body = '<form id="supplierForm" novalidate autocomplete="off">' +
      '<div class="field"><div class="field-label"><span>供应商名字</span></div>' +
        '<input type="text" class="input" id="supName" maxlength="20" value="' + esc(editing ? s.name : (presetName || '')) + '" placeholder="比如：福源批发部" data-autofocus></div>' +
      '<div class="field"><div class="field-label"><span>联系人</span><small>选填</small></div>' +
        '<input type="text" class="input" id="supContact" maxlength="20" value="' + esc(editing ? s.contact : '') + '" placeholder="比如：王经理"></div>' +
      '<div class="field"><div class="field-label"><span>手机号</span><small>选填</small></div>' +
        '<input type="tel" class="input" id="supPhone" maxlength="20" value="' + esc(editing ? s.phone : '') + '" placeholder="联系电话"></div>' +
      '<div class="field"><div class="field-label"><span>地址</span><small>选填</small></div>' +
        '<input type="text" class="input" id="supAddress" maxlength="60" value="' + esc(editing ? s.address : '') + '" placeholder="在哪儿进货"></div>' +
      '<div class="field"><div class="field-label"><span>备注</span><small>选填</small></div>' +
        '<input type="text" class="input" id="supNote" maxlength="80" value="' + esc(editing ? s.note : '') + '" placeholder="比如：周一周四送货"></div>' +
      '<p class="form-error" id="supError" role="alert" hidden></p>' +
    '</form>';
    if (editing) {
      var items = (state.purchases || []).filter(function (p) { return p.supplier === s.name; })
        .sort(function (a, b) { return a.date < b.date ? 1 : -1; }).slice(0, 6);
      var itemsHtml = items.map(function (p) {
        return '<div class="mini-row"><span>' + S.dateCN(p.date) + ' · ' + esc(p.note || '进货') + '</span>' +
          '<b class="num">' + S.fmtMoney(p.amount) + '</b>' +
          (p.paid ? '<span class="status-pill ok">已付</span>' : '<button type="button" class="btn btn-green btn-sm" data-action="pay-purchase" data-id="' + esc(p.id) + '">已付款</button>') +
        '</div>';
      }).join('');
      body += '<div class="profile-detail">' +
        '<div class="detail-stats"><div><b class="num">' + st.count + '</b><small>笔进货</small></div>' +
          '<div><b class="num">' + S.fmtMoney(st.total) + '</b><small>累计进货</small></div>' +
          '<div><b class="num red">' + S.fmtMoney(st.payable) + '</b><small>未付货款</small></div></div>' +
        '<div class="card-title" style="margin-top:14px">最近进货</div>' +
        (itemsHtml || '<p class="field-hint">还没有进货记录。</p>') +
        '<div class="detail-actions">' +
          '<button type="button" class="btn btn-ghost btn-sm" data-action="supplier-add-purchase" data-name="' + esc(s.name) + '">记一笔进货</button>' +
          (st.payable > 0 ? '<button type="button" class="btn btn-green btn-sm" data-action="pay-all-supplier" data-name="' + esc(s.name) + '">一键付清 ' + S.fmtMoney(st.payable) + '</button>' : '') +
        '</div>' +
      '</div>';
    }
    var foot = '<button type="submit" form="supplierForm" class="btn btn-primary btn-lg">保存档案</button>' +
      (editing ? '<button type="button" class="btn btn-ghost" data-action="supplier-add-purchase" data-name="' + esc(s.name) + '">记一笔进货</button>' : '');
    openSheet({
      title: editing ? '供应商档案 · ' + s.name : '新增供应商',
      sub: editing ? '档案和进货记录按名字自动关联' : '也可以不新增，直接记进货时填名字',
      body: body, foot: foot,
      onMount: function (sheet) {
        var form = $('#supplierForm', sheet), err = $('#supError', sheet);
        var nameEl = $('#supName', sheet);
        function showErr(msg) { err.textContent = msg; err.hidden = false; }
        nameEl.addEventListener('input', function () { err.hidden = true; });
        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var name = nameEl.value.trim().replace(/\s+/g, ' ').slice(0, 20);
          if (!name) { showErr('请填写供应商名字'); return; }
          var dup = findProfile('suppliers', '', name);
          if (dup && dup !== s) { showErr('已经有这家供应商了，请从列表里打开'); return; }
          snapshot();
          var vals = {
            contact: $('#supContact', sheet).value.trim().slice(0, 20),
            phone: $('#supPhone', sheet).value.trim().slice(0, 20),
            address: $('#supAddress', sheet).value.trim().slice(0, 60),
            note: $('#supNote', sheet).value.trim().slice(0, 80)
          };
          if (editing) {
            s.name = name;
            s.contact = vals.contact; s.phone = vals.phone; s.address = vals.address; s.note = vals.note;
            toast('已保存供应商档案');
          } else {
            state.suppliers.push({
              id: S.uid('s'), name: name, contact: vals.contact, phone: vals.phone,
              address: vals.address, note: vals.note, createdAt: nowIso()
            });
            toast('已新增供应商：' + name);
          }
          closeSheet(true);
          persistAndRender();
        });
      }
    });
  }

  /** 一键收款 / 一键付款（可撤销） */
  function settleAllCustomer(name) {
    var list = (state.deliveries || []).filter(function (d) { return d.customer === name && !d.settled; });
    if (!list.length) { toast('这位客户没有未收的账'); return; }
    var amount = list.reduce(function (a, d) { return a + d.amount; }, 0);
    openConfirm({
      title: '一键收齐 ' + name + ' 的欠款？',
      text: '共 ' + list.length + ' 笔，合计 ' + S.fmtMoney(amount) + '，结清日期记为今天。',
      confirmText: '确认收款',
      onConfirm: function () {
        snapshot();
        list.forEach(function (d) { d.settled = true; d.settleDate = getToday(); });
        closeSheet(true);
        persistAndRender();
        toast('已收 ' + S.fmtMoney(amount) + '（' + name + '）· 计入今天的外送收款', { actions: [{ label: '撤销', fn: undoLast }] });
      }
    });
  }

  function payAllSupplier(name) {
    var list = (state.purchases || []).filter(function (p) { return p.supplier === name && !p.paid; });
    if (!list.length) { toast('这家供应商没有未付的货款'); return; }
    var amount = list.reduce(function (a, p) { return a + p.amount; }, 0);
    openConfirm({
      title: '一键付清 ' + name + ' 的货款？',
      text: '共 ' + list.length + ' 笔，合计 ' + S.fmtMoney(amount) + '，付款日期记为今天。',
      confirmText: '确认付款',
      onConfirm: function () {
        snapshot();
        list.forEach(function (p) { p.paid = true; p.payDate = getToday(); });
        closeSheet(true);
        persistAndRender();
        toast('已付 ' + S.fmtMoney(amount) + '（' + name + '）', { actions: [{ label: '撤销', fn: undoLast }] });
      }
    });
  }

  /** 记进货 / 改进货 */
  /** 进货表单里的一行货品：名称、数量、单位、单价、小计 */
  function purchaseItemRowHTML(it) {
    it = it || {};
    var qtyVal = it.qty > 0 ? S.fmtInput(it.qty) : '';
    var priceVal = it.price > 0 ? S.fmtInput(it.price) : '';
    return '<div class="item-row">' +
      '<div class="item-row-top">' +
        '<input type="text" class="input item-name" maxlength="20" autocomplete="off" placeholder="货品名称，比如大米" value="' + esc(it.name || '') + '" aria-label="货品名称">' +
        '<button type="button" class="item-del" data-item-del aria-label="删除这一行货品" title="删除这一行">' + icon('close') + '</button>' +
      '</div>' +
      '<div class="item-row-grid">' +
        '<label class="item-cell"><span>数量</span><input type="text" class="input item-qty" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(qtyVal) + '" aria-label="数量"></label>' +
        '<label class="item-cell"><span>单位</span><input type="text" class="input item-unit" maxlength="4" autocomplete="off" placeholder="袋/箱" value="' + esc(it.unit || '') + '" aria-label="单位"></label>' +
        '<label class="item-cell"><span>单价</span><input type="text" class="input item-price" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(priceVal) + '" aria-label="单价"></label>' +
        '<div class="item-cell item-sub"><span>小计</span><b class="num">¥0</b></div>' +
      '</div>' +
    '</div>';
  }

  function openPurchaseSheet(id, presetSupplier, prefill) {
    var t = getToday();
    var editing = id ? findPurchase(id) : null;
    var pre = prefill || null;
    var names = S.supplierProfiles(state, t).map(function (s) { return s.name; });
    var wasPaid = pre ? !!pre.paid : (editing ? editing.paid : false);
    var prePayDate = pre && pre.paid && pre.payDate && S.isValidYMD(pre.payDate) ? pre.payDate : t;
    var initPayDate = pre ? prePayDate : (editing && editing.paid && editing.payDate ? editing.payDate : t);
    var initSupplier = (pre && pre.supplier) ? pre.supplier : (editing ? editing.supplier : (presetSupplier || ''));
    var initAmount = (pre && pre.amount > 0) ? S.fmtInput(pre.amount) : (editing ? S.fmtInput(editing.amount) : '');
    var initDate = (pre && pre.date && S.isValidYMD(pre.date)) ? pre.date : (editing ? editing.date : t);
    var preNote = pre && pre.note && (pre.keepNote || !(pre.items && pre.items.length)) ? String(pre.note).slice(0, 60) : '';
    var initNote = pre ? (preNote || (editing ? editing.note : '')) : (editing ? editing.note : '');
    var initItems = (pre && Array.isArray(pre.items) && pre.items.length) ? pre.items : (editing ? (editing.items || []) : []);
    var rowsHTML = initItems.length ? initItems.map(function (it) { return purchaseItemRowHTML(it); }).join('') : purchaseItemRowHTML({});
    var body = '<form id="purchaseForm" novalidate autocomplete="off">' +
      (pre ? '<div class="scan-filled-tip">' + icon('spark') + '<span>这些信息是从货单照片里认出来的，请对照货单核对一下，没问题再点保存。</span></div>' : '') +
      '<div class="pur-scan-row">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="scan-purchase-from-form" data-purchase-id="' + esc(editing ? editing.id : '') + '">' + icon('file') + ' 拍进货单照片，自动填</button>' +
        '<span class="field-hint">拍下供应商的进货单或送货单，自动认出供应商、货品、数量、单价和金额' + (editing ? '，核对后覆盖保存到这一笔' : '') + '</span>' +
      '</div>' +
      '<div class="field"><div class="field-label"><span>哪家供应商</span>' + (names.length ? '<small>点名字可直接填</small>' : '') + '</div>' +
        '<input type="text" class="input" id="purSupplier" maxlength="20" autocomplete="off" placeholder="供应商名字" value="' + esc(initSupplier) + '" data-autofocus list="supplierDatalist">' +
        '<datalist id="supplierDatalist">' + names.map(function (n) { return '<option value="' + esc(n) + '"></option>'; }).join('') + '</datalist>' +
        (names.length ? '<div class="chips" id="supplierChips">' + names.slice(0, 8).map(function (n) {
          return '<button type="button" class="chip-btn" data-chip-supplier="' + esc(n) + '">' + esc(n) + '</button>';
        }).join('') + '</div>' : '') +
      '</div>' +
      '<div class="field"><div class="field-label"><span>货品明细</span><small>送了哪些货、每种多少、单价多少</small></div>' +
        '<div class="item-rows" id="purItems">' + rowsHTML + '</div>' +
        '<button type="button" class="btn btn-ghost btn-sm item-add" id="purAddItem">' + icon('plus') + ' 添加一种货</button>' +
      '</div>' +
      '<div class="field"><div class="field-label"><span>进货金额</span><small>按货品明细自动算，也可以手动改</small></div>' +
        '<div class="amount-box"><span class="cur">¥</span><input type="text" id="purAmount" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(initAmount) + '" aria-label="进货金额"></div>' +
        '<p class="field-hint" id="purAmountHint">填好货品的数量和单价，这里会自动算合计。</p></div>' +
      '<div class="field"><div class="field-label"><span>进货日期</span>' +
        '<button type="button" class="pill-btn" data-pur-quick="' + t + '">今天</button></div>' +
        '<input type="date" class="input input-date" id="purDate" value="' + initDate + '" max="' + t + '"></div>' +
      '<div class="field"><div class="field-label"><span>货款付了吗</span><small>没付就自动记到应付货款</small></div>' +
        '<div class="choice-row" id="paidChoice" role="group" aria-label="是否付款">' +
          '<button type="button" class="choice' + (wasPaid ? '' : ' on') + '" data-value="unpaid">未付款</button>' +
          '<button type="button" class="choice' + (wasPaid ? ' on' : '') + '" data-value="paid">已付款</button>' +
        '</div>' +
        '<div class="settle-date-wrap" id="payDateWrap"' + (wasPaid ? '' : ' hidden') + '>' +
          '<div class="field-label"><span>付款日期</span></div>' +
          '<input type="date" class="input input-date" id="purPayDate" value="' + esc(initPayDate) + '" max="' + t + '"></div>' +
      '</div>' +
      '<div class="field"><div class="field-label"><span>备注</span><small>选填，其他要记的事</small></div>' +
        '<input type="text" class="input" id="purNote" maxlength="60" placeholder="比如：送了 3 箱饮料、月底一起结账" value="' + esc(initNote) + '"></div>' +
      '<p class="form-error" id="purError" role="alert" hidden></p>' +
    '</form>';
    var foot = '<button type="submit" form="purchaseForm" class="btn btn-primary btn-lg" id="purSubmit">' + (editing ? '保存修改' : '保存') + '</button>' +
      (editing ? '<button type="button" class="link-danger" id="purDelete">删除这笔进货</button>' : '');
    openSheet({
      title: editing ? '修改进货记录' : '记一笔进货',
      sub: pre ? '已从货单识别，请核对一下再保存' : (editing ? '改好后点保存，应付货款会自动更新' : '没付款就选“未付款”，会自动记进应付货款'),
      body: body, foot: foot,
      onMount: function (sheet) {
        var supplierInput = $('#purSupplier', sheet), amountInput = $('#purAmount', sheet);
        var dateInput = $('#purDate', sheet), payWrap = $('#payDateWrap', sheet), payInput = $('#purPayDate', sheet);
        var noteInput = $('#purNote', sheet), errEl = $('#purError', sheet), delBtn = $('#purDelete', sheet);
        var form = $('#purchaseForm', sheet), choices = $$('.choice', sheet);
        var paid = wasPaid, armed = false, armTimer = null;
        function clearErr() { errEl.hidden = true; errEl.textContent = ''; }
        function showErr(msg, focusEl) {
          errEl.textContent = msg; errEl.hidden = false;
          errEl.classList.remove('shake'); void errEl.offsetWidth; errEl.classList.add('shake');
          if (focusEl) { try { focusEl.focus(); } catch (e) {} }
        }
        function setPaid(val) {
          paid = val === 'paid';
          choices.forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-value') === (paid ? 'paid' : 'unpaid')); });
          payWrap.hidden = !paid;
          if (paid && !payInput.value) payInput.value = dateInput.value || t;
          clearErr();
        }
        function resetArm() {
          armed = false;
          if (armTimer) { clearTimeout(armTimer); armTimer = null; }
          if (delBtn) { delBtn.classList.remove('armed'); delBtn.textContent = '删除这笔进货记录'; }
        }
        $$('[data-chip-supplier]', sheet).forEach(function (b) {
          b.addEventListener('click', function () {
            supplierInput.value = b.getAttribute('data-chip-supplier');
            clearErr();
            if (isFinePointer) { try { amountInput.focus(); } catch (e) {} }
          });
        });
        $('[data-pur-quick]', sheet).addEventListener('click', function () { dateInput.value = t; clearErr(); });
        dateInput.addEventListener('change', function () { if (paid) payInput.value = dateInput.value || t; clearErr(); });
        choices.forEach(function (b) { b.addEventListener('click', function () { setPaid(b.getAttribute('data-value')); }); });
        [supplierInput, amountInput, noteInput].forEach(function (i) { i.addEventListener('input', clearErr); });

        /* ---------- 货品明细：可增删改，自动算每行小计和合计金额 ---------- */
        var itemsBox = $('#purItems', sheet), addItemBtn = $('#purAddItem', sheet);
        function itemRows() { return $$('.item-row', itemsBox); }
        function readItemRow(row) {
          var nameEl = $('.item-name', row), qtyEl = $('.item-qty', row), unitEl = $('.item-unit', row), priceEl = $('.item-price', row);
          var name = nameEl.value.trim().replace(/\s+/g, ' ').slice(0, 20);
          var qtyRaw = qtyEl.value.trim(), priceRaw = priceEl.value.trim();
          var qty = qtyRaw === '' ? 0 : S.parseAmount(qtyRaw);
          var price = priceRaw === '' ? 0 : S.parseAmount(priceRaw);
          var unit = unitEl.value.trim().slice(0, 4);
          return {
            row: row, nameEl: nameEl, qtyEl: qtyEl, priceEl: priceEl,
            name: name, qtyRaw: qtyRaw, priceRaw: priceRaw, qty: qty, price: price, unit: unit,
            hasAny: !!(name || qtyRaw || priceRaw || unit)
          };
        }
        function recalcFromItems(updateAmount) {
          var sum = 0;
          var anyFilled = false;
          itemRows().forEach(function (row) {
            var r = readItemRow(row);
            if (r.hasAny) anyFilled = true;
            var line = (isFinite(r.qty) && r.qty > 0 && isFinite(r.price) && r.price >= 0) ? S.round2(r.qty * r.price) : 0;
            sum += line;
            var subEl = $('.item-sub b', row);
            if (subEl) subEl.textContent = S.fmtMoney(line);
          });
          sum = S.round2(sum);
          if (updateAmount === false) return sum; // 刚打开表单时只算每行小计，不改已有的进货金额
          // 有货品就自动更新金额；所有行都清空了就保留原金额，方便只填总额的记法
          if (sum > 0) amountInput.value = S.fmtInput(sum);
          else if (anyFilled) amountInput.value = '';
          return sum;
        }
        itemsBox.addEventListener('input', function (e) {
          clearErr();
          if (e.target && e.target.closest && e.target.closest('.item-row')) recalcFromItems();
        });
        itemsBox.addEventListener('click', function (e) {
          var del = e.target && e.target.closest ? e.target.closest('[data-item-del]') : null;
          if (!del) return;
          var row = del.closest('.item-row');
          if (!row) return;
          if (itemRows().length <= 1) {
            // 只剩最后一行：不删空壳，只清空内容
            $$('input', row).forEach(function (i) { i.value = ''; });
          } else {
            row.parentNode.removeChild(row);
          }
          recalcFromItems();
          clearErr();
        });
        addItemBtn.addEventListener('click', function () {
          itemsBox.insertAdjacentHTML('beforeend', purchaseItemRowHTML({}));
          var rows = itemRows();
          var last = rows[rows.length - 1];
          var ni = last ? $('.item-name', last) : null;
          if (ni) { try { ni.focus(); } catch (e) {} }
          clearErr();
        });
        recalcFromItems(false); // 打开时只显示每行小计，金额保持已有值（可能是识别出的总额或手动改过的）

        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var supplier = supplierInput.value.trim().replace(/\s+/g, ' ').slice(0, 20);
          if (!supplier) { showErr('请填写供应商名字', supplierInput); return; }
          // 先校验并收集货品明细
          var items = [];
          var rows = itemRows();
          for (var ri = 0; ri < rows.length; ri++) {
            var r = readItemRow(rows[ri]);
            if (!r.name) {
              if (r.qtyRaw || r.priceRaw) { showErr('第 ' + (ri + 1) + ' 行货品还没填名称', r.nameEl); return; }
              continue;
            }
            if (!isFinite(r.qty) || r.qty <= 0) { showErr('货品“' + r.name + '”的数量要填大于 0 的数字', r.qtyEl); return; }
            if (r.qty > 99999) { showErr('货品“' + r.name + '”的数量太大了，请检查一下', r.qtyEl); return; }
            if (!isFinite(r.price) || r.price < 0) { showErr('货品“' + r.name + '”的单价要填数字（不填按 0 算）', r.priceEl); return; }
            if (r.price > 99999999) { showErr('货品“' + r.name + '”的单价太大了，请检查一下', r.priceEl); return; }
            items.push({ name: r.name, qty: S.round2(r.qty), unit: r.unit, price: S.round2(r.price) });
          }
          var amount = S.parseAmount(amountInput.value);
          if (isNaN(amount) || amount <= 0) { showErr('请填写进货金额，要大于 0（填好货品数量和单价会自动算）', amountInput); return; }
          if (amount > 99999999) { showErr('金额太大了，请检查是不是多输了几个 0', amountInput); return; }
          var dv = dateInput.value;
          if (!S.isValidYMD(dv)) { showErr('请选择进货日期', dateInput); return; }
          var payDate = '';
          if (paid) {
            payDate = payInput.value;
            if (!S.isValidYMD(payDate)) { showErr('请选择付款日期', payInput); return; }
          }
          var note = noteInput.value.trim().slice(0, 60);
          snapshot();
          ensureProfile('supplier', supplier);
          var msg;
          if (editing) {
            editing.supplier = supplier; editing.amount = amount; editing.date = dv;
            editing.paid = paid; editing.payDate = paid ? payDate : ''; editing.note = note;
            editing.items = items;
            msg = '已保存：' + supplier + ' ' + S.fmtMoney(amount);
          } else {
            state.purchases.push({
              id: S.uid('p'), date: dv, supplier: supplier, amount: amount,
              paid: paid, payDate: paid ? payDate : '', note: note, items: items, createdAt: nowIso()
            });
            msg = paid ? '已记下进货 ' + S.fmtMoney(amount) : '已记下：欠 ' + supplier + ' ' + S.fmtMoney(amount) + ' 货款';
          }
          ui.supplierStatus = 'all'; ui.supplierLimit = 30;
          closeSheet(true);
          persistAndRender();
          toast(msg, { actions: [{ label: '撤销', fn: undoLast }] });
        });

        if (delBtn) {
          delBtn.addEventListener('click', function () {
            if (!editing) return;
            if (!armed) {
              armed = true; delBtn.classList.add('armed');
              delBtn.textContent = '再点一次，确认删除这笔进货';
              armTimer = setTimeout(resetArm, 4000);
              return;
            }
            clearTimeout(armTimer);
            snapshot();
            var idx = -1;
            for (var i = 0; i < state.purchases.length; i++) {
              if (state.purchases[i].id === editing.id) { idx = i; break; }
            }
            if (idx >= 0) state.purchases.splice(idx, 1);
            closeSheet(true);
            persistAndRender();
            toast('已删除 ' + editing.supplier + ' 的这笔进货', { actions: [{ label: '撤销', fn: undoLast }] });
          });
        }
      }
    });
  }

  function payPurchase(id) {
    var p = findPurchase(id);
    if (!p || p.paid) return;
    snapshot();
    p.paid = true;
    p.payDate = getToday();
    persistAndRender();
    toast('已付款 ' + S.fmtMoney(p.amount) + '（' + p.supplier + '）· 记在今天', {
      actions: [{ label: '撤销', fn: undoLast }, { label: '改日期', fn: function () { openPurchaseSheet(id); } }]
    });
  }

  /* ============================================================
   * 9.5 拍货单识别（本机 OCR，照片不上传）
   * ============================================================ */

  function openScanPicker() {
    var inp = $('#scanFile');
    if (!inp) return;
    inp.value = '';
    inp.click();
  }

  function handleScanFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type || '')) { toast('请选择货单照片（jpg / png 图片）', { type: 'error' }); return; }
    if (file.size > 25 * 1024 * 1024) { toast('照片太大了（超过 25MB），请换一张再试', { type: 'error' }); return; }
    if (scanPreviewUrl) { try { URL.revokeObjectURL(scanPreviewUrl); } catch (e) {} scanPreviewUrl = ''; }
    try { scanPreviewUrl = URL.createObjectURL(file); } catch (e) { scanPreviewUrl = ''; }
    var cloudScan = getScanMode() === 'cloud';
    scanSeq += 1;
    scan = {
      file: file, rotation: 0, busy: true, result: null, error: '', confidence: 0, rawText: '', token: scanSeq,
      engine: '', passes: 0, aiError: '', editingId: pendingScanEditId || '',
      privacy: cloudScan
        ? '照片会通过加密连接发给 DeepSeek 识别，只用于填写这张进货单；识别失败时会自动改用本机识别。'
        : '照片只在这台设备上识别，不会上传到网上。'
    };
    openScanSheet();
    runScanOcr();
  }

  function scanSheetHTML() {
    return '<div class="scan-box">' +
      '<div class="scan-preview" id="scanPreviewWrap">' +
        (scanPreviewUrl ? '<img src="' + esc(scanPreviewUrl) + '" alt="货单照片预览">' : '<span>照片预览</span>') +
      '</div>' +
      '<div class="scan-tools">' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="scan-rotate" disabled>' + icon('undo') + '照片横了，转一下</button>' +
        '<button type="button" class="btn btn-ghost btn-sm" data-action="scan-repick">' + icon('upload') + '换一张</button>' +
      '</div>' +
      '<div class="scan-progress" id="scanProgress">' +
        '<div class="scan-bar"><span id="scanBarFill" style="width:4%"></span></div>' +
        '<p id="scanStatus">正在准备照片…</p>' +
      '</div>' +
      '<div class="scan-result" id="scanResult" hidden></div>' +
      '<p class="field-hint scan-privacy" id="scanPrivacy">' + icon('shield') + '<span>' + esc(scan && scan.privacy ? scan.privacy : '') + '</span></p>' +
    '</div>';
  }

  function setScanPrivacy(text) {
    if (scan) scan.privacy = text;
    var el = $('#scanPrivacy span');
    if (el) el.textContent = text;
  }

  function openScanSheet() {
    openSheet({
      title: '拍货单识别',
      sub: '把整张货单拍清楚、别反光；认出来后核对一下就能保存',
      body: scanSheetHTML()
    });
  }

  function setScanProgress(text, pct, indeterminate) {
    var st = $('#scanStatus');
    if (st) st.textContent = text;
    var bar = $('#scanBarFill');
    if (bar) {
      var wrap = bar.parentNode;
      if (wrap && wrap.classList) wrap.classList.toggle('indeterminate', !!indeterminate);
      var p = Math.max(0.03, Math.min(1, typeof pct === 'number' ? pct : 0));
      bar.style.width = Math.round(p * 100) + '%';
    }
  }

  function updateScanTools() {
    var busy = !!(scan && scan.busy);
    $$('.scan-tools .btn').forEach(function (b) {
      // 识别中也能随时“换一张”，不会被卡在一直在转的识别上
      if (b.getAttribute('data-action') === 'scan-repick') b.disabled = false;
      else b.disabled = busy;
    });
  }

  function showScanCanvas(canvas) {
    var wrap = $('#scanPreviewWrap');
    if (!wrap) return;
    wrap.innerHTML = '';
    wrap.appendChild(canvas);
  }

  function resetScanResultArea() {
    var box = $('#scanResult');
    if (box) { box.hidden = true; box.innerHTML = ''; }
    var prog = $('#scanProgress');
    if (prog) prog.hidden = false;
  }

  /** 把云端 AI 返回的结果整理成页面统一格式（防止字段超长 / 类型不对） */
  function normalizeAiResult(raw) {
    raw = raw || {};
    var today = getToday();
    var supplier = typeof raw.supplier === 'string' ? raw.supplier.trim().replace(/\s+/g, ' ').slice(0, 20) : '';
    var date = (typeof raw.date === 'string' && S.isValidYMD(raw.date)) ? raw.date : today;
    if (date > today) date = today;
    var amount = Number(raw.amount);
    amount = isFinite(amount) && amount > 0 && amount <= 99999999 ? S.round2(amount) : 0;
    var items = [];
    (Array.isArray(raw.items) ? raw.items : []).forEach(function (it) {
      if (!it || typeof it !== 'object' || items.length >= 30) return;
      var name = typeof it.name === 'string' ? it.name.trim().replace(/\s+/g, ' ').slice(0, 20) : '';
      var qty = Number(it.qty), price = Number(it.price);
      if (!name || !isFinite(qty) || qty <= 0 || qty > 99999) return;
      if (!isFinite(price) || price < 0 || price > 99999999) price = 0;
      var unit = typeof it.unit === 'string' ? it.unit.trim().slice(0, 4) : '';
      items.push({ name: name, qty: S.round2(qty), unit: unit, price: S.round2(price) });
    });
    if (!(amount > 0) && items.length) {
      var sum = S.purchaseItemsTotal(items);
      if (sum > 0 && sum <= 99999999) amount = sum;
    }
    var paid = !!raw.paid;
    return {
      supplier: supplier,
      date: date,
      amount: amount,
      paid: paid,
      payDate: paid ? today : '',
      note: typeof raw.note === 'string' ? raw.note.trim().replace(/\s+/g, ' ').slice(0, 60) : '',
      items: items
    };
  }

  function runScanOcr() {
    if (!scan) return;
    if (!window.SMOCR) {
      scan.busy = false;
      scan.error = '识别组件没有加载，请刷新页面再试';
      renderScanError();
      updateScanTools();
      return;
    }
    scan.busy = true;
    scan.error = '';
    scan.result = null;
    scan.passes = 0;
    scan.engine = '';
    scan.aiError = '';
    var token = scan.token;
    updateScanTools();
    resetScanResultArea();
    var cloud = window.SMCloud;
    var cloudReady = !!(cloud && cloud.isConfigured && cloud.isConfigured() && typeof cloud.recognizeReceipt === 'function');
    if (getScanMode() === 'cloud' && cloudReady) runCloudScan(token);
    else runLocalOcr(token);
  }

  /** 云端 AI（DeepSeek）识别；超时或失败自动退回本机识别，不会一直转圈 */
  function runCloudScan(token) {
    if (!scan || scan.token !== token) return;
    var CLOUD_TIMEOUT_MS = 20000;
    var secs = 0;
    var clock = setInterval(function () {
      if (!scan || scan.token !== token || !scan.busy) { clearInterval(clock); return; }
      secs += 1;
      setScanProgress('正在用 AI 高精度识别货单…一般几秒出结果（已等 ' + secs + ' 秒，超过 ' + Math.round(CLOUD_TIMEOUT_MS / 1000) + ' 秒会自动改用本机识别）', 0.25, true);
    }, 1000);
    function stopClock() { clearInterval(clock); }
    setScanPrivacy('照片会通过加密连接发给 DeepSeek 识别，只用于填写这张进货单；识别失败时会自动改用本机识别。');
    setScanProgress('正在准备货单照片…', 0.08, true);
    var names = S.supplierProfiles(state, getToday()).map(function (s) { return s.name; });
    SMOCR.prepareCloudImage(scan.file, scan.rotation).then(function (prep) {
      if (!prep || !scan || scan.token !== token) return null;
      showScanCanvas(prep.preview);
      setScanProgress('正在用 AI 高精度识别货单…一般几秒出结果（超过 ' + Math.round(CLOUD_TIMEOUT_MS / 1000) + ' 秒会自动改用本机识别）', 0.25, true);
      return SMCloud.recognizeReceipt(prep.dataUrl, { today: getToday(), suppliers: names, timeoutMs: CLOUD_TIMEOUT_MS });
    }).then(function (out) {
      stopClock();
      if (out === null || !scan || scan.token !== token) return;
      var result = normalizeAiResult(out && out.result);
      if (!result.supplier && !(result.amount > 0) && !(result.items && result.items.length)) {
        throw new Error('AI 没有认出货单内容');
      }
      scan.busy = false;
      scan.engine = 'cloud';
      scan.aiModel = (out && out.model) || 'deepseek-flash';
      scan.confidence = 92;
      scan.rawText = '';
      scan.result = result;
      scan.passes = 0;
      renderScanResult();
      updateScanTools();
    }).catch(function (err) {
      stopClock();
      if (!scan || scan.token !== token) return;
      // 云端不可用（断网 / 余额不足 / 超时等）→ 自动改用本机识字，保证还能用
      scan.aiError = (err && err.message) || 'AI 识别暂时不可用';
      toast('AI 识别没成功（' + scan.aiError + '），已自动改用本机识别', { duration: 5000 });
      setScanPrivacy('AI 识别暂时不可用，已自动改用本机识别；照片只在这台设备上处理，不会上传。');
      setScanProgress('AI 识别没成功，已自动改用本机识别…', 0.1, true);
      runLocalOcr(token);
    });
  }

  /** 本机识字（Tesseract 多遍增强，照片不上传） */
  function runLocalOcr(token) {
    if (!scan || scan.token !== token) return;
    setScanPrivacy('照片只在这台设备上识别，不会上传到网上。');
    scan.busy = true;
    scan.error = '';
    setScanProgress('正在处理照片…', 0.04, true);

    var names = S.supplierProfiles(state, getToday()).map(function (s) { return s.name; });
    var opts = { today: getToday(), suppliers: names };
    var passNow = 1;
    SMOCR.prepareImage(scan.file, scan.rotation).then(function (prepared) {
      if (!scan || scan.token !== token) return null;
      showScanCanvas(prepared.preview);
      setScanProgress('正在下载识字模型（约 12MB），第一次用要等一会儿，请别关页面…', 0.08, true);
      return SMOCR.recognizeReceipt(prepared, opts, function (evt) {
        if (!scan || scan.token !== token || !evt) return;
        if (evt.phase === 'pass') {
          passNow = evt.pass || 1;
          setScanProgress(passNow > 1
            ? '第 1 遍没认全，正在换一种方式再认一遍（第 ' + passNow + '/' + evt.total + ' 遍）…'
            : '正在识别货单上的字…', 0.25, true);
        } else if (evt.phase === 'tesseract') {
          var m = evt.info || {};
          var st = m.status || '';
          var pct = typeof m.progress === 'number' ? m.progress : 0;
          if (/recognizing text/i.test(st)) {
            setScanProgress(passNow > 1 ? ('正在仔细再认一遍（第 ' + passNow + ' 遍）…') : '正在识别货单上的字…',
              0.2 + (passNow - 1) * 0.2 + pct * 0.2, false);
          } else if (/loading language/i.test(st)) {
            setScanProgress('正在下载识字模型（约 12MB），第一次用要等一会儿，请别关页面…', 0.08, true);
          } else if (/initializing|loading tesseract core|loading script/i.test(st)) {
            setScanProgress('正在准备识字引擎…', 0.04, true);
          }
        }
      });
    }).then(function (out) {
      if (!out || !scan || scan.token !== token) return;
      scan.busy = false;
      scan.engine = 'local';
      scan.confidence = out.confidence || 0;
      scan.rawText = out.rawText || '';
      scan.result = out.result;
      scan.passes = out.tries || 1;
      renderScanResult();
      updateScanTools();
    }).catch(function (err) {
      if (!scan || scan.token !== token) return;
      scan.busy = false;
      var msg = (err && err.message) || '识别失败，请换一张更清楚的照片再试';
      if (location.protocol === 'file:' && /worker|script|security/i.test(String(msg))) {
        msg = '直接双击打开的网页不能启动识字引擎。请用手机或电脑打开在线网址后再识别，或者手动填写进货。';
      } else if (/worker|script|network|fetch|load|importScripts/i.test(String(msg))) {
        try { SMOCR.resetWorker(); } catch (e) {}
        msg = '识字引擎没有加载成功，请检查网络后再点“重新识别”';
      }
      scan.error = msg;
      renderScanError();
      updateScanTools();
    });
  }

  function renderScanResult() {
    var box = $('#scanResult');
    if (!box || !scan || !scan.result) return;
    var prog = $('#scanProgress');
    if (prog) prog.hidden = true;
    var r = scan.result;
    var isCloud = scan.engine === 'cloud';
    var textLen = String(scan.rawText || '').replace(/\s+/g, '').length;
    var itemsSum = S.purchaseItemsTotal(r.items || []);
    var mismatch = !!(r.items && r.items.length && r.amount > 0 && Math.abs(itemsSum - r.amount) > 0.5);
    var weak = isCloud
      ? (!r.supplier || !r.amount || mismatch)
      : (!r.supplier || !r.amount || textLen < 10 || scan.confidence < 45 || mismatch);
    var itemsSummary = S.purchaseItemsSummary(r.items || []);
    var warnText = '';
    if (mismatch) {
      warnText = '货品明细加起来是 ' + S.fmtMoney(itemsSum) + '，和货单总金额 ' + S.fmtMoney(r.amount) + ' 对不上，可能漏认了某一行货，请对照货单补上或核对单价。';
    } else if (weak) {
      warnText = isCloud
        ? '有些信息没认出来。下面写着“待填”的地方请手动补上，再对照货单核对一遍；也可以换一张更清楚的照片重新识别。'
        : '照片有点模糊，或者有些字没认出来。下面写着“待填”的地方请手动补上，再对照货单核对一遍；也可以把货单拍正、拍近一点再试一次。';
    }
    box.hidden = false;
    box.innerHTML =
      '<div class="scan-head">' + icon('check') + '<b>认出来了，请核对一下</b>' +
        (isCloud
          ? '<span class="scan-pass-tag">AI 识别 · DeepSeek</span>'
          : (scan.passes > 1 ? '<span class="scan-pass-tag">自动换方式认了 ' + scan.passes + ' 遍</span>' : '')) + '</div>' +
      (warnText ? '<div class="scan-warn">' + icon('info') + '<span>' + esc(warnText) + '</span></div>' : '') +
      '<dl class="scan-list">' +
        '<div><dt>供应商</dt><dd>' + (r.supplier ? esc(r.supplier) : '<em>没认出来，待填</em>') + '</dd></div>' +
        '<div><dt>进货日期</dt><dd>' + esc(S.dateCN(r.date)) + '</dd></div>' +
        '<div><dt>货品明细</dt><dd>' + (itemsSummary ? esc(itemsSummary) : (r.note ? esc(r.note) : '<span class="scan-muted">没认出来，可以到进货单里手动添加</span>')) + '</dd></div>' +
        '<div><dt>进货金额</dt><dd class="num">' + (r.amount > 0 ? esc(S.fmtMoney(r.amount)) : '<em>没认出来，待填</em>') + '</dd></div>' +
        '<div><dt>付款情况</dt><dd>' + (r.paid ? '货单上写着已付款' : '未付款（没付会自动记进应付货款）') + '</dd></div>' +
      '</dl>' +
      '<button type="button" class="btn btn-primary btn-lg scan-apply" data-action="scan-apply">' + icon('arrow-right') + ' 用这些信息填进货单</button>' +
      (isCloud ? '' : '<details class="scan-raw"><summary>看看识别到的原始文字</summary><pre>' + esc(String(scan.rawText || '').trim() || '（没有识别到文字）') + '</pre></details>');
  }

  function renderScanError() {
    var box = $('#scanResult');
    if (!box || !scan) return;
    var prog = $('#scanProgress');
    if (prog) prog.hidden = true;
    box.hidden = false;
    box.innerHTML =
      '<div class="scan-warn">' + icon('info') + '<span>' + esc(scan.error || '识别失败，请换一张再试') + '</span></div>' +
      '<div class="scan-err-actions">' +
        '<button type="button" class="btn btn-primary" data-action="scan-retry">重新识别</button>' +
        '<button type="button" class="btn btn-ghost" data-action="scan-repick">换一张照片</button>' +
      '</div>';
  }

  function rotateScan() {
    if (!scan || scan.busy) return;
    scan.rotation = (scan.rotation + 90) % 360;
    scan.token += 1;
    runScanOcr();
  }

  function retryScan() {
    if (!scan || scan.busy) return;
    scan.token += 1;
    runScanOcr();
  }

  function applyScanResult() {
    if (!scan || !scan.result) return;
    var r = scan.result;
    var editId = scan.editingId || '';
    closeSheet(true);
    openPurchaseSheet(editId || null, '', {
      supplier: r.supplier, amount: r.amount, date: r.date,
      paid: r.paid, payDate: r.payDate, note: r.note, items: r.items || [], scanned: true,
      keepNote: scan.engine === 'cloud'
    });
  }

  /* ============================================================
   * 10. 更多设置页
   * ============================================================ */

  function renderMore() {
    var t = getToday();
    var dc = state.deliveries.length;
    var mc = Object.keys(state.daily).length;

    var backupText, backupCls, backupIco;
    if (state.lastBackupAt) {
      var d = new Date(state.lastBackupAt);
      if (!isNaN(d.getTime())) {
        backupText = '<b>上次备份：</b>' + S.dateFullCN(S.toYMD(d)) + ' ' + S.pad2(d.getHours()) + ':' + S.pad2(d.getMinutes());
        backupCls = 'ok';
        backupIco = 'shield';
      } else {
        backupText = '<b>已经备份过。</b>建议每周再导出一份。';
        backupCls = 'ok';
        backupIco = 'shield';
      }
    } else {
      backupText = '<b>还没有备份过。</b>记满几笔后建议每周导出一次，换手机也不怕。';
      backupCls = 'warn';
      backupIco = 'info';
    }

    var shopCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">店铺信息</h3><p class="card-desc">店名会显示在页面左上角</p></div></div>' +
      '<form class="settings-form" id="shopForm" autocomplete="off">' +
        '<div class="settings-row">' +
          '<input type="text" class="input" id="shopNameInput" maxlength="12" value="' + esc(state.shopName) + '" placeholder="比如：我家超市" aria-label="店名">' +
          '<button type="submit" class="btn btn-primary">保存店名</button>' +
        '</div>' +
        '<p class="field-hint">最多 12 个字，比如“老李家超市”“幸福超市”。改完立刻生效。</p>' +
      '</form>' +
    '</section>';

    var isTestAcct = currentAccount === 'test';
    var accountCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">账号切换</h3><p class="card-desc">平时用家庭账号；要测试新功能时，一键切到测试账号，两边账本互不影响</p></div></div>' +
      '<div class="backup-status ' + (isTestAcct ? 'warn' : 'ok') + '">' + icon(isTestAcct ? 'edit' : 'shield') + '<span id="accountStatus">' + (isTestAcct ? '当前：测试账号 · 数据只保存在本机，不同步云端' : '当前：家庭账号（正式） · 自动保存并同步云端') + '</span></div>' +
      '<div class="backup-grid">' +
        '<button type="button" class="backup-btn acct-btn' + (!isTestAcct ? ' is-current' : '') + '" data-action="switch-account" data-account="family">' +
          '<span class="backup-btn-ico">' + icon('shop') + '</span><span class="backup-btn-text"><b>家庭账号' + (!isTestAcct ? ' · 使用中' : '') + '</b><small>正式账本，自动同步云端</small></span></button>' +
        '<button type="button" class="backup-btn acct-btn' + (isTestAcct ? ' is-current' : '') + '" data-action="switch-account" data-account="test">' +
          '<span class="backup-btn-ico gold">' + icon('edit') + '</span><span class="backup-btn-text"><b>测试账号' + (isTestAcct ? ' · 使用中' : '') + '</b><small>只存本机，随便试不会传到云端</small></span></button>' +
      '</div>' +
      (isTestAcct
        ? '<div class="test-reset-row">' +
            '<button type="button" class="btn btn-ghost btn-sm" data-action="test-reset">' + icon('undo') + ' 重新填充示例数据</button>' +
            '<span class="field-hint">测试账号已预置一份完整的示例账本（近半年收入、送货、欠款、供应商、进货明细）；点这里可随时恢复成这份示例。</span>' +
          '</div>'
        : '') +
      '<p class="field-hint">两个账号的账本分开保存。切到测试账号后可以放心记、删、改，云端账本不会被改动；点顶部蓝色提示条的「切回家庭账号」或这里一下就能切回来。</p>' +
    '</section>';

    var cloud = window.SMCloud;
    var cloudCard = '';
    if (isTestAcct) {
      cloudCard = '<section class="card">' +
        '<div class="card-head"><div><h3 class="card-title">云端自动备份</h3><p class="card-desc">测试账号不会连接云端，测试数据只保存在这台设备上</p></div></div>' +
        '<div class="backup-status warn">' + icon('shield') + '<span id="cloudStatus">' + esc(cloud && cloud.isConfigured() ? cloud.statusText() : '测试账号：不同步云端，只保存在本机') + '</span></div>' +
        '<p class="field-hint">切回家庭账号后，会自动恢复与云端的同步。</p>' +
      '</section>';
    } else if (cloud && cloud.isConfigured()) {
      var logged = !!cloud.getUser();
      cloudCard = '<section class="card">' +
        '<div class="card-head"><div><h3 class="card-title">云端自动备份</h3><p class="card-desc">打开网页就自动连上云端，手机、电脑看到的是同一本账</p></div></div>' +
        '<div class="backup-status ' + cloud.statusClass() + '">' + icon('shield') + '<span id="cloudStatus">' + esc(cloud.statusText()) + '</span></div>' +
        '<div class="backup-grid" id="cloudGrid"' + (logged ? ' style="grid-template-columns:1fr"' : '') + '>' +
          '<button type="button" class="backup-btn" data-action="cloud-sync"><span class="backup-btn-ico">' + icon('download') + '</span><span class="backup-btn-text"><b>立即同步</b><small>把本机账本马上存到云端</small></span></button>' +
          '<button type="button" class="backup-btn" data-action="cloud-reconnect"' + (logged ? ' hidden' : '') + '><span class="backup-btn-ico green">' + icon('undo') + '</span><span class="backup-btn-text"><b>重新连接</b><small>连不上时点这里</small></span></button>' +
        '</div>' +
        '<p class="field-hint">家庭账号已自动记住，登录状态保存在这台设备上，不用每次输入账号密码。</p>' +
      '</section>';
    }

    var scanMode = getScanMode();
    var scanModeCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">AI 识别方式（货单照片 / 一句话记账）</h3><p class="card-desc">拍货单、说一句记账时用哪种方式认，随时可切换</p></div></div>' +
      '<div class="choice-row" id="scanModeChoice" role="group" aria-label="货单识别方式">' +
        '<button type="button" class="choice' + (scanMode !== 'local' ? ' on' : '') + '" data-action="scan-mode" data-mode="cloud">AI 高精度（推荐）</button>' +
        '<button type="button" class="choice' + (scanMode === 'local' ? ' on' : '') + '" data-action="scan-mode" data-mode="local">仅本机识别</button>' +
      '</div>' +
      '<p class="field-hint" style="margin-top:10px">' + (scanMode === 'local'
        ? '仅本机识别：货单照片和记账的话都不上传，用手机/电脑自己认（第一次拍货单要下载约 12MB 识字模型）；手写、反光或字小的货单容易认不全。'
        : 'AI 高精度：货单照片或那句记账的话会发给 DeepSeek 识别，认得更全、更准，一般几秒出结果，一次约几厘钱；连不上或识别不了时会自动改用本机识别，不影响记账。') +
      '</p>' +
    '</section>';

    var moduleCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">客户与供应商</h3><p class="card-desc">客户欠款、供应商货款，都能单独管理</p></div></div>' +
      '<div class="backup-grid module-grid">' +
        '<button type="button" class="backup-btn" data-action="go-customers"><span class="backup-btn-ico blue">' + icon('users') + '</span><span class="backup-btn-text"><b>客户管理</b><small>' + S.customerProfiles(state, t).length + ' 位客户 · 欠款 ' + S.fmtMoney(S.debtSummary(state, t).total) + '</small></span></button>' +
        '<button type="button" class="backup-btn" data-action="go-suppliers"><span class="backup-btn-ico green">' + icon('box') + '</span><span class="backup-btn-text"><b>供应商与进货</b><small>' + S.supplierProfiles(state, t).length + ' 家 · 未付 ' + S.fmtMoney(S.payablesSummary(state, t).total) + '</small></span></button>' +
      '</div>' +
    '</section>';

    var backupCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">数据备份</h3><p class="card-desc">换手机、清理浏览器之前，一定要先导出备份</p></div></div>' +
      '<div class="backup-status ' + backupCls + '">' + icon(backupIco) + '<span>' + backupText + '</span></div>' +
      '<div class="backup-grid">' +
        '<button type="button" class="backup-btn" data-action="backup-export"><span class="backup-btn-ico">' + icon('download') + '</span><span class="backup-btn-text"><b>导出备份</b><small>推荐 · 换手机用</small></span></button>' +
        '<button type="button" class="backup-btn" data-action="backup-import"><span class="backup-btn-ico green">' + icon('upload') + '</span><span class="backup-btn-text"><b>导入备份</b><small>从文件恢复账本</small></span></button>' +
        '<button type="button" class="backup-btn" data-action="csv-deliveries"><span class="backup-btn-ico blue">' + icon('table') + '</span><span class="backup-btn-text"><b>导出送货表格</b><small>Excel 可打开</small></span></button>' +
        '<button type="button" class="backup-btn" data-action="csv-daily"><span class="backup-btn-ico gold">' + icon('table') + '</span><span class="backup-btn-text"><b>导出收入表格</b><small>Excel 可打开</small></span></button>' +
        '<button type="button" class="backup-btn" data-action="csv-purchases"><span class="backup-btn-ico blue">' + icon('table') + '</span><span class="backup-btn-text"><b>导出进货表格</b><small>Excel 可打开</small></span></button>' +
      '</div>' +
      '<p class="backup-note">' + (isTestAcct
        ? '<b>注意：</b> 测试账号的账本只保存在这台设备的浏览器里，不会同步到云端；清理浏览器或换设备前如需保留，请先点“导出备份”。'
        : '<b>为什么要导出？</b> 账本会自动保存，并在连上云端后同步到家庭账号（手机、电脑打开都是同一本账）。建议仍然隔一段时间点“导出备份”存一份文件：换手机、清理浏览器前多一层保险，到新设备打开本网页点“导入备份”就能恢复。') +
      '</p>' +
    '</section>';

    var helpCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">使用帮助</h3><p class="card-desc">点问题就能展开看答案</p></div></div>' +
      '<div class="help-list">' +
        '<details class="faq" open><summary><span class="q">问</span>怎么记每天的营业收入？' + icon('chev-down') + '</summary><div class="faq-body">点底部中间的“＋ 记一笔”或首页的“记今日收入”，把<b>现金、微信收款、支付宝收款</b>分别填上（没有的留空），门店合计会自动算出来；其他收入和备注选填，保存即可。一天只记一条，记错了在“每日收入”列表里点那一天就能改。</div></details>' +
        '<details class="faq"><summary><span class="q">问</span>送出去的货怎么记？' + icon('chev-down') + '</summary><div class="faq-body">在“送货”页点“记送货”，填客户名和金额。当时没给钱就选<b>未结清</b>；给清了就选<b>已结清</b>并确认结清日期。以后收到钱时，在送货卡片或“欠款”页点一下“已收款”就行。</div></details>' +
        '<details class="faq"><summary><span class="q">问</span>“外送收款”为什么不用自己填？' + icon('chev-down') + '</summary><div class="faq-body">规则和您原来的表格一样：<b>收到的钱记到结清当天</b>。把一笔送货标成“已结清”并选好结清日期后，这笔钱会自动算进那天的“外送收款”，同时减少欠款，不会重复也不会漏。</div></details>' +
        '<details class="faq"><summary><span class="q">问</span>欠款汇总和图表是怎么算的？' + icon('chev-down') + '</summary><div class="faq-body">所有“未结清”的送货会自动按客户加总，并按欠款天数分成 30 天内、31–60 天、60 天以上。总览里的趋势图和收入构成，则按天、按月自动汇总门店收入、其他收入和外送收款。</div></details>' +
        '<details class="faq"><summary><span class="q">问</span>换手机或者换电脑怎么办？' + icon('chev-down') + '</summary><div class="faq-body">在上面“数据备份”里点<b>导出备份</b>，把文件存到微信收藏或发给自己；在新设备上打开本网页，点<b>导入备份</b>选择这个文件即可恢复。也可以用“导出表格”在 Excel / WPS 里查看。</div></details>' +
      '</div>' +
    '</section>';

    var dangerCard = '<section class="card danger-card">' +
      '<div class="card-head"><div><h3 class="card-title">危险操作</h3></div></div>' +
      '<div class="danger-row">' +
        '<p>清空后会删除全部 <b>' + dc + '</b> 笔送货记录和 <b>' + mc + '</b> 天收入记录，店名会保留。清空前建议先导出备份。</p>' +
        '<button type="button" class="btn btn-outline-danger btn-sm" data-action="clear-all">清空全部数据</button>' +
      '</div>' +
    '</section>';

    return '<div class="page">' +
      '<div class="page-head"><div><h1 class="page-title">更多设置</h1><p class="page-sub">' + (isTestAcct ? '当前：测试账号（只存本机，不同步云端）' : '店名、备份和使用帮助都在这里') + '</p></div></div>' +
      '<div class="more-grid">' +
        '<div class="more-col">' + accountCard + shopCard + cloudCard + scanModeCard + moduleCard + backupCard + '</div>' +
        '<div class="more-col">' + helpCard + dangerCard + '</div>' +
      '</div>' +
      '<p class="about-line">我家超市账本 · ' + (isTestAcct ? '测试账号（只存本机）' : '家庭账号 · 自动保存并云端同步') + ' · 不用联网也能记 · v1.7' +
        (!isDemo ? '<br><button type="button" class="about-demo" data-action="open-demo">看看示例账本（不会动自己的数据）</button>' : '') +
      '</p>' +
    '</div>';
  }

  /* ============================================================
   * 11. 记一笔菜单
   * ============================================================ */

  function openAddMenu() {
    var t = getToday();
    var debt = S.debtSummary(state, t);
    var pay = S.payablesSummary(state, t);
    var existing = S.getDaily(state, t);
    function opt(type, color, ico, title, desc) {
      return '<button type="button" class="add-option" data-add="' + type + '">' +
        '<span class="add-ico ' + color + '">' + icon(ico) + '</span>' +
        '<span class="add-text"><b>' + title + '</b><small>' + desc + '</small></span>' +
        icon('chev-right') +
      '</button>';
    }
    var body = '<div class="add-menu">' +
      opt('voice', 'violet', 'mic', '一句话记账（推荐）', '说一句「今天卖了2860，微信1800，现金1060」自动填好') +
      opt('income', 'orange', 'wallet', existing ? '改今天的收入' : '记今天收入', '门店卖了多少钱，半分钟记好') +
      opt('delivery', 'blue', 'truck', '记一笔送货', '送出去的货，没给钱就选“未结清”') +
      (debt.total > 0 ? opt('collect', 'green', 'coins', '收一笔欠款', debt.customers + ' 位客户还欠 ' + S.fmtMoney(debt.total)) : '') +
      opt('purchase', 'gold', 'box', '记一笔进货', '进了多少货，没付钱就选“未付款”') +
      opt('scan', 'gold', 'file', '拍进货单识别', '拍下供应商的货单，自动填好进货') +
      (pay.total > 0 ? opt('pay', 'green', 'box', '付一笔货款', pay.suppliers + ' 家还欠 ' + S.fmtMoney(pay.total)) : '') +
    '</div>';
    openSheet({
      title: '记一笔', sub: '今天要记什么？', body: body,
      onMount: function (sheet) {
        $$('[data-add]', sheet).forEach(function (btn) {
          btn.addEventListener('click', function () {
            var type = btn.getAttribute('data-add');
            closeSheet(true);
            if (type === 'voice') openVoiceSheet();
            else if (type === 'income') openIncomeSheet(t);
            else if (type === 'delivery') openDeliverySheet();
            else if (type === 'purchase') openPurchaseSheet();
            else if (type === 'scan') { pendingScanEditId = ''; openScanPicker(); }
            else if (type === 'pay') {
              ui.supplierTab = 'purchases'; ui.supplierStatus = 'unpaid';
              navigate('suppliers');
              toast('点“已付款”，或者在供应商档案里一键付清');
            } else {
              navigate('debts');
              toast('点开欠款的客户，再点那笔的“已收款”就行');
            }
          });
        });
      }
    });
  }

  /* ============================================================
   * 11.5 一句话记账
   * 说一句 / 打一句 → 自动拆成收入、送货、进货、收欠款 → 核对后可改 → 一键保存
   * 默认走云端 AI（text-entry 云函数）；没网 / 失败 / 仅本机模式时用本机解析（assets/js/entry.js）
   * ============================================================ */

  var VOICE_EXAMPLES = [
    '今天卖了2860，微信1800，支付宝600，现金460',
    '给老王送了320，还没给钱',
    '从鲜丰蔬菜进了1800块钱货，还没付',
    '老王还了320'
  ];
  var VOICE_NO_SUPPLIER = '未写供应商';
  var voiceRecog = null;
  var voiceListening = false;
  var voiceListenTimer = null;
  var voiceListenStart = 0;
  var voiceListenGotSpeech = false;
  var voiceListenHadError = false;

  function voiceMicSupported() {
    return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  }

  function voiceHintText() {
    return '也可以直接打字；用手机输入法键盘上的小话筒说，最稳';
  }

  /** 语音区里就地显示提示（比底部轻提示更醒目，弹层里也能看到） */
  function voiceSetHint(msg, cls) {
    var hint = document.getElementById('voiceHint');
    if (!hint) return;
    hint.textContent = msg;
    hint.className = 'voice-input-hint' + (cls ? ' ' + cls : '');
  }

  /** 停止语音识别并恢复按钮文字（弹层关闭 / 识别结束时调用） */
  function stopVoiceListening() {
    if (voiceListenTimer) { clearInterval(voiceListenTimer); voiceListenTimer = null; }
    var wasListening = voiceListening;
    if (voiceRecog) {
      var rec = voiceRecog;
      voiceRecog = null;
      try {
        rec.onresult = null; rec.onerror = null; rec.onend = null;
        if (rec.abort) rec.abort(); else rec.stop();
      } catch (e) { /* ignore */ }
    }
    voiceListening = false;
    var btn = document.getElementById('voiceMic');
    if (btn) {
      btn.classList.remove('listening');
      btn.innerHTML = icon('mic') + '<span>点一下说话</span>';
    }
    var hint = document.getElementById('voiceHint');
    if (hint && (wasListening || hint.getAttribute('data-listening') === '1')) {
      hint.removeAttribute('data-listening');
      hint.className = 'voice-input-hint';
      hint.textContent = voiceHintText();
    }
  }

  /** 账本里出现过的客户名 / 供应商名（帮 AI 和本机解析认名字） */
  function voiceKnownNames() {
    var cust = [], sup = [];
    function push(arr, name) {
      if (typeof name !== 'string') return;
      name = name.trim();
      if (name && arr.indexOf(name) < 0) arr.push(name);
    }
    (state.customers || []).forEach(function (c) { push(cust, c && c.name); });
    (state.deliveries || []).forEach(function (d) { push(cust, d && d.customer); });
    (state.suppliers || []).forEach(function (s) { push(sup, s && s.name); });
    (state.purchases || []).forEach(function (p) { push(sup, p && p.supplier); });
    return { customers: cust.slice(0, 80), suppliers: sup.slice(0, 80) };
  }

  /** 「老王还了 320」→ 找到要标成已收款的那一笔送货 */
  function voiceFindSettleTarget(customer, amount) {
    var list = (state.deliveries || []).filter(function (d) { return !d.settled && d.customer === customer; });
    list.sort(function (a, b) {
      if (a.date !== b.date) return a.date < b.date ? -1 : 1;
      return String(a.createdAt).localeCompare(String(b.createdAt));
    });
    if (!list.length) return { target: null, hint: '「' + customer + '」没有还没收的欠款，这句先没记' };
    if (amount > 0) {
      for (var i = 0; i < list.length; i++) {
        if (Math.abs(list[i].amount - amount) < 0.005) return { target: list[i], hint: '' };
      }
      var amts = list.slice(0, 3).map(function (d) { return S.fmtMoney(d.amount) + '（' + S.dateCN(d.date) + '）'; }).join('、');
      return { target: null, hint: '「' + customer + '」没有 ' + S.fmtMoney(amount) + ' 的未收款；还没收的是：' + amts + '。这句先没记，可以到「欠款」页手动收。' };
    }
    return { target: list[0], hint: '' };
  }

  function voiceReadAmount(el) {
    if (!el) return NaN;
    var raw = el.value.trim();
    if (raw === '') return 0;
    return S.parseAmount(raw);
  }

  /** 收入卡片：实时算合计、提示未拆分 / 总数对不上 / 这天已有收入 */
  function voiceRefreshIncomeCard(card) {
    var vals = [];
    var bad = false;
    ['cash', 'wechat', 'alipay', 'other'].forEach(function (k) {
      var v = voiceReadAmount(card.querySelector('[data-k="' + k + '"]'));
      if (isNaN(v)) bad = true;
      vals.push(v);
    });
    var sum = bad ? 0 : S.round2(vals[0] + vals[1] + vals[2] + vals[3]);
    var sumEl = card.querySelector('[data-vsum] b');
    if (sumEl) sumEl.textContent = bad ? '请只填数字' : S.fmtMoney(sum);
    var noteEl = card.querySelector('[data-vnote]');
    if (!noteEl) return;
    var dvEl = card.querySelector('[data-k="date"]');
    var dv = dvEl ? dvEl.value : '';
    var lines = [];
    if (!S.isValidYMD(dv)) {
      lines.push({ text: '请先选好日期', warn: true });
    } else {
      var stated = Number(card.getAttribute('data-stated')) || 0;
      var wasUnsplit = card.getAttribute('data-unsplit') === '1';
      if (!bad && wasUnsplit && vals[0] > 0 && vals[1] === 0 && vals[2] === 0 && vals[3] === 0) {
        lines.push({ text: '没说是哪种收款，先都记在「现金」里；不对可以直接改', warn: false });
      }
      if (!bad && stated > 0 && Math.abs(sum - stated) > 0.005) {
        lines.push({ text: '你说的总数 ' + S.fmtMoney(stated) + ' 和分项合计 ' + S.fmtMoney(sum) + ' 对不上，请核对一下', warn: true });
      }
      var prev = S.getDaily(state, dv);
      if (prev) {
        lines.push({ text: S.dateCN(dv) + ' 已经记过收入（合计 ' + S.fmtMoney(S.manualTotal(prev)) + '），保存后会换成上面这个数', warn: true });
      }
    }
    noteEl.innerHTML = lines.map(function (l) {
      return '<span class="vnote-item' + (l.warn ? ' warn' : '') + '">' + esc(l.text) + '</span>';
    }).join('');
  }

  function voiceRefreshSupplierHint(card) {
    var el = card.querySelector('[data-k="supplier"]');
    var tip = card.querySelector('[data-vsuphint]');
    if (!el || !tip) return;
    var has = el.value.trim() !== '';
    tip.hidden = has;
    tip.textContent = has ? '' : '没写供应商的话，保存时会记成「' + VOICE_NO_SUPPLIER + '」，也可以现在补上';
  }

  function voicePayField(label, key, value) {
    return '<label class="vpay"><span>' + label + '</span>' +
      '<div class="amount-box amount-box-sm"><span class="cur">¥</span>' +
      '<input type="text" inputmode="decimal" autocomplete="off" data-k="' + key + '" placeholder="0" value="' + esc(value ? S.fmtInput(value) : '') + '" aria-label="' + label + '"></div></label>';
  }

  function voiceCardHTML(it, idx, t) {
    var delBtn = '<button type="button" class="vcard-del" data-vdel="' + idx + '" aria-label="删掉这一笔">' + icon('trash') + '删掉</button>';
    if (it.type === 'income') {
      var sum = S.round2((it.cash || 0) + (it.wechat || 0) + (it.alipay || 0) + (it.other || 0));
      return '<div class="vcard vcard-income" data-vcard="' + idx + '" data-type="income" data-stated="' + (it.statedTotal || 0) + '" data-unsplit="' + (it.unsplit ? '1' : '0') + '">' +
        '<div class="vcard-head"><span class="vcard-title"><span class="vcard-ico orange">' + icon('wallet') + '</span><b>每日收入</b></span>' + delBtn + '</div>' +
        '<label class="vfield"><span>日期</span><input type="date" class="input input-date" data-k="date" max="' + t + '" value="' + it.date + '"></label>' +
        '<div class="vpay-grid">' +
          voicePayField('现金', 'cash', it.cash) +
          voicePayField('微信', 'wechat', it.wechat) +
          voicePayField('支付宝', 'alipay', it.alipay) +
          voicePayField('其他收入', 'other', it.other) +
        '</div>' +
        '<div class="vcard-foot"><span class="vsum" data-vsum>合计 <b>' + S.fmtMoney(sum) + '</b></span></div>' +
        '<div class="vnote" data-vnote></div>' +
        (it.note ? '<label class="vfield" style="margin-top:10px"><span>备注</span><input type="text" class="input" data-k="note" maxlength="60" value="' + esc(it.note) + '"></label>' : '') +
      '</div>';
    }
    if (it.type === 'delivery') {
      return '<div class="vcard vcard-delivery" data-vcard="' + idx + '" data-type="delivery">' +
        '<div class="vcard-head"><span class="vcard-title"><span class="vcard-ico blue">' + icon('truck') + '</span><b>送货</b></span>' + delBtn + '</div>' +
        '<div class="vcard-row">' +
          '<label class="vfield grow"><span>送给谁</span><input type="text" class="input" data-k="customer" maxlength="20" autocomplete="off" placeholder="客户名字" value="' + esc(it.customer) + '"></label>' +
          '<label class="vfield"><span>金额</span><div class="amount-box amount-box-sm"><span class="cur">¥</span><input type="text" inputmode="decimal" autocomplete="off" data-k="amount" placeholder="0" value="' + esc(S.fmtInput(it.amount)) + '" aria-label="送货金额"></div></label>' +
        '</div>' +
        '<div class="vcard-row">' +
          '<label class="vfield"><span>送货日期</span><input type="date" class="input input-date" data-k="date" max="' + t + '" value="' + it.date + '"></label>' +
          '<div class="vfield grow"><span>收钱了吗</span><div class="choice-row">' +
            '<button type="button" class="choice' + (it.settled ? ' on' : '') + '" data-value="settled" data-settled="1">' + icon('check') + '已结清</button>' +
            '<button type="button" class="choice' + (it.settled ? '' : ' on') + '" data-value="unsettled" data-settled="0">未结清</button>' +
          '</div></div>' +
        '</div>' +
        '<div class="vcard-row vsettle-row" data-settlerow' + (it.settled ? '' : ' hidden') + '>' +
          '<label class="vfield"><span>结清日期</span><input type="date" class="input input-date" data-k="settleDate" max="' + t + '" value="' + (it.settleDate || it.date) + '"></label>' +
          '<p class="vfield-hint grow">已收款会自动算进结清那天的外送收款</p>' +
        '</div>' +
        (it.note ? '<label class="vfield" style="margin-top:10px"><span>备注</span><input type="text" class="input" data-k="note" maxlength="60" value="' + esc(it.note) + '"></label>' : '') +
      '</div>';
    }
    if (it.type === 'purchase') {
      return '<div class="vcard vcard-purchase" data-vcard="' + idx + '" data-type="purchase">' +
        '<div class="vcard-head"><span class="vcard-title"><span class="vcard-ico gold">' + icon('box') + '</span><b>进货</b></span>' + delBtn + '</div>' +
        '<div class="vcard-row">' +
          '<label class="vfield grow"><span>供应商</span><input type="text" class="input" data-k="supplier" maxlength="20" autocomplete="off" placeholder="供应商名字" value="' + esc(it.supplier) + '"></label>' +
          '<label class="vfield"><span>金额</span><div class="amount-box amount-box-sm"><span class="cur">¥</span><input type="text" inputmode="decimal" autocomplete="off" data-k="amount" placeholder="0" value="' + esc(S.fmtInput(it.amount)) + '" aria-label="进货金额"></div></label>' +
        '</div>' +
        '<p class="vfield-hint vsup-hint" data-vsuphint hidden></p>' +
        '<div class="vcard-row">' +
          '<label class="vfield"><span>进货日期</span><input type="date" class="input input-date" data-k="date" max="' + t + '" value="' + it.date + '"></label>' +
          '<div class="vfield grow"><span>付钱了吗</span><div class="choice-row">' +
            '<button type="button" class="choice' + (it.paid ? ' on' : '') + '" data-value="settled" data-paid="1">' + icon('check') + '已付款</button>' +
            '<button type="button" class="choice' + (it.paid ? '' : ' on') + '" data-value="unsettled" data-paid="0">未付款</button>' +
          '</div></div>' +
        '</div>' +
      '</div>';
    }
    if (it.type === 'settle') {
      return '<div class="vcard vcard-settle" data-vcard="' + idx + '" data-type="settle">' +
        '<div class="vcard-head"><span class="vcard-title"><span class="vcard-ico green">' + icon('coins') + '</span><b>收欠款</b></span>' + delBtn + '</div>' +
        '<p class="vsettle-text">把 <b>' + esc(it.customer) + '</b> ' + S.dateCN(it.targetDate) + ' 那笔 <b>' + S.fmtMoney(it.targetAmount) + '</b> 标成「已收款」</p>' +
        '<label class="vfield"><span>结清日期（这笔钱算进这天）</span><input type="date" class="input input-date" data-k="date" max="' + t + '" value="' + it.date + '"></label>' +
      '</div>';
    }
    return '';
  }

  function openVoiceSheet() {
    var t = getToday();
    var voiceVer = (openVoiceSheet._ver || 0) + 1;
    openVoiceSheet._ver = voiceVer;
    var supported = voiceMicSupported();
    var examplesHtml = VOICE_EXAMPLES.map(function (ex) {
      return '<button type="button" class="chip-btn voice-ex" data-example="' + esc(ex) + '">' + esc(ex) + '</button>';
    }).join('');
    var body = '<div class="voice-sheet">' +
      '<div class="voice-input-card">' +
        '<textarea id="voiceText" class="voice-textarea" rows="3" maxlength="300" placeholder="比如：今天卖了2860，微信1800，支付宝600，现金460；给老王送了320还没给钱" data-autofocus></textarea>' +
        '<div class="voice-input-bar">' +
          (supported ? '<button type="button" class="voice-mic" id="voiceMic">' + icon('mic') + '<span>点一下说话</span></button>' : '') +
          '<span class="voice-input-hint" id="voiceHint">' + (supported ? voiceHintText() : '点上面的框，用手机键盘上的小话筒说话，或者直接打字') + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="voice-examples" id="voiceExamples">' +
        '<span class="voice-examples-title">不知道怎么说？点一句试试</span>' +
        '<div class="chips voice-chips">' + examplesHtml + '</div>' +
      '</div>' +
      '<div class="voice-status" id="voiceStatus" hidden></div>' +
      '<div class="voice-result" id="voiceResult" hidden></div>' +
    '</div>';
    var foot = '<div class="form-error" id="voiceError" role="alert" hidden></div>' +
      '<button type="button" class="btn btn-primary btn-lg" id="voiceSubmit">认一认</button>' +
      '<button type="button" class="link-danger" id="voiceRedo" hidden>重说一句</button>';

    openSheet({
      title: '一句话记账',
      sub: '说一句或打一句，自动帮你拆成收入、送货、进货',
      body: body, foot: foot,
      onMount: function (sheet) {
        var ta = $('#voiceText', sheet);
        var micBtn = $('#voiceMic', sheet);
        var hintEl = $('#voiceHint', sheet);
        var statusEl = $('#voiceStatus', sheet);
        var resultEl = $('#voiceResult', sheet);
        var errEl = $('#voiceError', sheet);
        var submitBtn = $('#voiceSubmit', sheet);
        var redoBtn = $('#voiceRedo', sheet);
        var exWrap = $('#voiceExamples', sheet);
        var parsing = false;
        var mode = 'parse';
        var items = [];
        var notes = [];
        var source = 'local';
        var sourceTip = '';

        function alive() {
          return openVoiceSheet._ver === voiceVer && document.body.contains(sheet) && sheetOpen;
        }
        function clearErr() {
          errEl.hidden = true;
          errEl.textContent = '';
          errEl.classList.remove('shake');
        }
        function showErr(msg) {
          errEl.textContent = msg;
          errEl.hidden = false;
          errEl.classList.remove('shake');
          void errEl.offsetWidth;
          errEl.classList.add('shake');
        }
        function toParseMode() {
          mode = 'parse';
          resultEl.hidden = true;
          resultEl.innerHTML = '';
          redoBtn.hidden = true;
          submitBtn.textContent = '认一认';
          exWrap.hidden = false;
          statusEl.className = 'voice-status';
          statusEl.hidden = true;
          statusEl.innerHTML = '';
        }
        function onInputChange() {
          if (parsing) return;
          clearErr();
          var h = document.getElementById('voiceHint');
          if (h && (h.classList.contains('err') || h.classList.contains('notice'))) {
            h.className = 'voice-input-hint';
            h.textContent = voiceHintText();
          }
          if (mode === 'result') toParseMode();
        }

        // ---- 语音输入 ----
        if (micBtn && supported) {
          micBtn.addEventListener('click', function () {
            if (voiceListening) { stopVoiceListening(); return; }
            var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
            if (!SR) {
              voiceSetHint('这个浏览器用不了语音输入：请直接打字，或点输入框后用手机键盘上的小话筒说', 'err');
              return;
            }
            var baseText = ta.value.trim();
            var rec;
            try {
              rec = new SR();
            } catch (err0) {
              voiceSetHint('这个浏览器用不了语音输入：请直接打字，或点输入框后用手机键盘上的小话筒说', 'err');
              return;
            }
            voiceListenGotSpeech = false;
            voiceListenHadError = false;
            try {
              rec.lang = 'zh-CN';
              rec.continuous = false;
              rec.interimResults = true;
              rec.maxAlternatives = 1;
              voiceRecog = rec;
              voiceListening = true;
              voiceListenStart = Date.now();
              micBtn.classList.add('listening');
              micBtn.innerHTML = icon('mic') + '<span>正在听…点这里停</span>';
              voiceSetHint('正在听… 0 秒（请对着设备说，说完会自动停）', 'listening');
              hintEl.setAttribute('data-listening', '1');
              voiceListenTimer = setInterval(function () {
                if (!voiceListening || !alive()) {
                  if (voiceListenTimer) { clearInterval(voiceListenTimer); voiceListenTimer = null; }
                  return;
                }
                var sec = Math.floor((Date.now() - voiceListenStart) / 1000);
                if (sec >= 12) {
                  var got = voiceListenGotSpeech;
                  stopVoiceListening();
                  if (!alive()) return;
                  if (got) voiceSetHint('已停止。听到的内容在输入框里，点「认一认」就行；没说全可以再点一次「点一下说话」补上', 'notice');
                  else voiceSetHint('没听到说话声，已自动停下。再点一下「点一下说话」重试；也可以直接打字（手机键盘上的小话筒也能说）', 'notice');
                  return;
                }
                if (!voiceListenGotSpeech) voiceSetHint('正在听… ' + sec + ' 秒（请对着设备说，说完会自动停）', 'listening');
              }, 500);
              var finalText = '';
              rec.onresult = function (e) {
                if (!alive()) { stopVoiceListening(); return; }
                var interim = '';
                for (var r = e.resultIndex; r < e.results.length; r++) {
                  if (e.results[r].isFinal) finalText += e.results[r][0].transcript;
                  else interim += e.results[r][0].transcript;
                }
                var spoken = (finalText + interim).trim();
                if (spoken) {
                  voiceListenGotSpeech = true;
                  ta.value = (baseText ? baseText + '，' : '') + spoken;
                  onInputChange();
                  if (voiceListening) voiceSetHint('听到了，继续说…说完会自动停', 'listening');
                }
              };
              rec.onerror = function (e) {
                var code = e && e.error ? e.error : '';
                if (code === 'aborted') { stopVoiceListening(); return; }
                voiceListenHadError = true;
                stopVoiceListening();
                if (!alive()) return;
                if (code === 'not-allowed' || code === 'service-not-allowed') {
                  voiceSetHint('没拿到麦克风权限：请点地址栏旁的图标允许使用麦克风，再点一次「点一下说话」；也可以直接打字，或点输入框后用手机键盘上的小话筒说', 'err');
                } else if (code === 'no-speech') {
                  voiceSetHint('没听到声音：再点一下「点一下说话」重试，或直接打字（手机键盘上的小话筒也能说）', 'notice');
                } else if (code === 'audio-capture') {
                  voiceSetHint('没找到麦克风：请检查麦克风有没有接好、是否被别的程序占用；也可以直接打字', 'err');
                } else if (code === 'network') {
                  voiceSetHint('这个浏览器自带的语音识别连不上谷歌服务（Chrome 常见）。请直接打字，或点一下输入框，用手机输入法键盘上的小话筒说，一样能记', 'err');
                } else if (code === 'language-not-supported') {
                  voiceSetHint('这个浏览器不支持中文语音识别：请直接打字，或用手机键盘上的小话筒说', 'err');
                } else {
                  voiceSetHint('语音没听清，再点一下「点一下说话」试试；也可以直接打字', 'notice');
                }
                try { ta.focus(); } catch (e2) {}
              };
              rec.onend = function () {
                var got = voiceListenGotSpeech;
                var failed = voiceListenHadError;
                stopVoiceListening();
                if (!alive() || failed) return;
                if (!got) voiceSetHint('没听到说话声。再点一下「点一下说话」重试；也可以直接打字（手机键盘上的小话筒也能说）', 'notice');
              };
              rec.start();
            } catch (err) {
              stopVoiceListening();
              if (alive()) {
                voiceSetHint('语音输入启动失败：请检查麦克风权限，或直接打字（手机键盘上的小话筒也能说）', 'err');
                try { ta.focus(); } catch (e) {}
              }
            }
          });
        }

        ta.addEventListener('input', onInputChange);

        $$('[data-example]', sheet).forEach(function (b) {
          b.addEventListener('click', function () {
            ta.value = b.getAttribute('data-example');
            toParseMode();
            clearErr();
            try { ta.focus(); } catch (e) {}
          });
        });

        // ---- 把解析结果整理成可编辑卡片（AI 与本机解析共用）----
        function numOr0(v) {
          var n = Number(v);
          return isFinite(n) && n > 0 ? S.round2(n) : 0;
        }
        function prepareEntries(rawList) {
          var prepared = [], warns = [];
          (rawList || []).forEach(function (raw) {
            if (!raw || typeof raw !== 'object') return;
            var date = (typeof raw.date === 'string' && S.isValidYMD(raw.date) && raw.date <= t) ? raw.date : t;
            var note = typeof raw.note === 'string' ? raw.note.trim().slice(0, 60) : '';
            if (raw.type === 'income') {
              var cash = numOr0(raw.cash), wechat = numOr0(raw.wechat), alipay = numOr0(raw.alipay), other = numOr0(raw.other);
              var stated = numOr0(raw.statedTotal);
              var sum = S.round2(cash + wechat + alipay + other);
              if (stated > 0 && !(sum > 0)) { cash = stated; sum = stated; }
              if (!(sum > 0)) return;
              var unsplit = raw.unsplit === true && stated > 0 && Math.abs(sum - stated) < 0.005 && wechat === 0 && alipay === 0 && other === 0 && cash > 0;
              var mismatch = stated > 0 && Math.abs(sum - stated) > 0.005;
              prepared.push({ type: 'income', date: date, cash: cash, wechat: wechat, alipay: alipay, other: other, statedTotal: stated, unsplit: unsplit, mismatch: mismatch, note: note });
            } else if (raw.type === 'delivery') {
              var dAmount = numOr0(raw.amount);
              var customer = typeof raw.customer === 'string' ? raw.customer.trim().slice(0, 20) : '';
              if (!customer || !(dAmount > 0)) return;
              var settled = raw.settled === true;
              var settleDate = '';
              if (settled) settleDate = (typeof raw.settleDate === 'string' && S.isValidYMD(raw.settleDate) && raw.settleDate <= t) ? raw.settleDate : date;
              prepared.push({ type: 'delivery', date: date, customer: customer, amount: dAmount, settled: settled, settleDate: settleDate, note: note });
            } else if (raw.type === 'purchase') {
              var pAmount = numOr0(raw.amount);
              if (!(pAmount > 0)) return;
              var paid = raw.paid === true;
              prepared.push({ type: 'purchase', date: date, supplier: typeof raw.supplier === 'string' ? raw.supplier.trim().slice(0, 20) : '', amount: pAmount, paid: paid });
            } else if (raw.type === 'settle') {
              var sAmount = numOr0(raw.amount);
              var sCustomer = typeof raw.customer === 'string' ? raw.customer.trim() : '';
              if (!sCustomer) return;
              var found = voiceFindSettleTarget(sCustomer, sAmount);
              if (!found.target) { warns.push(found.hint); return; }
              prepared.push({ type: 'settle', date: date, customer: found.target.customer, targetId: found.target.id, targetAmount: found.target.amount, targetDate: found.target.date });
            }
          });
          return { items: prepared, notes: warns };
        }

        // ---- 渲染结果卡片 ----
        function renderResult() {
          if (!items.length) { toParseMode(); return; }
          var noteHtml = notes.length
            ? '<div class="voice-notes">' + notes.map(function (n) { return '<p>' + icon('info') + '<span>' + esc(n) + '</span></p>'; }).join('') + '</div>'
            : '';
          var head = '<div class="voice-result-head">' +
            '<span class="voice-badge' + (source === 'ai' ? ' ai' : '') + '">' + (source === 'ai' ? icon('spark') + 'AI 识别' : icon('edit') + '本机识别') + '</span>' +
            '<span class="voice-result-tip">' + (sourceTip ? esc(sourceTip) + '；' : '') + '核对一下，不对可以直接改</span>' +
          '</div>';
          resultEl.innerHTML = head + noteHtml + items.map(function (it, idx) { return voiceCardHTML(it, idx, t); }).join('');
          resultEl.hidden = false;
          exWrap.hidden = true;
          redoBtn.hidden = false;
          submitBtn.textContent = '确认保存这 ' + items.length + ' 笔';
          mode = 'result';
          $$('.vcard', resultEl).forEach(function (card) {
            var idx = Number(card.getAttribute('data-vcard'));
            var it = items[idx];
            if (!it) return;
            card._prevDate = it.date || t;
            if (it.type === 'income') voiceRefreshIncomeCard(card);
            if (it.type === 'purchase') voiceRefreshSupplierHint(card);
          });
          try { resultEl.scrollIntoView({ block: 'nearest' }); } catch (e) {}
        }

        // ---- 卡片里的交互（事件委托）----
        function onCardEdit(e) {
          var tEl = e.target;
          if (!tEl || !tEl.closest) return;
          var card = tEl.closest('.vcard');
          if (!card) return;
          card.classList.remove('invalid');
          clearErr();
          var k = tEl.getAttribute && tEl.getAttribute('data-k');
          if (k === 'date') {
            var dEl = card.querySelector('[data-k="date"]');
            var sd = card.querySelector('[data-k="settleDate"]');
            if (sd && card._prevDate && (sd.value === card._prevDate || !sd.value)) sd.value = dEl.value;
            card._prevDate = dEl.value;
          }
          if (card.getAttribute('data-type') === 'income') voiceRefreshIncomeCard(card);
          else if (card.getAttribute('data-type') === 'purchase') voiceRefreshSupplierHint(card);
        }
        resultEl.addEventListener('input', onCardEdit);
        resultEl.addEventListener('change', onCardEdit);
        resultEl.addEventListener('click', function (e) {
          var tEl = e.target;
          if (!tEl || !tEl.closest) return;
          var del = tEl.closest('[data-vdel]');
          if (del) {
            var di = Number(del.getAttribute('data-vdel'));
            if (isFinite(di)) {
              items.splice(di, 1);
              clearErr();
              renderResult();
            }
            return;
          }
          var sb = tEl.closest('[data-settled]');
          if (sb) {
            var dcard = sb.closest('.vcard');
            $$('[data-settled]', dcard).forEach(function (b) { b.classList.toggle('on', b === sb); });
            var row = dcard.querySelector('[data-settlerow]');
            var on = sb.getAttribute('data-settled') === '1';
            if (row) row.hidden = !on;
            if (on) {
              var sd2 = dcard.querySelector('[data-k="settleDate"]');
              if (sd2 && !sd2.value) sd2.value = dcard.querySelector('[data-k="date"]').value || t;
            }
            dcard.classList.remove('invalid');
            clearErr();
            return;
          }
          var pb = tEl.closest('[data-paid]');
          if (pb) {
            var pcard = pb.closest('.vcard');
            $$('[data-paid]', pcard).forEach(function (b) { b.classList.toggle('on', b === pb); });
            pcard.classList.remove('invalid');
            clearErr();
          }
        });

        redoBtn.addEventListener('click', function () {
          stopVoiceListening();
          clearErr();
          toParseMode();
          try { ta.focus(); } catch (e) {}
        });

        // ---- 认一认：云端 AI 优先 → 本机解析兜底 ----
        function runParse() {
          var text = ta.value.trim();
          clearErr();
          if (!text) {
            showErr('先说一句或打一句要记的账，比如：今天卖了2860，微信1800，现金1060');
            try { ta.focus(); } catch (e) {}
            return;
          }
          if (text.length > 300) { showErr('这句话太长了，分两句说会认得准一些'); return; }
          if (parsing) return;
          parsing = true;
          submitBtn.disabled = true;
          statusEl.className = 'voice-status';
          statusEl.hidden = false;
          statusEl.innerHTML = '<span class="voice-spin" aria-hidden="true"></span><span>正在认这句话…</span>';
          submitBtn.textContent = '正在认…';
          var names = voiceKnownNames();
          var useCloud = getScanMode() !== 'local' && !openVoiceSheet._cloudOff &&
            window.SMCloud && SMCloud.isConfigured() && typeof SMCloud.parseEntryText === 'function';
          var p = useCloud
            ? SMCloud.parseEntryText(text, { today: t, customers: names.customers, suppliers: names.suppliers }).then(function (res) {
                if (!res || !Array.isArray(res.entries)) return null;
                return res.entries;
              }).catch(function (err) {
                var code = (err && err.code) || '';
                if (code === 'http_404' || code === 'not_found' || code === 'upstream_bad_request') openVoiceSheet._cloudOff = true;
                return null;
              })
            : Promise.resolve(null);
          p.then(function (aiEntries) {
            if (!alive()) return;
            var prepared = null;
            source = 'local';
            sourceTip = '';
            if (aiEntries && aiEntries.length) {
              var pAi = prepareEntries(aiEntries);
              if (pAi.items.length) { prepared = pAi; source = 'ai'; }
            }
            if (!prepared) {
              var localRes = window.SMEntry ? SMEntry.parse(text, { today: t, customers: names.customers, suppliers: names.suppliers }) : { entries: [] };
              prepared = prepareEntries(localRes.entries || []);
              source = 'local';
              if (useCloud) sourceTip = 'AI 助手暂时没响应，已用本机识别';
            }
            parsing = false;
            submitBtn.disabled = false;
            statusEl.hidden = true;
            statusEl.innerHTML = '';
            items = prepared.items || [];
            notes = prepared.notes || [];
            if (!items.length) {
              toParseMode();
              statusEl.className = 'voice-status voice-status-empty';
              statusEl.hidden = false;
              statusEl.innerHTML = '<b>这句话里没认出能记的账</b><span>' + (notes.length ? esc(notes.join(' ')) + ' ' : '') +
                '可以照着上面的例子说，比如「今天卖了2860，微信1800，现金1060」或「给老王送了320还没给钱」。</span>';
              submitBtn.textContent = '再认一次';
              return;
            }
            renderResult();
          }).catch(function () {
            if (!alive()) return;
            parsing = false;
            submitBtn.disabled = false;
            submitBtn.textContent = '认一认';
            statusEl.hidden = true;
            showErr('刚才没认出来，请再点一次「认一认」；还不行就直接用「记一笔收入 / 记一笔送货」');
          });
        }

        // ---- 确认保存 ----
        function saveAll() {
          clearErr();
          var cards = $$('.vcard', resultEl);
          if (!cards.length) return;
          var plan = [], msg = '', firstBad = null;
          cards.forEach(function (c) { c.classList.remove('invalid'); });
          function fail(card, field, text) {
            if (!msg) { msg = text; firstBad = field || card; }
            if (card) card.classList.add('invalid');
          }
          for (var ci = 0; ci < cards.length; ci++) {
            var card = cards[ci];
            var it = items[Number(card.getAttribute('data-vcard'))];
            if (!it) continue;
            if (it.type === 'income') {
              var dvEl = card.querySelector('[data-k="date"]');
              if (!dvEl || !S.isValidYMD(dvEl.value)) { fail(card, dvEl, '有一笔收入还没选好日期，补上再保存'); break; }
              var vals = {}, badEl = null;
              ['cash', 'wechat', 'alipay', 'other'].forEach(function (k) {
                var el = card.querySelector('[data-k="' + k + '"]');
                var v = voiceReadAmount(el);
                if (isNaN(v) || v > 99999999) { badEl = el; v = NaN; }
                vals[k] = v;
              });
              if (badEl) { fail(card, badEl, '收入金额没看懂，请只填数字，比如 1280 或 1280.5'); break; }
              var store = S.round2(vals.cash + vals.wechat + vals.alipay);
              var total = S.round2(store + vals.other);
              if (total <= 0) { fail(card, card.querySelector('[data-k="cash"]'), '有一笔收入的金额还是 0，填上金额或点「删掉」'); break; }
              var noteEl = card.querySelector('[data-k="note"]');
              plan.push({ type: 'income', date: dvEl.value, cash: S.round2(vals.cash), wechat: S.round2(vals.wechat), alipay: S.round2(vals.alipay), other: S.round2(vals.other), store: store, total: total, note: noteEl ? noteEl.value.trim().slice(0, 60) : '' });
            } else if (it.type === 'delivery') {
              var cEl = card.querySelector('[data-k="customer"]');
              var customer = cEl.value.trim().replace(/\s+/g, ' ').slice(0, 20);
              if (!customer) { fail(card, cEl, '有一笔送货还没填送给谁，补上客户名字再保存'); break; }
              var aEl = card.querySelector('[data-k="amount"]');
              var dAmount = S.parseAmount(aEl.value);
              if (isNaN(dAmount) || dAmount <= 0) { fail(card, aEl, '送货金额要填大于 0 的数字'); break; }
              if (dAmount > 99999999) { fail(card, aEl, '送货金额太大了，检查一下是不是多输了 0'); break; }
              var ddEl = card.querySelector('[data-k="date"]');
              if (!S.isValidYMD(ddEl.value)) { fail(card, ddEl, '有一笔送货还没选好日期'); break; }
              var sBtn = card.querySelector('[data-settled].on');
              var settled = !!(sBtn && sBtn.getAttribute('data-settled') === '1');
              var settleDate = '';
              if (settled) {
                var sdEl = card.querySelector('[data-k="settleDate"]');
                settleDate = sdEl ? sdEl.value : ddEl.value;
                if (!S.isValidYMD(settleDate)) { fail(card, sdEl, '有一笔已结清的送货还没选好结清日期'); break; }
              }
              var dnEl = card.querySelector('[data-k="note"]');
              plan.push({ type: 'delivery', date: ddEl.value, customer: customer, amount: S.round2(dAmount), settled: settled, settleDate: settleDate, note: dnEl ? dnEl.value.trim().slice(0, 60) : (it.note || '') });
            } else if (it.type === 'purchase') {
              var supEl = card.querySelector('[data-k="supplier"]');
              var supplier = supEl.value.trim().replace(/\s+/g, ' ').slice(0, 20);
              var paEl = card.querySelector('[data-k="amount"]');
              var pAmount = S.parseAmount(paEl.value);
              if (isNaN(pAmount) || pAmount <= 0) { fail(card, paEl, '进货金额要填大于 0 的数字'); break; }
              if (pAmount > 99999999) { fail(card, paEl, '进货金额太大了，检查一下是不是多输了 0'); break; }
              var pdEl = card.querySelector('[data-k="date"]');
              if (!S.isValidYMD(pdEl.value)) { fail(card, pdEl, '有一笔进货还没选好日期'); break; }
              var pBtn = card.querySelector('[data-paid].on');
              var paid = !!(pBtn && pBtn.getAttribute('data-paid') === '1');
              plan.push({ type: 'purchase', date: pdEl.value, supplier: supplier, amount: S.round2(pAmount), paid: paid });
            } else if (it.type === 'settle') {
              var stEl = card.querySelector('[data-k="date"]');
              if (!S.isValidYMD(stEl.value)) { fail(card, stEl, '收欠款还没选好结清日期'); break; }
              plan.push({ type: 'settle', targetId: it.targetId, date: stEl.value, customer: it.customer, amount: it.targetAmount });
            }
          }
          if (msg) {
            showErr(msg);
            if (firstBad) {
              try { firstBad.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
              try { if (firstBad.focus) firstBad.focus({ preventScroll: true }); } catch (e2) {}
            }
            return;
          }

          snapshot();
          var parts = [];
          var stamp = nowIso();
          plan.forEach(function (pl) {
            if (pl.type === 'income') {
              var prev = S.getDaily(state, pl.date);
              state.daily[pl.date] = {
                cash: pl.cash, wechat: pl.wechat, alipay: pl.alipay, store: pl.store, other: pl.other,
                note: pl.note || (prev && prev.note ? prev.note : ''),
                updatedAt: stamp
              };
              ui.incomeMonth = S.monthOf(pl.date);
              parts.push(S.dateCN(pl.date) + ' 收入 ' + S.fmtMoney(pl.total));
            } else if (pl.type === 'delivery') {
              ensureProfile('customer', pl.customer);
              state.deliveries.push({
                id: S.uid('d'), date: pl.date, customer: pl.customer, amount: pl.amount,
                settled: pl.settled, settleDate: pl.settled ? pl.settleDate : '', note: pl.note || '', createdAt: stamp
              });
              ui.deliveryStatus = 'all'; ui.deliveryMonth = 'all'; ui.deliveryKeyword = ''; ui.deliveryLimit = 30;
              parts.push(pl.customer + (pl.settled ? ' 已结清 ' : ' 欠 ') + S.fmtMoney(pl.amount));
            } else if (pl.type === 'purchase') {
              if (pl.supplier) ensureProfile('supplier', pl.supplier);
              state.purchases.push({
                id: S.uid('p'), date: pl.date, supplier: pl.supplier || VOICE_NO_SUPPLIER, amount: pl.amount,
                paid: pl.paid, payDate: pl.paid ? pl.date : '', note: '', items: [], createdAt: stamp
              });
              ui.supplierStatus = 'all'; ui.supplierLimit = 30;
              parts.push((pl.supplier || VOICE_NO_SUPPLIER) + (pl.paid ? ' 已付 ' : ' 欠货款 ') + S.fmtMoney(pl.amount));
            } else if (pl.type === 'settle') {
              var target = null;
              for (var i = 0; i < state.deliveries.length; i++) {
                if (state.deliveries[i].id === pl.targetId) { target = state.deliveries[i]; break; }
              }
              if (!target || target.settled) return;
              target.settled = true;
              target.settleDate = pl.date;
              parts.push(pl.customer + ' 收款 ' + S.fmtMoney(target.amount));
            }
          });
          ui.debtInit = false;
          closeSheet(true);
          persistAndRender();
          var shown = parts.slice(0, 3).join('、') + (parts.length > 3 ? ' 等' : '');
          toast('记好了 ' + parts.length + ' 笔：' + shown, { actions: [{ label: '撤销', fn: undoLast }], duration: 7000 });
        }

        submitBtn.addEventListener('click', function () {
          if (parsing) return;
          if (mode === 'result') saveAll();
          else runParse();
        });
      }
    });
  }

  /* ============================================================
   * 12. 记收入 / 改收入
   * ============================================================ */

  function openIncomeSheet(dateStr) {
    var t = getToday();
    var startDate = S.isValidYMD(dateStr) ? dateStr : t;
    var rec0 = S.getDaily(state, startDate);
    var editingDate = rec0 ? startDate : null;
    var curDate = startDate;

    var body = '<form id="incomeForm" novalidate autocomplete="off">' +
      '<div class="field">' +
        '<div class="field-label"><span>日期</span><span class="quick-dates">' +
          '<button type="button" class="pill-btn" data-quick-date="' + t + '">今天</button>' +
          '<button type="button" class="pill-btn" data-quick-date="' + S.addDays(t, -1) + '">昨天</button>' +
        '</span></div>' +
        '<input type="date" class="input input-date" name="date" id="incomeDate" value="' + curDate + '" max="' + t + '" required>' +
        '<div class="date-notice" id="incomeNotice" hidden></div>' +
      '</div>' +
      '<div class="field">' +
        '<div class="field-label"><span>门店收入</span><small>按收款方式分别填，合计自动算</small></div>' +
        '<div class="pay-grid">' +
          '<label class="pay-item"><span>现金</span><div class="amount-box amount-box-sm"><span class="cur">¥</span><input type="text" id="incomeCash" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(rec0 && (rec0.cash || (!rec0.wechat && !rec0.alipay && rec0.store)) ? S.fmtInput(rec0.cash || ((!rec0.wechat && !rec0.alipay) ? rec0.store : 0)) : '') + '" aria-label="现金收款" data-autofocus></div></label>' +
          '<label class="pay-item"><span>微信收款</span><div class="amount-box amount-box-sm"><span class="cur">¥</span><input type="text" id="incomeWechat" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(rec0 && rec0.wechat ? S.fmtInput(rec0.wechat) : '') + '" aria-label="微信收款"></div></label>' +
          '<label class="pay-item"><span>支付宝收款</span><div class="amount-box amount-box-sm"><span class="cur">¥</span><input type="text" id="incomeAlipay" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(rec0 && rec0.alipay ? S.fmtInput(rec0.alipay) : '') + '" aria-label="支付宝收款"></div></label>' +
        '</div>' +
        '<p class="field-hint store-sum" id="incomeStoreSum">门店合计 ¥0.00</p>' +
      '</div>' +
      '<div class="field">' +
        '<div class="field-label"><span>其他收入</span><small>选填，比如卖纸箱、瓶子</small></div>' +
        '<div class="amount-box amount-box-sm"><span class="cur">¥</span><input type="text" name="other" id="incomeOther" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(rec0 && rec0.other ? S.fmtInput(rec0.other) : '') + '" aria-label="其他收入"></div>' +
      '</div>' +
      '<div class="auto-box" id="incomeAuto"></div>' +
      '<div class="field" style="margin-top:15px">' +
        '<div class="field-label"><span>备注</span><small>选填</small></div>' +
        '<input type="text" class="input" name="note" id="incomeNote" maxlength="60" autocomplete="off" placeholder="比如：周末人多、进了新货" value="' + esc(rec0 && rec0.note ? rec0.note : '') + '">' +
      '</div>' +
      '<p class="form-error" id="incomeError" role="alert" hidden></p>' +
    '</form>';

    var foot = '<button type="submit" form="incomeForm" class="btn btn-primary btn-lg" id="incomeSubmit">' + (editingDate ? '保存修改' : '保存') + '</button>' +
      '<button type="button" class="link-danger" id="incomeDelete"' + (editingDate ? '' : ' hidden') + '>删除这天的收入记录</button>';

    openSheet({
      title: editingDate ? '修改收入' : '记一笔收入',
      sub: editingDate ? '改好后点保存，图表会自动更新' : '半分钟记完，外送收款会自动算进来',
      body: body, foot: foot,
      onMount: function (sheet) {
        var dateInput = $('#incomeDate', sheet);
        var cashInput = $('#incomeCash', sheet);
        var wechatInput = $('#incomeWechat', sheet);
        var alipayInput = $('#incomeAlipay', sheet);
        var storeSumEl = $('#incomeStoreSum', sheet);
        var otherInput = $('#incomeOther', sheet);
        var noteInput = $('#incomeNote', sheet);
        var autoBox = $('#incomeAuto', sheet);
        var noticeEl = $('#incomeNotice', sheet);
        var errEl = $('#incomeError', sheet);
        var delBtn = $('#incomeDelete', sheet);
        var submitBtn = $('#incomeSubmit', sheet);
        var form = $('#incomeForm', sheet);
        var armed = false, armTimer = null;

        function resetArm() {
          armed = false;
          if (armTimer) { clearTimeout(armTimer); armTimer = null; }
          if (delBtn) {
            delBtn.classList.remove('armed');
            delBtn.textContent = '删除这天的收入记录';
          }
        }

        function refreshAuto() {
          var dv = dateInput.value;
          if (!S.isValidYMD(dv)) {
            autoBox.className = 'auto-box zero';
            autoBox.innerHTML = '<div class="auto-head"><span class="auto-label">' + icon('coins') + ' 当天外送收款 <span class="auto-badge">自动</span></span><b>¥0.00</b></div>' +
              '<p class="auto-sub">先选好日期，这里会自动算出当天的外送收款。</p>';
            return;
          }
          var info = S.dayInfo(state, dv);
          if (info.received > 0) {
            var uniqNames = [];
            info.items.forEach(function (d) { if (uniqNames.indexOf(d.customer) === -1) uniqNames.push(d.customer); });
            var namesTxt = uniqNames.length <= 2 ? uniqNames.join('、') : uniqNames.slice(0, 2).join('、') + ' 等 ' + uniqNames.length + ' 位客户';
            autoBox.className = 'auto-box';
            autoBox.innerHTML = '<div class="auto-head"><span class="auto-label">' + icon('coins') + ' 当天外送收款 <span class="auto-badge">自动</span></span><b>' + S.fmtMoney(info.received) + '</b></div>' +
              '<p class="auto-sub">来自 ' + esc(namesTxt) + ' 的 ' + info.items.length + ' 笔已结清送货，自动算进当天收入，不用手填。</p>';
          } else {
            autoBox.className = 'auto-box zero';
            autoBox.innerHTML = '<div class="auto-head"><span class="auto-label">' + icon('coins') + ' 当天外送收款 <span class="auto-badge">自动</span></span><b>¥0.00</b></div>' +
              '<p class="auto-sub">当天还没有已结清的外送款，去送货记录点“已收款”就会自动算进来。</p>';
          }
        }

        function refreshQuickBtns() {
          $$('[data-quick-date]', sheet).forEach(function (b) {
            b.classList.toggle('on', b.getAttribute('data-quick-date') === dateInput.value);
          });
        }

        function refreshMode() {
          if (submitBtn) submitBtn.textContent = editingDate ? '保存修改' : '保存';
          if (delBtn) delBtn.hidden = !editingDate;
          resetArm();
        }

        function loadRec(rec) {
          cashInput.value = rec && rec.cash ? S.fmtInput(rec.cash) : '';
          wechatInput.value = rec && rec.wechat ? S.fmtInput(rec.wechat) : '';
          alipayInput.value = rec && rec.alipay ? S.fmtInput(rec.alipay) : '';
          otherInput.value = rec && rec.other ? S.fmtInput(rec.other) : '';
          noteInput.value = rec && rec.note ? rec.note : '';
          refreshStoreSum();
        }

        function clearErr() { errEl.hidden = true; errEl.textContent = ''; }

        function refreshStoreSum() {
          var sum = 0;
          [cashInput, wechatInput, alipayInput].forEach(function (inp) {
            var v = S.parseAmount(inp.value);
            if (!isNaN(v) && v > 0) sum += v;
          });
          if (storeSumEl) storeSumEl.textContent = '门店合计 ' + S.fmtMoney(sum);
        }

        function showErr(msg, focusEl) {
          errEl.textContent = msg;
          errEl.hidden = false;
          errEl.classList.remove('shake');
          void errEl.offsetWidth;
          errEl.classList.add('shake');
          if (focusEl) { try { focusEl.focus(); } catch (e) {} }
        }

        function handleDateChange() {
          var dv = dateInput.value;
          curDate = dv;
          refreshQuickBtns();
          if (!S.isValidYMD(dv)) {
            noticeEl.hidden = true;
            refreshAuto();
            return;
          }
          var targetRec = S.getDaily(state, dv);
          if (editingDate && editingDate !== dv) {
            if (targetRec) {
              editingDate = dv;
              loadRec(targetRec);
              noticeEl.innerHTML = '<b>' + S.dateCN(dv) + '</b> 已经记过收入，已帮你填好，保存会更新那天。';
              noticeEl.hidden = false;
            } else {
              noticeEl.innerHTML = '保存后，会把 <b>' + S.dateCN(editingDate) + '</b> 的收入改记到 <b>' + S.dateCN(dv) + '</b>。';
              noticeEl.hidden = false;
            }
          } else if (!editingDate && targetRec) {
            editingDate = dv;
            loadRec(targetRec);
            noticeEl.innerHTML = '<b>' + S.dateCN(dv) + '</b> 已经记过收入，已帮你填好，保存会更新那天。';
            noticeEl.hidden = false;
          } else if (!editingDate && !targetRec) {
            noticeEl.hidden = true;
          } else {
            noticeEl.hidden = true;
          }
          refreshMode();
          refreshAuto();
          clearErr();
        }

        refreshQuickBtns();
        refreshAuto();
        refreshMode();
        refreshStoreSum();

        $$('[data-quick-date]', sheet).forEach(function (b) {
          b.addEventListener('click', function () {
            dateInput.value = b.getAttribute('data-quick-date');
            handleDateChange();
          });
        });
        dateInput.addEventListener('change', handleDateChange);
        [cashInput, wechatInput, alipayInput, otherInput, noteInput].forEach(function (inp) {
          inp.addEventListener('input', function () { clearErr(); refreshStoreSum(); });
        });

        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var dv = dateInput.value;
          if (!S.isValidYMD(dv)) { showErr('请先选好日期'); return; }
          var channels = [
            { name: '现金', input: cashInput },
            { name: '微信收款', input: wechatInput },
            { name: '支付宝收款', input: alipayInput }
          ];
          var cash = 0, wechat = 0, alipay = 0;
          for (var ci = 0; ci < channels.length; ci++) {
            var vRaw = channels[ci].input.value.trim();
            var v = vRaw === '' ? 0 : S.parseAmount(vRaw);
            if (isNaN(v) || v < 0) {
              showErr(channels[ci].name + '的金额没看懂，请只填数字，比如 1280 或 1280.5', channels[ci].input);
              return;
            }
            if (ci === 0) cash = v; else if (ci === 1) wechat = v; else alipay = v;
          }
          var store = S.round2(cash + wechat + alipay);
          var otherRaw = otherInput.value.trim();
          var other = otherRaw === '' ? 0 : S.parseAmount(otherRaw);
          if (isNaN(other) || other < 0) { showErr('其他收入的金额没看懂，请只填数字', otherInput); return; }
          if (store + other <= 0) { showErr('请至少填写一项收款金额（现金、微信或支付宝）', cashInput); return; }
          if (store + other > 99999999) { showErr('金额太大了，请检查一下是不是多输了几个 0', cashInput); return; }

          snapshot();
          if (editingDate && editingDate !== dv) delete state.daily[editingDate];
          state.daily[dv] = {
            cash: S.round2(cash),
            wechat: S.round2(wechat),
            alipay: S.round2(alipay),
            store: store,
            other: S.round2(other),
            note: noteInput.value.trim().slice(0, 60),
            updatedAt: nowIso()
          };
          var savedInfo = S.dayInfo(state, dv);
          ui.incomeMonth = S.monthOf(dv);
          closeSheet(true);
          persistAndRender();
          toast('已保存：' + S.dateCN(dv) + ' 合计 ' + S.fmtMoney(savedInfo.total), {
            actions: [{ label: '撤销', fn: undoLast }]
          });
        });

        if (delBtn) {
          delBtn.addEventListener('click', function () {
            if (!editingDate) return;
            if (!armed) {
              armed = true;
              delBtn.classList.add('armed');
              delBtn.textContent = '再点一次，确认删除 ' + S.dateCN(editingDate) + ' 的收入';
              armTimer = setTimeout(resetArm, 4000);
              return;
            }
            clearTimeout(armTimer);
            var dd = editingDate;
            snapshot();
            delete state.daily[dd];
            closeSheet(true);
            persistAndRender();
            toast('已删除 ' + S.dateCN(dd) + ' 的收入记录', { actions: [{ label: '撤销', fn: undoLast }] });
          });
        }
      }
    });
  }

  /* ============================================================
   * 13. 记送货 / 改送货
   * ============================================================ */

  function openDeliverySheet(id, presetCustomer) {
    var t = getToday();
    var editing = id ? findDelivery(id) : null;
    var suggestions = S.customerSuggestions(state, 8);
    var wasSettled = editing ? editing.settled : false;
    var initSettledDate = editing && editing.settled && editing.settleDate ? editing.settleDate : t;

    var body = '<form id="deliveryForm" novalidate autocomplete="off">' +
      '<div class="field">' +
        '<div class="field-label"><span>送给谁</span>' + (suggestions.length ? '<small>点名字可直接填</small>' : '') + '</div>' +
        '<input type="text" class="input" id="delCustomer" maxlength="20" autocomplete="off" placeholder="客户名字，比如：李记饭店" value="' + esc(editing ? editing.customer : (presetCustomer || '')) + '" data-autofocus list="customerDatalist">' +
        '<datalist id="customerDatalist">' + suggestions.map(function (s) { return '<option value="' + esc(s.name) + '"></option>'; }).join('') + '</datalist>' +
        (suggestions.length ? '<div class="chips" id="customerChips">' + suggestions.map(function (s) {
          return '<button type="button" class="chip-btn" data-chip-name="' + esc(s.name) + '">' + esc(s.name) + '</button>';
        }).join('') + '</div>' : '') +
      '</div>' +
      '<div class="field">' +
        '<div class="field-label"><span>送货金额</span><small>这次货一共多少钱</small></div>' +
        '<div class="amount-box"><span class="cur">¥</span><input type="text" id="delAmount" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(editing ? S.fmtInput(editing.amount) : '') + '" aria-label="送货金额"></div>' +
      '</div>' +
      '<div class="field">' +
        '<div class="field-label"><span>送货日期</span><span class="quick-dates">' +
          '<button type="button" class="pill-btn" data-del-quick="' + t + '">今天</button>' +
          '<button type="button" class="pill-btn" data-del-quick="' + S.addDays(t, -1) + '">昨天</button>' +
        '</span></div>' +
        '<input type="date" class="input input-date" id="delDate" value="' + (editing ? editing.date : t) + '" max="' + t + '">' +
      '</div>' +
      '<div class="field">' +
        '<div class="field-label"><span>钱结清了吗</span><small>没给钱就选“未结清”</small></div>' +
        '<div class="choice-row" id="settleChoice" role="group" aria-label="是否结清">' +
          '<button type="button" class="choice' + (wasSettled ? '' : ' on') + '" data-value="unsettled">' + icon('clock') + '未结清</button>' +
          '<button type="button" class="choice' + (wasSettled ? ' on' : '') + '" data-value="settled">' + icon('check') + '已结清</button>' +
        '</div>' +
        '<div class="settle-date-wrap" id="settleDateWrap"' + (wasSettled ? '' : ' hidden') + '>' +
          '<div class="field-label"><span>结清日期</span><small>这笔钱会计入那天的外送收款</small></div>' +
          '<div class="date-quick-row">' +
            '<input type="date" class="input input-date" id="delSettleDate" value="' + esc(initSettledDate) + '" max="' + t + '">' +
            '<button type="button" class="pill-btn" id="settleToday">今天</button>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="field">' +
        '<div class="field-label"><span>备注</span><small>选填，记一下送了什么货</small></div>' +
        '<input type="text" class="input" id="delNote" maxlength="60" autocomplete="off" placeholder="比如：啤酒 10 箱、饮料 6 件" value="' + esc(editing ? editing.note : '') + '">' +
      '</div>' +
      '<p class="form-error" id="delError" role="alert" hidden></p>' +
    '</form>';

    var foot = '<button type="submit" form="deliveryForm" class="btn btn-primary btn-lg" id="delSubmit">' + (editing ? '保存修改' : '保存') + '</button>' +
      (editing ? '<button type="button" class="link-danger" id="delDelete">删除这笔送货记录</button>' : '');

    openSheet({
      title: editing ? '修改送货记录' : '记一笔送货',
      sub: editing ? '改好后点保存，欠款和图表会自动更新' : '没给钱就选“未结清”，会自动记进欠款',
      body: body, foot: foot,
      onMount: function (sheet) {
        var customerInput = $('#delCustomer', sheet);
        var amountInput = $('#delAmount', sheet);
        var dateInput = $('#delDate', sheet);
        var settleWrap = $('#settleDateWrap', sheet);
        var settleDateInput = $('#delSettleDate', sheet);
        var noteInput = $('#delNote', sheet);
        var chipsWrap = $('#customerChips', sheet);
        var errEl = $('#delError', sheet);
        var delBtn = $('#delDelete', sheet);
        var form = $('#deliveryForm', sheet);
        var choices = $$('.choice', sheet);
        var settled = wasSettled;
        var settleTouched = wasSettled;
        var armed = false, armTimer = null;

        function clearErr() { errEl.hidden = true; errEl.textContent = ''; }
        function showErr(msg, focusEl) {
          errEl.textContent = msg;
          errEl.hidden = false;
          errEl.classList.remove('shake');
          void errEl.offsetWidth;
          errEl.classList.add('shake');
          if (focusEl) { try { focusEl.focus(); } catch (e) {} }
        }
        function resetArm() {
          armed = false;
          if (armTimer) { clearTimeout(armTimer); armTimer = null; }
          if (delBtn) { delBtn.classList.remove('armed'); delBtn.textContent = '删除这笔送货记录'; }
        }
        function refreshChips() {
          if (!chipsWrap) return;
          var v = customerInput.value.trim();
          $$('.chip-btn', chipsWrap).forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-chip-name') === v); });
        }
        function refreshQuickBtns() {
          $$('[data-del-quick]', sheet).forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-del-quick') === dateInput.value); });
        }
        function setSettled(val) {
          settled = val === 'settled';
          choices.forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-value') === (settled ? 'settled' : 'unsettled')); });
          settleWrap.hidden = !settled;
          if (settled && !settleDateInput.value) settleDateInput.value = t;
          if (settled && !settleTouched) {
            if (editing && !wasSettled) settleDateInput.value = t;
            else if (!editing) settleDateInput.value = dateInput.value || t;
          }
          clearErr();
        }

        refreshChips();
        refreshQuickBtns();

        choices.forEach(function (b) {
          b.addEventListener('click', function () { setSettled(b.getAttribute('data-value')); });
        });
        if (chipsWrap) {
          $$('.chip-btn', chipsWrap).forEach(function (b) {
            b.addEventListener('click', function () {
              customerInput.value = b.getAttribute('data-chip-name');
              refreshChips();
              clearErr();
              if (isFinePointer) { try { amountInput.focus(); } catch (e) {} }
            });
          });
        }
        customerInput.addEventListener('input', function () { refreshChips(); clearErr(); });
        $$('[data-del-quick]', sheet).forEach(function (b) {
          b.addEventListener('click', function () {
            dateInput.value = b.getAttribute('data-del-quick');
            refreshQuickBtns();
            if (settled && !settleTouched && !(editing && wasSettled)) settleDateInput.value = dateInput.value;
            clearErr();
          });
        });
        dateInput.addEventListener('change', function () {
          refreshQuickBtns();
          if (settled && !settleTouched && !(editing && wasSettled)) settleDateInput.value = dateInput.value || t;
          clearErr();
        });
        settleDateInput.addEventListener('change', function () { settleTouched = true; clearErr(); });
        $('#settleToday', sheet).addEventListener('click', function () {
          settleDateInput.value = t;
          settleTouched = true;
          clearErr();
        });
        [customerInput, amountInput, noteInput].forEach(function (inp) {
          inp.addEventListener('input', clearErr);
        });

        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var customer = customerInput.value.trim().replace(/\s+/g, ' ').slice(0, 20);
          if (!customer) { showErr('请填写客户名字，比如：李记饭店', customerInput); return; }
          var amount = S.parseAmount(amountInput.value);
          if (isNaN(amount) || amount <= 0) { showErr('请填写送货金额，要大于 0，比如 120 或 120.5', amountInput); return; }
          if (amount > 99999999) { showErr('金额太大了，请检查一下是不是多输了几个 0', amountInput); return; }
          var dv = dateInput.value;
          if (!S.isValidYMD(dv)) { showErr('请选择送货日期', dateInput); return; }
          var settleDateVal = '';
          if (settled) {
            settleDateVal = settleDateInput.value;
            if (!S.isValidYMD(settleDateVal)) { showErr('请选择结清日期', settleDateInput); return; }
          }
          var note = noteInput.value.trim().slice(0, 60);

          snapshot();
          ensureProfile('customer', customer);
          var msg;
          if (editing) {
            var prevSettled = editing.settled;
            var prevSettleDate = editing.settleDate;
            editing.customer = customer;
            editing.amount = amount;
            editing.date = dv;
            editing.note = note;
            editing.settled = settled;
            editing.settleDate = settled ? settleDateVal : '';
            if (settled && (!prevSettled || prevSettleDate !== settleDateVal)) {
              msg = '已保存：' + customer + ' ' + S.fmtMoney(amount) + ' 已收款，计入 ' + S.dateCN(settleDateVal) + ' 的外送收款';
            } else if (!settled && prevSettled) {
              msg = '已保存：' + customer + ' 改回未结清，欠款 ' + S.fmtMoney(amount);
            } else {
              msg = '已保存修改';
            }
          } else {
            state.deliveries.push({
              id: S.uid('d'),
              date: dv,
              customer: customer,
              amount: amount,
              settled: settled,
              settleDate: settled ? settleDateVal : '',
              note: note,
              createdAt: nowIso()
            });
            msg = settled
              ? '已记下：' + customer + ' ' + S.fmtMoney(amount) + '，计入 ' + S.dateCN(settleDateVal) + ' 的外送收款'
              : '已记下：' + customer + ' 欠 ' + S.fmtMoney(amount);
            ui.deliveryStatus = 'all';
            ui.deliveryMonth = 'all';
            ui.deliveryKeyword = '';
            ui.deliveryLimit = 30;
            ui.debtInit = false;
          }
          closeSheet(true);
          persistAndRender();
          toast(msg, { actions: [{ label: '撤销', fn: undoLast }] });
        });

        if (delBtn) {
          delBtn.addEventListener('click', function () {
            if (!editing) return;
            if (!armed) {
              armed = true;
              delBtn.classList.add('armed');
              delBtn.textContent = '再点一次，确认删除这笔送货';
              armTimer = setTimeout(resetArm, 4000);
              return;
            }
            clearTimeout(armTimer);
            snapshot();
            var idx = -1;
            for (var i = 0; i < state.deliveries.length; i++) {
              if (state.deliveries[i].id === editing.id) { idx = i; break; }
            }
            if (idx >= 0) state.deliveries.splice(idx, 1);
            ui.debtInit = false;
            closeSheet(true);
            persistAndRender();
            toast('已删除 ' + editing.customer + ' 的这笔送货记录', { actions: [{ label: '撤销', fn: undoLast }] });
          });
        }
      }
    });
  }

  /** 一键收款：默认结清日期为今天，可撤销或改日期 */
  function settleDelivery(id) {
    var d = findDelivery(id);
    if (!d || d.settled) return;
    var t = getToday();
    var name = d.customer, amount = d.amount;
    snapshot();
    d.settled = true;
    d.settleDate = t;
    persistAndRender();
    toast('已收款 ' + S.fmtMoney(amount) + '（' + name + '）· 计入今天的外送收款', {
      actions: [
        { label: '撤销', fn: undoLast },
        { label: '改日期', fn: function () { openDeliverySheet(id); } }
      ]
    });
  }

  /* ============================================================
   * 14. 导出 / 导入
   * ============================================================ */

  function downloadFile(filename, content, mime) {
    try {
      var blob = new Blob([content], { type: mime || 'text/plain;charset=utf-8' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () {
        try { document.body.removeChild(a); } catch (e) {}
        URL.revokeObjectURL(url);
      }, 1200);
    } catch (e) {
      toast('导出失败，请换一个浏览器（如 Chrome、Edge）再试', { type: 'error', duration: 5000 });
    }
  }

  function exportBackup() {
    var backup = S.buildBackup(state);
    downloadFile('超市账本备份_' + getToday() + '.json', JSON.stringify(backup, null, 2), 'application/json;charset=utf-8');
    if (!isDemo) {
      state.lastBackupAt = nowIso();
      state.updatedAt = nowIso();
      realState = state;
      S.saveState(state);
      if (currentRoute() === 'more') renderPage();
      else updateChrome();
    }
    toast('备份文件已导出 · 存到微信收藏或电脑里更安心');
  }

  function exportCsvDeliveries() {
    if (!state.deliveries.length) { toast('还没有送货记录，先记几笔再导出吧', { type: 'error' }); return; }
    downloadFile('送货记录_' + getToday() + '.csv', S.csvDeliveries(state), 'text/csv;charset=utf-8');
    toast('送货表格已导出，可以用 Excel 或 WPS 打开');
  }

  function exportCsvDaily() {
    var hasData = Object.keys(state.daily).length > 0 || state.deliveries.some(function (d) { return d.settled; });
    if (!hasData) { toast('还没有收入记录，先记几笔再导出吧', { type: 'error' }); return; }
    downloadFile('每日收入_' + getToday() + '.csv', S.csvDaily(state), 'text/csv;charset=utf-8');
    toast('收入表格已导出，可以用 Excel 或 WPS 打开');
  }

  function exportCsvPurchases() {
    if (!(state.purchases || []).length) { toast('还没有进货记录，先记几笔再导出吧', { type: 'error' }); return; }
    downloadFile('进货记录_' + getToday() + '.csv', S.csvPurchases(state), 'text/csv;charset=utf-8');
    toast('进货表格已导出，可以用 Excel 或 WPS 打开');
  }

  function handleImportFile(file) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) { toast('文件太大了，不像是账本备份', { type: 'error' }); return; }
    var reader = new FileReader();
    reader.onload = function () {
      var imported;
      try {
        imported = S.parseBackup(String(reader.result || ''));
      } catch (err) {
        toast((err && err.message) || '这个文件读不出来', { type: 'error', duration: 4500 });
        return;
      }
      var countD = imported.deliveries.length;
      var countDay = Object.keys(imported.daily).length;
      if (countD === 0 && countDay === 0) { toast('这个备份里没有记录', { type: 'error' }); return; }
      openConfirm({
        title: '导入这份备份？',
        icon: 'upload', tone: 'warn',
        text: '备份里有 <b>' + countD + ' 笔送货记录</b>、<b>' + countDay + ' 天收入记录</b>。导入后会<b>覆盖当前账本</b>的内容' + (isDemo ? '，并退出示例预览' : '') + '。',
        confirmText: '导入并覆盖', cancelText: '先不导入',
        onConfirm: function () {
          undoSnapshot = S.cloneState(state);
          imported.onboarded = true;
          imported.lastBackupAt = nowIso();
          imported.updatedAt = nowIso();
          state = imported;
          if (isDemo) { isDemo = false; hideDemoBanner(); }
          realState = state;
          S.saveState(state);
          resetUiAfterDataChange();
          closeSheet(true);
          renderPage();
          window.scrollTo(0, 0);
          toast('备份已导入：' + countD + ' 笔送货、' + countDay + ' 天收入', { actions: [{ label: '撤销', fn: undoLast }] });
        }
      });
    };
    reader.onerror = function () { toast('文件读取失败，请再试一次', { type: 'error' }); };
    reader.readAsText(file, 'utf-8');
  }

  function openClearConfirm() {
    var dc = state.deliveries.length;
    var mc = Object.keys(state.daily).length;
    openConfirm({
      title: '清空全部数据？',
      icon: 'trash', tone: 'warn', danger: true,
      text: '将删除 <b>' + dc + ' 笔送货记录</b> 和 <b>' + mc + ' 天收入记录</b>，店名会保留。' +
        (dc + mc > 0 ? '<b>清空后无法找回。</b>' : '当前账本本来就是空的。'),
      note: dc + mc > 0 ? '建议先点“取消”，到上面导出备份，再回来清空。' : '',
      confirmText: '确认清空', cancelText: '取消',
      onConfirm: function () {
        snapshot();
        state.deliveries = [];
        state.daily = {};
        resetUiAfterDataChange();
        persistAndRender();
        toast('已清空全部数据', { actions: [{ label: '撤销', fn: undoLast }] });
      }
    });
  }

  /* ============================================================
   * 15. 全局事件
   * ============================================================ */

  function onCloudStatus() {
    var el = $('#cloudStatus');
    if (!el || !window.SMCloud) return;
    el.textContent = SMCloud.statusText();
    var box = el.closest('.backup-status');
    if (box) box.className = 'backup-status ' + SMCloud.statusClass();
    var logged = !!SMCloud.getUser();
    var rc = $('[data-action="cloud-reconnect"]');
    if (rc) rc.hidden = logged;
    var grid = $('#cloudGrid');
    if (grid) grid.style.gridTemplateColumns = logged ? '1fr' : '';
  }

  function handleCloudSync() {
    if (currentAccount === 'test') { toast('测试账号不同步云端，数据只保存在本机'); return; }
    var cloud = window.SMCloud;
    if (!cloud || !cloud.isConfigured()) { toast('云端组件未加载', { type: 'error' }); return; }
    if (!cloud.getUser()) {
      toast('正在连接云端…');
      cloud.autoSignIn().then(function (ok) {
        if (!ok) { toast('暂时连不上云端，账本已保存在本机', { type: 'error' }); return; }
        return cloud.syncNow().then(function () { toast('已同步到云端'); });
      });
      return;
    }
    cloud.syncNow().then(function () {
      toast('已同步到云端');
      onCloudStatus();
    }).catch(function (err) {
      toast((err && err.message) || '同步失败', { type: 'error' });
    });
  }

  function handleCloudReconnect() {
    if (currentAccount === 'test') { toast('测试账号不同步云端，数据只保存在本机'); return; }
    var cloud = window.SMCloud;
    if (!cloud || !cloud.isConfigured()) { toast('云端组件未加载', { type: 'error' }); return; }
    toast('正在连接云端…');
    cloud.autoSignIn().then(function (ok) {
      if (ok) { toast('已连上云端，账本会自动保存'); renderPage(); }
      else toast('暂时连不上云端，账本已保存在本机，稍后会自动重试', { type: 'error', duration: 5000 });
    });
  }

  function onClick(e) {
    if (e.target.closest('[data-sheet-backdrop]') || e.target.closest('[data-sheet-close]')) {
      closeSheet();
      return;
    }
    var el = e.target.closest('[data-action]');
    if (!el) return;
    var action = el.getAttribute('data-action');
    switch (action) {
      case 'welcome-start': startReal(); break;
      case 'welcome-demo': enterDemo(); break;
      case 'open-demo': enterDemo(); break;
      case 'demo-exit': exitDemo(); break;
      case 'open-add-menu': openAddMenu(); break;
      case 'add-voice': openVoiceSheet(); break;
      case 'add-income': openIncomeSheet(getToday()); break;
      case 'add-delivery': openDeliverySheet(); break;
      case 'edit-income': openIncomeSheet(el.getAttribute('data-date')); break;
      case 'edit-delivery': openDeliverySheet(el.getAttribute('data-id')); break;
      case 'settle': settleDelivery(el.getAttribute('data-id')); break;
      case 'go-income': navigate('income'); break;
      case 'go-deliveries': navigate('deliveries'); break;
      case 'go-debts': navigate('debts'); break;
      case 'go-more': navigate('more'); break;
      case 'trend-range': {
        ui.trendRange = el.getAttribute('data-range') || '14';
        renderPage();
        break;
      }
      case 'checklist-dismiss': ui.hideChecklist = true; renderPage(); break;
      case 'nudge-dismiss': ui.hideNudge = true; renderPage(); break;
      case 'income-prev': {
        ui.incomeMonth = S.addMonths(ui.incomeMonth, -1);
        renderPage();
        break;
      }
      case 'income-next': {
        var curYm = S.monthOf(getToday());
        if (ui.incomeMonth < curYm) { ui.incomeMonth = S.addMonths(ui.incomeMonth, 1); renderPage(); }
        break;
      }
      case 'income-current': ui.incomeMonth = S.monthOf(getToday()); renderPage(); break;
      case 'delivery-status': {
        ui.deliveryStatus = el.getAttribute('data-status') || 'all';
        ui.deliveryLimit = 30;
        renderPage();
        break;
      }
      case 'delivery-search-clear': {
        ui.deliveryKeyword = '';
        ui.deliveryLimit = 30;
        renderPage();
        var si = $('[data-delivery-search]');
        if (si) { try { si.focus({ preventScroll: true }); } catch (err) {} }
        break;
      }
      case 'delivery-clear-filters': {
        ui.deliveryStatus = 'all';
        ui.deliveryMonth = 'all';
        ui.deliveryKeyword = '';
        ui.deliveryLimit = 30;
        renderPage();
        break;
      }
      case 'delivery-more': ui.deliveryLimit += 30; renderPage(); break;
      case 'toggle-debt': {
        var name = el.getAttribute('data-name');
        ui.debtOpen[name] = !ui.debtOpen[name];
        renderPage();
        break;
      }
      case 'go-customers': navigate('customers'); break;
      case 'go-suppliers': navigate('suppliers'); break;
      case 'switch-account': switchAccount(el.getAttribute('data-account')); break;
      case 'test-reset': resetTestSample(); break;
      case 'scan-mode': {
        var sm = el.getAttribute('data-mode') === 'local' ? 'local' : 'cloud';
        setScanMode(sm);
        renderPage();
        toast(sm === 'local' ? '已切换为：仅本机识别（照片和记账的话都不上传）' : '已切换为：AI 高精度（DeepSeek）');
        break;
      }
      case 'add-customer': openCustomerSheet(); break;
      case 'add-supplier': openSupplierSheet(); break;
      case 'add-purchase': openPurchaseSheet(); break;
      case 'scan-purchase': pendingScanEditId = ''; openScanPicker(); break;
      case 'scan-purchase-from-form':
        pendingScanEditId = el.getAttribute('data-purchase-id') || '';
        closeSheet(true); openScanPicker(); break;
      case 'scan-repick': openScanPicker(); break;
      case 'scan-rotate': rotateScan(); break;
      case 'scan-retry': retryScan(); break;
      case 'scan-apply': applyScanResult(); break;
      case 'open-customer': openCustomerSheet(el.getAttribute('data-id'), el.getAttribute('data-name')); break;
      case 'open-customer-by-name': openCustomerSheet('', el.getAttribute('data-name')); break;
      case 'open-supplier': openSupplierSheet(el.getAttribute('data-id'), el.getAttribute('data-name')); break;
      case 'edit-purchase': openPurchaseSheet(el.getAttribute('data-id')); break;
      case 'pay-purchase': payPurchase(el.getAttribute('data-id')); break;
      case 'pay-all-supplier': payAllSupplier(el.getAttribute('data-name')); break;
      case 'settle-all-customer': settleAllCustomer(el.getAttribute('data-name')); break;
      case 'customer-add-delivery': closeSheet(true); openDeliverySheet(null, el.getAttribute('data-name')); break;
      case 'supplier-add-purchase': closeSheet(true); openPurchaseSheet(null, el.getAttribute('data-name')); break;
      case 'go-customer-deliveries': {
        var nm = el.getAttribute('data-name') || '';
        ui.deliveryKeyword = nm; ui.deliveryStatus = 'all'; ui.deliveryMonth = 'all'; ui.deliveryLimit = 30;
        closeSheet(true);
        navigate('deliveries');
        break;
      }
      case 'supplier-tab': ui.supplierTab = el.getAttribute('data-tab') || 'suppliers'; renderPage(); break;
      case 'supplier-status': ui.supplierStatus = el.getAttribute('data-status') || 'all'; ui.supplierLimit = 30; renderPage(); break;
      case 'supplier-more': ui.supplierLimit = (ui.supplierLimit || 30) + 30; renderPage(); break;
      case 'customer-search-clear': ui.customerKeyword = ''; renderPage(); break;
      case 'supplier-search-clear': ui.supplierKeyword = ''; renderPage(); break;
      case 'csv-purchases': exportCsvPurchases(); break;
      case 'cloud-sync': handleCloudSync(); break;
      case 'cloud-reconnect': handleCloudReconnect(); break;
      case 'backup-export': exportBackup(); break;
      case 'backup-import': {
        var fi = $('#importFile');
        if (fi) { fi.value = ''; fi.click(); }
        break;
      }
      case 'csv-deliveries': exportCsvDeliveries(); break;
      case 'csv-daily': exportCsvDaily(); break;
      case 'clear-all': openClearConfirm(); break;
      default: break;
    }
  }

  function onViewInput(e) {
    var t = e.target;
    if (!t || !t.matches) return;
    if (t.matches('[data-delivery-search]')) {
      ui.deliveryKeyword = t.value;
      ui.deliveryLimit = 30;
      var box = document.getElementById('deliveryResults');
      if (box) box.innerHTML = renderDeliveryResults();
      var clr = document.querySelector('[data-action="delivery-search-clear"]');
      if (clr) clr.hidden = !t.value;
    }
    if (t.matches('[data-customer-search]')) {
      ui.customerKeyword = t.value;
      var cb = document.getElementById('customerList');
      if (cb) cb.innerHTML = customerRowsHTML(filteredCustomers());
      var cc = document.querySelector('[data-action="customer-search-clear"]');
      if (cc) cc.hidden = !t.value;
    }
    if (t.matches('[data-supplier-search]')) {
      ui.supplierKeyword = t.value;
      var sb = document.getElementById('supplierList');
      if (sb) sb.innerHTML = ui.supplierTab === 'purchases' ? purchaseRowsHTML(filteredPurchases()) : supplierRowsHTML(filteredSuppliers());
      var sc = document.querySelector('[data-action="supplier-search-clear"]');
      if (sc) sc.hidden = !t.value;
    }
  }

  function onViewChange(e) {
    var t = e.target;
    if (!t || !t.matches) return;
    if (t.matches('[data-delivery-month]')) {
      ui.deliveryMonth = t.value;
      ui.deliveryLimit = 30;
      renderPage();
    }
  }

  function onSubmit(e) {
    if (e.target && e.target.id === 'shopForm') {
      e.preventDefault();
      var input = $('#shopNameInput');
      if (!input) return;
      var name = input.value.trim().replace(/\s+/g, ' ').slice(0, 12);
      if (!name) { toast('店名不能为空哦', { type: 'error' }); try { input.focus(); } catch (err) {} return; }
      if (name === state.shopName) { toast('店名没有变化'); return; }
      snapshot();
      state.shopName = name;
      persistAndRender();
      // 店名改完立刻同步，不等 1.5 秒防抖，避免刚改完就退出导致云端还是旧名字
      if (currentAccount === 'family' && window.SMCloud && SMCloud.isConfigured() && typeof SMCloud.syncNow === 'function' && SMCloud.getUser && SMCloud.getUser()) {
        SMCloud.syncNow().catch(function () {});
      }
      toast('店名已改成“' + name + '”', { actions: [{ label: '撤销', fn: undoLast }] });
    }
  }

  function onHashChange() {
    var r = currentRoute();
    if (r === route) return;
    route = r;
    closeSheet(true);
    renderPage();
    window.scrollTo(0, 0);
  }

  function onKeyDown(e) {
    if (!sheetOpen) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      closeSheet();
      return;
    }
    if (e.key === 'Tab') {
      var sheet = $('#sheetRoot .sheet');
      if (!sheet) return;
      var focusables = $$('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])', sheet).filter(function (n) {
        return !n.disabled && n.offsetParent !== null;
      });
      if (!focusables.length) return;
      var first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === sheet)) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    }
  }

  /* ============================================================
   * 16. 启动
   * ============================================================ */

  function boot() {
    document.addEventListener('click', onClick);
    var view = $('#view');
    view.addEventListener('input', onViewInput);
    view.addEventListener('change', onViewChange);
    document.addEventListener('submit', onSubmit);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('hashchange', onHashChange);
    var fi = $('#importFile');
    if (fi) {
      fi.addEventListener('change', function (e) {
        var f = e.target.files && e.target.files[0];
        e.target.value = '';
        handleImportFile(f);
      });
    }
    var sf = $('#scanFile');
    if (sf) {
      sf.addEventListener('change', function (e) {
        var f = e.target.files && e.target.files[0];
        e.target.value = '';
        handleScanFile(f);
      });
    }

    currentAccount = readAccountPref();
    S.setStorageKey(currentAccount === 'test' ? TEST_STORAGE_KEY : FAMILY_STORAGE_KEY);
    var saved = currentAccount === 'test' ? loadTestState() : S.loadState();
    if (currentAccount === 'test') showTestBanner(); else hideTestBanner();
    if (saved && saved.onboarded) {
      realState = saved;
      state = saved;
      isDemo = false;
      hideWelcome();
      hideDemoBanner();
      route = currentRoute();
      if (!location.hash) { try { history.replaceState(null, '', '#/home'); } catch (e) {} }
      renderPage();
    } else if (currentAccount === 'test') {
      // 测试账号第一次使用：直接进入空白的“测试超市”，不用看欢迎页
      var testInit = S.emptyState(nowIso());
      testInit.onboarded = true;
      testInit.shopName = '测试超市';
      S.saveState(testInit);
      realState = testInit;
      state = testInit;
      isDemo = false;
      hideWelcome();
      hideDemoBanner();
      route = currentRoute();
      if (!location.hash) { try { history.replaceState(null, '', '#/home'); } catch (e) {} }
      renderPage();
    } else {
      realState = saved || null;
      state = saved || S.emptyState(nowIso());
      isDemo = false;
      route = currentRoute();
      renderPage();
      showWelcome();
    }

    if (window.SMCloud && SMCloud.isConfigured()) {
      SMCloud.init({
        getState: function () {
          return isDemo ? (realState || S.emptyState(nowIso())) : state;
        },
        setState: function (next) {
          if (currentAccount !== 'family') return; // 测试账号不同步云端，忽略云端回调
          realState = next;
          S.saveState(realState);
          // 正在看示例账本时只更新本机账本，不打断预览；退出示例后自然看到云端内容
          if (isDemo) return;
          state = next;
          hideWelcome();
          hideDemoBanner();
          resetUiAfterDataChange();
          renderPage();
        },
        onStatus: onCloudStatus
      });
      // 上次停在测试账号：启动时就暂停云端同步，保证测试数据不会上传
      if (currentAccount === 'test' && typeof SMCloud.suspend === 'function') SMCloud.suspend();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
