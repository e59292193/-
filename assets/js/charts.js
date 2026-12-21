/*!
 * 我家超市账本 · 图表层（基于本地 ECharts）
 * 图表统一在这里配置颜色、字号、提示框与圆角，页面脚本只负责传数据。
 */
(function (global) {
  'use strict';

  var S = global.SMStore;
  var registry = [];

  var FONT = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", sans-serif';
  var NUM_FONT = '"Bahnschrift", "DIN Alternate", "Segoe UI", "PingFang SC", sans-serif';

  var COLORS = {
    store: '#F26B38',
    other: '#E6B24A',
    received: '#1E9E6A',
    storeSoft: '#F5BE9F',
    grid: '#EFE8DC',
    axis: '#857A6E',
    ink: '#2B241E',
    track: '#F5EFE6'
  };

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function initChart(id) {
    var el = document.getElementById(id);
    if (!el || !global.echarts) return null;
    var inst = global.echarts.getInstanceByDom(el);
    if (!inst || inst.isDisposed()) {
      inst = global.echarts.init(el, null, { renderer: 'canvas' });
    }
    registry.push(inst);
    return inst;
  }

  function disposeAll() {
    for (var i = 0; i < registry.length; i++) {
      try {
        if (registry[i] && !registry[i].isDisposed()) registry[i].dispose();
      } catch (e) { /* 忽略重复销毁 */ }
    }
    registry = [];
  }

  var resizeTimer = null;
  if (typeof global.addEventListener === 'function') {
    global.addEventListener('resize', function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () {
        for (var i = 0; i < registry.length; i++) {
          try {
            if (registry[i] && !registry[i].isDisposed()) registry[i].resize();
          } catch (e) { /* 忽略 */ }
        }
      }, 120);
    });
  }

  /* ------------------------- 提示框小积木 ------------------------- */

  function tipRow(color, label, value, opts) {
    opts = opts || {};
    return '<div style="display:flex;align-items:center;gap:8px;margin-top:6px;font-size:13px;line-height:1.4;' + (opts.bold ? 'font-weight:700;' : '') + '">' +
      '<span style="width:8px;height:8px;border-radius:50%;background:' + color + ';flex:none;' + (opts.total ? 'opacity:0;' : '') + '"></span>' +
      '<span style="' + (opts.bold ? 'color:#fff;' : 'color:rgba(255,255,255,.78);') + '">' + label + '</span>' +
      '<span style="margin-left:auto;padding-left:18px;font-family:' + NUM_FONT.replace(/"/g, "'") + ';font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap;">' + value + '</span>' +
      '</div>';
  }

  function tipDivider() {
    return '<div style="height:1px;background:rgba(255,255,255,.14);margin:8px 0 2px;"></div>';
  }

  function tipTitle(text) {
    return '<div style="font-size:14px;font-weight:700;margin-bottom:1px;white-space:nowrap;">' + text + '</div>';
  }

  function baseTooltip(trigger) {
    return {
      trigger: trigger || 'axis',
      confine: true,
      backgroundColor: '#2B241E',
      borderWidth: 0,
      padding: [11, 14],
      textStyle: { color: '#fff', fontSize: 13, fontFamily: FONT },
      extraCssText: 'border-radius:14px;box-shadow:0 14px 34px -12px rgba(20,12,4,.5);',
      axisPointer: { type: 'shadow', shadowStyle: { color: 'rgba(232,99,42,.07)' } }
    };
  }

  /* ------------------------- 坐标轴小积木 ------------------------- */

  function valueAxis() {
    return {
      type: 'value',
      splitNumber: 3,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: COLORS.axis,
        fontSize: 12,
        fontFamily: NUM_FONT,
        margin: 10,
        formatter: function (v) { return S.fmtCompact(v); }
      },
      splitLine: { lineStyle: { color: COLORS.grid, type: 'dashed' } }
    };
  }

  function categoryAxis(labels, interval) {
    return {
      type: 'category',
      data: labels,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: COLORS.axis,
        fontSize: 12,
        fontWeight: 600,
        fontFamily: NUM_FONT,
        margin: 12,
        interval: interval == null ? 0 : interval,
        hideOverlap: true
      }
    };
  }

  /** 堆叠柱子的圆角：只有最上面一段圆上边，最下面一段圆下边 */
  function roundedStackData(values, presentCount) {
    var first = -1, last = -1, i;
    for (i = 0; i < values.length; i++) {
      if (values[i] > 0) {
        if (first === -1) first = i;
        last = i;
      }
    }
    return values.map(function (v, idx) {
      if (!(v > 0)) return 0;
      var r = 7;
      var radius;
      if (first === last) radius = [r, r, r, r];
      else if (idx === last) radius = [r, r, 0, 0];
      else if (idx === first) radius = [0, 0, r, r];
      else radius = 0;
      return { value: v, itemStyle: { borderRadius: radius } };
    });
  }

  function stackSeries(series, barWidth) {
    var dataStore = [], dataOther = [], dataReceived = [];
    series.forEach(function (d) {
      var vals = [d.store || 0, d.other || 0, d.received || 0];
      var parts = roundedStackData(vals, 3);
      dataStore.push(parts[0]);
      dataOther.push(parts[1]);
      dataReceived.push(parts[2]);
    });
    return [
      {
        name: '门店收入', type: 'bar', stack: 'income', barWidth: barWidth, data: dataStore,
        itemStyle: { color: COLORS.store },
        emphasis: { itemStyle: { shadowBlur: 10, shadowColor: 'rgba(180,80,20,.35)' } }
      },
      {
        name: '其他收入', type: 'bar', stack: 'income', barWidth: barWidth, data: dataOther,
        itemStyle: { color: COLORS.other },
        emphasis: { itemStyle: { shadowBlur: 10, shadowColor: 'rgba(160,110,20,.35)' } }
      },
      {
        name: '外送收款', type: 'bar', stack: 'income', barWidth: barWidth, data: dataReceived,
        itemStyle: { color: COLORS.received },
        emphasis: { itemStyle: { shadowBlur: 10, shadowColor: 'rgba(20,110,70,.35)' } }
      }
    ];
  }

  /* ------------------------- 1. 日收入堆叠柱（总览） ------------------------- */

  function dailyTrend(id, series) {
    var inst = initChart(id);
    if (!inst) return null;
    var n = series.length;
    var labels = series.map(function (d) {
      var p = d.date.split('-');
      return Number(p[1]) + '/' + Number(p[2]);
    });
    var interval;
    if (n <= 8) interval = 0;
    else if (n <= 16) interval = function (index) { return (n - 1 - index) % 2 === 0; };
    else interval = function (index) { return (n - 1 - index) % 5 === 0; };
    var barWidth = n <= 8 ? '36%' : (n <= 16 ? '54%' : '62%');

    inst.setOption({
      animationDuration: 650,
      animationEasing: 'cubicOut',
      grid: { left: 4, right: 8, top: 18, bottom: 2, containLabel: true },
      tooltip: Object.assign(baseTooltip('axis'), {
        formatter: function (params) {
          var d = series[params[0].dataIndex];
          if (!d) return '';
          var html = tipTitle(S.dateCN(d.date) + ' ' + S.weekdayCN(d.date));
          var any = false;
          if (d.store > 0) { html += tipRow(COLORS.store, '门店收入', S.fmtMoney(d.store)); any = true; }
          if (d.other > 0) { html += tipRow(COLORS.other, '其他收入', S.fmtMoney(d.other)); any = true; }
          if (d.received > 0) { html += tipRow(COLORS.received, '外送收款', S.fmtMoney(d.received)); any = true; }
          if (!any) return html + '<div style="margin-top:6px;font-size:13px;color:rgba(255,255,255,.7);">当天没有记录</div>';
          return html + tipDivider() + tipRow('transparent', '合计', S.fmtMoney(d.total), { bold: true, total: true });
        }
      }),
      xAxis: categoryAxis(labels, interval),
      yAxis: valueAxis(),
      series: stackSeries(series, barWidth)
    }, true);
    return inst;
  }

  /* ------------------------- 2. 近 6 个月总收入（总览） ------------------------- */

  function monthlyTrend(id, series) {
    var inst = initChart(id);
    if (!inst) return null;
    var labels = series.map(function (m) { return m.label; });
    var data = series.map(function (m, i) {
      var isLast = i === series.length - 1;
      return {
        value: m.total,
        itemStyle: {
          color: isLast
            ? new global.echarts.graphic.LinearGradient(0, 0, 0, 1, [
                { offset: 0, color: '#F58946' }, { offset: 1, color: '#E45D24' }
              ])
            : '#F4BE9F',
          borderRadius: [9, 9, 0, 0]
        }
      };
    });

    inst.setOption({
      animationDuration: 650,
      animationEasing: 'cubicOut',
      grid: { left: 4, right: 8, top: 32, bottom: 2, containLabel: true },
      tooltip: Object.assign(baseTooltip('axis'), {
        formatter: function (params) {
          var m = series[params[0].dataIndex];
          if (!m) return '';
          var html = tipTitle(S.monthCN(m.ym) + ' · 总收入');
          if (m.store > 0) html += tipRow(COLORS.store, '门店收入', S.fmtMoney(m.store));
          if (m.other > 0) html += tipRow(COLORS.other, '其他收入', S.fmtMoney(m.other));
          if (m.received > 0) html += tipRow(COLORS.received, '外送收款', S.fmtMoney(m.received));
          return html + tipDivider() + tipRow('transparent', '合计', S.fmtMoney(m.total), { bold: true, total: true });
        }
      }),
      xAxis: categoryAxis(labels, 0),
      yAxis: valueAxis(),
      series: [{
        name: '月总收入',
        type: 'bar',
        barWidth: '42%',
        data: data,
        label: {
          show: true,
          position: 'top',
          distance: 6,
          color: '#5C5248',
          fontSize: 11.5,
          fontWeight: 700,
          fontFamily: NUM_FONT,
          formatter: function (p) { return p.value > 0 ? '¥' + S.fmtCompact(p.value) : ''; }
        },
        emphasis: { itemStyle: { shadowBlur: 12, shadowColor: 'rgba(180,80,20,.3)' } }
      }]
    }, true);
    return inst;
  }

  /* ------------------------- 3. 收入构成环形图（总览） ------------------------- */

  function donut(id, comp) {
    var inst = initChart(id);
    if (!inst) return null;
    var items = [
      { name: '门店收入', value: comp.store || 0, itemStyle: { color: COLORS.store } },
      { name: '外送收款', value: comp.received || 0, itemStyle: { color: COLORS.received } },
      { name: '其他收入', value: comp.other || 0, itemStyle: { color: COLORS.other } }
    ].filter(function (x) { return x.value > 0; });

    inst.setOption({
      animationDuration: 700,
      animationEasing: 'cubicOut',
      tooltip: Object.assign(baseTooltip('item'), {
        formatter: function (p) {
          return tipTitle(esc(p.name)) + tipRow(p.color, '金额', S.fmtMoney(p.value)) +
            tipRow('transparent', '占比', p.percent.toFixed(1) + '%', { total: true });
        }
      }),
      series: [{
        type: 'pie',
        radius: ['64%', '90%'],
        center: ['50%', '50%'],
        padAngle: items.length > 1 ? 2 : 0,
        startAngle: 100,
        minAngle: 4,
        avoidLabelOverlap: false,
        label: { show: false },
        labelLine: { show: false },
        itemStyle: { borderRadius: 6 },
        emphasis: {
          scale: true,
          scaleSize: 5,
          itemStyle: { shadowBlur: 16, shadowColor: 'rgba(70,40,10,.22)' }
        },
        data: items
      }]
    }, true);
    return inst;
  }

  /* ------------------------- 4. 本月每天的柱状图（每日收入页） ------------------------- */

  function monthDays(id, days, series, opts) {
    var inst = initChart(id);
    if (!inst) return null;
    opts = opts || {};
    var labels = series.map(function (d, i) { return String(i + 1); });
    var interval = days >= 30 ? 2 : 1;
    var barWidth = days >= 30 ? '58%' : '50%';
    var stacks = stackSeries(series, barWidth);

    if (opts.avg > 0) {
      stacks[2].markLine = {
        silent: true,
        symbol: 'none',
        animation: false,
        lineStyle: { color: '#B9A995', type: 'dashed', width: 1.3 },
        label: {
          show: true,
          position: 'insideEndTop',
          color: '#857A6E',
          fontSize: 11.5,
          fontWeight: 700,
          fontFamily: NUM_FONT,
          backgroundColor: 'rgba(255, 253, 249, .88)',
          padding: [2, 6],
          borderRadius: 6,
          formatter: '日均 ¥' + S.fmtCompact(opts.avg)
        },
        data: [{ yAxis: opts.avg }]
      };
      stacks[2].z = 5;
    }

    inst.setOption({
      animationDuration: 650,
      animationEasing: 'cubicOut',
      grid: { left: 4, right: 8, top: 28, bottom: 2, containLabel: true },
      tooltip: Object.assign(baseTooltip('axis'), {
        formatter: function (params) {
          var d = series[params[0].dataIndex];
          if (!d) return '';
          var html = tipTitle(S.dateCN(d.date) + ' ' + S.weekdayCN(d.date));
          var any = false;
          if (d.store > 0) { html += tipRow(COLORS.store, '门店收入', S.fmtMoney(d.store)); any = true; }
          if (d.other > 0) { html += tipRow(COLORS.other, '其他收入', S.fmtMoney(d.other)); any = true; }
          if (d.received > 0) { html += tipRow(COLORS.received, '外送收款', S.fmtMoney(d.received)); any = true; }
          if (!any) return html + '<div style="margin-top:6px;font-size:13px;color:rgba(255,255,255,.7);">当天还没有记录，点一下柱子可以记账</div>';
          return html + tipDivider() + tipRow('transparent', '合计', S.fmtMoney(d.total), { bold: true, total: true });
        }
      }),
      xAxis: categoryAxis(labels, interval),
      yAxis: valueAxis(),
      series: stacks
    }, true);

    inst.off('click');
    inst.on('click', function (params) {
      var d = series[params.dataIndex];
      if (d && typeof opts.onClick === 'function') opts.onClick(d.date);
    });
    return inst;
  }

  /* ------------------------- 5. 客户欠款排行（欠款页） ------------------------- */

  function debtRanking(id, list) {
    var inst = initChart(id);
    if (!inst) return null;
    var top = list.slice(0, 6);
    var names = top.map(function (c) { return c.customer; });
    var values = top.map(function (c) { return c.amount; });

    inst.setOption({
      animationDuration: 700,
      animationEasing: 'cubicOut',
      grid: { left: 2, right: 16, top: 4, bottom: 2, containLabel: true },
      tooltip: Object.assign(baseTooltip('item'), {
        formatter: function (p) {
          var c = top[p.dataIndex];
          if (!c) return '';
          return tipTitle(esc(c.customer)) +
            tipRow(COLORS.store, '欠款金额', S.fmtMoney(c.amount)) +
            tipRow('transparent', '未结清', c.count + ' 笔', { total: true }) +
            tipRow('transparent', '最早一笔', S.dateCN(c.oldestDate) + '（' + (c.ageDays > 0 ? '已欠 ' + c.ageDays + ' 天' : '今天送的') + '）', { total: true });
        }
      }),
      xAxis: { type: 'value', show: false },
      yAxis: {
        type: 'category',
        inverse: true,
        data: names,
        axisLine: { show: false },
        axisTick: { show: false },
        axisLabel: {
          color: '#4F463D',
          fontSize: 13,
          fontWeight: 700,
          margin: 10,
          width: 112,
          overflow: 'truncate'
        }
      },
      series: [{
        type: 'bar',
        barWidth: 18,
        data: values,
        showBackground: true,
        backgroundStyle: { color: COLORS.track, borderRadius: 9 },
        itemStyle: {
          borderRadius: [0, 9, 9, 0],
          color: new global.echarts.graphic.LinearGradient(0, 0, 1, 0, [
            { offset: 0, color: '#F7A36F' }, { offset: 1, color: '#E8632A' }
          ])
        },
        label: {
          show: true,
          position: 'right',
          distance: 8,
          color: COLORS.ink,
          fontSize: 12.5,
          fontWeight: 700,
          fontFamily: NUM_FONT,
          formatter: function (p) { return '¥' + S.fmtCompact(p.value); }
        }
      }]
    }, true);
    return inst;
  }

  global.SMCharts = {
    COLORS: COLORS,
    disposeAll: disposeAll,
    dailyTrend: dailyTrend,
    monthlyTrend: monthlyTrend,
    donut: donut,
    monthDays: monthDays,
    debtRanking: debtRanking
  };
})(window);
