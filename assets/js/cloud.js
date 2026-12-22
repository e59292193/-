/*!
 * 我家超市账本 · 云端同步（Supabase）
 * 依赖：assets/vendor/supabase-js.js、assets/js/cloud-config.js、assets/js/store.js
 *
 * 约定：
 *   1. 全家只用一个固定家庭账号（配置在 cloud-config.js），打开页面自动登录，不用手动输入；
 *   2. 登录状态由 supabase-js 保存在本机 localStorage，令牌过期会自动续期；续不上时用固定账号静默重登；
 *   3. 登录后首次同步：本机账本与云端账本取并集，避免旧设备数据丢失；
 *   4. 之后云端为准：本机每次改动自动覆盖写云端；其他设备改动则拉取覆盖本机；
 *   5. 所有读写都通过后端 RPC 的 auth.uid() 校验，只能访问自己的账本。
 */
(function (global) {
  'use strict';

  var cfg = global.SMCloudConfig;
  var S = global.SMStore;
  var hasFixedAccount = !!(cfg && cfg.account && cfg.password);

  function noop() {}
  function stub(reason) {
    global.SMCloud = {
      isConfigured: function () { return false; },
      hasFixedAccount: function () { return false; },
      getAccountEmail: function () { return ''; },
      init: noop, markDirty: noop, syncNow: noop, autoSignIn: function () { return Promise.resolve(false); },
      suspend: noop, resume: noop, isSuspended: function () { return false; },
      getAccessToken: function () { return Promise.reject(new Error('未配置云端')); },
      recognizeReceipt: function () { return Promise.reject(new Error('未配置云端')); },
      parseEntryText: function () { return Promise.reject(new Error('未配置云端')); },
      getStatus: function () { return { state: 'local', message: reason || '未配置云端' }; },
      statusText: function () { return reason || '未配置云端'; },
      statusClass: function () { return 'warn'; },
      getUser: function () { return null; },
      getLastSyncedAt: function () { return ''; }
    };
  }

  if (!cfg || !cfg.url || !cfg.key || !global.supabase || !global.supabase.createClient) {
    stub('云端组件未加载，当前只保存在本机');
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
    stub('云端初始化失败，当前只保存在本机');
    return;
  }

  var ctx = {
    user: null,
    status: hasFixedAccount
      ? { state: 'syncing', message: '正在连接云端…' }
      : { state: 'local', message: '未登录，数据只保存在这台设备上' },
    lastSyncedAt: '',      // 最后一次写入云端的时间（后端返回，UTC ISO）
    lastCloudUpdate: '',   // 最近一次读到的云端更新时间
    firstPullDone: false,
    pulling: false,
    getState: null,
    setState: null,
    onStatus: null,
    dirty: false,
    timer: null,
    running: false,
    queued: false,
    pollTimer: null,
    signingIn: false,
    enabled: true,         // 测试账号时 suspend() 置为 false，不再读写云端
    epoch: 0,              // 每次暂停/恢复加一，用来丢弃切换前还在路上的请求结果
    autoFail: 0,
    autoTimer: null,
    pullTimer: null,
    unloadBound: false,
    hooks: null
  };

  function clone(v) { return JSON.parse(JSON.stringify(v)); }

  function setStatus(state, message) {
    ctx.status = { state: state, message: message };
    if (typeof ctx.onStatus === 'function') {
      try { ctx.onStatus(ctx.status); } catch (e) {}
    }
  }

  function isFixedUser(user) {
    if (!hasFixedAccount) return true;
    return String((user && user.email) || '').toLowerCase() === String(cfg.account).trim().toLowerCase();
  }

  /** 把 Supabase 的错误翻译成大白话 */
  function friendlyError(error, fallback) {
    var msg = error && (error.message || error.msg) ? String(error.message || error.msg) : (fallback || '同步失败，请稍后再试');
    if (/invalid login credentials|invalid.*password|email not confirmed/i.test(msg)) {
      msg = hasFixedAccount ? '云端账号登录不上，账本已保存在本机' : '邮箱或密码不对，或者邮箱还没确认';
    }
    else if (/user already registered|already exists|duplicate key/i.test(msg)) msg = '这个邮箱已经注册过了，请直接登录';
    else if (/password.*(short|weak)/i.test(msg)) msg = '密码太短了';
    else if (/rate limit|email rate/i.test(msg)) msg = '操作太频繁了，请过一会儿再试';
    else if (/failed to fetch|network|fetch failed|timeout|load failed|networkerror/i.test(msg)) msg = '暂时连不上云端，账本已保存在本机';
    else if (/请先登录/i.test(msg)) msg = '登录已过期，正在自动重新登录';
    else if (/JWT|token|401/i.test(msg)) msg = '登录已过期，正在自动重新登录';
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
      var cloudTs = Date.parse(out.updatedAt || '') || 0;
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
    if (!ctx.enabled || !ctx.user || !ctx.getState) return Promise.resolve();
    var epoch = ctx.epoch;
    var data = ctx.getState();
    setStatus('syncing', '正在同步到云端…');
    return client.rpc('sync_ledger', payloadFrom(data)).then(function (res) {
      if (!ctx.enabled || epoch !== ctx.epoch) return;
      if (res.error) throw new Error(friendlyError(res.error));
      ctx.lastSyncedAt = (res.data && res.data.syncedAt) || '';
      ctx.dirty = false;
      setStatus('synced', '已连接云端 · 账本会自动保存（' + shortTime(ctx.lastSyncedAt) + ' 已同步）');
    }).catch(function (err) {
      if (!ctx.enabled || epoch !== ctx.epoch) return;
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
    if (!ctx.enabled || !ctx.user) return Promise.resolve();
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
    if (!ctx.enabled || !ctx.user) return;
    ctx.dirty = true;
    setStatus('pending', '有改动，稍后自动同步');
    clearTimeout(ctx.timer);
    ctx.timer = setTimeout(flush, 1500);
  }

  function adoptCloud(raw, isFirst) {
    if (!ctx.enabled || !ctx.getState || !ctx.setState) return;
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
    if (!ctx.enabled) return;
    var u = session && session.user ? session.user : null;
    if (!u) return;
    var sameUser = ctx.user && ctx.user.id === u.id;
    ctx.user = u;
    if (sameUser && (ctx.firstPullDone || ctx.pulling)) return; // 已拉取或正在拉取，不重复覆盖本机
    ctx.pulling = true;
    var epoch = ctx.epoch;
    clearTimeout(ctx.pullTimer);
    setStatus('syncing', ctx.firstPullDone ? '正在读取云端账本…' : '正在打开云端账本…');
    pull().then(function (raw) {
      if (!ctx.enabled || epoch !== ctx.epoch) return;
      ctx.pulling = false;
      ctx.autoFail = 0;
      adoptCloud(raw, !ctx.firstPullDone);
      if (!ctx.lastSyncedAt) setStatus('synced', '已连接云端 · 账本会自动保存');
    }).catch(function (err) {
      if (!ctx.enabled || epoch !== ctx.epoch) return;
      ctx.pulling = false;
      var msg = friendlyError(err, '读取云端账本失败，稍后自动重试');
      setStatus('error', msg);
      if (/登录已过期|重新登录|请先登录/.test(msg)) {
        // 会话失效：退出旧会话后自动用固定账号重新登录
        client.auth.signOut().then(function () { autoSignIn(); }, function () { autoSignIn(); });
        return;
      }
      clearTimeout(ctx.pullTimer);
      ctx.pullTimer = setTimeout(function () {
        if (ctx.enabled && ctx.user && !ctx.pulling) onSignedIn({ user: ctx.user });
      }, 8000);
    });
    if (!ctx.pollTimer) {
      ctx.pollTimer = setInterval(function () {
        if (!ctx.enabled || !ctx.user || ctx.dirty || ctx.running) return;
        pull().then(function (raw) {
          if (!ctx.enabled) return;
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
    ctx.pulling = false;
    ctx.firstPullDone = false;
    ctx.lastSyncedAt = '';
    ctx.lastCloudUpdate = '';
    ctx.dirty = false;
    clearTimeout(ctx.timer);
    clearTimeout(ctx.pullTimer);
    setStatus('local', '未连接云端，账本已保存在本机');
  }

  function scheduleAutoSignIn() {
    if (!ctx.enabled || !hasFixedAccount || ctx.user) return;
    clearTimeout(ctx.autoTimer);
    var delay = Math.min(30000, 3000 * Math.pow(2, Math.max(0, ctx.autoFail - 1)));
    ctx.autoTimer = setTimeout(function () {
      if (ctx.enabled && !ctx.user && !ctx.signingIn) autoSignIn();
    }, delay);
  }

  /** 用配置里的家庭固定账号静默登录；成功后会触发 onSignedIn 拉取账本 */
  function autoSignIn() {
    if (!ctx.enabled || !hasFixedAccount) return Promise.resolve(false);
    if (ctx.signingIn) return Promise.resolve(false);
    ctx.signingIn = true;
    var epoch = ctx.epoch;
    clearTimeout(ctx.autoTimer);
    if (!ctx.user) setStatus('syncing', '正在连接云端…');
    return client.auth.signInWithPassword({ email: cfg.account, password: cfg.password })
      .then(function (res) {
        if (epoch !== ctx.epoch) return false;
        ctx.signingIn = false;
        if (res && res.error) throw res.error;
        ctx.autoFail = 0;
        // 正常情况下会收到 SIGNED_IN 事件；这里兜底，确保一定会拉取
        if (res && res.data && res.data.session) onSignedIn(res.data.session);
        return true;
      })
      .catch(function () {
        if (epoch !== ctx.epoch) return false;
        ctx.signingIn = false;
        ctx.autoFail += 1;
        if (!ctx.user) setStatus('error', '暂时连不上云端，账本已保存在本机，联网后会自动重试');
        scheduleAutoSignIn();
        return false;
      });
  }

  function handleAuthEvent(event, session) {
    if (!ctx.enabled) return; // 测试账号：暂停一切云端会话处理
    if (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') {
      var u = session && session.user ? session.user : null;
      if (!u) {
        if (event === 'INITIAL_SESSION' && hasFixedAccount && !ctx.user) autoSignIn();
        return;
      }
      if (!isFixedUser(u)) {
        // 浏览器里残留了别的账号的登录状态：退出后自动改用家庭固定账号
        client.auth.signOut().then(function () { autoSignIn(); }, function () { autoSignIn(); });
        return;
      }
      onSignedIn(session);
    } else if (event === 'SIGNED_OUT') {
      onSignedOut();
      if (hasFixedAccount) autoSignIn(); // 会话失效 / 被退出后立刻静默重登
    }
  }

  var api = {
    isConfigured: function () { return true; },
    hasFixedAccount: function () { return hasFixedAccount; },
    getAccountEmail: function () { return hasFixedAccount ? String(cfg.account) : ''; },

    init: function (opts) {
      opts = opts || {};
      ctx.getState = opts.getState || null;
      ctx.setState = opts.setState || null;
      ctx.onStatus = opts.onStatus || null;
      ctx.hooks = opts;
      client.auth.onAuthStateChange(function (event, session) {
        if (event === 'TOKEN_REFRESHED') return; // 只是续期，不是新登录，不重新拉取覆盖本机
        // 回调里不直接调用其它 Supabase 方法，避免 auth 客户端锁死
        setTimeout(function () { handleAuthEvent(event, session); }, 0);
      });
      // 手机切到后台 / 关闭页面前，把还没上传的改动立刻发出去
      if (!ctx.unloadBound) {
        ctx.unloadBound = true;
        if (global.addEventListener) {
          global.addEventListener('pagehide', function () {
            if (ctx.enabled && ctx.user && ctx.dirty) flush();
          });
          global.addEventListener('online', function () {
            if (ctx.enabled && hasFixedAccount && !ctx.user && !ctx.signingIn) autoSignIn();
          });
        }
        if (typeof document !== 'undefined' && document.addEventListener) {
          document.addEventListener('visibilitychange', function () {
            if (document.visibilityState === 'hidden') {
              if (ctx.enabled && ctx.user && ctx.dirty) flush();
            } else if (ctx.enabled && hasFixedAccount && !ctx.user && !ctx.signingIn) {
              autoSignIn();
            }
          });
        }
      }
    },

    getUser: function () { return ctx.user; },
    getStatus: function () { return ctx.status; },
    getLastSyncedAt: function () { return ctx.lastSyncedAt; },

    statusText: function () {
      if (!ctx.enabled) return '测试账号：不同步云端，只保存在本机';
      var s = ctx.status;
      if (s.state === 'synced') return s.message;
      if (s.state === 'syncing') return s.message;
      if (s.state === 'pending') return s.message;
      if (s.state === 'error') return s.message;
      if (s.state === 'offline') return s.message;
      return '未连接云端，账本已保存在本机';
    },

    statusClass: function () {
      if (!ctx.enabled) return 'warn';
      return ctx.status.state === 'error' ? 'warn' : (ctx.status.state === 'local' ? 'warn' : 'ok');
    },

    /** 暂停云端同步（切到测试账号时调用）：停止定时器、忽略在途请求，不再读写云端 */
    suspend: function () {
      ctx.enabled = false;
      ctx.epoch += 1;
      ctx.dirty = false;
      ctx.queued = false;
      ctx.pulling = false;
      ctx.signingIn = false;
      clearTimeout(ctx.timer);
      clearTimeout(ctx.autoTimer);
      clearTimeout(ctx.pullTimer);
      setStatus('local', '测试账号：不同步云端，只保存在本机');
    },

    /** 恢复云端同步（切回家庭账号时调用）：重新拉取并合并家庭账本 */
    resume: function () {
      if (ctx.enabled) return;
      ctx.enabled = true;
      ctx.epoch += 1;
      ctx.firstPullDone = false;
      ctx.lastSyncedAt = '';
      ctx.lastCloudUpdate = '';
      ctx.dirty = false;
      ctx.queued = false;
      ctx.pulling = false;
      ctx.autoFail = 0;
      setStatus('syncing', '正在连接云端…');
      if (ctx.user) onSignedIn({ user: ctx.user });
      else autoSignIn();
    },

    isSuspended: function () { return !ctx.enabled; },

    /**
     * 取当前登录令牌（用于调用云端 AI 识别函数）。
     * 没登录时用家庭固定账号静默登录一次拿令牌；只做身份校验，不触发账本同步（测试账号也不受影响）。
     */
    getAccessToken: function (timeoutMs) {
      var waitMs = typeof timeoutMs === 'number' && timeoutMs > 0 ? Math.min(timeoutMs, 8000) : 8000;
      return new Promise(function (resolve, reject) {
        var settled = false;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          reject(new Error('登录状态超时'));
        }, waitMs);
        function done(err, token) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (err) reject(err); else resolve(token);
        }
        var p;
        try { p = client.auth.getSession(); }
        catch (e) { done(new Error('登录状态不可用')); return; }
        Promise.resolve(p).then(function (res) {
          var session = res && res.data && res.data.session;
          if (session && session.access_token) { done(null, session.access_token); return null; }
          return client.auth.signInWithPassword({ email: cfg.account, password: cfg.password }).then(function (r2) {
            if (r2 && r2.error) { done(new Error('登录状态不可用')); return; }
            var token = r2 && r2.data && r2.data.session ? r2.data.session.access_token : '';
            if (!token) { done(new Error('登录状态不可用')); return; }
            done(null, token);
          });
        }).catch(function () { done(new Error('登录状态不可用')); });
      });
    },

    /**
     * 调用云端 AI（DeepSeek）识别货单照片；image 为 data:image/jpeg;base64,... 的 data URL。
     * 有硬超时（默认 20 秒）：网络卡住 / 服务端长时间不返回也会 reject，页面据此自动改用本机识别，不会一直转圈。
     */
    recognizeReceipt: function (image, opts) {
      opts = opts || {};
      var timeoutMs = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : 20000;
      var url = cfg.url.replace(/\/+$/, '') + '/functions/v1/vision-receipt';
      return new Promise(function (resolve, reject) {
        var settled = false;
        var ac = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          if (ac) { try { ac.abort(); } catch (e) {} }
          var te = new Error('AI 识别超过 ' + Math.round(timeoutMs / 1000) + ' 秒没出结果');
          te.code = 'timeout';
          reject(te);
        }, timeoutMs);
        function done(err, data) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (err) reject(err); else resolve(data);
        }
        api.getAccessToken(Math.max(1500, Math.min(8000, Math.floor(timeoutMs / 2)))).then(function (token) {
          if (settled) return null;
          var init = {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: cfg.key,
              Authorization: 'Bearer ' + token
            },
            body: JSON.stringify({
              image: image,
              today: opts.today || '',
              suppliers: opts.suppliers || []
            })
          };
          if (ac) init.signal = ac.signal;
          return global.fetch(url, init).then(function (res) {
            if (settled) return null;
            return res.json().catch(function () { return {}; }).then(function (data) {
              if (!res.ok) {
                var err = new Error((data && data.message) || 'AI 识别失败');
                err.code = (data && data.error) || ('http_' + res.status);
                throw err;
              }
              return data;
            });
          });
        }).then(function (data) {
          if (data !== null) done(null, data);
        }).catch(function (err) {
          if (settled) return;
          if (err && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
            var te = new Error('AI 识别超过 ' + Math.round(timeoutMs / 1000) + ' 秒没出结果');
            te.code = 'timeout';
            done(te);
          } else {
            done(err || new Error('AI 识别失败'));
          }
        });
      });
    },

    /**
     * 调用云端 AI（DeepSeek）把一句话拆成记账记录（每日收入 / 送货 / 进货 / 收欠款）。
     * 有硬超时（默认 8 秒），失败或超时 reject，页面据此自动改用本机解析，不会一直转圈。
     */
    parseEntryText: function (text, opts) {
      opts = opts || {};
      var timeoutMs = typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0 ? opts.timeoutMs : 8000;
      var url = cfg.url.replace(/\/+$/, '') + '/functions/v1/text-entry';
      return new Promise(function (resolve, reject) {
        var settled = false;
        var ac = (typeof AbortController !== 'undefined') ? new AbortController() : null;
        var timer = setTimeout(function () {
          if (settled) return;
          settled = true;
          if (ac) { try { ac.abort(); } catch (e) {} }
          var te = new Error('AI 识别超过 ' + Math.round(timeoutMs / 1000) + ' 秒没出结果');
          te.code = 'timeout';
          reject(te);
        }, timeoutMs);
        function done(err, data) {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          if (err) reject(err); else resolve(data);
        }
        api.getAccessToken(Math.max(1500, Math.min(6000, Math.floor(timeoutMs / 2)))).then(function (token) {
          if (settled) return null;
          var init = {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              apikey: cfg.key,
              Authorization: 'Bearer ' + token
            },
            body: JSON.stringify({
              text: String(text || ''),
              today: opts.today || '',
              customers: opts.customers || [],
              suppliers: opts.suppliers || []
            })
          };
          if (ac) init.signal = ac.signal;
          return global.fetch(url, init).then(function (res) {
            if (settled) return null;
            return res.json().catch(function () { return {}; }).then(function (data) {
              if (!res.ok) {
                var err = new Error((data && data.message) || 'AI 识别失败');
                err.code = (data && data.error) || ('http_' + res.status);
                throw err;
              }
              return data;
            });
          });
        }).then(function (data) {
          if (data !== null) done(null, data);
        }).catch(function (err) {
          if (settled) return;
          if (err && (err.name === 'AbortError' || err.name === 'TimeoutError')) {
            var te = new Error('AI 识别超过 ' + Math.round(timeoutMs / 1000) + ' 秒没出结果');
            te.code = 'timeout';
            done(te);
          } else {
            done(err || new Error('AI 识别失败'));
          }
        });
      });
    },

    markDirty: markDirty,

    /** 手动“重新连接”：清掉失败计数，立刻用固定账号登录一次 */
    autoSignIn: function () {
      ctx.autoFail = 0;
      clearTimeout(ctx.autoTimer);
      return autoSignIn();
    },

    syncNow: function () {
      if (!ctx.enabled) return Promise.reject(new Error('测试账号不同步云端'));
      if (!ctx.user) return Promise.reject(new Error('还没连上云端'));
      ctx.dirty = true;
      return flush();
    }
  };

  global.SMCloud = api;
})(window);
