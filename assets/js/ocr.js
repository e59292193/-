/*!
 * 我家超市账本 · 货单照片识别（本机 OCR）
 * 依赖：assets/vendor/tesseract/tesseract.min.js（本地打包，不联网也能识别）
 * 说明：
 *   1. 照片只在当前设备浏览器里识别，不上传到任何服务器；
 *   2. parseReceiptText 是纯函数，可用 Node 单元测试；recognizeCanvas / prepareCanvas 只在浏览器里用。
 */
(function (global) {
  'use strict';

  var S = (global && global.SMStore) || (typeof require === 'function' ? require('./store.js') : null);

  function pad2(n) { return String(n).padStart(2, '0'); }

  /* ============================================================
   * 一、把 OCR 文字整理成「供应商 / 日期 / 金额 / 备注」
   * ============================================================ */

  /** 全角转半角、统一标点，方便后面的规则匹配 */
  function normalizeText(text) {
    var s = String(text == null ? '' : text);
    s = s.replace(/[\uFF01-\uFF5E]/g, function (ch) {
      return String.fromCharCode(ch.charCodeAt(0) - 0xFEE0);
    });
    s = s.replace(/\u3000/g, ' ');
    s = s.replace(/\r\n?/g, '\n');
    s = s.replace(/[￥]/g, '¥');
    return s;
  }

  /** OCR 经常把中文词拆成“合 计 金 额”“大 米”，把中文字之间的空格收掉（不碰中文字和数字之间的空格） */
  function tightenCJK(s) {
    var out = String(s || '');
    for (var i = 0; i < 4; i++) {
      var prev = out;
      out = out.replace(/([\u4e00-\u9fa5])\s+(?=[\u4e00-\u9fa5])/g, '$1');
      if (out === prev) break;
    }
    return out;
  }

  function cleanLines(text) {
    return normalizeText(text).split('\n').map(function (l) {
      return tightenCJK(l.replace(/\s+/g, ' ').trim());
    }).filter(function (l) { return l.length > 0; });
  }

  /** 去掉空格和常见标点，用来做包含匹配（OCR 经常在字之间插空格） */
  function compact(s) {
    return String(s || '').replace(/[\s:：,，.。;；、\-—_()（）\[\]【】]/g, '');
  }

  /* ---------- 日期 ---------- */

  function parseDate(lines, today) {
    var todayY = Number(today.slice(0, 4));
    var cands = [];
    lines.forEach(function (line, idx) {
      var m;
      var reFull = /(20\d{2})\s*[年\-\/\.]\s*(\d{1,2})\s*[月\-\/\.]\s*(\d{1,2})\s*[日号]?/g;
      while ((m = reFull.exec(line))) add(m[1], m[2], m[3], idx, 2, 'full');
      var re8 = /(?:^|[^\d])(20\d{2})(\d{2})(\d{2})(?!\d)/g;
      while ((m = re8.exec(line))) add(m[1], m[2], m[3], idx, 1, '8');
      var reMD = /(?:^|[^\d])(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]?/g;
      while ((m = reMD.exec(line))) {
        var y = todayY;
        var ymdTry = y + '-' + pad2(m[1]) + '-' + pad2(m[2]);
        if (S.isValidYMD(ymdTry) && ymdTry > today && Number(m[1]) > Number(today.slice(5, 7))) y = todayY - 1;
        add(y, m[1], m[2], idx, 1, 'md');
      }
      // 带“日期/开单”等字样的行：容忍 OCR 把分隔符认成别的字符（2026 12 21 / 2026年12月21日）
      if (/(日期|开单|送货日|进货日|单据日|时间)/.test(compact(line))) {
        var loose = line.match(/(20\d{2})\D{0,3}(\d{1,2})\D{0,3}(\d{1,2})/);
        if (loose) add(loose[1], loose[2], loose[3], idx, 2, 'loose');
      }
    });

    function add(y, mo, d, lineIdx, kindScore, kind) {
      y = Number(y); mo = Number(mo); d = Number(d);
      if (!(y >= 2000 && y <= 2099) || !(mo >= 1 && mo <= 12) || !(d >= 1 && d <= 31)) return;
      var ymd = y + '-' + pad2(mo) + '-' + pad2(d);
      if (!S.isValidYMD(ymd)) return;
      var line = lines[lineIdx] || '';
      var score = kindScore;
      if (ymd <= today) score += 3; else score -= 3;
      if (y === todayY) score += 1;
      if (/(日期|开单|送货|进货|单据|制单|时间)/.test(compact(line))) score += 4;
      cands.push({ ymd: ymd, score: score, order: cands.length, future: ymd > today });
    }

    if (!cands.length) return today;
    cands.sort(function (a, b) {
      if (a.future !== b.future) return a.future ? 1 : -1;
      if (b.score !== a.score) return b.score - a.score;
      return a.order - b.order;
    });
    if (cands[0].future) return today; // 只认出未来日期，说明认错了，回退到今天
    return cands[0].ymd;
  }

  /* ---------- 金额 ---------- */

  function extractNumbers(line) {
    var out = [];
    var re = /[¥￥]?\s*(\d{1,3}(?:[,\s]\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)\s*(元|块)?/g;
    var m;
    while ((m = re.exec(line))) {
      var numText = m[1].replace(/[,\s]/g, '');
      var value = parseFloat(numText);
      if (!isFinite(value)) continue;
      var dot = numText.indexOf('.');
      var decimals = dot >= 0 ? numText.length - dot - 1 : 0;
      var hasCurrency = /[¥￥]/.test(m[0]) || !!m[2];
      out.push({
        value: value,
        decimals: decimals,
        digits: numText.replace(/\D/g, ''),
        hasCurrency: hasCurrency,
        order: out.length
      });
    }
    return out;
  }

  /* ---------- 中文大写金额（货单只写“柒佰肆拾元整”时兜底） ---------- */

  var CN_DIGIT = { '零': 0, '〇': 0, '一': 1, '壹': 1, '二': 2, '贰': 2, '两': 2, '三': 3, '叁': 3, '四': 4, '肆': 4, '五': 5, '伍': 5, '六': 6, '陆': 6, '七': 7, '柒': 7, '八': 8, '捌': 8, '九': 9, '玖': 9 };
  var CN_UNIT = { '十': 10, '拾': 10, '百': 100, '佰': 100, '千': 1000, '仟': 1000 };

  function cnInteger(str) {
    var total = 0, section = 0, number = 0;
    for (var i = 0; i < str.length; i++) {
      var ch = str[i];
      if (ch in CN_DIGIT) number = CN_DIGIT[ch];
      else if (ch in CN_UNIT) { section += (number || 1) * CN_UNIT[ch]; number = 0; }
      else if (ch === '万' || ch === '萬') { section += number; total += (section || 1) * 10000; section = 0; number = 0; }
      else if (ch === '亿') { section += number; total = (total + section) * 100000000; section = 0; number = 0; }
      else return NaN;
    }
    return total + section + number;
  }

  function parseChineseAmount(lines) {
    var best = null;
    lines.forEach(function (line) {
      var c = compact(line);
      if (!/(元|圆)/.test(c)) return;
      var m = c.match(/([零〇一壹二贰两三叁四肆五伍六陆七柒八捌九玖十拾百佰千仟万萬亿]+)[元圆](?:([零〇一壹二贰两三叁四肆五伍六陆七柒八捌九玖])角)?(?:([零〇一壹二贰两三叁四肆五伍六陆七柒八捌九玖])分)?/);
      if (!m) return;
      var intPart = cnInteger(m[1]);
      if (!isFinite(intPart) || intPart <= 0) return;
      var val = intPart + (m[2] ? CN_DIGIT[m[2]] * 0.1 : 0) + (m[3] ? CN_DIGIT[m[3]] * 0.01 : 0);
      var score = /(合计|总计|大写|金额|应收|应付|实付|实收|货款)/.test(c) ? 2 : 1;
      if (!best || score > best.score || (score === best.score && val > best.value)) best = { value: val, score: score };
    });
    return best ? Math.round(best.value * 100) / 100 : 0;
  }

  function parseAmount(lines) {
    var best = null;
    var seq = 0;
    lines.forEach(function (line) {
      var c = compact(line); // 关键字判断用去掉空格的版本，避免“合 计”认不出来
      var isDateLine = /(日期|时间|开单日|送货日)/.test(c);
      var isQtyLine = /(数量|件数|重量|斤数)/.test(c) && !/(金额|价款|合计|总计|元|¥)/.test(c);
      var kw = /(合计|总计|总金额|金额合计|合计金额|应收|应付|实付|实收|货款|总价|价税合计|人民币|一共|共计|小写|总额)/.test(c);
      var nums = extractNumbers(line);
      nums.forEach(function (n) {
        seq += 1;
        if (!(n.value > 0) || n.value > 99999999) return;
        // 11 位手机号直接跳过
        if (n.decimals === 0 && /^1[3-9]\d{9}$/.test(n.digits)) return;
        var score = 0;
        if (kw) score += 5;
        if (n.hasCurrency) score += 4;
        if (n.decimals === 2) score += 2;
        else if (n.decimals === 1) score += 1;
        if (isDateLine) score -= 8;
        if (isQtyLine) score -= 4;
        if (/(电话|手机|单号|编号|账号|税号|No\.?|传真|微信)/i.test(c) && !n.hasCurrency && !kw) score -= 10;
        if (n.decimals === 0 && n.digits.length >= 7 && !kw && !n.hasCurrency) score -= 8;
        if (score <= 0) return;
        // 分数相同时取后面出现的（“合计 1200 优惠 50 实付 1150”里实付在最后）
        if (!best || score > best.score || (score === best.score && seq > best.seq)) {
          best = { value: n.value, score: score, seq: seq };
        }
      });
    });
    if (best) return Math.round(best.value * 100) / 100;
    // 数字一个都没认出来时，看货单上有没有中文大写金额（柒佰肆拾元整）
    return parseChineseAmount(lines);
  }

  /* ---------- 供应商 ---------- */

  var GENERIC_TITLE = /^(送货单|销售单|销货单|出库单|入库单|配送单|发货单|收据|收条|货单|清单|销货清单|结账单|对账单|订单|报价单|商品|品名|数量|单价|金额|备注|合计|总计|日期|电话|地址|客户|签字|签收|制单|收货|送货|进货|供应商|名称|序号|规格|单位|小计|人民币|开户|账号|税号|第\d+页|页码)/;
  var COMPANY_WORD = /(公司|商行|商贸|批发|经营部|商店|超市|食品|粮油|副食|供应链|贸易|门市|商厦|货栈|总汇|配送中心|经销部|加工厂|店$|部$|厂$)/;

  var TITLE_TAIL = /(送货单|销货单|销售单|销货清单|出库单|入库单|配送单|发货单|清单|收据|收条|货单|结账单|对账单|订单)$/;

  function cleanName(s) {
    var out = String(s || '')
      .replace(/(电话|手机|地址|日期|单号|联系人|传真|开单)[:：]?.*$/, '')
      .replace(/^[\s:：,，.。\-—_]+|[\s:：,，.。\-—_]+$/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    // “鑫源粮油商行 销货清单” 这类：把末尾的“送货单 / 销货清单”等单据标题去掉
    var parts = out.split(' ');
    while (parts.length > 1 && TITLE_TAIL.test(parts[parts.length - 1])) parts.pop();
    var joined = parts.join(' ').replace(/[\s:：,，.。\-—_]+$/g, '').trim();
    // 中文之间空格被收紧后，“鑫源粮油商行 销货清单”会连成一串，这里再去掉末尾单据标题
    if (TITLE_TAIL.test(joined)) {
      var stripped = joined.replace(/(送货单|销货单|销售单|销货清单|出库单|入库单|配送单|发货单|清单|收据|收条|货单|结账单|对账单|订单)$/, '').trim();
      if (compact(stripped).length >= 2) joined = stripped;
    }
    return joined;
  }

  function looksLikeName(s) {
    if (!s) return false;
    var c = compact(s);
    if (c.length < 2 || c.length > 24) return false;
    if (GENERIC_TITLE.test(c)) return false;
    if (!/[\u4e00-\u9fa5]/.test(c)) return false;
    if (/\d{5,}/.test(c)) return false;
    return true;
  }

  function parseSupplier(lines, fullText, knownSuppliers) {
    // 1. 先看是不是已经建档的供应商（最准）
    var flat = compact(fullText);
    var hit = '';
    (knownSuppliers || []).forEach(function (name) {
      var key = compact(name);
      if (key.length >= 2 && flat.indexOf(key) >= 0 && key.length > hit.length) hit = String(name);
    });
    if (hit) return hit.slice(0, 20);

    // 2. 带标签的行：供应商：XXX / 供货单位：XXX
    var labelRe = /^(供货单位|供应商名称|供应商|供货商|供方|销售方|卖方|收款单位|单位名称|店名|名称)\s*[:：]?\s*(.*)$/;
    for (var i = 0; i < lines.length; i++) {
      var m = lines[i].match(labelRe);
      if (!m) continue;
      var cand = cleanName(m[2]);
      if (looksLikeName(cand)) return cand.slice(0, 20);
    }

    // 3. 含“公司 / 商行 / 批发 / 超市 / 粮油店”等字样的行
    for (var j = 0; j < lines.length; j++) {
      var line = cleanName(lines[j]);
      if (!looksLikeName(line)) continue;
      if (/(电话|手机|地址|单号|日期|序号|签字|签收|制单|收货|送货|进货)/.test(line)) continue;
      if (COMPANY_WORD.test(compact(line))) return line.slice(0, 20);
    }

    // 4. 最像店名的第一行（排除“送货单”等标题）
    for (var k = 0; k < lines.length; k++) {
      var l2 = cleanName(lines[k]);
      var c2 = compact(l2);
      if (!looksLikeName(c2)) continue;
      if (/(电话|手机|地址|单号|日期|序号|签字|签收|制单|收货|送货|进货)/.test(c2)) continue;
      if (c2.length >= 3 && c2.length <= 12 && !/\d/.test(c2)) return l2.slice(0, 20);
    }
    return '';
  }

  /* ---------- 货品明细：每种货 {name, qty, unit, price} ---------- */

  var ITEM_STOP = /^(品名|商品|货品|名称|序号|规格|型号|单位|数量|单价|金额|小计|合计|总计|备注|送货单|销售单|出库单|入库单|配送单|发货单|收据|序号品名)/;
  var UNIT_WORD = '袋|箱|件|桶|包|斤|公斤|千克|克|kg|KG|提|盒|瓶|个|支|条|罐|对|双|张|卷|台|套|把|筐|份|板|扎|捆|只|杯|壶';

  /** 把货品行后面剩下的文字拆成一个个独立数字（不把空格当千分位，避免把“50 500.00”并成 50500） */
  function numberTokens(rest) {
    var out = [];
    var re = /(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?/g;
    var m;
    while ((m = re.exec(rest))) {
      out.push({ value: parseFloat(m[0].replace(/,/g, '')), decimals: m[2] ? m[2].length : 0 });
    }
    return out;
  }

  /**
   * 从货单文字里提取货品明细。
   * 常见表格列：品名 数量 单位 单价 金额 → 例如 “大米 10袋 50 500.00” 或 “1 大米 10 袋 50 500.00”
   */
  function parseItems(lines, fullText) {
    var items = [];
    var cFull = compact(fullText);
    var hasPriceCol = /(单价|进价|价钱|价格)/.test(cFull);
    var hasAmountCol = /(金额|小计|总价)/.test(cFull);
    // 带单位的行：允许“大米10袋”或“大米 10 袋”两种写法
    var reUnit = new RegExp('^\\s*(?:\\d{1,2}[\\.,、\\)）]?\\s+)?([\\u4e00-\\u9fa5A-Za-z][\\u4e00-\\u9fa5A-Za-z0-9（）()\\/#\\-]{1,11}?)\\s*(\\d+(?:\\.\\d+)?)\\s*(' + UNIT_WORD + ')(.*)$');
    // 不带单位的行：名称和数量之间要有空格（避免把“可乐330ml”拆开）
    var rePlain = new RegExp('^\\s*(?:\\d{1,2}[\\.,、\\)）]?\\s+)?([\\u4e00-\\u9fa5A-Za-z][\\u4e00-\\u9fa5A-Za-z0-9（）()\\/#\\-]{1,11}?)\\s+(\\d+(?:\\.\\d+)?)\\s*(.*)$');
    lines.forEach(function (line) {
      var c = compact(line);
      if (/(合计|总计|小计|大写|应收|应付|实收|实付|优惠|找零|日期|电话|手机|地址|单号|编号|签字|签收|制单|开单|收款|付款|微信|支付宝|银行|账号|税号)/.test(c)) return;
      if (!/\d/.test(line)) return;
      var m = line.match(reUnit);
      var unit = '', rest = '';
      if (m) {
        unit = m[3] || '';
        rest = m[4] || '';
      } else {
        m = line.match(rePlain);
        if (!m) return;
        rest = m[3] || '';
      }
      var name = m[1];
      if (ITEM_STOP.test(name) || ITEM_STOP.test(compact(name))) return;
      if (GENERIC_TITLE.test(name)) return;
      if (/(单|合计|金额|电话|日期)$/.test(name) && name.length <= 4) return;
      var qty = Number(m[2]);
      if (!(qty > 0) || qty > 99999) return;
      var nums = numberTokens(rest);
      if (!unit && nums.length === 0) return;
      // 没有单位、后面也只有一个数字时，只有表头明确写了“单价/金额”才敢认，避免把“乱码 123”当成货品
      if (!unit && nums.length === 1 && !hasPriceCol && !hasAmountCol) return;
      var price = 0;
      if (nums.length >= 2) {
        price = nums[0].value; // 第一列单价，第二列金额（金额由数量×单价自动算）
      } else if (nums.length === 1) {
        if (hasAmountCol && !hasPriceCol) price = nums[0].value / qty;
        else price = nums[0].value;
      }
      price = Math.round(price * 100) / 100;
      if (!(price >= 0) || price > 99999999) price = 0;
      var dup = items.some(function (x) {
        return x.name === name && x.qty === qty && x.unit === unit && x.price === price;
      });
      if (dup) return;
      items.push({
        name: name.slice(0, 20),
        qty: Math.round(qty * 100) / 100,
        unit: unit.slice(0, 4),
        price: price
      });
    });
    return items.slice(0, 30);
  }

  function itemsToNote(items) {
    if (!items || !items.length) return '';
    return items.map(function (it) {
      return it.name + ' ' + it.qty + (it.unit || '');
    }).join('、').slice(0, 60);
  }

  /* ---------- 是否已付款 ---------- */

  function parsePaid(fullText) {
    var t = compact(fullText);
    if (/(未付|未结|欠款|赊账|挂账|尚欠|未结清)/.test(t)) return false;
    if (/(已付款|已付|已结清|结清|付讫|收讫|已收款|已缴款|款已收|现金收讫)/.test(t)) return true;
    return false;
  }

  /**
   * 解析 OCR 识别出来的货单文字。
   * @param {string} text OCR 原始文字
   * @param {{today?: string, suppliers?: string[]}} opts today: YYYY-MM-DD（默认今天）；suppliers: 已建档供应商名
   * @returns {{supplier:string, date:string, amount:number, paid:boolean, payDate:string, note:string, items:Array<{name:string,qty:number,unit:string,price:number}>}}
   */
  function parseReceiptText(text, opts) {
    opts = opts || {};
    var today = opts.today || S.todayYMD();
    var lines = cleanLines(text);
    var fullText = lines.join('\n');
    var date = parseDate(lines, today);
    var amount = parseAmount(lines);
    var supplier = parseSupplier(lines, fullText, opts.suppliers || []);
    var paid = parsePaid(fullText);
    var items = parseItems(lines, fullText);
    var note = itemsToNote(items);
    return {
      supplier: supplier,
      date: date,
      amount: amount,
      paid: paid,
      payDate: paid ? today : '',
      note: note,
      items: items
    };
  }

  /* ============================================================
   * 二、浏览器里的识别流程（Tesseract.js，本地打包）
   * ============================================================ */

  var workerPromise = null;
  var currentLogger = null;

  function assetUrl(path) {
    try {
      var base = (global.document && global.document.baseURI) || (global.location && global.location.href) || '';
      return new URL(path, base).href;
    } catch (e) {
      return path;
    }
  }

  function getWorker(onProgress) {
    if (!global.Tesseract || !global.Tesseract.createWorker) {
      return Promise.reject(new Error('识别组件没有加载，请刷新页面再试'));
    }
    currentLogger = onProgress || null;
    if (!workerPromise) {
      workerPromise = global.Tesseract.createWorker('chi_sim', 1, {
        workerPath: assetUrl('assets/vendor/tesseract/worker.min.js'),
        corePath: assetUrl('assets/vendor/tesseract/core'),
        langPath: assetUrl('assets/vendor/tesseract/lang'),
        gzip: true,
        logger: function (m) { if (currentLogger) { try { currentLogger(m); } catch (e) {} } },
        errorHandler: function (e) { try { console.warn('OCR error', e); } catch (x) {} }
      }).then(function (worker) {
        // 保留词间空格、尽量识别成一段，适合表格类货单
        return worker.setParameters({ preserve_interword_spaces: '1' }).then(function () { return worker; });
      }).catch(function (err) {
        workerPromise = null;
        throw err;
      });
    }
    return workerPromise;
  }

  /** 重新加载一次引擎（上次失败后调用） */
  function resetWorker() {
    var p = workerPromise;
    workerPromise = null;
    if (p) { p.then(function (w) { try { w.terminate(); } catch (e) {} }, function () {}); }
  }

  var OCR_MAX_DIM = 2000;

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  /**
   * 把原图摆正、自动裁掉四周深色桌面，再缩放到适合识别的尺寸（最长边 2000）。
   * 小图会适当放大，让货单上的小字更大更清楚。
   */
  function drawBase(img, rotation) {
    var w = img.naturalWidth || img.width;
    var h = img.naturalHeight || img.height;
    var crop = { x: 0, y: 0, w: w, h: h };

    // 先在 700px 的小图上分析纸张范围（亮区域），纸张明显没占满画面时才裁
    try {
      var probeMax = 700;
      var ps = Math.min(1, probeMax / Math.max(w, h));
      var pw = Math.max(1, Math.round(w * ps)), ph = Math.max(1, Math.round(h * ps));
      var probe = makeCanvas(pw, ph);
      var pctx = probe.getContext('2d');
      pctx.fillStyle = '#fff';
      pctx.fillRect(0, 0, pw, ph);
      pctx.drawImage(img, 0, 0, pw, ph);
      var pd = pctx.getImageData(0, 0, pw, ph).data;
      var hist = new Array(32).fill(0);
      var total = pw * ph;
      for (var i = 0; i < pd.length; i += 4) {
        var lum = pd[i] * 0.299 + pd[i + 1] * 0.587 + pd[i + 2] * 0.114;
        hist[Math.min(31, lum >> 3)]++;
      }
      var acc = 0, ref = 180;
      for (var b = 0; b < 32; b++) {
        acc += hist[b];
        if (acc >= total * 0.7) { ref = b * 8 + 4; break; }
      }
      var thr = Math.max(90, Math.min(210, ref - 55));
      var colHit = new Array(pw).fill(0), rowHit = new Array(ph).fill(0);
      for (var y = 0; y < ph; y++) {
        var rowOff = y * pw * 4;
        for (var x = 0; x < pw; x++) {
          var j = rowOff + x * 4;
          var l2 = pd[j] * 0.299 + pd[j + 1] * 0.587 + pd[j + 2] * 0.114;
          if (l2 > thr) { colHit[x]++; rowHit[y]++; }
        }
      }
      function bounds(hits, len, other) {
        var lo = -1, hi = -1, k;
        for (k = 0; k < len; k++) { if (hits[k] > other * 0.12) { lo = k; break; } }
        for (k = len - 1; k >= 0; k--) { if (hits[k] > other * 0.12) { hi = k; break; } }
        return [lo, hi];
      }
      var bx = bounds(colHit, pw, ph), by = bounds(rowHit, ph, pw);
      if (bx[0] >= 0 && by[0] >= 0 && bx[1] > bx[0] && by[1] > by[0]) {
        var bw = (bx[1] - bx[0] + 1) / pw, bh = (by[1] - by[0] + 1) / ph;
        var area = bw * bh;
        if (area < 0.86 && area > 0.12 && bw > 0.35 && bh > 0.25) {
          var padX = pw * 0.015, padY = ph * 0.015;
          var x0 = Math.max(0, bx[0] - padX), x1 = Math.min(pw, bx[1] + 1 + padX);
          var y0 = Math.max(0, by[0] - padY), y1 = Math.min(ph, by[1] + 1 + padY);
          crop = { x: x0 / pw * w, y: y0 / ph * h, w: (x1 - x0) / pw * w, h: (y1 - y0) / ph * h };
        }
      }
    } catch (e) { /* 分析失败就不裁，按整张识别 */ }

    var rot = ((rotation || 0) % 360 + 360) % 360;
    var longSide = Math.max(crop.w, crop.h);
    var scale = Math.min(1, OCR_MAX_DIM / longSide);
    if (longSide < 1200) scale = Math.min(2, 1400 / longSide);
    var cw = Math.max(1, Math.round(crop.w * scale)), ch = Math.max(1, Math.round(crop.h * scale));
    var outW = (rot % 180 === 0) ? cw : ch;
    var outH = (rot % 180 === 0) ? ch : cw;
    var out = makeCanvas(outW, outH);
    var ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(outW / 2, outH / 2);
    ctx.rotate(rot * Math.PI / 180);
    ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, -cw / 2, -ch / 2, cw, ch);
    return out;
  }

  /** 转灰度，并按 2%~98% 分位拉伸对比度（照片偏暗、发灰时特别有用） */
  function enhanceCanvas(src) {
    var w = src.width, h = src.height;
    var out = makeCanvas(w, h);
    var octx = out.getContext('2d');
    var imgData;
    try { imgData = src.getContext('2d').getImageData(0, 0, w, h); }
    catch (e) { octx.drawImage(src, 0, 0); return { canvas: out, gray: null }; }
    var d = imgData.data;
    var n = w * h;
    var hist = new Uint32Array(256);
    var i, p = 0;
    for (i = 0; i < d.length; i += 4, p++) {
      var g = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 | 0;
      hist[g]++;
    }
    var lo = 0, hi = 255, acc = 0, v;
    for (v = 0; v < 256; v++) { acc += hist[v]; if (acc >= n * 0.02) { lo = v; break; } }
    acc = 0;
    for (v = 255; v >= 0; v--) { acc += hist[v]; if (acc >= n * 0.02) { hi = v; break; } }
    if (hi - lo < 40) { lo = 0; hi = 255; }
    var span = hi - lo;
    var gray = new Uint8Array(n);
    for (i = 0, p = 0; i < d.length; i += 4, p++) {
      var val = ((d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 - lo) * 255 / span;
      val = val < 0 ? 0 : (val > 255 ? 255 : Math.round(val));
      gray[p] = val;
      d[i] = d[i + 1] = d[i + 2] = val;
    }
    octx.putImageData(imgData, 0, 0);
    return { canvas: out, gray: gray };
  }

  /** 局部自适应二值化（Sauvola）：阴影、光照不均的照片也能把字和纸分开 */
  function binarizeCanvas(enhanced, gray) {
    if (!gray) return null;
    var w = enhanced.width, h = enhanced.height;
    var W = w + 1;
    var sum = new Uint32Array(W * (h + 1));
    var sq = new Float64Array(W * (h + 1));
    var x, y;
    for (y = 0; y < h; y++) {
      var rowSum = 0, rowSq = 0;
      for (x = 0; x < w; x++) {
        var g = gray[y * w + x];
        rowSum += g;
        rowSq += g * g;
        sum[(y + 1) * W + (x + 1)] = sum[y * W + (x + 1)] + rowSum;
        sq[(y + 1) * W + (x + 1)] = sq[y * W + (x + 1)] + rowSq;
      }
    }
    var out = makeCanvas(w, h);
    var octx = out.getContext('2d');
    var imgData = octx.createImageData(w, h);
    var od = imgData.data;
    var r = Math.max(12, Math.round(Math.min(w, h) / 45));
    if (r % 2 === 0) r += 1;
    var k = 0.22, R = 128, dark = 0;
    for (y = 0; y < h; y++) {
      var y0 = Math.max(0, y - r), y1 = Math.min(h - 1, y + r);
      for (x = 0; x < w; x++) {
        var x0 = Math.max(0, x - r), x1 = Math.min(w - 1, x + r);
        var area = (x1 - x0 + 1) * (y1 - y0 + 1);
        var s = sum[(y1 + 1) * W + (x1 + 1)] - sum[y0 * W + (x1 + 1)] - sum[(y1 + 1) * W + x0] + sum[y0 * W + x0];
        var s2 = sq[(y1 + 1) * W + (x1 + 1)] - sq[y0 * W + (x1 + 1)] - sq[(y1 + 1) * W + x0] + sq[y0 * W + x0];
        var mean = s / area;
        var varr = s2 / area - mean * mean;
        var std = Math.sqrt(varr > 0 ? varr : 0);
        var t = mean * (1 + k * (std / R - 1));
        var idx = y * w + x;
        var isDark = gray[idx] < t - 2;
        if (isDark) dark++;
        var o = idx * 4;
        var c = isDark ? 0 : 255;
        od[o] = od[o + 1] = od[o + 2] = c;
        od[o + 3] = 255;
      }
    }
    octx.putImageData(imgData, 0, 0);
    var ratio = dark / (w * h);
    // 黑像素太少或太多（过曝 / 彩色底 / 过暗）时二值图不可靠，返回 null 让流程只用灰度图
    if (ratio < 0.002 || ratio > 0.4) return null;
    return out;
  }

  /**
   * 处理照片：摆正、裁边、灰度增强、生成黑白图。
   * @returns {Promise<{preview: HTMLCanvasElement, gray: HTMLCanvasElement, binary: HTMLCanvasElement|null}>}
   */
  function prepareImage(file, rotation) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '')) { reject(new Error('请选择货单照片（jpg / png 图片）')); return; }
      if (file.size > 25 * 1024 * 1024) { reject(new Error('照片太大了（超过 25MB），请换一张或先用手机相册压缩一下')); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        URL.revokeObjectURL(url);
        reject(new Error('照片读取超时了，请换一张再试'));
      }, 15000);
      function finish(err, data) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        if (err) reject(err); else resolve(data);
      }
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (!w || !h) throw new Error('bad image');
          var base = drawBase(img, rotation);
          var enh = enhanceCanvas(base);
          var bin = null;
          try { bin = binarizeCanvas(enh.canvas, enh.gray); } catch (e) { bin = null; }
          finish(null, { preview: enh.canvas, gray: enh.canvas, binary: bin });
        } catch (e) {
          finish(new Error('照片读取失败，请换一张再试'));
        }
      };
      img.onerror = function () { finish(new Error('照片读取失败，请换一张再试')); };
      img.src = url;
    });
  }

  /** 解析结果的“完整度”打分，用来在多遍识别里挑最好的、并补齐缺的字段 */
  function scoreResult(r, opts) {
    var s = 0;
    if (r.supplier) s += 2;
    if (r.amount > 0) s += 5;
    if (r.items && r.items.length) s += 4 + Math.min(r.items.length, 6);
    if (r.date && r.date !== opts.today) s += 2;
    if (r.note) s += 1;
    return s;
  }

  /** 合并多遍结果：以得分最高的为主，用其他遍补上缺失的供应商 / 金额 / 日期，并把各遍认出的货品取并集 */
  function mergeResults(tries, opts) {
    var sorted = tries.slice().sort(function (a, b) {
      return (b.score - a.score) || (b.confidence - a.confidence);
    });
    var base = JSON.parse(JSON.stringify(sorted[0].result));
    var seenItem = {};
    (base.items || []).forEach(function (it) { seenItem[it.name + '|' + it.qty + '|' + (it.unit || '') + '|' + it.price] = true; });
    sorted.slice(1).forEach(function (it) {
      var r = it.result;
      if (!base.supplier && r.supplier) base.supplier = r.supplier;
      if (!(base.amount > 0) && r.amount > 0) base.amount = r.amount;
      if ((!base.date || base.date === opts.today) && r.date && r.date !== opts.today) base.date = r.date;
      if (!base.note && r.note) base.note = r.note;
      if (!base.paid && r.paid) { base.paid = true; base.payDate = r.payDate || opts.today; }
    });
    // 货品取并集：第一遍漏掉的行，第二/三遍认出来也能补回来
    sorted.slice(1).forEach(function (it) {
      (it.result.items || []).forEach(function (x) {
        var key = x.name + '|' + x.qty + '|' + (x.unit || '') + '|' + x.price;
        if (seenItem[key]) return;
        var dup = (base.items || []).some(function (y) {
          if (y.name === x.name && y.qty === x.qty) return true;
          // 名字是前缀关系（“食用盐” vs 误认出来的“食用盐四箱”）视为同一行，不重复添加
          if (y.name.length >= 2 && x.name.length >= 2 && (y.name.indexOf(x.name) === 0 || x.name.indexOf(y.name) === 0)) return true;
          return false;
        });
        if (dup) return;
        seenItem[key] = true;
        base.items.push(x);
      });
    });
    if (!base.items) base.items = [];
    // 过滤明显认错的行：单独一行的小计不可能比整张货单总金额还大（比如把“金额”错认成了“单价”）
    if (base.amount > 0 && base.items.length > 1) {
      base.items = base.items.filter(function (x) {
        var line = (Number(x.qty) || 0) * (Number(x.price) || 0);
        return line <= base.amount + 0.5;
      });
    }
    base.note = itemsToNote(base.items);
    return base;
  }

  /**
   * 多遍识别：先黑白图+整块模式；没认全就换灰度图、分栏模式再认，最后把几遍结果合并。
   * onProgress 事件：{phase:'tesseract', info} / {phase:'pass', pass, total, label}
   */
  function recognizeReceipt(prepared, opts, onProgress) {
    opts = opts || {};
    var passes = [];
    if (prepared.binary) passes.push({ canvas: prepared.binary, psm: '6', label: '黑白增强' });
    passes.push({ canvas: prepared.gray, psm: '6', label: '灰度增强' });
    if (prepared.binary) passes.push({ canvas: prepared.binary, psm: '4', label: '分栏模式' });
    else passes.push({ canvas: prepared.gray, psm: '4', label: '分栏模式' });
    var tries = [];

    return getWorker(function (m) {
      if (onProgress) onProgress({ phase: 'tesseract', info: m });
    }).then(function (worker) {
      var idx = 0;
      function next() {
        if (idx >= passes.length) return Promise.resolve();
        var pass = passes[idx];
        idx += 1;
        if (onProgress) onProgress({ phase: 'pass', pass: idx, total: passes.length, label: pass.label });
        return worker.setParameters({ tessedit_pageseg_mode: pass.psm, preserve_interword_spaces: '1' })
          .then(function () { return worker.recognize(pass.canvas); })
          .then(function (res) {
            var data = (res && res.data) || {};
            var text = data.text || '';
            var conf = typeof data.confidence === 'number' ? data.confidence : 0;
            var result = parseReceiptText(text, opts);
            tries.push({ result: result, text: text, confidence: conf, score: scoreResult(result, opts), label: pass.label });
            var merged = mergeResults(tries, opts);
            var good = !!(merged.supplier && merged.amount > 0 && merged.items && merged.items.length);
            // 货品合计和货单金额对不上，说明可能漏认了某一行货，继续换方式再认一遍
            if (good && merged.items.length) {
              var sum = 0;
              merged.items.forEach(function (it) { sum += (Number(it.qty) || 0) * (Number(it.price) || 0); });
              sum = Math.round(sum * 100) / 100;
              if (merged.amount > sum + 0.5 || sum > merged.amount * 1.05 + 1) good = false;
            }
            if (!good && idx < passes.length) return next();
          });
      }
      return next().then(function () {
        if (!tries.length) throw new Error('没有识别到文字');
        var best = tries.slice().sort(function (a, b) {
          return (b.score - a.score) || (b.confidence - a.confidence);
        })[0];
        var merged = mergeResults(tries, opts);
        return {
          result: merged,
          rawText: best.text,
          confidence: best.confidence,
          tries: tries.length,
          pass: best.label
        };
      });
    });
  }

  /**
   * 给云端 AI 识别的照片：保留彩色原图（只摆正、缩放到最长边 1600、转 JPEG），
   * 比灰度/黑白图保留更多颜色、笔迹和表格线信息，AI 更容易认准。
   * @returns {Promise<{preview: HTMLCanvasElement, dataUrl: string}>}
   */
  function prepareCloudImage(file, rotation) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '')) { reject(new Error('请选择货单照片（jpg / png 图片）')); return; }
      if (file.size > 25 * 1024 * 1024) { reject(new Error('照片太大了（超过 25MB），请换一张或先用手机相册压缩一下')); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        URL.revokeObjectURL(url);
        reject(new Error('照片读取超时了，请换一张再试'));
      }, 15000);
      function finish(err, data) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        URL.revokeObjectURL(url);
        if (err) reject(err); else resolve(data);
      }
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          if (!w || !h) throw new Error('bad image');
          var rot = ((rotation || 0) % 360 + 360) % 360;
          var scale = Math.min(1, 1600 / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * scale)), ch = Math.max(1, Math.round(h * scale));
          var outW = (rot % 180 === 0) ? cw : ch;
          var outH = (rot % 180 === 0) ? ch : cw;
          var canvas = makeCanvas(outW, outH);
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, outW, outH);
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.translate(outW / 2, outH / 2);
          ctx.rotate(rot * Math.PI / 180);
          ctx.drawImage(img, -cw / 2, -ch / 2, cw, ch);
          var dataUrl = canvas.toDataURL('image/jpeg', 0.88);
          finish(null, { preview: canvas, dataUrl: dataUrl });
        } catch (e) {
          finish(new Error('照片读取失败，请换一张再试'));
        }
      };
      img.onerror = function () { finish(new Error('照片读取失败，请换一张再试')); };
      img.src = url;
    });
  }

  var api = {
    parseReceiptText: parseReceiptText,
    normalizeText: normalizeText,
    prepareImage: prepareImage,
    prepareCloudImage: prepareCloudImage,
    recognizeReceipt: recognizeReceipt,
    resetWorker: resetWorker
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.SMOCR = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
