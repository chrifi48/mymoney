/**
 * Notification scheduler / engine (main process). No Electron here: everything it needs comes in through `env`, so the
 * automated tests can drive it with a fake clock.
 *
 *   env { now(), getData() -> data document or null (locked), lang(), privatePopup(), mailOn(), ext() -> {backupAgeDays...},
 *         save(), sinks: { popup({title,body,type,id}), toast(item), center(item), email({kind,type,params,items,locked}), window() -> bool } }
 *
 * What it guarantees:
 *   - the same notification (same key) is never sent twice (ids are stored hashed, with the day);
 *   - missed while the app was closed / the PC was off -> ONE summary ("While you were away: ...");
 *   - locked app -> private text only (no amounts, no names), computed from a calendar pre-computation kept in memory;
 *   - quiet hours / Do Not Disturb queue the popups and show one summary after; max N popups a day, extra ones are grouped;
 *   - e-mail: per type, max N a day (the rest goes to the next digest), optional daily digest. Security alerts bypass all limits.
 */
'use strict';
const crypto = require('crypto');
const Cat = require('./catalog');
const Rules = require('./rules');
const Core = require('../renderer/js/core.js');

const MIN = 60e3, DAY = 86400e3, AWAY_AFTER = 10 * MIN;
const hash = (k) => (/^h:[a-f0-9]{12}$/.test(String(k)) ? String(k).slice(2) : crypto.createHash('sha1').update(String(k)).digest('hex').slice(0, 12));   // 'h:...' = already hashed (the locked calendar)
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

/** Default settings (everything the user can change, plus the small state the engine keeps). */
function defaults() {
  return {
    v: 1, mig: false, master: true, trayKeep: true, startWithOs: false, startAsked: false,
    quiet: { on: true, from: '22:00', to: '08:00' }, dndUntil: 0, maxPopups: 5, maxEmails: 10,
    digest: { on: false, time: '20:00' }, privateEmail: true, sound: { on: true, tone: 1 }, display: 'both',
    paydayWeekend: 'none', zakatDate: '', types: {},
    lastRun: 0, seeded: false, sent: {}, snooze: {}, queue: [], pop: { day: '', n: 0, over: 0, lastMore: 0 },
    em: { day: '', n: 0, digestDay: '' }, digestPending: [], lastVersion: '', cache: [], cacheAt: 0,
  };
}
const num = (v, d, lo, hi) => (Number.isFinite(v) && v >= lo && v <= hi ? Math.floor(v) : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const hm = (v, d) => (typeof v === 'string' && HHMM.test(v) ? v : d);
/** Rebuild settings from a whitelist (the file is plain JSON on disk: never trust it). */
function sanitize(o) {
  const b = defaults(); o = o && typeof o === 'object' ? o : {};
  const q = o.quiet || {}, dg = o.digest || {}, sn = o.sound || {}, pop = o.pop || {}, em = o.em || {};
  const out = Object.assign(b, {
    mig: bool(o.mig, false), master: bool(o.master, b.master), trayKeep: bool(o.trayKeep, b.trayKeep), startWithOs: bool(o.startWithOs, b.startWithOs), startAsked: bool(o.startAsked, b.startAsked),
    quiet: { on: bool(q.on, true), from: hm(q.from, '22:00'), to: hm(q.to, '08:00') },
    dndUntil: o.dndUntil === -1 ? -1 : num(o.dndUntil, 0, 0, 1e15), maxPopups: num(o.maxPopups, 5, 1, 50), maxEmails: num(o.maxEmails, 10, 1, 100),
    digest: { on: bool(dg.on, false), time: hm(dg.time, '20:00') }, privateEmail: bool(o.privateEmail, true),
    sound: { on: bool(sn.on, true), tone: [1, 2, 3].includes(sn.tone) ? sn.tone : 1 }, display: ['popup', 'toast', 'both'].includes(o.display) ? o.display : 'both',
    paydayWeekend: o.paydayWeekend === 'friday' ? 'friday' : 'none', zakatDate: /^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(o.zakatDate || '') ? o.zakatDate : '',
    lastRun: num(o.lastRun, 0, 0, 1e15), seeded: bool(o.seeded, false), lastVersion: typeof o.lastVersion === 'string' ? o.lastVersion.slice(0, 20) : '',
    pop: { day: typeof pop.day === 'string' ? pop.day.slice(0, 10) : '', n: num(pop.n, 0, 0, 1e6), over: num(pop.over, 0, 0, 1e6), lastMore: num(pop.lastMore, 0, 0, 1e15) },
    em: { day: typeof em.day === 'string' ? em.day.slice(0, 10) : '', n: num(em.n, 0, 0, 1e6), digestDay: typeof em.digestDay === 'string' ? em.digestDay.slice(0, 10) : '' },
  });
  out.types = {};
  Object.keys(o.types || {}).forEach((id) => {
    if (!Cat.TYPES[id]) return; const t = o.types[id] || {}, d = Cat.defaults(id), r = {};
    ['on', 'popup', 'email', 'amounts'].forEach((k) => { if (typeof t[k] === 'boolean') r[k] = t[k]; });
    if (d.days != null && Number.isInteger(t.days)) r.days = Math.min(Math.max(t.days, 1), 60);
    if (d.pct != null && Number.isFinite(t.pct)) r.pct = Math.min(Math.max(t.pct, 1), 100);
    if (d.time != null && typeof t.time === 'string' && HHMM.test(t.time)) r.time = t.time;
    out.types[id] = r;
  });
  out.sent = {}; Object.keys(o.sent || {}).slice(-3000).forEach((k) => { if (/^[a-f0-9]{12}$/.test(k) && /^\d{4}-\d\d-\d\d$/.test(o.sent[k])) out.sent[k] = o.sent[k]; });
  out.snooze = {}; Object.keys(o.snooze || {}).slice(-500).forEach((k) => { if (/^[a-f0-9]{12}$/.test(k) && Number.isFinite(o.snooze[k])) out.snooze[k] = o.snooze[k]; });
  out.cacheAt = num(o.cacheAt, 0, 0, 1e15);
  out.cache = (Array.isArray(o.cache) ? o.cache : []).filter((e) => e && Cat.TYPES[e.type] && /^h:[a-f0-9]{12}$/.test(e.key || '') && Number.isFinite(e.at)).slice(0, 300).map((e) => ({ type: e.type, key: e.key, at: Math.floor(e.at), params: privParams(e.params), link: e.link && typeof e.link.view === 'string' ? { view: e.link.view.slice(0, 20) } : null }));
  out.queue = (Array.isArray(o.queue) ? o.queue : []).filter((x) => x && Cat.TYPES[x.type]).slice(0, 200).map((x) => ({ type: x.type }));
  out.digestPending = (Array.isArray(o.digestPending) ? o.digestPending : []).filter((x) => x && Cat.TYPES[x.type]).slice(0, 200).map((x) => ({ type: x.type, day: typeof x.day === 'string' ? x.day.slice(0, 10) : '' }));
  return out;
}

/** Only these values may appear in a private (locked / default) text. Never names, amounts or dates of items. */
const PRIV_KEYS = ['n', 'days', 'pct', 'ver'];
const privParams = (p) => { const o = {}; PRIV_KEYS.forEach((k) => { if (p && p[k] != null) o[k] = p[k]; }); return o; };

class Engine {
  constructor(env) { this.env = env; this.cache = null; this.store = env.store;   /* the caller owns (and has sanitized) the settings object: the engine mutates it in place */  }
  now() { return this.env.now(); }
  /** Settings of one type: the catalog defaults, then what the user changed. */
  cfg(type) { const d = Cat.TYPES[type] ? Cat.defaults(type) : { on: true, popup: true, email: false }; return Object.assign(d, this.store.types[type] || {}); }
  today(now) { return Core.fmtDate(new Date(now)); }
  ctx(now, day) {
    const data = this.env.getData();
    return { Core, d: data, now, today: day || this.today(now), cfg: (t) => this.cfg(t), g: this.store, ext: this.env.ext ? this.env.ext() : {} };
  }
  isQuiet(now) {
    const s = this.store;
    if (s.dndUntil === -1 || s.dndUntil > now) return true;
    if (!s.quiet.on) return false;
    const dt = new Date(now), m = dt.getHours() * 60 + dt.getMinutes(), a = toMin(s.quiet.from), b = toMin(s.quiet.to);
    return a === b ? false : a < b ? m >= a && m < b : m >= a || m < b;
  }
  /** Keep the calendar part in memory while locked (private params only) so reminders still work with the app locked. */
  lockCache(now = this.now()) {
    const data = this.env.getData(); if (!data) return;
    const out = [], start = this.today(now);
    for (let i = 0; i <= 14; i++) {
      const day = Core.addDays(start, i);
      Rules.run({ Core, d: data, now: Rules.atTime(day, '00:00'), today: day, cfg: (t) => this.cfg(t), g: this.store, ext: this.env.ext ? this.env.ext() : {} }, 'dateBased')
        .forEach((e) => { if (!out.some((x) => x.key === e.key)) out.push({ type: e.type, key: e.key, at: e.at, params: privParams(e.params), link: e.link ? { view: e.link.view } : null }); });
    }
    // Saved as private calendar entries only (type, hashed id, time, counts): reminders still work with the app locked, even after a restart.
    this.store.cache = out.slice(0, 300).map((e) => ({ type: e.type, key: 'h:' + hash(e.key), at: e.at, params: e.params, link: e.link }));
    this.store.cacheAt = now;
  }
  unlocked() { /* the saved calendar stays: it is refreshed while the app is open and used again when it is locked */ }

  isSent(key) { return !!this.store.sent[hash(key)]; }
  markSent(key, day) { this.store.sent[hash(key)] = day; }
  prune(day) {
    const cut = Core.addDays(day, -120), s = this.store.sent;
    Object.keys(s).forEach((k) => { if (s[k] < cut) delete s[k]; });
    const n = this.now(); Object.keys(this.store.snooze).forEach((k) => { if (this.store.snooze[k] < n - DAY) delete this.store.snooze[k]; });
  }

  candidates(now) {
    const data = this.env.getData(), s = this.store;
    let list = data ? Rules.run(this.ctx(now), null) : (s.cache || []).filter((e) => this.cfg(e.type).on);
    if (data && s.lastRun > 0 && now - s.lastRun > AWAY_AFTER) {          // the app was closed: also look at the days we missed (calendar rules only, max 14 days)
      const first = Core.addDays(this.today(now), -14), from = this.today(s.lastRun) < first ? first : this.today(s.lastRun);
      for (let day = from; day < this.today(now); day = Core.addDays(day, 1)) {
        Rules.run(this.ctx(Rules.atTime(day, '23:59'), day), 'dateBased').forEach((e) => { if (!list.some((x) => x.key === e.key)) list.push(Object.assign(e, { past: true })); });
      }
    }
    list = list.filter((e) => e.at <= now && !this.isSent(e.key) && !((s.snooze[hash(e.key)] || 0) > now));
    return { list, locked: !data };
  }

  /** The heart: called every minute, on start, on wake and when the data changed. Returns what it delivered (for the tests). */
  tick(now = this.now()) {
    const s = this.store, day = this.today(now), res = { items: [], popups: [], emails: [], missed: 0 };
    if (s.pop.day !== day) { s.pop = { day, n: 0, over: 0, lastMore: 0 }; }
    if (s.em.day !== day) { s.em.day = day; s.em.n = 0; }
    if (s.master) {
      const { list, locked } = this.candidates(now);
      let todo = list;
      if (!s.seeded) { todo = list.filter((e) => { if (e.seed) { this.markSent(e.key, day); return false; } return true; }); if (!locked) s.seeded = true; }
      const away = s.lastRun > 0 && now - s.lastRun > AWAY_AFTER;
            const missed = away ? todo.filter((e) => e.past || e.at > s.lastRun) : [];
      const normal = todo.filter((e) => !missed.includes(e));
      missed.forEach((e) => this.markSent(e.key, day));
      if (missed.length) this.summaryAway(missed, now, locked, res);
      this.deliver(normal, now, locked, res);
    }
    this.flushQuiet(now, res); this.flushMore(now, res); this.digest(now, res);
    s.lastRun = now; this.prune(day);
    if (this.env.getData() && now - s.cacheAt > 10 * MIN) this.lockCache(now);       // keep the private calendar fresh (it is what runs while the app is locked)
    this.env.save();
    return res;
  }

  mkItem(e, now, locked, extra) {
    const id = crypto.randomBytes(8).toString('hex');
    return Object.assign({ id, t: now, type: e.type, key: e.key || null, params: locked ? privParams(e.params) : e.params || {}, priv: !!locked, read: false, act: locked ? null : e.act || null, link: e.link || null, confetti: !!e.confetti }, extra || {});
  }
  popupMode(type, locked) { return !locked && this.cfg(type).amounts === true ? 'f' : (!locked && this.env.privatePopup() === false ? 'f' : 'p'); }

  summaryAway(missed, now, locked, res) {
    const it = this.mkItem({ type: 'away', key: null, params: { types: missed.map((e) => e.type) } }, now, true);
    it.params = { types: missed.map((e) => e.type) }; res.missed = missed.length;
    this.env.sinks.center(it); res.items.push(it);
    const p = Cat.render('away', this.env.lang(), 'p', it.params);
    this.out({ title: p.title, body: p.body, type: 'away', id: it.id, link: null }, now, res, false);
    missed.forEach((e) => this.mail(e, now, locked, res));
  }

  deliver(events, now, locked, res) {
    const s = this.store, day = this.today(now);
    events.forEach((e) => { this.markSent(e.key, day); const it = this.mkItem(e, now, locked); e._item = it; this.env.sinks.center(it); res.items.push(it); });
    // popups: grouped by type
    const by = {}; events.forEach((e) => { if (this.cfg(e.type).popup) (by[e.type] = by[e.type] || []).push(e); });
    Object.keys(by).forEach((type) => {
      const g = by[type], lang = this.env.lang();
      let p;
      if (g.length > 1) { const r = Cat.render(type, lang, 'p', { n: g.length, days: g[0].params.days }); p = { title: r.group, body: '', type, id: g[0]._item.id, link: g[0].link }; }
      else {
        const mode = this.popupMode(type, locked), r = Cat.render(type, lang, mode, g[0].params, this.env.fmt ? this.env.fmt() : null);
        p = { title: r.title, body: r.body, type, id: g[0]._item.id, link: g[0].link, act: g[0].act };
      }
      this.out(p, now, res, false);
    });
    events.forEach((e) => this.mail(e, now, locked, res));
  }

  /** One popup: quiet hours / DND -> queued; over the daily limit -> counted for the grouped "more" popup. */
  out(p, now, res, security) {
    const s = this.store;
    if (!security) {
      if (this.isQuiet(now)) { s.queue.push({ type: p.type }); return; }
      if (s.pop.n >= s.maxPopups) { s.pop.over++; return; }
      s.pop.n++;
    }
    this.env.sinks.popup(p); res.popups.push(p);
  }
  flushQuiet(now, res) {
    const s = this.store; if (!s.queue.length || this.isQuiet(now)) return;
    const n = s.queue.length; s.queue = [];
    const r = Cat.render('quiet', this.env.lang(), 'p', { n });
    const it = this.mkItem({ type: 'quiet', params: { n } }, now, true); this.env.sinks.center(it);
    this.env.sinks.popup({ title: r.title, body: r.body, type: 'quiet', id: it.id, link: null }); res.popups.push({ type: 'quiet', n });
  }
  flushMore(now, res) {
    const s = this.store; if (!s.pop.over || this.isQuiet(now) || now - s.pop.lastMore < 3 * 3600e3) return;
    const n = s.pop.over; s.pop.over = 0; s.pop.lastMore = now;
    const r = Cat.render('more', this.env.lang(), 'p', { n });
    this.env.sinks.popup({ title: r.title, body: r.body, type: 'more', id: null, link: null }); res.popups.push({ type: 'more', n });
  }

  // ---------- e-mail channel ----------
  mail(e, now, locked, res) {
    const c = this.cfg(e.type), s = this.store; if (!c.email || !this.env.mailOn()) return;
    if (s.digest.on) { s.digestPending.push({ type: e.type, day: this.today(now) }); if (s.digestPending.length > 200) s.digestPending.shift(); return; }   // goes into the daily digest
    if (s.em.n >= s.maxEmails) { s.digestPending.push({ type: e.type, day: this.today(now) }); return; }                                                    // over the limit: next digest
    s.em.n++;
    const detailed = !locked && !s.privateEmail;
    this.env.sinks.email({ kind: 'item', type: e.type, key: e.key, params: detailed ? e.params : privParams(e.params), detailed });
    res.emails.push({ type: e.type });
  }
  /** Daily digest (when ON), or a catch-up digest at 09:00 when over-the-limit emails are waiting. */
  digest(now, res) {
    const s = this.store, day = this.today(now); if (!this.env.mailOn() || !s.digestPending.length || s.em.digestDay === day) return;
    const time = s.digest.on ? s.digest.time : '09:00', dt = new Date(now);
    if (dt.getHours() * 60 + dt.getMinutes() < toMin(time)) return;
    const due = s.digest.on ? s.digestPending : s.digestPending.filter((x) => x.day < day);          // without a daily digest the extras wait for the NEXT day
    if (!due.length) return;
    const counts = {}; due.forEach((x) => { counts[x.type] = (counts[x.type] || 0) + 1; });
    this.env.sinks.email({ kind: 'digest', items: Object.keys(counts).map((t) => ({ type: t, n: counts[t] })) });
    res.emails.push({ type: 'digest' }); s.digestPending = s.digestPending.filter((x) => !due.includes(x)); s.em.digestDay = day;
  }

  // ---------- from outside ----------
  /** A security alert (existing system): popup + centre item NOW, ignoring quiet hours and limits. Its e-mail is sent by the existing path. */
  security(title, body, sub) {
    const now = this.now(), it = { id: crypto.randomBytes(8).toString('hex'), t: now, type: 'sec', key: null, params: {}, title, text: body, priv: true, read: false, act: null, link: { view: 'settings' } };
    this.env.sinks.center(it); this.env.sinks.popup({ title, body, type: 'sec', id: it.id, link: it.link, security: true }); return it;
  }
  /** An event pushed by other parts of the app (backup failed, update ready / done). Same checks as a rule. */
  push(type, params, key) {
    const now = this.now(), c = this.cfg(type), day = this.today(now); if (!c.on || !this.store.master) return null;
    key = key || `${type}:${day}`; if (this.isSent(key)) return null;
    const res = { items: [], popups: [], emails: [], missed: 0 }, locked = !this.env.getData();
    this.deliver([{ type, key, at: now, params: params || {}, link: type === 'upd_done' ? { view: 'whatsnew' } : { view: 'settings' } }], now, locked, res);
    this.env.save(); return res;
  }
  /** Snooze: 1 hour, this evening (20:00), tomorrow (09:00) or in 3 days (09:00). The event comes back when the time is reached. */
  snooze(key, kind, now = this.now()) {
    if (!key || !Cat.SNOOZE.includes(kind)) return false;
    const d = new Date(now); let until;
    if (kind === '1h') until = now + 3600e3;
    else if (kind === 'evening') { const e = new Date(d.getFullYear(), d.getMonth(), d.getDate(), 20, 0); until = e.getTime() > now ? e.getTime() : e.getTime() + DAY; }
    else { const add = kind === 'tomorrow' ? 1 : 3; until = new Date(d.getFullYear(), d.getMonth(), d.getDate() + add, 9, 0).getTime(); }
    const h = hash(key); this.store.snooze[h] = until; delete this.store.sent[h]; this.env.save(); return until;
  }
  setDnd(kind, now = this.now()) {
    const d = new Date(now);
    this.store.dndUntil = kind === '1h' ? now + 3600e3 : kind === 'tomorrow' ? new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 8, 0).getTime() : kind === 'forever' ? -1 : 0;
    this.env.save(); return this.store.dndUntil;
  }
}
module.exports = { Engine, defaults, sanitize, privParams, hash };
