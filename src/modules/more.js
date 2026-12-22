/**
 * MyMoney 1.9 pure logic: retirement simulator, "Can I afford it?", children, transaction templates.
 * Works in the browser (window.MoreLogic) and in Node (tests, notification rules). No advice: simple estimates.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MoreLogic = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
  const pad = (n) => String(n).padStart(2, '0');
  const ymAdd = (ym, n) => { let y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7)) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return `${y}-${pad(m + 1)}`; };
  const dayDiff = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);

  // ================================================================= retirement
  /** p: {age, retireAge, savings, monthly, inc (% yearly increase of the monthly saving), ret (% yearly return), infl (% yearly), pension (monthly, today's money), years (payout length)} */
  function retire(p) {
    const age = Math.max(0, Math.floor(p.age)), end = Math.max(age, Math.floor(p.retireAge)), n = end - age;
    const mr = Math.pow(1 + (p.ret || 0) / 100, 1 / 12) - 1, inf = (p.infl || 0) / 100, inc = (p.inc || 0) / 100;
    let bal = Math.max(0, Number(p.savings) || 0), contrib = Math.max(0, Number(p.savings) || 0), mo = Math.max(0, Number(p.monthly) || 0);
    const rows = [{ age, year: 0, balance: r2(bal), real: r2(bal), contributed: r2(contrib) }];
    for (let y = 1; y <= n; y++) {
      for (let m = 0; m < 12; m++) { bal = bal * (1 + mr) + mo; contrib += mo; }
      mo *= 1 + inc;
      rows.push({ age: age + y, year: y, balance: r2(bal), real: r2(bal / Math.pow(1 + inf, y)), contributed: r2(contrib) });
    }
    const last = rows[rows.length - 1], N = Math.max(1, Math.floor(p.years || 25)) * 12;
    // monthly income from the capital over N years (the capital keeps earning the same return, net of nothing else)
    const income = mr > 0 ? (last.balance * mr) / (1 - Math.pow(1 + mr, -N)) : last.balance / N;
    const incomeReal = income / Math.pow(1 + inf, n);
    const pension = Math.max(0, Number(p.pension) || 0);
    return { years: n, rows, nominal: last.balance, real: last.real, contributed: last.contributed, gain: r2(last.balance - last.contributed),
      income: r2(income), incomeReal: r2(incomeReal), pension: r2(pension), totalIncome: r2(income + pension * Math.pow(1 + inf, n)), totalIncomeReal: r2(incomeReal + pension) };
  }
  /** Three scenarios side by side: only the return changes. */
  function retireScenarios(p, sc) { return ['careful', 'medium', 'optimistic'].map((k) => ({ key: k, ret: sc[k], res: retire(Object.assign({}, p, { ret: sc[k] })) })); }

  // ================================================================= can I afford it?
  /**
   * in: {price, months (1 = pay now), today 'YYYY-MM-DD', balance (chosen account now), minBalance (alert threshold, 0 if none),
   *      net (average monthly net cash flow of ALL accounts, may be negative), flows [{date, amount}] (known future +/-, e.g. bills, salary, planned),
   *      budget {limit, spent} | null, goals [{id, name, remaining, monthly}], emergency {monthsNow, target, monthlySpend, liquid},
   *      extraPlanned [{date, amount}] (earlier "planned expenses")}
   * out: {level: 'green'|'orange'|'red', reasons: [{k, ...}], minBalance, minMonth, payment, goals: [{id, name, delay}], waitMonths, saveMore}
   */
  function afford(inp) {
    const months = Math.max(1, Math.floor(inp.months || 1)), price = Math.max(0, Number(inp.price) || 0), pay = r2(price / months);
    const horizon = Math.max(12, months + 3), minB = Number(inp.minBalance) || 0, startYm = inp.today.slice(0, 7);
    const flows = (inp.flows || []).concat(inp.extraPlanned || []);
    /** Lowest balance over the next months when the first payment is made after "delay" months (0 = now). */
    const run = (delay) => {
      let bal = Number(inp.balance) || 0; if (months === 1 && delay === 0) bal -= price;
      let min = bal, minM = 0;
      for (let m = 1; m <= horizon + delay; m++) {
        const ym = ymAdd(startYm, m), fl = flows.filter((f) => f.date.slice(0, 7) === ym);
        bal += (inp.net || 0) + fl.reduce((s, f) => s + f.amount, 0);
        if (months === 1) { if (delay > 0 && m === delay) bal -= price; } else if (m > delay && m <= delay + months) bal -= pay;
        if (bal < min) { min = bal; minM = m; }
      }
      return { min: r2(min), minM };
    };
    const nowPay = months === 1 ? price : 0, after = (Number(inp.balance) || 0) - nowPay;
    const cur = run(0), min = cur.min, minM = cur.minM;
    const reasons = []; let level = 'green';
    const bump = (l) => { if (l === 'red' || (l === 'orange' && level === 'green')) level = l; };
    if (min < 0) { bump('red'); reasons.push({ k: 'below0', month: minM, amt: r2(-min) }); }
    else if (min < minB) { bump('orange'); reasons.push({ k: 'belowAlert', month: minM, amt: r2(minB - min) }); }
    if (inp.budget && inp.budget.limit > 0) {
      const spend = months === 1 ? price : pay;
      if (inp.budget.spent + spend > inp.budget.limit) { bump('orange'); reasons.push({ k: 'budget', over: r2(inp.budget.spent + spend - inp.budget.limit) }); }
    }
    const goals = (inp.goals || []).map((g) => {
      const c = g.monthly || 0; if (g.remaining <= 0) return { id: g.id, name: g.name, delay: 0 };
      if (c <= 0) return { id: g.id, name: g.name, delay: 0, none: true };
      const base = g.remaining / c; let nxt;
      if (months === 1) nxt = (g.remaining + price) / c; else nxt = c > pay ? g.remaining / (c - pay) : Infinity;
      return { id: g.id, name: g.name, delay: nxt === Infinity ? -1 : Math.max(0, Math.ceil(nxt - base)) };
    });
    const slowed = goals.filter((g) => g.delay !== 0 && !g.none);
    if (slowed.length) { bump('orange'); reasons.push({ k: 'goals', list: slowed.map((g) => ({ name: g.name, delay: g.delay })) }); }
    if (inp.emergency && inp.emergency.monthlySpend > 0) {
      const liquid = inp.emergency.liquid - (months === 1 ? price : 0), mnow = inp.emergency.liquid / inp.emergency.monthlySpend, mafter = liquid / inp.emergency.monthlySpend;
      if (mafter < inp.emergency.target && mnow >= inp.emergency.target) { bump('orange'); reasons.push({ k: 'emergency', after: r2(mafter), target: inp.emergency.target }); }
      else if (mafter < inp.emergency.target) reasons.push({ k: 'emergencyLow', after: r2(mafter), target: inp.emergency.target });
    }
    // what would make it possible: wait N months, or save X per month
    let waitMonths = null, saveMore = null;
    if (level !== 'green') {
      for (let w = 1; w <= 24; w++) { if (run(w).min >= Math.max(0, minB)) { waitMonths = w; break; } }
      const gap = Math.max(0, Math.max(0, minB) - min); if (gap > 0) saveMore = r2(gap / Math.max(1, Math.min(12, months === 1 ? 6 : months)));
    }
    return { level, reasons, minBalance: min, minMonth: minM, payment: pay, now: nowPay, goals, waitMonths, saveMore, balanceAfter: r2(after) };
  }

  // ================================================================= children
  /** Spending of one child: by category and by month for a year, plus totals (transactions carry tx.child). */
  function childStats(txs, childId, year, ym) {
    const mine = txs.filter((t) => t.type === 'expense' && t.child === childId);
    const byCat = {}, byMonth = Array(12).fill(0); let yearTotal = 0, monthTotal = 0;
    mine.forEach((t) => {
      if (t.date.slice(0, 4) !== String(year)) return;
      byCat[t.categoryId] = r2((byCat[t.categoryId] || 0) + t.amount); byMonth[Number(t.date.slice(5, 7)) - 1] = r2(byMonth[Number(t.date.slice(5, 7)) - 1] + t.amount); yearTotal = r2(yearTotal + t.amount);
      if (ym && t.date.slice(0, 7) === ym) monthTotal = r2(monthTotal + t.amount);
    });
    return { byCat, byMonth, yearTotal, monthTotal, count: mine.length };
  }
  /** Monthly amount needed to reach a child's goal by its deadline. */
  function childGoalNeed(g, today) {
    const left = Math.max(0, (g.target || 0) - (g.saved || 0)); if (!g.deadline) return { left, monthly: null, months: null };
    const months = Math.max(1, Math.ceil(dayDiff(today, g.deadline) / 30.4375));
    return { left: r2(left), monthly: dayDiff(today, g.deadline) < 0 ? null : r2(left / months), months };
  }
  /** Next birthday (YYYY-MM-DD) and next "rentree" (15 Aug) on or after today. */
  function nextBirthday(birth, today) {
    if (!birth) return null; const md = birth.slice(5); let y = Number(today.slice(0, 4)); let d = `${y}-${md}`;
    if (md === '02-29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) d = `${y}-02-28`;
    if (d < today) { y++; d = `${y}-${md}`; if (md === '02-29' && !(y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0))) d = `${y}-02-28`; }
    return d;
  }
  const nextRentree = (today) => { const y = Number(today.slice(0, 4)); return `${y}-08-15` >= today ? `${y}-08-15` : `${y + 1}-08-15`; };

  // ================================================================= templates
  const tkey = (t) => [t.type, Math.round(t.amount * 100), t.categoryId, t.accountId, String(t.note || '').trim().toLowerCase()].join('|');
  /** Identical entries that happened 3+ times and are not yet a template (and were not dismissed). */
  function suggestTemplates(txs, templates, dismissed) {
    const have = new Set(templates.map((x) => tkey({ type: x.type, amount: x.amount, categoryId: x.categoryId, accountId: x.accountId, note: x.note })));
    const dis = new Set(dismissed || []), map = {};
    txs.forEach((t) => { if (t.type === 'transfer' || t.adjust || t.recurringId) return; const k = tkey(t); (map[k] = map[k] || { key: k, count: 0, sample: t }).count++; });
    return Object.values(map).filter((x) => x.count >= 3 && !have.has(x.key) && !dis.has(x.key)).sort((a, b) => b.count - a.count).slice(0, 5);
  }

  return { retire, retireScenarios, afford, childStats, childGoalNeed, nextBirthday, nextRentree, tkey, suggestTemplates, ymAdd };
});
