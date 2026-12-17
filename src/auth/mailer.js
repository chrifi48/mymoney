/**
 * Security emails (main process ONLY).
 *
 * NETWORK RULE: the app is offline. The ONLY outgoing connection it can ever make is this one: smtp.gmail.com:465 over
 * TLS with certificate verification, from the main process, and only (a) when email alerts are ON, or (b) when you press
 * "Send test email". Host and port are constants here: no setting, no IPC argument can change them.
 *
 * The Gmail App Password is never written to a log or an email, never sent to the page, and is stored (a) inside the
 * encrypted account file and (b) with the operating system's secure storage (safeStorage) so alerts can also be sent
 * while the app is locked. See main.js.
 *
 * Emails never contain passwords, 2FA codes, the recovery key, backup codes or money data: only what happened and when.
 * Plain text + simple HTML, no images, no links, no tracking.
 */
'use strict';
const T = require('./texts');

const HOST = 'smtp.gmail.com', PORT = 465;
const EMAIL_RE = /^[^\s@<>()[\]\\,;:"]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;
const isEmail = (s) => typeof s === 'string' && s.length <= 254 && EMAIL_RE.test(s);

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Build subject + plain text + HTML in the app language (Arabic is right-to-left). */
function buildEmail(type, l, { when = new Date(), n, left, raw } = {}) {
  if (type === 'n' && raw) return { subject: String(raw.subject).slice(0, 200), text: String(raw.text).slice(0, 8000), html: String(raw.html).slice(0, 20000) };   // notification e-mail built by src/notifications/email.js
  const L = T.TEXTS[T.lang(l)], x = L.types[type]; if (!x || !x[0]) throw new Error('unknown email type');
  const what = T.fill(x[2], { n, left }), short = x[0];
  const date = new Intl.DateTimeFormat(T.lang(l), { dateStyle: 'full', timeStyle: 'medium' }).format(when);
  const subject = `${L.prefix}: ${short}`;
  const text = `${what}\n\n${L.when}: ${date}\n\n${L.foot}\n`;
  const dir = T.lang(l) === 'ar' ? 'rtl' : 'ltr';
  const html = `<!DOCTYPE html><html lang="${T.lang(l)}" dir="${dir}"><body style="font-family:Segoe UI,Arial,sans-serif;color:#111827;line-height:1.5;max-width:520px;margin:0 auto;padding:16px">`
    + `<h2 style="margin:0 0 12px">MyMoney</h2><p style="font-weight:600;margin:0 0 4px">${esc(L.what)}</p><p style="margin:0 0 12px">${esc(what)}</p>`
    + `<p style="margin:0 0 12px"><b>${esc(L.when)}:</b> ${esc(date)}</p><p style="margin:0;color:#6b7280;font-size:13px">${esc(L.foot)}</p></body></html>`;
  return { subject, text, html };
}

/** Why a send failed, as a code the UI translates. Never includes the password. */
function classifyError(err) {
  const code = String((err && err.code) || ''), rc = Number(err && err.responseCode) || 0, msg = String((err && err.message) || '');
  if (rc === 534 || /application-specific password required|2-?step|Invalid login.*Application/i.test(msg)) return 'twosv';
  if (code === 'EAUTH' || rc === 535 || rc === 530) return 'auth';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'ENETUNREACH' || code === 'EHOSTUNREACH') return 'nonet';
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/i.test(code + msg)) return 'tls';
  if (code === 'ETIMEDOUT' || code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'ESOCKET' || code === 'ECONNECTION') return 'blocked';
  return 'other';
}

let factory = null;       // test hook only
function setTransportFactory(fn) {
  if (process.env.MYMONEY_TEST !== '1') throw new Error('test hook only');
  factory = fn;
}
function makeTransport(cfg) {
  if (factory) return factory(cfg);
  const nodemailer = require('nodemailer');            // loaded lazily: nothing network-related exists until email is actually used
  return nodemailer.createTransport({
    host: HOST, port: PORT, secure: true,
    auth: { user: cfg.from, pass: cfg.pass },
    tls: { rejectUnauthorized: true, minVersion: 'TLSv1.2', servername: HOST },
    connectionTimeout: 15000, greetingTimeout: 15000, socketTimeout: 20000,
    logger: false, debug: false,                       // nothing is logged
  });
}
/** Send one security email. Throws {code,...} (see classifyError) on failure. */
async function send(cfg, type, l, params) {
  if (!cfg || !isEmail(cfg.from) || !isEmail(cfg.to) || typeof cfg.pass !== 'string' || cfg.pass.length < 8) { const e = new Error('not configured'); e.mailCode = 'config'; throw e; }
  const m = buildEmail(type, l, params), tr = makeTransport(cfg);
  try { await tr.sendMail({ from: `MyMoney <${cfg.from}>`, to: cfg.to, subject: m.subject, text: m.text, html: m.html }); }
  catch (err) { const e = new Error('send failed'); e.mailCode = classifyError(err); throw e; }
  finally { try { tr.close && tr.close(); } catch (_) { /* ignore */ } }
}

// ---------------------------------------------------------------- retry queue
/** Retry schedule: now, then +5 min, +30 min, +2 h, then every 6 h; give up 24 h after creation. */
const DELAYS = [5 * 60e3, 30 * 60e3, 2 * 3600e3, 6 * 3600e3];
const GIVE_UP = 24 * 3600e3;
const retryDelay = (tries) => DELAYS[Math.min(Math.max(tries, 1), DELAYS.length) - 1];

/**
 * Persistent queue of emails (the host stores `state` = {items, sent}). Items hold NO secrets: type, language, counts and
 * dates only. `key` makes an event unique so the same email is never queued or sent twice.
 */
class MailQueue {
  constructor({ state, save, sendFn, now = () => Date.now(), onResult = () => {} }) {
    this.state = state; this.save = save; this.sendFn = sendFn; this.now = now; this.onResult = onResult; this.busy = false;
    if (!Array.isArray(state.items)) state.items = []; if (!Array.isArray(state.sent)) state.sent = [];
  }
  add({ type, lang, key, n, left, raw, vol }) {
    if (type === 'n' ? !(raw && typeof raw.subject === 'string' && typeof raw.text === 'string' && typeof raw.html === 'string') : (!T.TEXTS.en.types[type] || !T.TEXTS.en.types[type][0])) return null;
    if (key && (this.state.sent.includes(key) || this.state.items.some((i) => i.key === key))) return null;      // never twice
    const it = { id: require('crypto').randomBytes(8).toString('hex'), type, lang: T.lang(lang), key: key || null, n: n || 0, left: left == null ? 0 : left, created: this.now(), tries: 0, next: this.now(), status: 'pending', err: null };
    if (type === 'n') { it.raw = { subject: raw.subject, text: raw.text, html: raw.html }; if (vol) it.vol = true; }   // vol: detailed text, kept in memory only (never written to disk)
    this.state.items.push(it); this.save(); return it;
  }
  list() { return this.state.items.map((i) => Object.assign({}, i)); }
  /** Process every due item, one at a time. Safe to call often (once a minute is plenty). */
  async tick() {
    if (this.busy) return; this.busy = true;
    try {
      for (const it of this.state.items.slice()) {
        if (it.status !== 'pending' || it.next > this.now()) continue;
        try {
          await this.sendFn(it);
          this.state.items = this.state.items.filter((x) => x !== it);
          if (it.key) { this.state.sent.push(it.key); this.state.sent = this.state.sent.slice(-200); }
          this.save(); this.onResult(it, null);
        } catch (e) {
          it.tries++; it.err = e.mailCode || 'other';
          const permanent = it.err === 'config';
          if (permanent || this.now() - it.created + retryDelay(it.tries) > GIVE_UP) { it.status = 'failed'; this.onResult(it, it.err); }
          else it.next = this.now() + retryDelay(it.tries);
          this.save();
        }
      }
      // failed items are dropped after 7 days
      const cut = this.now() - 7 * 86400e3; this.state.items = this.state.items.filter((i) => i.status === 'pending' || i.created > cut);
    } finally { this.busy = false; }
  }
  /** "Retry" button: try again now. */
  retry(id) { const it = this.state.items.find((i) => i.id === id); if (!it) return false; it.status = 'pending'; it.next = this.now(); it.created = this.now(); it.tries = 0; this.save(); return true; }
}

module.exports = { HOST, PORT, isEmail, buildEmail, classifyError, send, setTransportFactory, retryDelay, GIVE_UP, MailQueue };
