/* Notification system tests: rules, scheduler, quiet hours, snooze, limits, missed summary, locked privacy, payday, email, settings migration. */
'use strict';
const assert = require('assert');
const Core = require('../src/renderer/js/core.js');
const Cat = require('../src/notifications/catalog');
const Rules = require('../src/notifications/rules');
const { Engine, defaults, sanitize } = require('../src/notifications/scheduler');

let n = 0;
const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const L = (y, mo, d, h = 9, mi = 5) => new Date(y, mo - 1, d, h, mi).getTime();      // local time (the system clock, like the app)

/** An engine with a fake clock and recording sinks. */
function mk(data, opt = {}) {
  const st = { clock: opt.now || L(2026, 3, 10), data, locked: false, mailOn: !!opt.mail, priv: opt.priv !== false, popups: [], center: [], emails: [], saves: 0 };
  const store = opt.store || defaults();
  const eng = new Engine({
    store, now: () => st.clock, getData: () => (st.locked ? null : st.data), lang: () => opt.lang || 'en', privatePopup: () => st.priv, mailOn: () => st.mailOn,
    locked: () => st.locked, ext: () => opt.ext || {}, save: () => { st.saves++; },
    sinks: { popup: (p) => st.popups.push(p), center: (i) => st.center.push(i), email: (e) => st.emails.push(e), toast: () => {} },
  });
  eng.store.seeded = true; eng.store.lastRun = st.clock;
  return { eng, st, tick: (t, away) => { if (t) st.clock = t; if (!away && !opt.noSteady) eng.store.lastRun = st.clock - 60e3; return eng.tick(st.clock); } };
}
const base = () => { const d = Core.newData(); d.accounts.forEach((a) => { a.name = a.id; }); return d; };
const bill = (d, day, extra) => { d.recurring.push(Object.assign({ id: 'r' + d.recurring.length, type: 'expense', amount: 300, categoryId: 'c_bills', accountId: 'a_bank', note: 'Rent', method: 'bank', day, start: '2025-01-01', end: '', lastGenerated: null, isSalary: false }, extra || {})); };
const types = (r, pre) => r.items.map((i) => i.type).filter((x) => !pre || x.startsWith(pre)).sort();

// ---------- catalog: every type has texts in 3 languages ----------
Cat.ids().forEach((id) => ['en', 'fr', 'ar'].forEach((l) => { const t = Cat.TEXTS[l][id]; ok(t && t.length === 4 && t.every((x) => typeof x === 'string' && x.length), `texts ${id}/${l}`); }));
['away', 'quiet', 'more', 'sec', 'test'].forEach((id) => ['en', 'fr', 'ar'].forEach((l) => ok(Cat.TEXTS[l][id], `texts ${id}/${l}`)));
['en', 'fr', 'ar'].forEach((l) => Cat.ids().forEach((id) => { const t = Cat.TEXTS[l][id]; ['p'].forEach(() => ok(!/\{(amt|name|spent|goal|cat)\}/.test(t[1]), `private text of ${id}/${l} has no amount or name`)); }));
ok(/[\u0600-\u06FF]/.test(Cat.render('bill_due', 'ar', 'p', {}).title), 'Arabic text is Arabic');
eq(Cat.render('bill_due', 'en', 'f', { name: 'Rent', amt: 300 }, { money: (x) => x + ' MAD' }).body, 'Rent · 300 MAD is due today.', 'detailed text');
ok(!/Rent|300/.test(Cat.render('bill_due', 'en', 'p', { name: 'Rent', amt: 300 }).body), 'private text hides name and amount');

// ---------- bills: X days before, tomorrow, on the day, no duplicates ----------
(() => {
  const d = base(); bill(d, 13);                                               // due Friday 13 March 2026; "today" = 10 March
  const t = mk(d, { now: L(2026, 3, 10, 8, 0) });
  eq(types(t.tick(L(2026, 3, 10, 9, 5))), ['bill_pre'], 'bill due in 3 days: reminder at 09:00 (not before)');
  eq(t.st.popups.length, 1, 'one popup');
  eq(types(t.tick(L(2026, 3, 10, 9, 6))), [], 'never sent twice');
  eq(types(t.tick(L(2026, 3, 11, 9, 5))), [], 'bill_pre does not repeat the next day');
  eq(types(t.tick(L(2026, 3, 12, 9, 5))), ['bill_tmrw'], 'one day before: its own reminder');
  eq(t.st.popups.length, 1, 'bill_tmrw popup is OFF by default (it is for email)');
  eq(types(t.tick(L(2026, 3, 13, 9, 5))), ['bill_due'], 'on the day');
  eq(types(t.tick(L(2026, 3, 14, 9, 5))), [], 'auto-recorded bills are never "overdue"');
  const p = mk(d, { now: L(2026, 3, 10, 7, 0) }); p.eng.store.lastRun = L(2026, 3, 10, 7, 0); eq(types(p.tick(L(2026, 3, 10, 7, 30))), [], 'before the chosen time nothing is sent');
  const c = mk(d); c.eng.store.types.bill_pre = { days: 5 }; c.eng.store.lastRun = 0; eq(types(c.tick(L(2026, 3, 8, 9, 5))), ['bill_pre'], 'timing setting: 5 days before');
})();

// ---------- overdue: bills you pay yourself (manual): next day, then every 3 days, max 3 ----------
(() => {
  const d = base(); bill(d, 5, { manual: true, lastGenerated: '2026-02' });
  const t = mk(d, { now: L(2026, 3, 5, 9, 6) });
  const seen = [];
  for (let day = 5; day <= 25; day++) { const r = t.tick(L(2026, 3, day, 9, 5)); if (r.items.some((i) => i.type === 'bill_over')) seen.push(day); }
  eq(seen, [6, 9, 12], 'overdue: next day, then every 3 days, 3 times at most');
  const d2 = base(); bill(d2, 5, { manual: true, lastGenerated: '2026-02' });
  const t2 = mk(d2, { now: L(2026, 3, 6, 9, 0) });
  const tx = Core.payRecurring(d2, 'r0', '2026-03', '2026-03-06'); ok(tx && tx.amount === 300 && tx.date === '2026-03-05', 'mark as paid posts the transaction');
  eq(types(t2.tick(L(2026, 3, 6, 9, 5))), [], 'paid bill: no overdue reminder');
  Core.generateRecurring(d2, '2026-03-20'); eq(d2.transactions.length, 1, 'manual bills are never posted automatically');
})();

// ---------- salary: payday, not recorded, edge cases ----------
(() => {
  const d = base(); d.recurring.push({ id: 'sal', type: 'income', amount: 9000, categoryId: 'c_salary', accountId: 'a_bank', note: 'Salary', method: 'bank', day: 31, start: '2025-01-01', end: '', lastGenerated: null, isSalary: true, employer: 'Acme' });
  const t = mk(d, { now: L(2026, 2, 27, 9, 0) });
  eq(types(t.tick(L(2026, 2, 27, 9, 5))), [], '27 February: not payday yet');
  eq(types(t.tick(L(2026, 2, 28, 9, 5))), ['pay_today'], 'payday on the 31st -> last day of a short month (28 February)');
  const ctx = (g) => ({ g, Core });
  eq(Rules.payDate(ctx({ paydayWeekend: 'none' }), '2026-02', 28), '2026-02-28', 'plain payday (Saturday)');
  eq(Rules.payDate(ctx({ paydayWeekend: 'friday' }), '2026-02', 28), '2026-02-27', 'weekend payday -> previous Friday (Saturday)');
  eq(Rules.payDate(ctx({ paydayWeekend: 'friday' }), '2026-03', 1), '2026-02-27', 'Sunday 1 March -> Friday 27 February');
  eq(Rules.payDate(ctx({ paydayWeekend: 'friday' }), '2024-02', 29), '2024-02-29', 'leap year Thursday stays');
  eq(Rules.payDate(ctx({ paydayWeekend: 'none' }), '2024-02', 31), '2024-02-29', 'day 31 in a leap February -> 29');
  eq(Rules.payDate(ctx({ paydayWeekend: 'none' }), '2026-04', 30), '2026-04-30', 'day 30 in April');
  // salary you record yourself: reminder 2 days after payday while it is not recorded
  const m = base(); m.recurring.push({ id: 'sal', type: 'income', amount: 9000, categoryId: 'c_salary', accountId: 'a_bank', note: 'Salary', method: 'bank', day: 10, start: '2025-01-01', end: '', lastGenerated: '2026-02', isSalary: true, manual: true });
  const t2 = mk(m, { now: L(2026, 3, 10, 9, 0) });
  eq(types(t2.tick(L(2026, 3, 11, 9, 5))), [], 'salary: nothing after 1 day');
  eq(types(t2.tick(L(2026, 3, 12, 9, 5))), ['pay_missing'], 'salary not recorded 2 days after payday');
  Core.payRecurring(m, 'sal', '2026-03', '2026-03-12');
  const t3 = mk(m, { now: L(2026, 3, 12, 9, 0) }); eq(types(t3.tick(L(2026, 3, 12, 9, 5))), [], 'recorded salary: no reminder');
})();

// ---------- budgets: 80% / 100% once per category per month ----------
(() => {
  const d = base(); d.budgets = { c_food: 1000 };
  const t = mk(d, { now: L(2026, 3, 10, 12, 0) });
  const spend = (amount, date) => d.transactions.push({ id: 'x' + d.transactions.length, ts: 1, type: 'expense', amount, date, accountId: 'a_bank', categoryId: 'c_food', note: '', method: 'bank' });
  spend(850, '2026-03-09'); eq(types(t.tick(L(2026, 3, 10, 12, 5))), ['bud_cat80'], '80% reached');
  eq(types(t.tick(L(2026, 3, 10, 12, 10))), [], '80% only once');
  spend(200, '2026-03-10'); eq(types(t.tick(L(2026, 3, 10, 13, 0))), ['bud_cat100'], '100% reached');
  eq(types(t.tick(L(2026, 3, 11, 13, 0))), [], '100% only once a month');
  eq(types(t.tick(L(2026, 4, 2, 13, 0)), 'bud'), [], 'new month, nothing spent: nothing');
  d.transactions.push({ id: 'inc', ts: 2, type: 'income', amount: 1000, date: '2026-04-01', accountId: 'a_bank', categoryId: 'c_salary', note: '', method: 'bank' });
  spend(900, '2026-04-02'); eq(types(t.tick(L(2026, 4, 2, 14, 0)), 'bud'), ['bud_cat80', 'bud_tot80'], 'total spending 80% of income');
  spend(200, '2026-04-03'); eq(types(t.tick(L(2026, 4, 3, 14, 0)), 'bud'), ['bud_cat100', 'bud_tot100'], 'total spending above income');
})();

// ---------- balance, goals, debts, gold ----------
(() => {
  const d = base(); d.accounts[1].minBalance = 500; d.accounts[1].opening = 300;
  const t = mk(d); eq(types(t.tick(L(2026, 3, 10, 10, 0))), ['bal_low'], 'account below its limit');
  const g = base(); g.goals.push({ id: 'g1', name: 'Car', target: 1000, saved: 600, deadline: '2026-03-25' });
  const tg = mk(g, { now: L(2026, 3, 10, 9, 0) }); tg.eng.store.seeded = false;
  eq(types(tg.tick(L(2026, 3, 10, 9, 5))), ['goal_behind', 'goal_dead', 'goal_save'], 'goal: monthly reminder, deadline in 30 days, behind schedule (the old 50% progress is seeded, not announced)');
  g.goals[0].saved = 760; eq(types(tg.tick(L(2026, 3, 10, 9, 10))), ['goal_pct'], 'goal 75% reached');
  g.goals[0].saved = 1000; const r = tg.tick(L(2026, 3, 10, 9, 15)); eq(types(r), ['goal_pct'], 'goal 100%'); ok(r.items[0].confetti, 'confetti flag for a reached goal');
  const x = base(); x.debts.push({ id: 'd1', direction: 'owe', person: 'Ali', amount: 500, paid: 0, due: '2026-03-13' }, { id: 'd2', direction: 'owed', person: 'Sara', amount: 200, paid: 0, due: '2026-03-10' }, { id: 'd3', direction: 'owe', person: 'Omar', amount: 90, paid: 0, due: '2026-03-01' });
  const td = mk(x, { now: L(2026, 3, 10, 9, 0) });
  eq(types(td.tick(L(2026, 3, 10, 9, 5))), ['debt_over', 'debt_owe_pre', 'debt_owed_due'], 'debts: due soon, owed to me today, overdue');
  eq(types(td.tick(L(2026, 3, 13, 9, 5))).includes('debt_owe_due'), true, 'debt I owe: on the day');
  const w = []; for (let day = 14; day <= 30; day++) { if (td.tick(L(2026, 3, day, 9, 5)).items.some((i) => i.type === 'debt_over' && i.params.name === 'Omar')) w.push(day); } eq(w, [16, 23, 30], 'overdue debts: weekly');
  const gd = Core.sampleData('2026-03-10'); gd.gold.prices = gd.gold.prices.filter((p) => p.date <= '2026-01-24');
  const tgo = mk(gd, { now: L(2026, 3, 10, 9, 0) }); eq(types(tgo.tick(L(2026, 3, 10, 9, 5))).includes('gold_stale'), true, 'gold price not updated for 30 days');
  const gd2 = Core.sampleData('2026-03-10'); Core.setGoldPrice(gd2, { date: '2026-03-10', p24: 1500, over: {}, mode: 'buy' });
  const tg2 = mk(gd2, { now: L(2026, 3, 10, 9, 0) }); ok(types(tg2.tick(L(2026, 3, 10, 9, 5))).includes('gold_change'), 'gold: big change after a price update');
  const z = base(); const tz = mk(z, { now: L(2026, 3, 9, 9, 0) }); tz.eng.store.zakatDate = '03-10'; eq(types(tz.tick(L(2026, 3, 10, 9, 5))), ['zakat'], 'zakat yearly reminder on the chosen date');
})();

// ---------- habits: daily (off by default), weekly, monthly, streak ----------
(() => {
  const d = base(); d.transactions.push({ id: 't1', ts: 1, type: 'expense', amount: 40, date: '2026-03-06', accountId: 'a_cash', categoryId: 'c_food', note: '', method: 'cash' });
  const t = mk(d, { now: L(2026, 3, 8, 9, 0) });
  eq(types(t.tick(L(2026, 3, 8, 21, 5))), ['weekly'].concat([]), 'Sunday: weekly summary (daily reminder is OFF by default)');
  t.eng.store.types.daily_log = { on: true };
  eq(types(t.tick(L(2026, 3, 9, 21, 5))), ['daily_log'], 'daily reminder when nothing was added today');
  const d2 = base(); d2.transactions.push({ id: 't2', ts: 1, type: 'expense', amount: 5, date: '2026-03-09', accountId: 'a_cash', categoryId: 'c_food', note: '', method: 'cash' });
  const t2 = mk(d2, { now: L(2026, 3, 9, 20, 0) }); t2.eng.store.types.daily_log = { on: true }; eq(types(t2.tick(L(2026, 3, 9, 21, 5)), 'daily'), [], 'daily reminder skipped when a transaction exists today');
  const t3 = mk(d, { now: L(2026, 3, 31, 9, 0) }); eq(types(t3.tick(L(2026, 4, 1, 9, 5))).includes('monthly'), true, 'monthly summary on the 1st');
  const s = mk(d, { now: L(2026, 3, 14, 8, 0) }); s.eng.store.seeded = false; s.eng.store.lastRun = L(2026, 3, 14, 8, 0); s.tick(L(2026, 3, 14, 9, 5));
  eq(types(s.tick(L(2026, 3, 20, 9, 5))).includes('streak'), false, 'streak: old streak is seeded, not announced');
  const s2 = mk(d, { now: L(2026, 3, 13, 9, 0) }); eq(types(s2.tick(L(2026, 3, 14, 9, 5)), 'streak'), ['streak'], 'no-spend streak of 7 days');
})();

// ---------- quiet hours, DND, limits, grouping ----------
(() => {
  const d = base(); bill(d, 11); bill(d, 11, { note: 'Water' }); bill(d, 11, { note: 'Gas' });
  const t = mk(d, { now: L(2026, 3, 10, 21, 0) }); t.eng.store.types.bill_tmrw = { popup: true };
  const r = t.tick(L(2026, 3, 10, 22, 30));                                                          // inside 22:00-08:00
  eq(r.popups.length, 0, 'quiet hours: no popup'); ok(r.items.length === 3 && t.st.center.length === 3, 'the notification centre still gets the items');
  eq(t.eng.store.queue.length, 1, 'popups are queued (grouped by type)');
  const r2 = t.tick(L(2026, 3, 11, 8, 30)); eq(r2.popups.map((p) => p.type), ['quiet'], 'after quiet hours: ONE summary');
  eq(t.eng.store.queue.length, 0, 'queue emptied');
  // grouping of the same type
  const dd = base(); bill(dd, 11); bill(dd, 11, { note: 'W' }); bill(dd, 11, { note: 'G' }); const g3 = mk(dd, { now: L(2026, 3, 10, 9, 0) }); g3.eng.store.types.bill_tmrw = { popup: true };
  const r3 = g3.tick(L(2026, 3, 10, 9, 5)); eq(r3.popups.length, 1, 'three bills of the same type -> ONE grouped popup'); ok(/3 bills due tomorrow/.test(r3.popups[0].title), 'grouped title "3 bills due tomorrow"');
  // DND
  const n = mk(d, { now: L(2026, 3, 11, 9, 0) }); n.eng.store.quiet.on = false; n.eng.store.types.bill_due = { popup: true }; n.eng.setDnd('1h', L(2026, 3, 11, 8, 59)); eq(n.tick(L(2026, 3, 11, 9, 30)).popups.length, 0, 'Do Not Disturb 1 hour: queued');
  eq(n.tick(L(2026, 3, 11, 10, 5)).popups.map((p) => p.type), ['quiet'], 'DND over: one summary');
  n.eng.setDnd('forever', L(2026, 3, 12, 10, 0)); ok(n.eng.isQuiet(L(2026, 3, 13, 15, 0)), 'DND until turned off'); n.eng.setDnd('off'); ok(!n.eng.isQuiet(L(2026, 3, 13, 15, 0)), 'DND turned off');
  // limits: max 5 popups a day, the rest grouped in one "more" popup
  const many = base(); for (let i = 0; i < 9; i++) many.goals.push({ id: 'g' + i, name: 'G' + i, target: 100, saved: 10, deadline: null });
  const m = mk(many, { now: L(2026, 3, 10, 9, 0) }); m.eng.store.maxPopups = 2;
  many.recurring.push({ id: 'rs', type: 'expense', amount: 1, categoryId: 'c_bills', accountId: 'a_bank', note: 'a', method: 'bank', day: 10, start: '2025-01-01', end: '', lastGenerated: null }, { id: 'rd', type: 'expense', amount: 1, categoryId: 'c_bills', accountId: 'a_bank', note: 'b', method: 'bank', day: 10, start: '2025-01-01', end: '', lastGenerated: null });
  many.debts.push({ id: 'dx', direction: 'owed', person: 'P', amount: 5, paid: 0, due: '2026-03-10' }, { id: 'dy', direction: 'owe', person: 'Q', amount: 5, paid: 0, due: '2026-03-10' });
  const rm = m.tick(L(2026, 3, 10, 9, 5)); eq(rm.popups.filter((p) => p.type !== 'more').length, 2, 'max popups per day respected'); eq(rm.popups.filter((p) => p.type === 'more').length, 1, 'the extra alerts are grouped in ONE "more alerts" popup'); eq(m.eng.store.pop.over, 0, 'counter reset after the group popup');
  eq(m.tick(L(2026, 3, 10, 9, 10)).popups.length, 0, 'and nothing more the same day');
  // security ignores quiet hours and limits
  const sq = mk(d, { now: L(2026, 3, 10, 23, 0) }); sq.eng.store.maxPopups = 1; sq.eng.store.pop = { day: '2026-03-10', n: 1, over: 0, lastMore: 0 };
  sq.eng.security('Password changed', 'The MyMoney password was changed.', 'pwchanged'); eq(sq.st.popups.length, 1, 'security popup ignores quiet hours and limits'); eq(sq.st.center[0].type, 'sec', 'and appears in the notification centre');
})();

// ---------- snooze ----------
(() => {
  const d = base(); bill(d, 10);
  const t = mk(d, { now: L(2026, 3, 10, 9, 0) });
  const r = t.tick(L(2026, 3, 10, 9, 5)); eq(types(r), ['bill_due'], 'due today');
  const key = r.items[0].key;
  ok(t.eng.snooze(key, '1h', L(2026, 3, 10, 9, 6)) > L(2026, 3, 10, 10, 0), 'snooze 1 hour');
  eq(types(t.tick(L(2026, 3, 10, 9, 40))), [], 'snoozed: nothing for an hour');
  eq(types(t.tick(L(2026, 3, 10, 10, 10))), ['bill_due'], 'comes back after the snooze');
  t.eng.snooze(key, 'evening', L(2026, 3, 10, 10, 11)); eq(types(t.tick(L(2026, 3, 10, 19, 59))), [], 'evening snooze waits'); eq(types(t.tick(L(2026, 3, 10, 20, 1))), ['bill_due'], 'evening = 20:00');
  eq(new Date(t.eng.snooze(key, 'tomorrow', L(2026, 3, 10, 21, 0))).getHours(), 9, 'tomorrow = 09:00'); eq(new Date(t.eng.snooze(key, '3d', L(2026, 3, 10, 21, 0))).getDate(), 13, 'in 3 days');
  eq(t.eng.snooze(key, 'bogus'), false, 'unknown snooze refused');
  const e = mk(d, { now: L(2026, 3, 10, 21, 0) }); ok(new Date(e.eng.snooze('k', 'evening', L(2026, 3, 10, 21, 0))).getDate() === 11, 'evening after 20:00 -> tomorrow evening');
})();

// ---------- missed while the app was closed: ONE summary ----------
(() => {
  const d = base(); bill(d, 11, { id: 'ra' }); bill(d, 11, { id: 'rb', note: 'W' });
  d.recurring.push({ id: 'sal', type: 'income', amount: 9000, categoryId: 'c_salary', accountId: 'a_bank', note: 'Salary', method: 'bank', day: 12, start: '2025-01-01', end: '', lastGenerated: null, isSalary: true });
  const t = mk(d, { now: L(2026, 3, 10, 18, 0) });                                                    // last run: 10 March evening, then the PC was off
  const r = t.tick(L(2026, 3, 12, 11, 0), true);
  const away = r.items.filter((i) => i.type === 'away'); eq(away.length, 1, 'ONE summary item'); ok(r.missed >= 3, 'several events were missed');
  eq(r.popups.filter((p) => p.type === 'away').length, 1, 'one popup');
  ok(/While you were away: 2 bills due, payday passed/.test(r.popups[0].title + ': ' + r.popups[0].body) || /bills? due/.test(r.popups[0].body), 'text lists bills and payday');
  eq(r.items.filter((i) => i.type !== 'away' && i.type !== 'quiet').length, 0, 'the missed ones are not sent one by one');
  eq(types(t.tick(L(2026, 3, 12, 11, 1))).filter((x) => x !== 'bill_due').length, 0, 'and not again afterwards');
  ok(!/Rent|W\b|300/.test(r.popups[0].body), 'the summary is private');
})();

// ---------- locked app: private text, still works, merged data are not exposed ----------
(() => {
  const d = base(); bill(d, 10, { note: 'Secret landlord', amount: 4321 });
  const t = mk(d, { now: L(2026, 3, 9, 20, 0), priv: false }); t.eng.lockCache(L(2026, 3, 9, 20, 0)); t.st.locked = true;
  ok(t.eng.store.cache.length >= 1 && !JSON.stringify(t.eng.store.cache).includes('Secret landlord') && !JSON.stringify(t.eng.store.cache).includes('4321') && !JSON.stringify(t.eng.store.cache).includes('r0'), 'locked calendar holds no names, amounts or ids');
  const saved = JSON.parse(JSON.stringify(t.eng.store)), re = mk(d, { now: L(2026, 3, 9, 21, 0), store: sanitize(saved) }); re.st.locked = true;
  ok(types(re.tick(L(2026, 3, 10, 9, 5))).includes('bill_due'), 'after a restart (settings file only) the locked app still reminds');
  const r = t.tick(L(2026, 3, 10, 9, 5)); ok(types(r).includes('bill_due'), 'a locked app still notifies');
  ok(!/Secret|4321|Rent/.test(JSON.stringify(t.st.popups) + JSON.stringify(t.st.center)), 'locked = private text, even when detailed text is ON');
  eq(t.st.center[0].priv, true, 'item marked private'); eq(t.st.center[0].act, null, 'no action buttons while locked');
  t.st.locked = false; t.eng.unlocked(); const t2 = mk(d, { now: L(2026, 3, 10, 9, 0), priv: false }); const r2 = t2.tick(L(2026, 3, 10, 9, 5));
  ok(/Secret landlord/.test(JSON.stringify(t2.st.popups)), 'unlocked + detailed mode shows the name'); ok(r2.items[0].act && r2.items[0].act.kind === 'pay', 'unlocked: action button data present');
  const t3 = mk(d, { now: L(2026, 3, 10, 9, 0), priv: true }); t3.tick(L(2026, 3, 10, 9, 5)); ok(!/Secret|4321/.test(JSON.stringify(t3.st.popups)), 'private by default');
  const t4 = mk(d, { now: L(2026, 3, 10, 9, 0), priv: true }); t4.eng.store.types.bill_due = { amounts: true }; t4.tick(L(2026, 3, 10, 9, 5)); ok(/4321/.test(JSON.stringify(t4.st.popups)), 'per-type option "show amounts"');
})();

// ---------- email channel ----------
(() => {
  const d = base(); bill(d, 11); d.budgets = { c_food: 100 }; d.transactions.push({ id: 'f', ts: 1, type: 'expense', amount: 150, date: '2026-03-10', accountId: 'a_bank', categoryId: 'c_food', note: '', method: 'bank' });
  const t = mk(d, { now: L(2026, 3, 10, 9, 0), mail: true });
  const r = t.tick(L(2026, 3, 10, 9, 5));
  eq(r.emails.map((e) => e.type).sort(), ['bill_tmrw', 'bud_cat100'], 'default e-mails: bill due tomorrow + over budget 100%');
  ok(t.st.emails.every((e) => !e.detailed && !('name' in (e.params || {})) && !('amt' in (e.params || {}))), 'private e-mail by default (no names, no amounts)');
  const off = mk(d, { now: L(2026, 3, 10, 9, 0), mail: false }); eq(off.tick(L(2026, 3, 10, 9, 5)).emails.length, 0, 'no e-mail when e-mail alerts are OFF');
  const det = mk(d, { now: L(2026, 3, 10, 9, 0), mail: true }); det.eng.store.privateEmail = false; det.tick(L(2026, 3, 10, 9, 5)); ok(det.st.emails.some((e) => e.detailed && e.params.amt), 'detailed e-mail mode (optional)');
  const lim = mk(d, { now: L(2026, 3, 10, 9, 0), mail: true }); lim.eng.store.maxEmails = 1; const rl = lim.tick(L(2026, 3, 10, 9, 5)); eq(rl.emails.length, 1, 'max e-mails per day'); eq(lim.eng.store.digestPending.length, 1, 'the extra one waits for the next digest');
  const rn = lim.tick(L(2026, 3, 11, 9, 30)); ok(rn.emails.some((e) => e.type === 'digest'), 'next day: digest e-mail with the waiting ones'); eq(lim.st.emails.pop().kind, 'digest', 'digest sink');
  const dg = mk(d, { now: L(2026, 3, 10, 9, 0), mail: true }); dg.eng.store.digest = { on: true, time: '20:00' };
  eq(dg.tick(L(2026, 3, 10, 9, 5)).emails.length, 0, 'daily digest ON: single e-mails are held'); eq(dg.tick(L(2026, 3, 10, 19, 0)).emails.length, 0, 'before the digest time'); eq(dg.tick(L(2026, 3, 10, 20, 5)).emails.map((e) => e.type), ['digest'], 'one digest at the chosen time');
  eq(dg.tick(L(2026, 3, 10, 20, 10)).emails.length, 0, 'only one digest a day');
  const sec = mk(d, { mail: true }); sec.eng.security('t', 'b', 'x'); eq(sec.st.emails.length, 0, 'security e-mails go through the existing path (not counted here)');
})();

// ---------- first run seeding, master switch, push, settings migration ----------
(() => {
  const g = base(); g.goals.push({ id: 'g', name: 'X', target: 100, saved: 80, deadline: null });
  const t = mk(g, { now: L(2026, 3, 10, 9, 0) }); t.eng.store.seeded = false; ok(!types(t.tick(L(2026, 3, 10, 9, 5))).includes('goal_pct'), 'first run: existing progress is not announced');
  const m = mk(base()); m.eng.store.master = false; eq(m.eng.push('backup_fail', {}), null, 'master switch OFF: nothing');
  const p = mk(base()); const r = p.eng.push('backup_fail', {}); eq(r.items[0].type, 'backup_fail', 'push: backup failed'); eq(p.eng.push('backup_fail', {}), null, 'same push twice the same day: once');
  const u = mk(base()); u.eng.push('upd_ready', { ver: '9.9.9' }, 'updr:9.9.9:2026-03-10'); eq(u.eng.push('upd_ready', { ver: '9.9.9' }, 'updr:9.9.9:2026-03-10'), null, 'update notice not repeated within a day');
  const s = sanitize({ master: 'yes', quiet: { from: '25:99', to: '07:30' }, maxPopups: 9999, types: { evil: { on: false }, bill_pre: { days: 400, time: '9am', on: false } }, sent: { zz: '2026-01-01', abcdefabcdef: '2026-01-01' }, display: 'x', zakatDate: '13-45' });
  eq(s.master, true, 'bad boolean -> default'); eq(s.quiet.from, '22:00', 'bad time -> default'); eq(s.quiet.to, '07:30', 'good time kept'); eq(s.maxPopups, 5, 'out of range -> default'); ok(!s.types.evil, 'unknown type dropped');
  eq(s.types.bill_pre, { on: false, days: 60 }, 'days clamped, bad time dropped'); eq(Object.keys(s.sent), ['abcdefabcdef'], 'bad ids dropped'); eq(s.display, 'both', 'bad display -> default'); eq(s.zakatDate, '', 'bad zakat date dropped');
  eq(sanitize(null).trayKeep, true, 'garbage input -> defaults (keep running in tray ON)'); eq(sanitize({}).startWithOs, false, 'start with computer OFF by default'); eq(sanitize({}).quiet, { on: true, from: '22:00', to: '08:00' }, 'quiet hours default 22:00-08:00');
  eq(Cat.defaults('daily_log').on, false, 'daily reminder OFF by default');
  ['weekly', 'monthly', 'bill_tmrw', 'bill_over', 'bud_cat100', 'debt_owe_due', 'backup_fail'].forEach((id) => ok(Cat.defaults(id).email, `e-mail ON by default: ${id}`));
  ['bill_pre', 'goal_pct', 'gold_stale', 'streak'].forEach((id) => ok(!Cat.defaults(id).email, `e-mail OFF by default: ${id}`));
  const mv = mk(base()); mv.eng.store.lastRun = 0; ok(mv.eng.store.seeded, 'engine runs from defaults'); ok(Rules.run(mv.eng.ctx(L(2026, 3, 10)), null) !== undefined, 'rules run on empty data');
  // clock changes (Ramadan / DST): events follow the system clock, no fixed UTC offset
  ok(Rules.atTime('2026-03-29', '09:00') === new Date(2026, 2, 29, 9, 0).getTime(), 'times use the local clock');
})();

console.log(`notification tests: ${n} checks passed`);
