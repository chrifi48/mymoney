/**
 * MyMoney data validation (main process, pure Node - unit-tested).
 *
 * SECURITY: the renderer is never trusted. Everything that crosses IPC, is read from disk or comes from a
 * backup / import is rebuilt here field by field: unknown fields are dropped, every type, length, range and
 * enum is checked, and every id must point at something that exists. On the first problem a ValidationError is
 * thrown with a path ("transactions[3].amount: ...") that never contains the offending value (no data in logs).
 */
'use strict';

const MAX_MONEY = 1e9;                       // "reasonable maximum": one billion units
const MAX_TX = 500000, MAX_LIST = 20000, MAX_NOTIFIED = 5000;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const YM_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;      // control characters (tab/newline excluded)
// A short emoji only: pictographs, flags, skin tones, joiners and variation selectors - never arbitrary text.
const EMOJI_RE = /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}]|\u200D|\uFE0F|\u20E3){1,16}$/u;
const CURRENCIES = (() => { try { return new Set(Intl.supportedValuesOf('currency')); } catch (_) { return null; } })();

class ValidationError extends Error {
  constructor(path, msg) { super(`${path}: ${msg}`); this.name = 'ValidationError'; this.path = path; }
}
const fail = (p, m) => { throw new ValidationError(p, m); };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function str(v, p, { min = 0, max = 200, pattern } = {}) {
  if (typeof v !== 'string') fail(p, 'must be a string');
  if (v.length < min || v.length > max) fail(p, `length must be ${min}-${max}`);
  if (CTRL_RE.test(v)) fail(p, 'contains control characters');
  if (pattern && !pattern.test(v)) fail(p, 'invalid format');
  return v;
}
const optStr = (v, p, o) => (v == null ? null : str(v, p, o));
function bool(v, p) { if (typeof v !== 'boolean') fail(p, 'must be true or false'); return v; }
function int(v, p, min, max) {
  if (!Number.isInteger(v) || v < min || v > max) fail(p, `must be an integer ${min}..${max}`);
  return v;
}
/** Finite number, at most 2 decimals, within +-MAX_MONEY. */
function money(v, p, { positive = false, nonNegative = false } = {}) {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(p, 'must be a finite number');
  if (Math.abs(v) > MAX_MONEY) fail(p, 'out of range');
  if (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6) fail(p, 'at most 2 decimals');
  if (positive && !(v > 0)) fail(p, 'must be greater than 0');
  if (nonNegative && v < 0) fail(p, 'must not be negative');
  return Math.round(v * 100) / 100;
}
function enumv(v, p, list) { if (!list.includes(v)) fail(p, 'not an allowed value'); return v; }
function date(v, p) {
  str(v, p, { min: 10, max: 10, pattern: DATE_RE });
  const [y, m, d] = v.split('-').map(Number);
  const t = new Date(y, m - 1, d);
  if (y < 1900 || y > 2200 || t.getFullYear() !== y || t.getMonth() !== m - 1 || t.getDate() !== d) fail(p, 'not a real date');
  return v;
}
const optDate = (v, p) => (v === '' || v == null ? '' : date(v, p));
const color = (v, p) => str(v, p, { min: 7, max: 7, pattern: HEX_RE });
const emoji = (v, p) => { str(v, p, { min: 1, max: 16 }); if (!EMOJI_RE.test(v)) fail(p, 'must be a short emoji'); return v; };
const id = (v, p) => str(v, p, { min: 1, max: 64, pattern: ID_RE });
function arr(v, p, max) { if (!Array.isArray(v)) fail(p, 'must be a list'); if (v.length > max) fail(p, 'too many items'); return v; }
function obj(v, p) { if (!isObj(v)) fail(p, 'must be an object'); return v; }

const TYPES = ['income', 'expense', 'transfer'], METHODS = ['cash', 'card', 'bank'];
const ACCT_TYPES = ['cash', 'bank', 'savings', 'wallet', 'gold', 'asset'], KARATS = [24, 22, 21, 18, 14, 9], GOLD_KINDS = ['jewelry', 'bar', 'coin', 'other'], MAX_GRAMS = 10000, ATT_MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

function atts(v, p) {
  return arr(v, p, 5).map((a, k) => {
    const q = `${p}[${k}]`; obj(a, q);
    return { id: str(a.id, q + '.id', { min: 32, max: 32, pattern: /^[a-f0-9]{32}$/ }), mime: enumv(a.mime, q + '.mime', ATT_MIME), size: int(a.size, q + '.size', 1, 20 * 1024 * 1024), label: str(a.label || '', q + '.label', { max: 60 }) };
  });
}
/** Finite number with at most `dec` decimals inside [min, max]. */
function decimal(v, p, dec, { min = -MAX_MONEY, max = MAX_MONEY } = {}) {
  if (typeof v !== 'number' || !Number.isFinite(v)) fail(p, 'must be a finite number');
  if (v < min || v > max) fail(p, 'out of range');
  const k = 10 ** dec; if (Math.abs(v * k - Math.round(v * k)) > 1e-6 * Math.max(1, Math.abs(v * k) / 1e6)) fail(p, `at most ${dec} decimals`);
  return Math.round(v * k) / k;
}
/** Every attachment id used anywhere in a document (transactions and gold items). */
function attachmentIds(doc) {
  const out = []; doc.transactions.forEach((t) => { (t.attachments || []).forEach((a) => out.push(a)); if (t.voice) out.push({ id: t.voice }); });
  ((doc.gold && doc.gold.items) || []).forEach((i) => (i.attachments || []).forEach((a) => out.push(a)));
  ((doc.invoices && doc.invoices.items) || []).forEach((i) => { if (i.att) out.push(i.att); });
  const M = doc.mods || {};
  ((M.health && M.health.claims) || []).forEach((c) => (c.atts || []).forEach((a) => out.push(a)));
  (M.docs || []).forEach((c) => (c.atts || []).forEach((a) => out.push(a)));
  return out;
}

/** Validate + rebuild a whole data document. Returns a clean copy; throws ValidationError. */
function sanitize(doc) {
  obj(doc, 'data');
  const out = { version: 1 };
  if (doc.version != null) int(doc.version, 'version', 1, 1);

  // settings (the PIN / security settings are NOT part of the data file any more - they live in the security store)
  const s = obj(doc.settings, 'settings');
  const cur = str(s.currency, 'settings.currency', { min: 3, max: 3, pattern: /^[A-Z]{3}$/ });
  if (CURRENCIES && !CURRENCIES.has(cur)) fail('settings.currency', 'unknown currency code');
  out.settings = {
    currency: cur, lang: enumv(s.lang, 'settings.lang', ['en', 'fr', 'ar']), theme: enumv(s.theme, 'settings.theme', ['light', 'dark']),
    payday: int(s.payday, 'settings.payday', 1, 31), notifications: bool(s.notifications, 'settings.notifications'), sample: bool(!!s.sample, 'settings.sample'),
    goldNisab: s.goldNisab == null ? 85 : decimal(s.goldNisab, 'settings.goldNisab', 3, { min: 1, max: MAX_GRAMS }), goldFx: s.goldFx == null ? 1 : decimal(s.goldFx, 'settings.goldFx', 6, { min: 0.000001, max: 1e6 }),
  };

  const seen = new Set(), uniq = (v, p, bucket) => { const k = bucket + v; if (seen.has(k)) fail(p, 'duplicate id'); seen.add(k); return v; };

  out.accounts = arr(doc.accounts, 'accounts', MAX_LIST).map((a, i) => {
    const p = `accounts[${i}]`; obj(a, p);
    const acc = { id: uniq(id(a.id, p + '.id'), p + '.id', 'a'), name: optStr(a.name, p + '.name', { min: 1, max: 40 }), type: enumv(a.type, p + '.type', ACCT_TYPES),
      opening: money(a.opening, p + '.opening'), color: color(a.color, p + '.color') };
    if (a.legacy) acc.legacy = bool(a.legacy, p + '.legacy');            // old amount kept until karat + grams are entered
    if (a.oldValue != null) acc.oldValue = money(a.oldValue, p + '.oldValue');
    if (a.minBalance != null && a.minBalance !== '') { const m = money(a.minBalance, p + '.minBalance'); if (m > 0) acc.minBalance = m; }   // "alert me below this amount" (notifications)
    return acc;
  });
  const acctIds = new Set(out.accounts.map((a) => a.id));

  out.categories = arr(doc.categories, 'categories', MAX_LIST).map((c, i) => {
    const p = `categories[${i}]`; obj(c, p);
    return { id: uniq(id(c.id, p + '.id'), p + '.id', 'c'), key: optStr(c.key, p + '.key', { min: 1, max: 30, pattern: /^[a-z_]+$/ }), name: optStr(c.name, p + '.name', { min: 1, max: 30 }),
      icon: emoji(c.icon, p + '.icon'), color: color(c.color, p + '.color'), kind: enumv(c.kind, p + '.kind', ['expense', 'income']), group: enumv(c.group, p + '.group', ['needs', 'wants', 'savings']) };
  });
  const catIds = new Set(out.categories.map((c) => c.id));

  out.recurring = arr(doc.recurring, 'recurring', MAX_LIST).map((r, i) => {
    const p = `recurring[${i}]`; obj(r, p);
    const rec = { id: uniq(id(r.id, p + '.id'), p + '.id', 'r'), type: enumv(r.type, p + '.type', ['income', 'expense']), amount: money(r.amount, p + '.amount', { positive: true }),
      categoryId: id(r.categoryId, p + '.categoryId'), accountId: id(r.accountId, p + '.accountId'), note: str(r.note || '', p + '.note', { max: 80 }), method: enumv(r.method || 'bank', p + '.method', METHODS),
      day: int(r.day, p + '.day', 1, 31), start: date(r.start, p + '.start'), end: optDate(r.end, p + '.end'),
      lastGenerated: r.lastGenerated == null ? null : str(r.lastGenerated, p + '.lastGenerated', { min: 7, max: 7, pattern: YM_RE }), isSalary: bool(!!r.isSalary, p + '.isSalary') };
    if (r.manual) rec.manual = true;
    if (r.employer != null && r.employer !== '') rec.employer = str(r.employer, p + '.employer', { max: 60 });
    if (!catIds.has(rec.categoryId)) fail(p + '.categoryId', 'unknown category');
    if (!acctIds.has(rec.accountId)) fail(p + '.accountId', 'unknown account');
    return rec;
  });
  const recIds = new Set(out.recurring.map((r) => r.id));

  out.transactions = arr(doc.transactions, 'transactions', MAX_TX).map((t, i) => {
    const p = `transactions[${i}]`; obj(t, p);
    const type = enumv(t.type, p + '.type', TYPES);
    const tx = { id: uniq(id(t.id, p + '.id'), p + '.id', 't'), ts: int(t.ts, p + '.ts', 0, 9e15), type, amount: money(t.amount, p + '.amount', { positive: true }), date: date(t.date, p + '.date'),
      accountId: id(t.accountId, p + '.accountId'), note: str(t.note || '', p + '.note', { max: 120 }), method: enumv(t.method || 'bank', p + '.method', METHODS) };
    if (!acctIds.has(tx.accountId)) fail(p + '.accountId', 'unknown account');
    if (type === 'transfer') {
      tx.toAccountId = id(t.toAccountId, p + '.toAccountId'); tx.categoryId = null;
      if (!acctIds.has(tx.toAccountId)) fail(p + '.toAccountId', 'unknown account');
      if (tx.toAccountId === tx.accountId) fail(p + '.toAccountId', 'must differ from the source account');
    } else {
      tx.categoryId = id(t.categoryId, p + '.categoryId');
      if (!catIds.has(tx.categoryId)) fail(p + '.categoryId', 'unknown category');
    }
    if (t.gold != null) tx.gold = id(t.gold, p + '.gold');                  // links a transfer to a gold movement
    if (t.recurringId != null) { tx.recurringId = id(t.recurringId, p + '.recurringId'); if (!recIds.has(tx.recurringId)) tx.recurringId = undefined; }   // a deleted recurring item is fine
    if (t.attachments != null) tx.attachments = atts(t.attachments, p + '.attachments');
    if (t.ref) tx.ref = str(t.ref, p + '.ref', { max: 60, pattern: /^[a-z]+:[A-Za-z0-9_-]{1,40}$/ });       // what created it: claim:, fuel:, maint:, split:, loan:, chal:
    if (t.proj) tx.proj = str(t.proj, p + '.proj', { max: 90, pattern: /^[A-Za-z0-9_-]{1,40}(:[A-Za-z0-9_-]{1,40})?$/ });   // project (and line)
    if (t.tag) tx.tag = enumv(t.tag, p + '.tag', ['car', 'health']);
    if (t.voice != null) tx.voice = id(t.voice, p + '.voice');             // voice note (encrypted attachment)
    if (t.child != null) tx.child = id(t.child, p + '.child');             // linked child (Children page)
    if (t.adjust === true) tx.adjust = true;                                // cash-count adjustment
    return tx;
  });

  const budgets = obj(doc.budgets || {}, 'budgets'); out.budgets = {};
  Object.keys(budgets).forEach((k) => {
    if (!catIds.has(k)) fail('budgets', 'unknown category');
    out.budgets[k] = money(budgets[k], 'budgets.' + k, { positive: true });
  });

  out.goals = arr(doc.goals, 'goals', MAX_LIST).map((g, i) => {
    const p = `goals[${i}]`; obj(g, p);
    return { id: uniq(id(g.id, p + '.id'), p + '.id', 'g'), name: str(g.name, p + '.name', { min: 1, max: 60 }), target: money(g.target, p + '.target', { positive: true }),
      saved: money(g.saved, p + '.saved', { nonNegative: true }), deadline: optDate(g.deadline, p + '.deadline') };
  });
  out.debts = arr(doc.debts, 'debts', MAX_LIST).map((d, i) => {
    const p = `debts[${i}]`; obj(d, p);
    const amount = money(d.amount, p + '.amount', { positive: true }), paid = money(d.paid, p + '.paid', { nonNegative: true });
    if (paid > amount + 0.001) fail(p + '.paid', 'more than the total');
    return { id: uniq(id(d.id, p + '.id'), p + '.id', 'd'), direction: enumv(d.direction, p + '.direction', ['owe', 'owed']), person: str(d.person, p + '.person', { min: 1, max: 60 }),
      amount, paid, due: optDate(d.due, p + '.due'), note: str(d.note || '', p + '.note', { max: 120 }) };
  });


  // gold: items (karat + grams), the price list the user typed in, and every movement (add / buy / sell / gift / adjust)
  const G = doc.gold == null ? { v: 0, items: [], prices: [], moves: [] } : obj(doc.gold, 'gold');
  const gdate = (v, p) => date(v, p), gcount = (v, p, n) => arr(v, p, n);
  out.gold = { v: int(G.v == null ? 0 : G.v, 'gold.v', 0, 1), items: [], prices: [], moves: [] };
  const goldSeen = new Set(), gid = (v, p) => { const x = id(v, p); if (goldSeen.has(x)) fail(p, 'duplicate id'); goldSeen.add(x); return x; };
  out.gold.items = gcount(G.items || [], 'gold.items', 5000).map((it, i) => {
    const p = `gold.items[${i}]`; obj(it, p);
    const r = { id: gid(it.id, p + '.id'), accountId: id(it.accountId, p + '.accountId'), name: str(it.name, p + '.name', { min: 1, max: 60 }), kind: enumv(it.kind, p + '.kind', GOLD_KINDS),
      karat: enumv(it.karat, p + '.karat', KARATS), grams: decimal(it.grams, p + '.grams', 3, { min: 0, max: MAX_GRAMS }), date: optDate(it.date, p + '.date'),
      paid: it.paid == null ? null : money(it.paid, p + '.paid', { nonNegative: true }), making: it.making == null ? 0 : money(it.making, p + '.making', { nonNegative: true }),
      note: str(it.note || '', p + '.note', { max: 120 }), zakat: it.zakat == null ? true : bool(it.zakat, p + '.zakat'), sold: it.sold == null ? false : bool(it.sold, p + '.sold') };
    if (r.paid != null && r.making > r.paid + 0.001) fail(p + '.making', 'more than the price paid');
    if (!acctIds.has(r.accountId)) fail(p + '.accountId', 'unknown account');
    if (it.attachments != null) r.attachments = atts(it.attachments, p + '.attachments');
    return r;
  });
  out.gold.prices = gcount(G.prices || [], 'gold.prices', 5000).map((pr, i) => {
    const p = `gold.prices[${i}]`; obj(pr, p);
    const over = {}; const o = pr.over == null ? {} : obj(pr.over, p + '.over');
    Object.keys(o).forEach((k) => { const kk = Number(k); if (!KARATS.includes(kk) || kk === 24) fail(p + '.over', 'not an allowed karat'); over[kk] = money(o[k], p + '.over.' + k, { positive: true }); });
    return { date: gdate(pr.date, p + '.date'), p24: money(pr.p24, p + '.p24', { positive: true }), over, mode: enumv(pr.mode || 'buy', p + '.mode', ['buy', 'sell']) };
  });
  out.gold.moves = gcount(G.moves || [], 'gold.moves', 50000).map((m, i) => {
    const p = `gold.moves[${i}]`; obj(m, p);
    return { id: gid(m.id, p + '.id'), itemId: id(m.itemId, p + '.itemId'), name: str(m.name || '', p + '.name', { max: 60 }), date: gdate(m.date, p + '.date'),
      type: enumv(m.type, p + '.type', ['add', 'buy', 'gift', 'sell', 'adjust']), grams: decimal(m.grams, p + '.grams', 3, { min: -MAX_GRAMS, max: MAX_GRAMS }), karat: enumv(m.karat, p + '.karat', KARATS),
      money: m.money == null ? null : money(m.money, p + '.money', { nonNegative: true }), realized: m.realized == null ? null : money(m.realized, p + '.realized'),
      accountId: m.accountId == null ? null : id(m.accountId, p + '.accountId'), txId: m.txId == null ? null : id(m.txId, p + '.txId') };
  });

  // factures (scanned receipts, bills, warranties): the original file is an encrypted attachment, the OCR text is kept here for search
  const IV = doc.invoices == null ? { v: 0, items: [], learn: {}, billers: [] } : obj(doc.invoices, 'invoices');
  out.invoices = { v: int(IV.v == null ? 0 : IV.v, 'invoices.v', 0, 1), items: [], learn: {}, billers: [] };
  const invSeen = new Set(), IT = ['receipt', 'bill', 'invoice', 'other'];
  out.invoices.items = arr(IV.items || [], 'invoices.items', 20000).map((v, i) => {
    const p = `invoices.items[${i}]`; obj(v, p);
    const iid = id(v.id, p + '.id'); if (invSeen.has(iid)) fail(p + '.id', 'duplicate id'); invSeen.add(iid);
    const it = { id: iid, type: enumv(v.type, p + '.type', IT), merchant: str(v.merchant || '', p + '.merchant', { max: 60 }), date: optDate(v.date, p + '.date'),
      total: v.total == null ? null : money(v.total, p + '.total', { nonNegative: true }), vatRate: v.vatRate == null ? null : int(v.vatRate, p + '.vatRate', 0, 30),
      vatAmount: v.vatAmount == null ? null : money(v.vatAmount, p + '.vatAmount', { nonNegative: true }), number: str(v.number || '', p + '.number', { max: 40 }), ice: str(v.ice || '', p + '.ice', { max: 20 }),
      payment: enumv(v.payment || '', p + '.payment', ['', 'cash', 'card', 'bank']), catId: v.catId ? id(v.catId, p + '.catId') : '', acctId: v.acctId ? id(v.acctId, p + '.acctId') : '',
      txId: v.txId ? id(v.txId, p + '.txId') : '', recId: v.recId ? id(v.recId, p + '.recId') : '', due: optDate(v.due, p + '.due'), period: str(v.period || '', p + '.period', { max: 40 }),
      contract: str(v.contract || '', p + '.contract', { max: 24 }), note: str(v.note || '', p + '.note', { max: 120 }), lang: enumv(v.lang || 'fr', p + '.lang', ['en', 'fr', 'ar']),
      hash: v.hash ? str(v.hash, p + '.hash', { min: 64, max: 64, pattern: /^[a-f0-9]{64}$/ }) : '', text: str(v.text || '', p + '.text', { max: 20000 }), addedAt: int(v.addedAt == null ? 0 : v.addedAt, p + '.addedAt', 0, 9e15) };
    it.tags = arr(v.tags || [], p + '.tags', 8).map((x, k) => str(x, p + '.tags[' + k + ']', { min: 1, max: 20 }));
    it.lines = arr(v.lines || [], p + '.lines', 30).map((x, k) => { const q = p + '.lines[' + k + ']'; obj(x, q); return { n: str(x.n || '', q + '.n', { max: 60 }), q: decimal(x.q == null ? 1 : x.q, q + '.q', 3, { min: 0, max: 99999 }), p: money(x.p, q + '.p', { nonNegative: true }) }; });
    it.att = v.att == null ? null : atts([v.att], p + '.att')[0];
    it.warranty = v.warranty == null ? null : (() => { const w = obj(v.warranty, p + '.warranty'); return { months: int(w.months, p + '.warranty.months', 1, 240), end: date(w.end, p + '.warranty.end') }; })();
    it.alert = v.alert == null ? null : (() => { const w = obj(v.alert, p + '.alert'); return { pct: int(w.pct, p + '.alert.pct', 0, 100000), avg: money(w.avg, p + '.alert.avg', { nonNegative: true }) }; })();
    if (it.txId && !out.transactions.some((t) => t.id === it.txId)) it.txId = '';         // the expense was deleted: the facture stays
    return it;
  });
  const LRN = obj(IV.learn || {}, 'invoices.learn'), lk = Object.keys(LRN); if (lk.length > 500) fail('invoices.learn', 'too many items');
  lk.forEach((k) => { const l = obj(LRN[k], 'invoices.learn.x'); out.invoices.learn[str(k, 'invoices.learn key', { min: 1, max: 40 })] = { name: str(l.name || '', 'invoices.learn.name', { max: 60 }), cat: l.cat ? id(l.cat, 'invoices.learn.cat') : '', acct: l.acct ? id(l.acct, 'invoices.learn.acct') : '', totalLabel: str(l.totalLabel || '', 'invoices.learn.totalLabel', { max: 30 }), n: int(l.n == null ? 1 : l.n, 'invoices.learn.n', 0, 9999) }; });
  out.invoices.billers = arr(IV.billers || [], 'invoices.billers', 100).map((b, k) => { const q = 'invoices.billers[' + k + ']'; obj(b, q); return { name: str(b.name, q + '.name', { min: 2, max: 40 }), kind: enumv(b.kind || 'shop', q + '.kind', ['bill', 'shop']), cat: str(b.cat || '', q + '.cat', { max: 20, pattern: /^[a-z_]*$/ }) }; });

  const n = obj(doc.notified || {}, 'notified'); out.notified = {};
  const nk = Object.keys(n); if (nk.length > MAX_NOTIFIED) fail('notified', 'too many items');
  nk.forEach((k) => { out.notified[str(k, 'notified key', { min: 1, max: 100 })] = date(n[k], 'notified.' + 'value'); });
  // life modules (health refunds, car, documents, split, projects, loans, investments, challenges, prices, review, tax, achievements, home)
  out.mods = require('../modules/schema.js').make(fail)(doc.mods == null ? {} : doc.mods, require('../modules/model.js').MODS, 'mods');
  return out;
}

/** Small human preview of a document (shown before a restore). */
function summarize(d) {
  const dates = d.transactions.map((t) => t.date).sort();
  return { transactions: d.transactions.length, accounts: d.accounts.length, from: dates[0] || null, to: dates[dates.length - 1] || null };
}

/** Make a user-supplied file name safe as a *suggested* name: no paths, no reserved characters, bounded length. */
function safeFileName(name, fallback) {
  let s = String(name == null ? '' : name).replace(/[\\/]+/g, '_').replace(/[<>:"|?*\u0000-\u001F]/g, '_').replace(/^\.+/, '').trim().slice(0, 100);
  if (!s || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(s)) s = fallback || 'file';
  return s;
}

module.exports = { sanitize, summarize, attachmentIds, decimal, safeFileName, ValidationError, str, int, bool, money, enumv, date, id, MAX_MONEY, HEX_RE, DATE_RE };
