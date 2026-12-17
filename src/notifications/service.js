/**
 * Notification service (main process): glues the engine (scheduler.js) to Electron and to the rest of the app.
 *   - OS popups (Notification), tray dot / taskbar overlay, click -> open the right page (login first when locked)
 *   - the notification centre (encrypted, inside the account file, 90 days)
 *   - e-mail channel through the existing Gmail queue
 *   - settings (stored in the small security file: no secrets there)
 * Everything the page may ask goes through the handlers in main.js, which validate every argument.
 */
'use strict';
const crypto = require('crypto');
const Cat = require('./catalog');
const Email = require('./email');
const { Engine, defaults, sanitize } = require('./scheduler');
const Core = require('../renderer/js/core.js');

const KEEP = 90 * 86400e3, MAX_ITEMS = 400, MAX_BUF = 100;
const PUBLIC_KEYS = ['master', 'trayKeep', 'startWithOs', 'startAsked', 'quiet', 'maxPopups', 'maxEmails', 'digest', 'privateEmail', 'sound', 'display', 'paydayWeekend', 'zakatDate'];

/** host: see main.js. Returns the public API of the service. */
function create(host) {
  const { app, Notification } = host;
  let doc = null, buffer = [], pendingOpen = null, unreadLocked = 0, lastJson = '', tickTimer = null, dotImg = null;
  const sec = host.sec;

  // settings live in sec.notif; a first run after an update keeps everything off the old behaviour (see migrate)
  const hadFile = !!(sec().name || sec().lastBackup || sec().mail);
  const store = sanitize(sec().notif);
  if (!sec().notif && hadFile) store.lastVersion = '1.0.0';        // an existing user: the first start of this version shows "What's new"
  sec().notif = store; lastJson = JSON.stringify(store);

  const fmt = () => {
    const cur = doc && doc.settings && doc.settings.currency || 'MAD', l = host.lang();
    let nf; try { nf = new Intl.NumberFormat(l, { style: 'currency', currency: cur }); } catch (_) { nf = new Intl.NumberFormat(l, { maximumFractionDigits: 2 }); }
    return { money: (n) => nf.format(n), date: (s) => { try { return new Intl.DateTimeFormat(l, { dateStyle: 'medium' }).format(Core.parseDate(s)); } catch (_) { return s; } } };
  };
  const winVisible = () => { const w = host.win(); return !!(w && !w.isDestroyed() && w.isVisible() && !w.isMinimized() && w.isFocused()); };
  const tell = (ch, payload) => { const w = host.win(); if (w && !w.isDestroyed() && !host.isLocked()) w.webContents.send(ch, payload); };

  // ---------- notification centre ----------
  const centerList = () => (host.acct() ? host.acct().nc : null);
  function prune(list, now) { const cut = now - KEEP; return list.filter((i) => i.t >= cut).slice(-MAX_ITEMS); }
  function unreadCount() { const l = centerList(); return l ? l.filter((i) => !i.read).length : unreadLocked; }
  function refreshBadge() {
    const n = unreadCount();
    try { host.setUnread(n); } catch (_) { /* tray is optional */ }
    tell('notif:changed', { unread: n });
  }
  function centerSink(it) {
    const a = host.acct(), now = host.now();
    if (a) { a.nc = prune(a.nc.concat([it]), now); try { host.saveAcct(); } catch (_) { /* ignore */ } }
    else { buffer.push(Object.assign({}, it, { act: null })); buffer = buffer.slice(-MAX_BUF); unreadLocked++; }
    refreshBadge();
    tell('notif:new', { id: it.id, type: it.type, confetti: !!it.confetti, sound: store.sound });
  }

  // ---------- OS popup ----------
  function osPopup(p) {
    if (host.isTest) { app.emit('mymoney-test-notif', p); return; }
    try {
      if (!Notification.isSupported()) return;
      const n = new Notification({ title: p.title, body: p.body, silent: !store.sound.on, icon: host.icon });
      n.on('click', () => open({ id: p.id, link: p.link || null, act: p.act || null }));
      n.show();
    } catch (_) { /* optional */ }
  }
  function popupSink(p) {
    const visible = winVisible();
    if (p.security) { osPopup(p); return; }
    if (store.display === 'popup' || !visible) osPopup(p);
    else if (store.display === 'both') osPopup(p);
    if (visible && (store.display === 'toast' || store.display === 'both')) tell('notif:toast', { title: p.title, body: p.body, type: p.type, id: p.id });
  }
  /** Click on a popup / "open" in the centre: show the window; when locked the page asks for the login first (password + 2FA rules). */
  function open(o) {
    pendingOpen = o && (o.link || o.act) ? { id: o.id || null, link: o.link || null } : null;
    host.showWin();
    if (!host.isLocked() && pendingOpen) { tell('notif:open', pendingOpen); pendingOpen = null; }
  }

  // ---------- e-mail ----------
  function emailSink(e) {
    const l = host.lang(), q = host.mailq();
    if (!q) return;
    const m = e.kind === 'digest' ? Email.digest(e.items, l) : Email.item(e.type, l, e.params, !!e.detailed, fmt());
    const key = e.kind === 'digest' ? 'digest:' + host.today() : e.key ? 'n:' + crypto.createHash('sha1').update(e.key).digest('hex').slice(0, 20) : null;
    const it = q.add({ type: 'n', lang: l, key, raw: m, vol: !!e.detailed });
    if (it) q.tick().catch(() => {});
  }

  const engine = new Engine({
    store, now: () => host.now(), getData: () => doc, lang: () => host.lang(), privatePopup: () => host.sec().privateNotifications !== false,
    mailOn: () => host.mailOn(), locked: () => host.isLocked(), fmt, ext: () => host.ext(),
    save: () => { const j = JSON.stringify(store); if (j !== lastJson) { lastJson = j; try { host.saveSec(); } catch (_) { /* ignore */ } } },
    sinks: { popup: popupSink, center: centerSink, email: emailSink, toast: () => {} },
  });

  // ---------- lifecycle ----------
  function tick(now, force) { if (!force && host.noTick && host.noTick()) return null; try { return engine.tick(now); } catch (_) { return null; } }
  function scheduleTick(ms = 800) { clearTimeout(tickTimer); tickTimer = setTimeout(() => { tickTimer = null; tick(); }, ms); if (tickTimer.unref) tickTimer.unref(); }
  function setData(d) {
    doc = d;
    if (!store.mig) {                                                // first run of this version: the old "desktop reminders" switch becomes the master switch
      store.mig = true; if (d && d.settings && d.settings.notifications === false) store.master = false;
      try { host.saveSec(); } catch (_) { /* ignore */ }
    }
    scheduleTick();
  }
  /** Lock / logout: keep only the private calendar in memory so reminders keep working; the data itself is dropped. */
  function onLock() { if (doc) engine.lockCache(); doc = null; unreadLocked = unreadLocked || 0; refreshBadge(); }
  function onUnlock() {
    const a = host.acct(); if (!a) return;
    if (buffer.length) { a.nc = prune(a.nc.concat(buffer), host.now()); buffer = []; }
    unreadLocked = 0; engine.unlocked(); a.nc = prune(a.nc, host.now()); refreshBadge();
  }
  /** After login: the version check ("MyMoney was updated" -> What's new) and a pending popup click. */
  function afterLogin(version) {
    let whatsNew = null;
    if (store.lastVersion !== version) {
      if (store.lastVersion) { engine.push('upd_done', { ver: version }, 'upd:done:' + version); whatsNew = version; }
      else { store.lastVersion = version; try { host.saveSec(); } catch (_) { /* ignore */ } }
    }
    const open = pendingOpen; pendingOpen = null;
    return { whatsNew, open };
  }
  function whatsNewSeen(version) { store.lastVersion = version; engine.env.save(); }
  function start() {
    const T = host.T;
    const timer = setInterval(() => tick(), T === 1 ? 60000 : 100); if (timer.unref) timer.unref();
    if (host.powerMonitor) host.powerMonitor.on('resume', () => scheduleTick(2000));
  }

  // ---------- what the page may do ----------
  const pub = (s) => { const o = {}; PUBLIC_KEYS.forEach((k) => { o[k] = JSON.parse(JSON.stringify(s[k])); }); o.types = JSON.parse(JSON.stringify(s.types)); o.dndUntil = s.dndUntil; o.privatePopup = host.sec().privateNotifications !== false; return o; };
  const api = {
    store, engine, fmt,
    setData, onLock, onUnlock, afterLogin, whatsNewSeen, start, tick, open, refreshBadge,
    clearData() { doc = null; },
    getSettings() { return { settings: pub(store), supported: host.isTest ? true : Notification.isSupported(), platform: process.platform, quiet: engine.isQuiet(host.now()), mailOn: host.mailOn(), unread: unreadCount() }; },
    /** patch: only whitelisted keys; everything is re-validated (the same sanitizer as the file). */
    setSettings(patch) {
      const merged = JSON.parse(JSON.stringify(store));
      PUBLIC_KEYS.forEach((k) => { if (patch[k] !== undefined) merged[k] = (patch[k] && typeof patch[k] === 'object' && !Array.isArray(patch[k])) ? Object.assign({}, merged[k], patch[k]) : patch[k]; });
      if (patch.types && typeof patch.types === 'object') Object.keys(patch.types).forEach((id) => { merged.types[id] = Object.assign({}, merged.types[id], patch.types[id]); });
      if (patch.dndUntil !== undefined) merged.dndUntil = patch.dndUntil;
      const clean = sanitize(merged); Object.keys(store).forEach((k) => delete store[k]); Object.assign(store, clean);
      if (patch.privatePopup !== undefined) { host.sec().privateNotifications = patch.privatePopup === true; }
      try { host.applyLoginItem(store.startWithOs); } catch (_) { /* ignore */ }
      engine.env.save(); host.saveSec(); scheduleTick(300); return pub(store);
    },
    reset() { const keep = { lastVersion: store.lastVersion, startAsked: store.startAsked, sent: store.sent, seeded: true, mig: true }; const d = defaults(); Object.keys(store).forEach((k) => delete store[k]); Object.assign(store, d, keep); try { host.applyLoginItem(false); } catch (_) { /* ignore */ } host.saveSec(); return pub(store); },
    setDnd(kind) { engine.setDnd(kind); host.saveSec(); return store.dndUntil; },
    list(filter) {
      const l = centerList(); if (!l) return [];
      const f = filter && typeof filter === 'object' ? filter : {};
      return l.filter((i) => !f.cat || (i.type === 'sec' ? 'security' : Cat.meta(i.type).cat) === f.cat).slice().sort((a, b) => b.t - a.t)
        .map((i) => ({ id: i.id, t: i.t, type: i.type, params: i.params, priv: i.priv, read: i.read, act: i.act, link: i.link, title: i.title, text: i.text, confetti: i.confetti }));
    },
    find(id) { const l = centerList(); return l ? l.find((i) => i.id === id) : null; },
    markRead(id) { const i = api.find(id); if (!i) return false; i.read = true; host.saveAcct(); refreshBadge(); return true; },
    markAll() { const l = centerList(); if (!l) return 0; l.forEach((i) => { i.read = true; }); host.saveAcct(); refreshBadge(); return l.length; },
    remove(id) { const a = host.acct(); if (!a) return false; const n = a.nc.length; a.nc = a.nc.filter((i) => i.id !== id); host.saveAcct(); refreshBadge(); return a.nc.length < n; },
    clear() { const a = host.acct(); if (!a) return 0; const n = a.nc.length; a.nc = []; host.saveAcct(); refreshBadge(); return n; },
    snoozeItem(id, kind) { const i = api.find(id); if (!i || !i.key) return false; const u = engine.snooze(i.key, kind); if (u) { i.read = true; host.saveAcct(); host.saveSec(); refreshBadge(); } return !!u; },
    testPopup() { const r = Cat.render('test', host.lang(), 'p', {}); const it = engine.mkItem({ type: 'test', params: {} }, host.now(), false); centerSink(it); popupSink({ title: r.title, body: r.body, type: 'test', id: it.id, link: null, security: true }); return true; },
    testEmail() { if (!host.mailOn()) return false; const m = Email.item('test', host.lang(), {}, false); const it = host.mailq().add({ type: 'n', lang: host.lang(), key: 'test:' + crypto.randomBytes(6).toString('hex'), raw: m }); if (it) host.mailq().tick().catch(() => {}); return !!it; },
    /** Security alerts (existing system): shown in the centre too. The OS popup / e-mail are done by the caller. */
    centerSec(title, text, sub) { centerSink({ id: crypto.randomBytes(8).toString('hex'), t: host.now(), type: 'sec', key: null, params: {}, title, text, priv: true, read: false, act: null, link: { view: 'settings' }, sub: String(sub || '').slice(0, 20) }); },
    push(type, params, key) { return engine.push(type, params, key); },
    updateReady(ver) { return engine.push('upd_ready', { ver: String(ver).slice(0, 20) }, `updr:${ver}:${host.today()}`); },   // hook for a future auto-updater: calm, at most once a day
  };
  return api;
}
module.exports = { create };
