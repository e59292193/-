/* 运行：node tests/cloud.test.js —— 校验云端同步的关键行为（用假的 Supabase 客户端，不联网）
 * 重点回归：改完店名马上退出，下次打开不能被云端旧店名覆盖回去。 */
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
  const authCbs = [];
  const winHandlers = {};
  const docHandlers = {};

  const client = {
    auth: {
      onAuthStateChange: (cb) => { authCbs.push(cb); },
      signInWithPassword: async () => ({ data: {}, error: null }),
      signUp: async () => ({ data: {}, error: null }),
      signOut: async () => ({ error: null })
    },
    rpc: async (name, payload) => {
      if (name === 'get_ledger') return { data: JSON.parse(JSON.stringify(cloudRaw)), error: null };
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
    sandbox, client, pushed, authCbs, winHandlers, docHandlers, cloudRaw,
    fireAuth: (event, session) => authCbs.forEach((cb) => cb(event, session)),
    setServerTime: (t) => { serverTime = t; }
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

(async function run() {
  const session = { user: { id: 'u1', email: 'a@b.c' } };

  console.log('云端同步 · 店名冲突合并');

  await test('本机刚改的店名更新：不被云端旧店名覆盖，并重新上传', async () => {
    const env = makeEnv(cloudRawWith('老名字超市', '2026-12-21T10:00:00.000Z'));
    const start = Date.parse('2026-12-21T10:00:00.000Z');
    env.setServerTime(start);

    const local = env.sandbox.SMStore.emptyState('2026-12-01T00:00:00.000Z');
    local.onboarded = true;
    local.shopName = '新名字超市';
    local.updatedAt = '2026-12-22T09:00:00.000Z'; // 本机刚改完

    let state = local;
    env.sandbox.SMCloud.init({
      getState: () => state,
      setState: (next) => { state = next; },
      onStatus: () => {}
    });
    // 本机时钟与服务器时间不同步也不影响：只比较“本机改动时间 vs 云端更新时间”
    env.setServerTime(Date.parse('2026-12-22T01:00:00.000Z'));
    env.fireAuth('INITIAL_SESSION', session);
    await sleep(500);

    assert.strictEqual(state.shopName, '新名字超市', '合并后店名应保留本机新改的');
    assert.ok(env.pushed.length >= 1, '应把合并结果上传云端');
    assert.strictEqual(env.pushed[env.pushed.length - 1].p_shop.name, '新名字超市');
  });

  await test('云端店名是后来在另一台设备改的：以云端为准', async () => {
    const env = makeEnv(cloudRawWith('云端新名', '2026-12-22T08:00:00.000Z'));
    env.setServerTime(Date.parse('2026-12-22T08:30:00.000Z'));

    const local = env.sandbox.SMStore.emptyState('2026-12-01T00:00:00.000Z');
    local.onboarded = true;
    local.shopName = '本机旧名';
    local.updatedAt = '2026-12-21T09:00:00.000Z';

    let state = local;
    env.sandbox.SMCloud.init({
      getState: () => state,
      setState: (next) => { state = next; },
      onStatus: () => {}
    });
    env.fireAuth('INITIAL_SESSION', session);
    await sleep(500);

    assert.strictEqual(state.shopName, '云端新名');
  });

  await test('本机是非默认名、云端还是默认名：保留本机名字', async () => {
    const env = makeEnv(cloudRawWith('我家超市', '2026-12-22T08:00:00.000Z'));
    const local = env.sandbox.SMStore.emptyState('2026-12-01T00:00:00.000Z');
    local.onboarded = true;
    local.shopName = '幸福超市';
    local.updatedAt = '2026-12-21T09:00:00.000Z';

    let state = local;
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', session);
    await sleep(400);
    assert.strictEqual(state.shopName, '幸福超市');
  });

  await test('页面隐藏/退出前，未上传的改动会立即同步', async () => {
    const env = makeEnv(cloudRawWith('我家超市', '2026-12-21T10:00:00.000Z'));
    let state = env.sandbox.SMStore.emptyState('2026-12-01T00:00:00.000Z');
    state.onboarded = true;
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', session);
    await sleep(500);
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
    let state = env.sandbox.SMStore.emptyState('2026-12-01T00:00:00.000Z');
    state.onboarded = true;
    env.sandbox.SMCloud.init({ getState: () => state, setState: (n) => { state = n; }, onStatus: () => {} });
    env.fireAuth('INITIAL_SESSION', session);
    await sleep(400);

    state.shopName = '本机新改';
    state.updatedAt = new Date(Date.parse('2026-12-21T12:00:00.000Z')).toISOString();
    env.fireAuth('TOKEN_REFRESHED', session);
    await sleep(100);
    assert.strictEqual(state.shopName, '本机新改');
  });

  console.log('\n全部 ' + passed + ' 项云端同步测试通过');
  process.exit(0); // 沙箱里的 60 秒轮询定时器会挂住事件循环，测试跑完直接退出
})().catch((err) => { console.error(err); process.exit(1); });
