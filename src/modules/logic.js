/**
 * MyMoney life modules: PURE logic (no DOM, no Electron) for health refunds, car, cash counter, Ramadan, split expenses,
 * projects, loans, investments, challenges, price tracker, salary estimator, monthly review, year in review and achievements.
 * Works in the browser (window.ModsLogic) and in Node (tests, notification rules). Money is handled in cents where sharing matters.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ModsLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const pad = (n) => String(n).padStart(2, '0');
  const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parse = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return fmt(d); };
  const days = (a, b) => Math.round((parse(b) - parse(a)) / 86400000);
  const addMonthsDate = (s, n) => { const d = parse(s), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); d.setDate(Math.min(day, last)); return fmt(d); };
  const ym = (s) => String(s).slice(0, 7);
  const addYm = (m, n) => { const [y, mo] = m.split('-').map(Number), t = y * 12 + (mo - 1) + n; return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`; };
  const cents = (n) => Math.round(Number(n) * 100);

  // ================================================================= 1. health refunds
  const CLAIM_STATUS = ['to_send', 'sent', 'partly', 'refunded', 'rejected'];
  /** Total received so far on a claim. */
  const received = (c) => r2((c.refunds || []).reduce((s, x) => s + x.amount, 0));
  /** What we expect to get back: explicit amount, else rate % of the amount paid. */
  const expected = (c) => (c.expectedAmount != null ? c.expectedAmount : r2((c.paid * (c.rate || 0)) / 100));
  /** Status follows the refunds when money arrived; the user can still mark Rejected / Sent by hand. */
  function claimStatus(c) {
    if (c.status === 'rejected') return 'rejected';
    const got = received(c), exp = expected(c);
    if (got > 0 && exp > 0 && got + 0.005 >= exp) return 'refunded';
    if (got > 0) return 'partly';
    return c.sent ? 'sent' : 'to_send';
  }
  function healthStats(claims, today) {
    const year = today.slice(0, 4), per = {}; let waiting = 0, refundedYear = 0, sum = 0, n = 0;
    claims.forEach((c) => {
      const st = claimStatus(c), got = received(c), exp = expected(c);
      per[c.org] = per[c.org] || { org: c.org, waiting: 0, refunded: 0, claims: 0 }; per[c.org].claims++;
      if (st === 'to_send' || st === 'sent' || st === 'partly') { const w = Math.max(0, r2(exp - got)); waiting += w; per[c.org].waiting += w; }
      (c.refunds || []).forEach((x) => { if (x.date.slice(0, 4) === year) refundedYear += x.amount; per[c.org].refunded += x.amount; });
      if (st === 'refunded' && c.sent && c.refunds.length) { const last = c.refunds.map((x) => x.date).sort().pop(); sum += Math.max(0, days(c.sent, last)); n++; }
    });
    return { waiting: r2(waiting), refundedYear: r2(refundedYear), avgDays: n ? Math.round(sum / n) : null, perOrg: Object.values(per).map((o) => ({ org: o.org, claims: o.claims, waiting: r2(o.waiting), refunded: r2(o.refunded) })) };
  }
  /** Claims that need a reminder today: not sent for X days, or sent without refund for Y days. */
  function healthDue(claims, today, cfg) {
    const a = (cfg && cfg.sendDays) || 7, b = (cfg && cfg.waitDays) || 60, out = [];
    claims.forEach((c) => {
      const st = claimStatus(c);
      if (st === 'to_send' && days(c.date, today) >= a) out.push({ id: c.id, kind: 'send', since: c.date, age: days(c.date, today) });
      if (st === 'sent' && c.sent && days(c.sent, today) >= b) out.push({ id: c.id, kind: 'wait', since: c.sent, age: days(c.sent, today) });
    });
    return out;
  }

  // ================================================================= 2. car
  /** Any two of liters / price per liter / total give the third. Returns null when it cannot be solved. */
  function fuelFill(o) {
    let { liters, price, total } = o; const has = (v) => v != null && Number.isFinite(v) && v > 0;
    if (has(liters) && has(price) && !has(total)) total = r2(liters * price);
    else if (has(total) && has(price) && !has(liters)) liters = Math.round((total / price) * 100) / 100;
    else if (has(liters) && has(total) && !has(price)) price = Math.round((total / liters) * 1000) / 1000;
    else if (!(has(liters) && has(price) && has(total))) return null;
    return { liters, price, total };
  }
  /** Consumption from FULL-tank fills: liters bought since the previous full fill / km driven since then. */
  function carStats(fuel, maint, today, extra) {
    const fills = fuel.slice().sort((a, b) => a.odo - b.odo || a.date.localeCompare(b.date)), segs = [];
    let prevFullOdo = null, liters = 0, cost = 0;
    fills.forEach((f) => {
      if (prevFullOdo != null) { liters += f.liters; cost += f.total; }
      if (f.full) { if (prevFullOdo != null && f.odo > prevFullOdo) segs.push({ km: f.odo - prevFullOdo, liters, cost }); prevFullOdo = f.odo; liters = 0; cost = 0; }
    });
    const km = segs.reduce((s, x) => s + x.km, 0), L = segs.reduce((s, x) => s + x.liters, 0), C = segs.reduce((s, x) => s + x.cost, 0);
    const year = today.slice(0, 4), month = today.slice(0, 7), inY = (d) => d.slice(0, 4) === year;
    const fuelYear = r2(fuel.filter((f) => inY(f.date)).reduce((s, f) => s + f.total, 0));
    const maintYear = r2(maint.filter((m) => inY(m.date)).reduce((s, m) => s + m.cost, 0));
    const other = r2((extra || []).filter((e) => inY(e.date)).reduce((s, e) => s + e.amount, 0));      // insurance, vignette, parking, tolls
    return {
      lPer100: km ? r2((L / km) * 100) : null, costPer100: km ? r2((C / km) * 100) : null, kmTracked: km,
      fuelMonth: r2(fuel.filter((f) => ym(f.date) === month).reduce((s, f) => s + f.total, 0)), fuelYear, maintYear, otherYear: other, totalYear: r2(fuelYear + maintYear + other),
      lastOdo: fills.length ? fills[fills.length - 1].odo : null,
    };
  }
  /** A car reminder is due by date and/or by km. rem: {kind, date?, everyKm?, everyMonths?, lastKm?, lastDate?, lead?} */
  function carDue(rem, today, odo) {
    const lead = rem.lead == null ? 30 : rem.lead, out = { due: false, by: null, left: null };
    if (rem.date) { const left = days(today, rem.date); if (left <= lead) { out.due = true; out.by = 'date'; out.left = left; out.date = rem.date; } }
    if (rem.everyMonths && rem.lastDate) { const nxt = addMonthsDate(rem.lastDate, rem.everyMonths), left = days(today, nxt); if (left <= lead && (!out.due || left < out.left)) { out.due = true; out.by = 'date'; out.left = left; out.date = nxt; } }
    if (rem.everyKm && rem.lastKm != null && odo != null) { const leftKm = rem.lastKm + rem.everyKm - odo; if (leftKm <= Math.max(300, rem.everyKm * 0.05) && !out.due) { out.due = true; out.by = 'km'; out.left = leftKm; } }
    return out;
  }

  // ================================================================= 4. cash counter
  const DENOMS = [200, 100, 50, 20, 10, 5, 2, 1, 0.5, 0.2, 0.1];
  const cashTotal = (counts) => r2(DENOMS.reduce((s, v) => s + v * (Number((counts || {})[String(v)]) || 0), 0));

  // ================================================================= 5. Ramadan
  /** Gregorian date of 1 Ramadan of Hijri year hy (tabular / arithmetic calendar: +-1 day, the user can edit it). */
  function ramadanStart(hy) {
    const jd = 1 + Math.ceil(29.5 * 8) + (hy - 1) * 354 + Math.floor((3 + 11 * hy) / 30) + 1948439.5 - 1;
    const z = Math.floor(jd + 0.5), a = Math.floor((z - 1867216.25) / 36524.25), A = z + 1 + a - Math.floor(a / 4), B = A + 1524, C = Math.floor((B - 122.1) / 365.25), D = Math.floor(365.25 * C), E = Math.floor((B - D) / 30.6001);
    const day = B - D - Math.floor(30.6001 * E), month = E < 14 ? E - 1 : E - 13, year = month > 2 ? C - 4716 : C - 4715;
    return `${year}-${pad(month)}-${pad(day)}`;
  }
  /** The Ramadan that is running or next to come: {start, end}. */
  function ramadanNext(today) {
    const gy = Number(today.slice(0, 4)); let hy = Math.floor((gy - 622) * 1.0307) - 1;
    for (let i = 0; i < 5; i++, hy++) { const s = ramadanStart(hy), e = addDays(s, 29); if (e >= today) return { start: s, end: e, hijri: hy }; }
    return null;
  }
  const ramadanSuggest = (today, r) => { const n = (r && r.start && r.end && r.end >= today) ? r : ramadanNext(today); return n && days(today, n.start) <= 30 ? n : null; };
  const zakatFitr = (people, perPerson) => r2(Math.max(0, people) * Math.max(0, perPerson));
  const RAMADAN_CATS = ['ftour', 'sweets', 'invites', 'zakat', 'clothes', 'gifts', 'charity'];

  // ================================================================= 6. split expenses
  /** Shares of one expense in CENTS per member (they always add up to the amount). mode: equal | shares | exact | percent */
  function splitShares(e) {
    const total = cents(e.amount), ids = (e.members || []).slice(); if (!ids.length || total <= 0) return {};
    const out = {}; ids.forEach((m) => { out[m] = 0; });
    if (e.mode === 'exact') { let sum = 0; ids.forEach((m) => { out[m] = cents((e.parts || {})[m] || 0); sum += out[m]; }); if (sum !== total) return null; return out; }
    let w;
    if (e.mode === 'shares') w = ids.map((m) => Math.max(0, Number((e.parts || {})[m]) || 0));
    else if (e.mode === 'percent') { w = ids.map((m) => Math.max(0, Number((e.parts || {})[m]) || 0)); if (Math.abs(w.reduce((s, x) => s + x, 0) - 100) > 0.01) return null; }
    else w = ids.map(() => 1);
    const sw = w.reduce((s, x) => s + x, 0); if (sw <= 0) return null;
    const raw = w.map((x) => (total * x) / sw), base = raw.map(Math.floor); let left = total - base.reduce((s, x) => s + x, 0);
    raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).forEach(([, i]) => { if (left > 0) { base[i]++; left--; } });
    ids.forEach((m, i) => { out[m] = base[i]; }); return out;
  }
  /** Net balance per member in cents (positive = is owed money). Settlements: {from, to, amount}. */
  function splitBalances(group) {
    const net = {}; (group.members || []).forEach((m) => { net[m.id] = 0; });
    (group.expenses || []).forEach((e) => { const sh = splitShares(e); if (!sh) return; net[e.paidBy] = (net[e.paidBy] || 0) + cents(e.amount); Object.keys(sh).forEach((m) => { net[m] = (net[m] || 0) - sh[m]; }); });
    (group.settlements || []).forEach((s) => { net[s.from] = (net[s.from] || 0) + cents(s.amount); net[s.to] = (net[s.to] || 0) - cents(s.amount); });
    return net;
  }
  /** Minimum-count payments (at most members-1): the biggest debtor pays the biggest creditor, repeat. */
  function settleUp(net) {
    const cr = [], de = [], out = [];
    Object.keys(net).forEach((m) => { if (net[m] > 0) cr.push([m, net[m]]); else if (net[m] < 0) de.push([m, -net[m]]); });
    while (cr.length && de.length) {
      cr.sort((a, b) => b[1] - a[1]); de.sort((a, b) => b[1] - a[1]);
      const x = Math.min(cr[0][1], de[0][1]); out.push({ from: de[0][0], to: cr[0][0], amount: x / 100 });
      cr[0][1] -= x; de[0][1] -= x; if (cr[0][1] === 0) cr.shift(); if (de[0][1] === 0) de.shift();
    }
    return out;
  }
  /** My total share (what I really spent) in the group, in money. */
  const myShare = (group, meId) => r2((group.expenses || []).reduce((s, e) => { const sh = splitShares(e); return s + (sh && sh[meId] ? sh[meId] : 0); }, 0) / 100);

  // ================================================================= 7. projects
  function projectTotals(p, txs, today) {
    const lines = (p.lines || []).map((l) => {
      const actual = r2((l.txIds || []).reduce((s, id) => { const t = txs.find((x) => x.id === id); return s + (t ? t.amount : 0); }, 0) + (l.manual || 0));
      const remaining = Math.max(0, r2((l.planned || 0) - actual));
      return Object.assign({}, l, { actual, remaining, over: actual > l.planned + 0.005, late: !l.paid && l.deadline && l.deadline < today });
    });
    const planned = r2(lines.reduce((s, l) => s + (l.planned || 0), 0)), actual = r2(lines.reduce((s, l) => s + l.actual, 0));
    return { lines, planned, actual, remaining: r2((p.budget || 0) - actual), overBudget: actual > (p.budget || 0) + 0.005, planOver: planned > (p.budget || 0) + 0.005, pct: p.budget ? Math.min(999, Math.round((actual / p.budget) * 100)) : 0, upcoming: lines.filter((l) => !l.paid && l.deadline).sort((a, b) => a.deadline.localeCompare(b.deadline)) };
  }
  const PROJECT_TEMPLATES = {
    wedding: ['venue', 'caterer', 'negafa', 'photographer', 'clothes', 'gold', 'music', 'decoration', 'invitations', 'honeymoon'],
    renovation: ['materials', 'labor', 'furniture', 'paint', 'plumbing', 'electricity', 'kitchen', 'bathroom'],
    trip: ['transport', 'hotel', 'food', 'activities', 'shopping', 'insurance'],
    birth: ['hospital', 'clothes', 'furniture', 'care', 'celebration'], move: ['movers', 'deposit', 'furniture', 'cleaning', 'fees'], event: ['venue', 'food', 'decoration', 'gifts'], other: [],
  };

  // ================================================================= 8. loans
  /** Constant monthly payment (without insurance). */
  const loanPayment = (amount, rate, months) => { const r = rate / 1200; if (!(months > 0)) return 0; return r2(r === 0 ? amount / months : (amount * r) / (1 - Math.pow(1 + r, -months))); };
  /**
   * Amortization schedule. o: { amount, rate, months, start, payment?, insurance?, extraMonthly?, extraOnce?: {month, amount} }.
   * The bank payment stays the same; extra money goes to the principal, so the loan ends earlier.
   */
  function loanSchedule(o) {
    const r = o.rate / 1200, pay = o.payment > 0 ? o.payment : loanPayment(o.amount, o.rate, o.months), ins = o.insurance || 0, rows = [];
    let bal = o.amount, totalInterest = 0;
    for (let i = 1; i <= 1200 && bal > 0.004; i++) {
      const interest = r2(bal * r); let principal = r2(pay - interest);
      if (principal <= 0) break;                                   // payment too small to ever pay it off
      let extra = (o.extraMonthly || 0) + (o.extraOnce && o.extraOnce.month === i ? o.extraOnce.amount : 0);
      if (i >= o.months || principal + extra >= bal) { principal = Math.min(principal + (i >= o.months ? 0 : 0), bal); }
      if (i >= o.months) { principal = bal; extra = 0; }          // last month: pay what is left
      if (principal + extra > bal) extra = Math.max(0, r2(bal - principal));
      principal = r2(Math.min(principal, bal));
      bal = r2(bal - principal - extra); totalInterest = r2(totalInterest + interest);
      rows.push({ n: i, date: addMonthsDate(o.start, i - 1), payment: r2(principal + interest + extra), interest, principal: r2(principal + extra), insurance: ins, balance: Math.max(0, bal) });
    }
    return { rows, payment: pay, totalInterest, payoffDate: rows.length ? rows[rows.length - 1].date : o.start, months: rows.length };
  }
  /** Where the loan is today. bank: {balance, date} lets the user correct the figure from the bank. */
  function loanStatus(loan, today) {
    const base = loan.bank && loan.bank.balance != null ? { amount: loan.bank.balance, rate: loan.rate, months: Math.max(1, loan.months - (loan.bank.paidCount || 0)), start: loan.bank.nextDate || today, payment: loan.payment, insurance: loan.insurance } : loan;
    const sch = loanSchedule(Object.assign({}, base, { extraMonthly: loan.extraMonthly || 0 })), done = sch.rows.filter((x) => x.date <= today);
    const paidInterest = r2(done.reduce((s, x) => s + x.interest, 0)), totalInterest = sch.totalInterest;
    const balance = done.length ? done[done.length - 1].balance : base.amount;
    return { schedule: sch, paidCount: done.length, balance, paidInterest, interestLeft: r2(totalInterest - paidInterest), payoffDate: sch.payoffDate, pct: loan.amount ? Math.round(((loan.amount - balance) / loan.amount) * 100) : 0, next: sch.rows.find((x) => x.date > today) || null };
  }
  /** "What if I pay extra?": new payoff date and interest saved, compared with the plan. */
  function loanWhatIf(loan, extraMonthly, once) {
    const a = loanSchedule({ amount: loan.amount, rate: loan.rate, months: loan.months, start: loan.start, payment: loan.payment, insurance: loan.insurance });
    const b = loanSchedule({ amount: loan.amount, rate: loan.rate, months: loan.months, start: loan.start, payment: loan.payment, insurance: loan.insurance, extraMonthly, extraOnce: once });
    return { before: a, after: b, interestSaved: r2(a.totalInterest - b.totalInterest), monthsSaved: a.months - b.months, newPayoff: b.payoffDate };
  }

  // ================================================================= 9. investments
  const lastPrice = (h) => { const p = (h.prices || []).slice().sort((a, b) => a.date.localeCompare(b.date)); return p.length ? p[p.length - 1] : null; };
  function holdingStats(h) {
    const sold = (h.sales || []).reduce((s, x) => s + x.qty, 0), qty = Math.max(0, r2(h.qty - sold)), lp = lastPrice(h), price = lp ? lp.price : h.buyPrice;
    const feeShare = h.qty ? (h.fees || 0) * (qty / h.qty) : 0, cost = r2(qty * h.buyPrice + feeShare), value = r2(qty * price);
    const realized = r2((h.sales || []).reduce((s, x) => s + x.qty * x.price - (x.fees || 0) - x.qty * h.buyPrice - (h.qty ? (h.fees || 0) * (x.qty / h.qty) : 0), 0));
    const dividends = r2((h.dividends || []).reduce((s, x) => s + x.amount, 0));
    return { qty, price, cost, value, pl: r2(value - cost), plPct: cost > 0 ? r2(((value - cost) / cost) * 100) : null, realized, dividends, priceDate: lp ? lp.date : h.buyDate };
  }
  const priceStale = (h, today, n) => { const s = holdingStats(h); return holdingStats(h).qty > 0 && days(s.priceDate, today) >= (n || 30); };
  /** Sum of included holdings (property: value minus the linked loan balance = equity). */
  function investTotals(inv, loans, today) {
    let value = 0, cost = 0, nw = 0;
    (inv || []).forEach((h) => {
      const s = holdingStats(h); value += s.value; cost += s.cost;
      if (h.include !== false) { let v = s.value; if (h.type === 'property' && h.loanId) { const l = (loans || []).find((x) => x.id === h.loanId); if (l) v -= loanStatus(l, today).balance; } nw += v; }
    });
    return { value: r2(value), cost: r2(cost), pl: r2(value - cost), nw: r2(nw) };
  }

  // ================================================================= 10. challenges
  /** 52-week plan: week i pays step*i (or reversed). Returns amounts per week. */
  const weekAmounts = (step, reverse) => { const a = Array.from({ length: 52 }, (_, i) => r2(step * (i + 1))); return reverse ? a.reverse() : a; };
  /** Round-up: each expense up to the next multiple of `to`; the difference is the saving. */
  const roundUp = (txs, to) => r2(txs.reduce((s, t) => { const x = t.amount, up = Math.ceil(x / to - 1e-9) * to; return s + (up - x); }, 0));

  // ================================================================= 12. price tracker
  const SYN = { lait: 'milk', pain: 'bread', huile: 'oil', sucre: 'sugar', farine: 'flour', oeufs: 'eggs', oeuf: 'eggs', eggs: 'eggs', egg: 'eggs', the: 'tea', cafe: 'coffee', riz: 'rice', beurre: 'butter', fromage: 'cheese', eau: 'water', poulet: 'chicken', viande: 'meat', gaz: 'butane', ' butane': 'butane', gasoil: 'diesel', essence: 'petrol', حليب: 'milk', خبز: 'bread', زيت: 'oil', سكر: 'sugar', دقيق: 'flour', بيض: 'eggs', شاي: 'tea' };
  const STOP = new Set(['de', 'du', 'la', 'le', 'les', 'des', 'et', 'bt', 'btl', 'pk', 'pq', 'of', 'the', 'a', 'x']);
  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  /** "LAIT CENTRALE 1L" and "Milk Centrale 1L" -> the same key. */
  function productKey(name) {
    const toks = fold(name).replace(/[^a-z0-9\u0600-\u06ff.,]+/g, ' ').replace(/(\d)\s+(l|kg|g|cl|ml)\b/g, '$1$2').split(/\s+/).filter(Boolean)
      .map((t) => SYN[t] || t).filter((t) => !STOP.has(t) && !/^\d+[.,]?\d*$/.test(t) || /\d(l|kg|g|cl|ml)$/.test(t));
    return Array.from(new Set(toks)).sort().join(' ').slice(0, 60);
  }
  function priceStats(obs, today) {
    const o = obs.slice().sort((a, b) => a.date.localeCompare(b.date)); if (!o.length) return null;
    const last = o[o.length - 1], at = (n) => { const lim = addMonthsDate(today, -n); const p = o.filter((x) => x.date <= lim); return p.length ? p[p.length - 1].price : null; };
    const ch = (old) => (old ? r2(((last.price - old) / old) * 100) : null), shops = {};
    o.forEach((x) => { shops[x.shop || '—'] = x.price; });
    return { last: last.price, lastDate: last.date, min: Math.min(...o.map((x) => x.price)), max: Math.max(...o.map((x) => x.price)), ch3: ch(at(3)), ch12: ch(at(12)), shops, n: o.length };
  }

  // ================================================================= 14. salary / IR estimator (rules are EDITABLE examples)
  const TAX_DEFAULT = {
    updated: '2026-01-01', note: 'example',
    cnssRate: 4.48, cnssCeilingMonthly: 6000, amoRate: 2.26, cimrRate: 0,
    proThreshold: 78000, proRateLow: 35, proRateHigh: 25, proCapYear: 35000,
    perDependent: 500, maxDependents: 6,
    brackets: [{ upTo: 40000, rate: 0 }, { upTo: 60000, rate: 10 }, { upTo: 80000, rate: 20 }, { upTo: 100000, rate: 30 }, { upTo: 180000, rate: 34 }, { upTo: null, rate: 37 }],
  };
  const progressive = (income, br) => { let tax = 0, prev = 0; for (const b of br) { const top = b.upTo == null ? Infinity : b.upTo; if (income > prev) tax += (Math.min(income, top) - prev) * (b.rate / 100); prev = top; if (income <= top) break; } return tax; };
  /** gross (monthly) -> breakdown (monthly and yearly). deps = dependents, cimr overrides rules.cimrRate. */
  function salaryFromGross(gross, rules, deps) {
    const R = rules, gy = gross * 12, cnss = Math.min(gross, R.cnssCeilingMonthly) * (R.cnssRate / 100), amo = gross * (R.amoRate / 100), cimr = gross * ((R.cimrRate || 0) / 100);
    const pro = Math.min(gy * ((gy <= R.proThreshold ? R.proRateLow : R.proRateHigh) / 100), R.proCapYear);
    const taxable = Math.max(0, gy - (cnss + amo + cimr) * 12 - pro);
    const fam = Math.min(Math.max(0, deps || 0), R.maxDependents) * R.perDependent;
    const irYear = Math.max(0, progressive(taxable, R.brackets) - fam), ir = irYear / 12, net = gross - cnss - amo - cimr - ir;
    const m = (v) => r2(v);
    return { gross: m(gross), cnss: m(cnss), amo: m(amo), cimr: m(cimr), pro: m(pro / 12), taxable: m(taxable / 12), family: m(fam / 12), ir: m(ir), net: m(net), yearly: { gross: m(gross * 12), net: m(net * 12), ir: m(irYear), cnss: m(cnss * 12), amo: m(amo * 12) } };
  }
  /** net -> gross by bisection (net grows with gross). */
  function salaryFromNet(net, rules, deps) {
    let lo = net, hi = Math.max(net * 3, net + 1000);
    for (let i = 0; i < 80; i++) { const mid = (lo + hi) / 2; if (salaryFromGross(mid, rules, deps).net < net) lo = mid; else hi = mid; }
    return salaryFromGross((lo + hi) / 2, rules, deps);
  }

  // ================================================================= 11/13. monthly review + year in review (numbers from transactions)
  function periodNumbers(txs, from, to) {
    const t = txs.filter((x) => x.date >= from && x.date <= to && x.type !== 'transfer' && !x.adjust);
    const income = r2(t.filter((x) => x.type === 'income').reduce((s, x) => s + x.amount, 0)), spent = r2(t.filter((x) => x.type === 'expense').reduce((s, x) => s + x.amount, 0));
    const byCat = {}, byMerchant = {}; t.filter((x) => x.type === 'expense').forEach((x) => { byCat[x.categoryId] = (byCat[x.categoryId] || 0) + x.amount; const k = (x.note || '').trim().toLowerCase(); if (k) byMerchant[k] = (byMerchant[k] || 0) + x.amount; });
    const top = (o, n) => Object.keys(o).map((k) => ({ k, v: r2(o[k]) })).sort((a, b) => b.v - a.v).slice(0, n);
    return { income, spent, saved: r2(income - spent), rate: income > 0 ? Math.round(((income - spent) / income) * 100) : null, count: t.length, topCats: top(byCat, 5), topMerchants: top(byMerchant, 5), topExpenses: t.filter((x) => x.type === 'expense').sort((a, b) => b.amount - a.amount).slice(0, 3).map((x) => ({ id: x.id, note: x.note, amount: x.amount, date: x.date })) };
  }
  function yearReview(txs, year) {
    const months = Array.from({ length: 12 }, (_, i) => { const m = `${year}-${pad(i + 1)}`; return Object.assign({ ym: m }, periodNumbers(txs, m + '-01', m + '-31')); });
    const y = periodNumbers(txs, `${year}-01-01`, `${year}-12-31`), prev = periodNumbers(txs, `${year - 1}-01-01`, `${year - 1}-12-31`);
    const act = months.filter((m) => m.count);
    return { year, total: y, prev: prev.count ? prev : null, months, bestMonth: act.length ? act.slice().sort((a, b) => b.saved - a.saved)[0].ym : null, priciestMonth: act.length ? act.slice().sort((a, b) => b.spent - a.spent)[0].ym : null };
  }
  /** Budget suggestion = average of the last 3 months for the category. */
  const suggestBudget = (txs, catId, month) => { let s = 0; for (let i = 1; i <= 3; i++) { const m = addYm(month, -i); s += txs.filter((t) => t.type === 'expense' && t.categoryId === catId && ym(t.date) === m).reduce((a, t) => a + t.amount, 0); } return Math.round(s / 3); };

  // ================================================================= 16. achievements
  const BADGES = ['first_tx', 'streak7', 'streak30', 'budget1', 'budget3', 'fund1', 'fund3', 'fund6', 'goal1', 'debtfree', 'scan10', 'challenge1', 'review3'];
  function maxStreak(dates) {
    const u = Array.from(new Set(dates)).sort(); let best = 0, cur = 0, prev = null;
    u.forEach((d) => { cur = prev && days(prev, d) === 1 ? cur + 1 : 1; if (cur > best) best = cur; prev = d; }); return best;
  }
  /** Which badges are earned now. d = data document, ctx = {today, status: Core.budgetStatus fn, balance: liquid money}. */
  function achievements(d, ctx) {
    const txs = d.transactions || [], got = {}, M = d.mods || {};
    if (txs.length) got.first_tx = true;
    const st = maxStreak(txs.map((t) => t.date)); if (st >= 7) got.streak7 = true; if (st >= 30) got.streak30 = true;
    // months fully under budget: every budgeted category stayed under its budget (only closed months count)
    const cur = ym(ctx.today), months = Array.from(new Set(txs.map((t) => ym(t.date)))).filter((m) => m < cur).sort(), ok = [];
    months.forEach((m) => { const ids = Object.keys(d.budgets || {}).filter((k) => d.budgets[k] > 0); if (!ids.length) return; if (ids.every((k) => txs.filter((t) => t.type === 'expense' && t.categoryId === k && ym(t.date) === m).reduce((s, t) => s + t.amount, 0) <= d.budgets[k] + 0.005)) ok.push(m); });
    if (ok.length >= 1) got.budget1 = true; if (ok.length >= 3) got.budget3 = true;
    const last3 = Array.from({ length: 3 }, (_, i) => addYm(cur, -(i + 1))), avg = last3.reduce((s, m) => s + txs.filter((t) => t.type === 'expense' && ym(t.date) === m).reduce((a, t) => a + t.amount, 0), 0) / 3;
    if (avg > 0) { const mo = ctx.balance / avg; if (mo >= 1) got.fund1 = true; if (mo >= 3) got.fund3 = true; if (mo >= 6) got.fund6 = true; }
    if ((d.goals || []).some((g) => g.target > 0 && g.saved >= g.target)) got.goal1 = true;
    const owe = (d.debts || []).filter((x) => x.direction === 'owe'); if (owe.length && owe.every((x) => x.paid >= x.amount)) got.debtfree = true;
    if (((d.invoices && d.invoices.items) || []).length >= 10) got.scan10 = true;
    if ((M.chal || []).some((c) => c.done)) got.challenge1 = true;
    const rv = (M.review || []).filter((r) => r.done).map((r) => r.ym).sort(); let run = 0, best = 0, prev = null; rv.forEach((m) => { run = prev && addYm(prev, 1) === m ? run + 1 : 1; best = Math.max(best, run); prev = m; }); if (best >= 3) got.review3 = true;
    return got;
  }
  /** Net-worth hook value (included investments). */
  const investNW = (d, today) => (d.mods && d.mods.invest ? investTotals(d.mods.invest.holdings || [], (d.mods.loans || []), today).nw : 0);

  // ================================================================= empty data of every module (also used to upgrade old files)
  const emptyMods = () => ({
    v: 1, health: { orgs: ['AMO-CNSS', 'CNOPS', 'Private insurer', 'Mutuelle'], cfg: { sendDays: 7, waitDays: 60 }, claims: [] },
    car: { vehicles: [], fuel: [], maint: [], extra: [], rem: [] }, docs: [], cash: { counts: [] },
    ramadan: { on: false, start: '', end: '', auto: true, budget: {}, names: {}, zakat: { people: 0, per: 0 }, history: [], dismissed: '' },
    split: { groups: [] }, projects: [], loans: [], invest: { holdings: [] }, chal: [], review: [],
    prices: { pct: 10, notify: true, products: [], obs: [] }, tax: { updated: TAX_DEFAULT.updated, custom: false, deps: 0, rules: JSON.parse(JSON.stringify(TAX_DEFAULT)) },
    ach: { earned: {}, celebrate: true, show: false }, home: { hidden: [], order: [], seen: {} },
          children: { list: [] }, check: { ignored: [], monthly: true, last: '' }, templates: { list: [], dismissed: [], askAll: false }, help: { toursOff: false, done: {}, homeTour: false },
     retire: { age: 35, retireAge: 60, savings: 0, monthly: 1000, inc: 0, pension: 0, years: 25, sc: { careful: 3, medium: 5, optimistic: 7 }, ret: 5, infl: 2.5 }, afford: { plans: [] },
  });
  const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
  /** Add whatever is missing (keeps everything the user has). Rules brackets are restored when empty. */
  function fillMods(m) {
    const def = emptyMods(); m = isObj(m) ? m : {};
    (function fill(t, d) { Object.keys(d).forEach((k) => { if (t[k] === undefined || t[k] === null || (Array.isArray(d[k]) !== Array.isArray(t[k]))) t[k] = JSON.parse(JSON.stringify(d[k])); else if (isObj(d[k]) && k !== 'budget' && k !== 'names' && k !== 'earned' && k !== 'seen') fill(t[k], d[k]); }); })(m, def);
    if (!m.tax.rules.brackets.length) m.tax.rules = JSON.parse(JSON.stringify(TAX_DEFAULT));
    const r = m.tax.rules; delete r.updated; delete r.note; return m;
  }

  // ================================================================= sample data (only used in sample mode)
  function sampleMods(d, today) {
    const m = d.mods || (d.mods = emptyMods()); let n = 0; const id = (p) => p + (++n) + 'smp';
    const ago = (k) => addDays(today, -k);
    // health
    m.health.orgs = ['AMO', 'CNSS', 'Private insurance'];
    m.health.claims = [
      { id: id('hc'), org: 'CNSS', desc: 'Dr. Alaoui consultation', kind: 'doctor', paid: 300, rate: 70, expectedAmount: null, date: ago(75), sent: ago(70), number: '', status: '', txId: '', invId: '', refunds: [{ id: id('hr'), amount: 210, date: ago(40), acctId: 'a_bank', txId: '' }], atts: [], note: '' },
      { id: id('hc'), org: 'AMO', desc: 'Pharmacy', kind: 'pharmacy', paid: 480, rate: 80, expectedAmount: null, date: ago(20), sent: ago(15), number: '', status: '', txId: '', invId: '', refunds: [], atts: [], note: '' },
      { id: id('hc'), org: 'Private insurance', desc: 'Dentist', kind: 'dentist', paid: 900, rate: 60, expectedAmount: null, date: ago(9), sent: '', number: '', status: '', txId: '', invId: '', refunds: [], atts: [], note: '' },
    ];
    // car
    const vid = id('v');
    m.car.vehicles = [{ id: vid, name: 'Dacia Logan', plate: '12345-A-6', fuel: 'diesel', cv: 6, bought: '2021-05-01' }];
    m.car.fuel = [[90, 41000, 40, 11.2], [60, 41600, 38, 11.4], [30, 42300, 42, 11.3], [4, 42900, 36, 11.5]].map(([a, odo, l, p]) => ({ id: id('f'), vid, date: ago(a), liters: l, price: p, total: r2(l * p), odo, station: 'Afriquia', full: true, txId: '' }));
    m.car.maint = [{ id: id('mt'), vid, date: ago(150), kind: 'oil', km: 38000, cost: 450, garage: 'Garage Atlas', invId: '', txId: '', note: '' }];
    m.car.extra = [{ id: id('x'), vid, date: ago(120), amount: 2900, kind: 'insurance', txId: '' }];
    m.car.rem = [
      { id: id('r'), vid, kind: 'vignette', date: today.slice(0, 4) + '-01-31', everyKm: 0, everyMonths: 12, lastKm: null, lastDate: addDays(today, -340), lead: 30, amount: 700 },
      { id: id('r'), vid, kind: 'oil', date: '', everyKm: 10000, everyMonths: 0, lastKm: 38000, lastDate: '', lead: 30, amount: 450 },
    ];
    // documents (fake numbers)
    m.docs = [
      { id: id('dc'), type: 'cin', name: 'National ID', person: 'Me', number: 'AB123456', issue: addDays(today, -2000), expiry: addDays(today, 25), atts: [], note: '', lead: [90, 30, 7] },
      { id: id('dc'), type: 'passport', name: 'Passport', person: 'Me', number: 'P1234567', issue: addDays(today, -900), expiry: addDays(today, 800), atts: [], note: '', lead: [90, 30, 7] },
      { id: id('dc'), type: 'insurance', name: 'Car insurance', person: '', number: 'POL-998877', issue: addDays(today, -300), expiry: addDays(today, 70), atts: [], note: '', lead: [90, 30, 7] },
    ];
    // split
    const me = id('me'), a = id('mb'), b = id('mb');
    m.split.groups = [{ id: id('g'), name: 'Weekend trip', cur: 'MAD', me, acct: 'a_bank', cat: '', mode: 'share', closed: false, debtIds: [],
      members: [{ id: me, name: 'Me' }, { id: a, name: 'Karim' }, { id: b, name: 'Salma' }],
      expenses: [{ id: id('e'), paidBy: me, amount: 900, date: ago(6), note: 'Hotel', mode: 'equal', members: [me, a, b], parts: {}, invId: '', txId: '' },
        { id: id('e'), paidBy: a, amount: 450, date: ago(5), note: 'Dinner', mode: 'equal', members: [me, a, b], parts: {}, invId: '', txId: '' }], settlements: [] }];
    // project
    const pid = id('p');
    m.projects = [{ id: pid, name: 'Kitchen renovation', type: 'renovation', budget: 30000, start: ago(30), end: addDays(today, 90), color: '#f59e0b', goalId: '', done: false,
      lines: [{ id: id('l'), name: 'Materials', planned: 15000, manual: 5000, supplier: 'Bricoma', deadline: addDays(today, 2), paid: false, deposit: 0, txIds: [] },
        { id: id('l'), name: 'Labor', planned: 10000, manual: 0, supplier: '', deadline: addDays(today, 40), paid: false, deposit: 0, txIds: [] }] }];
    // loan
    m.loans = [{ id: id('ln'), lender: 'Home loan', kind: 'mortgage', amount: 600000, rate: 4.5, months: 240, start: addDays(today, -400), payment: 0, insurance: 0, extraMonthly: 0, acctId: 'a_bank', catId: '', recId: '', autoExpense: false, bank: { balance: null, paidCount: 0, nextDate: '' } }];
    // investments
    m.invest.holdings = [{ id: id('h'), type: 'stock', name: 'Maroc Telecom', ticker: 'IAM', qty: 40, buyPrice: 95, buyDate: ago(200), fees: 40, include: true, loanId: '', note: '',
      prices: [{ date: ago(60), price: 98 }, { date: ago(45), price: 101 }], dividends: [], sales: [] }];
    // challenge
    m.chal = [{ id: id('ch'), kind: 'weeks52', name: '52-week challenge', start: ago(21), end: '', target: 0, step: 10, reverse: false, cats: [], acctId: 'a_bank', savAcct: 'a_save', goalId: '', round: 10, freq: 'month', weeksDone: [1, 2, 3], log: [] }];
    // prices
    const pm = id('pd'), pm2 = id('pd');
    m.prices.products = [{ id: pm, name: 'Milk 1L', key: productKey('Milk 1L'), alias: [], unit: 'L', watch: true }, { id: pm2, name: 'Sunflower oil 1L', key: productKey('Sunflower oil 1L'), alias: [], unit: 'L', watch: true }];
    m.prices.obs = [[200, pm, 7.2], [100, pm, 7.5], [10, pm, 8.2], [180, pm2, 17], [20, pm2, 18.5]].map(([k, p, v]) => ({ id: id('o'), pid: p, date: ago(k), shop: 'Marjane', price: v, src: 'manual' }));
    // children, quick templates, retirement defaults (1.9)
    const yr = Number(today.slice(0, 4)), kid = id('kd');
    m.children = { list: [{ id: kid, name: 'Yassine', birth: (yr - 8) + '-03-14', color: '#6366f1', acctId: 'a_save', back: true, bday: true, goals: [{ id: id('kg'), name: 'School supplies', target: 1500, saved: 400, deadline: yr + '-09-01' }] }] };
    (d.transactions || []).filter((x) => x.type === 'expense' && /^c_(education|family|health)$/.test(x.categoryId)).slice(0, 8).forEach((x) => { x.child = kid; });
    m.templates = { list: [{ id: id('tp'), name: 'Coffee', type: 'expense', amount: 15, categoryId: 'c_food', accountId: 'a_cash', note: 'Coffee', method: 'cash', ask: false, child: '' }, { id: id('tp'), name: 'Taxi', type: 'expense', amount: 25, categoryId: 'c_transport', accountId: 'a_cash', note: 'Taxi', method: 'cash', ask: true, child: '' }], dismissed: [], askAll: false };
    return m;
  }

  return {
    emptyMods, fillMods, sampleMods, addDays, days, addMonthsDate, addYm, r2, cents,
    CLAIM_STATUS, received, expected, claimStatus, healthStats, healthDue,
    fuelFill, carStats, carDue, DENOMS, cashTotal,
    ramadanStart, ramadanNext, ramadanSuggest, zakatFitr, RAMADAN_CATS,
    splitShares, splitBalances, settleUp, myShare, projectTotals, PROJECT_TEMPLATES,
    loanPayment, loanSchedule, loanStatus, loanWhatIf, lastPrice, holdingStats, priceStale, investTotals, investNW,
    weekAmounts, roundUp, productKey, priceStats, TAX_DEFAULT, salaryFromGross, salaryFromNet,
    periodNumbers, yearReview, suggestBudget, BADGES, maxStreak, achievements,
  };
});
