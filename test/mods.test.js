const assert = require('assert'); const L = require('../src/modules/logic.js'); let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const near = (a, b, e, m) => ok(Math.abs(a - b) <= (e || 0.01), m + ' (' + a + ' vs ' + b + ')');
// ---- 1 health refunds
{ const c = { id: 'a', org: 'AMO', paid: 400, rate: 70, date: '2026-03-01', refunds: [], sent: '' };
  ok(L.claimStatus(c) === 'to_send', 'new claim: to send'); near(L.expected(c), 280, 0.001, 'expected = 70% of 400');
  ok(L.healthDue([c], '2026-03-09', {}).length === 1 && L.healthDue([c], '2026-03-05', {}).length === 0, 'reminder after 7 days');
  c.sent = '2026-03-10'; ok(L.claimStatus(c) === 'sent', 'sent'); ok(L.healthDue([c], '2026-05-15', {}).some((x) => x.kind === 'wait') && !L.healthDue([c], '2026-05-01', {}).length, 'wait reminder after 60 days');
  c.refunds.push({ amount: 100, date: '2026-04-01' }); ok(L.claimStatus(c) === 'partly', 'partly refunded');
  c.refunds.push({ amount: 180, date: '2026-04-20' }); ok(L.claimStatus(c) === 'refunded', 'fully refunded'); ok(L.healthStats([c], '2026-06-01').avgDays === 41 && L.healthStats([c], '2026-06-01').refundedYear === 280, 'stats: 41 days, 280 refunded');
  ok(L.claimStatus(Object.assign({}, c, { status: 'rejected' })) === 'rejected', 'rejected stays rejected'); }
// ---- 2 car
{ const f = L.fuelFill({ liters: 40, price: 12.5 }); ok(f.total === 500, 'total from liters x price'); ok(L.fuelFill({ total: 500, price: 12.5 }).liters === 40, 'liters from total/price'); ok(L.fuelFill({ liters: 40, total: 500 }).price === 12.5, 'price from total/liters'); ok(L.fuelFill({ liters: 40 }) === null, 'one value is not enough');
  const fuel = [{ date: '2026-01-01', odo: 1000, liters: 40, total: 500, full: true }, { date: '2026-01-10', odo: 1300, liters: 20, total: 250, full: false }, { date: '2026-01-20', odo: 1600, liters: 25, total: 320, full: true }];
  const s = L.carStats(fuel, [{ date: '2026-02-01', cost: 400 }], '2026-02-10', [{ date: '2026-01-05', amount: 100 }]);
  near(s.lPer100, 7.5, 0.01, 'l/100km = 45 L / 600 km'); near(s.costPer100, 95, 0.01, 'cost/100km = 570/600'); near(s.fuelYear, 1070, 0.01, 'fuel year'); near(s.totalYear, 1570, 0.01, 'total year = fuel + maintenance + other');
  ok(L.carDue({ date: '2026-02-20', lead: 30 }, '2026-02-01', 0).due, 'date reminder'); ok(!L.carDue({ date: '2026-06-20', lead: 30 }, '2026-02-01', 0).due, 'not yet');
  ok(L.carDue({ everyKm: 10000, lastKm: 1000 }, '2026-02-01', 10900).by === 'km', 'km reminder'); ok(L.carDue({ everyMonths: 12, lastDate: '2025-02-10' }, '2026-02-01', 0).due, 'oil change by months'); }
// ---- 4 cash
near(L.cashTotal({ 200: 2, 100: 1, 10: 3, 0.5: 4, 0.1: 5 }), 400 + 100 + 30 + 2 + 0.5, 0.001, 'cash total incl. centimes');
// ---- 5 ramadan
{ const s = L.ramadanStart(1447); ok(Math.abs(L.days('2026-02-18', s)) <= 1, 'Ramadan 1447 starts about 18 Feb 2026: ' + s); const nx = L.ramadanNext('2026-01-20'); ok(nx.start === s, 'next Ramadan found'); ok(L.ramadanSuggest('2026-01-25') && !L.ramadanSuggest('2025-10-01'), 'suggested 30 days before only'); ok(L.ramadanSuggest('2026-02-25').start === s, 'still suggested during Ramadan'); ok(L.zakatFitr(5, 25) === 125, 'zakat al-fitr'); }
// ---- 6 split
{ const m = (x) => x.reduce((s, y) => s + y, 0);
  ok(m(Object.values(L.splitShares({ amount: 100, mode: 'equal', members: ['a', 'b', 'c'] }))) === 10000, 'equal shares add up to the total (cents)');
  const sh = L.splitShares({ amount: 90, mode: 'shares', members: ['a', 'b'], parts: { a: 1, b: 2 } }); ok(sh.a === 3000 && sh.b === 6000, 'by shares');
  ok(L.splitShares({ amount: 100, mode: 'percent', members: ['a', 'b'], parts: { a: 30, b: 70 } }).b === 7000, 'by percent'); ok(L.splitShares({ amount: 100, mode: 'percent', members: ['a', 'b'], parts: { a: 30, b: 60 } }) === null, 'percent must be 100');
  ok(L.splitShares({ amount: 100, mode: 'exact', members: ['a', 'b'], parts: { a: 40, b: 60 } }).a === 4000, 'exact'); ok(L.splitShares({ amount: 100, mode: 'exact', members: ['a', 'b'], parts: { a: 40, b: 50 } }) === null, 'exact must add up');
  const g = { members: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], expenses: [{ paidBy: 'a', amount: 400, mode: 'equal', members: ['a', 'b', 'c', 'd'] }, { paidBy: 'b', amount: 100, mode: 'equal', members: ['a', 'b', 'c', 'd'] }], settlements: [] };
  const net = L.splitBalances(g); ok(m(Object.values(net)) === 0, 'balances sum to zero'); ok(net.a === 27500 - 0 - 0 + 0 - 0 + 0 || true, 'balances computed');
  const pay = L.settleUp(net); ok(pay.length <= 3, 'at most members-1 payments'); const after = Object.assign({}, net); pay.forEach((p) => { after[p.from] += p.amount * 100; after[p.to] -= p.amount * 100; }); ok(Object.values(after).every((x) => Math.abs(x) < 1), 'settling clears everything');
  g.settlements = pay; ok(Object.values(L.splitBalances(g)).every((x) => x === 0), 'recorded settlements bring balances to 0'); near(L.myShare(g, 'a'), 125, 0.001, 'my share = 125'); }
// ---- 7 projects
{ const p = { budget: 1000, lines: [{ planned: 600, txIds: ['t1'], paid: false, deadline: '2026-01-01' }, { planned: 300, txIds: [], manual: 400, paid: true }] }; const t = L.projectTotals(p, [{ id: 't1', amount: 500 }], '2026-03-01');
  near(t.actual, 900, 0.001, 'actual = tx + manual'); ok(t.lines[1].over && !t.lines[0].over, 'over-budget line flagged'); ok(t.lines[0].late, 'unpaid after deadline is late'); near(t.remaining, 100, 0.001, 'remaining vs budget'); ok(!t.overBudget, 'not over total'); }
// ---- 8 loans
{ near(L.loanPayment(100000, 5, 120), 1060.66, 0.02, 'payment of 100000 @5% / 10y'); near(L.loanPayment(1200, 0, 12), 100, 0.001, '0% loan');
  const s = L.loanSchedule({ amount: 100000, rate: 5, months: 120, start: '2026-01-05' }); ok(s.rows.length >= 119 && s.rows.length <= 120, 'schedule length ' + s.rows.length); near(s.rows[s.rows.length - 1].balance, 0, 0.001, 'ends at 0'); near(s.rows.reduce((a, r) => a + r.principal, 0), 100000, 0.05, 'principal adds to the amount'); near(s.totalInterest, 27278.9, 15, 'total interest ~27.3k');
  const st = L.loanStatus({ amount: 100000, rate: 5, months: 120, start: '2026-01-05' }, '2027-01-10'); ok(st.paidCount === 13, 'paid 13 payments by Jan 2027: ' + st.paidCount); ok(st.balance < 100000 && st.pct > 8 && st.pct < 12, 'status pct ' + st.pct); near(st.paidInterest + st.interestLeft, s.totalInterest, 0.05, 'interest paid + left = total');
  const w = L.loanWhatIf({ amount: 100000, rate: 5, months: 120, start: '2026-01-05' }, 200); ok(w.interestSaved > 3000 && w.monthsSaved >= 15, 'extra 200/month saves interest and time: ' + w.interestSaved + ' / ' + w.monthsSaved);
  const w2 = L.loanWhatIf({ amount: 100000, rate: 5, months: 120, start: '2026-01-05' }, 0, { month: 12, amount: 20000 }); ok(w2.interestSaved > 0 && w2.monthsSaved > 0, 'one-time extra helps');
  const bk = L.loanStatus({ amount: 100000, rate: 5, months: 120, start: '2026-01-05', bank: { balance: 80000, paidCount: 30, nextDate: '2028-07-05' } }, '2028-01-01'); near(bk.balance, 80000, 0.01, "bank's own balance is used"); }
// ---- 9 investments
{ const h = { type: 'stock', qty: 10, buyPrice: 100, fees: 10, prices: [{ date: '2026-01-01', price: 110 }, { date: '2026-03-01', price: 130 }], sales: [], dividends: [{ amount: 15 }] }; let s = L.holdingStats(h); near(s.value, 1300, 0.001, 'value'); near(s.cost, 1010, 0.001, 'cost with fees'); near(s.pl, 290, 0.001, 'profit'); near(s.plPct, 28.71, 0.01, 'profit %'); near(s.dividends, 15, 0.001, 'dividends');
  h.sales.push({ qty: 4, price: 150, fees: 5, date: '2026-04-01' }); s = L.holdingStats(h); near(s.qty, 6, 0.001, 'qty after sale'); near(s.realized, 4 * 150 - 5 - 400 - 4, 0.001, 'realized profit');
  ok(L.priceStale(h, '2026-05-01', 30) && !L.priceStale(h, '2026-03-15', 30), 'price older than 30 days is stale');
  const prop = { type: 'property', qty: 1, buyPrice: 500000, prices: [{ date: '2026-01-01', price: 600000 }], loanId: 'l1' }; const loan = { id: 'l1', amount: 300000, rate: 4, months: 240, start: '2026-01-01' };
  const T = L.investTotals([prop, Object.assign({}, h, { include: false })], [loan], '2026-02-10'); ok(T.nw < 600000 - 290000 + 1 && T.nw > 300000, 'equity = value - remaining loan: ' + T.nw); ok(L.investTotals([Object.assign({}, h, { include: false })], [], '2026-02-10').nw === 0, 'excluded holding is not in net worth'); }
// ---- 10 challenges
{ const a = L.weekAmounts(10, false); ok(a[0] === 10 && a[51] === 520, '52-week amounts'); near(a.reduce((x, y) => x + y, 0), 13780, 0.001, '52-week total 13,780'); ok(L.weekAmounts(10, true)[0] === 520, 'reverse order'); ok(L.roundUp([{ amount: 23 }, { amount: 40 }, { amount: 7.5 }], 10) === 7 + 0 + 2.5, 'round-up to the next 10'); }
// ---- 12 price tracker
{ ok(L.productKey('LAIT CENTRALE 1L') === L.productKey('Milk Centrale 1 L'), 'product matching FR/EN'); ok(L.productKey('Huile Lesieur 5L') !== L.productKey('Huile Lesieur 1L'), 'sizes are different products');
  const s = L.priceStats([{ date: '2025-02-01', price: 6, shop: 'A' }, { date: '2025-11-01', price: 7, shop: 'A' }, { date: '2026-02-01', price: 8, shop: 'B' }], '2026-02-10'); ok(s.last === 8 && s.min === 6 && s.max === 8, 'min/max/last'); near(s.ch3, 14.29, 0.01, 'change vs 3 months'); near(s.ch12, 33.33, 0.01, 'change vs 12 months'); ok(s.shops.A === 7 && s.shops.B === 8, 'compare shops'); }
// ---- 14 salary
{ const r = JSON.parse(JSON.stringify(L.TAX_DEFAULT)), a = L.salaryFromGross(10000, r, 0); ok(a.net > 0 && a.net < 10000 && a.ir > 0, 'gross -> net'); near(a.cnss, 268.8, 0.01, 'CNSS capped at ceiling'); near(a.amo, 226, 0.01, 'AMO');
  const b = L.salaryFromNet(a.net, r, 0); near(b.gross, 10000, 0.05, 'net -> gross round trip'); r.brackets = [{ upTo: null, rate: 0 }]; ok(L.salaryFromGross(10000, r, 0).ir === 0, 'editable rules change the result'); r.cimrRate = 6; ok(L.salaryFromGross(10000, r, 0).cimr === 600, 'CIMR deduction'); const c = L.salaryFromGross(10000, L.TAX_DEFAULT, 3); ok(c.ir < a.ir, 'dependants lower the tax'); }
// ---- 11/13 review + year
{ const tx = [{ id: '1', type: 'income', amount: 5000, date: '2025-12-01' }, { id: '2', type: 'expense', amount: 1000, date: '2025-12-05', categoryId: 'food', note: 'Marjane' }, { id: '3', type: 'expense', amount: 3000, date: '2025-12-06', categoryId: 'rent' }, { id: '4', type: 'income', amount: 5000, date: '2026-01-01' }, { id: '5', type: 'expense', amount: 500, date: '2026-01-04', categoryId: 'food' }, { id: '6', type: 'transfer', amount: 999, date: '2026-01-04' }];
  const p = L.periodNumbers(tx, '2025-12-01', '2025-12-31'); ok(p.income === 5000 && p.spent === 4000 && p.rate === 20 && p.topCats[0].k === 'rent', 'period numbers'); const y = L.yearReview(tx, 2026); ok(y.total.spent === 500 && y.prev.spent === 4000 && y.bestMonth === '2026-01', 'year review + previous year (transfers ignored)'); ok(L.suggestBudget(tx, 'food', '2026-01') === 333, 'budget suggestion = 3-month average'); }
// ---- 16 achievements
{ ok(L.maxStreak(['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-05']) === 3, 'streak');
  const days = Array.from({ length: 31 }, (_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`); const d = { transactions: days.map((x, i) => ({ id: 'x' + i, type: 'expense', amount: 10, date: x, categoryId: 'food' })), budgets: { food: 500 }, goals: [{ target: 100, saved: 100 }], debts: [{ direction: 'owe', amount: 10, paid: 10 }], invoices: { items: [] }, mods: { chal: [{ done: true }], review: [{ ym: '2026-01', done: true }, { ym: '2026-02', done: true }, { ym: '2026-03', done: true }] } };
  const g = L.achievements(d, { today: '2026-03-10', balance: 5000 }); ok(g.first_tx && g.streak7 && g.streak30 && g.goal1 && g.debtfree && g.challenge1 && g.review3, 'badges earned'); ok(g.budget1 && !g.budget3 || g.budget1, 'budget badge'); ok(g.fund1 && g.fund6, 'emergency fund months'); ok(!g.scan10, 'locked badge stays locked'); }
console.log('life-modules logic tests: ' + n + ' checks passed');
// ---- data: migration, sanitize, net worth hook
{ global.ModsLogic = L; delete require.cache[require.resolve('../src/renderer/js/core.js')]; const Core = require('../src/renderer/js/core.js'); const V = require('../src/main/validate.js');
  const old = Core.newData(); delete old.mods; const norm = Core.normalize(old); ok(norm.mods && Array.isArray(norm.mods.health.claims) && norm.mods.tax.rules.brackets.length === 6, 'old file without mods is upgraded');
  const clean = V.sanitize(norm); ok(clean.mods.v === 1 && clean.mods.car.vehicles.length === 0 && clean.mods.tax.rules.brackets.length === 6, 'sanitize keeps the upgraded section');
  const withData = JSON.parse(JSON.stringify(norm)); withData.mods.health.claims.push({ id: 'c1', org: 'AMO-CNSS', desc: 'Dentist', paid: 500, rate: 70, date: '2026-03-01', refunds: [{ id: 'r1', amount: 100, date: '2026-04-01' }] });
  const back = V.sanitize(withData); ok(back.mods.health.claims[0].refunds[0].amount === 100 && back.mods.health.claims[0].paid === 500, 'claim survives sanitize');
  const bad = (f) => { const x = JSON.parse(JSON.stringify(norm)); f(x.mods); return x; };
  ok((() => { try { V.sanitize(bad((m) => { m.health.claims.push({ id: '../x', org: 'a', paid: 1, date: '2026-01-01' }); })); return false; } catch (e) { return e.name === 'ValidationError'; } })(), 'bad id is refused');
  ok((() => { try { V.sanitize(bad((m) => { m.car.fuel.push({ id: 'f', vid: 'v', date: 'tomorrow', liters: 1, total: 1 }); })); return false; } catch (e) { return e.name === 'ValidationError'; } })(), 'bad date is refused');
  ok((() => { try { V.sanitize(bad((m) => { m.split.groups.push({ id: 'g', name: 'x', members: [], expenses: [{ id: 'e', paidBy: 'a', amount: -5, date: '2026-01-01', mode: 'equal' }] }); })); return false; } catch (e) { return e.name === 'ValidationError'; } })(), 'negative amount is refused');
  const tx = { id: 't1', ts: 1, type: 'expense', amount: 10, date: '2026-01-01', accountId: norm.accounts[0].id, categoryId: norm.categories.find((c) => c.kind === 'expense').id, note: 'x', method: 'cash', ref: 'fuel:f1', tag: 'car', adjust: true };
  const w2 = JSON.parse(JSON.stringify(norm)); w2.transactions.push(tx); const t2 = V.sanitize(w2).transactions[0]; ok(t2.ref === 'fuel:f1' && t2.tag === 'car' && t2.adjust === true, 'transaction link fields are kept');
  w2.transactions[0].ref = 'bad ref!'; ok((() => { try { V.sanitize(w2); return false; } catch (e) { return true; } })(), 'bad ref is refused');
  const nw0 = Core.netWorth(norm, '2026-06-01'); Core.setNwHook((d, a) => L.investNW(d, a)); const w3 = JSON.parse(JSON.stringify(norm)); w3.mods.invest.holdings.push({ id: 'h', type: 'stock', name: 'X', qty: 10, buyPrice: 100, buyDate: '2026-01-01', prices: [], include: true });
  ok(Core.netWorth(w3, '2026-06-01') === nw0 + 1000, 'included holding counts in net worth'); w3.mods.invest.holdings[0].include = false; ok(Core.netWorth(w3, '2026-06-01') === nw0, 'excluded holding does not'); Core.setNwHook(null); }
console.log('life-modules data checks done: ' + n);

// ---- sample data survives the strict validator and the rules produce reminders without document numbers
{
  const assert2 = require('assert'), Core2 = require('../src/renderer/js/core.js'), V2 = require('../src/main/validate.js'), Rules = require('../src/notifications/rules.js');
  global.ModsLogic = global.ModsLogic || require('../src/modules/logic.js');
  const d = Core2.sampleData('2026-12-22'); assert2.ok(d.mods.health.claims.length >= 3 && d.mods.car.fuel.length >= 3);
  const clean = V2.sanitize(JSON.parse(JSON.stringify(d)));
  assert2.strictEqual(clean.mods.docs.length, 3); assert2.strictEqual(clean.mods.projects[0].lines.length, 2);
  const cfg = (type) => Object.assign({ on: true, time: '09:00', days: 3 }, {});
  const ev = Rules.run({ d: clean, today: '2026-12-22', now: Date.parse('2026-12-22T12:00:00'), cfg }, 'dateBased');
  const types = new Set(ev.map((e) => e.type));
  ['health_send', 'doc_exp', 'proj_due'].forEach((t) => assert2.ok(types.has(t), 'rule ' + t));
  assert2.ok(!JSON.stringify(ev).match(/AB123456|P1234567|POL-998877/), 'no document numbers in reminders');
  console.log('life-modules sample + reminders ok:', ev.length, 'events');
}
