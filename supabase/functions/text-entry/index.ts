// 我家超市账本 · 云端 AI「一句话记账」解析（Supabase Edge Function）
// 作用：校验家庭账号登录令牌后，把一句口语（如「今天卖了2860，微信1800，现金1060，给老王送了320还没给钱」）
//       交给 DeepSeek 文本模型拆成结构化记录（收入 / 送货 / 进货 / 收欠款）。
// 密钥只存在 Supabase Secrets（DEEPSEEK_API_KEY），不会出现在网页源码里。
// 部署：supabase functions deploy text-entry --project-ref pipbgjteyrgvwwyayxkw --no-verify-jwt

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
    const cleaned = v.replace(/[,，\s¥￥元块钱]/g, '');
    if (!cleaned) return NaN;
    return Number(cleaned);
  }
  return NaN;
}

function round2(n: number) { return Math.round(n * 100) / 100; }

function money(v: unknown): number {
  const n = toNumber(v);
  if (!isFinite(n) || n < 0 || n > 99999999) return 0;
  return round2(n);
}

function truthy(v: unknown): boolean {
  return v === true || /^(true|1|是|已结清|已付款|已付|已收)$/i.test(String(v ?? '').trim());
}

function cleanText(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

function sanitizeEntries(raw: any, today: string) {
  const list = Array.isArray(raw?.entries) ? raw.entries : [];
  const out: any[] = [];
  for (const it of list) {
    if (out.length >= 8 || !it || typeof it !== 'object') continue;
    const type = String(it.type || '').trim();
    let date = typeof it.date === 'string' ? it.date.trim() : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isValidYMD(date) || date > today) date = today;
    const note = cleanText(it.note, 60);

    if (type === 'income') {
      const cash = money(it.cash), wechat = money(it.wechat), alipay = money(it.alipay), other = money(it.other);
      if (cash + wechat + alipay + other <= 0) continue;
      const stated = money(it.statedTotal);
      const unsplit = it.unsplit === true && wechat === 0 && alipay === 0 && other === 0 && cash > 0;
      out.push({ type: 'income', date, cash, wechat, alipay, other, statedTotal: stated, unsplit, mismatch: false, note });
    } else if (type === 'delivery') {
      const customer = cleanText(it.customer, 20);
      const amount = money(it.amount);
      if (!customer || !(amount > 0)) continue;
      const settled = truthy(it.settled);
      const settleRaw = typeof it.settleDate === 'string' ? it.settleDate.trim() : '';
      const settleDate = settled && /^\d{4}-\d{2}-\d{2}$/.test(settleRaw) && isValidYMD(settleRaw) && settleRaw <= today ? settleRaw : date;
      out.push({ type: 'delivery', date, customer, amount, settled, settleDate: settled ? settleDate : '', note });
    } else if (type === 'purchase') {
      const supplier = cleanText(it.supplier, 20);
      const amount = money(it.amount);
      if (!(amount > 0)) continue;
      out.push({
        type: 'purchase', date, supplier, amount,
        paid: truthy(it.paid), payDate: truthy(it.paid) ? date : '', note,
      });
    } else if (type === 'settle') {
      const customer = cleanText(it.customer, 20);
      if (!customer) continue;
      out.push({ type: 'settle', date, customer, amount: money(it.amount), note });
    }
  }
  return out;
}

function buildPrompt(today: string, text: string, customers: string[], suppliers: string[]) {
  const custHint = customers.length
    ? `\n已建档的客户名字（如果说的是其中一位，客户名直接用列表里的写法）：${customers.join('、')}`
    : '';
  const supHint = suppliers.length
    ? `\n已建档的供应商名字（对得上就照列表里的写法）：${suppliers.join('、')}`
    : '';
  return `今天是 ${today}。请把下面这句记账的话拆成 JSON（所有字段都要有）：
{"entries":[
  {"type":"income","date":"YYYY-MM-DD","cash":现金,"wechat":微信,"alipay":支付宝,"other":其他收入,"statedTotal":用户说的总营业额(没就说0),"unsplit":true或false,"note":""},
  {"type":"delivery","date":"YYYY-MM-DD","customer":"客户名","amount":送货金额,"settled":true或false,"settleDate":"已结清时填结清日期(没说就和 date 一样)","note":""},
  {"type":"purchase","date":"YYYY-MM-DD","supplier":"供应商名","amount":进货金额,"paid":true或false,"note":""},
  {"type":"settle","date":"YYYY-MM-DD","customer":"客户名","amount":还款金额(没说就0),"note":""}
]}
用户的话：${text}
规则：
- 只输出 JSON，不要输出解释文字。
- income（每日收入）：用户说今天/昨天门店卖了多少钱就记 income；只说了总营业额、没说是哪种收款方式时，把总营业额全部放进 cash，unsplit 设 true；说了分项（现金/微信/支付宝/其他）就把对应金额填进对应字段、没提到的填 0，statedTotal 填用户说的总数（没说就 0），unsplit 设 false。
- delivery（送货）："给某客户送了多少钱""某客户拿了多少货"记 delivery；说了已经给钱/结了/现金结的/微信转的 → settled=true，否则（没给、欠着、还没给钱、没说清楚）→ settled=false；说了「昨天送的，今天给了」这种，settled=true，settleDate 填给钱那天（今天），date 仍是送货那天；部分付款（如"送了320，收了100"）→ settled=false，amount 仍是 320，note 写"已收100"；「送了3箱啤酒320块」这种，amount 取 320，不是 3。
- purchase（进货）：从某供应商进了多少钱的货记 purchase；已付/付清/现结 → paid=true，没付/欠着 → paid=false；部分付款 → paid=false，note 写"已付X"；没说供应商时 supplier 留空字符串。
- settle（收欠款）：客户还了/结了之前欠的钱 → settle，customer 是客户名，amount 是还了多少钱（没说具体金额就 0）。
- 一句话里可以有多笔记录，按用户说的顺序放在 entries 里；同一笔收入的总额和各收款方式合并成一条 income。
- 客户名 / 供应商名保持用户的口语叫法，不要编造没提到的名字。
- 日期只认今天 ${today} 或之前：今天 → ${today}，昨天往前推 1 天，前天往前推 2 天，"12月20号" → 对应的过去日期；没说日期就用 ${today}。
- 金额只用数字（元），去掉 ¥、逗号、"块"；数量词（3箱、10袋）不是金额。
- 如果整句话没有任何能记账的内容，返回 {"entries":[]}。${custHint}${supHint}`;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply(405, { error: 'method_not_allowed', message: '不支持的请求方式' });

  const supabaseUrl = (Deno.env.get('SUPABASE_URL') || '').replace(/\/+$/, '');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
    || 'sb_publishable_agBzGGP1d40vsQ7prxzxaQ_jlHg9JAS';
  const deepseekKey = Deno.env.get('DEEPSEEK_API_KEY') || '';
  if (!deepseekKey) return reply(500, { error: 'server_not_configured', message: '云端识别还没配置好' });

  // 1. 校验家庭账号登录令牌（只允许已登录用户使用）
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
  const text = cleanText(body?.text, 300);
  if (!text) return reply(400, { error: 'empty_text', message: '请先说一句要记的账' });
  const today = typeof body?.today === 'string' && isValidYMD(body.today)
    ? body.today
    : new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const customers: string[] = Array.isArray(body?.customers)
    ? body.customers.filter((s: any) => typeof s === 'string').slice(0, 60).map((s: string) => s.slice(0, 20))
    : [];
  const suppliers: string[] = Array.isArray(body?.suppliers)
    ? body.suppliers.filter((s: any) => typeof s === 'string').slice(0, 60).map((s: string) => s.slice(0, 20))
    : [];

  // 3. 调用 DeepSeek 文本模型（关闭思考模式，直接输出 JSON）
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), 10000);
  let ds: Response;
  try {
    ds = await fetch('https://api.deepseek.com/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${deepseekKey}` },
      body: JSON.stringify({
        model: 'deepseek-flash',
        messages: [
          { role: 'system', content: '你是我家超市账本的记账助手，负责把用户的口语记账句子拆成结构化 JSON。只根据用户说的内容提取，不要编造；只输出一个 JSON 对象，不要输出 markdown 或其他文字。' },
          { role: 'user', content: buildPrompt(today, text, customers, suppliers) },
        ],
        thinking: { type: 'disabled' },
        response_format: { type: 'json_object' },
        max_tokens: 1000,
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
    console.error('deepseek http', ds.status, String(upstreamMsg).slice(0, 200));
    if (ds.status === 401 || ds.status === 403) return reply(502, { error: 'upstream_auth', message: '云端识别密钥无效' });
    if (ds.status === 402) return reply(402, { error: 'upstream_balance', message: 'DeepSeek 余额不足，请充值后再试' });
    if (ds.status === 429) return reply(429, { error: 'upstream_busy', message: 'AI 识别太忙了，请稍后重试' });
    if (ds.status === 400) return reply(502, { error: 'upstream_bad_request', message: 'AI 识别请求没有被接受，请换个说法再试' });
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
  const entries = sanitizeEntries(parsed, today);
  return reply(200, { entries, model: data?.model || 'deepseek-flash', usage: data?.usage || null });
});
