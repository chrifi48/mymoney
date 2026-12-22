/**
 * MyMoney core: pure data logic (no DOM, no Electron).
 * Works in the browser (window.Core) and in Node (module.exports) so it can be unit-tested.
 *
 * Data model (everything lives in one JSON object):
 *   settings     { currency, lang, theme, payday, pinSalt, pinHash, notifications, sample }
 *   accounts     [{ id, name, type: cash|bank|savings|wallet, opening, color }]
 *   categories   [{ id, key, name, icon, color, kind: expense|income, group: needs|wants|savings }]
 *   transactions [{ id, ts, type: income|expense|transfer, amount, date, accountId, toAccountId,
 *                   categoryId, note, method: cash|card|bank, recurringId }]
 *   recurring    [{ id, type, amount, categoryId, accountId, note, method, day, start, end,
 *                   lastGenerated, isSalary, employer }]
 *   budgets      { [categoryId]: monthlyAmount }
 *   goals        [{ id, name, target, saved, deadline }]
 *   debts        [{ id, direction: owe|owed, person, amount, paid, due, note }]
 *   notified     { [key]: true }   (reminders already shown)
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // ---------- small helpers ----------
  const pad = (n) => String(n).padStart(2, '0');
  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  let counter = 0;
  const uid = () => 'x' + Date.now().toString(36) + (counter++).toString(36) + Math.random().toString(36).slice(2, 6);

  /** Date -> 'YYYY-MM-DD' using LOCAL time (never toISOString: it shifts the day in some timezones). */
  const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const today = () => fmtDate(new Date());
  /** A short emoji only (same rule as the main process): pictographs, flags, skin tones, joiners. */
  const isEmoji = (s) => typeof s === 'string' && s.length > 0 && s.length <= 16 && /^(?:\p{Extended_Pictographic}|\p{Regional_Indicator}|[\u{1F3FB}-\u{1F3FF}]|\u200D|\uFE0F|\u20E3)+$/u.test(s);
  /** 'YYYY-MM-DD' -> Date at local midnight. */
  const parseDate = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
  const ymOf = (s) => s.slice(0, 7);
  const daysInMonth = (y, m) => new Date(y, m, 0).getDate();           // m is 1-based
  /** Shift a 'YYYY-MM' by n months. */
  function addMonths(ym, n) {
    const [y, m] = ym.split('-').map(Number);
    const t = y * 12 + (m - 1) + n;
    return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
  }
  /** Build a date inside month ym for the wanted day (clamped: day 31 in February -> 28/29). */
  function dateInMonth(ym, day) {
    const [y, m] = ym.split('-').map(Number);
    return `${ym}-${pad(Math.min(Math.max(1, day), daysInMonth(y, m)))}`;
  }
  const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return fmtDate(d); };
  const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);
  const monthDiff = (a, b) => { // whole months from ym a to ym b
    const [y1, m1] = a.split('-').map(Number), [y2, m2] = b.split('-').map(Number);
    return (y2 - y1) * 12 + (m2 - m1);
  };

  // ---------- defaults ----------
  const EXPENSE_DEFAULTS = [
    ['rent', '🏠', '#6366f1', 'needs'], ['food', '🍽️', '#f59e0b', 'needs'], ['transport', '🚗', '#0ea5e9', 'needs'],
    ['bills', '💡', '#eab308', 'needs'], ['health', '🩺', '#ef4444', 'needs'], ['family', '👪', '#ec4899', 'needs'],
    ['shopping', '🛍️', '#a855f7', 'wants'], ['entertainment', '🎬', '#14b8a6', 'wants'], ['education', '🎓', '#3b82f6', 'needs'],
    ['debt', '💳', '#f97316', 'needs'], ['other', '📦', '#64748b', 'wants'],
  ];
  const INCOME_DEFAULTS = [
    ['salary', '💼', '#16a34a'], ['freelance', '💻', '#22c55e'], ['bonus', '🎁', '#84cc16'],
    ['rental', '🏘️', '#10b981'], ['gift', '🎉', '#2dd4bf'], ['other_income', '💰', '#65a30d'],
  ];
  const ACCOUNT_TYPES = ['cash', 'bank', 'savings', 'wallet', 'gold', 'asset'];

  function defaultCategories() {
    const out = [];
    EXPENSE_DEFAULTS.forEach(([key, icon, color, group]) => out.push({ id: 'c_' + key, key, name: null, icon, color, kind: 'expense', group }));
    INCOME_DEFAULTS.forEach(([key, icon, color]) => out.push({ id: 'c_' + key, key, name: null, icon, color, kind: 'income', group: 'needs' }));
    return out;
  }

  function newData() {
    return {
      version: 1,
      settings: { currency: 'MAD', lang: 'en', theme: 'light', payday: 28, notifications: true, sample: false, goldNisab: 85, goldFx: 1 },
      accounts: [
        { id: 'a_cash', name: null, type: 'cash', opening: 0, color: '#16a34a' },
        { id: 'a_bank', name: null, type: 'bank', opening: 0, color: '#2563eb' },
      ],
      categories: defaultCategories(),
      transactions: [], recurring: [], budgets: {}, goals: [], debts: [], notified: {},
      gold: { v: 1, items: [], prices: [], moves: [] },
      invoices: { v: 1, items: [], learn: {}, billers: [] },
      mods: (typeof ModsLogic !== 'undefined') ? ModsLogic.emptyMods() : { v: 1 },
    };
  }

  /** Make sure imported / old data has every field (never trust a file from disk). */
  function normalize(d) {
    const base = newData();
    if (!d || typeof d !== 'object') return base;
    const out = Object.assign({}, base, d);
    out.settings = Object.assign({}, base.settings, d.settings || {});
    delete out.settings.pinSalt; delete out.settings.pinHash;        // the PIN lives in the main process now, never in the data
    ['accounts', 'categories', 'transactions', 'recurring', 'goals', 'debts'].forEach((k) => { if (!Array.isArray(out[k])) out[k] = base[k]; });
    if (!out.budgets || typeof out.budgets !== 'object') out.budgets = {};
    if (!out.notified || typeof out.notified !== 'object') out.notified = {};
    if (!out.gold || typeof out.gold !== 'object') out.gold = { v: 0, items: [], prices: [], moves: [] };
    ['items', 'prices', 'moves'].forEach((k) => { if (!Array.isArray(out.gold[k])) out.gold[k] = []; });
    if (!out.invoices || typeof out.invoices !== 'object') out.invoices = { v: 1, items: [], learn: {}, billers: [] };      // older files have no factures yet
    ['items', 'billers'].forEach((k) => { if (!Array.isArray(out.invoices[k])) out.invoices[k] = []; }); if (!out.invoices.learn || typeof out.invoices.learn !== 'object' || Array.isArray(out.invoices.learn)) out.invoices.learn = {}; out.invoices.v = 1;
    out.mods = (typeof ModsLogic !== 'undefined') ? ModsLogic.fillMods(out.mods) : (out.mods || { v: 1 });          // older files have no life modules yet
    out.transactions.forEach((t, i) => { if (!t.ts) t.ts = i; });
    return out;
  }

  // ---------- recurring transactions ----------
  /** First date strictly after `from` on which recurring item r occurs (or null when it has ended). */
  function nextOccurrence(r, from) {
    let ym = ymOf(from);
    for (let i = 0; i < 14; i++, ym = addMonths(ym, 1)) {
      const d = dateInMonth(ym, r.day);
      if (d > from && d >= r.start) { if (r.end && d > r.end) return null; return d; }
    }
    return null;
  }

  /**
   * Post every recurring item whose date has arrived and was not posted yet.
   * Idempotent: `lastGenerated` remembers the last month posted. Returns number of transactions added.
   */
  function generateRecurring(data, todayStr) {
    let added = 0;
    const curYm = ymOf(todayStr);
    data.recurring.forEach((r) => {
      if (r.manual) return;                              // "I pay it myself": never posted automatically (see payRecurring)
      let ym = r.lastGenerated ? addMonths(r.lastGenerated, 1) : ymOf(r.start);
      let guard = 0;
      while (ym <= curYm && guard++ < 240) {
        const date = dateInMonth(ym, r.day);
        if (date > todayStr) break;                       // not yet due
        if (r.end && date > r.end) { r.lastGenerated = curYm; break; }
        if (date >= r.start) {
          data.transactions.push({
            id: uid(), ts: Date.now() + added, type: r.type, amount: r.amount, date, accountId: r.accountId,
            categoryId: r.categoryId, note: r.note || '', method: r.method || 'bank', recurringId: r.id,
          });
          added++;
        }
        r.lastGenerated = ym;
        ym = addMonths(ym, 1);
      }
    });
    return added;
  }

  /** Months of a MANUAL item (r.manual) that are not marked as paid yet: the last 3 months and the coming one. Auto items have none. */
  function openOccurrences(r, todayStr) {
    const out = [], cur = ymOf(todayStr); if (!r.manual) return out;
    let ym = addMonths(cur, -3); if (r.lastGenerated && addMonths(r.lastGenerated, 1) > ym) ym = addMonths(r.lastGenerated, 1);
    for (; ym <= addMonths(cur, 1); ym = addMonths(ym, 1)) {
      const date = dateInMonth(ym, r.day);
      if (date < r.start || (r.end && date > r.end)) continue;
      out.push({ ym, date });
    }
    return out;
  }
  /** "Mark as paid" / "Record salary": post the transaction of month ym (dated on the due date, or today if that is still ahead). */
  function payRecurring(data, rid, ym, todayStr) {
    const r = data.recurring.find((x) => x.id === rid); if (!r || !/^\d{4}-\d{2}$/.test(ym)) return null;
    const due = dateInMonth(ym, r.day), tx = {
      id: uid(), ts: Date.now(), type: r.type, amount: r.amount, date: due <= todayStr ? due : todayStr, accountId: r.accountId,
      categoryId: r.categoryId, note: r.note || '', method: r.method || 'bank', recurringId: r.id,
    };
    data.transactions.push(tx); if (!r.lastGenerated || r.lastGenerated < ym) r.lastGenerated = ym;
    return tx;
  }

  // ---------- accounts ----------
  /** Balance of an account. With asOf ('YYYY-MM-DD') future-dated transactions are ignored. */
  function accountBalance(data, id, asOf) {
    const a = data.accounts.find((x) => x.id === id);
    if (a && a.type === 'gold') return goldAccountValue(data, a, asOf);
    return plainBalance(data, id, asOf);
  }
  /** opening + transactions (the classic balance). A gold account that still has its OLD amount uses this until karat/grams are entered. */
  function plainBalance(data, id, asOf) {
    const a = data.accounts.find((x) => x.id === id);
    let b = a ? Number(a.opening) || 0 : 0;
    data.transactions.forEach((t) => {
      if (asOf && t.date > asOf) return;
      if (t.type === 'income' && t.accountId === id) b += t.amount;
      else if (t.type === 'expense' && t.accountId === id) b -= t.amount;
      else if (t.type === 'transfer') { if (t.accountId === id) b -= t.amount; if (t.toAccountId === id) b += t.amount; }
    });
    return round2(b);
  }
  /** Savings, gold and other assets are not money you spend day to day. */
  const isInvestment = (a) => a.type === 'savings' || a.type === 'asset' || a.type === 'gold';
  let nwHook = null;                                   // investments (included holdings) are added by the life modules
  const netWorth = (data, asOf) => round2(data.accounts.reduce((s, a) => s + accountBalance(data, a.id, asOf), 0) + (nwHook ? nwHook(data, asOf || today()) : 0));
  const spendableBalance = (data, asOf) => round2(data.accounts.filter((a) => !isInvestment(a)).reduce((s, a) => s + accountBalance(data, a.id, asOf), 0));

  // ---------- statistics ----------
  /** Totals for one month (ym = 'YYYY-MM'). Transfers are ignored (they are not income or spending). */
  function monthStats(data, ym) {
    const s = { ym, income: 0, expense: 0, byCategory: {}, incomeByCategory: {} };
    data.transactions.forEach((t) => {
      if (ymOf(t.date) !== ym) return;
      if (t.type === 'income') { s.income += t.amount; s.incomeByCategory[t.categoryId] = (s.incomeByCategory[t.categoryId] || 0) + t.amount; }
      else if (t.type === 'expense') { s.expense += t.amount; s.byCategory[t.categoryId] = (s.byCategory[t.categoryId] || 0) + t.amount; }
    });
    s.income = round2(s.income); s.expense = round2(s.expense); s.saved = round2(s.income - s.expense);
    return s;
  }
  /** Series of the last n months ending at ym, oldest first. */
  const lastMonths = (data, ym, n) => Array.from({ length: n }, (_, i) => monthStats(data, addMonths(ym, i - (n - 1))));
  function yearStats(data, year) {
    const months = Array.from({ length: 12 }, (_, i) => monthStats(data, `${year}-${pad(i + 1)}`));
    const byCategory = {}; let income = 0, expense = 0;
    months.forEach((m) => { income += m.income; expense += m.expense; for (const k in m.byCategory) byCategory[k] = (byCategory[k] || 0) + m.byCategory[k]; });
    return { year, months, income: round2(income), expense: round2(expense), saved: round2(income - expense), byCategory };
  }

  // ---------- salary, payday, upcoming ----------
  const getSalary = (data) => data.recurring.find((r) => r.isSalary) || null;
  const getPayday = (data) => { const s = getSalary(data); return s ? s.day : (data.settings.payday || 1); };
  /** Next payday strictly after `from`. */
  function nextPayday(data, from) {
    const day = getPayday(data);
    const here = dateInMonth(ymOf(from), day);
    return here > from ? here : dateInMonth(addMonths(ymOf(from), 1), day);
  }

  /** Bills + debts to pay within `horizon` days (overdue debts are always included). Sorted by date. */
  function upcoming(data, from, horizon) {
    const end = addDays(from, horizon), items = [];
    data.recurring.forEach((r) => {
      if (r.type !== 'expense') return;
      let d = nextOccurrence(r, from);
      while (d && d <= end) { items.push({ kind: 'bill', date: d, amount: r.amount, categoryId: r.categoryId, note: r.note, id: r.id }); d = nextOccurrence(r, d); }
    });
    data.debts.forEach((x) => {
      const left = round2(x.amount - (x.paid || 0));
      if (left > 0 && x.due && x.due <= end) items.push({ kind: x.direction === 'owe' ? 'debt-owe' : 'debt-owed', date: x.due, amount: left, note: x.person, id: x.id, overdue: x.due < from });
    });
    return items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  /** How much can be spent per day until the next payday, after reserving known bills. */
  function safeToSpend(data, from) {
    const pay = nextPayday(data, from);
    const days = Math.max(1, daysBetween(from, pay));
    const spendable = spendableBalance(data, from);
    const reserved = round2(upcoming(data, from, days)
      .filter((i) => (i.kind === 'bill' || i.kind === 'debt-owe') && i.date < pay).reduce((s, i) => s + i.amount, 0));
    return { perDay: Math.max(0, round2((spendable - reserved) / days)), days, nextPayday: pay, spendable, reserved };
  }

  // ---------- budgets ----------
  /** Spent vs budget for each budgeted category in month ym. level: ok | warn (>=80%) | over (>=100%). */
  function budgetStatus(data, ym) {
    const stats = monthStats(data, ym);
    return Object.keys(data.budgets).filter((id) => data.budgets[id] > 0 && data.categories.some((c) => c.id === id)).map((id) => {
      const budget = data.budgets[id], spent = round2(stats.byCategory[id] || 0), pct = (spent / budget) * 100;
      return { categoryId: id, budget, spent, left: round2(budget - spent), pct, level: pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok' };
    });
  }
  /** 50/30/20 suggestion vs. what was really spent in needs / wants this month. */
  function rule503020(data, ym, salary) {
    const stats = monthStats(data, ym);
    let needs = 0, wants = 0;
    for (const id in stats.byCategory) { const c = data.categories.find((x) => x.id === id); (c && c.group === 'wants' ? (wants += stats.byCategory[id]) : (needs += stats.byCategory[id])); }
    return {
      salary, suggested: { needs: round2(salary * 0.5), wants: round2(salary * 0.3), savings: round2(salary * 0.2) },
      actual: { needs: round2(needs), wants: round2(wants), savings: Math.max(0, round2(stats.income - stats.expense)) },
    };
  }

  // ---------- goals ----------
  function goalPlan(g, from) {
    const remaining = Math.max(0, round2(g.target - g.saved));
    const pct = g.target > 0 ? Math.min(100, (g.saved / g.target) * 100) : 0;
    if (!g.deadline) return { remaining, pct, monthly: null, months: null, overdue: false, done: remaining === 0 };
    const months = Math.max(1, monthDiff(ymOf(from), ymOf(g.deadline)));
    const overdue = g.deadline < from && remaining > 0;
    return { remaining, pct, months: overdue ? 0 : months, monthly: remaining === 0 ? 0 : round2(remaining / (overdue ? 1 : months)), overdue, done: remaining === 0 };
  }

  // ---------- search / filter ----------
  /** opts: q, from, to, cat, acct, min, max, type, catName(category) -> display name. Newest first. */
  function filterTransactions(data, o) {
    const q = (o.q || '').trim().toLowerCase();
    const cats = new Map(data.categories.map((c) => [c.id, c]));
    const accts = new Map(data.accounts.map((a) => [a.id, a]));
    return data.transactions.filter((t) => {
      if (o.type === 'gold') { if (!t.gold) return false; } else if (o.type && t.type !== o.type) return false;
      if (o.from && t.date < o.from) return false;
      if (o.to && t.date > o.to) return false;
      if (o.cat && t.categoryId !== o.cat) return false;
      if (o.acct && t.accountId !== o.acct && t.toAccountId !== o.acct) return false;
      if (o.min !== '' && o.min != null && t.amount < Number(o.min)) return false;
      if (o.max !== '' && o.max != null && t.amount > Number(o.max)) return false;
      if (q) {
        const c = cats.get(t.categoryId), a = accts.get(t.accountId);
        const hay = [t.note, c && (o.catName ? o.catName(c) : c.name), a && a.name, String(t.amount), t.date].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    }).sort((a, b) => (a.date === b.date ? (b.ts || 0) - (a.ts || 0) : a.date < b.date ? 1 : -1));
  }

  // ---------- CSV ----------
  /** RFC-4180-ish parser: quotes, escaped quotes, newlines in cells; delimiter auto-detected (, ; tab). */
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/, 1)[0] || '';
    const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) {
        if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
      } else if (ch === '"') q = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += ch;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows.filter((r) => r.some((c) => c.trim() !== ''));
  }
  /**
   * rows -> CSV text. Options: delim (default ','), decimalComma (write 12,5 instead of 12.5 for French Excel).
   * Text cells starting with = + - @ are prefixed with ' (blocks spreadsheet formula injection).
   */
  function toCSV(rows, o) {
    o = o || {}; const delim = o.delim || ',';
    return rows.map((r) => r.map((v) => {
      if (v == null) return '';
      let s = String(v);
      if (typeof v === 'number') { if (o.decimalComma) s = s.replace('.', ','); }
      else if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
      return (s.includes(delim) || /["\n\r]/.test(s)) ? '"' + s.replace(/"/g, '""') + '"' : s;
    }).join(delim)).join('\r\n');
  }
  /** '1 234,56' | '1,234.56' | '-45.5' -> number (NaN when invalid). */
  function parseAmount(s) {
    s = String(s).trim().replace(/[^\d.,\-+()]/g, '');
    let neg = /^-/.test(s) || /^\(.*\)$/.test(s);
    s = s.replace(/[-+()]/g, '');
    const lastC = s.lastIndexOf(','), lastD = s.lastIndexOf('.');
    if (lastC >= 0 && lastD >= 0) s = lastC > lastD ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
    else if (lastC >= 0) s = /,\d{1,2}$/.test(s) && s.indexOf(',') === lastC ? s.replace(',', '.') : s.replace(/,/g, '');
    const n = parseFloat(s);
    return neg ? -n : n;
  }
  /** Accepts YYYY-MM-DD, DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY. Returns '' if invalid. */
  function parseAnyDate(s) {
    s = String(s).trim(); let y, m, d, x;
    if ((x = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/))) { y = +x[1]; m = +x[2]; d = +x[3]; }
    else if ((x = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/))) { d = +x[1]; m = +x[2]; y = +x[3]; }
    else return '';
    if (m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return '';
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  /** Turn parsed CSV rows into candidate transactions. Returns { items, skipped }. */
  function mapCSVRows(rows) {
    if (!rows.length) return { items: [], skipped: 0 };
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const find = (re) => head.findIndex((h) => re.test(h));
    let iDate = find(/date/), iAmt = find(/amount|montant|value|valeur|sum|total/), iNote = find(/desc|note|libell|label|memo|detail|payee|title/);
    const iCat = find(/categ/), iType = find(/^type|sens|d[eé]bit.*cr[eé]dit/);
    let body = rows;
    if (iDate >= 0 && iAmt >= 0) body = rows.slice(1);
    else { iDate = 0; iNote = 1; iAmt = 2; }            // headerless fallback: date, description, amount
    const items = []; let skipped = 0;
    body.forEach((r) => {
      const date = parseAnyDate(r[iDate] || ''); let amt = parseAmount(r[iAmt] || '');
      if (!date || !isFinite(amt) || amt === 0) { skipped++; return; }
      let type = amt < 0 ? 'expense' : 'income';
      const tv = iType >= 0 ? String(r[iType] || '').toLowerCase() : '';
      if (/expense|d[eé]bit|d[eé]pense|out|sortie/.test(tv)) type = 'expense'; else if (/income|cr[eé]dit|revenu|in\b|entr/.test(tv)) type = 'income';
      items.push({ date, amount: round2(Math.abs(amt)), type, note: String((iNote >= 0 ? r[iNote] : '') || '').replace(/[\u0000-\u001F]+/g, ' ').trim().slice(0, 120), category: iCat >= 0 ? (r[iCat] || '').trim() : '' });
    });
    return { items, skipped };
  }

  // ---------- sample data ----------
  /** Realistic 12-month history so the app looks alive on first launch. Deterministic. */
  function sampleData(todayStr) {
    const d = newData();
    d.settings.sample = true;
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const between = (a, b) => Math.round(a + rnd() * (b - a));
    d.accounts = [
      { id: 'a_cash', name: null, type: 'cash', opening: 1500, color: '#16a34a' },
      { id: 'a_bank', name: 'Attijariwafa Bank', type: 'bank', opening: 3000, color: '#2563eb' },
      { id: 'a_save', name: null, type: 'savings', opening: 20000, color: '#9333ea' },
      { id: 'a_wallet', name: 'Mobile wallet', type: 'wallet', opening: 400, color: '#f59e0b' },
    ];
    d.accounts[0].name = null; d.accounts[2].name = null;   // default names are translated by the UI
    const startYm = addMonths(ymOf(todayStr), -11), start = dateInMonth(startYm, 1);
    const R = (o) => d.recurring.push(Object.assign({ id: uid(), start, end: '', lastGenerated: null, method: 'bank', accountId: 'a_bank', isSalary: false }, o));
    R({ type: 'income', amount: 12000, categoryId: 'c_salary', note: 'Salary', day: 28, isSalary: true, employer: 'Atlas Tech SARL' });
    R({ type: 'expense', amount: 3000, categoryId: 'c_rent', note: 'Rent', day: 1 });
    R({ type: 'expense', amount: 299, categoryId: 'c_bills', note: 'Internet', day: 5 });
    R({ type: 'expense', amount: 99, categoryId: 'c_bills', note: 'Mobile phone', day: 10 });
    R({ type: 'expense', amount: 90, categoryId: 'c_entertainment', note: 'Netflix', day: 15, method: 'card' });
    R({ type: 'expense', amount: 1200, categoryId: 'c_debt', note: 'Car loan payment', day: 25 });
    generateRecurring(d, todayStr);

    let n = 0;
    const T = (type, amount, date, categoryId, note, accountId, method) => {
      if (date > todayStr) return;
      d.transactions.push({ id: uid(), ts: Date.now() + 1000 + n++, type, amount, date, accountId, categoryId, note, method });
    };
    const TR = (amount, date, from, to, note) => {
      if (date > todayStr) return;
      d.transactions.push({ id: uid(), ts: Date.now() + 1000 + n++, type: 'transfer', amount, date, accountId: from, toAccountId: to, categoryId: null, note, method: 'bank' });
    };
    for (let i = 0; i < 12; i++) {
      const ym = addMonths(startYm, i), D = (day) => dateInMonth(ym, day);
      for (let w = 0; w < 6; w++) T('expense', between(120, 420), D(2 + w * 5), 'c_food', ['Marjane', 'Carrefour', 'Local market', 'Restaurant', 'Bakery', 'Butcher'][w], w % 2 ? 'a_cash' : 'a_bank', w % 2 ? 'cash' : 'card');
      T('expense', between(250, 450), D(7), 'c_transport', 'Fuel', 'a_cash', 'cash');
      T('expense', between(150, 350), D(21), 'c_transport', 'Fuel', 'a_cash', 'cash');
      T('expense', between(250, 500), D(12), 'c_bills', 'Electricity & water', 'a_bank', 'bank');
      T('expense', between(200, 600), D(9), 'c_family', 'Family support', 'a_bank', 'bank');
      T('expense', between(150, 900), D(17), 'c_shopping', 'Clothes / household', 'a_bank', 'card');
      T('expense', between(100, 350), D(20), 'c_entertainment', 'Cinema & outings', 'a_wallet', 'cash');
      if (i % 3 === 0) T('expense', between(150, 600), D(14), 'c_health', 'Pharmacy / doctor', 'a_cash', 'cash');
      if (i % 4 === 1) T('expense', between(500, 1200), D(18), 'c_education', 'Online course', 'a_bank', 'card');
      if (i % 3 === 2) T('income', between(1500, 4000), D(20), 'c_freelance', 'Freelance project', 'a_bank', 'bank');
      if (i === 5) T('income', 6000, D(30), 'c_bonus', 'Annual bonus', 'a_bank', 'bank');
      TR(2000, D(3), 'a_bank', 'a_cash', 'ATM withdrawal');
      TR(300, D(4), 'a_bank', 'a_wallet', 'Top up wallet');
      if (i % 2 === 0) TR(1500, D(29), 'a_bank', 'a_save', 'Monthly saving');
    }
    d.budgets = { c_food: 2500, c_transport: 800, c_bills: 900, c_entertainment: 500, c_shopping: 700, c_health: 400, c_family: 600 };
    d.goals = [
      { id: uid(), name: 'Car', target: 50000, saved: 12000, deadline: addMonths(ymOf(todayStr), 12) + '-28' },
      { id: uid(), name: 'Emergency fund', target: 30000, saved: 8000, deadline: addMonths(ymOf(todayStr), 8) + '-28' },
      { id: uid(), name: 'Summer trip', target: 15000, saved: 3500, deadline: addMonths(ymOf(todayStr), 6) + '-15' },
    ];
    d.debts = [
      { id: uid(), direction: 'owe', person: 'Youssef (brother)', amount: 2000, paid: 500, due: addDays(todayStr, 9), note: 'Lent for laptop' },
      { id: uid(), direction: 'owed', person: 'Hamid (colleague)', amount: 800, paid: 0, due: addDays(todayStr, 20), note: '' },
      { id: uid(), direction: 'owed', person: 'Samira', amount: 350, paid: 0, due: addDays(todayStr, -4), note: 'Dinner' },
    ];
    sampleGold(d, todayStr);
    if (typeof ModsLogic !== 'undefined' && ModsLogic.sampleMods) ModsLogic.sampleMods(d, todayStr);
    return d;
  }


  // ======================================================================
  // GOLD: items are entered by karat + grams; the value is calculated from the price list (entered by the user, offline)
  // ======================================================================
  const KARATS = [24, 22, 21, 18, 14, 9];
  const PURITY = { 24: 0.999, 22: 0.916, 21: 0.875, 18: 0.75, 14: 0.585, 9: 0.375 };
  const GOLD_KINDS = ['jewelry', 'bar', 'coin', 'other'];
  const GOLD_MAX_GRAMS = 10000, STALE_DAYS = 30, ZAKAT_RATE = 0.025;
  const round3 = (n) => Math.round((Number(n) + Number.EPSILON) * 1000) / 1000;
  const goldOf = (d) => { if (!d.gold || typeof d.gold !== 'object') d.gold = { v: 1, items: [], prices: [], moves: [] }; return d.gold; };
  const purityOf = (k) => PURITY[k] || 0;
  /** Rate to turn the MAD prices into the app currency (1 when the app currency is MAD). */
  const goldFx = (d) => (d.settings.currency === 'MAD' ? 1 : (Number(d.settings.goldFx) > 0 ? Number(d.settings.goldFx) : 1));

  /** The price list entry valid on a date: the latest one on or before it (before the first entry: the first one). */
  function priceAt(d, asOf) {
    const ps = goldOf(d).prices; if (!ps.length) return null;
    let best = null, first = ps[0];
    ps.forEach((p) => { if (p.date < first.date) first = p; if ((!asOf || p.date <= asOf) && (!best || p.date >= best.date)) best = p; });
    return best || first;
  }
  /** MAD price per gram for a karat: the manual override if there is one, otherwise 24k price x purity. */
  function perGram(entry, karat) {
    if (!entry) return 0;
    const o = entry.over && entry.over[karat];
    return o > 0 ? o : round2(entry.p24 * purityOf(karat));
  }
  /** Grams of an item on a date (sum of its movements up to that date). */
  function gramsAt(d, item, asOf) {
    if (!asOf) return item.grams;
    const mv = goldOf(d).moves.filter((m) => m.itemId === item.id);
    if (!mv.length) return !item.date || item.date <= asOf ? item.grams : 0;
    return round3(mv.filter((m) => m.date <= asOf).reduce((s, m) => s + m.grams, 0));
  }
  function itemValue(d, item, asOf) {
    const g = gramsAt(d, item, asOf), e = priceAt(d, asOf);
    return { grams: g, pure: round3(g * purityOf(item.karat)), perGram: perGram(e, item.karat), value: round2(g * perGram(e, item.karat) * goldFx(d)), priceDate: e ? e.date : null };
  }
  /** Gold cost of an item (the price paid minus the making cost); null when no price was entered. */
  const itemCost = (item) => (item.paid == null ? null : round2(item.paid - (item.making || 0)));
  function goldAccountValue(d, acct, asOf) {
    const items = goldOf(d).items.filter((i) => i.accountId === acct.id);
    if (acct.legacy && !items.length) return plainBalance(d, acct.id, asOf);        // old amount until karat + grams are entered
    return round2(items.reduce((s, i) => s + itemValue(d, i, asOf).value, 0));
  }
  /** Everything the Gold page / dashboard shows. Items that are fully sold are left out. */
  function goldTotals(d, asOf) {
    const rows = goldOf(d).items.filter((i) => !i.sold && i.grams > 0).map((i) => {
      const v = itemValue(d, i, asOf), cost = itemCost(i);
      return Object.assign({ item: i, cost, pl: cost == null ? null : round2(v.value - cost * goldFx(d)), plPct: cost > 0 ? round2(((v.value / goldFx(d)) - cost) / cost * 100) : null }, v);
    });
    const byKarat = {}; KARATS.forEach((k) => { const r = rows.filter((x) => x.item.karat === k); if (r.length) byKarat[k] = { grams: round3(r.reduce((s, x) => s + x.grams, 0)), pure: round3(r.reduce((s, x) => s + x.pure, 0)), value: round2(r.reduce((s, x) => s + x.value, 0)) }; });
    const withCost = rows.filter((x) => x.cost != null);
    return { rows, byKarat, grams: round3(rows.reduce((s, x) => s + x.grams, 0)), pure: round3(rows.reduce((s, x) => s + x.pure, 0)), value: round2(rows.reduce((s, x) => s + x.value, 0)),
      plItems: withCost.length, pl: round2(withCost.reduce((s, x) => s + x.pl, 0)), cost: round2(withCost.reduce((s, x) => s + x.cost * goldFx(d), 0)) };
  }
  /** Days since the last price update (null when there is no price at all). */
  function goldPriceAge(d, todayStr) {
    const ps = goldOf(d).prices; if (!ps.length) return null;
    const last = ps.reduce((m, p) => (p.date > m ? p.date : m), ps[0].date);
    return { date: last, days: daysBetween(last, todayStr) };
  }
  const goldPriceStale = (d, todayStr) => { const a = goldOf(d).items.some((i) => !i.sold && i.grams > 0) ? goldPriceAge(d, todayStr) : null; return a && a.days > STALE_DAYS ? a : null; };
  /** Save / replace the price of a date (24k price + optional overrides per karat). */
  function setGoldPrice(d, { date, p24, over, mode }) {
    const g = goldOf(d), clean = {};
    KARATS.forEach((k) => { const v = over && Number(over[k]); if (k !== 24 && v > 0) clean[k] = round2(v); });
    if (!(p24 > 0)) throw new Error('price');
    const rec = { date, p24: round2(p24), over: clean, mode: mode === 'sell' ? 'sell' : 'buy' };
    g.prices = g.prices.filter((p) => p.date !== date).concat([rec]).sort((a, b) => (a.date < b.date ? -1 : 1));
    return rec;
  }
  /** Find (or create) the gold account that holds new items. */
  function goldAccount(d) {
    let a = d.accounts.find((x) => x.type === 'gold');
    if (!a) { a = { id: uid(), name: null, type: 'gold', opening: 0, color: '#d4a017' }; d.accounts.push(a); }
    return a;
  }
  function checkGoldInput(o) {
    if (!(o.grams > 0 && o.grams <= GOLD_MAX_GRAMS)) throw new Error('grams');
    if (!KARATS.includes(o.karat)) throw new Error('karat');
  }
  /**
   * Add gold. how: 'owned' (already mine, no money movement) | 'buy' (paid from payFrom: a TRANSFER bank -> gold, so it is not spending) | 'gift'.
   * The item is created together with its first movement; returns the item.
   */
  function addGold(d, o) {
    checkGoldInput(o); const g = goldOf(d), acct = o.accountId ? d.accounts.find((a) => a.id === o.accountId) : goldAccount(d);
    const date = o.date || today(), how = o.how || 'owned';
    const item = { id: uid(), accountId: acct.id, name: String(o.name || '').slice(0, 60), kind: GOLD_KINDS.includes(o.kind) ? o.kind : 'jewelry', karat: o.karat, grams: round3(o.grams), date,
      paid: o.paid > 0 ? round2(o.paid) : null, making: o.paid > 0 && o.making > 0 ? Math.min(round2(o.making), round2(o.paid)) : 0, note: String(o.note || '').slice(0, 120), zakat: o.zakat !== false, sold: false };
    if (o.attachments && o.attachments.length) item.attachments = o.attachments;
    g.items.push(item);
    const mv = { id: uid(), itemId: item.id, name: item.name, date, type: how === 'gift' ? 'gift' : how === 'buy' ? 'buy' : 'add', grams: item.grams, karat: item.karat, money: item.paid, realized: null, accountId: null, txId: null };
    if (acct.legacy) { acct.oldValue = plainBalance(d, acct.id); acct.legacy = false; }
    if (how === 'buy' && o.payFrom && item.paid > 0) {
      const tx = { id: uid(), ts: Date.now(), type: 'transfer', amount: item.paid, date, accountId: o.payFrom, toAccountId: acct.id, categoryId: null, note: item.name, method: 'bank', gold: mv.id };
      d.transactions.push(tx); mv.accountId = o.payFrom; mv.txId = tx.id;
    }
    g.moves.push(mv); return item;
  }
  /** Sell part (or all) of an item. Money goes to toAccountId (a transfer: not income). Records the realized profit/loss. */
  function sellGold(d, o) {
    const g = goldOf(d), item = g.items.find((i) => i.id === o.itemId); if (!item) throw new Error('item');
    const grams = round3(o.grams); if (!(grams > 0) || grams > item.grams + 1e-9) throw new Error('grams');
    if (!(o.price > 0)) throw new Error('price');
    const date = o.date || today(), frac = grams / item.grams, cost = itemCost(item);
    const costOut = cost == null ? null : round2(cost * frac), realized = costOut == null ? null : round2(o.price - costOut);
    const mv = { id: uid(), itemId: item.id, name: item.name, date, type: 'sell', grams: -grams, karat: item.karat, money: round2(o.price), realized, accountId: o.toAccountId || null, txId: null };
    if (o.toAccountId) {
      const tx = { id: uid(), ts: Date.now(), type: 'transfer', amount: round2(o.price), date, accountId: item.accountId, toAccountId: o.toAccountId, categoryId: null, note: item.name, method: 'bank', gold: mv.id };
      d.transactions.push(tx); mv.txId = tx.id;
    }
    item.grams = round3(item.grams - grams);
    if (item.paid != null) { item.paid = round2(item.paid * (1 - frac)); item.making = round2((item.making || 0) * (1 - frac)); }
    if (item.grams <= 0) { item.grams = 0; item.sold = true; }
    g.moves.push(mv); return mv;
  }
  /** Weighed again / karat corrected: records the difference as an adjustment. */
  function adjustGold(d, item, o) {
    checkGoldInput(o); const g = goldOf(d), delta = round3(o.grams - item.grams), date = o.date || today();
    if (delta !== 0 || item.karat !== o.karat) g.moves.push({ id: uid(), itemId: item.id, name: item.name, date, type: 'adjust', grams: delta, karat: o.karat, money: null, realized: null, accountId: null, txId: null });
    item.grams = round3(o.grams); item.karat = o.karat; item.sold = false;
  }
  function deleteGold(d, itemId) {
    const g = goldOf(d); g.items = g.items.filter((i) => i.id !== itemId); g.moves = g.moves.filter((m) => m.itemId !== itemId);
  }
  /** Zakat on gold: pure grams of the items that are included, nisab (default 85 g of pure gold), 2.5% of their current value. */
  function goldZakat(d, asOf) {
    const t = goldTotals(d, asOf), inc = t.rows.filter((r) => r.item.zakat !== false), nisab = Number(d.settings.goldNisab) > 0 ? Number(d.settings.goldNisab) : 85;
    const pure = round3(inc.reduce((s, r) => s + r.pure, 0)), value = round2(inc.reduce((s, r) => s + r.value, 0));
    return { nisab, pure, value, reached: pure >= nisab, due: pure >= nisab ? round2(value * ZAKAT_RATE) : 0, excluded: t.rows.length - inc.length };
  }
  /** Reports: gold value over time (month ends), grams bought / sold per year, realized profit/loss. */
  function goldReport(d, todayStr, months) {
    const ym0 = ymOf(todayStr), series = Array.from({ length: months || 12 }, (_, i) => { const ym = addMonths(ym0, i - ((months || 12) - 1)), end = ym === ym0 ? todayStr : dateInMonth(ym, daysInMonth(+ym.slice(0, 4), +ym.slice(5))); return { ym, value: round2(goldOf(d).items.reduce((s, it) => s + itemValue(d, it, end).value, 0)) }; });
    const years = {};
    goldOf(d).moves.forEach((m) => { const y = m.date.slice(0, 4), r = years[y] || (years[y] = { year: y, bought: 0, sold: 0, realized: 0 }); if (m.type === 'sell') { r.sold = round3(r.sold - m.grams); r.realized = round2(r.realized + (m.realized || 0)); } else if (m.grams > 0) r.bought = round3(r.bought + m.grams); });
    return { series, years: Object.values(years).sort((a, b) => (a.year < b.year ? -1 : 1)), realized: round2(goldOf(d).moves.reduce((s, m) => s + (m.realized || 0), 0)) };
  }
  /**
   * Version-0 data (old app): every old "asset" account becomes a Gold account that keeps its old amount in net worth
   * until karat + grams are entered. Returns {changed}. Pure: the caller (main process) does the backup / verify / rollback.
   */
  function migrateGold(d) {
    const g = goldOf(d); if (g.v >= 1) return { changed: false, converted: 0 };
    let n = 0;
    d.accounts.forEach((a) => { if (a.type === 'asset') { a.type = 'gold'; a.legacy = true; n++; } });
    g.v = 1; return { changed: true, converted: n };
  }
  const legacyGoldAccounts = (d) => d.accounts.filter((a) => a.type === 'gold' && a.legacy && !goldOf(d).items.some((i) => i.accountId === a.id));
  function sampleGold(d, todayStr) {
    const g = goldOf(d); g.v = 1; g.items = []; g.moves = []; g.prices = [];
    d.accounts.push({ id: 'a_gold', name: null, type: 'gold', opening: 0, color: '#d4a017' });
    [[-75, 905], [-45, 925], [-20, 940], [0, 950]].forEach(([off, p]) => setGoldPrice(d, { date: addDays(todayStr, off), p24: p, over: off === 0 ? { 18: 700 } : {} }));
    const mk = (name, kind, karat, grams, daysAgo, paid, making) => addGold(d, { accountId: 'a_gold', name, kind, karat, grams, date: addDays(todayStr, -daysAgo), paid, making, how: 'owned' });
    mk('Bracelet', 'jewelry', 18, 20, 200, 14500, 1500); mk('Ring', 'jewelry', 18, 5, 120, 3600, 400); mk('Gold bar', 'bar', 24, 10, 90, 8800, 100);
    return d;
  }

  return {
    pad, round2, uid, isEmoji, fmtDate, today, parseDate, ymOf, addMonths, dateInMonth, addDays, daysBetween, daysInMonth, monthDiff,
    EXPENSE_DEFAULTS, INCOME_DEFAULTS, ACCOUNT_TYPES, defaultCategories, newData, normalize, sampleData,
    nextOccurrence, generateRecurring, openOccurrences, payRecurring, accountBalance, plainBalance, netWorth, setNwHook: (f) => { nwHook = f; }, spendableBalance, isInvestment,
    KARATS, PURITY, GOLD_KINDS, GOLD_MAX_GRAMS, STALE_DAYS, ZAKAT_RATE, round3, goldOf, purityOf, goldFx, priceAt, perGram, gramsAt, itemValue, itemCost, goldAccountValue, goldTotals, goldPriceAge, goldPriceStale,
    setGoldPrice, goldAccount, addGold, sellGold, adjustGold, deleteGold, goldZakat, goldReport, migrateGold, legacyGoldAccounts,
    monthStats, lastMonths, yearStats, getSalary, getPayday, nextPayday, upcoming, safeToSpend,
    budgetStatus, rule503020, goalPlan, filterTransactions, parseCSV, toCSV, parseAmount, parseAnyDate, mapCSVRows,
  };
});
