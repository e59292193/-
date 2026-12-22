// 我家超市账本 · 云端 AI 货单识别（Supabase Edge Function）
// 作用：校验家庭账号登录令牌后，把货单照片交给 DeepSeek 视觉模型提取结构化字段。
// 密钥只存在 Supabase Secrets（DEEPSEEK_API_KEY），不会出现在网页源码里。

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function isValidYMD(s: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 2000 || y > 2099 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function toNumber(v: unknown) {
  if (typeof v === 'number') return v;
  if (typeof v === 'string') {
    const cleaned = v.replace(/[,，\s¥￥元]/g, '');
    if (!cleaned) return NaN;
    return Number(cleaned);
  }
  return NaN;
}

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function sanitizeResult(raw: any, today: string) {
  const out: any = { supplier: '', date: today, amount: 0, paid: false, payDate: '', note: '', items: [] };
  if (!raw || typeof raw !== 'object') return out;

  if (typeof raw.supplier === 'string') {
    out.supplier = raw.supplier.replace(/\s+/g, ' ').trim().slice(0, 30);
  }
  if (typeof raw.date === 'string') {
    const dv = raw.date.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(dv) && isValidYMD(dv) && dv <= today) out.date = dv;
  }
  const amount = toNumber(raw.amount);
  if (isFinite(amount) && amount > 0 && amount <= 99999999) out.amount = round2(amount);

  const list = Array.isArray(raw.items) ? raw.items : [];
  for (const it of list) {
    if (out.items.length >= 30 || !it || typeof it !== 'object') continue;
    const name = typeof it.name === 'string' ? it.name.replace(/\s+/g, ' ').trim().slice(0, 20) : '';
    if (!name) continue;
    const qty = toNumber(it.qty);
    if (!isFinite(qty) || qty <= 0 || qty > 99999) continue;
    let price = toNumber(it.price);
    if (!isFinite(price) || price < 0 || price > 99999999) price = 0;
    const unit = typeof it.unit === 'string' ? it.unit.trim().slice(0, 4) : '';
    out.items.push({ name, qty: round2(qty), unit, price: round2(price) });
  }

  const paidRaw = raw.paid;
  const paid = paidRaw === true || /^(true|1|是|已付|已结清|已付款)$/i.test(String(paidRaw ?? '').trim());
  out.paid = paid;
  out.payDate = paid ? today : '';

  if (typeof raw.note === 'string') out.note = raw.note.replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!(out.amount > 0) && out.items.length) {
    const sum = round2(out.items.reduce((s: number, x: any) => s + x.qty * x.price, 0));
    if (sum > 0 && sum <= 99999999) out.amount = sum;
  }
  return out;
}

function buildPrompt(today: string, suppliers: string[]) {
  let supplierHint = '';
  if (suppliers.length) {
    supplierHint = `\n已建档的供应商名字（如果货单上的供应商对应其中一家，请直接用列表里的写法；对不上则按货单原文）：${suppliers.join('、')}`;
  }
  return `请识别这张供应商货单照片（可能是进货单、送货单、销售单、出库单、配送单或收据），提取以下 JSON（所有字段都必须有）：
{"supplier":"供应商/送货单位名称（公司/商行/店名，去掉“送货单”等单据标题；看不清填空字符串）","date":"进货/送货日期 YYYY-MM-DD（看不清用今天 ${today}）","amount":货单总金额数字（元，看不清填 0）,"paid":true 或 false（只有货单明确写了已付款/已付/结清/收讫才为 true，否则 false）,"note":"备注（选填，如单号、制单人等，最多 30 字；没有就空字符串）","items":[{"name":"货品名称","qty":数量数字,"unit":"单位如袋/箱/桶/斤，没有就空字符串","price":单价数字（每单位价格；货单只有金额没有单价时用 金额÷数量 计算）}]}
要求：
- items 按货单上的货品逐行全部列出，不要漏行、不要合并；名称保持货单原文；
- 金额只取数字（去掉 ¥、逗号）；数量、单价、金额都用数字；
- 不要把客户名当成供应商，不要把电话/单号/数量当成金额；
- 货单有多个总额时，amount 取最终应付/实收/合计金额；
- 金额、单价、数量看不清时可留空（0 或空字符串），不要编造。${supplierHint}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed', message: '不支持的请求方式' });

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
    || 'sb_publishable_agBzGGP1d40vsQ7prxzxaQ_jlHg9JAS';
  const deepseekKey = Deno.env.get('DEEPSEEK_API_KEY') || '';
  if (!deepseekKey) return reply(500, { error: 'server_not_configured', message: '云端识别还没配置好' });

  // 1. 校验家庭账号登录令牌（只允许已登录用户使用，避免接口被陌生人白嫖）
  const auth = req.headers.get('Authorization') || '';
  const token = auth.toLowerCase().startsWith('bearer ') ? auth.slice(7).trim() : '';
  if (!token) return reply(401, { error: 'unauthorized', message: '请先登录家庭账号' });
  const authAc = new AbortController();
  const authTimer = setTimeout(() => authAc.abort(), 6000);
  try {
    const ur = await fetch(`${supabaseUrl}/auth/v1/user`, {
      headers: { apikey: anonKey, Authorization: `Bearer ${token}` },
      signal: authAc.signal,
    });
    if (!ur.ok) { clearTimeout(authTimer); return reply(401, { error: 'unauthorized', message: '登录状态已失效，请重试' }); }
    const user = await ur.json();
    if (!user || !user.id) { clearTimeout(authTimer); return reply(401, { error: 'unauthorized', message: '登录状态已失效，请重试' }); }
  } catch (_e) {
    clearTimeout(authTimer);
    return reply(503, { error: 'auth_unreachable', message: '暂时无法校验登录状态' });
  }
  clearTimeout(authTimer);

  // 2. 读取请求
  let body: any;
  try { body = await req.json(); } catch (_e) { return reply(400, { error: 'bad_request', message: '请求格式不对' }); }
  const image = typeof body?.image === 'string' ? body.image : '';
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) {
    return reply(400, { error: 'bad_image', message: '照片格式不对，请换一张 jpg / png 照片' });
  }
  if (image.length < 100 || image.length > 8_500_000) {
    return reply(400, { error: 'image_too_large', message: '照片太大了，请裁剪或压缩后再试' });
  }
  const today = typeof body?.today === 'string' && isValidYMD(body.today)
    ? body.today
    : new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const suppliers: string[] = Array.isArray(body?.suppliers)
    ? body.suppliers.filter((s: any) => typeof s === 'string').slice(0, 40).map((s: string) => s.slice(0, 30))
    : [];

  // 3. 调用 DeepSeek 视觉模型（关闭思考模式，直接输出简短 JSON，又快又省）
  // 超时设在 15 秒内：前端 20 秒就放弃并改用本机识别，云端要先一步返回明确的超时提示
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 15000);
  let ds: Response;
  try {
    ds = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${deepseekKey}` },
      body: JSON.stringify({
        model: 'deepseek-flash',
        messages: [
          { role: 'system', content: '你是我家超市账本的进货单识别助手，识别供应商的进货单、送货单、销售单、出库单、配送单、收据等货单。只根据图片里能看到的内容提取，不要猜测或编造。只输出一个 JSON 对象，不要输出 markdown 或其他文字。' },
          { role: 'user', content: [
            { type: 'text', text: buildPrompt(today, suppliers) },
            { type: 'image_url', image_url: { url: image } },
          ] },
        ],
        thinking: { type: 'disabled' },
        response_format: { type: 'json_object' },
        max_tokens: 1600,
      }),
      signal: ac.signal,
    });
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError' || err?.name === 'TimeoutError') return reply(504, { error: 'timeout', message: 'AI 识别超时了，请重试' });
    return reply(502, { error: 'network', message: '连不上 AI 识别服务' });
  }

  if (!ds.ok) {
    clearTimeout(timer);
    let upstreamMsg = '';
    try {
      const e = await ds.json();
      upstreamMsg = e?.error?.message || e?.message || '';
    } catch (_e) { /* ignore */ }
    console.error('deepseek http', ds.status, upstreamMsg.slice(0, 200));
    if (ds.status === 401 || ds.status === 403) return reply(502, { error: 'upstream_auth', message: '云端识别密钥无效' });
    if (ds.status === 402) return reply(402, { error: 'upstream_balance', message: 'DeepSeek 余额不足，请充值后再试' });
    if (ds.status === 429) return reply(429, { error: 'upstream_busy', message: 'AI 识别太忙了，请稍后重试' });
    if (ds.status === 400) return reply(502, { error: 'upstream_bad_request', message: 'AI 识别请求没有被接受，请换一张照片再试' });
    return reply(502, { error: 'upstream_error', message: 'AI 识别暂时不可用，请稍后重试' });
  }

  let data: any;
  try {
    data = await ds.json();
  } catch (err: any) {
    clearTimeout(timer);
    if (err?.name === 'AbortError' || err?.name === 'TimeoutError') return reply(504, { error: 'timeout', message: 'AI 识别超时了，请重试' });
    return reply(502, { error: 'upstream_error', message: 'AI 识别返回内容读不出来，请重试' });
  }
  clearTimeout(timer);
  const content = data?.choices?.[0]?.message?.content || '';
  let parsed: any;
  try {
    parsed = JSON.parse(String(content).replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim());
  } catch (_e) {
    console.error('deepseek bad json', String(content).slice(0, 120));
    return reply(502, { error: 'bad_output', message: 'AI 返回的格式不对，请重试' });
  }
  const result = sanitizeResult(parsed, today);
  return reply(200, {
    result,
    model: data?.model || 'deepseek-flash',
    usage: data?.usage || null,
  });
});
