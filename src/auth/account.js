/**
 * The ACCOUNT file (mymoney-account.json): everything about who you are and how you log in, encrypted with the same
 * data key as your data (AES-256-GCM, its own AAD so a data block can never be swapped in as an account block).
 *
 *   profile   display name, email, password hint
 *   totp      2FA secret, enabled flag, last accepted time step (replay protection)
 *   backup    hashes of the unused one-time backup codes (never the codes)
 *   email     alert settings + the Gmail App Password
 *   trusted   hashes of "trusted computer" tokens
 *   log       security activity log (kept 1 year)
 *
 * WHY a separate file and not the data document: the page (renderer) can read/write the data document, so keeping the
 * 2FA secret or the App Password there would let a compromised page tamper with them. This file is only ever opened by
 * the main process, and only after the password was verified.
 */
'use strict';
const crypto = require('crypto');
const K = require('../main/vault');

const AAD = Buffer.from('MyMoney|account|v1');
const YEAR = 365 * 86400e3, MAX_LOG = 5000;
const B32_RE = /^[A-Z2-7]{32}$/, HEX = (n) => new RegExp('^[a-f0-9]{' + n + '}$');

const defaults = () => ({
  v: 1,
  profile: { name: '', email: '', hint: '' },
  totp: { enabled: false, secret: null, lastStep: -1 },
  backup: [],                                  // [{s, h}] unused codes
  email: { enabled: false, from: '', to: '', pass: '', lastOk: null, lastAt: 0, lastCode: '' },
  trusted: [],                                 // [{id, hash, created}]
  session: { maxHours: 0 },
  remind: { lastTfa: 0, lastPw: 0, never: false },
  pwChangedAt: 0, pwScore: 0, recoverySaved: false, setupDone: false,
  lastLogin: 0,
  log: [],                                     // [{t, type, meta}]
  nc: [],                                      // notification centre items (90 days)
  inv: { watch: '', seen: [] },                // factures: the watched folder (chosen by the user in a dialog) and files already offered
});

const str = (v, max, d = '') => (typeof v === 'string' ? v.replace(/[\u0000-\u001F\u007F]/g, ' ').slice(0, max) : d);
const num = (v, d = 0) => (Number.isFinite(v) && v >= 0 && v < 1e14 ? Math.floor(v) : d);
const bool = (v, d = false) => (typeof v === 'boolean' ? v : d);

/** One notification-centre item: scalar params only, short strings (it is decrypted data, but be strict anyway). */
const cleanNc = (e) => {
  const params = {}; const p = e.params && typeof e.params === 'object' ? e.params : {};
  Object.keys(p).slice(0, 12).forEach((k) => {
    const v = p[k]; if (!/^\w{1,12}$/.test(k)) return;
    if (typeof v === 'number' && Number.isFinite(v)) params[k] = v; else if (typeof v === 'string') params[k] = v.slice(0, 120); else if (typeof v === 'boolean') params[k] = v;
    else if (Array.isArray(v) && k === 'types') params[k] = v.filter((x) => typeof x === 'string').slice(0, 30).map((x) => x.slice(0, 20));
  });
  const a = e.act && typeof e.act === 'object' ? { kind: str(e.act.kind, 10), rid: str(e.act.rid, 40), ym: str(e.act.ym, 7), manual: !!e.act.manual, salary: !!e.act.salary } : null;
  const l = e.link && typeof e.link === 'object' && typeof e.link.view === 'string' ? { view: str(e.link.view, 20) } : null;
  const o = { id: e.id, t: Math.floor(e.t), type: str(e.type, 20), key: typeof e.key === 'string' ? e.key.slice(0, 80) : null, params, priv: !!e.priv, read: !!e.read, act: a, link: l, confetti: !!e.confetti };
  if (typeof e.title === 'string') o.title = str(e.title, 200); if (typeof e.text === 'string') o.text = str(e.text, 400);
  return o;
};

/** Rebuild from a whitelist: unknown or malformed fields never survive (the file is decrypted data, but be strict anyway). */
function sanitize(a) {
  const o = defaults(); a = a && typeof a === 'object' ? a : {};
  const p = a.profile || {}; o.profile = { name: str(p.name, 40), email: str(p.email, 254), hint: str(p.hint, 100) };
  const t = a.totp || {}; o.totp = { enabled: bool(t.enabled) && B32_RE.test(t.secret || ''), secret: B32_RE.test(t.secret || '') ? t.secret : null, lastStep: Number.isInteger(t.lastStep) ? t.lastStep : -1 };
  o.backup = (Array.isArray(a.backup) ? a.backup : []).filter((e) => e && HEX(32).test(e.s || '') && HEX(64).test(e.h || '')).slice(0, 10).map((e) => ({ s: e.s, h: e.h }));
  const m = a.email || {}; o.email = { enabled: bool(m.enabled), from: str(m.from, 254), to: str(m.to, 254), pass: str(m.pass, 64), lastOk: typeof m.lastOk === 'boolean' ? m.lastOk : null, lastAt: num(m.lastAt), lastCode: str(m.lastCode, 12) };
  o.trusted = (Array.isArray(a.trusted) ? a.trusted : []).filter((e) => e && HEX(16).test(e.id || '') && HEX(64).test(e.hash || '')).slice(0, 20).map((e) => ({ id: e.id, hash: e.hash, created: num(e.created) }));
  o.session = { maxHours: [0, 8, 24].includes(a.session && a.session.maxHours) ? a.session.maxHours : 0 };
  const r = a.remind || {}; o.remind = { lastTfa: num(r.lastTfa), lastPw: num(r.lastPw), never: bool(r.never) };
  o.pwChangedAt = num(a.pwChangedAt); o.pwScore = [0, 1, 2, 3].includes(a.pwScore) ? a.pwScore : 0;
  o.recoverySaved = bool(a.recoverySaved); o.setupDone = bool(a.setupDone); o.lastLogin = num(a.lastLogin);
  o.log = (Array.isArray(a.log) ? a.log : []).filter((e) => e && Number.isFinite(e.t) && typeof e.type === 'string').slice(-MAX_LOG).map((e) => {
    const meta = {}; if (e.meta && typeof e.meta === 'object') Object.keys(e.meta).slice(0, 6).forEach((k) => { const v = e.meta[k]; if (typeof v === 'number' || typeof v === 'boolean') meta[k] = v; else if (typeof v === 'string') meta[k] = v.slice(0, 40); });
    return { t: Math.floor(e.t), type: str(e.type, 30), meta };
  });
  const iv = a.inv && typeof a.inv === 'object' ? a.inv : {}; o.inv = { watch: str(iv.watch, 260), seen: (Array.isArray(iv.seen) ? iv.seen : []).filter((x) => HEX(16).test(x || '')).slice(-1000) };
  o.nc = (Array.isArray(a.nc) ? a.nc : []).filter((e) => e && HEX(16).test(e.id || '') && Number.isFinite(e.t) && typeof e.type === 'string').slice(-400).map(cleanNc);
  return o;
}

const encode = (dek, acct) => { const e = K.gcmEncrypt(dek, Buffer.from(JSON.stringify(acct), 'utf8'), AAD); return JSON.stringify({ app: 'MyMoney', kind: 'account', v: 1, enc: K.pack(e) }); };
/** Throws VaultError('AUTH') if the key is wrong or the file was modified. */
function decode(dek, text) {
  const j = JSON.parse(text); if (!j || j.kind !== 'account' || j.v !== 1 || !j.enc) throw new K.VaultError('FORMAT', 'not an account file');
  return sanitize(JSON.parse(K.gcmDecrypt(dek, K.unpack(j.enc), AAD).toString('utf8')));
}

/** Add an event (type + a few small values - never secrets). Old events (> 1 year) are dropped. */
function logEvent(acct, type, meta, now = Date.now()) {
  acct.log.push({ t: now, type, meta: meta || {} });
  const cut = now - YEAR; if (acct.log.length && acct.log[0].t < cut) acct.log = acct.log.filter((e) => e.t >= cut);
  if (acct.log.length > MAX_LOG) acct.log = acct.log.slice(-MAX_LOG);
}
/** What happened since the last login: failed password / 2FA attempts, lockouts. For the "since your last visit" banner. */
function since(acct, lastLogin) {
  const ev = acct.log.filter((e) => e.t > lastLogin);
  const failed = ev.filter((e) => e.type === 'login.failed' || e.type === 'tfa.failed');
  return { failed: failed.length, last: failed.length ? failed[failed.length - 1].t : 0, lockouts: ev.filter((e) => e.type === 'lockout').length };
}
module.exports = { defaults, sanitize, encode, decode, logEvent, since, YEAR };
