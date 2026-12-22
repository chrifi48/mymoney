/**
 * Notification rules. Each rule is one small function: (ctx) -> events that are valid RIGHT NOW (today / this month).
 *
 *   ctx   { Core, d (the data document), now (ms), today ('YYYY-MM-DD'), cfg(type) -> that type's settings, g (global settings), ext }
 *   event { type, key (unique: the same key is never notified twice), at (ms: when it becomes due), params, link, act, seed }
 *
 * seed: on the very first run these are marked as already sent (old progress must not flood the user).
 * dateBased: depends only on the calendar, so it can be pre-computed while the app is locked (private text only).
 *
 * HOOKS for later: subscriptions (renewal 2 days before, "still using?" every 3 months), the payday checklist and
 * special occasions are not features of the app yet. Add a rule with Rules.register({ id, dateBased, run }) when they exist.
 */
'use strict';
const Core = require('../renderer/js/core.js');

const hhmm = (s) => { const m = /^(\d\d):(\d\d)$/.exec(s || ''); return m ? [Math.min(+m[1], 23), Math.min(+m[2], 59)] : [9, 0]; };
/** ms of 'YYYY-MM-DD' at 'HH:MM' on the SYSTEM clock (local time, so Ramadan / DST changes just work). */
const atTime = (day, time) => { const [y, m, d] = day.split('-').map(Number), [h, mi] = hhmm(time); return new Date(y, m - 1, d, h, mi, 0, 0).getTime(); };
const localDay = (ms) => Core.fmtDate(new Date(ms));
const nice = (k) => String(k || '').replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const catName = (d, id) => { const c = d.categories.find((x) => x.id === id); return c ? (c.name || nice(c.key)) : ''; };
const ev = (type, key, at, params, extra) => Object.assign({ type, key, at, params: params || {} }, extra || {});

/** Payday of month ym: 29/30/31 -> last day of short months (dateInMonth clamps); optional: weekend -> the Friday before. */
function payDate(ctx, ym, day) {
  let date = Core.dateInMonth(ym, day);
  if (ctx.g.paydayWeekend === 'friday') { const wd = Core.parseDate(date).getDay(); if (wd === 6) date = Core.addDays(date, -1); else if (wd === 0) date = Core.addDays(date, -2); }
  return date;
}

// ---------- bills ----------
function billItems(ctx) {
  const { d, today } = ctx, items = [], from = Core.addDays(today, -1), end = Core.addDays(today, 31);
  d.recurring.filter((r) => r.type === 'expense' && !r.isSalary).forEach((r) => {
    if (r.manual) Core.openOccurrences(r, today).forEach((o) => items.push({ r, date: o.date, ym: o.ym, manual: true }));
    else { let dt = Core.nextOccurrence(r, from), g = 0; while (dt && dt <= end && g++ < 3) { items.push({ r, date: dt, ym: dt.slice(0, 7), manual: false }); dt = Core.nextOccurrence(r, dt); } }
  });
  return items;
}
function bills(ctx) {
  const out = [], { today } = ctx, c = ctx.cfg;
  billItems(ctx).forEach((it) => {
    const days = Core.daysBetween(today, it.date), id = it.r.id;
    const p = { name: it.r.note || catName(ctx.d, it.r.categoryId), catId: it.r.categoryId, amt: it.r.amount, date: it.date, days }, act = { kind: 'pay', rid: id, ym: it.ym, manual: it.manual };
    const base = { link: { view: 'budget' }, act };
    const pre = c('bill_pre'), tm = c('bill_tmrw'), du = c('bill_due'), ov = c('bill_over');
    if (days >= 2 && days <= (pre.days || 3)) out.push(ev('bill_pre', `bpre:${id}:${it.date}`, atTime(Core.addDays(it.date, -(pre.days || 3)), pre.time), p, base));
    if (days === 1) out.push(ev('bill_tmrw', `btm:${id}:${it.date}`, atTime(Core.addDays(it.date, -1), tm.time), p, base));
    if (days === 0) out.push(ev('bill_due', `bdue:${id}:${it.date}`, atTime(it.date, du.time), p, base));
    if (days < 0 && it.manual) {                         // overdue (only bills you pay yourself can be overdue): next day, then every 3 days, 3 times
      const k = Math.floor((-days - 1) / 3);
      if (k < 3) out.push(ev('bill_over', `bov:${id}:${it.date}:${k}`, atTime(Core.addDays(it.date, 1 + 3 * k), ov.time), p, base));
    }
  });
  return out;
}

// ---------- salary ----------
function salary(ctx) {
  const sal = Core.getSalary(ctx.d), out = []; if (!sal) return out;
  const { today } = ctx, ym = today.slice(0, 7), p = { name: sal.employer || '', amt: sal.amount };
  const pd = payDate(ctx, ym, sal.day);
  if (pd === today) out.push(ev('pay_today', `pay:${pd}`, atTime(pd, ctx.cfg('pay_today').time), Object.assign({ date: pd }, p), { link: { view: 'dashboard' } }));
  if (sal.manual) Core.openOccurrences(sal, today).forEach((o) => {
    const due = payDate(ctx, o.ym, sal.day), late = Core.addDays(due, 2);
    if (late <= today) out.push(ev('pay_missing', `paym:${o.ym}`, atTime(late, ctx.cfg('pay_missing').time), Object.assign({ date: due }, p), { link: { view: 'transactions' }, act: { kind: 'pay', rid: sal.id, ym: o.ym, manual: true, salary: true } }));
  });
  return out;
}

// ---------- budgets ----------
function budgets(ctx) {
  const { Core: C, d, today } = ctx, ym = today.slice(0, 7), out = [];
  C.budgetStatus(d, ym).forEach((b) => {
    const p = { cat: catName(d, b.categoryId), catId: b.categoryId, spent: b.spent, pct: Math.round(b.pct) }, link = { view: 'budget' };
    if (b.level === 'over') out.push(ev('bud_cat100', `b100:${b.categoryId}:${ym}`, 0, p, { link }));
    else if (b.level === 'warn') out.push(ev('bud_cat80', `b80:${b.categoryId}:${ym}`, 0, p, { link }));
  });
  const st = C.monthStats(d, ym);
  if (st.income > 0) {
    const r = st.expense / st.income;
    if (r >= 1) out.push(ev('bud_tot100', `bt100:${ym}`, 0, { spent: st.expense }, { link: { view: 'reports' } }));
    else if (r >= 0.8) out.push(ev('bud_tot80', `bt80:${ym}`, 0, { spent: st.expense }, { link: { view: 'reports' } }));
  }
  return out;
}

// ---------- balance ----------
function balances(ctx) {
  const { d, today } = ctx, out = [], week = Math.floor(Core.parseDate(today).getTime() / (7 * 864e5));
  d.accounts.forEach((a) => {
    if (!(a.minBalance > 0)) return;
    const bal = Core.accountBalance(d, a.id, today);
    if (bal < a.minBalance) out.push(ev('bal_low', `bal:${a.id}:${week}`, 0, { name: a.name || a.type, amt: bal }, { link: { view: 'accounts' } }));
  });
  return out;
}
function unusual(ctx) {
  const { d, today, now } = ctx, out = [], since = Core.addDays(today, -180);
  d.transactions.filter((t) => t.type === 'expense' && !t.recurringId && t.date >= Core.addDays(today, -1) && t.ts > now - 36 * 3600e3).forEach((t) => {
    const prev = d.transactions.filter((x) => x.type === 'expense' && x.categoryId === t.categoryId && x.id !== t.id && x.date < t.date && x.date >= since);
    if (prev.length < 5) return;
    const avg = prev.reduce((s, x) => s + x.amount, 0) / prev.length;
    if (t.amount >= avg * 3 && t.amount >= avg + 1) out.push(ev('unusual', `un:${t.id}`, t.ts, { amt: t.amount, cat: catName(d, t.categoryId), catId: t.categoryId, date: t.date }, { link: { view: 'transactions' }, seed: true }));
  });
  return out;
}

// ---------- goals ----------
function goals(ctx) {
  const { d, today } = ctx, ym = today.slice(0, 7), out = [], link = { view: 'goals' };
  d.goals.forEach((g) => {
    const rem = Core.round2(g.target - g.saved), pct = g.target > 0 ? (g.saved / g.target) * 100 : 0, plan = Core.goalPlan(g, today);
    if (rem > 0) out.push(ev('goal_save', `gs:${g.id}:${ym}`, atTime(ym + '-01', ctx.cfg('goal_save').time), { goal: g.name, amt: plan.monthly || rem }, { link }));
    const th = [100, 75, 50, 25].find((x) => pct >= x);
    if (th) out.push(ev('goal_pct', `gp:${g.id}:${th}`, 0, { goal: g.name, pct: th }, { link, seed: true, confetti: th === 100 }));
    if (g.deadline && rem > 0) {
      const days = Core.daysBetween(today, g.deadline), n = ctx.cfg('goal_dead').days || 30, p = { goal: g.name, amt: rem, date: g.deadline, days };
      if (days >= 0 && days <= n) out.push(ev('goal_dead', `gd:${g.id}:${g.deadline}`, atTime(Core.addDays(g.deadline, -n), ctx.cfg('goal_dead').time), p, { link }));
      if ((days <= 60 && pct < 75) || days < 0) out.push(ev('goal_behind', `gb:${g.id}:${ym}`, atTime(ym + '-01', ctx.cfg('goal_behind').time), p, { link }));
    }
  });
  return out;
}

// ---------- debts ----------
function debts(ctx) {
  const { d, today } = ctx, out = [], link = { view: 'debts' };
  d.debts.forEach((x) => {
    const left = Core.round2(x.amount - (x.paid || 0)); if (!(left > 0) || !x.due) return;
    const days = Core.daysBetween(today, x.due), p = { name: x.person, amt: left, date: x.due, days };
    if (x.direction === 'owe') {
      const n = ctx.cfg('debt_owe_pre').days || 3;
      if (days >= 1 && days <= n) out.push(ev('debt_owe_pre', `dp:${x.id}:${x.due}`, atTime(Core.addDays(x.due, -n), ctx.cfg('debt_owe_pre').time), p, { link }));
      if (days === 0) out.push(ev('debt_owe_due', `dd:${x.id}:${x.due}`, atTime(x.due, ctx.cfg('debt_owe_due').time), p, { link }));
    } else if (days === 0) out.push(ev('debt_owed_due', `do:${x.id}:${x.due}`, atTime(x.due, ctx.cfg('debt_owed_due').time), p, { link }));
    if (days < 0) { const w = Math.floor((-days - 1) / 7); out.push(ev('debt_over', `dv:${x.id}:${w}`, atTime(Core.addDays(x.due, 1 + 7 * w), ctx.cfg('debt_over').time), p, { link })); }
  });
  return out;
}

// ---------- gold ----------
function gold(ctx) {
  const { d, today } = ctx, out = [], link = { view: 'gold' }, act = { kind: 'gold' };
  const stale = Core.goldPriceStale(d, today);
  if (stale) out.push(ev('gold_stale', `gst:${stale.date}:${Math.floor(stale.days / 30)}`, atTime(today, ctx.cfg('gold_stale').time), { date: stale.date, days: stale.days }, { link, act }));
  const pr = Core.goldOf(d).prices;
  if (pr.length >= 2) {
    const last = pr[pr.length - 1], prev = pr[pr.length - 2];
    if (last.date >= Core.addDays(today, -3)) {
      const t1 = Core.goldTotals(d, last.date).value, t0 = Core.goldTotals(d, prev.date).value;
      if (t0 > 0) { const pct = ((t1 - t0) / t0) * 100; if (Math.abs(pct) >= (ctx.cfg('gold_change').pct || 5)) out.push(ev('gold_change', `gch:${last.date}`, 0, { pct: Math.round(pct * 10) / 10, amt: Math.abs(Core.round2(t1 - t0)) }, { link })); }
    }
  }
  const zd = ctx.g.zakatDate;
  if (/^\d\d-\d\d$/.test(zd || '')) {
    const date = `${today.slice(0, 4)}-${zd}`;
    if (/^\d{4}-\d\d-\d\d$/.test(date) && Core.parseDate(date) && today >= date && Core.daysBetween(date, today) <= 30) out.push(ev('zakat', `zk:${date}`, atTime(date, ctx.cfg('zakat').time), {}, { link }));
  }
  return out;
}

// ---------- habits & summaries ----------
function habits(ctx) {
  const { d, today, now } = ctx, out = [], ym = today.slice(0, 7);
  const dl = ctx.cfg('daily_log');
  if (now >= atTime(today, dl.time) && !d.transactions.some((t) => t.date === today && t.type !== 'transfer')) out.push(ev('daily_log', `dl:${today}`, atTime(today, dl.time), {}, { link: { view: 'transactions' }, act: { kind: 'add' } }));
  const dow = Core.parseDate(today).getDay(), sun = dow === 0 ? today : dow === 1 ? Core.addDays(today, -1) : null;
  if (sun) {
    const from = Core.addDays(sun, -6), by = {}; let spent = 0;
    d.transactions.forEach((t) => { if (t.type === 'expense' && t.date >= from && t.date <= sun) { spent += t.amount; by[t.categoryId] = (by[t.categoryId] || 0) + t.amount; } });
    const top = Object.keys(by).sort((a, b) => by[b] - by[a])[0];
    out.push(ev('weekly', `wk:${sun}`, atTime(sun, ctx.cfg('weekly').time), { spent: Core.round2(spent), top: top ? catName(d, top) : '-', over: Core.budgetStatus(d, ym).filter((b) => b.level === 'over').length }, { link: { view: 'reports' } }));
  }
  if (Number(today.slice(8)) <= 2) {
    const pm = Core.addMonths(ym, -1), st = Core.monthStats(d, pm);
    out.push(ev('monthly', `mo:${pm}`, atTime(ym + '-01', ctx.cfg('monthly').time), { spent: st.expense, amt: Math.max(0, Core.round2(st.income - st.expense)) }, { link: { view: 'reports' } }));
  }
  const exp = d.transactions.filter((t) => t.type === 'expense' && t.date <= today).map((t) => t.date).sort();
  if (exp.length) {
    const last = exp[exp.length - 1], n = Core.daysBetween(last, today) - 1, th = [30, 14, 7].find((x) => n >= x);
    if (th) out.push(ev('streak', `st:${last}:${th}`, atTime(today, '09:00'), { n: th }, { link: { view: 'dashboard' }, seed: true }));
  }
  return out;
}

// ---------- data ----------
function cloud(ctx) {
  const e = ctx.ext || {}, days = ctx.cfg('cloud_old').days || 7; if (!e.cloudOn) return [];
  if (e.cloudOk === false) return [ev('cloud_old', 'co:ok:' + ctx.today.slice(0, 7), 0, { days: e.cloudAgeDays == null ? days : e.cloudAgeDays }, { link: { view: 'settings' } })];
  if (e.cloudAgeDays != null && e.cloudAgeDays > days) return [ev('cloud_old', 'co:' + Math.floor(e.cloudAgeDays / days), 0, { days: e.cloudAgeDays }, { link: { view: 'settings' } })];
  return [];
}
function more(ctx) {
  const { d, today } = ctx, m = d.mods || {}, out = [], at = (day, type) => atTime(day, ctx.cfg(type).time);
  const ck = m.check; if (ck && ck.found > 0 && ck.last && ck.last.slice(0, 7) === today.slice(0, 7)) out.push(ev('check_found', 'ck:' + ck.last, at(today, 'check_found'), { n: ck.found }, { link: { view: 'settings' } }));
  const M = require('../modules/more.js');
  ((m.children && m.children.list) || []).forEach((c) => {
    if (c.back) { const dt = M.nextRentree(today), n = ctx.cfg('child_back').days || 14, left = Core.daysBetween(today, dt); if (left >= 0 && left <= n) out.push(ev('child_back', 'kb:' + c.id + ':' + dt, at(today, 'child_back'), { name: c.name, date: dt }, { link: { view: 'children' } })); }
    if (c.bday && c.birth) { const dt = M.nextBirthday(c.birth, today), n = ctx.cfg('child_bday').days || 3, left = Core.daysBetween(today, dt); if (left >= 0 && left <= n) out.push(ev('child_bday', 'kd:' + c.id + ':' + dt, at(today, 'child_bday'), { name: c.name, date: dt }, { link: { view: 'children' } })); }
  });
  return out;
}
function backups(ctx) {
  const e = ctx.ext || {}, days = ctx.cfg('backup_old').days || 7;
  if (e.backupAgeDays != null && e.backupAgeDays > days) return [ev('backup_old', `bo:${Math.floor(e.backupAgeDays / days)}:${e.backupLast || 0}`, 0, { days: e.backupAgeDays }, { link: { view: 'settings' } })];
  if (e.backupAgeDays == null && ctx.d.transactions.length >= 20) return [ev('backup_old', 'bo:never', 0, { days: days }, { link: { view: 'settings' } })];
  return [];
}

// ---------- factures: warranties ending, bills much higher than usual ----------
function docs(ctx) {
  const { d, today } = ctx, out = [], iv = (d.invoices && d.invoices.items) || [], wc = ctx.cfg('warranty_end');
  iv.forEach((it) => {
    const name = it.merchant || '', link = { view: 'invoices' };
    if (it.warranty && it.warranty.end) {
      const days = Core.daysBetween(today, it.warranty.end);
      if (days >= 0 && days <= (wc.days || 30)) out.push(ev('warranty_end', `war:${it.id}:${it.warranty.end}`, atTime(Core.addDays(it.warranty.end, -(wc.days || 30)), wc.time), { name, date: it.warranty.end, days }, { link }));
    }
    if (it.alert && it.type === 'bill' && it.addedAt && ctx.now - it.addedAt < 3 * 86400000) out.push(ev('bill_high', `bhi:${it.id}`, it.addedAt, { name, pct: it.alert.pct, amt: it.alert.avg }, { link }));
  });
  return out;
}

/** Life modules (health, car, documents, Ramadan, projects, loans, investments, challenges, review, year, prices).
 *  Privacy: document numbers and claim amounts are never put into the parameters. */
function life(ctx) {
  const { d, today } = ctx, m = d.mods; if (!m) return [];
  const L = require('../modules/logic.js'), out = [], ym = today.slice(0, 7), dd = (a, b) => Core.daysBetween(a, b);
  const at = (day, type) => atTime(day, ctx.cfg(type).time);
  // health
  const hc = (m.health && m.health.cfg) || {};
  L.healthDue((m.health && m.health.claims) || [], today, hc).forEach((x) => {
    const c = m.health.claims.find((y) => y.id === x.id), link = { view: 'health' };
    out.push(ev(x.kind === 'send' ? 'health_send' : 'health_wait', `hl:${x.kind}:${x.id}:${Math.floor(x.age / 30)}`, at(today, x.kind === 'send' ? 'health_send' : 'health_wait'), { name: c.desc || c.org, days: x.age }, { link }));
  });
  // car
  const car = m.car || { vehicles: [], rem: [], fuel: [] };
  (car.rem || []).forEach((r) => {
    const odo = Math.max(0, ...(car.fuel || []).filter((f) => f.vid === r.vid).map((f) => f.odo), ...(car.maint || []).filter((f) => f.vid === r.vid).map((f) => f.km));
    const v = L.carDue(r, today, odo || null); if (!v.due) return;
    const when = v.by === 'km' ? (v.left <= 0 ? 'now' : v.left + ' km') : (v.left < 0 ? Math.abs(v.left) + ' d ago' : v.left + ' d');
    out.push(ev('car_due', `car:${r.id}:${r.date || r.lastDate || r.lastKm}:${v.by}:${v.left <= 0 ? 0 : Math.ceil(v.left / 7)}`, at(today, 'car_due'), { name: r.kind, when }, { link: { view: 'car' } }));
  });
  // documents: only name/type + date, never the number
  (m.docs || []).forEach((x) => {
    if (!x.expiry) return;
    const left = dd(today, x.expiry), leads = (x.lead && x.lead.length ? x.lead : [90, 30, 7]).slice().sort((a, b) => a - b), hit = leads.find((n) => left <= n);
    if (hit != null && left >= -30) out.push(ev('doc_exp', `doc:${x.id}:${x.expiry}:${hit}`, at(today, 'doc_exp'), { name: x.name || x.type, date: x.expiry, days: left }, { link: { view: 'docs' } }));
  });
  // Ramadan
  const ra = L.ramadanNext(today), rs = (m.ramadan && m.ramadan.start) || ra.start, rl = dd(today, rs);
  if (rl >= 0 && rl <= 30) out.push(ev('ramadan_soon', `ram:${rs}`, at(today, 'ramadan_soon'), { date: rs }, { link: { view: 'ramadan' } }));
  // projects
  (m.projects || []).forEach((p) => { if (p.done) return; (p.lines || []).forEach((l) => {
    if (!l.deadline || l.paid) return; const n = ctx.cfg('proj_due').days || 3, left = dd(today, l.deadline);
    if (left >= 0 && left <= n) out.push(ev('proj_due', `pj:${p.id}:${l.id}:${l.deadline}`, atTime(Core.addDays(l.deadline, -n), ctx.cfg('proj_due').time), { name: p.name, line: l.name, date: l.deadline }, { link: { view: 'projects' } }));
  }); });
  // loans: monthly date of the start day
  (m.loans || []).forEach((l) => {
    if (!l.start) return; const n = ctx.cfg('loan_pay').days || 3; let nxt = l.start, i = 0;
    while (nxt < today && i < 1300) { i++; nxt = L.addMonthsDate(l.start, i); }
    const left = dd(today, nxt); if (i <= l.months && left >= 0 && left <= n) out.push(ev('loan_pay', `ln:${l.id}:${nxt}`, atTime(Core.addDays(nxt, -n), ctx.cfg('loan_pay').time), { name: l.lender, date: nxt }, { link: { view: 'loans' } }));
  });
  // investments: stale price
  ((m.invest && m.invest.holdings) || []).forEach((h) => {
    if (h.type === 'property' && !h.include) return;
    if (L.priceStale(h, today, 30)) { const s = L.holdingStats(h); out.push(ev('inv_stale', `ist:${h.id}:${Math.floor(dd(s.priceDate, today) / 30)}`, at(today, 'inv_stale'), { name: h.name, days: dd(s.priceDate, today) }, { link: { view: 'invest' } })); }
  });
  // challenges (week 1..52 style)
  (m.chal || []).forEach((c) => {
    if (c.done || !c.start || c.start > today || (c.kind !== 'weeks52' && c.kind !== 'custom')) return;
    const w = Math.floor(dd(c.start, today) / 7) + 1;
    if (w <= 52 && !(c.weeksDone || []).includes(w) && L.days(c.start, today) % 7 === 0) out.push(ev('chal_week', `ch:${c.id}:${w}`, at(today, 'chal_week'), { name: c.name, week: w }, { link: { view: 'chal' } }));
  });
  // monthly review on the 1st, year in review on 1 January
  if (today.slice(8) === '01' || (m.review || []).length) {
    const pm = L.addYm ? L.addYm(ym, -1) : ym;
    if (today.slice(8) === '01' && !(m.review || []).some((r) => r.ym === pm && r.done)) out.push(ev('review_due', `rv:${pm}`, at(today, 'review_due'), { month: pm }, { link: { view: 'review' } }));
  }
  if (today.slice(5) === '01-01') out.push(ev('year_ready', `yr:${Number(today.slice(0, 4)) - 1}`, at(today, 'year_ready'), { year: Number(today.slice(0, 4)) - 1 }, { link: { view: 'year' } }));
  // prices that rose (watched products only, newest observation vs the 3-month-old one)
  const pr = m.prices;
  if (pr && pr.notify !== false) (pr.products || []).filter((p) => p.watch).forEach((p) => {
    const st = L.priceStats(pr.obs.filter((o) => o.pid === p.id), today);
    if (st && st.ch3 != null && st.ch3 >= (pr.pct || 10) && dd(st.lastDate, today) <= 7) out.push(ev('price_up', `pu:${p.id}:${st.lastDate}`, at(today, 'price_up'), { name: p.name, pct: st.ch3 }, { link: { view: 'prices' } }));
  });
  return out;
}

const RULES = [
  { id: 'docs', dateBased: false, run: docs }, { id: 'life', dateBased: true, run: life }, { id: 'cloud', dateBased: false, run: cloud }, { id: 'more', dateBased: true, run: more },
  { id: 'bills', dateBased: true, run: bills }, { id: 'salary', dateBased: true, run: salary }, { id: 'budgets', run: budgets },
  { id: 'balances', run: balances }, { id: 'unusual', run: unusual }, { id: 'goals', dateBased: true, run: goals }, { id: 'debts', dateBased: true, run: debts },
  { id: 'gold', dateBased: true, run: gold }, { id: 'habits', run: habits }, { id: 'backups', run: backups },
];
const register = (rule) => { if (rule && typeof rule.run === 'function') RULES.push(rule); };

/** Every event valid now. A broken rule must never stop the others. */
function run(ctx, only) {
  const out = [];
  RULES.forEach((r) => { if (only && !r[only]) return; try { out.push(...r.run(ctx)); } catch (_) { /* skip this rule */ } });
  return out.filter((e) => ctx.cfg(e.type).on);
}
module.exports = { RULES, register, run, atTime, localDay, payDate, hhmm };
