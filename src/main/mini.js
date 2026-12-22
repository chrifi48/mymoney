/**
 * Mini window: a small always-on-top window (about 300x190) with "safe to spend today", a quick-add box and the next bill.
 * Same security rules as the main window (contextIsolation, sandbox, no node, strict CSP, own tiny preload, hardened session).
 * It never holds the data: the main window pushes a small text summary (already formatted, hidden when privacy mode is on) and
 * the mini window can only send back one short text (quick add) or ask to unlock. When the app is locked it shows a lock only.
 */
'use strict';
const path = require('path');
const SHORTCUT_RE = /^[A-Za-z0-9+]{1,40}$/;

function register(ctx) {
  const { BrowserWindow, ipcMain, globalShortcut, screen, getMain, showMain, isUnlocked, getCfg, saveCfg } = ctx;
  let mini = null, state = { locked: true }, regd = '';
  const fromMain = (e) => { const w = getMain(); return !!(w && !w.isDestroyed() && e.sender === w.webContents); };
  const fromMini = (e) => !!(mini && !mini.isDestroyed() && e.sender === mini.webContents);
  const str = (v, n) => (typeof v === 'string' ? v.replace(/[\u0000-\u001F]/g, ' ').slice(0, n) : '');
  const cleanState = (s) => {
    if (!s || typeof s !== 'object' || s.locked) return { locked: true };
    const tx = s.tx && typeof s.tx === 'object' ? s.tx : {};
    return { locked: false, hidden: !!s.hidden, rtl: !!s.rtl, lang: ['en', 'fr', 'ar'].includes(s.lang) ? s.lang : 'en', theme: s.theme === 'dark' ? 'dark' : 'light', safe: s.safe == null ? null : str(s.safe, 30),
      next: s.next && typeof s.next === 'object' ? { name: str(s.next.name, 30), date: str(s.next.date, 30), amount: s.next.amount == null ? null : str(s.next.amount, 30) } : null,
      tx: ['safe', 'next', 'noBill', 'quick', 'add', 'locked', 'unlock', 'close', 'min'].reduce((o, k) => { o[k] = str(tx[k], 60); return o; }, {}) };
  };
  const send = () => { if (mini && !mini.isDestroyed()) mini.webContents.send('mini:state', isUnlocked() ? state : { locked: true, tx: state.tx || {}, rtl: state.rtl, theme: state.theme }); };

  function create() {
    const cfg = getCfg(), wa = screen.getPrimaryDisplay().workArea;
    const x = Number.isInteger(cfg.x) ? cfg.x : wa.x + wa.width - 320, y = Number.isInteger(cfg.y) ? cfg.y : wa.y + wa.height - 210;
    mini = new BrowserWindow({ width: 300, height: 190, x, y, frame: false, resizable: false, maximizable: false, fullscreenable: false, alwaysOnTop: true, skipTaskbar: true, show: false, title: 'MyMoney',
      backgroundColor: '#0f172a', opacity: Math.max(0.4, Math.min(1, (cfg.opacity || 100) / 100)),
      webPreferences: { preload: path.join(__dirname, 'mini-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true, spellcheck: false } });
    mini.setAlwaysOnTop(true, 'floating');
    mini.setContentProtection(true);                                   // the amounts are never captured by screenshots / screen sharing
    mini.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    mini.webContents.on('will-navigate', (e) => e.preventDefault());
    mini.once('ready-to-show', () => { mini.showInactive(); send(); });
    mini.on('moved', () => { try { const [px, py] = mini.getPosition(); saveCfg({ x: px, y: py }); } catch (_) { /* ignore */ } });
    mini.on('closed', () => { mini = null; });
    mini.loadFile(path.join(__dirname, '..', 'renderer', 'mini.html'));
  }
  function toggle() { if (mini && !mini.isDestroyed()) { mini.isVisible() ? mini.hide() : mini.showInactive(); return; } create(); }
  function applyShortcut(acc) {
    try { if (regd) globalShortcut.unregister(regd); } catch (_) { /* ignore */ }
    regd = '';
    if (!acc || !SHORTCUT_RE.test(acc)) return false;
    try { if (globalShortcut.register(acc, toggle)) { regd = acc; return true; } } catch (_) { /* invalid */ }
    return false;
  }

  ipcMain.handle('mini:open', (e) => { if (!fromMain(e) || !isUnlocked()) return { ok: false }; toggle(); return { ok: true }; });
  ipcMain.handle('mini:get', (e) => { if (!fromMain(e) || !isUnlocked()) return { ok: false }; const c = getCfg(); return { ok: true, shortcut: c.shortcut, opacity: c.opacity }; });
  ipcMain.handle('mini:set', (e, patch) => {
    if (!fromMain(e) || !isUnlocked() || !patch || typeof patch !== 'object') return { ok: false };
    const acc = typeof patch.shortcut === 'string' ? patch.shortcut.trim() : '', op = Number(patch.opacity);
    if (!SHORTCUT_RE.test(acc) || !Number.isInteger(op) || op < 40 || op > 100) return { ok: true, valid: false };
    const old = getCfg().shortcut; if (!applyShortcut(acc)) { applyShortcut(old); return { ok: true, valid: false }; }
    saveCfg({ shortcut: acc, opacity: op }); if (mini && !mini.isDestroyed()) mini.setOpacity(op / 100); return { ok: true, valid: true };
  });
  ipcMain.on('mini:push', (e, s) => { if (!fromMain(e) || !isUnlocked()) return; state = cleanState(s); send(); });
  ipcMain.on('mini:ready', (e) => { if (fromMini(e)) send(); });
  ipcMain.on('mini:quick', (e, text) => { if (!fromMini(e) || !isUnlocked()) return; const s = str(text, 100).trim(); const w = getMain(); if (s && w && !w.isDestroyed()) w.webContents.send('mini:quick', s); });
  ipcMain.on('mini:unlock', (e) => { if (fromMini(e)) showMain(); });
  ipcMain.on('mini:close', (e) => { if (fromMini(e) && mini) mini.hide(); });
  ipcMain.on('mini:min', (e) => { if (fromMini(e) && mini) mini.hide(); });

  return { init() { applyShortcut(getCfg().shortcut); }, toggle, onLock() { state = { locked: true, tx: state.tx, rtl: state.rtl, theme: state.theme }; send(); }, dispose() { try { if (regd) globalShortcut.unregister(regd); } catch (_) { /* ignore */ } if (mini && !mini.isDestroyed()) mini.destroy(); }, _clean: cleanState };
}
module.exports = { register, SHORTCUT_RE };
