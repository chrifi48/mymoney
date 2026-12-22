/**
 * MyMoney - Electron main process.
 *
 * SECURITY MODEL (read this first)
 *  - The renderer (the UI) is treated as untrusted. It can reach the main process ONLY through the named functions in
 *    preload.js. Every IPC handler: (1) checks the sender is our own window and page, (2) refuses to run while the
 *    app is locked (except the unlock calls), (3) validates every argument, (4) returns {ok:false,error} instead of throwing.
 *  - Data is validated (validate.js) on every save, load, restore and import.
 *  - Data is ALWAYS encrypted. The data key lives ONLY in this process' memory while unlocked and is wiped on lock.
 *  - Login state machine (locked -> [twofa] -> unlocked, or reset after a recovery key); lockout counter is HMAC-protected.
 *  - 2FA secret, backup-code hashes, the Gmail App Password and the activity log live in the encrypted ACCOUNT file,
 *    readable only here (never sent to the page).
 *  - The renderer never learns file paths; the main process decides every path. User-chosen files go through native dialogs.
 *  - The WINDOWS have no network at all (see hardenSession: every request is blocked, CSP connect-src 'none').
 *  - The ONLY network use in the whole app: this process sends security emails through smtp.gmail.com:465 (TLS, certificate
 *    verified) via nodemailer - only when the user entered a Gmail App Password and email alerts are ON (src/auth/mailer.js).
 */
const { app, BrowserWindow, ipcMain, dialog, Notification, Menu, Tray, globalShortcut, screen, nativeImage, powerMonitor, safeStorage, clipboard, session, protocol } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const crypto = require('crypto');
const { pathToFileURL, fileURLToPath } = require('url');
const V = require('./validate');
const Core = require('../renderer/js/core.js');          // pure data logic, shared with the page (used here for the gold migration)
const K = require('./vault');
const Upd = require('./updater');                          // auto-update (installer builds only)
const NSvc = require('../notifications/service');      // notification system (scheduler, centre, e-mail channel)

// Custom scheme used ONLY by the sandboxed PDF viewer window (must be registered before the app is ready).
protocol.registerSchemesAsPrivileged([{ scheme: 'mymoney-view', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

let LEAVE = null, win = null, tray = null, NS = null, U = null, INV = null, MINI = null, quitting = false, camUntil = 0, micUntil = 0, EXTRA = null;
const START_HIDDEN = process.argv.includes('--hidden');   // started with the computer: stay in the tray
const ICON = path.join(__dirname, '..', 'assets', 'icon.png');
const INDEX = path.join(__dirname, '..', 'renderer', 'index.html');
const INDEX_URL = pathToFileURL(INDEX).href;
/** DevTools and dev-only allowances exist ONLY when running from source ("npm start"), never in the packaged app. */
const IS_DEV = !app.isPackaged;
/** Test-only time scaling (never active in a packaged app): lets the automated tests run lockouts in milliseconds. */
const T = IS_DEV && process.env.MYMONEY_TEST === '1' ? 0.001 : 1;

/** Packaged app: refuse remote-debugging / inspector switches (they would expose the page and its API to any local process). */
if (!IS_DEV && process.argv.some((a) => /^--(remote-debugging|inspect)/.test(a))) app.exit(1);

// ---------- paths (decided here, never by the renderer) ----------
const P = {
  data: () => path.join(app.getPath('userData'), 'mymoney-data.json'),
  bak: () => path.join(app.getPath('userData'), 'mymoney-data.json.bak'),
  sec: () => path.join(app.getPath('userData'), 'mymoney-security.json'),
  acct: () => path.join(app.getPath('userData'), 'mymoney-account.json'),
  atts: () => path.join(app.getPath('userData'), 'attachments'),
  backups: () => path.join(app.getPath('userData'), 'backups'),
};
const MAX_DATA = 100 * 1024 * 1024, MAX_BACKUP = 300 * 1024 * 1024, MAX_ATT = 20 * 1024 * 1024, MAX_CSV = 20 * 1024 * 1024;
const ID32 = /^[a-f0-9]{32}$/;

// ======================================================================
// Network / CSP / permissions (Section 1)
// ======================================================================
const CSP = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; connect-src 'none'";
/** Same policy for <meta> tags (frame-ancestors is not allowed there and only produces a console warning). */
const CSP_META = CSP.replace(" frame-ancestors 'none';", '');
const LOCAL_PROTOCOLS = new Set(['file:', 'data:', 'blob:']);

/** Every session: the app is 100% offline, anything that is not a local resource is cancelled. */
function hardenSession(ses, extraProtocols, opts) {
  const allowed = new Set([...LOCAL_PROTOCOLS, ...(extraProtocols || [])]);
  ses.webRequest.onBeforeRequest((details, cb) => {
    let ok = false;
    try {
      const u = new URL(details.url), p = u.protocol; ok = allowed.has(p) || (IS_DEV && p === 'devtools:');
      // Updates: HTTPS to the GitHub hosts, from the MAIN process only (a page request always carries a webContentsId). Nothing else.
      if (!ok && !details.webContentsId) ok = (p === 'https:' && Upd.NET_HOSTS.includes(u.hostname)) || (IS_DEV && !!process.env.MYMONEY_UPDATE_FEED && p === 'http:' && u.hostname === '127.0.0.1');
    } catch (_) { ok = false; }
    cb({ cancel: !ok });
  });
  // (the PDF-viewer session skips our page CSP: it would block Chromium's built-in viewer; that session only ever shows one private, sniffed PDF)
  if (!(opts && opts.noCsp)) ses.webRequest.onHeadersReceived((details, cb) => cb({ responseHeaders: Object.assign({}, details.responseHeaders, { 'Content-Security-Policy': [CSP] }) }));
  // The camera is the ONLY permission ever granted: video only, to our window, for 2 minutes after the user pressed "Use the camera" on the scan screen.
  // The microphone is granted the same way: audio only, to our window, for 15 seconds after the user pressed the record button.
  const camOk = (wc, perm, types) => perm === 'media' && !!win && wc === win.webContents && (types || []).length > 0 && ((Date.now() < camUntil && types.every((t) => t === 'video')) || (Date.now() < micUntil && types.every((t) => t === 'audio')));
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(camOk(wc, perm, details && details.mediaTypes)));
  ses.setPermissionCheckHandler((wc, perm, _origin, details) => camOk(wc, perm, details && details.mediaType ? [details.mediaType] : ['video']));
  if (ses.setDevicePermissionHandler) ses.setDevicePermissionHandler(() => false);
}

/** Rules for EVERY web contents ever created. */
app.on('web-contents-created', (_e, contents) => {
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-attach-webview', (e) => e.preventDefault());
  contents.on('will-navigate', (e, url) => { if (url !== INDEX_URL && !url.startsWith(INDEX_URL + '#')) e.preventDefault(); });
  contents.on('will-redirect', (e) => e.preventDefault());
});

// ======================================================================
// Errors
// ======================================================================
class AppError extends Error { constructor(code, message, extra) { super(message || code); this.code = code; this.extra = extra || {}; this.name = 'AppError'; } }
/** Convert anything thrown into a safe, data-free object for the renderer. */
function publicError(err) {
  if (err instanceof AppError) return Object.assign({ code: err.code, message: err.message }, err.extra);
  if (err instanceof V.ValidationError) return { code: 'INVALID_INPUT', message: err.message };
  if (err instanceof K.VaultError) {
    if (err.code === 'AUTH') return { code: 'DAMAGED', message: 'File damaged or wrong password' };
    if (err.code === 'TOO_BIG') return { code: 'TOO_BIG', message: 'File too large' };
    return { code: 'INVALID_FILE', message: 'Unsupported or damaged file' };
  }
  if (IS_DEV) console.error('[internal]', err && err.stack); else console.error('[internal]', err && err.code);   // never log data
  return { code: 'INTERNAL', message: 'Unexpected error' };
}

// ======================================================================
// Security store (mymoney-security.json). Readable WITHOUT the password, so it holds only what must work before login:
// display name, language, the brute-force counter (with integrity MAC), preferences, failed attempts seen while locked,
// the queue of security emails (no secrets) and OS-protected blobs (email settings, trusted-computer token).
// ======================================================================
const { Lockout } = require('../auth/lockout');
const Acct = require('../auth/account');
const TOTP = require('../auth/totp');
const PW = require('../auth/passwords');
const Mailer = require('../auth/mailer');
const Texts = require('../auth/texts');
const DEFAULTS = { email: '' };   // no built-in address: every user enters their own Gmail (sender) and App Password

const leaveDefault = () => ({ mode: 'always', keep: 10, saved: '', cur: '', askedDay: '', skipDay: '', sel: [], other: '', last: {}, ext: 0 });
const secDefault = () => ({ v: 2, leave: leaveDefault(), pin: null, name: '', lang: 'en', lock: null, macKey: null, autoLockMin: 5, privateNotifications: true, screenshotProtection: false, hideAmountsOnStart: false, lastBackup: null, lastBackupEncrypted: false, preLog: [], mail: null, mailStatus: null, mailq: { items: [], sent: [] }, trustTok: null, upd: { auto: true, lastChecked: 0, lastRunVersion: '', pendingVerify: false }, mini: { shortcut: 'CommandOrControl+Alt+M', opacity: 100, x: null, y: null }, cloud: { dir: '', on: false, last: 0, ok: true, changes: 0 } });
let sec = secDefault();
function loadSec() {
  const o = secDefault();
  try {
    const j = JSON.parse(fs.readFileSync(P.sec(), 'utf8'));
    // legacy (version 1) PIN hash: only read so an existing PIN can be checked once during the move to the new login
    if (j.pin && /^[a-f0-9]{32}$/.test(j.pin.salt) && /^[a-f0-9]{64}$/.test(j.pin.hash)) { K.checkKdf({ name: 'scrypt', N: j.pin.N, r: j.pin.r, p: j.pin.p }); o.pin = { salt: j.pin.salt, hash: j.pin.hash, N: j.pin.N, r: j.pin.r, p: j.pin.p }; }
    if (j.upd && typeof j.upd === 'object') o.upd = { auto: j.upd.auto !== false, lastChecked: Number.isFinite(j.upd.lastChecked) ? j.upd.lastChecked : 0, lastRunVersion: typeof j.upd.lastRunVersion === 'string' ? j.upd.lastRunVersion.slice(0, 20) : '', pendingVerify: j.upd.pendingVerify === true };
    if (j.mini && typeof j.mini === 'object') { const m = j.mini; o.mini = { shortcut: typeof m.shortcut === 'string' && /^[A-Za-z0-9+]{1,40}$/.test(m.shortcut) ? m.shortcut : o.mini.shortcut, opacity: Number.isInteger(m.opacity) && m.opacity >= 40 && m.opacity <= 100 ? m.opacity : 100, x: Number.isInteger(m.x) ? m.x : null, y: Number.isInteger(m.y) ? m.y : null }; }
    if (j.cloud && typeof j.cloud === 'object') { const c = j.cloud; o.cloud = { dir: typeof c.dir === 'string' && c.dir.length < 400 && !/[\u0000-\u001F]/.test(c.dir) ? c.dir : '', on: c.on === true, last: Number.isFinite(c.last) ? c.last : 0, ok: c.ok !== false, changes: Number.isInteger(c.changes) && c.changes >= 0 ? Math.min(c.changes, 1e6) : 0 }; }
    if (j.leave && typeof j.leave === 'object') {
      const l = j.leave, d = o.leave, hex = (x) => (typeof x === 'string' && /^[a-f0-9]{64}$/.test(x) ? x : ''), day = (x) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : '');
      o.leave = { mode: ['always', 'daily', 'never'].includes(l.mode) ? l.mode : d.mode, keep: [0, 5, 10, 20].includes(l.keep) ? l.keep : d.keep, saved: hex(l.saved), cur: hex(l.cur), askedDay: day(l.askedDay), skipDay: day(l.skipDay),
        sel: Array.isArray(l.sel) ? l.sel.filter((x) => typeof x === 'string' && /^[dso]:[A-Za-z0-9]{1,16}$/.test(x)).slice(0, 20) : [], other: typeof l.other === 'string' && l.other.length < 400 && !/[\u0000-\u001F]/.test(l.other) ? l.other : '',
        last: {}, ext: Number.isFinite(l.ext) ? l.ext : 0 };
      if (l.last && typeof l.last === 'object') Object.keys(l.last).slice(0, 40).forEach((k) => { if (/^[dso]:[A-Za-z0-9]{1,16}$/.test(k) && Number.isFinite(l.last[k])) o.leave.last[k] = l.last[k]; });
    }
    if (j.notif && typeof j.notif === 'object') o.notif = j.notif;      // notification settings (sanitized by the notification service)
    if (typeof j.name === 'string') o.name = j.name.replace(/[\u0000-\u001F]/g, ' ').slice(0, 40);
    if (['en', 'fr', 'ar'].includes(j.lang)) o.lang = j.lang;
    if (j.lock && typeof j.lock === 'object') o.lock = { fails: j.lock.fails, until: j.lock.until, mac: j.lock.mac };
    ['macKey', 'mail', 'trustTok'].forEach((k) => { if (typeof j[k] === 'string' && j[k].length < 4000) o[k] = j[k]; });
    if ([0, 1, 5, 15, 30].includes(j.autoLockMin)) o.autoLockMin = j.autoLockMin;
    ['privateNotifications', 'screenshotProtection', 'hideAmountsOnStart', 'lastBackupEncrypted'].forEach((k) => { if (typeof j[k] === 'boolean') o[k] = j[k]; });
    if (typeof j.lastBackup === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(j.lastBackup)) o.lastBackup = j.lastBackup.slice(0, 30);
    if (Array.isArray(j.preLog)) o.preLog = j.preLog.filter((e) => e && Number.isFinite(e.t) && typeof e.type === 'string').slice(-200).map((e) => ({ t: Math.floor(e.t), type: e.type.slice(0, 30), meta: e.meta && typeof e.meta === 'object' ? e.meta : {} }));
    if (j.mailStatus && typeof j.mailStatus === 'object') o.mailStatus = { ok: !!j.mailStatus.ok, at: Number(j.mailStatus.at) || 0, code: String(j.mailStatus.code || '').slice(0, 12) };
    if (j.mailq && typeof j.mailq === 'object') {
      o.mailq.sent = Array.isArray(j.mailq.sent) ? j.mailq.sent.filter((s) => typeof s === 'string').slice(-200) : [];
      o.mailq.items = (Array.isArray(j.mailq.items) ? j.mailq.items : []).filter((i) => i && /^[a-f0-9]{16}$/.test(i.id) && (Texts.TEXTS.en.types[i.type] || (i.type === 'n' && i.raw && typeof i.raw.subject === 'string' && typeof i.raw.text === 'string' && typeof i.raw.html === 'string'))).slice(0, 50).map((i) => ({ id: i.id, type: i.type, raw: i.type === 'n' ? { subject: String(i.raw.subject).slice(0, 200), text: String(i.raw.text).slice(0, 8000), html: String(i.raw.html).slice(0, 20000) } : undefined, lang: Texts.lang(i.lang), key: typeof i.key === 'string' ? i.key.slice(0, 60) : null, n: Number(i.n) || 0, left: Number(i.left) || 0, created: Number(i.created) || Date.now(), tries: Number(i.tries) || 0, next: Number(i.next) || 0, status: i.status === 'failed' ? 'failed' : 'pending', err: typeof i.err === 'string' ? i.err.slice(0, 12) : null }));
    }
  } catch (_) { /* missing or corrupt: defaults */ }
  return o;
}
// vol items (detailed notification e-mails) are never written to disk
const saveSec = () => K.atomicWrite(P.sec(), JSON.stringify(sec, (k, v) => (k === 'items' && Array.isArray(v) && v.some((i) => i && i.vol) ? v.filter((i) => !i.vol) : v)));

/** OS-protected storage (Windows DPAPI / macOS Keychain / Linux keyring). Returns null when the OS offers none. */
const safeOk = () => { try { return safeStorage.isEncryptionAvailable() && !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend && safeStorage.getSelectedStorageBackend() === 'basic_text'); } catch (_) { return false; } };
const protect = (buf) => (safeOk() ? 'ss:' + safeStorage.encryptString(Buffer.from(buf).toString('base64')).toString('base64') : null);
const unprotect = (s) => { try { if (typeof s === 'string' && s.startsWith('ss:') && safeOk()) return Buffer.from(safeStorage.decryptString(Buffer.from(s.slice(3), 'base64')), 'base64'); } catch (_) { /* other user / machine */ } return null; };

// ======================================================================
// Runtime state (secrets live only here, never in the renderer)
// ======================================================================
let dek = null;                 // Data Key (Buffer) - only while logged in
let envHeader = null;           // { kdf, wraps } of the data file while logged in
let acct = null;                // decrypted account (profile, 2FA, email, activity log) - only while logged in
let fileKind = 'none';          // 'none' (first run) | 'plain' (old version, to migrate) | 'enc'
let stage = 'locked';           // 'locked' -> (password ok) -> 'twofa' | 'reset' -> 'unlocked'
let unlocked = false, viaRecovery = false, lastActivity = Date.now(), sessionStart = 0, tfaFails = 0, reauthAt = 0, pageProtect = false;
let pendingBackup = null;       // result of backup:pick / backup:decrypt, waits for the user's confirmation
let regState = null;            // registration / migration in progress (nothing is written to disk until the last step)
let quick = null;               // { wrap, kdf, fails } quick-unlock PIN, memory only, same session
let tfaPending = null;         // authenticator being set up
let lockout = null, mailCfg = null, mailq = null;

const hasAccount = () => fs.existsSync(P.acct());
const wipe = (b) => { if (Buffer.isBuffer(b)) b.fill(0); };
const secretOk = (s, p = 'secret') => V.str(s, p, { min: 1, max: 128 });
const IS_TEST = IS_DEV && process.env.MYMONEY_TEST === '1';

/** Which screen the UI must show. */
function authState() {
  if (stage === 'unlocked' || stage === 'twofa' || stage === 'reset') return stage;
  if (fileKind === 'enc' && hasAccount()) return 'login';
  return fileKind === 'none' ? 'register' : 'migrate';
}

// ---------- legacy PIN (old versions) ----------
async function hashSecret(secret) {
  const salt = crypto.randomBytes(16), h = await K.scryptAsync(secret, salt, { name: 'scrypt', N: 1 << 15, r: 8, p: 1 });
  return { salt: salt.toString('hex'), hash: h.toString('hex'), N: 1 << 15, r: 8, p: 1 };
}
async function checkPin(secret) {
  const rec = sec.pin, h = await K.scryptAsync(secret, Buffer.from(rec.salt, 'hex'), { name: 'scrypt', N: rec.N, r: rec.r, p: rec.p }), b = Buffer.from(rec.hash, 'hex');
  return h.length === b.length && crypto.timingSafeEqual(h, b);
}

// ======================================================================
// Data files
// ======================================================================
const readText = (f, max = MAX_DATA) => K.readLimited(f, max).toString('utf8');
function detectKind() {
  for (const f of [P.data(), P.bak()]) {
    try { if (fs.existsSync(f)) return K.parseFile(readText(f)).kind; } catch (_) { /* try the next file */ }
  }
  return fs.existsSync(P.data()) ? 'plain' : 'none';
}
function readEnv() {
  for (const f of [P.data(), P.bak()]) {
    try { const p = K.parseFile(readText(f)); if (p.kind === 'enc') return p.env; } catch (_) { /* fall back to the backup copy */ }
  }
  throw new AppError('INVALID_FILE', 'Encrypted data file not readable');
}
/** Text of a data file -> validated document. */
function decodeText(text) {
  let p; try { p = K.parseFile(text); } catch (e) { throw new AppError('INVALID', 'The data file is not valid'); }
  let json;
  if (p.kind === 'enc') {
    if (!dek) throw new AppError('LOCKED', 'Locked');
    try { json = K.decryptDoc(dek, p.env); } catch (e) { throw new AppError('DAMAGED', 'File damaged or wrong password'); }   // tampered / truncated file: never load partial data
    try { return V.sanitize(JSON.parse(json)); } catch (e) { throw new AppError('INVALID', 'The data file content is not valid'); }
  }
  try { return V.sanitize(p.doc); } catch (e) { throw new AppError('INVALID', 'The data file content is not valid'); }
}
function bakIsValid() { try { return fs.existsSync(P.bak()) && !!decodeText(readText(P.bak())); } catch (_) { return false; } }

/** Keep the previous good version as .bak - but only if the current file is itself valid (never overwrite a good backup with a bad file). */
function rotateBak() {
  try { const cur = readText(P.data()); decodeText(cur); K.atomicWrite(P.bak(), cur); } catch (_) { /* current file invalid or missing: keep the old .bak */ }
}
function readDoc() {
  const f = P.data();
  if (!fs.existsSync(f)) return null;
  return decodeText(readText(f));
}
function writeDoc(doc) {
  const clean = V.sanitize(doc), json = JSON.stringify(clean);
  let out = json;
  if (fileKind === 'enc') { if (!dek || !envHeader) throw new AppError('LOCKED', 'Locked'); out = K.encryptDoc(dek, envHeader, json); }   // new random IV every time
  rotateBak();
  K.atomicWrite(P.data(), out);
  if (fileKind === 'none') fileKind = 'plain';
  sweepAttachments(clean);
  { const h = K.sha256(json); if (sec.leave.cur !== h) { sec.leave.cur = h; try { saveSec(); } catch (_) { /* ignore */ } } }   // "changed since the last backup?" is a comparison of two hashes
  if (NS) NS.setData(clean);
  if (EXTRA) EXTRA.afterSave();
  return clean;
}
/** Rewrite only the key wraps (password change, recovery key regeneration). The encrypted data block is untouched. */
function rewriteWraps(wraps, kdf) {
  const env = readEnv(); envHeader = { kdf: kdf || env.kdf, wraps };
  const text = K.buildEnvelope(kdf || env.kdf, wraps, env.enc);
  K.atomicWrite(P.data(), text); K.atomicWrite(P.bak(), text);        // .bak too: it must not stay openable with the OLD password / recovery key
}
function autoBackupCurrent(tag) {
  try {
    fs.mkdirSync(P.backups(), { recursive: true, mode: 0o700 });
    const f = P.data(); if (!fs.existsSync(f)) return;
    K.atomicWrite(path.join(P.backups(), `${tag}-${new Date().toISOString().replace(/[:.]/g, '-')}.mymoney`), fs.readFileSync(f));
    const olds = fs.readdirSync(P.backups()).filter((n) => n.startsWith(tag + '-')).sort();
    olds.slice(0, Math.max(0, olds.length - 5)).forEach((n) => K.secureDelete(path.join(P.backups(), n)));
  } catch (_) { if (NS) NS.push('backup_fail', {}, 'bf:' + new Date().toISOString().slice(0, 10)); }   // a failed auto-backup must not crash the app: tell the user instead
}

// ---------- attachments ----------
const attPath = (id) => { if (!ID32.test(id)) throw new AppError('INVALID_INPUT', 'Invalid attachment id'); const p = path.join(P.atts(), id + '.att'); if (!K.isInside(P.atts(), p)) throw new AppError('INVALID_INPUT', 'Invalid path'); return p; };
function listAttFiles() { try { return fs.readdirSync(P.atts()).filter((n) => /^[a-f0-9]{32}\.att$/.test(n)); } catch (_) { return []; } }
/** Delete (securely) attachment files no transaction refers to any more. Very recent files are spared (a form may still be open). */
const orphanSince = new Map();          // id -> time it was first seen unused (so Undo of a delete can still bring the file back for 10 minutes)
function sweepAttachments(doc) {
  const used = new Set(V.attachmentIds(doc).map((a) => a.id));
  listAttFiles().forEach((n) => {
    const f = path.join(P.atts(), n), id = n.slice(0, 32);
    try {
      if (used.has(id)) { orphanSince.delete(id); return; }
      if (!orphanSince.has(id)) orphanSince.set(id, Date.now());
      if (Date.now() - fs.statSync(f).mtimeMs > 600000 * T && Date.now() - orphanSince.get(id) > 600000 * T) { K.secureDelete(f); orphanSince.delete(id); }
    } catch (_) { /* ignore */ }
  });
}
function storeAttachment(id, buf) {
  fs.mkdirSync(P.atts(), { recursive: true, mode: 0o700 });
  K.atomicWrite(attPath(id), fileKind === 'enc' ? K.encryptBuffer(dek, buf) : buf);
}
function loadAttachment(id) {
  const raw = K.readLimited(attPath(id), MAX_ATT + 1024);
  let buf = raw;
  if (K.isEncryptedBuffer(raw)) { if (!dek) throw new AppError('LOCKED', 'Locked'); buf = K.decryptBuffer(dek, raw); }
  const mime = K.sniffType(buf); if (!mime) throw new AppError('INVALID_FILE', 'Unsupported attachment');
  return { buf, mime };
}
/** Re-encrypt (toEnc) or decrypt (!toEnc) every stored attachment. The old file is overwritten before it is replaced. */
function convertAttachments(toEnc, key) {
  listAttFiles().forEach((n) => {
    const f = path.join(P.atts(), n), raw = fs.readFileSync(f), isEnc = K.isEncryptedBuffer(raw);
    if (toEnc === isEnc) return;
    const out = toEnc ? K.encryptBuffer(key, raw) : K.decryptBuffer(key, raw), tmp = f + '.conv';
    K.atomicWrite(tmp, out); K.secureDelete(f); fs.renameSync(tmp, f);
  });
}

// ======================================================================
// Startup
// ======================================================================
const getMacKey = () => {
  if (typeof sec.macKey !== 'string') return null;
  if (sec.macKey.startsWith('pl:')) return Buffer.from(sec.macKey.slice(3), 'base64');      // no OS protection available: integrity against casual edits only
  return unprotect(sec.macKey);
};
function loadMailCfg() {
  mailCfg = null;
  const b = unprotect(sec.mail); if (!b) return;
  try { const c = JSON.parse(b.toString('utf8')); if (Mailer.isEmail(c.from) && Mailer.isEmail(c.to) && typeof c.pass === 'string') mailCfg = { enabled: !!c.enabled, from: c.from, to: c.to, pass: c.pass }; } catch (_) { /* ignore */ }
}
/** The account (inside the encrypted file) is the master copy of the email settings; an OS-protected copy lets alerts go out while the app is locked. */
function syncMail() {
  const e = acct ? acct.email : null;
  mailCfg = e && e.pass && Mailer.isEmail(e.from) && Mailer.isEmail(e.to) ? { enabled: e.enabled, from: e.from, to: e.to, pass: e.pass } : null;
  sec.mail = mailCfg && safeOk() ? protect(Buffer.from(JSON.stringify(mailCfg))) : null;
  saveSec();
}
function makeQueue() {
  mailq = new Mailer.MailQueue({
    state: sec.mailq, save: () => { try { saveSec(); } catch (_) { /* ignore */ } },
    sendFn: (it) => Mailer.send(mailCfg && mailCfg.enabled ? mailCfg : null, it.type, it.lang, { when: new Date(it.created), n: it.n, left: it.left, raw: it.raw }),
    onResult: (it, err) => {
      sec.mailStatus = { ok: !err, at: Date.now(), code: err || '' }; 
      logEvent(err ? 'email.failed' : 'email.sent', { id: it.id, t: it.type, c: err || '' });
      if (acct) { acct.email.lastOk = !err; acct.email.lastAt = Date.now(); acct.email.lastCode = err || ''; saveAcct(); }
    },
  });
}

// ======================================================================
// Notifications (engine: src/notifications/*). Everything here only connects it to Electron and to the existing login / e-mail / log.
// ======================================================================
const NOTIF_AUTO = () => !IS_TEST || process.env.MYMONEY_NOTIF === '1';          // tests tick by hand
function makeNS() {
  const svc = NSvc.create({
    app, Notification, powerMonitor, isTest: IS_TEST, T, icon: ICON,
    sec: () => sec, saveSec: () => { try { saveSec(); } catch (_) { /* ignore */ } }, acct: () => acct, saveAcct: () => { try { saveAcct(); } catch (_) { /* ignore */ } },
    win: () => win, showWin, isLocked: () => !unlocked, lang: () => sec.lang, now: () => Date.now(), today: () => new Date().toISOString().slice(0, 10),
    mailOn: () => !!(mailCfg && mailCfg.enabled && mailq), mailq: () => mailq, setUnread, applyLoginItem,
    ext: () => ({ cloudOn: !!sec.cloud.on, cloudAgeDays: sec.cloud.on && sec.cloud.last ? Math.floor((Date.now() - sec.cloud.last) / 86400e3) : null, cloudOk: sec.cloud.ok !== false && (!sec.cloud.on || !EXTRA || EXTRA.dirOk()), backupAgeDays: sec.lastBackup ? Math.floor((Date.now() - Date.parse(sec.lastBackup)) / 86400e3) : null, backupLast: sec.lastBackup ? Date.parse(sec.lastBackup) : 0 }),
    noTick: () => !NOTIF_AUTO(),
  });
  return svc;
}
// ---------- auto-update ----------
/** Copy data + account (+ settings) before an update: backups/before-update-<version>-<time>/ (the last 3 are kept). */
function backupBeforeUpdate(ver) {
  const dir = path.join(P.backups(), `before-update-${String(ver).replace(/[^0-9A-Za-z.\-]/g, '')}-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  [P.data(), P.acct(), P.sec()].forEach((f) => { if (fs.existsSync(f)) K.atomicWrite(path.join(dir, path.basename(f)), fs.readFileSync(f)); });
  const all = fs.readdirSync(P.backups()).filter((n) => n.startsWith('before-update-')).sort();
  all.slice(0, Math.max(0, all.length - 3)).forEach((n) => { try { fs.rmSync(path.join(P.backups(), n), { recursive: true, force: true }); } catch (_) { /* ignore */ } });
  return dir;
}
/** Automatic restore after a failed start of a new version: put the data + account files of the newest pre-update backup back. */
function restoreUpdateBackup() {
  const all = fs.existsSync(P.backups()) ? fs.readdirSync(P.backups()).filter((n) => n.startsWith('before-update-')).sort() : [];
  if (!all.length) return false;
  const dir = path.join(P.backups(), all[all.length - 1]);
  const files = [P.data(), P.acct()].filter((f) => fs.existsSync(path.join(dir, path.basename(f))));
  if (!files.length) return false;
  files.forEach((f) => K.atomicWrite(f, fs.readFileSync(path.join(dir, path.basename(f)))));
  if (acct && dek) { try { loadAcct(); } catch (_) { /* the page will ask to log in again */ } }
  return true;
}
function makeUpdater() {
  const portable = !!process.env.PORTABLE_EXECUTABLE_FILE, devFeed = IS_DEV && !IS_TEST && !!process.env.MYMONEY_UPDATE_FEED;
  const supported = !IS_TEST && ((process.platform === 'win32' && app.isPackaged && !portable) || devFeed);
  const reason = supported ? '' : portable ? 'portable' : IS_TEST ? 'dev' : !app.isPackaged ? 'dev' : 'platform';
  let au = null;
  if (supported) {
    au = require('electron-updater').autoUpdater;
    if (devFeed) { au.forceDevUpdateConfig = true; au.setFeedURL({ provider: 'generic', url: process.env.MYMONEY_UPDATE_FEED }); }
  }
  return Upd.create({
    autoUpdater: au, supported, reason, version: app.getVersion(), now: () => Date.now(), T,
    get: () => sec.upd, set: (p) => { Object.assign(sec.upd, p); try { saveSec(); } catch (_) { /* ignore */ } },
    backup: (v) => backupBeforeUpdate(v),
    onReady: (v) => { if (NS) NS.updateReady(v); },          // calm "New version ready" (once a day) in the notification centre
    notify: (state) => { if (win && !win.isDestroyed() && unlocked) win.webContents.send('update:state', state); },
  });
}
function showWin() { if (!win || win.isDestroyed()) { createWindow(); return; } if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
/** "Start MyMoney when my computer starts": starts hidden in the tray. Portable builds must point at the real exe, not the temp copy. */
function applyLoginItem(on) {
  if (IS_TEST || !app.isPackaged) return;
  const o = { openAtLogin: !!on, args: ['--hidden'] };
  if (process.platform === 'win32' && process.env.PORTABLE_EXECUTABLE_FILE) o.path = process.env.PORTABLE_EXECUTABLE_FILE;
  app.setLoginItemSettings(o);
}
let trayBase = null, trayDot = null, overlay = null;
const dotOn = (img, size, r) => {      // paint a red dot (top right) on a copy of an icon
  const b = Buffer.from(img.resize({ width: size, height: size }).toBitmap()), cx = size - r - 1, cy = r + 1;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) { const i = (y * size + x) * 4; b[i] = 0x44; b[i + 1] = 0x44; b[i + 2] = 0xef; b[i + 3] = 255; }   // BGRA
  return nativeImage.createFromBitmap(b, { width: size, height: size });
};
/** Unread dot on the tray icon and the taskbar button. */
function setUnread(n) {
  try {
    if (tray && trayBase) { tray.setImage(n > 0 ? trayDot : trayBase); tray.setToolTip(n > 0 ? 'MyMoney (' + n + ')' : 'MyMoney'); }
    if (win && !win.isDestroyed() && process.platform === 'win32') win.setOverlayIcon(n > 0 ? overlay : null, n > 0 ? String(n) : '');
  } catch (_) { /* optional */ }
}

function init() {
  fs.mkdirSync(app.getPath('userData'), { recursive: true, mode: 0o700 });
  if (IS_TEST) K.KDF.N = 1 << 14;                              // tests only (never in a packaged app): 2^14 keeps the automated runs fast; unit tests assert the real value is 2^17
  sec = loadSec();
  { const cur = app.getVersion(); if (sec.upd.lastRunVersion && sec.upd.lastRunVersion !== cur) sec.upd.pendingVerify = true; sec.upd.lastRunVersion = cur; try { saveSec(); } catch (_) { /* ignore */ } }   // first start after an update: the data is verified (and restored from the pre-update backup if needed)
  NS = makeNS(); U = makeUpdater();
  // Crash recovery for an interrupted encryption switch: the plain file is only removed after the encrypted one is verified.
  const plainOld = P.data() + '.plain-old';
  try { if (!fs.existsSync(P.data()) && fs.existsSync(plainOld)) fs.renameSync(plainOld, P.data()); } catch (_) { /* ignore */ }
  try { fs.readdirSync(app.getPath('userData')).filter((n) => n.startsWith('mymoney-data.json.tmp-') || n.endsWith('.enc-new') || n.endsWith('.acct-new')).forEach((n) => K.secureDelete(path.join(app.getPath('userData'), n))); } catch (_) { /* ignore */ }
  fileKind = detectKind();
  // Very old versions kept the PIN hash INSIDE the data file. Pick it up so the old PIN can be checked once during the move.
  if (fileKind === 'plain' && !sec.pin) {
    try {
      const j = JSON.parse(readText(P.data())), s = j && j.settings;
      if (s && /^[a-f0-9]{32}$/.test(s.pinSalt || '') && /^[a-f0-9]{64}$/.test(s.pinHash || '')) { sec.pin = { salt: s.pinSalt, hash: s.pinHash, N: 16384, r: 8, p: 1 }; saveSec(); }
    } catch (_) { /* ignore */ }
  }
  wipe(dek); dek = null; envHeader = null; acct = null; stage = 'locked'; unlocked = false; if (INV) INV.onLock(); if (MINI) MINI.onLock(); viaRecovery = false; pendingBackup = null; regState = null; tfaPending = null; tfaFails = 0; quick = null;
  // brute-force counter (tamper-evident)
  let key = getMacKey();
  if (!key) { key = crypto.randomBytes(32); sec.macKey = protect(key) || 'pl:' + key.toString('base64'); sec.lock = null; }
  lockout = new Lockout({ store: { get: () => sec.lock || undefined, set: (o) => { sec.lock = o; saveSec(); } }, key, scale: T });
  makeQueue(); loadMailCfg();
  if (lockout.tampered) logEvent('lockout.tamper', {});
  applyProtection();
}

/** Screenshots / screen recording of this window are ALWAYS blocked on login, recovery and setup screens (they can show secrets). */
function applyProtection() { try { if (win && !win.isDestroyed()) win.setContentProtection(stage !== 'unlocked' || !!sec.screenshotProtection || pageProtect); } catch (_) { /* ignore */ } }

// ======================================================================
// Account file, activity log, alerts
// ======================================================================
function saveAcct() {
  if (!dek || !acct) return;
  const text = Acct.encode(dek, acct);
  K.atomicWrite(P.acct(), text);
  try { K.atomicWrite(P.acct() + '.bak', text); } catch (_) { /* ignore */ }
}
function loadAcct() {
  for (const f of [P.acct(), P.acct() + '.bak']) { try { acct = Acct.decode(dek, readText(f, 20 * 1024 * 1024)); return; } catch (_) { /* try the copy */ } }
  throw new AppError('DAMAGED', 'The account file is damaged');
}
/** Security events. Only small non-secret values (counts, codes). Before login they wait in the security file and move into the encrypted log at the next login. */
function logEvent(type, meta) {
  const m = meta || {};
  if (acct && dek) { Acct.logEvent(acct, type, m); try { saveAcct(); } catch (_) { /* ignore */ } }
  else { sec.preLog.push({ t: Date.now(), type, meta: m }); sec.preLog = sec.preLog.slice(-200); try { saveSec(); } catch (_) { /* ignore */ } }
}
/** Generic OS popup (private text, no amounts, no secrets). */
function popup(type, params) {
  const p = Texts.popup(type, sec.lang, params); if (!p) return;
  if (NS) NS.centerSec(p.title, p.body, type);                 // security alerts also appear in the notification centre
  if (IS_TEST) { app.emit('mymoney-test-popup', type, params); return; }
  try { if (Notification.isSupported()) new Notification({ title: p.title, body: p.body }).show(); } catch (_) { /* optional */ }
}
/** Security alert = OS popup + (if email alerts are ON) an email, sent immediately (never delayed by quiet hours or digests). */
function alertSec(type, params = {}) {
  popup(type, params);
  if (mailCfg && mailCfg.enabled && mailq) { const it = mailq.add({ type, lang: sec.lang, key: params.key || null, n: params.n, left: params.left }); if (it) mailq.tick().catch(() => {}); }
}

// ======================================================================
// Login: password, second factor, lockout accounting
// ======================================================================
/** One failed attempt (password, recovery key, 2FA code): counted, logged, and (at 5, 10, 15 ...) alerted. */
function registerFailure(type, meta) {
  const started = lockout.fail();
  logEvent(type, meta);
  if (started && lockout.fails % 5 === 0) {
    logEvent('lockout', { n: lockout.fails });
    alertSec('lockout', { n: lockout.fails, key: 'lockout:' + lockout.fails + ':' + Math.floor(Date.now() / 60000) });
  }
}
/** Unwrap the data key with the password ('pw') or the recovery key ('rk'). Wrong secret -> counted failure, SAME error for every cause. */
async function tryKey(which, secret) {
  const w = lockout.wait(); if (w > 0) throw new AppError('LOCKED_OUT', 'Too many attempts', { waitMs: w });
  const env = readEnv(), s = which === 'rk' ? K.normalizeRecoveryKey(secret) : secret;
  if (s) { try { return await K.unwrapDek(env.wraps[which], s, env.kdf); } catch (e) { if (e.code !== 'BAD_SECRET') throw e; } }
  registerFailure('login.failed', { m: which });
  throw new AppError('BAD_SECRET', 'Wrong password', { waitMs: lockout.wait(), attemptsLeft: lockout.attemptsLeft() });
}
/** Take the key, open the encrypted account, bring in what happened while locked. */
function openAccount(key) {
  dek = key; const env = readEnv(); envHeader = { kdf: env.kdf, wraps: env.wraps };
  try { loadAcct(); } catch (e) { wipe(dek); dek = null; envHeader = null; throw e; }
  if (sec.preLog.length) { sec.preLog.forEach((e) => acct.log.push(e)); acct.log.sort((a, b) => a.t - b.t); sec.preLog = []; saveSec(); }
}
function dropToLogin() {
  wipe(dek); dek = null; envHeader = null; acct = null; stage = 'locked'; unlocked = false; if (INV) INV.onLock(); if (MINI) MINI.onLock(); viaRecovery = false; tfaFails = 0; tfaPending = null;
  applyProtection();
}
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const TRUST_MS = 30 * 86400e3;
function isTrusted() {
  const tok = unprotect(sec.trustTok); if (!tok) return false;
  const h = sha(tok);
  return acct.trusted.some((t) => t.hash === h && Date.now() - t.created < TRUST_MS);
}
function addTrusted() {
  if (!safeOk()) throw new AppError('UNAVAILABLE', 'Not available on this computer');
  const tok = crypto.randomBytes(32);
  acct.trusted.push({ id: crypto.randomBytes(8).toString('hex'), hash: sha(tok), created: Date.now() });
  acct.trusted = acct.trusted.slice(-5); sec.trustTok = protect(tok); saveSec();
  logEvent('trusted.added', {}); alertSec('trusted_added');
}
function clearTrusted() { if (acct) acct.trusted = []; sec.trustTok = null; saveSec(); }

/** Called after the LAST factor is accepted. Returns what the banner needs. */
function finishLogin(method) {
  stage = 'unlocked'; unlocked = true; if (method !== 'quick') sessionStart = Date.now(); lastActivity = Date.now(); tfaFails = 0; viaRecovery = false; tfaPending = null;
  lockout.ok();
  if (NS) NS.onUnlock();
  if (U) U.afterLogin(); if (INV) INV.onUnlock();                                         // update check 30 s after the login
  const sinceInfo = acct.lastLogin ? Acct.since(acct, acct.lastLogin) : { failed: 0, last: 0, lockouts: 0 };
  Acct.logEvent(acct, 'login.ok', { m: method }); acct.lastLogin = Date.now();
  // reminders (each at most once a month): 2FA off, password very old, few backup codes
  const notices = [], now = Date.now();
  if (!acct.totp.enabled && !acct.remind.never && now - acct.remind.lastTfa > 30 * 86400e3) { acct.remind.lastTfa = now; notices.push({ type: 'twofa_remind' }); popup('twofa_remind'); }
  if (acct.pwChangedAt && now - acct.pwChangedAt > 365 * 86400e3 && now - acct.remind.lastPw > 30 * 86400e3) { acct.remind.lastPw = now; notices.push({ type: 'pw_old' }); popup('pw_old'); }
  if (acct.totp.enabled && acct.backup.length < 3) notices.push({ type: 'backup_low', left: acct.backup.length });
  saveAcct(); syncMail(); applyProtection();
  if (mailq) mailq.tick().catch(() => {});
  return { since: sinceInfo, notices, notif: NS ? NS.afterLogin(require('../../package.json').version) : null };
}
/** Check the second factor: an authenticator code (replay-protected) or, if allowed, a one-time backup code. Returns 'totp' | 'backup' | null. */
async function checkSecondFactor(code, allowBackup) {
  const step = TOTP.verify(acct.totp.secret, code, Date.now(), acct.totp.lastStep);
  if (step !== null) { acct.totp.lastStep = step; saveAcct(); return 'totp'; }
  if (allowBackup && useBackupCode(code)) return 'backup';
  return null;
}
/** A backup code works ONCE: its hash is deleted the moment it is accepted. */
function useBackupCode(code) {
  const i = TOTP.findBackupCode(code, acct.backup); if (i < 0) return false;
  acct.backup.splice(i, 1); logEvent('backup.used', { left: acct.backup.length }); saveAcct();
  alertSec('backup_used', { left: acct.backup.length });
  if (acct.backup.length < 3) popup('backup_low', { left: acct.backup.length });
  return true;
}
/** A wrong code in the 2FA step: counted like a wrong password; after 5 (or a lockout) the user is sent back to the password step. */
function twofaFailed(via) {
  tfaFails++; registerFailure('tfa.failed', { via });
  const back = tfaFails >= 5 || lockout.wait() > 0;
  const info = { waitMs: lockout.wait(), attemptsLeft: Math.max(0, 5 - tfaFails), back };
  if (back) dropToLogin();
  throw new AppError('BAD_CODE', 'Wrong code', info);
}
/** Re-check the password (and the 2FA code when 2FA is on) before a sensitive change. */
async function requireReauth(proof, { allowBackup = false } = {}) {
  const p = argObj(proof, 'proof'); secretOk(p.password, 'password');
  const key = await tryKey('pw', p.password); wipe(key);
  if (acct.totp.enabled) {
    V.str(p.code, 'code', { min: 1, max: 20 });
    if (!(await checkSecondFactor(p.code, allowBackup))) { registerFailure('tfa.failed', { via: 'reauth' }); throw new AppError('BAD_CODE', 'Wrong code', { waitMs: lockout.wait(), attemptsLeft: lockout.attemptsLeft() }); }
  }
}

// ======================================================================
// Lock / quick unlock / session
// ======================================================================
const clearQuick = () => { if (quick) { quick = null; } };
/** full=true (log out, session expired): nothing stays in memory, the next open needs password + 2FA. A normal lock may keep the quick-unlock wrap (memory only). */
function lockNow(full) {
  pageProtect = false; reauthAt = 0;
  if (stage === 'locked' && !dek) return false;
  if (full) clearQuick();
  if (NS) NS.onLock();                                          // keep only the private calendar so reminders still work while locked
  wipe(dek); dek = null; envHeader = null; acct = null; stage = 'locked'; unlocked = false; if (INV) INV.onLock(); if (MINI) MINI.onLock(); viaRecovery = false; pendingBackup = null; tfaFails = 0; tfaPending = null;
  BrowserWindow.getAllWindows().forEach((w) => { if (w !== win && !w.isDestroyed()) w.destroy(); });   // close the PDF viewer
  applyProtection();
  if (win && !win.isDestroyed()) win.webContents.send('app:locked');
  return true;
}

// ======================================================================
// IPC plumbing
// ======================================================================
const norm = (u) => { try { const p = path.normalize(fileURLToPath(u)); return process.platform === 'win32' ? p.toLowerCase() : p; } catch (_) { return null; } };
/** Only OUR window showing OUR page may call the API. */
function senderOk(e) {
  if (!win || win.isDestroyed() || e.sender !== win.webContents) return false;
  const url = e.senderFrame && e.senderFrame.url; if (!url) return false;
  const a = norm(url.split('#')[0].split('?')[0]);
  return a !== null && a === norm(INDEX_URL);
}
let inflight = 0;      // requests being handled right now (a half-finished login is never dropped under a running key derivation)
function handle(channel, fn, opts = {}) {
  ipcMain.handle(channel, async (e, ...args) => {
    inflight++;
    try {
      if (!senderOk(e)) throw new AppError('FORBIDDEN', 'Forbidden');
      if (!opts.open && !unlocked) throw new AppError('LOCKED', 'Locked');
      if (stage === 'twofa' || stage === 'reset') lastActivity = Date.now();   // a half-finished login that is being worked on is not "abandoned" (also while a slow key derivation runs)
      const res = await fn(...args);
      if (unlocked && !opts.open) lastActivity = Date.now();       // any real work (e.g. a slow encryption) counts as activity
      return res;
    } catch (err) { return { ok: false, error: publicError(err) }; } finally { inflight--; }
  });
}
const argObj = (v, p) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) throw new AppError('INVALID_INPUT', p + ': must be an object'); return v; };

// ---------- auth: login ----------
const needState = (...ok) => { if (!ok.includes(authState())) throw new AppError('STATE', 'This action is not possible right now'); };
handle('auth:status', () => {
  const st = authState();
  return { ok: true, state: st, name: sec.name, lang: sec.lang, waitMs: lockout.wait(), attemptsLeft: lockout.attemptsLeft(), quick: !!quick && st === 'login',
    legacy: st === 'migrate' ? fileKind : null, legacyPin: st === 'migrate' && fileKind === 'plain' && !!sec.pin,
    legacyOk: st === 'migrate' && ((regState && regState.legacyOk) || (fileKind === 'plain' && !sec.pin)),
    safeAvailable: safeOk(), tampered: lockout.tampered, now: Date.now() };
}, { open: true });
handle('auth:unlock', async (password) => {
  needState('login'); secretOk(password, 'password');
  const key = await tryKey('pw', password);
  openAccount(key);
  if (acct.totp.enabled && !isTrusted()) { stage = 'twofa'; tfaFails = 0; lastActivity = Date.now(); applyProtection(); return { ok: true, need2fa: true, now: Date.now() }; }
  const method = acct.totp.enabled ? 'trusted' : 'password';
  if (method === 'trusted') logEvent('trusted.login', {});
  return Object.assign({ ok: true, need2fa: false }, finishLogin(method));
}, { open: true });
handle('auth:verify2fa', async (code, trust) => {
  needState('twofa'); V.str(code, 'code', { min: 1, max: 20 });
  if (lockout.wait() > 0) { const w = lockout.wait(); dropToLogin(); throw new AppError('LOCKED_OUT', 'Too many attempts', { waitMs: w, back: true }); }
  if (!(await checkSecondFactor(code, false))) twofaFailed('totp');
  if (trust === true) { try { addTrusted(); } catch (_) { /* no OS secure storage: just no "trusted computer" */ } }
  return Object.assign({ ok: true }, finishLogin('totp'));
}, { open: true });
handle('auth:verifyBackup', async (code) => {
  needState('twofa'); V.str(code, 'code', { min: 1, max: 20 });
  if (lockout.wait() > 0) { const w = lockout.wait(); dropToLogin(); throw new AppError('LOCKED_OUT', 'Too many attempts', { waitMs: w, back: true }); }
  if (!useBackupCode(code)) twofaFailed('backup');
  return Object.assign({ ok: true, usedBackup: true, left: acct.backup.length }, finishLogin('backup'));
}, { open: true });
handle('auth:abort2fa', () => { if (stage === 'twofa' || stage === 'reset') dropToLogin(); return { ok: true }; }, { open: true });

// ---------- auth: forgot password / lost phone ----------
handle('auth:recover', async (keyText) => {
  needState('login'); V.str(keyText, 'recoveryKey', { min: 8, max: 64 });
  const key = await tryKey('rk', keyText);
  openAccount(key); stage = 'reset'; viaRecovery = true; lastActivity = Date.now();
  logEvent('recovery.used', {}); alertSec('recovery');
  return { ok: true, mustReset: true };
}, { open: true });
/** After a recovery-key unlock: choose a new password. A NEW recovery key is generated (the old one is retired). */
handle('auth:resetPassword', async (newPw) => {
  needState('reset'); secretOk(newPw, 'password');
  const bad = PW.check(newPw, [acct.profile.name, (acct.profile.email || '').split('@')[0]]); if (bad) throw new AppError('WEAK', 'Password not accepted', { reason: bad });
  const rkText = K.generateRecoveryKey(), kdf = { name: 'scrypt', N: K.KDF.N, r: 8, p: 1 };
  rewriteWraps({ pw: await K.wrapDek(dek, newPw, kdf), rk: await K.wrapDek(dek, rkText, kdf) }, kdf);
  acct.pwChangedAt = Date.now(); acct.pwScore = PW.strength(newPw).score; acct.recoverySaved = false;
  logEvent('password.changed', { via: 'recovery' }); alertSec('pwchanged');
  if (acct.totp.enabled) { stage = 'twofa'; tfaFails = 0; saveAcct(); return { ok: true, recoveryKey: rkText, need2fa: true, now: Date.now() }; }
  return Object.assign({ ok: true, recoveryKey: rkText, need2fa: false }, finishLogin('recovery'));
}, { open: true });
/**
 * Lost phone AND backup codes: the recovery key + the password together may switch 2FA off.
 * There is no waiting period (offline app), so this is logged, announced by popup/email, and a new recovery key is made.
 */
handle('auth:lostPhone', async (keyText, password) => {
  needState('login'); V.str(keyText, 'recoveryKey', { min: 8, max: 64 }); secretOk(password, 'password');
  const key = await tryKey('rk', keyText), k2 = await tryKey('pw', password); wipe(k2);
  openAccount(key);
  acct.totp = { enabled: false, secret: null, lastStep: -1 }; acct.backup = []; clearTrusted();
  const rkText = K.generateRecoveryKey(), env = readEnv();
  rewriteWraps({ pw: env.wraps.pw, rk: await K.wrapDek(dek, rkText, env.kdf) }, env.kdf);
  acct.recoverySaved = false;
  logEvent('recovery.used', { via: 'lostphone' }); logEvent('tfa.off', { via: 'recovery' }); alertSec('recovery'); alertSec('tfa_off');
  return Object.assign({ ok: true, recoveryKey: rkText }, finishLogin('lostphone'));
}, { open: true });

// ---------- auth: quick unlock, lock, logout ----------
handle('auth:quickUnlock', async (pin) => {
  needState('login'); if (!quick) throw new AppError('STATE', 'Quick unlock is not available'); V.str(pin, 'pin', { min: 4, max: 8 });
  const w = lockout.wait(); if (w > 0) throw new AppError('LOCKED_OUT', 'Too many attempts', { waitMs: w });
  let key; try { key = await K.unwrapDek(quick.wrap, pin, quick.kdf); }
  catch (e) { if (e.code !== 'BAD_SECRET') throw e; quick.fails++; registerFailure('login.failed', { m: 'quick' }); const gone = quick.fails >= 5; if (gone) clearQuick(); throw new AppError('BAD_SECRET', 'Wrong PIN', { waitMs: lockout.wait(), attemptsLeft: Math.max(0, 5 - lockout.fails), back: gone }); }
  openAccount(key);
  return Object.assign({ ok: true }, finishLogin('quick'));
}, { open: true });
handle('auth:lock', () => ({ ok: true, locked: lockNow(false) }), { open: true });
handle('auth:logout', () => Object.assign({ ok: true }, logoutRequest()), { open: true });
// re-check the password before showing a document number (needed when the session is older than 5 minutes)
handle('auth:recent', () => ({ ok: true, recent: Date.now() - Math.max(reauthAt, sessionStart || 0) < 5 * 60 * 1000 }));
handle('auth:reconfirm', async (password) => { secretOk(password, 'password'); await tryKey('pw', password); reauthAt = Date.now(); return { ok: true }; });
// the Documents page is never captured by screenshots / screen sharing (always on while it is open)
handle('ui:protect', (on) => { pageProtect = on === true; applyProtection(); return { ok: true }; });
handle('auth:activity', () => { if (unlocked) lastActivity = Date.now(); return { ok: true }; }, { open: true });
handle('pw:check', (password, name, email) => {
  V.str(password, 'password', { max: 128 }); const nm = typeof name === 'string' ? name.slice(0, 40) : '', em = typeof email === 'string' ? email.slice(0, 254).split('@')[0] : '';
  const s = PW.strength(password, [nm, em]); return { ok: true, score: s.score, label: s.label, common: s.common, personal: !!s.personal, tooShort: s.tooShort, min: PW.MIN_LEN };
}, { open: true });
handle('help:gmail', async () => {                       // the ONE place the app opens a web page: a fixed Google help URL, in the user's own browser, only when clicked
  const { shell } = require('electron'); await shell.openExternal('https://support.google.com/accounts/answer/185833'); return { ok: true };
}, { open: true });

// ---------- registration / migration wizard (nothing is written until the last step) ----------
function regReady() {
  needState('register', 'migrate');
  if (!regState) regState = { legacy: fileKind === 'none' ? null : fileKind, legacyOk: fileKind === 'none' || (fileKind === 'plain' && !sec.pin), key: null, keyConfirmed: false };
  return regState;
}
/** Old version: prove who you are (old PIN, or old password if encryption was on) before the data is moved. */
handle('auth:legacyUnlock', async (secret) => {
  const r = regReady(); secretOk(secret);
  const w = lockout.wait(); if (w > 0) throw new AppError('LOCKED_OUT', 'Too many attempts', { waitMs: w });
  let good = false;
  if (fileKind === 'plain' && sec.pin) good = await checkPin(secret);
  else if (fileKind === 'enc') { const env = readEnv(); try { r.legacyKey = await K.unwrapDek(env.wraps.pw, secret, env.kdf); good = true; } catch (e) { if (e.code !== 'BAD_SECRET') throw e; } }
  else good = true;
  if (!good) { registerFailure('login.failed', { m: 'legacy' }); throw new AppError('BAD_SECRET', 'Wrong password', { waitMs: lockout.wait(), attemptsLeft: lockout.attemptsLeft() }); }
  lockout.ok(); r.legacyOk = true; return { ok: true };
}, { open: true });
handle('reg:create', async (o) => {
  const r = regReady(); if (!r.legacyOk) throw new AppError('LOCKED', 'Locked');
  const p = argObj(o, 'input'), name = V.str(p.name, 'name', { min: 1, max: 40 }).trim(); if (!name) throw new AppError('INVALID_INPUT', 'name: required');
  const email = p.email ? V.str(p.email, 'email', { max: 254 }).trim() : ''; if (email && !Mailer.isEmail(email)) throw new AppError('INVALID_INPUT', 'email: invalid');
  const hint = p.hint ? V.str(p.hint, 'hint', { max: 100 }) : '', password = V.str(p.password, 'password', { min: 1, max: 128 });
  if (['en', 'fr', 'ar'].includes(p.lang)) sec.lang = p.lang;
  const bad = PW.check(password, [name, email.split('@')[0]]); if (bad) throw new AppError('WEAK', 'Password not accepted', { reason: bad });
  if (hint && hint.toLowerCase().includes(password.toLowerCase())) throw new AppError('HINT', 'The hint contains the password');
  const key = r.legacy === 'enc' ? r.legacyKey : K.newDek(), recoveryKey = K.generateRecoveryKey(), kdf = { name: 'scrypt', N: K.KDF.N, r: 8, p: 1 };
  if (!key) throw new AppError('LOCKED', 'Locked');
  r.header = { kdf, wraps: { pw: await K.wrapDek(key, password, kdf), rk: await K.wrapDek(key, recoveryKey, kdf) } };
  r.key = key; r.recoveryKey = recoveryKey; r.password = password; r.keyConfirmed = false; r.profile = { name, email, hint };
  r.totp = null; r.backup = null; r.totpPending = null;
  return { ok: true, recoveryKey };
}, { open: true });
/** The user must re-type the last two groups: proves the key was really written down. */
handle('reg:verifyKey', (g7, g8) => {
  const r = regReady(); if (!r.recoveryKey) throw new AppError('STATE', 'Create the account first');
  V.str(g7, 'g7', { max: 8 }); V.str(g8, 'g8', { max: 8 });
  const grp = r.recoveryKey.split('-');
  if (g7.trim().toUpperCase() !== grp[6] || g8.trim().toUpperCase() !== grp[7]) throw new AppError('KEY_MISMATCH', 'The groups do not match');
  r.keyConfirmed = true; return { ok: true };
}, { open: true });
handle('reg:totpBegin', () => {
  const r = regReady(); if (!r.keyConfirmed) throw new AppError('STATE', 'Confirm the recovery key first');
  r.totpPending = TOTP.generateSecret();
  return { ok: true, secret: TOTP.groupSecret(r.totpPending), uri: TOTP.otpauthUri(r.totpPending, r.profile.name), now: Date.now() };
}, { open: true });
handle('reg:totpConfirm', (code) => {
  const r = regReady(); if (!r.totpPending) throw new AppError('STATE', 'Start the setup first'); V.str(code, 'code', { min: 1, max: 20 });
  const step = TOTP.verify(r.totpPending, code, Date.now(), -1);
  if (step === null) throw new AppError('BAD_CODE', 'Wrong code', { now: Date.now() });
  const codes = TOTP.generateBackupCodes(10);
  r.totp = { enabled: true, secret: r.totpPending, lastStep: step }; r.backup = codes.map((c) => TOTP.hashBackupCode(c));
  return { ok: true, codes: codes.map(TOTP.formatBackupCode) };
}, { open: true });
/** Gmail App Password: held in memory until the end; a test email is sent at once so a wrong password / no internet shows immediately. */
handle('reg:mail', async (pass, fromIn) => {
  const r = regReady(); if (!r.keyConfirmed) throw new AppError('STATE', 'Confirm the recovery key first');
  const clean = V.str(pass, 'password', { min: 1, max: 80 }).replace(/\s/g, ''); if (clean.length < 8 || clean.length > 64) throw new AppError('INVALID_INPUT', 'password: invalid');
  const from = V.str(fromIn, 'from', { min: 3, max: 254 }).trim(); if (!Mailer.isEmail(from)) throw new AppError('INVALID_INPUT', 'email: invalid');
  const to = r.profile.email || from;
  r.mail = { from, to, pass: clean }; r.mailOk = false;
  try { await Mailer.send(r.mail, 'test', sec.lang); r.mailOk = true; }
  catch (e) { throw new AppError('MAIL', 'Email test failed', { mailCode: e.mailCode || 'other' }); }
  return { ok: true, to };
}, { open: true });
handle('reg:commit', async (doc) => {
  const r = regReady(); if (!r.keyConfirmed) throw new AppError('STATE', 'Confirm the recovery key first');
  const out = await commitRegistration(doc);
  return Object.assign({ ok: true }, out);
}, { open: true });

/**
 * THE MIGRATION. Order matters, and nothing is deleted before everything has been verified:
 *  1 back up the current data file and check the copy opens
 *  2 build the new encrypted files in memory and check they open (password AND recovery key)
 *  3 swap them in; check again from disk; on ANY failure roll back automatically (old file restored, new files removed)
 *  4 only then convert receipts and securely delete the old plain files, the plain .bak and the plain auto-backups
 */
async function commitRegistration(docIn) {
  const r = regState, f = P.data(), old = f + '.plain-old', hadData = fs.existsSync(f);
  let doc;
  if (r.legacy === 'plain') doc = decodeText(readText(f));
  else if (r.legacy === 'enc') { const keep = dek; dek = r.key; try { doc = decodeText(readText(f)); } finally { dek = keep; } }
  else doc = V.sanitize(argObj(docIn, 'document'));
  const json = JSON.stringify(doc);
  let backupFile = null;
  if (hadData) {
    fs.mkdirSync(P.backups(), { recursive: true, mode: 0o700 });
    backupFile = path.join(P.backups(), `pre-account-${new Date().toISOString().replace(/[:.]/g, '-')}.mymoney`);
    const orig = fs.readFileSync(f); K.atomicWrite(backupFile, orig);
    const copy = fs.readFileSync(backupFile);
    if (!copy.equals(orig)) throw new AppError('MIGRATION', 'The safety backup could not be verified; nothing was changed');
    const keep = dek; dek = r.legacy === 'enc' ? r.key : null; try { decodeText(copy.toString('utf8')); } catch (_) { throw new AppError('MIGRATION', 'The safety backup does not open; nothing was changed'); } finally { dek = keep; }
  }
  const text = K.encryptDoc(r.key, r.header, json);
  const chk = K.parseFile(text), k2 = await K.unwrapDek(chk.env.wraps.pw, r.password, chk.env.kdf), k3 = await K.unwrapDek(chk.env.wraps.rk, r.recoveryKey, chk.env.kdf);
  if (K.decryptDoc(k2, chk.env) !== json || !k3.equals(r.key)) throw new AppError('MIGRATION', 'Verification failed; nothing was changed');
  wipe(k2); wipe(k3);
  const now = Date.now(), account = Acct.defaults();
  account.profile = Object.assign({}, r.profile); account.pwChangedAt = now; account.pwScore = PW.strength(r.password, [r.profile.name]).score;
  account.recoverySaved = true; account.setupDone = true; account.remind.lastTfa = now; account.remind.lastPw = now;
  if (r.totp) { account.totp = Object.assign({}, r.totp); account.backup = r.backup.slice(); Acct.logEvent(account, 'tfa.on', {}, now); }
  if (r.mail) account.email = Object.assign(account.email, { enabled: !!r.mailOk, from: r.mail.from, to: r.mail.to, pass: r.mail.pass, lastOk: r.mailOk, lastAt: now });
  else account.email.to = r.profile.email || ''; 
  Acct.logEvent(account, r.legacy ? 'account.migrated' : 'account.created', {}, now);
  const acctText = Acct.encode(r.key, account);
  if (Acct.decode(r.key, acctText).profile.name !== r.profile.name) throw new AppError('MIGRATION', 'Verification failed; nothing was changed');
  try {
    K.atomicWrite(f + '.enc-new', text);
    if (hadData) fs.renameSync(f, old);
    fs.renameSync(f + '.enc-new', f);
    K.atomicWrite(P.acct(), acctText);
    const again = K.parseFile(readText(f)), k4 = await K.unwrapDek(again.env.wraps.pw, r.password, again.env.kdf);
    if (K.decryptDoc(k4, again.env) !== json) throw new Error('verify'); wipe(k4);
    Acct.decode(r.key, readText(P.acct()));
  } catch (e) {                                                           // ROLLBACK: put everything back exactly as it was
    try { if (hadData && fs.existsSync(old)) { fs.rmSync(f, { force: true }); fs.renameSync(old, f); } else if (!hadData) fs.rmSync(f, { force: true }); } catch (_) { /* ignore */ }
    try { fs.rmSync(P.acct(), { force: true }); fs.rmSync(P.acct() + '.bak', { force: true }); fs.rmSync(f + '.enc-new', { force: true }); } catch (_) { /* ignore */ }
    throw new AppError('MIGRATION', 'Migration failed; your data was left unchanged');
  }
  // verified: switch over, then clean up
  dek = r.key; envHeader = r.header; fileKind = 'enc'; acct = account;
  try { if (r.legacy !== 'enc') convertAttachments(true, dek); } catch (_) { /* mixed files are still readable */ }
  try { K.secureDelete(old); K.secureDelete(P.bak()); K.atomicWrite(P.bak(), text); } catch (_) { /* ignore */ }
  try { fs.readdirSync(P.backups()).forEach((n) => { const bf = path.join(P.backups(), n); if (bf === backupFile) return; try { if (K.parseFile(readText(bf)).kind === 'plain') K.secureDelete(bf); } catch (_) { K.secureDelete(bf); } }); } catch (_) { /* no backups folder */ }
  if (backupFile) {                                                        // keep the safety backup, but encrypted like everything else
    try { const bt = K.encryptDoc(dek, { kdf: r.header.kdf, wraps: r.header.wraps, extra: { kind: 'backup' } }, JSON.stringify({ data: doc, attachments: {} }), K.AAD_BACKUP); K.secureDelete(backupFile); K.atomicWrite(backupFile, bt); } catch (_) { /* ignore */ }
  }
  sec.pin = null; sec.name = r.profile.name; saveSec(); regState = null;
  const out = finishLogin('register');
  logEvent('login.ok', { m: 'register' });
  return out;
}

// ---------- account / password ----------
handle('acct:profile', (o) => {
  const p = argObj(o, 'input'), name = V.str(p.name, 'name', { min: 1, max: 40 }).trim(), hint = p.hint ? V.str(p.hint, 'hint', { max: 100 }) : '';
  if (!name) throw new AppError('INVALID_INPUT', 'name: required');
  acct.profile.name = name; acct.profile.hint = hint; sec.name = name; saveAcct(); saveSec(); return { ok: true };
});
handle('acct:changePassword', async (proof, newPw) => {
  secretOk(newPw, 'password'); await requireReauth(proof);
  const bad = PW.check(newPw, [acct.profile.name, (acct.profile.email || '').split('@')[0]]); if (bad) throw new AppError('WEAK', 'Password not accepted', { reason: bad });
  if (newPw === proof.password) throw new AppError('WEAK', 'Password not accepted', { reason: 'same' });
  const env = readEnv();
  rewriteWraps({ pw: await K.wrapDek(dek, newPw, env.kdf), rk: env.wraps.rk }, env.kdf);
  acct.pwChangedAt = Date.now(); acct.pwScore = PW.strength(newPw).score; logEvent('password.changed', {}); saveAcct(); alertSec('pwchanged');
  return { ok: true };
});
handle('acct:keySaved', () => { acct.recoverySaved = true; saveAcct(); return { ok: true }; });
handle('rk:regen', async (proof) => {
  await requireReauth(proof);
  const env = readEnv(), rkText = K.generateRecoveryKey();
  rewriteWraps({ pw: env.wraps.pw, rk: await K.wrapDek(dek, rkText, env.kdf) }, env.kdf);
  acct.recoverySaved = false; logEvent('recovery.regen', {}); saveAcct();
  return { ok: true, recoveryKey: rkText };
});
handle('acct:remind', (choice) => { if (choice === 'never') { acct.remind.never = true; saveAcct(); } return { ok: true }; });

// ---------- two-factor ----------
handle('tfa:begin', async (proof) => {
  await requireReauth(proof, { allowBackup: true });          // turning on: password. Resetting: password + code OR backup code
  tfaPending = { secret: TOTP.generateSecret(), reset: acct.totp.enabled };
  return { ok: true, secret: TOTP.groupSecret(tfaPending.secret), uri: TOTP.otpauthUri(tfaPending.secret, acct.profile.name), now: Date.now() };
});
handle('tfa:confirm', (code) => {
  if (!tfaPending) throw new AppError('STATE', 'Start the setup first'); V.str(code, 'code', { min: 1, max: 20 });
  const step = TOTP.verify(tfaPending.secret, code, Date.now(), -1);
  if (step === null) throw new AppError('BAD_CODE', 'Wrong code', { now: Date.now() });
  const codes = TOTP.generateBackupCodes(10), wasReset = tfaPending.reset;
  acct.totp = { enabled: true, secret: tfaPending.secret, lastStep: step }; acct.backup = codes.map((c) => TOTP.hashBackupCode(c)); tfaPending = null;
  if (wasReset) { clearTrusted(); logEvent('tfa.reset', {}); saveAcct(); alertSec('tfa_reset'); } else { logEvent('tfa.on', {}); saveAcct(); }
  return { ok: true, codes: codes.map(TOTP.formatBackupCode) };
});
handle('tfa:disable', async (proof) => {
  if (!acct.totp.enabled) throw new AppError('STATE', 'Two-factor authentication is not on');
  await requireReauth(proof);                                // password + a current authenticator code (a backup code is not accepted here)
  acct.totp = { enabled: false, secret: null, lastStep: -1 }; acct.backup = []; clearTrusted(); logEvent('tfa.off', {}); saveAcct(); alertSec('tfa_off');
  return { ok: true };
});
handle('tfa:regen', async (proof) => {
  if (!acct.totp.enabled) throw new AppError('STATE', 'Two-factor authentication is not on');
  await requireReauth(proof);
  const codes = TOTP.generateBackupCodes(10); acct.backup = codes.map((c) => TOTP.hashBackupCode(c)); logEvent('backup.regen', {}); saveAcct();
  return { ok: true, codes: codes.map(TOTP.formatBackupCode) };
});
handle('trust:revoke', () => { clearTrusted(); logEvent('trusted.removed', {}); saveAcct(); return { ok: true }; });
handle('quick:set', async (pin, password) => {
  V.str(pin, 'pin', { pattern: /^\d{4,8}$/ }); secretOk(password, 'password');
  const k = await tryKey('pw', password); wipe(k);
  const kdf = { name: 'scrypt', N: 1 << 15, r: 8, p: 1 };
  quick = { wrap: await K.wrapDek(dek, pin, kdf), kdf, fails: 0 }; return { ok: true };
});
handle('quick:remove', () => { clearQuick(); return { ok: true }; });

// ---------- email alerts ----------
handle('mail:save', async (o, proof) => {
  const p = argObj(o, 'input'); await requireReauth(proof);
  const to = V.str(p.to, 'to', { max: 254 }).trim(), from = V.str(p.from, 'from', { max: 254 }).trim();
  if (!Mailer.isEmail(to) || !Mailer.isEmail(from)) throw new AppError('INVALID_INPUT', 'email: invalid');
  const enabled = V.bool(p.enabled, 'enabled'); if (enabled && !acct.email.pass) throw new AppError('STATE', 'Enter the Gmail App Password first');
  Object.assign(acct.email, { to, from, enabled }); acct.profile.email = to; logEvent('email.settings', { on: enabled }); saveAcct(); syncMail();
  return { ok: true };
});
handle('mail:password', async (pass, proof, fromIn) => {
  await requireReauth(proof);
  if (fromIn !== undefined && fromIn !== null && fromIn !== '') { const f = V.str(fromIn, 'from', { min: 3, max: 254 }).trim(); if (!Mailer.isEmail(f)) throw new AppError('INVALID_INPUT', 'email: invalid'); acct.email.from = f; }
  const clean = V.str(pass, 'password', { min: 1, max: 80 }).replace(/\s/g, ''); if (clean.length < 8 || clean.length > 64) throw new AppError('INVALID_INPUT', 'password: invalid');
  if (!acct.email.from) acct.email.from = Mailer.isEmail(acct.profile.email) ? acct.profile.email : '';
  if (!Mailer.isEmail(acct.email.from)) throw new AppError('INVALID_INPUT', 'email: invalid');
  if (!acct.email.to) acct.email.to = acct.profile.email || acct.email.from;
  acct.email.pass = clean; acct.email.enabled = false; saveAcct(); syncMail();
  return sendTestMail(true);
});
async function sendTestMail(enableOnSuccess) {
  if (!acct.email.pass) throw new AppError('STATE', 'Enter the Gmail App Password first');
  try { await Mailer.send({ from: acct.email.from, to: acct.email.to, pass: acct.email.pass }, 'test', sec.lang); }
  catch (e) { acct.email.lastOk = false; acct.email.lastAt = Date.now(); acct.email.lastCode = e.mailCode || 'other'; sec.mailStatus = { ok: false, at: Date.now(), code: acct.email.lastCode }; logEvent('email.test', { ok: false, c: acct.email.lastCode }); saveAcct(); saveSec(); throw new AppError('MAIL', 'Email test failed', { mailCode: acct.email.lastCode }); }
  acct.email.lastOk = true; acct.email.lastAt = Date.now(); acct.email.lastCode = ''; if (enableOnSuccess) acct.email.enabled = true;
  sec.mailStatus = { ok: true, at: Date.now(), code: '' }; logEvent('email.test', { ok: true }); saveAcct(); syncMail();
  return { ok: true };
}
handle('mail:test', () => sendTestMail(false));
handle('mail:retry', (id) => { V.str(id, 'id', { min: 16, max: 16 }); const ok = mailq.retry(id); if (ok) mailq.tick().catch(() => {}); return { ok };});
handle('log:get', () => {
  const failedIds = new Set(mailq.list().filter((i) => i.status !== 'sent').map((i) => i.id));
  const rows = acct.log.slice(-400).reverse().map((e) => ({ t: e.t, type: e.type, meta: e.meta, retry: e.type === 'email.failed' && failedIds.has(e.meta && e.meta.id) }));
  return { ok: true, log: rows, now: Date.now() };
});

// ---------- data ----------
/**
 * One-time move to the gold-by-karat model (data version 0 -> 1). SAFE ORDER:
 *  1 back up the current document (encrypted backup file) and check that the backup opens and equals the original
 *  2 migrate in memory, validate it
 *  3 write it, read it back from disk and compare
 *  4 any failure: put the previous file back byte for byte and carry on with the unmigrated data (nothing is lost)
 * Returns { doc, status: 'none' | 'migrated' | 'failed' }.
 */
function migrateGoldSafely(doc) {
  if (!doc || (doc.gold && doc.gold.v >= 1)) return { doc, status: 'none' };
  const f = P.data(), before = fs.readFileSync(f), beforeJson = JSON.stringify(doc);
  try {
    fs.mkdirSync(P.backups(), { recursive: true, mode: 0o700 });
    const bf = path.join(P.backups(), `pre-gold-${new Date().toISOString().replace(/[:.]/g, '-')}.mymoney`);
    const bt = K.encryptDoc(dek, { kdf: envHeader.kdf, wraps: envHeader.wraps, extra: { kind: 'backup' } }, JSON.stringify({ data: doc, attachments: {} }), K.AAD_BACKUP);
    K.atomicWrite(bf, bt);
    const pb = K.parseFile(fs.readFileSync(bf, 'utf8')), back = JSON.parse(K.decryptDoc(dek, pb.env, K.AAD_BACKUP));
    if (JSON.stringify(V.sanitize(back.data)) !== beforeJson) throw new Error('backup does not match');
    const work = JSON.parse(beforeJson); Core.migrateGold(work);
    const clean = V.sanitize(work);
    if (clean.transactions.length !== doc.transactions.length || clean.accounts.length !== doc.accounts.length) throw new Error('count mismatch');
    writeDoc(clean);
    const again = readDoc();
    if (JSON.stringify(again) !== JSON.stringify(clean)) throw new Error('read-back mismatch');
    logEvent('data.migrated', { k: 'gold' });
    return { doc: again, status: 'migrated' };
  } catch (e) {
    try { K.atomicWrite(f, before); } catch (_) { /* ignore */ }
    try { return { doc: readDoc(), status: 'failed' }; } catch (_) { return { doc, status: 'failed' }; }
  }
}
function loadForGet() {
  { let data = readDoc(), migration = 'none'; if (data) ({ doc: data, status: migration } = migrateGoldSafely(data)); if (data && NS) NS.setData(data); return { ok: true, data, firstRun: data === null, migration }; }
}
handle('data:get', () => {
  try {
    let r; try { r = loadForGet(); } catch (e) {
      // first start after an update and the data does not open: put the pre-update backup back and try once more (automatic restore)
      if (sec.upd.pendingVerify && (e instanceof K.VaultError || (e instanceof AppError && (e.code === 'INVALID' || e.code === 'DAMAGED'))) && restoreUpdateBackup()) { r = loadForGet(); r.migration = 'restored'; } else throw e;
    }
    if (sec.upd.pendingVerify) { sec.upd.pendingVerify = false; saveSec(); }
    return r;
  } catch (e) {
    if (e instanceof AppError && (e.code === 'INVALID' || e.code === 'DAMAGED')) throw new AppError(e.code, e.message, { canRestore: bakIsValid() });
    if (e instanceof K.VaultError) throw new AppError('INVALID', 'The data file is not valid', { canRestore: bakIsValid() });
    throw e;
  }
});
handle('data:save', (doc) => { writeDoc(doc); return { ok: true }; });
handle('data:restoreBak', () => {
  const doc = decodeText(readText(P.bak()));                 // must be valid, otherwise we refuse
  const bad = P.data() + '.damaged-' + Date.now(); try { fs.renameSync(P.data(), bad); } catch (_) { /* ignore */ }
  const out = fileKind === 'enc' ? K.encryptDoc(dek, envHeader, JSON.stringify(doc)) : JSON.stringify(doc);
  K.atomicWrite(P.data(), out); logEvent('data.restored', { k: 'bak' }); return { ok: true };
});

// ---------- security preferences + account summary (what the Security page shows) ----------
handle('sec:get', () => {
  const now = Date.now(), valid = acct.trusted.filter((t) => now - t.created < TRUST_MS), q = mailq.list();
  return { ok: true, sec: {
    autoLockMin: sec.autoLockMin, privateNotifications: sec.privateNotifications, screenshotProtection: sec.screenshotProtection, hideAmountsOnStart: sec.hideAmountsOnStart, sessionMaxHours: acct.session.maxHours,
    lastBackup: sec.lastBackup, lastBackupEncrypted: sec.lastBackupEncrypted, version: require('../../package.json').version, dataPath: P.data(), safeAvailable: safeOk(), encrypted: true,
    name: acct.profile.name, email: acct.profile.email, hint: acct.profile.hint, pwChangedAt: acct.pwChangedAt, pwScore: acct.pwScore, recoverySaved: acct.recoverySaved,
    twofa: acct.totp.enabled, backupLeft: acct.backup.length, trustedCount: valid.length, trustedExpires: valid.length ? Math.max(...valid.map((t) => t.created)) + TRUST_MS : 0, quick: !!quick, remindNever: acct.remind.never,
    mail: { enabled: acct.email.enabled, from: acct.email.from || '', to: acct.email.to || acct.profile.email || acct.email.from || '', hasPass: !!acct.email.pass, lastOk: acct.email.lastOk, lastAt: acct.email.lastAt, lastCode: acct.email.lastCode, pending: q.filter((i) => i.status === 'pending').length, failed: q.filter((i) => i.status === 'failed').length },
  } };
});
handle('sec:set', (patch) => {
  const p = argObj(patch, 'patch'), allowed = ['autoLockMin', 'privateNotifications', 'screenshotProtection', 'hideAmountsOnStart', 'sessionMaxHours', 'lang'];
  Object.keys(p).forEach((k) => { if (!allowed.includes(k)) throw new AppError('INVALID_INPUT', 'Unknown setting'); });
  if ('autoLockMin' in p) { if (![0, 1, 5, 15, 30].includes(p.autoLockMin)) throw new AppError('INVALID_INPUT', 'autoLockMin: not an allowed value'); sec.autoLockMin = p.autoLockMin; }
  if ('sessionMaxHours' in p) { if (![0, 8, 24].includes(p.sessionMaxHours)) throw new AppError('INVALID_INPUT', 'sessionMaxHours: not an allowed value'); acct.session.maxHours = p.sessionMaxHours; saveAcct(); }
  if ('lang' in p) { if (!['en', 'fr', 'ar'].includes(p.lang)) throw new AppError('INVALID_INPUT', 'lang: not an allowed value'); sec.lang = p.lang; }
  ['privateNotifications', 'screenshotProtection', 'hideAmountsOnStart'].forEach((k) => { if (k in p) sec[k] = V.bool(p[k], k); });
  saveSec(); applyProtection();
  return { ok: true };
});

// ---------- backup / restore ----------
const BACKUP_FILTER = [{ name: 'MyMoney backup', extensions: ['mymoney', 'json'] }];
function buildBackup() {
  const doc = readDoc(); if (!doc) throw new AppError('STATE', 'Nothing to back up');
  const atts = {}; let total = 0;
  V.attachmentIds(doc).forEach((a) => {
    if (atts[a.id]) return;
    let got; try { got = loadAttachment(a.id); } catch (_) { return; }               // a missing attachment file must not block the backup
    total += got.buf.length; if (total > 150 * 1024 * 1024) throw new AppError('TOO_BIG', 'Attachments too large for one backup');
    atts[a.id] = { mime: got.mime, b64: got.buf.toString('base64') };
  });
  const pl = { data: doc, attachments: atts };
  if (fileKind === 'enc') { try { pl.account = readText(P.acct(), 20 * 1024 * 1024); } catch (_) { /* no account file */ } }    // lets a new PC restore the login profile + 2FA too (it is encrypted with the same key)
  const payload = JSON.stringify(pl);
  const text = fileKind === 'enc'
    ? K.encryptDoc(dek, { kdf: envHeader.kdf, wraps: envHeader.wraps, extra: { kind: 'backup' } }, payload, K.AAD_BACKUP)     // encrypted exactly like the data file
    : JSON.stringify({ app: 'MyMoney', v: 2, kind: 'backup', sha256: K.sha256(payload), payload });                              // plain + checksum
  return { text, encrypted: fileKind === 'enc' };
}
/** Backup of a LOCKED app: copies the files that are already encrypted (data, account, attachments) into one container. Needs no password. */
function buildSnapshot() {
  if (fileKind !== 'enc') throw new AppError('STATE', 'Only an encrypted data file can be backed up while locked');
  const pl = { data: readText(P.data()), acct: '', atts: {} }; let total = 0;
  try { if (fs.existsSync(P.acct())) pl.acct = readText(P.acct(), 20 * 1024 * 1024); } catch (_) { /* no account file */ }
  listAttFiles().forEach((n) => { const raw = K.readLimited(path.join(P.atts(), n), MAX_ATT + 1024); total += raw.length; if (total > 150 * 1024 * 1024) throw new AppError('TOO_BIG', 'Attachments too large for one backup'); pl.atts[n.slice(0, 32)] = raw.toString('base64'); });
  const payload = JSON.stringify(pl);
  return { text: JSON.stringify({ app: 'MyMoney', v: 2, kind: 'snapshot', sha256: K.sha256(payload), payload }), encrypted: true, snapshot: true };
}
/** A backup (any kind) as produced by this app: throws unless it is intact. With the key we also check the authentication tag. */
function verifyBackupText(text) {
  const p = K.parseFile(text);
  if (p.kind === 'enc') { if (p.env.kind !== 'backup') throw new AppError('DAMAGED', 'Not a backup'); if (dek) K.decryptDoc(dek, p.env, K.AAD_BACKUP); return true; }
  const j = p.doc; if (!j || typeof j.payload !== 'string' || K.sha256(j.payload) !== j.sha256) throw new AppError('DAMAGED', 'Checksum mismatch');
  if (j.kind === 'snapshot') { const pl = JSON.parse(j.payload); K.parseFile(pl.data); return true; }
  return j.kind === 'backup';
}
/** Opens the payload of a pending (picked) backup with the key that the secret unwrapped. */
function pendingPayload(pend, key) {
  if (!pend.snap) return K.decryptDoc(key, pend.env, K.AAD_BACKUP);
  const pl = JSON.parse(pend.snap.payload), dp = K.parseFile(pl.data), doc = JSON.parse(K.decryptDoc(key, dp.env)), attachments = {};
  Object.keys(pl.atts || {}).forEach((id) => { if (!ID32.test(id)) return; try { const raw = Buffer.from(pl.atts[id], 'base64'), buf = K.isEncryptedBuffer(raw) ? K.decryptBuffer(key, raw) : raw, mime = K.sniffType(buf); if (mime) attachments[id] = { mime, b64: buf.toString('base64') }; } catch (_) { /* skip a damaged attachment */ } });
  return JSON.stringify({ data: doc, attachments, account: pl.acct || undefined });
}
/** A snapshot file picked for restore: checks the checksum, returns the pending record (no secret needed yet). */
function stageSnapshot(j, extra) {
  if (typeof j.payload !== 'string' || typeof j.sha256 !== 'string' || K.sha256(j.payload) !== j.sha256) throw new AppError('DAMAGED', 'The backup is damaged (checksum mismatch)');
  let env; try { env = K.parseFile(JSON.parse(j.payload).data).env; } catch (_) { env = null; }
  if (!env) throw new AppError('INVALID_FILE', 'This is not a MyMoney backup');
  const token = crypto.randomBytes(16).toString('hex'); pendingBackup = Object.assign({ token, env, snap: j, exp: Date.now() + 10 * 60000 }, extra || {});
  return token;
}
function markSaved() { if (sec.leave.cur && sec.leave.saved !== sec.leave.cur) { sec.leave.saved = sec.leave.cur; try { saveSec(); } catch (_) { /* ignore */ } } }
handle('backup:export', async () => {
  const { text } = buildBackup();
  const r = await dialog.showSaveDialog(win, { defaultPath: `mymoney-backup-${new Date().toISOString().slice(0, 10)}.mymoney`, filters: BACKUP_FILTER });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  K.atomicWrite(r.filePath, text);
  sec.lastBackup = new Date().toISOString(); sec.lastBackupEncrypted = fileKind === 'enc'; markSaved(); saveSec(); logEvent('data.export', { k: 'backup' });
  return { ok: true, path: r.filePath, encrypted: fileKind === 'enc' };
});
function stagePending(doc, atts, extra) {
  const token = crypto.randomBytes(16).toString('hex');
  pendingBackup = { token, doc, atts, exp: Date.now() + 5 * 60000 };
  return { ok: true, token, encrypted: false, preview: Object.assign(V.summarize(doc), extra || {}) };
}
function loadPayload(payload) {
  const pl = JSON.parse(payload), doc = V.sanitize(pl.data), atts = {};
  const a = pl.attachments && typeof pl.attachments === 'object' ? pl.attachments : {};
  const need = new Set(V.attachmentIds(doc).map((x) => x.id));
  need.forEach((id) => {
    const e = a[id]; if (!e || typeof e.b64 !== 'string') return;                      // missing attachment: restore the rest
    const buf = Buffer.from(e.b64, 'base64'), mime = K.sniffType(buf);
    if (!mime || buf.length > MAX_ATT || mime !== e.mime) throw new AppError('INVALID_FILE', 'Backup contains an invalid attachment');
    atts[id] = buf;
  });
  return { doc, atts };
}
handle('backup:pick', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: BACKUP_FILTER, defaultPath: (EXTRA && EXTRA.cloudDir()) || undefined });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  return stageFromFile(r.filePaths[0]);
});
/** A backup file (picked by hand or found on a drive) -> pending restore. Same checks either way. */
function stageFromFile(file) {
  const p = K.parseFile(readText(file, MAX_BACKUP));                          // size limit enforced before reading
  if (p.kind === 'enc') {
    if (p.env.kind !== 'backup') throw new AppError('INVALID_FILE', 'This is not a MyMoney backup');
    const token = crypto.randomBytes(16).toString('hex'); pendingBackup = { token, env: p.env, exp: Date.now() + 5 * 60000 };
    return { ok: true, token, encrypted: true };
  }
  const j = p.doc;
  if (j.kind === 'snapshot') return { ok: true, token: stageSnapshot(j), encrypted: true };
  if (j.kind === 'backup' && j.v === 2) {                                              // v2 plain backup: verify the checksum
    if (typeof j.payload !== 'string' || typeof j.sha256 !== 'string' || K.sha256(j.payload) !== j.sha256) throw new AppError('DAMAGED', 'The backup is damaged (checksum mismatch)');
    const o = loadPayload(j.payload); return stagePending(o.doc, o.atts, { checksum: true });
  }
  if (Array.isArray(j.transactions) && j.settings) return stagePending(V.sanitize(j), {}, { legacy: true });   // v1 raw backup: no checksum exists
  throw new AppError('INVALID_FILE', 'This is not a MyMoney backup');
}
handle('backup:decrypt', async (token, secret) => {
  V.str(token, 'token', { min: 32, max: 32 }); V.str(secret, 'secret', { min: 4, max: 128 });
  if (!pendingBackup || pendingBackup.token !== token || !pendingBackup.env || pendingBackup.exp < Date.now()) throw new AppError('STATE', 'Pick the backup file again');
  const wait = lockout.wait(); if (wait > 0) throw new AppError('LOCKED_OUT', 'Too many attempts', { waitMs: wait });
  const env = pendingBackup.env; let key = null;
  const rk = K.normalizeRecoveryKey(secret);
  try { key = await K.unwrapDek(env.wraps.pw, secret, env.kdf); } catch (e) { if (e.code !== 'BAD_SECRET') throw e; }
  if (!key && rk) { try { key = await K.unwrapDek(env.wraps.rk, rk, env.kdf); } catch (e) { if (e.code !== 'BAD_SECRET') throw e; } }
  if (!key) { registerFailure('login.failed', { m: 'backup' }); throw new AppError('BAD_SECRET', 'Wrong password', { waitMs: lockout.wait() }); }
  let payload; try { payload = pendingPayload(pendingBackup, key); } catch (e) { throw new AppError('DAMAGED', 'File damaged or wrong password'); }   // tag check: a tampered backup is refused
  wipe(key);
  const o = loadPayload(payload); return stagePending(o.doc, o.atts, { checksum: true });
});
handle('backup:apply', (token) => {
  V.str(token, 'token', { min: 32, max: 32 });
  if (!pendingBackup || pendingBackup.token !== token || !pendingBackup.doc || pendingBackup.exp < Date.now()) throw new AppError('STATE', 'Pick the backup file again');
  autoBackupCurrent('before-restore');                                                 // automatic safety copy of what is about to be replaced
  const { doc, atts } = pendingBackup; pendingBackup = null;
  Object.keys(atts).forEach((id) => storeAttachment(id, atts[id]));
  writeDoc(doc); logEvent('data.restored', { k: 'backup' });
  return { ok: true };
});

// ---------- "I already use MyMoney": restore a backup on a NEW computer (only possible while the app has no data and no account) ----------
handle('newpc:pick', async () => {
  needState('register');
  const dflt = EXTRA && EXTRA.detect()[0];
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: BACKUP_FILTER, defaultPath: dflt ? path.join(dflt.path, 'MyMoney-Backups') : undefined });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  return stageNewPc(r.filePaths[0]);
}, { open: true });
function stageNewPc(file) {
  const p = K.parseFile(readText(file, MAX_BACKUP));
  if (p.kind === 'plain' && p.doc && p.doc.kind === 'snapshot') return { ok: true, token: stageSnapshot(p.doc, { newpc: true }) };
  if (p.kind !== 'enc' || p.env.kind !== 'backup') throw new AppError('INVALID_FILE', 'This is not an encrypted MyMoney backup');
  const token = crypto.randomBytes(16).toString('hex'); pendingBackup = { token, env: p.env, exp: Date.now() + 10 * 60000, newpc: true };
  return { ok: true, token };
}
handle('newpc:apply', async (token, secret) => {
  needState('register'); V.str(token, 'token', { min: 32, max: 32 }); V.str(secret, 'secret', { min: 4, max: 128 });
  if (!pendingBackup || !pendingBackup.newpc || pendingBackup.token !== token || pendingBackup.exp < Date.now()) throw new AppError('STATE', 'Pick the backup file again');
  const wait = lockout.wait(); if (wait > 0) throw new AppError('LOCKED_OUT', 'Too many attempts', { waitMs: wait });
  const env = pendingBackup.env; let key = null; const rk = K.normalizeRecoveryKey(secret);
  try { key = await K.unwrapDek(env.wraps.pw, secret, env.kdf); } catch (e) { if (e.code !== 'BAD_SECRET') throw e; }
  if (!key && rk) { try { key = await K.unwrapDek(env.wraps.rk, rk, env.kdf); } catch (e) { if (e.code !== 'BAD_SECRET') throw e; } }
  if (!key) { registerFailure('login.failed', { m: 'newpc' }); throw new AppError('BAD_SECRET', 'Wrong password', { waitMs: lockout.wait() }); }
  let payload; try { payload = pendingPayload(pendingBackup, key); } catch (e) { wipe(key); throw new AppError('DAMAGED', 'File damaged or wrong password'); }
  let pl; try { pl = JSON.parse(payload); } catch (_) { wipe(key); throw new AppError('DAMAGED', 'File damaged'); }
  if (typeof pl.account !== 'string') { wipe(key); throw new AppError('NO_ACCOUNT', 'This backup has no login profile: create a new account, then restore it in Settings'); }
  let a; try { a = Acct.decode(key, pl.account); } catch (_) { wipe(key); throw new AppError('DAMAGED', 'The login profile in this backup is damaged'); }
  const o = loadPayload(payload);
  pendingBackup = null;
  dek = key; envHeader = { kdf: env.kdf, wraps: env.wraps }; fileKind = 'enc';
  try {
    Object.keys(o.atts).forEach((id) => storeAttachment(id, o.atts[id]));
    writeDoc(o.doc);
    K.atomicWrite(P.acct(), pl.account); try { K.atomicWrite(P.acct() + '.bak', pl.account); } catch (_) { /* ignore */ }
    sec.name = String((a.profile && a.profile.name) || '').replace(/[\u0000-\u001F]/g, ' ').slice(0, 40); saveSec();
  } catch (e) {
    try { fs.rmSync(P.data(), { force: true }); fs.rmSync(P.bak(), { force: true }); fs.rmSync(P.acct(), { force: true }); fs.rmSync(P.acct() + '.bak', { force: true }); } catch (_) { /* ignore */ }
    fileKind = 'none'; wipe(dek); dek = null; envHeader = null; throw e;
  }
  wipe(dek); dek = null; envHeader = null;
  logEvent('data.restored', { k: 'newpc' });
  return { ok: true };
}, { open: true });

// ---------- CSV / file export ----------
handle('csv:open', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'CSV', extensions: ['csv', 'txt'] }] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  return { ok: true, text: readText(r.filePaths[0], MAX_CSV) };                       // imported text is treated as plain text by the UI, never evaluated
});
handle('import:open', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'CSV / Excel', extensions: ['csv', 'txt', 'xlsx'] }] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  const p = r.filePaths[0], ext = path.extname(p).slice(1).toLowerCase();
  if (ext === 'xlsx') {
    if (fs.statSync(p).size > 30 * 1024 * 1024) throw new AppError('INVALID_INPUT', 'File too large');
    return { ok: true, kind: 'xlsx', b64: fs.readFileSync(p).toString('base64') };
  }
  return { ok: true, kind: 'text', text: readText(p, MAX_CSV) };
});
handle('file:save', async (name, text) => {
  V.str(name, 'name', { min: 1, max: 120 }); V.str(text, 'text', { max: 60 * 1024 * 1024 });
  const safe = V.safeFileName(name, 'export.csv'), ext = path.extname(safe).slice(1).toLowerCase() || 'csv';
  if (!['csv', 'txt'].includes(ext)) throw new AppError('INVALID_INPUT', 'Unsupported file type');
  const r = await dialog.showSaveDialog(win, { defaultPath: safe, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  K.atomicWrite(r.filePath, '\uFEFF' + text);                                          // UTF-8 BOM so Excel opens accents / Arabic correctly
  logEvent('data.export', { k: ext });
  return { ok: true, path: r.filePath };
});

/** "Save as file" for the recovery key / backup codes: a .txt chosen through the native save dialog (never an arbitrary path from the page). */
handle('file:saveText', async (name, text) => {
  V.str(name, 'name', { min: 1, max: 80 }); V.str(text, 'text', { max: 4000 });
  const r = await dialog.showSaveDialog(win, { defaultPath: V.safeFileName(name, 'mymoney.txt').replace(/(\.txt)?$/, '.txt'), filters: [{ name: 'TXT', extensions: ['txt'] }] });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  K.atomicWrite(r.filePath, text); return { ok: true };
});

/**
 * Render report markup to PDF in a hidden window. The page is written to a private temp folder (stylesheet next to it)
 * and opened with loadFile, so the strict CSP (no scripts, no inline styles, no network) applies to it too.
 */
handle('pdf:save', async (name, html, lang) => {
  V.str(name, 'name', { min: 1, max: 120 }); V.str(html, 'html', { max: 8 * 1024 * 1024 });
  const safeLang = ['en', 'fr', 'ar'].includes(lang) ? lang : 'en';
  const safe = V.safeFileName(name, 'report.pdf');
  const r = await dialog.showSaveDialog(win, { defaultPath: safe.endsWith('.pdf') ? safe : safe + '.pdf', filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-pdf-'));
  const pdfWin = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, javascript: false, webSecurity: true, devTools: false } });
  try {
    fs.copyFileSync(path.join(__dirname, 'report.css'), path.join(dir, 'report.css'));
    const page = `<!DOCTYPE html><html lang="${safeLang}" dir="${safeLang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP_META}"><title>MyMoney</title><link rel="stylesheet" href="report.css"></head><body>${html}</body></html>`;
    fs.writeFileSync(path.join(dir, 'report.html'), page, 'utf8');
    await pdfWin.loadFile(path.join(dir, 'report.html'));
    const buf = await pdfWin.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { marginType: 'default' } });
    K.atomicWrite(r.filePath, buf); logEvent('data.export', { k: 'pdf' });
    return { ok: true, path: r.filePath };
  } finally { pdfWin.destroy(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ } }
});

// ---------- notifications, clipboard, printing the recovery key ----------
// ---------- notification centre + settings (the page asks, this process validates) ----------
const NCATS = ['bills', 'salary', 'budget', 'balance', 'goals', 'debts', 'gold', 'habits', 'data', 'updates', 'docs', 'security'];
const nid = (v) => V.str(v, 'id', { min: 16, max: 16, pattern: /^[a-f0-9]{16}$/ });
const need = () => { if (!NS) throw new AppError('INTERNAL', 'Not ready'); return NS; };
handle('notif:get', () => { const r = need().getSettings(); r.askStart = !NS.store.startAsked; r.version = require('../../package.json').version; return { ok: true, ...r }; });
handle('notif:set', (patch) => { argObj(patch, 'patch'); return { ok: true, settings: need().setSettings(patch) }; });
handle('notif:reset', () => ({ ok: true, settings: need().reset() }));
handle('notif:dnd', (kind) => { if (!['1h', 'tomorrow', 'forever', 'off'].includes(kind)) throw new AppError('INVALID_INPUT', 'kind'); const u = need().setDnd(kind); if (tray) buildTrayMenu(); return { ok: true, dndUntil: u }; });
handle('notif:list', (f) => { const o = f == null ? {} : argObj(f, 'filter'); if (o.cat != null && !NCATS.includes(o.cat)) throw new AppError('INVALID_INPUT', 'cat'); return { ok: true, items: need().list(o), unread: need().getSettings().unread }; });
handle('notif:read', (id) => ({ ok: need().markRead(nid(id)) }));
handle('notif:readAll', () => ({ ok: true, n: need().markAll() }));
handle('notif:delete', (id) => ({ ok: need().remove(nid(id)) }));
handle('notif:clear', () => ({ ok: true, n: need().clear() }));
handle('notif:snooze', (id, kind) => { if (!['1h', 'evening', 'tomorrow', '3d'].includes(kind)) throw new AppError('INVALID_INPUT', 'kind'); return { ok: need().snoozeItem(nid(id), kind) }; });
handle('notif:test', () => ({ ok: need().testPopup() }));
handle('notif:testEmail', () => { if (!need().testEmail()) throw new AppError('EMAIL_OFF', 'Email alerts are off'); return { ok: true }; });
handle('notif:whatsNewSeen', () => { need().whatsNewSeen(require('../../package.json').version); return { ok: true }; });
handle('notif:onOpened', () => ({ ok: true }));
if (IS_TEST) handle('notif:tick', (ms) => ({ ok: true, res: need().tick(Number.isFinite(ms) ? ms : undefined, true)}), { open: true });   // tests only
// ---------- updates (Settings > About) ----------
const updPublic = (st) => ({ version: st.version, supported: st.supported, reason: st.reason, auto: st.auto, lastChecked: st.lastChecked, status: st.status, available: st.available, ready: st.ready, progress: st.progress, error: st.error });
handle('update:get', () => ({ ok: true, state: updPublic(U.state()) }));
handle('update:check', async () => ({ ok: true, state: updPublic(await U.check(true)) }));
handle('update:setAuto', (on) => ({ ok: true, state: updPublic(U.setAuto(V.bool(on, 'auto'))) }));
handle('update:install', () => { quitting = true; const ok = U.install(); if (!ok) quitting = false; return { ok }; });
let clipTimer = null;
/** Sensitive text (recovery key, amounts) must not stay on the clipboard: clear it after 30 s if it is still there. */
function scheduleClipboardClear() {
  clearTimeout(clipTimer);
  setTimeout(() => {                                   // small delay: the 'copy' event fires slightly before the clipboard holds the new text
    const snap = clipboard.readText(); if (!snap) return;
    clipTimer = setTimeout(() => { try { if (clipboard.readText() === snap) clipboard.clear(); } catch (_) { /* ignore */ } }, 30000 * T);
  }, 250 * (T === 1 ? 1 : 0.1));
}
handle('clip:copy', (text) => { V.str(text, 'text', { min: 1, max: 200 }); clipboard.writeText(text); scheduleClipboardClear(); return { ok: true }; }, { open: true });
handle('clip:scheduleClear', () => { scheduleClipboardClear(); return { ok: true }; }, { open: true });
/** Print a small page (recovery key / backup codes) through the system print dialog. The page is built here from validated text. */
async function printSmall(inner, l) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-pr-'));
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, javascript: false, devTools: false } });
  try {
    fs.copyFileSync(path.join(__dirname, 'report.css'), path.join(dir, 'report.css'));
    fs.writeFileSync(path.join(dir, 'k.html'), `<!DOCTYPE html><html lang="${l}" dir="${l === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP_META}"><link rel="stylesheet" href="report.css"></head><body><h1>MyMoney</h1>${inner}</body></html>`);
    await w.loadFile(path.join(dir, 'k.html'));
    await new Promise((resolve) => w.webContents.print({ silent: false, printBackground: false }, () => resolve()));
    return { ok: true };
  } finally { w.destroy(); try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) { /* ignore */ } }
}
const langOf = (l) => (['en', 'fr', 'ar'].includes(l) ? l : 'en');
handle('rk:print', async (key, lang) => {
  const k = K.normalizeRecoveryKey(key); if (!k) throw new AppError('INVALID_INPUT', 'Invalid key');
  return printSmall(`<p class="rk">${k}</p>`, langOf(lang));
}, { open: true });
handle('codes:print', async (codes, lang) => {
  if (!Array.isArray(codes) || codes.length < 1 || codes.length > 10 || codes.some((c) => typeof c !== 'string' || !/^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c))) throw new AppError('INVALID_INPUT', 'Invalid codes');
  return printSmall(`<p class="rk">${codes.join('<br>')}</p>`, langOf(lang));
}, { open: true });

// ---------- attachments ----------
handle('att:add', async () => {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JPG, PNG, WEBP, PDF', extensions: ['jpg', 'jpeg', 'png', 'webp', 'pdf'] }] });
  if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
  const buf = K.readLimited(r.filePaths[0], MAX_ATT);                                   // size checked before reading (max 10 MB)
  const mime = K.sniffType(buf);                                                        // REAL type from the first bytes, not the extension
  if (!mime || mime.startsWith('audio/')) throw new AppError('INVALID_FILE', 'Only JPG, PNG, WEBP and PDF files are allowed');
  const id = crypto.randomBytes(16).toString('hex');                                    // random name: the original file name is never used as a path
  storeAttachment(id, buf);
  const label = path.basename(r.filePaths[0], path.extname(r.filePaths[0])).replace(/[\u0000-\u001F<>]/g, '').slice(0, 60);
  return { ok: true, att: { id, mime, size: buf.length, label } };
});
INV = require('./invoices').register({ handle, V, K, AppError, dialog, win: () => win, send: (ch, d) => { try { if (win && !win.isDestroyed()) win.webContents.send(ch, d); } catch (_) { /* ignore */ } },
  acct: () => acct, saveAcct, unlocked: () => unlocked, NS: () => NS, T: () => T, storeAttachment, loadAttachment, camAllow: () => { camUntil = Date.now() + 120000 * T; } });
EXTRA = require('./extras').register({ handle, V, K, AppError, dialog, app, shell: require('electron').shell, T, ipcMain, win: () => win, isMain: (s) => !!win && !win.isDestroyed() && s === win.webContents, send: (ch, d) => { try { if (win && !win.isDestroyed()) win.webContents.send(ch, d); } catch (_) { /* ignore */ } },
  micArm: () => { micUntil = Date.now() + 15000 * T; }, storeAttachment, listAtt: listAttFiles, buildBackup, markSaved, sec: () => sec, saveSec: () => { try { saveSec(); } catch (_) { /* ignore */ } }, isUnlocked: () => unlocked });
// ---------- "Back up before you leave" (popup on quit / log out) ----------
const LEAVE_ON = () => !IS_TEST || process.env.MYMONEY_LEAVE === '1';        // most automatic tests quit by themselves: they must never meet the popup
LEAVE = require('./leave').register({ handle, V, K, AppError, dialog, app, T, win: () => win, sec: () => sec, saveSec: () => { try { saveSec(); } catch (_) { /* ignore */ } }, isUnlocked: () => unlocked,
  buildBackup, buildSnapshot, verify: verifyBackupText, markSaved, dirty: () => !!sec.leave.cur && sec.leave.cur !== sec.leave.saved, log: (t, m) => logEvent(t, m),
  detectSynced: () => (EXTRA ? EXTRA.detect() : []), cloudDir: () => (EXTRA ? EXTRA.cloudDir() : ''), leaveDone, stageFile: (f) => (authState() === 'register' ? stageNewPc(f) : stageFromFile(f)) });
let leaveBusyAt = 0, leaveBusy = false, leaveAllowed = false, shuttingDown = false;
/** Shows the popup (instead of quitting / logging out) when it is needed. Returns true when the action must wait for the user. */
function askLeave(kind) {
  if (!LEAVE_ON() || shuttingDown || leaveAllowed) return false;
  if (leaveBusy && Date.now() - leaveBusyAt < 600000) { showWin(); return true; }   // a popup that never answered (page reloaded / crashed) must not block quitting for ever
  if (!win || win.isDestroyed() || win.webContents.isLoading() || !fs.existsSync(P.data()) || !LEAVE.shouldAsk()) return false;
  leaveBusy = true; leaveBusyAt = Date.now(); showWin();
  win.webContents.send('leave:ask', { kind, locked: !unlocked });
  return true;
}
function leaveDone(kind, action) {
  leaveBusy = false;
  if (action !== 'go') return;
  if (kind === 'quit') { leaveAllowed = true; quitting = true; app.quit(); } else lockNow(true);
}
function quitRequest() { if (askLeave('quit')) return; leaveAllowed = true; quitting = true; app.quit(); }
function logoutRequest() { if (askLeave('logout')) return { asked: true, locked: false }; return { asked: false, locked: lockNow(true) }; }
/** Windows is shutting down / restarting / signing out: no time for a popup. A quick encrypted copy goes to the app's own backup folder. */
function shutdownBackup() {
  try {
    if (!fs.existsSync(P.data()) || !(sec.leave.cur && sec.leave.cur !== sec.leave.saved)) return;
    const b = unlocked ? buildBackup() : buildSnapshot(); if (!b.encrypted) return;
    fs.mkdirSync(P.backups(), { recursive: true, mode: 0o700 });
    K.atomicWrite(path.join(P.backups(), `shutdown-${new Date().toISOString().replace(/[:.]/g, '-')}.mymoney`), b.text);
    const olds = fs.readdirSync(P.backups()).filter((n) => n.startsWith('shutdown-')).sort(); olds.slice(0, Math.max(0, olds.length - 5)).forEach((n) => K.secureDelete(path.join(P.backups(), n)));
    logEvent('backup.shutdown', {});
  } catch (_) { /* never block the shutdown */ }
}
MINI = require('./mini').register({ BrowserWindow, ipcMain, globalShortcut, screen, getMain: () => win, showMain: showWin, isUnlocked: () => unlocked, getCfg: () => sec.mini, saveCfg: (p) => { Object.assign(sec.mini, p); saveSec(); } });
handle('att:get', (id) => { V.str(id, 'id', { min: 32, max: 32 }); const { buf, mime } = loadAttachment(id); return { ok: true, mime, size: buf.length, b64: buf.toString('base64') }; });
handle('att:saveCopy', async (id, label) => {
  V.str(id, 'id', { min: 32, max: 32 }); const { buf, mime } = loadAttachment(id);
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[mime];
  const r = await dialog.showSaveDialog(win, { defaultPath: V.safeFileName(String(label || 'receipt'), 'receipt') + '.' + ext, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  K.atomicWrite(r.filePath, buf); return { ok: true };
});

/** PDFs open in a separate, sandboxed viewer window fed from memory through a private scheme (no temp file, no shell.openPath). */
const viewerDocs = new Map();
let viewerReady = false;
function ensureViewerSession() {
  const ses = session.fromPartition('mm-viewer');
  if (!viewerReady) {
    viewerReady = true;
    hardenSession(ses, ['mymoney-view:', 'chrome-extension:', 'chrome-untrusted:'], { noCsp: true });
    ses.protocol.handle('mymoney-view', (req) => {
      const b = viewerDocs.get(new URL(req.url).hostname);
      if (!b) return new Response('', { status: 404 });
      return new Response(b, { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
    });
  }
  return ses;
}
handle('att:view', async (id) => {
  V.str(id, 'id', { min: 32, max: 32 }); const { buf, mime } = loadAttachment(id);
  if (mime !== 'application/pdf') throw new AppError('INVALID_INPUT', 'Only PDFs open in the viewer window');
  ensureViewerSession();
  const token = crypto.randomBytes(16).toString('hex'); viewerDocs.set(token, buf);
  const vw = new BrowserWindow({ parent: win, width: 900, height: 1000, title: 'MyMoney', autoHideMenuBar: true, webPreferences: { partition: 'mm-viewer', sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, devTools: false } });
  vw.on('closed', () => { wipe(viewerDocs.get(token)); viewerDocs.delete(token); });
  await vw.loadURL('mymoney-view://' + token + '/receipt.pdf');
  return { ok: true };
});

// ======================================================================
// Window, tray, auto-lock
// ======================================================================
let trayKeepTest = null;
const closeHides = () => (trayKeepTest !== null ? trayKeepTest : (!IS_TEST && !!tray && !!NS && !!NS.store.trayKeep));   // "Keep running in tray": the X only hides the window
function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 980, minHeight: 640, title: 'MyMoney',
    icon: fs.existsSync(ICON) ? ICON : undefined, backgroundColor: '#0f172a', show: !START_HIDDEN,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false,
      sandbox: true, webSecurity: true, allowRunningInsecureContent: false, webviewTag: false, experimentalFeatures: false,
      navigateOnDragDrop: false, devTools: IS_DEV, spellcheck: false,
    },
  });
  Menu.setApplicationMenu(null);
  applyProtection();                                        // always on for login / recovery / setup screens; optional afterwards
  { const q = {}; if (IS_TEST && !process.env.MYMONEY_FX) q.fx = 'off'; if ((IS_TEST || process.env.MYMONEY_NOTOUR === '1') && !process.env.MYMONEY_TOUR) q.tour = 'off'; win.loadFile(INDEX, Object.keys(q).length ? { query: q } : undefined); }        // tests: no animations (stable screenshots and timings)
  // "Keep running in tray" (default ON): the close button hides the window; notifications keep working. Quit from the tray menu.
  win.on('close', (e) => {
    if (quitting || shuttingDown) return;
    if (closeHides()) { e.preventDefault(); win.hide(); return; }       // X only hides the app: no popup
    if (askLeave('quit')) e.preventDefault();                                                           // X really closes the app: offer a backup first
  });
  win.on('query-session-end', () => { shuttingDown = true; setTimeout(() => { shuttingDown = false; }, 90000); });    // Windows is closing: never block it
  win.on('session-end', () => { shuttingDown = true; shutdownBackup(); });
  win.on('closed', () => { win = null; });
  win.webContents.on('did-finish-load', () => { leaveBusy = false; if (NS) NS.refreshBadge(); });
}
const TRAY_TXT = {
  en: { open: 'Open MyMoney', dnd: 'Do not disturb', h1: 'For 1 hour', tom: 'Until tomorrow', forever: 'Until I turn it off', off: 'Turn off Do not disturb', lock: 'Lock', logout: 'Log out', quit: 'Quit', mini: 'Mini window' },
  fr: { open: 'Ouvrir MyMoney', dnd: 'Ne pas déranger', h1: 'Pendant 1 heure', tom: 'Jusqu\u2019à demain', forever: 'Jusqu\u2019à ce que je le désactive', off: 'Désactiver Ne pas déranger', lock: 'Verrouiller', logout: 'Déconnexion', quit: 'Quitter', mini: 'Mini-fenêtre' },
  ar: { open: 'فتح MyMoney', dnd: 'عدم الإزعاج', h1: 'لمدة ساعة', tom: 'حتى الغد', forever: 'حتى أوقفه', off: 'إيقاف عدم الإزعاج', lock: 'قفل', logout: 'تسجيل الخروج', quit: 'إنهاء', mini: 'النافذة الصغيرة' },
};
function buildTrayMenu() {
  const x = TRAY_TXT[sec.lang] || TRAY_TXT.en, dnd = (k) => () => { if (NS) NS.setDnd(k); buildTrayMenu(); };
  const on = NS && (NS.store.dndUntil === -1 || NS.store.dndUntil > Date.now());
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: x.open, click: showWin },
    { label: x.dnd, type: 'submenu', submenu: [{ label: x.h1, click: dnd('1h') }, { label: x.tom, click: dnd('tomorrow') }, { label: x.forever, click: dnd('forever') }, ...(on ? [{ type: 'separator' }, { label: x.off, click: dnd('off') }] : [])] },
    { label: x.mini, click: () => { if (MINI) MINI.toggle(); } },
    { label: x.lock, click: () => lockNow(false) }, { label: x.logout, click: () => logoutRequest() },
    { type: 'separator' }, { label: x.quit, click: () => quitRequest() },
  ]));
}
function createTray() {
  try {
    const base = nativeImage.createFromPath(ICON);
    trayBase = base.resize({ width: 18, height: 18 }); trayDot = dotOn(base, 18, 4); overlay = dotOn(base, 16, 6);
    tray = new Tray(trayBase); tray.setToolTip('MyMoney'); buildTrayMenu(); tray.on('click', showWin);
  } catch (_) { /* tray is optional */ }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => showWin());
  app.whenReady().then(() => {
    app.setAppUserModelId('com.mymoney.app');
    hardenSession(session.defaultSession);
    init();
    createWindow(); createTray(); if (MINI) MINI.init();
    app.on('will-quit', () => { if (MINI) MINI.dispose(); });
    powerMonitor.on('lock-screen', () => lockNow(false));     // lock when the computer locks...
    powerMonitor.on('suspend', () => lockNow(false));         // ...or sleeps
    powerMonitor.on('resume', () => { if (mailq) mailq.tick().catch(() => {}); if (NS && NOTIF_AUTO()) NS.tick(); });
    // inactivity auto-lock (activity pings come from the UI; the decision is taken here)
    setInterval(() => {
      const idle = Date.now() - lastActivity;
      if (stage === 'unlocked') {
        if (sec.autoLockMin > 0 && idle > sec.autoLockMin * 60000 * T) lockNow(false);                                                  // inactivity
        else if (acct && acct.session.maxHours > 0 && Date.now() - sessionStart > acct.session.maxHours * 3600e3 * T) lockNow(true);   // session too long: full login again
      } else if ((stage === 'twofa' || stage === 'reset') && idle > 120000 * T && !inflight) { dropToLogin(); if (win && !win.isDestroyed()) win.webContents.send('app:locked'); }   // abandoned half-finished login
    }, T === 1 ? 5000 : 20);
    setInterval(() => { if (mailq) mailq.tick().catch(() => {}); }, 60000 * T);                // retry queued security emails (5 min, 30 min, 2 h, 6 h ...)
    setTimeout(() => { if (mailq) mailq.tick().catch(() => {}); }, 15000 * T);
    setInterval(() => { if (NS && NOTIF_AUTO()) NS.tick(); }, 60000);
    if (U) U.start();                                                                         // update check every 6 hours                          // the scheduler: once a minute, light on CPU
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('before-quit', (e) => { if (!quitting && !leaveAllowed && askLeave('quit')) { e.preventDefault(); return; } quitting = true; try { if (U && U.state().status === 'ready') backupBeforeUpdate(U.state().ready); } catch (_) { /* ignore */ } wipe(dek); });
}

// Test hook (development + MYMONEY_TEST only; no IPC surface): lets automated tests reload state from disk as if the app had restarted.
if (IS_DEV && process.env.MYMONEY_TEST === '1') app.on('mymoney-test-restart', () => init());
if (IS_DEV && (process.env.MYMONEY_TEST === '1' || process.env.MYMONEY_LEAVE === '1')) {         // development only: lets the automatic tests press "quit" / "log out" / "Windows shutdown"
  app.on('mymoney-test-reset', () => { leaveAllowed = false; quitting = false; });      // the tests stub app.quit(): the flags it would have ended the process with must be cleared
  app.on('mymoney-test-quit', (kind) => { leaveAllowed = false; quitting = false; if (kind === 'logout') logoutRequest(); else quitRequest(); });
  app.on('mymoney-test-tray', (v) => { trayKeepTest = v; });
  app.on('mymoney-test-sessionend', () => { shuttingDown = true; shutdownBackup(); });
  app.on('mymoney-test-shutdown-reset', () => { shuttingDown = false; });
}
