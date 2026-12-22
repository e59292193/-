/* 我家超市账本 · 一句话记账（本机解析）
 * 把一句口语 / 文字拆成账本记录：每日收入、送货、进货、收欠款。
 * 纯本机、不联网、不上传；复杂说法再由云端 AI（text-entry 云函数）兜底。
 * 运行：node tests/entry.test.js
 */
(function (root) {
  'use strict';

  var CN_DIGIT = { '零': 0, '〇': 0, '一': 1, '二': 2, '两': 2, '三': 3, '四': 4, '五': 5, '六': 6, '七': 7, '八': 8, '九': 9 };
  var CN_UNIT = { '十': 10, '百': 100, '千': 1000, '万': 10000 };
  var CN_RUN = /[零〇一二两三四五六七八九十百千万]+/g;
  var MONEY_AFTER = /^(?:块钱|元钱|块|元|毛|角|钱)/;
  var CN_PREV = /(?:卖|一共|总共|共|营业额|营收|收入|进账|流水|现金|现钱|微信|支付宝|收了?|送了?|进了?|还了?|还|欠|付了?|给了?|拿货|进货|货款|结清|结了|转了?|每天|一天)[^零〇一二两三四五六七八九十百千万]{0,4}$/;
  var CN_SKIP = /^(?:一起|一些|一点|一直|一定|一般|一样|一下|万一|千万|十分|百分|几个|两天|二手|一早|一晚|一会|万万|一一)$/;
  var NOT_MONEY_AFTER = /^(?:[袋箱桶斤件个瓶包盒提条只棵把听罐支张台人天次点月日号年岁折倍成楼层路升克吨亩批窝群]|[几余来])/;
  var NAME_BLACKLIST = /^(?:今天|昨天|前天|刚才|刚刚|一共|总共|我们|你们|他们|店里|门店|超市|我|你|您|他|她|这|那|它|点|些|货|东西|钱|块|元|都|全|先|又|再|就|已经|已|把|将|别人|人家|他们|她们|咱们)$/;

  function pad2(n) { return n < 10 ? '0' + n : String(n); }
  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function todayLocal() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  }
  function isValidYMD(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return false;
    var dt = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3];
  }
  function makeYMD(y, m, d) {
    if (!(y >= 2000 && y <= 2099 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return '';
    var dt = new Date(Date.UTC(y, m - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return '';
    return y + '-' + pad2(m) + '-' + pad2(d);
  }
  function addDays(ymd, n) {
    var y = +ymd.slice(0, 4), m = +ymd.slice(5, 7), d = +ymd.slice(8, 10);
    var dt = new Date(Date.UTC(y, m - 1, d + n));
    return dt.getUTCFullYear() + '-' + pad2(dt.getUTCMonth() + 1) + '-' + pad2(dt.getUTCDate());
  }

  /* ------------------------------------------------------------
   * 一、文字归一化：全角转半角、中文数字转阿拉伯数字、补标点
   * ------------------------------------------------------------ */

  function toHalf(s) {
    return s.replace(/[\uFF01-\uFF5E]/g, function (c) {
      return String.fromCharCode(c.charCodeAt(0) - 0xFEE0);
    }).replace(/\u3000/g, ' ');
  }

  /** 解析中文整数：两千八百六十 → 2860，三千二 → 3200，一万二 → 12000，一百零五 → 105 */
  function parseCnNumber(str) {
    var total = 0, section = 0, number = 0, lastUnit = 0, zeroPending = false, literal = false, any = false;
    for (var i = 0; i < str.length; i++) {
      var ch = str.charAt(i);
      if (Object.prototype.hasOwnProperty.call(CN_DIGIT, ch)) {
        var d = CN_DIGIT[ch];
        if (d === 0) { zeroPending = true; continue; }
        number = d;
        any = true;
        literal = zeroPending;
        zeroPending = false;
      } else if (Object.prototype.hasOwnProperty.call(CN_UNIT, ch)) {
        var unit = CN_UNIT[ch];
        if (unit === 10000) {
          section = (section + number) * unit;
          total += section;
          section = 0;
          number = 0;
          lastUnit = unit;
        } else {
          if (number === 0 && unit === 10 && lastUnit === 0 && section === 0) number = 1;
          section += number * unit;
          number = 0;
          lastUnit = unit;
        }
        zeroPending = false;
        literal = false;
        any = true;
      }
    }
    if (!any) return NaN;
    if (number > 0 && !literal && lastUnit >= 10) total += section + number * (lastUnit / 10);
    else total += section + number;
    return total;
  }

  function cnMoneyToDigits(s) {
    return s.replace(CN_RUN, function (run, offset, whole) {
      var after = whole.slice(offset + run.length, offset + run.length + 4);
      var before = whole.slice(Math.max(0, offset - 9), offset);
      var strongAfter = MONEY_AFTER.test(after);
      if (/^(?:几|多|余|来)/.test(after)) return run;
      if (run.length === 1) {
        if (!strongAfter) return run;
        var v1 = parseCnNumber(run);
        return isNaN(v1) ? run : String(v1);
      }
      if (!strongAfter && !CN_PREV.test(before)) return run;
      var v = parseCnNumber(run);
      return isNaN(v) ? run : String(v);
    });
  }

  function normalizeText(input) {
    var s = toHalf(String(input == null ? '' : input));
    s = s.replace(/[；;、\r\n\t]+/g, '，').replace(/[。！!？?]+/g, '，');
    s = s.replace(/\s+/g, ' ');
    // 千分位逗号：2,860 → 2860
    for (var k = 0; k < 3; k++) s = s.replace(/(\d),(?=\d{3}(?:\D|$))/g, '$1');
    // 中文数字（仅像金额的）
    s = cnMoneyToDigits(s);
    // 「2块5」「两块五」→ 2.5
    s = s.replace(/(\d+)(?:块|元)([一二两三四五六七八九\d])(?:毛|角)?(?!\d)/g, function (m, a, b) {
      var d = Object.prototype.hasOwnProperty.call(CN_DIGIT, b) ? CN_DIGIT[b] : Number(b);
      if (isNaN(d) || d > 9) return m;
      return String(Number(a) + d / 10);
    });
    // 「2千8」「1万2」→ 2800 / 12000
    s = s.replace(/(\d+(?:\.\d+)?)(万|千|百)(\d)(?![\d万千百])/g, function (m, a, u, d) {
      var mult = u === '万' ? 10000 : (u === '千' ? 1000 : 100);
      return String(Math.round(parseFloat(a) * mult + Number(d) * mult / 10));
    });
    // 「1万2千」「1万2千3百」→ 12000 / 12300
    s = s.replace(/(\d+(?:\.\d+)?[万千百])+/g, function (m) {
      var re = /(\d+(?:\.\d+)?)(万|千|百)/g, mm, sum = 0;
      while ((mm = re.exec(m))) sum += parseFloat(mm[1]) * (mm[2] === '万' ? 10000 : mm[2] === '千' ? 1000 : 100);
      return String(Math.round(sum * 100) / 100);
    });
    // 没标点连写：「卖了2860微信1800」「送了320给老李送了150」中间补逗号
    s = s.replace(/(\d)\s*(?:块钱|元钱|块|元|钱)?\s*(?=(?:微信|支付宝|现金|现钱|现钞|其他收入|其它收入))/g, '$1，');
    s = s.replace(/(\d)\s*(?:块钱|元钱|块|元|钱)?\s*(?=(?:给[\u4e00-\u9fa5A-Za-z·]{0,8}?(?:送了|送|送去|送过去)|送(?:了|货|给|到)|从[\u4e00-\u9fa5A-Za-z·]{1,8}?(?:进了|进|拿了|进货)|进了|进货|还了|还清|卖了|卖货))/g, '$1，');
    // 「和 / 还有 / 然后」连接的同类分句
    s = s.replace(/(?:然后|还有|另外|再就是|以及)(?=(?:给|送|进|还|微信|支付宝|现金|从))/g, '，');
    return s;
  }

  /* ------------------------------------------------------------
   * 二、日期
   * ------------------------------------------------------------ */

  function extractDate(text, today) {
    var out = text, date = '';
    var m = /(\d{4})\s*[-\/年]\s*(\d{1,2})\s*[-\/月]\s*(\d{1,2})\s*[日号]?/.exec(out);
    if (m) {
      var ymd = makeYMD(+m[1], +m[2], +m[3]);
      if (ymd && ymd <= today) { date = ymd; out = out.replace(m[0], ' '); }
    }
    if (!date) {
      m = /(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/.exec(out);
      if (m) {
        var ty = +today.slice(0, 4);
        var ymd2 = makeYMD(ty, +m[1], +m[2]);
        if (ymd2 && ymd2 > today) ymd2 = makeYMD(ty - 1, +m[1], +m[2]);
        if (ymd2 && ymd2 <= today) { date = ymd2; out = out.replace(m[0], ' '); }
      }
    }
    if (!date) {
      m = /(?:^|[^\d])(\d{1,2})\s*[日号](?![\d楼线门机票价店])/.exec(out);
      if (m) {
        var d = +m[1];
        var ty2 = +today.slice(0, 4), tm = +today.slice(5, 7);
        var ymd3 = makeYMD(ty2, tm, d);
        if (ymd3 && ymd3 > today) {
          var pm = tm - 1, py = ty2;
          if (pm < 1) { pm = 12; py -= 1; }
          ymd3 = makeYMD(py, pm, d);
        }
        if (ymd3) {
          date = ymd3;
          out = out.replace(/(^|[^\d])(\d{1,2})\s*[日号]/, function (mm, p1) { return p1 + ' '; });
        }
      }
    }
    if (!date) {
      var rel = [['大前天', -3], ['前天', -2], ['昨天', -1], ['昨日', -1], ['昨晚', -1], ['昨儿', -1],
        ['今天', 0], ['今日', 0], ['今晚', 0], ['今儿', 0], ['今早', 0], ['当天', 0]];
      for (var r = 0; r < rel.length; r++) {
        if (out.indexOf(rel[r][0]) >= 0) {
          date = addDays(today, rel[r][1]);
          out = out.slice(0, out.indexOf(rel[r][0])) + ' ' + out.slice(out.indexOf(rel[r][0]) + rel[r][0].length);
          break;
        }
      }
    }
    return { date: date, text: out };
  }

  /* ------------------------------------------------------------
   * 三、金额
   * ------------------------------------------------------------ */

  /** 找出分句里的金额候选（排除日期、时间、数量单位） */
  function findNumbers(c) {
    var out = [];
    var re = /(\d+(?:\.\d+)?)(万|千|百)?/g, m;
    while ((m = re.exec(c))) {
      var value = parseFloat(m[1]) * (m[2] === '万' ? 10000 : m[2] === '千' ? 1000 : m[2] === '百' ? 100 : 1);
      var start = m.index, end = re.lastIndex;
      if (!isFinite(value) || value <= 0 || value > 99999999) continue;
      var rest = c.slice(end);
      var approx = /^(?:多|来|余)(?:块钱|元钱|块|元|钱)/.exec(rest);
      var unitM = /^(?:块钱|元钱|块|元|毛|角|钱)/.exec(rest);
      var strong = false;
      if (approx) {
        strong = true;
        end += approx[0].length;
      } else if (unitM) {
        strong = true;
        end += unitM[0].length;
        if (/^(?:毛|角)/.test(unitM[0])) value = value / 10;
      } else if (rest && NOT_MONEY_AFTER.test(rest)) {
        continue;
      }
      out.push({ value: round2(value), start: start, end: end, strong: strong, used: false });
      re.lastIndex = end;
    }
    return out;
  }

  function pickAmount(nums) {
    var best = 0;
    for (var i = 0; i < nums.length; i++) if (nums[i].value > best) best = nums[i].value;
    return best;
  }

  /* ------------------------------------------------------------
   * 四、名字（客户 / 供应商）
   * ------------------------------------------------------------ */

  function cleanName(s) {
    if (!s) return '';
    s = String(s).replace(/^[的了把给和跟从到在]+/, '');
    s = s.replace(/(?:今天|昨天|前天|刚才|刚刚|一共|总共|我们|你们|他们|店里|门店|超市|先|又|再|刚|我|你|您|他|她|的|了|那|那里|那儿|那边|家里)+$/g, '');
    s = s.replace(/\s+/g, '');
    if (s.length >= 3) s = s.replace(/家$/, '');
    if (!s || s.length > 12) return '';
    if (/[0-9]/.test(s)) return '';
    if (NAME_BLACKLIST.test(s)) return '';
    if (/送|进|卖|款|账|还了|结了|结清|结账/.test(s)) return '';
    return s;
  }

  function findKnownName(c, names) {
    if (!names || !names.length) return '';
    for (var i = 0; i < names.length; i++) {
      if (names[i] && names[i].length >= 2 && c.indexOf(names[i]) >= 0) return names[i];
    }
    return '';
  }

  function extractCustomer(c, customers) {
    var known = findKnownName(c, customers);
    if (known) return known;
    var m = /(?:送给|送到|送去|送往)([\u4e00-\u9fa5A-Za-z·]{1,10}?)(?:家|那里|那儿|那边|那|店里)?(?:了|的|$|\d)/.exec(c);
    if (m) { var n0 = cleanName(m[1]); if (n0) return n0; }
    m = /(?:给|帮|替)([\u4e00-\u9fa5A-Za-z·]{1,10}?)(?:家|那里|那儿|那边|那|店里)?(?:送了|送|送去|送过去|送的|送点|送些)/.exec(c);
    if (m) { var n1 = cleanName(m[1]); if (n1) return n1; }
    m = /^([\u4e00-\u9fa5A-Za-z·]{1,10}?)(?:家|那里|那儿|那边|那|店里)?(?:送了|送|送的|送去|送过去)/.exec(c);
    if (m) { var n2 = cleanName(m[1]); if (n2) return n2; }
    return '';
  }

  function extractSupplier(c, suppliers) {
    var known = findKnownName(c, suppliers);
    if (known) return known;
    var m = /(?:从|跟|找|去)([\u4e00-\u9fa5A-Za-z·]{1,10}?)(?:那里|那儿|那边|那|家|店里)?(?:进了|进|拿了|拿|订了|补了|上了|进的|拿的)/.exec(c);
    if (m) { var n1 = cleanName(m[1]); if (n1) return n1; }
    m = /(?:从|跟|找)([\u4e00-\u9fa5A-Za-z·]{1,10}?)(?:那里|那儿|那边|那|家)?(?:进货|拿货|上货|补货)/.exec(c);
    if (m) { var n2 = cleanName(m[1]); if (n2) return n2; }
    m = /进了?([\u4e00-\u9fa5A-Za-z·]{2,10}?)的货/.exec(c);
    if (m) { var n3 = cleanName(m[1]); if (n3) return n3; }
    m = /^([\u4e00-\u9fa5A-Za-z·]{2,10}?)(?:那里|那儿|那边|那)?(?:进了|进货|拿货|上货|补货)/.exec(c);
    if (m) { var n4 = cleanName(m[1]); if (n4) return n4; }
    return '';
  }

  function extractSettleCustomer(c, customers) {
    var known = findKnownName(c, customers);
    if (known) return known;
    var m = /^把(?:上次|之前|上回|那笔|欠的)?([\u4e00-\u9fa5A-Za-z·]{1,8}?)(?:欠|的|那笔|上次|之前|还|结|给|付)/.exec(c);
    if (m) { var n1 = cleanName(m[1]); if (n1) return n1; }
    var idx = c.search(/把|将|还了|还清|还钱|还款|结了|结清|结账|清了|来还|的|欠的|给了|付了/);
    var pre = idx > 0 ? c.slice(0, idx) : '';
    pre = pre.replace(/^(?:今天|昨天|前天|刚才|刚刚|收到|收了|收|我|他|她|那边|客户)+/, '');
    pre = pre.replace(/(?:那边|客户)$/, '');
    return cleanName(pre);
  }

  /* ------------------------------------------------------------
   * 五、收入分句（现金 / 微信 / 支付宝 / 其他 / 总营业额）
   * ------------------------------------------------------------ */

  function scanIncome(c, nums) {
    var occ = [];
    var defs = [
      { key: 'other', re: /其他收入|其它收入|其他|其它/g },
      { key: 'cash', re: /现金|现钱|现钞/g },
      { key: 'wechat', re: /微信/g },
      { key: 'alipay', re: /支付宝/g }
    ];
    defs.forEach(function (d) {
      d.re.lastIndex = 0;
      var m;
      while ((m = d.re.exec(c))) occ.push({ key: d.key, start: m.index, end: m.index + m[0].length });
    });
    occ.sort(function (a, b) { return a.start - b.start; });

    var inc = { type: 'income', cash: undefined, wechat: undefined, alipay: undefined, other: undefined, statedTotal: 0, unsplit: false, mismatch: false };
    for (var k = 0; k < occ.length; k++) {
      var o = occ[k];
      var nextStart = (k + 1 < occ.length) ? occ[k + 1].start : c.length;
      var prevEnd = (k > 0) ? occ[k - 1].end : 0;
      var hit = null;
      for (var n = 0; n < nums.length; n++) {
        var nu = nums[n];
        if (nu.used) continue;
        if (nu.start >= o.end && nu.end <= nextStart) { hit = nu; break; }
      }
      if (hit && (hit.start - o.end) > 5) hit = null;
      if (!hit) {
        for (var b = nums.length - 1; b >= 0; b--) {
          var nb = nums[b];
          if (nb.used) continue;
          if (nb.end <= o.start && nb.start >= prevEnd) {
            var gap = c.slice(nb.end, o.start);
            if (/^[块元钱的是为总共一收到了账转给]{0,4}$/.test(gap)) { hit = nb; break; }
          }
        }
      }
      if (hit) {
        hit.used = true;
        inc[o.key] = round2((inc[o.key] || 0) + hit.value);
      }
    }

    // 总营业额 / 一共卖了
    var totalRe = /(?:卖|营业额|营收|收入|进账|流水|一共|总共|共|门店|店里|铺子|收)(?:了|款|入|的)?$/;
    for (var t = 0; t < nums.length; t++) {
      var nt = nums[t];
      if (nt.used) continue;
      var before = c.slice(Math.max(0, nt.start - 8), nt.start);
      if (totalRe.test(before)) {
        inc.statedTotal = round2(inc.statedTotal + nt.value);
        nt.used = true;
      }
    }
    // 实在没认出来：剩下的最大金额当总数
    if (!(inc.statedTotal > 0)) {
      var big = null;
      for (var u = 0; u < nums.length; u++) {
        if (!nums[u].used && (!big || nums[u].value > big.value)) big = nums[u];
      }
      if (big) { inc.statedTotal = big.value; big.used = true; }
    }
    return inc;
  }

  /* ------------------------------------------------------------
   * 六、主解析
   * ------------------------------------------------------------ */

  /**
   * @param {string} text 一句话
   * @param {{today?: string, customers?: string[], suppliers?: string[]}} ctx
   * @returns {{today: string, entries: Array}}
   */
  function parse(text, ctx) {
    ctx = ctx || {};
    var today = isValidYMD(ctx.today) ? ctx.today : todayLocal();
    var customers = (ctx.customers || []).filter(function (n) { return typeof n === 'string' && n; }).slice().sort(function (a, b) { return b.length - a.length; });
    var suppliers = (ctx.suppliers || []).filter(function (n) { return typeof n === 'string' && n; }).slice().sort(function (a, b) { return b.length - a.length; });

    var norm = normalizeText(text);
    var rawClauses = norm.split(/[，,]+/).map(function (x) { return x.trim(); }).filter(Boolean);

    var entries = [];
    var curDate = today;
    var lastIncome = null;
    var lastEntry = null;
    var lastEntryIdx = -99;
    var i;

    function add(entry, clauseIdx) {
      entries.push(entry);
      lastEntry = entry;
      lastEntryIdx = clauseIdx;
    }

    for (i = 0; i < rawClauses.length; i++) {
      var clause = rawClauses[i];
      var dres = extractDate(clause, today);
      if (dres.date) curDate = dres.date;
      var cdate = curDate;
      var c = dres.text.replace(/\s+/g, '');
      if (!c) continue;
      var nums = findNumbers(c);

      // 没有金额的分句：可能是对上一条的补充（"已经结了""还没付"）
      if (!nums.length) {
        if (lastEntry && lastEntryIdx === i - 1) {
          var modNeg = /(?:还)?没(?:有)?(?:给钱|给|付|结)|未(?:付|结)|先欠|欠着|赊|回头给|晚点给|过几天/.test(c);
          var modPos = /(?:已经?|都|当场|马上|直接|现结)?(?:结了|结清|结账|给了钱|给钱了|付了钱|付清了?|付了|给了|清了|现结|收钱了|给清了)/.test(c) || /(?:现金|现钱|扫码|微信|支付宝|当场)(?:结|给|付|转)(?:的|了)?$/.test(c) || /^(?:今天|昨天|前天)?(?:给了?|付了?|还了)$/.test(c);
          if (lastEntry.type === 'delivery') {
            if (modNeg) {
              lastEntry.settled = false;
              lastEntry.settleDate = '';
            } else if (modPos) {
              lastEntry.settled = true;
              lastEntry.settleDate = dres.date || cdate;
            }
          } else if (lastEntry.type === 'purchase') {
            if (modNeg) {
              lastEntry.paid = false;
              lastEntry.payDate = '';
            } else if (modPos) {
              lastEntry.paid = true;
              lastEntry.payDate = dres.date || cdate;
            }
          }
        }
        continue;
      }

      var hasSong = c.indexOf('送') >= 0;
      var hasPurchase = /进货|进了|进点|进些|进.{0,10}(?:货|块|元|钱)|拿货|拿了.{0,8}货|上货|补货|订了.{0,8}货|货款|货钱/.test(c);
      var hasSettle = /还了|还清|还钱|还款|来还|结了|结清|结账|清了|付清|给了钱|收欠款|把.{0,10}(?:钱|款|账).{0,4}(?:还|结|给)/.test(c);
      var hasIncomeWord = /卖|营业额|营收|营业|流水|进账|收入|门店|店里|铺子|一共收|总共收|今天收|昨天收|现金|现钱|微信|支付宝|扫码|刷卡|其他收入|其它收入|收款|^收(?:了)?\d/.test(c);

      /* ---- 送货 ---- */
      if (hasSong) {
        var dAmount = pickAmount(nums);
        if (!(dAmount > 0)) continue;
        var dCustomer = extractCustomer(c, customers);
        if (!dCustomer) continue;
        var dNeg = /(?:还)?没(?:有)?(?:给钱|给|付|结)|未(?:付|结)|先欠|欠着|赊|回头给|晚点给|过几天/.test(c);
        var dPos = /(?:已经?|都|当场|马上|直接|他)?(?:结了|结清|结账|给了钱|给钱了|付了钱|付清了?|清了|现结|收了钱|给清了)/.test(c) || /(?:现金|现钱|扫码|微信|支付宝|当场)(?:结|给|付|转)(?:的|了)?/.test(c);
        var settled = dPos && !dNeg;
        var dEntry = {
          type: 'delivery', date: cdate, customer: dCustomer, amount: round2(dAmount),
          settled: settled, settleDate: settled ? cdate : '', note: ''
        };
        // 下一句：「给了 200」「收了 200」→ 部分付款 / 当场付清
        if (i + 1 < rawClauses.length) {
          var nd = extractDate(rawClauses[i + 1], today);
          var nc = nd.text.replace(/\s+/g, '');
          var pm = /^(?:他|她|客户|那边)?(?:先|又|已经|已|当场|马上|就)?(?:给了?|付了?|收了?|转过?|扫了?|还了?)(\d+(?:\.\d+)?)(?:块钱|元钱|块|元|钱)?$/.exec(nc);
          if (pm) {
            var paidAmt = Number(pm[1]);
            if (paidAmt > 0 && paidAmt < dAmount - 0.005) {
              dEntry.note = '已收' + paidAmt;
              dEntry.settled = false; dEntry.settleDate = '';
              i++;
            } else if (paidAmt >= dAmount - 0.001) {
              dEntry.settled = true; dEntry.settleDate = nd.date || cdate;
              i++;
            }
          }
        }
        add(dEntry, i);
        lastIncome = null;
        continue;
      }

      /* ---- 进货 ---- */
      if (hasPurchase) {
        var pAmount = pickAmount(nums);
        if (!(pAmount > 0)) continue;
        var pSupplier = extractSupplier(c, suppliers);
        var pNeg = /(?:还)?没(?:有)?(?:给钱|给|付|结)|未付|先欠|欠着|赊|回头给|过几天/.test(c);
        var pPos = /(?:已经?|都|当场|马上|直接)?(?:付了|付清|付钱了|给了钱|给钱了|结了|结清|现结)/.test(c);
        var paid = pPos && !pNeg;
        var pEntry = {
          type: 'purchase', date: cdate, supplier: pSupplier, amount: round2(pAmount),
          paid: paid, payDate: paid ? cdate : '', note: ''
        };
        if (i + 1 < rawClauses.length) {
          var pd = extractDate(rawClauses[i + 1], today);
          var pc = pd.text.replace(/\s+/g, '');
          var pm2 = /^(?:他|她|那边|先|又|已经|已|当场)?(?:付了?|给了?|结了?)(\d+(?:\.\d+)?)(?:块钱|元钱|块|元|钱)?$/.exec(pc);
          if (pm2) {
            var paid2 = Number(pm2[1]);
            if (paid2 > 0 && paid2 < pAmount - 0.005) {
              pEntry.note = '已付' + paid2;
              pEntry.paid = false; pEntry.payDate = '';
              i++;
            } else if (paid2 >= pAmount - 0.001) {
              pEntry.paid = true; pEntry.payDate = pd.date || cdate;
              i++;
            }
          }
        }
        add(pEntry, i);
        lastIncome = null;
        continue;
      }

      /* ---- 收欠款 ---- */
      if (hasSettle) {
        var sCustomer = extractSettleCustomer(c, customers);
        if (!sCustomer) continue;
        var sAmount = pickAmount(nums);
        add({ type: 'settle', date: cdate, customer: sCustomer, amount: round2(sAmount), note: '' }, i);
        lastIncome = null;
        continue;
      }

      /* ---- 收入 ---- */
      if (hasIncomeWord) {
        var inc = scanIncome(c, nums);
        var hasAny = inc.statedTotal > 0 || inc.cash !== undefined || inc.wechat !== undefined || inc.alipay !== undefined || inc.other !== undefined;
        if (!hasAny) continue;
        var target = null;
        if (lastIncome && lastIncome.date === cdate && lastIncome._lastIdx === i - 1) target = lastIncome;
        if (target) {
          ['cash', 'wechat', 'alipay', 'other'].forEach(function (key) {
            if (inc[key] !== undefined) target[key] = round2((target[key] || 0) + inc[key]);
          });
          target.statedTotal = round2((target.statedTotal || 0) + inc.statedTotal);
          target._lastIdx = i;
          lastEntry = target;
          lastEntryIdx = i;
        } else {
          var e = inc;
          e.date = cdate;
          e._lastIdx = i;
          add(e, i);
          lastIncome = e;
        }
        continue;
      }
      // 听不懂的分句：跳过
    }

    // 清理：同一日期的多条收入合并为一条；补全拆分项；检查总数与分项是否对得上
    var byDate = {};
    var merged = [];
    entries.forEach(function (en) {
      if (en.type !== 'income') { merged.push(en); return; }
      if (byDate[en.date]) {
        var m = byDate[en.date];
        ['cash', 'wechat', 'alipay', 'other'].forEach(function (key) {
          if (en[key] !== undefined) m[key] = round2((m[key] || 0) + en[key]);
        });
        m.statedTotal = round2((m.statedTotal || 0) + (en.statedTotal || 0));
      } else {
        var copy = {
          type: 'income', date: en.date,
          cash: en.cash, wechat: en.wechat, alipay: en.alipay, other: en.other,
          statedTotal: en.statedTotal || 0, unsplit: false, mismatch: false
        };
        byDate[en.date] = copy;
        merged.push(copy);
      }
    });

    var result = [];
    merged.forEach(function (en) {
      if (en.type === 'income') {
        var sum = round2((en.cash || 0) + (en.wechat || 0) + (en.alipay || 0) + (en.other || 0));
        if (en.statedTotal > 0) {
          if (!(sum > 0)) {
            en.cash = round2(en.statedTotal);
            en.unsplit = true;
          } else if (sum < en.statedTotal - 0.005) {
            var rem = round2(en.statedTotal - sum);
            if (en.cash === undefined) en.cash = rem;
            else if (en.wechat === undefined) en.wechat = rem;
            else if (en.alipay === undefined) en.alipay = rem;
            else en.mismatch = true;
          } else if (sum > en.statedTotal + 0.005) {
            en.mismatch = true;
          }
        }
        en.cash = round2(en.cash || 0);
        en.wechat = round2(en.wechat || 0);
        en.alipay = round2(en.alipay || 0);
        en.other = round2(en.other || 0);
        if (en.cash + en.wechat + en.alipay + en.other <= 0) return;
        result.push(en);
      } else {
        result.push(en);
      }
    });

    return { today: today, entries: result };
  }

  var api = {
    parse: parse,
    normalizeText: normalizeText,
    parseCnNumber: parseCnNumber,
    findNumbers: findNumbers
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.SMEntry = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
