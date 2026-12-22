/*!
 * 我家超市账本 · 云端同步（Supabase）
 * 依赖：assets/vendor/supabase-js.js、assets/js/cloud-config.js、assets/js/store.js
 *
 * 约定：
 *   1. 未登录时完全离线，行为与原来一样（数据只在本机）；
 *   2. 登录后首次同步：本机账本与云端账本取并集，避免旧设备数据丢失；
 *   3. 之后云端为准：本机每次改动自动覆盖写云端；其他设备改动则拉取覆盖本机；
 *   4. 所有读写都通过后端 RPC 的 auth.uid() 校验，只能访问自己的账本。
 */
(function (global) {
  'use strict';

  var cfg = global.SMCloudConfig;
  var S = global.SMStore;

  function noop() {}
  function stub(reason) {
    global.SMCloud = {
      isConfigured: function () { return false; },
      init: noop, markDirty: noop, syncNow: noop,
      getStatus: function () { return { state: 'local', message: reason || '未配置云端' }; },
      statusText: function () { return reason || '未配置云端'; },
      getUser: function () { return null; },
      getLastSyncedAt: function () { return ''; },
      signIn: function () { return Promise.reject(new Error('未配置云端')); },
      signUp: function () { return Promise.reject(new Error('未配置云端')); },
      signOut: function () { return Promise.resolve(); }
    };
  }

  if (!cfg || !cfg.url || !cfg.key || !global.supabase || !global.supabase.createClient) {
    stub('云端组件未加载，当前仅保存在本机');
    return;
  }

  var client;
  try {
    client = global.supabase.createClient(cfg.url, cfg.key, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
  } catch (e) {
    stub('云端初始化失败，当前仅保存在本机');
    return;
  }

  var ctx = {
    user: null,
    status: { state: 'local', message: '未登录，数据只保存在这台设备上' },
    lastSyncedAt: '',      // 最后一次写入云端的时间（后端返回，UTC ISO）
    lastCloudUpdate: '',   // 最近一次读到的云端更新时间
    firstPullDone: false,
    getState: null,
    setState: null,
    onStatus: null,
    dirty: false,
    timer: null,
    running: false,
    queued: false,
    pollTimer: null,
    hooks: null
  };

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  function setStatus(state, message) {
    ctx.status = { state: state, message: message };
    if (typeof ctx.onStatus === 'function') {
      try { ctx.onStatus(ctx.status); } catch (e) {}
    }
  }

  /** 把 Supabase 的错误翻译成大白话 */
  function friendlyError(error, fallback) {
    var msg = error && (error.message || error.msg) ? String(error.message || error.msg) : (fallback || '同步失败，请稍后再试');
    if (/invalid login credentials|invalid.*password|email not confirmed/i.test(msg)) msg = '邮箱或密码不对，或者邮箱还没确认';
    else if (/user already registered|already exists|duplicate key/i.test(msg)) msg = '这个邮箱已经注册过了，请直接登录';
    else if (/password.*(short|weak)/i.test(msg)) msg = '密码太短了，请至少输入 6 位';
    else if (/rate limit|email rate/i.test(msg)) msg = '操作太频繁了，请过一会儿再试';
    else if (/failed to fetch|network|fetch failed|timeout|load failed/i.test(msg)) msg = '连不上网络，数据仍安全保存在本机';
    else if (/请先登录/i.test(msg)) msg = '登录已过期，请重新登录';
    else if (/JWT|token|401/i.test(msg)) msg = '登录已过期，请重新登录';
    return msg;
  }

  function stateFromCloud(raw) {
    var base = S.emptyState(new Date().toISOString());
    var shop = (raw && raw.shop) || {};
    base.shopName = shop.name || '我家超市';
    base.onboarded = true;
    base.createdAt = shop.createdAt || base.createdAt;
    base.updatedAt = shop.updatedAt || base.updatedAt;
    base.lastBackupAt = shop.lastBackupAt || '';
    base.daily = (raw && raw.daily) || {};
    base.deliveries = (raw && raw.deliveries) || [];
    base.customers = (raw && raw.customers) || [];
    base.suppliers = (raw && raw.suppliers) || [];
    base.purchases = (raw && raw.purchases) || [];
    return S.normalizeState(base);
  }

  /** 首次同步：本地与云端取并集，避免任一侧的数据丢失 */
  function mergeFirstPull(local, cloud) {
    var out = clone(cloud);
    var seen = {};
    out.deliveries.forEach(function (d) { seen[d.id] = true; });
    (local.deliveries || []).forEach(function (d) {
      if (!seen[d.id]) { out.deliveries.push(clone(d)); seen[d.id] = true; }
    });
    Object.keys(local.daily || {}).forEach(function (day) {
      if (!out.daily[day]) out.daily[day] = clone(local.daily[day]);
    });
    ['customers', 'suppliers', 'purchases'].forEach(function (key) {
      var seen = {};
      (out[key] || []).forEach(function (x) { seen[x.id] = true; });
      (local[key] || []).forEach(function (x) {
        if (!seen[x.id]) { out[key].push(clone(x)); seen[x.id] = true; }
      });
    });
    // 店名：两边都改过时，以最后改动的一边为准。
    // 之前只要云端不是默认名就无条件用云端，导致“刚改完店名、还没来得及上传就退出”时，
    // 下次打开会被云端旧名字覆盖回去。
    var DEFAULT_NAME = '我家超市';
    var localName = local.shopName && local.shopName !== DEFAULT_NAME ? local.shopName : '';
    var cloudName = out.shopName && out.shopName !== DEFAULT_NAME ? out.shopName : '';
    if (localName || cloudName) {
      var localTs = Date.parse(local.updatedAt || '') || 0;
      var cloudTs = Date.parse(cloud.updatedAt || '') || 0;
      if (localName && (!cloudName || localTs >= cloudTs)) out.shopName = localName;
      else out.shopName = cloudName;
    }
    out.onboarded = true;
    out.updatedAt = new Date().toISOString();
    return S.normalizeState(out);
  }

  function pull() {
    return client.rpc('get_ledger').then(function (res) {
      if (res.error) throw new Error(friendlyError(res.error));
      return res.data;
    });
  }

  function payloadFrom(state) {
    return {
      p_shop: {
        name: state.shopName || '我家超市',
        onboarded: true,
        lastBackupAt: state.lastBackupAt || ''
      },
      p_daily: state.daily || {},
      p_deliveries: state.deliveries || [],
      p_customers: state.customers || [],
      p_suppliers: state.suppliers || [],
      p_purchases: state.purchases || []
    };
  }

  function pushOnce() {
    if (!ctx.user || !ctx.getState) return Promise.resolve();
    var data = ctx.getState();
    setStatus('syncing', '正在同步到云端…');
    return client.rpc('sync_ledger', payloadFrom(data)).then(function (res) {
      if (res.error) throw new Error(friendlyError(res.error));
      ctx.lastSyncedAt = (res.data && res.data.syncedAt) || '';
      ctx.dirty = false;
      setStatus('synced', '已同步到云端 · ' + shortTime(ctx.lastSyncedAt));
    }).catch(function (err) {
      ctx.dirty = true;
      setStatus('error', friendlyError(err, '同步失败，稍后会自动重试'));
      // 失败后自动重试，避免一次断网就再也传不上去
      clearTimeout(ctx.timer);
      ctx.timer = setTimeout(flush, 8000);
    });
  }

  function shortTime(iso) {
    if (!iso) return '';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return ('0' + (d.getHours() % 24)).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  function flush() {
    if (!ctx.user) return Promise.resolve();
    if (ctx.running) { ctx.queued = true; return Promise.resolve(); }
    ctx.running = true;
    clearTimeout(ctx.timer);
    return pushOnce().then(function () {
      ctx.running = false;
      if (ctx.queued) {
        ctx.queued = false;
        if (ctx.dirty) return flush();
      }
    }, function () {
      ctx.running = false;
      ctx.queued = false;
    });
  }

  /** 本机账本有改动时调用（内部防抖 1.5 秒，避免连续输入产生大量请求） */
  function markDirty() {
    if (!ctx.user) return;
    ctx.dirty = true;
    setStatus('pending', '有改动，稍后自动同步');
    clearTimeout(ctx.timer);
    ctx.timer = setTimeout(flush, 1500);
  }

  function adoptCloud(raw, isFirst) {
    if (!ctx.getState || !ctx.setState) return;
    var cloud = stateFromCloud(raw);
    var next = isFirst ? mergeFirstPull(ctx.getState(), cloud) : cloud;
    ctx.setState(next);
    ctx.lastCloudUpdate = (raw && raw.shop && raw.shop.updatedAt) || '';
    if (isFirst) {
      ctx.firstPullDone = true;
      ctx.dirty = true;
      clearTimeout(ctx.timer);
      ctx.timer = setTimeout(flush, 300);
    }
  }

  function onSignedIn(session) {
    ctx.user = session && session.user ? session.user : null;
    if (!ctx.user) return;
    setStatus('syncing', '正在读取云端账本…');
    pull().then(function (raw) {
      adoptCloud(raw, !ctx.firstPullDone);
      if (!ctx.lastSyncedAt) setStatus('synced', '云端账本已读取');
    }).catch(function (err) {
      setStatus('error', friendlyError(err, '读取云端账本失败'));
    });
    if (!ctx.pollTimer) {
      ctx.pollTimer = setInterval(function () {
        if (!ctx.user || ctx.dirty || ctx.running) return;
        pull().then(function (raw) {
          var updated = (raw && raw.shop && raw.shop.updatedAt) || '';
          if (!ctx.lastSyncedAt || !updated) return;
          if (updated > ctx.lastSyncedAt && updated !== ctx.lastCloudUpdate) {
            adoptCloud(raw, false);
            setStatus('synced', '已拉取其他设备的改动');
          }
        }).catch(function () { /* 后台轮询失败不打扰用户 */ });
      }, 60000);
    }
  }

  function onSignedOut() {
    ctx.user = null;
    ctx.firstPullDone = false;
    ctx.lastSyncedAt = '';
    ctx.lastCloudUpdate = '';
    ctx.dirty = false;
    clearTimeout(ctx.timer);
    setStatus('local', '已退出登录，数据只保存在这台设备上');
  }

  var api = {
    isConfigured: function () { return true; },

    init: function (opts) {
      opts = opts || {};
      ctx.getState = opts.getState || null;
      ctx.setState = opts.setState || null;
      ctx.onStatus = opts.onStatus || null;
      ctx.hooks = opts;
      client.auth.onAuthStateChange(function (event, session) {
        if (event === 'TOKEN_REFRESHED') return; // 只是续期，不是新登录，不重新拉取覆盖本机
        if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION') {
          var uid = session && session.user ? session.user.id : null;
          // 同一账号重复触发时，拉取已完成就不再覆盖本机改动
          if (ctx.user && uid && ctx.user.id === uid && ctx.firstPullDone) return;
          onSignedIn(session);
        } else if (event === 'SIGNED_OUT') {
          onSignedOut();
        }
      });
      // 手机切到后台 / 关闭页面前，把还没上传的改动立刻发出去
      if (!ctx.unloadBound) {
        ctx.unloadBound = true;
        if (global.addEventListener) {
          global.addEventListener('pagehide', function () {
            if (ctx.user && ctx.dirty) flush();
          });
        }
        if (typeof document !== 'undefined' && document.addEventListener) {
          document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden' && ctx.user && ctx.dirty) flush();
          });
        }
      }
    },

    getUser: function () { return ctx.user; },
    getStatus: function () { return ctx.status; },
    getLastSyncedAt: function () { return ctx.lastSyncedAt; },

    statusText: function () {
      var s = ctx.status;
      if (s.state === 'synced') return s.message;
      if (s.state === 'syncing') return s.message;
      if (s.state === 'pending') return s.message;
      if (s.state === 'error') return s.message;
      if (s.state === 'offline') return s.message;
      return '未登录，数据只保存在这台设备上';
    },

    statusClass: function () {
      return ctx.status.state === 'error' ? 'warn' : (ctx.status.state === 'local' ? 'warn' : 'ok');
    },

    markDirty: markDirty,

    syncNow: function () {
      if (!ctx.user) return Promise.reject(new Error('请先登录'));
      ctx.dirty = true;
      return flush();
    },

    signIn: function (email, password) {
      return client.auth.signInWithPassword({ email: email, password: password })
        .then(function (res) {
          if (res.error) throw new Error(friendlyError(res.error));
          return { ok: true };
        });
    },

    signUp: function (email, password) {
      return client.auth.signUp({
        email: email,
        password: password,
        options: { emailRedirectTo: global.location && location.origin && location.protocol !== 'file:' ? location.href.split('#')[0] : undefined }
      }).then(function (res) {
        if (res.error) throw new Error(friendlyError(res.error));
        return { ok: true, needsConfirmation: !(res.data && res.data.session) };
      });
    },

    signOut: function () {
      clearTimeout(ctx.timer);
      return client.auth.signOut().then(function (res) {
        if (res && res.error) throw new Error(friendlyError(res.error));
        onSignedOut();
        return { ok: true };
      });
    }
  };

  global.SMCloud = api;
})(window);
