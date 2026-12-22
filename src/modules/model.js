/** Data shape of data.mods (everything the life modules store) - validated by validate.js when the data file is saved/loaded. */
'use strict';
const { S } = require('./schema.js');
const L = require('./logic.js');
const att = S.arr(S.id(), 5), money = (max) => S.num(0, max || 1e9), rate = S.num(0, 100), text = (n) => S.str(n || 120);
const refund = S.obj({ id: S.id(), amount: money(), date: S.date('2000-01-01'), acctId: S.id(), txId: S.id() });
const MODS = S.obj({
  v: S.int(0, 1, 1),
  health: S.obj({
    orgs: S.arr(text(40), 30), cfg: S.obj({ sendDays: S.int(1, 365, 7), waitDays: S.int(1, 730, 60) }),
    claims: S.arr(S.obj({ id: S.id(), org: text(40), desc: text(80), kind: text(20), paid: money(), rate, expectedAmount: S.nnum(0, 1e9), date: S.date('2000-01-01'), sent: S.date(), number: text(40), status: S.en(['', 'rejected']), txId: S.id(), invId: S.id(), refunds: S.arr(refund, 40), atts: att, note: text(200) }), 5000),
  }),
  car: S.obj({
    vehicles: S.arr(S.obj({ id: S.id(), name: text(40), plate: text(20), fuel: S.en(['diesel', 'petrol', 'hybrid', 'electric', 'lpg']), cv: S.int(0, 100), bought: S.date() }), 20),
    fuel: S.arr(S.obj({ id: S.id(), vid: S.id(), date: S.date('2000-01-01'), liters: S.num(0, 5000), price: S.num(0, 1000), total: money(), odo: S.int(0, 5000000), station: text(40), full: S.bool(true), txId: S.id() }), 20000),
    maint: S.arr(S.obj({ id: S.id(), vid: S.id(), date: S.date('2000-01-01'), kind: S.en(['oil', 'tires', 'brakes', 'repair', 'other'], 'other'), km: S.int(0, 5000000), cost: money(), garage: text(40), invId: S.id(), txId: S.id(), note: text(120) }), 5000),
    extra: S.arr(S.obj({ id: S.id(), vid: S.id(), date: S.date('2000-01-01'), amount: money(), kind: S.en(['insurance', 'vignette', 'parking', 'toll', 'other'], 'other'), txId: S.id() }), 5000),
    rem: S.arr(S.obj({ id: S.id(), vid: S.id(), kind: S.en(['vignette', 'insurance', 'visite', 'oil', 'tires']), date: S.date(), everyKm: S.int(0, 500000), everyMonths: S.int(0, 120), lastKm: S.nnum(0, 5000000), lastDate: S.date(), lead: S.int(0, 365, 30), amount: money() }), 200),
  }),
  docs: S.arr(S.obj({ id: S.id(), type: S.en(['cin', 'passport', 'license', 'carte_grise', 'insurance', 'contract', 'warranty', 'diploma', 'other'], 'other'), name: text(60), person: text(40), number: text(40), issue: S.date(), expiry: S.date(), atts: att, note: text(300), lead: S.arr(S.int(0, 730), 5) }), 1000),
  cash: S.obj({ counts: S.arr(S.obj({ id: S.id(), acctId: S.id(), date: S.date('2000-01-01'), total: money(), balance: S.num(-1e9, 1e9), diff: S.num(-1e9, 1e9), counts: S.map(S.int(0, 100000), 20, 8) }), 1000) }),
  ramadan: S.obj({ on: S.bool(), start: S.date(), end: S.date(), auto: S.bool(true), budget: S.map(money(), 30, 20), names: S.map(text(40), 30, 20), zakat: S.obj({ people: S.int(0, 100), per: money(10000) }), history: S.arr(S.obj({ year: S.int(1900, 2200, 2000), total: money(), byKey: S.map(money(), 30, 20) }), 30), dismissed: text(10) }),
  split: S.obj({ groups: S.arr(S.obj({
    id: S.id(), name: text(60), cur: text(8), me: S.id(), acct: S.id(), cat: S.id(), mode: S.en(['share', 'full']), closed: S.bool(), members: S.arr(S.obj({ id: S.id(), name: text(40) }), 40),
    expenses: S.arr(S.obj({ id: S.id(), paidBy: S.id(), amount: S.num(0.01, 1e9), date: S.date('2000-01-01'), note: text(80), mode: S.en(['equal', 'shares', 'exact', 'percent']), members: S.arr(S.id(), 40), parts: S.map(S.num(0, 1e9), 40, 40), invId: S.id(), txId: S.id() }), 5000),
    settlements: S.arr(S.obj({ id: S.id(), from: S.id(), to: S.id(), amount: S.num(0.01, 1e9), date: S.date('2000-01-01'), txId: S.id() }), 2000), debtIds: S.arr(S.id(), 100),
  }), 200) }),
  projects: S.arr(S.obj({ id: S.id(), name: text(60), type: S.en(['wedding', 'renovation', 'trip', 'birth', 'move', 'event', 'other'], 'other'), budget: money(), start: S.date(), end: S.date(), color: S.str(9, '#6366f1'), goalId: S.id(), done: S.bool(),
    lines: S.arr(S.obj({ id: S.id(), name: text(60), planned: money(), manual: money(), supplier: text(60), deadline: S.date(), paid: S.bool(), deposit: money(), txIds: S.arr(S.id(), 200) }), 200) }), 100),
  loans: S.arr(S.obj({ id: S.id(), lender: text(60), kind: S.en(['mortgage', 'car', 'consumer', 'other'], 'other'), amount: S.num(0.01, 1e10), rate: S.num(0, 100), months: S.int(1, 1200, 12), start: S.date('2000-01-01'), payment: money(), insurance: money(), extraMonthly: money(), acctId: S.id(), catId: S.id(), recId: S.id(), autoExpense: S.bool(),
    bank: S.obj({ balance: S.nnum(0, 1e10), paidCount: S.int(0, 1200), nextDate: S.date() }) }), 50),
  invest: S.obj({ holdings: S.arr(S.obj({ id: S.id(), type: S.en(['stock', 'fund', 'property', 'other'], 'other'), name: text(60), ticker: text(20), qty: S.num(0, 1e12), buyPrice: money(1e12), buyDate: S.date('2000-01-01'), fees: money(), include: S.bool(true), loanId: S.id(), note: text(120),
    prices: S.arr(S.obj({ date: S.date('2000-01-01'), price: money(1e12) }), 2000), dividends: S.arr(S.obj({ date: S.date('2000-01-01'), amount: money(), acctId: S.id(), txId: S.id() }), 1000), sales: S.arr(S.obj({ date: S.date('2000-01-01'), qty: S.num(0, 1e12), price: money(1e12), fees: money() }), 1000) }), 500) }),
  chal: S.arr(S.obj({ id: S.id(), kind: S.en(['weeks52', 'nocafe', 'roundup', 'custom']), name: text(60), start: S.date('2000-01-01'), end: S.date(), target: money(), step: money(), reverse: S.bool(), cats: S.arr(S.id(), 20), acctId: S.id(), savAcct: S.id(), goalId: S.id(), round: S.int(1, 1000, 10), freq: S.en(['week', 'month', 'day'], 'month'),
    weeksDone: S.arr(S.int(1, 52), 52), log: S.arr(S.obj({ date: S.date('2000-01-01'), amount: money() }), 2000), confirmed: S.arr(text(7), 120), done: S.bool(), doneDate: S.date() }), 100),
  review: S.arr(S.obj({ id: S.id(), ym: text(7), done: S.bool(), step: S.int(0, 10), balances: S.map(S.num(-1e10, 1e10), 100, 40), goal: S.obj({ text: text(100), catId: S.id(), limit: money(), met: S.en(['', 'yes', 'no']) }), budgets: S.map(money(), 100, 40) }), 240),
  prices: S.obj({ pct: S.int(1, 100, 10), notify: S.bool(), products: S.arr(S.obj({ id: S.id(), name: text(60), key: text(60), alias: S.arr(text(60), 20), unit: text(10), watch: S.bool() }), 500), obs: S.arr(S.obj({ id: S.id(), pid: S.id(), date: S.date('2000-01-01'), shop: text(40), price: S.num(0, 1e7), src: text(20) }), 20000) }),
  tax: S.obj({ updated: S.date(), custom: S.bool(), deps: S.int(0, 20), rules: S.obj({ cnssRate: rate, cnssCeilingMonthly: money(), amoRate: rate, cimrRate: rate, proThreshold: money(), proRateLow: rate, proRateHigh: rate, proCapYear: money(), perDependent: money(), maxDependents: S.int(0, 20, 6),
    brackets: S.arr(S.obj({ upTo: S.nnum(0, 1e10), rate }), 12) }) }),
  check: S.obj({ ignored: S.arr(text(80), 500), monthly: S.bool(true), last: S.date() }),
  children: S.obj({ list: S.arr(S.obj({ id: S.id(), name: text(40), birth: S.date(), color: S.str(9, '#6366f1'), acctId: S.id(), back: S.bool(true), bday: S.bool(true), goals: S.arr(S.obj({ id: S.id(), name: text(60), target: money(), deadline: S.date(), saved: money() }), 20) }), 30) }),
  templates: S.obj({ list: S.arr(S.obj({ id: S.id(), name: text(40), type: S.en(['expense', 'income'], 'expense'), amount: money(), categoryId: S.id(), accountId: S.id(), note: text(120), method: text(12), ask: S.bool(), child: S.id() }), 30), dismissed: S.arr(text(80), 200), askAll: S.bool() }),
  help: S.obj({ toursOff: S.bool(), homeTour: S.bool(), done: S.map(S.date('2000-01-01'), 80, 24) }),
  retire: S.obj({ age: S.int(0, 100, 35), retireAge: S.int(1, 100, 60), savings: money(1e10), monthly: money(1e8), inc: S.num(0, 100, 0), pension: money(1e8), years: S.int(1, 60, 25), ret: S.num(-20, 50, 5), infl: S.num(-5, 50, 2.5), sc: S.obj({ careful: S.num(-20, 50, 3), medium: S.num(-20, 50, 5), optimistic: S.num(-20, 50, 7) }) }),
  afford: S.obj({ plans: S.arr(S.obj({ id: S.id(), name: text(60), price: money(), months: S.int(1, 120, 1), date: S.date('2000-01-01'), acctId: S.id(), catId: S.id(), done: S.bool() }), 200) }),
  ach: S.obj({ earned: S.map(S.date('2000-01-01'), 40, 20), celebrate: S.bool(true), show: S.bool() }),
  home: S.obj({ hidden: S.arr(text(20), 40), order: S.arr(text(20), 60), seen: S.map(S.date('2000-01-01'), 60, 20) }),
});
const RULE_DEFAULT = JSON.parse(JSON.stringify(L.TAX_DEFAULT));
module.exports = { MODS, RULE_DEFAULT };
