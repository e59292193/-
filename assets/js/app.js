/*!
 * 我家超市账本 · 页面与交互
 * 纯原生 JS，无需构建；数据保存在浏览器 localStorage，示例模式只在内存中。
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

  var ROUTES = ['home', 'income', 'deliveries', 'debts', 'more'];

  var realState = null;   // 真正保存在本机的账本
  var state = null;       // 当前展示的账本（示例模式下是内存副本）
  var isDemo = false;
  var route = 'home';
  var sheetOpen = false;
  var sheetLastFocus = null;
  var undoSnapshot = null;
  var toastTimer = null;

  var ui = {
    incomeMonth: S.monthOf(getToday()),
    trendRange: '14',
    deliveryStatus: 'all',
    deliveryMonth: 'all',
    deliveryKeyword: '',
    deliveryLimit: 30,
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
        if (info.store > 0) subParts.push('门店 ' + S.fmtMoneyShort(info.store));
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
        '<li><span class="tip-n">1</span><span><b>门店收入</b>：柜台卖货一共收了多少钱，每天只记一条。</span></li>' +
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
              '<span class="name">' + esc(d.customer) + '</span>' +
              '<span class="date">' + S.dateCN(d.settleDate) + '结清</span>' +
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
      '<div class="debt-items"><div class="debt-items-inner"><div class="debt-items-pad">' + itemsHtml + '</div></div></div>' +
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
      '<div class="page-head"><div><h1 class="page-title">欠款汇总</h1><p class="page-sub">点开客户，收到一笔就点一笔“已收款”</p></div></div>' +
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

    var backupCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">数据备份</h3><p class="card-desc">换手机、清理浏览器之前，一定要先导出备份</p></div></div>' +
      '<div class="backup-status ' + backupCls + '">' + icon(backupIco) + '<span>' + backupText + '</span></div>' +
      '<div class="backup-grid">' +
        '<button type="button" class="backup-btn" data-action="backup-export"><span class="backup-btn-ico">' + icon('download') + '</span><span class="backup-btn-text"><b>导出备份</b><small>推荐 · 换手机用</small></span></button>' +
        '<button type="button" class="backup-btn" data-action="backup-import"><span class="backup-btn-ico green">' + icon('upload') + '</span><span class="backup-btn-text"><b>导入备份</b><small>从文件恢复账本</small></span></button>' +
        '<button type="button" class="backup-btn" data-action="csv-deliveries"><span class="backup-btn-ico blue">' + icon('table') + '</span><span class="backup-btn-text"><b>导出送货表格</b><small>Excel 可打开</small></span></button>' +
        '<button type="button" class="backup-btn" data-action="csv-daily"><span class="backup-btn-ico gold">' + icon('table') + '</span><span class="backup-btn-text"><b>导出收入表格</b><small>Excel 可打开</small></span></button>' +
      '</div>' +
      '<p class="backup-note"><b>为什么要导出？</b> 账本只保存在这台设备的浏览器里，不会上传到网上。清理浏览器数据、换手机或换电脑前，先点“导出备份”把文件存到微信收藏或电脑；到新设备打开本网页，点“导入备份”就能恢复。</p>' +
    '</section>';

    var helpCard = '<section class="card">' +
      '<div class="card-head"><div><h3 class="card-title">使用帮助</h3><p class="card-desc">点问题就能展开看答案</p></div></div>' +
      '<div class="help-list">' +
        '<details class="faq" open><summary><span class="q">问</span>怎么记每天的营业收入？' + icon('chev-down') + '</summary><div class="faq-body">点底部中间的“＋ 记一笔”或首页的“记今日收入”，填<b>门店收入</b>（柜台卖货一共收了多少钱），其他收入和备注选填，保存即可。一天只记一条，记错了在“每日收入”列表里点那一天就能改。</div></details>' +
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
      '<div class="page-head"><div><h1 class="page-title">更多设置</h1><p class="page-sub">店名、备份和使用帮助都在这里</p></div></div>' +
      '<div class="more-grid">' +
        '<div class="more-col">' + shopCard + backupCard + '</div>' +
        '<div class="more-col">' + helpCard + dangerCard + '</div>' +
      '</div>' +
      '<p class="about-line">我家超市账本 · 数据只保存在本机 · 不用联网也能记 · v1.0' +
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
    var existing = S.getDaily(state, t);
    function opt(type, color, ico, title, desc) {
      return '<button type="button" class="add-option" data-add="' + type + '">' +
        '<span class="add-ico ' + color + '">' + icon(ico) + '</span>' +
        '<span class="add-text"><b>' + title + '</b><small>' + desc + '</small></span>' +
        icon('chev-right') +
      '</button>';
    }
    var body = '<div class="add-menu">' +
      opt('income', 'orange', 'wallet', existing ? '改今天的收入' : '记今天收入', '门店卖了多少钱，半分钟记好') +
      opt('delivery', 'blue', 'truck', '记一笔送货', '送出去的货，没给钱就选“未结清”') +
      (debt.total > 0 ? opt('collect', 'green', 'coins', '收一笔欠款', debt.customers + ' 位客户还欠 ' + S.fmtMoney(debt.total)) : '') +
    '</div>';
    openSheet({
      title: '记一笔', sub: '今天要记什么？', body: body,
      onMount: function (sheet) {
        $$('[data-add]', sheet).forEach(function (btn) {
          btn.addEventListener('click', function () {
            var type = btn.getAttribute('data-add');
            closeSheet(true);
            if (type === 'income') openIncomeSheet(t);
            else if (type === 'delivery') openDeliverySheet();
            else {
              navigate('debts');
              toast('点开欠款的客户，再点那笔的“已收款”就行');
            }
          });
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
        '<div class="field-label"><span>门店收入</span><small>柜台卖货一共收了多少钱</small></div>' +
        '<div class="amount-box"><span class="cur">¥</span><input type="text" name="store" id="incomeStore" inputmode="decimal" autocomplete="off" placeholder="0" value="' + esc(rec0 && rec0.store ? S.fmtInput(rec0.store) : '') + '" aria-label="门店收入" data-autofocus></div>' +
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
        var storeInput = $('#incomeStore', sheet);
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
          storeInput.value = rec && rec.store ? S.fmtInput(rec.store) : '';
          otherInput.value = rec && rec.other ? S.fmtInput(rec.other) : '';
          noteInput.value = rec && rec.note ? rec.note : '';
        }

        function clearErr() { errEl.hidden = true; errEl.textContent = ''; }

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

        $$('[data-quick-date]', sheet).forEach(function (b) {
          b.addEventListener('click', function () {
            dateInput.value = b.getAttribute('data-quick-date');
            handleDateChange();
          });
        });
        dateInput.addEventListener('change', handleDateChange);
        [storeInput, otherInput, noteInput].forEach(function (inp) {
          inp.addEventListener('input', function () { clearErr(); });
        });

        form.addEventListener('submit', function (e) {
          e.preventDefault();
          var dv = dateInput.value;
          if (!S.isValidYMD(dv)) { showErr('请先选好日期'); return; }
          var storeRaw = storeInput.value.trim();
          var otherRaw = otherInput.value.trim();
          var store = storeRaw === '' ? 0 : S.parseAmount(storeRaw);
          if (isNaN(store)) { showErr('门店收入的金额没看懂，请只填数字，比如 1280 或 1280.5', storeInput); return; }
          var other = otherRaw === '' ? 0 : S.parseAmount(otherRaw);
          if (isNaN(other)) { showErr('其他收入的金额没看懂，请只填数字', otherInput); return; }
          if (store + other <= 0) { showErr('请先填写门店收入（没有其他收入的话不用填）', storeInput); return; }
          if (store + other > 99999999) { showErr('金额太大了，请检查一下是不是多输了几个 0', storeInput); return; }

          snapshot();
          if (editingDate && editingDate !== dv) delete state.daily[editingDate];
          state.daily[dv] = {
            store: S.round2(store),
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

  function openDeliverySheet(id) {
    var t = getToday();
    var editing = id ? findDelivery(id) : null;
    var suggestions = S.customerSuggestions(state, 8);
    var wasSettled = editing ? editing.settled : false;
    var initSettledDate = editing && editing.settled && editing.settleDate ? editing.settleDate : t;

    var body = '<form id="deliveryForm" novalidate autocomplete="off">' +
      '<div class="field">' +
        '<div class="field-label"><span>送给谁</span>' + (suggestions.length ? '<small>点名字可直接填</small>' : '') + '</div>' +
        '<input type="text" class="input" id="delCustomer" maxlength="20" autocomplete="off" placeholder="客户名字，比如：李记饭店" value="' + esc(editing ? editing.customer : '') + '" data-autofocus list="customerDatalist">' +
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

    var saved = S.loadState();
    if (saved && saved.onboarded) {
      realState = saved;
      state = saved;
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
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
