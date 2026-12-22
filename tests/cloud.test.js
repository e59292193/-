/* 运行：node tests/cloud.test.js —— 校验云端同步的关键行为（用假的 Supabase 客户端，不联网）
 * 覆盖：打开自动用固定账号登录、登录状态复用、改完店名马上退出不被云端旧名覆盖、退出前补发等。 */
'use strict';

const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const storeCode = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'store.js'), 'utf8');
const cloudCode = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'cloud.js'), 'utf8');
const cloudConfigCode = fs.readFileSync(path.join(__dirname, '..', 'assets', 'js', 'cloud-config.js'), 'utf8');

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** 起一个干净的“浏览器环境”，返回沙箱与假后端 */
function makeEnv(cloudRaw) {
  let serverTime = Date.parse('2026-12-22T01:00:00.000Z');
  const pushed = [];
  const signInCalls = [];
  const authCbs = [];
  const winHandlers = {};
  const docHandlers = {};
  let holdNext = false;
  let holdResolve = null;

  function emit(event, session) {
    authCbs.forEach((cb) => { try { cb(event, session); } catch (e) { /* ignore */ } });
  }
  function fixedSession(email) {
    return { user: { id: 'u-fixed', email }, access_token: 'fake', refresh_token: 'fake' };
  }

  const client = {
    auth: {
      onAuthStateChange: (cb) => { authCbs.push(cb); },
      getSession: async () => ({ data: { session: { access_token: 'fake-token' } }, error: null }),
      signInWithPassword: async (cred) => {
        signInCalls.push(cred);
        if (cred.email === sandbox.SMCloudConfig.account && cred.password === sandbox.SMCloudConfig.password) {
          const s = fixedSession(cred.email);
          emit('SIGNED_IN', s);
          return { data: { session: s, user: s.user }, error: null };
        }
        return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
      },
      signOut: async () => {
        emit('SIGNED_OUT', null);
        return { error: null };
      }
    },
    rpc: async (name, payload) => {
      if (name === 'get_ledger') {
        if (holdNext) {
          holdNext = false;
          await new Promise((r) => { holdResolve = r; });
        }
        return { data: JSON.parse(JSON.stringify(cloudRaw)), error: null };
      }
      if (name === 'sync_ledger') {
        pushed.push(JSON.parse(JSON.stringify(payload)));
        const syncedAt = new Date(serverTime).toISOString();
        serverTime += 1000;
        // 模拟服务端：写入后用服务器时间更新 shops.updated_at
        cloudRaw.shop.name = payload.p_shop.name;
        cloudRaw.shop.updatedAt = syncedAt;
        return { data: { syncedAt }, error: null };
      }
      throw new Error('unknown rpc ' + name);
    }
  };

  const sandbox = {
    console,
    Date,
    setTimeout, clearTimeout, setInterval, clearInterval,
    Promise, JSON, Math, Number, String, Object, Array, Error, RegExp,
    addEventListener: (ev, fn) => { winHandlers[ev] = fn; },
    document: {
      visibilityState: 'visible',
      addEventListener: (ev, fn) => { docHandlers[ev] = fn; }
    }
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(storeCode, sandbox);
  vm.runInContext(cloudConfigCode, sandbox);
  sandbox.supabase = { createClient: () => client };
  sandbox.location = { origin: 'https://example.test', protocol: 'https:', href: 'https://example.test/' };
  vm.runInContext(cloudCode, sandbox);

  return {
    sandbox, client, pushed, signInCalls, authCbs, winHandlers, docHandlers, cloudRaw,
    fireAuth: (event, session) => emit(event, session),
    fixedSession: () => fixedSession(sandbox.SMCloudConfig.account),
    setServerTime: (t) => { serverTime = t; },
    holdNextPull: () => { holdNext = true; holdResolve = null; },
    releasePull: () => { if (holdResolve) { const r = holdResolve; holdResolve = null; r(); } }
  };
}

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (err) {
    console.error('  ✗ ' + name);
    throw err;
  }
}

function cloudRawWith(name, updatedAt, deliveries) {
  return {
    shop: { id: 's1', name, onboarded: true, createdAt: '2026-12-01T00:00:00.000Z', updatedAt, lastBackupAt: '' },
    daily: {}, deliveries: deliveries || [], customers: [], suppliers: [], purchases: []
  };
}

function localState(env, shopName, updatedAt) {
  const s = env.sandbox.SMStore.emptyState('2026-12-01T00:00:00.000Z');
  s.onboarded = true;
  s.shopName = shopName;
  s.updatedAt = updatedAt;
  return s;
}

(async function run() {
  console.log('云端同步 · 固定家庭账号自动登录与店名合并');

  await test('本机已有登录状态：直接复用（不重复登录），本机刚改的店名不被云端旧名覆盖并重新上传', async () => {
    const env = makeEnv(cloudRawWith('老名字超市', '2026-12-21T10:00:00.000Z'));
    env.setServerTime(Date.parse('2026-12-22T01:00:00.000Z'));

    let state = localState(env, '新名字超市', '2026-12-22T09:00:00.000Z');
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', env.fixedSession());
    await sleep(500);

    assert.strictEqual(env.signInCalls.length, 0, '已有登录状态不应再调用登录接口');
    assert.strictEqual(state.shopName, '新名字超市', '合并后店名应保留本机新改的');
    assert.ok(env.pushed.length >= 1, '应把合并结果上传云端');
    assert.strictEqual(env.pushed[env.pushed.length - 1].p_shop.name, '新名字超市');
  });

  await test('云端店名是后来在另一台设备改的：以云端为准', async () => {
    const env = makeEnv(cloudRawWith('云端新名', '2026-12-22T08:00:00.000Z'));
    env.setServerTime(Date.parse('2026-12-22T08:30:00.000Z'));

    let state = localState(env, '本机旧名', '2026-12-21T09:00:00.000Z');
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', env.fixedSession());
    await sleep(500);

    assert.strictEqual(state.shopName, '云端新名');
  });

  await test('本机是非默认名、云端还是默认名：保留本机名字', async () => {
    const env = makeEnv(cloudRawWith('我家超市', '2026-12-22T08:00:00.000Z'));
    let state = localState(env, '幸福超市', '2026-12-21T09:00:00.000Z');
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', env.fixedSession());
    await sleep(400);
    assert.strictEqual(state.shopName, '幸福超市');
  });

  await test('首次打开（本机没有登录状态）：自动用配置的固定账号登录，并自动拉取云端账本', async () => {
    const env = makeEnv(cloudRawWith('妈妈超市', '2026-12-22T08:00:00.000Z'));
    let state = localState(env, '我家超市', '2026-12-01T00:00:00.000Z');

    assert.strictEqual(env.sandbox.SMCloud.getUser(), null, '初始化前未登录');
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', null);
    await sleep(700);

    assert.strictEqual(env.signInCalls.length, 1, '应自动登录一次');
    assert.strictEqual(env.signInCalls[0].email, env.sandbox.SMCloudConfig.account, '账号来自配置，自动填好');
    assert.strictEqual(env.signInCalls[0].password, env.sandbox.SMCloudConfig.password);
    assert.ok(env.sandbox.SMCloud.getUser(), '登录成功');
    assert.strictEqual(state.shopName, '妈妈超市', '云端账本已拉到本机');
    assert.ok(env.pushed.length >= 1, '合并后会回传云端');
    assert.ok(/自动保存|已同步|已连接/.test(env.sandbox.SMCloud.statusText()), '状态文字：' + env.sandbox.SMCloud.statusText());
  });

  await test('登录失效（SIGNED_OUT）后会自动重新登录，不打扰用户', async () => {
    const env = makeEnv(cloudRawWith('妈妈超市', '2026-12-22T08:00:00.000Z'));
    let state = localState(env, '我家超市', '2026-12-01T00:00:00.000Z');
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', env.fixedSession());
    await sleep(500);
    const before = env.signInCalls.length;

    env.fireAuth('SIGNED_OUT', null); // 模拟令牌被后台撤销 / 会话失效
    await sleep(300);
    assert.ok(env.signInCalls.length > before, '失效后应自动用固定账号重新登录');
    assert.ok(env.sandbox.SMCloud.getUser(), '重新登录成功');
  });

  await test('浏览器里残留了别的账号登录状态：自动切回家庭固定账号', async () => {
    const env = makeEnv(cloudRawWith('妈妈超市', '2026-12-22T08:00:00.000Z'));
    let state = localState(env, '我家超市', '2026-12-01T00:00:00.000Z');
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', { user: { id: 'u-other', email: 'someone@else.com' } });
    await sleep(700);
    assert.strictEqual(env.sandbox.SMCloud.getUser().email, env.sandbox.SMCloudConfig.account, '最终登录的是固定账号');
    assert.strictEqual(state.shopName, '妈妈超市');
  });

  await test('页面隐藏/退出前，未上传的改动会立即同步', async () => {
    const env = makeEnv(cloudRawWith('我家超市', '2026-12-21T10:00:00.000Z'));
    let state = localState(env, '我家超市', '2026-12-01T00:00:00.000Z');
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', env.fixedSession());
    await sleep(600);
    const before = env.pushed.length;

    state.shopName = '刚改的名字';
    env.sandbox.SMCloud.markDirty();           // 原本要等 1.5 秒防抖
    await sleep(50);
    assert.strictEqual(env.pushed.length, before, '防抖期内还没发');
    env.winHandlers.pagehide();                // 模拟退出页面
    await sleep(100);
    assert.strictEqual(env.pushed.length, before + 1, '退出前应立即补发一次');
    assert.strictEqual(env.pushed[env.pushed.length - 1].p_shop.name, '刚改的名字');
  });

  await test('令牌续期（TOKEN_REFRESHED）不会用云端覆盖本机未上传的改动', async () => {
    const env = makeEnv(cloudRawWith('我家超市', '2026-12-21T10:00:00.000Z'));
    let state = localState(env, '我家超市', '2026-12-01T00:00:00.000Z');
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', env.fixedSession());
    await sleep(500);

    state.shopName = '本机新改';
    state.updatedAt = new Date(Date.parse('2026-12-21T12:00:00.000Z')).toISOString();
    env.fireAuth('TOKEN_REFRESHED', env.fixedSession());
    await sleep(100);
    assert.strictEqual(state.shopName, '本机新改');
  });

  await test('切到测试账号（暂停云端）：本机改动不上传、状态提示只存本机，手动同步被拒绝', async () => {
    const env = makeEnv(cloudRawWith('家庭超市', '2026-12-22T08:00:00.000Z'));
    let state = localState(env, '家庭超市', '2026-12-01T00:00:00.000Z');
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', env.fixedSession());
    await sleep(600);
    const before = env.pushed.length;
    assert.ok(before >= 1, '家庭账号正常时会上传');

    env.sandbox.SMCloud.suspend();
    assert.ok(env.sandbox.SMCloud.isSuspended());
    assert.ok(/测试账号/.test(env.sandbox.SMCloud.statusText()));
    assert.strictEqual(env.sandbox.SMCloud.statusClass(), 'warn');

    // 测试账号里随便改 + 标记改动 + 页面隐藏触发 flush，都不能发到云端
    state = localState(env, '测试超市', new Date().toISOString());
    env.sandbox.SMCloud.markDirty();
    env.winHandlers.pagehide();
    await sleep(1800);
    assert.strictEqual(env.pushed.length, before, '测试账号的改动不能写入云端');

    let rejected = false;
    try { await env.sandbox.SMCloud.syncNow(); } catch (e) { rejected = true; }
    assert.ok(rejected, '测试账号手动同步应被拒绝');
    assert.ok(/测试账号/.test(env.sandbox.SMCloud.statusText()));
  });

  await test('切回家庭账号（恢复云端）：不重新登录，重新拉取并把家庭账本同步上去', async () => {
    const env = makeEnv(cloudRawWith('家庭超市', '2026-12-22T08:00:00.000Z'));
    let state = localState(env, '家庭超市', '2026-12-01T00:00:00.000Z');
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', env.fixedSession());
    await sleep(600);
    const pushedBefore = env.pushed.length;
    const signInsBefore = env.signInCalls.length;

    env.sandbox.SMCloud.suspend();
    state = localState(env, '测试超市', new Date().toISOString());
    env.sandbox.SMCloud.markDirty();
    await sleep(100);

    // 模拟 App 切回家庭账本后恢复同步
    state = localState(env, '家庭超市', new Date().toISOString());
    env.sandbox.SMCloud.resume();
    await sleep(700);

    assert.strictEqual(env.signInCalls.length, signInsBefore, '已登录状态直接复用，不重新登录');
    assert.ok(env.pushed.length > pushedBefore, '恢复后应把家庭账本重新上传');
    assert.strictEqual(env.pushed[env.pushed.length - 1].p_shop.name, '家庭超市', '上传的是家庭账本，不是测试数据');
    assert.strictEqual(state.shopName, '家庭超市');
  });

  await test('测试账号期间，暂停前还在路上的云端结果会被丢弃，不会覆盖测试账本', async () => {
    const env = makeEnv(cloudRawWith('家庭超市', '2026-12-22T08:00:00.000Z'));
    let state = localState(env, '家庭超市', '2026-12-01T00:00:00.000Z');
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.holdNextPull();
    env.fireAuth('INITIAL_SESSION', env.fixedSession());
    await sleep(60);

    env.sandbox.SMCloud.suspend(); // 用户切到测试账号
    state = localState(env, '测试超市', new Date().toISOString());
    env.releasePull();             // 旧的云端响应这时才回来
    await sleep(300);

    assert.strictEqual(state.shopName, '测试超市', '旧结果不能覆盖测试账号');
    assert.strictEqual(env.pushed.length, 0, '也不应触发上传');
  });

  await test('云端 AI 识别：带登录令牌调用识别函数，返回结构化结果', async () => {
    const env = makeEnv(cloudRawWith('家庭超市', '2026-12-22T08:00:00.000Z'));
    const calls = [];
    env.sandbox.fetch = async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true, status: 200,
        json: async () => ({
          result: { supplier: '测试供应商', amount: 100, items: [{ name: '大米', qty: 2, unit: '袋', price: 50 }] },
          model: 'deepseek-flash'
        })
      };
    };
    const out = await env.sandbox.SMCloud.recognizeReceipt('data:image/jpeg;base64,AAAA', { today: '2026-12-22', suppliers: ['测试供应商'] });
    assert.strictEqual(out.result.supplier, '测试供应商');
    assert.strictEqual(out.model, 'deepseek-flash');
    assert.strictEqual(calls.length, 1);
    assert.ok(/\/functions\/v1\/vision-receipt$/.test(calls[0].url), '调用应指向识别云函数：' + calls[0].url);
    assert.strictEqual(calls[0].init.headers.apikey, env.sandbox.SMCloudConfig.key);
    assert.strictEqual(calls[0].init.headers.Authorization, 'Bearer fake-token');
    const body = JSON.parse(calls[0].init.body);
    assert.strictEqual(body.image, 'data:image/jpeg;base64,AAAA');
    assert.deepStrictEqual(body.suppliers, ['测试供应商']);
    assert.strictEqual(body.today, '2026-12-22');
  });

  await test('云端 AI 识别：没有会话时先静默登录拿令牌；服务端报错信息能带回页面', async () => {
    const env = makeEnv(cloudRawWith('家庭超市', '2026-12-22T08:00:00.000Z'));
    env.client.auth.getSession = async () => ({ data: { session: null } });
    env.sandbox.fetch = async () => ({
      ok: false, status: 402,
      json: async () => ({ error: 'upstream_balance', message: 'DeepSeek 余额不足，请充值后再试' })
    });
    let errMsg = '';
    try { await env.sandbox.SMCloud.recognizeReceipt('data:image/jpeg;base64,AAAA', {}); }
    catch (e) { errMsg = e.message; }
    assert.ok(env.signInCalls.length >= 1, '没有会话时应静默用固定账号登录');
    assert.ok(/余额不足/.test(errMsg), '应带出服务端提示：' + errMsg);
  });

  await test('云端 AI 识别：服务端一直不返回会按时超时，页面能自动改用本机识别', async () => {
    const env = makeEnv(cloudRawWith('家庭超市', '2026-12-22T08:00:00.000Z'));
    env.sandbox.fetch = () => new Promise(() => {});
    const t0 = Date.now();
    let errMsg = '';
    try { await env.sandbox.SMCloud.recognizeReceipt('data:image/jpeg;base64,AAAA', { timeoutMs: 80 }); }
    catch (e) { errMsg = e.message; }
    const dt = Date.now() - t0;
    assert.ok(/超过|超时/.test(errMsg), '超时应给出明确提示：' + errMsg);
    assert.ok(dt < 1500, '超时不应等太久，实际 ' + dt + 'ms');
  });

  await test('云端 AI 识别：登录状态一直拿不到时也会超时，不会永远停在“正在识别”', async () => {
    const env = makeEnv(cloudRawWith('家庭超市', '2026-12-22T08:00:00.000Z'));
    env.client.auth.getSession = () => new Promise(() => {});
    let errMsg = '';
    let tokenMsg = '';
    try { await env.sandbox.SMCloud.getAccessToken(60); } catch (e) { tokenMsg = e.message; }
    assert.ok(/超时/.test(tokenMsg), '取令牌应有超时：' + tokenMsg);
    const t0 = Date.now();
    try { await env.sandbox.SMCloud.recognizeReceipt('data:image/jpeg;base64,AAAA', { timeoutMs: 100 }); }
    catch (e) { errMsg = e.message; }
    assert.ok(/超过|超时/.test(errMsg), '识别应在总超时内结束：' + errMsg);
    assert.ok(Date.now() - t0 < 1500, '不应等太久');
    assert.strictEqual(env.signInCalls.length, 0, 'getSession 卡住时不应再尝试登录');
  });

  await test('云端一句话记账：带登录令牌调用 text-entry，返回结构化记录', async () => {
    const env = makeEnv(cloudRawWith('家庭超市', '2026-12-22T08:00:00.000Z'));
    const calls = [];
    env.sandbox.fetch = async (url, init) => {
      calls.push({ url, init });
      return {
        ok: true, status: 200,
        json: async () => ({
          entries: [
            { type: 'income', date: '2026-12-22', cash: 1060, wechat: 1800, alipay: 0, other: 0, statedTotal: 2860, unsplit: false },
            { type: 'delivery', date: '2026-12-22', customer: '老王', amount: 320, settled: false, settleDate: '', note: '' }
          ],
          model: 'deepseek-flash'
        })
      };
    };
    const out = await env.sandbox.SMCloud.parseEntryText('今天卖了2860，微信1800，给老王送了320', {
      today: '2026-12-22', customers: ['老王'], suppliers: ['鲜丰蔬菜']
    });
    assert.strictEqual(out.entries.length, 2);
    assert.strictEqual(out.entries[0].wechat, 1800);
    assert.strictEqual(out.entries[1].customer, '老王');
    assert.strictEqual(calls.length, 1);
    assert.ok(/\/functions\/v1\/text-entry$/.test(calls[0].url), '调用应指向 text-entry 云函数：' + calls[0].url);
    assert.strictEqual(calls[0].init.headers.apikey, env.sandbox.SMCloudConfig.key);
    assert.strictEqual(calls[0].init.headers.Authorization, 'Bearer fake-token');
    const body = JSON.parse(calls[0].init.body);
    assert.strictEqual(body.text, '今天卖了2860，微信1800，给老王送了320');
    assert.strictEqual(body.today, '2026-12-22');
    assert.deepStrictEqual(body.customers, ['老王']);
    assert.deepStrictEqual(body.suppliers, ['鲜丰蔬菜']);
  });

  await test('云端一句话记账：服务端报错信息能带回页面（页面据此降级本机解析）', async () => {
    const env = makeEnv(cloudRawWith('家庭超市', '2026-12-22T08:00:00.000Z'));
    env.sandbox.fetch = async () => ({
      ok: false, status: 429,
      json: async () => ({ error: 'upstream_busy', message: 'AI 识别太忙了，请稍后重试' })
    });
    let errMsg = '', errCode = '';
    try { await env.sandbox.SMCloud.parseEntryText('今天卖了2860', {}); }
    catch (e) { errMsg = e.message; errCode = e.code; }
    assert.ok(/太忙/.test(errMsg), '应带出服务端提示：' + errMsg);
    assert.strictEqual(errCode, 'upstream_busy');
  });

  await test('云端一句话记账：服务端一直不返回会按时超时', async () => {
    const env = makeEnv(cloudRawWith('家庭超市', '2026-12-22T08:00:00.000Z'));
    env.sandbox.fetch = () => new Promise(() => {});
    const t0 = Date.now();
    let errMsg = '';
    try { await env.sandbox.SMCloud.parseEntryText('今天卖了2860', { timeoutMs: 80 }); }
    catch (e) { errMsg = e.message; }
    assert.ok(/超过|超时/.test(errMsg), '超时应给出明确提示：' + errMsg);
    assert.ok(Date.now() - t0 < 1500, '超时不应等太久，实际 ' + (Date.now() - t0) + 'ms');
  });

  console.log('\n全部 ' + passed + ' 项云端同步测试通过');
  process.exit(0); // 沙箱里的 60 秒轮询定时器会挂住事件循环，测试跑完直接退出
})().catch((err) => { console.error(err); process.exit(1); });
