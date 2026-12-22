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

  function cleanLines(text) {
    return normalizeText(text).split('\n').map(function (l) {
      return l.replace(/\s+/g, ' ').trim();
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
      if (/(日期|开单|送货|进货|单据|制单|时间)/.test(line)) score += 4;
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

  function parseAmount(lines) {
    var best = null;
    var seq = 0;
    lines.forEach(function (line) {
      var isDateLine = /(日期|时间|开单日|送货日)/.test(line);
      var isQtyLine = /(数量|件数|重量|斤数)/.test(line) && !/(金额|价款|合计|总计|元|¥)/.test(line);
      var kw = /(合计|总计|总金额|金额合计|应收|应付|实付|实收|货款|总价|价税合计|人民币|一共|共计|总计金额)/.test(line);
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
        if (/(电话|手机|单号|编号|账号|税号|No\.?|传真|微信)/i.test(line) && !n.hasCurrency && !kw) score -= 10;
        if (n.decimals === 0 && n.digits.length >= 7 && !kw && !n.hasCurrency) score -= 8;
        if (score <= 0) return;
        // 分数相同时取后面出现的（“合计 1200 优惠 50 实付 1150”里实付在最后）
        if (!best || score > best.score || (score === best.score && seq > best.seq)) {
          best = { value: n.value, score: score, seq: seq };
        }
      });
    });
    return best ? Math.round(best.value * 100) / 100 : 0;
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
    return parts.join(' ').replace(/[\s:：,，.。\-—_]+$/g, '').trim();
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
  var UNIT_WORD = '袋|箱|件|桶|包|斤|公斤|kg|KG|提|盒|瓶|个|支|条|罐|对|双|张|卷|台|套|把|筐|份|板|扎|捆|只|杯|壶';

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
    var hasPriceCol = /(单价|进价|价钱|价格)/.test(fullText);
    var hasAmountCol = /(金额|小计|总价)/.test(fullText);
    lines.forEach(function (line) {
      var c = compact(line);
      if (/(合计|总计|小计|大写|应收|应付|实收|实付|优惠|找零|日期|电话|手机|地址|单号|编号|签字|签收|制单|开单|收款|付款|微信|支付宝|银行|账号|税号)/.test(c)) return;
      if (!/\d/.test(line)) return;
      var m = line.match(new RegExp('^\\s*(?:\\d{1,2}[\\.,、\\)）]?\\s+)?([\\u4e00-\\u9fa5A-Za-z][\\u4e00-\\u9fa5A-Za-z0-9（）()\\/#\\-]{1,11}?)\\s+(\\d+(?:\\.\\d+)?)\\s*(' + UNIT_WORD + ')?(.*)$'));
      if (!m) return;
      var name = m[1];
      if (ITEM_STOP.test(name) || ITEM_STOP.test(compact(name))) return;
      if (GENERIC_TITLE.test(name)) return;
      var qty = Number(m[2]);
      if (!(qty > 0) || qty > 99999) return;
      var unit = m[3] || '';
      var nums = numberTokens(m[4] || '');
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

  /**
   * 把用户拍的照片画到 canvas 上：缩放、摆正、增强对比度，减少照片太大太暗导致的识别失败。
   * @returns {Promise<HTMLCanvasElement>}
   */
  function prepareCanvas(file, rotation) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || '')) { reject(new Error('请选择货单照片（jpg / png 图片）')); return; }
      if (file.size > 25 * 1024 * 1024) { reject(new Error('照片太大了（超过 25MB），请换一张或先用手机相册压缩一下')); return; }
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width;
          var h = img.naturalHeight || img.height;
          if (!w || !h) throw new Error('bad image');
          var maxDim = 1800;
          var scale = Math.min(1, maxDim / Math.max(w, h));
          var cw = Math.max(1, Math.round(w * scale));
          var ch = Math.max(1, Math.round(h * scale));
          var rot = ((rotation || 0) % 360 + 360) % 360;
          var outW = (rot % 180 === 0) ? cw : ch;
          var outH = (rot % 180 === 0) ? ch : cw;
          var canvas = document.createElement('canvas');
          canvas.width = outW;
          canvas.height = outH;
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, outW, outH);
          ctx.translate(outW / 2, outH / 2);
          ctx.rotate(rot * Math.PI / 180);
          ctx.drawImage(img, -cw / 2, -ch / 2, cw, ch);
          // 转灰度 + 提一点对比度，打印纸货单更清楚
          try {
            var imgData = ctx.getImageData(0, 0, outW, outH);
            var d = imgData.data;
            for (var i = 0; i < d.length; i += 4) {
              var g = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
              g = (g - 128) * 1.22 + 128;
              g = g < 0 ? 0 : (g > 255 ? 255 : g);
              d[i] = d[i + 1] = d[i + 2] = g;
            }
            ctx.putImageData(imgData, 0, 0);
          } catch (e) { /* 个别浏览器不允许读像素时，直接用原图识别 */ }
          URL.revokeObjectURL(url);
          resolve(canvas);
        } catch (e) {
          URL.revokeObjectURL(url);
          reject(new Error('照片读取失败，请换一张再试'));
        }
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error('照片读取失败，请换一张再试'));
      };
      img.src = url;
    });
  }

  /** 识别 canvas 上的文字；onProgress 收到 Tesseract 的进度对象 {status, progress} */
  function recognizeCanvas(canvas, onProgress) {
    return getWorker(onProgress).then(function (worker) {
      return worker.recognize(canvas);
    }).then(function (res) {
      var data = (res && res.data) || {};
      return { text: data.text || '', confidence: typeof data.confidence === 'number' ? data.confidence : 0 };
    });
  }

  var api = {
    parseReceiptText: parseReceiptText,
    normalizeText: normalizeText,
    prepareCanvas: prepareCanvas,
    recognizeCanvas: recognizeCanvas,
    resetWorker: resetWorker
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    global.SMOCR = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
