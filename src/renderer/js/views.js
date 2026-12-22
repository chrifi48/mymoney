/**
 * MyMoney views: each function returns a Safe HTML fragment for one page.
 * Pure rendering - all state lives in App.S, all behaviour in app.js (event delegation via data-act).
 */
(function (root) {
  'use strict';
  const { html, raw, money, money0, num, pct, dateFmt, monthLabel } = UI;
  const D = () => App.S.data;
  const TODAY = () => Core.today();

  // ---------- names & small fragments ----------
  const catName = (c) => (c ? (c.name || t('cat.' + c.key)) : t('cat.none'));
  const acctName = (a) => (a ? (a.name || t('acct.' + a.type)) : '?');
  const catById = (id) => D().categories.find((c) => c.id === id);
  const acctById = (id) => D().accounts.find((a) => a.id === id);
  const catChip = (c) => html`<span class="chip" data-c="${c ? c.color : '#64748b'}"><span class="chip-ic">${c ? c.icon : '❔'}</span>${catName(c)}</span>`;
  const sum = (arr, f) => Core.round2(arr.reduce((s, x) => s + f(x), 0));
  const pageHead = (title, actions) => html`<div class="page-head"><h1>${title}</h1><div class="head-actions">${actions}</div></div>`;
  const empty = (msg) => html`<div class="empty">${msg}</div>`;
  const bar = (p, level) => html`<div class="bar" role="progressbar" aria-label="${t('a11y.progress')}" aria-valuenow="${Math.round(p)}" aria-valuemin="0" aria-valuemax="100"><span class="${level || 'ok'}" data-w="${Math.min(100, Math.max(0, p)).toFixed(1)}"></span></div>`;
  const stat = (label, value, cls, sub) => html`<div class="card stat"><div class="stat-label">${label}</div><div class="stat-value ${cls || ''}">${value}</div>${sub ? html`<div class="stat-sub">${sub}</div>` : ''}</div>`;
  const dueText = (date, today) => {
    const n = Core.daysBetween(today, date);
    return n < 0 ? t('due.overdue', { n: -n }) : n === 0 ? t('due.today') : n === 1 ? t('due.tomorrow') : t('due.in', { n });
  };
  const methodLabel = (m) => t('method.' + (m || 'bank'));

  function txRow(tx, withActions) {
    const isT = tx.type === 'transfer';
    const c = catById(tx.categoryId);
    const sign = tx.type === 'income' ? '+' : tx.type === 'expense' ? '−' : '';
    const acct = isT ? `${acctName(acctById(tx.accountId))} → ${acctName(acctById(tx.toAccountId))}` : acctName(acctById(tx.accountId));
    return html`<tr>
      <td class="nowrap muted">${dateFmt(tx.date)}</td>
      <td>${tx.gold ? html`<span class="chip" data-c="#d4a017"><span class="chip-ic">🪙</span>${t('nav.gold')}</span>` : isT ? html`<span class="chip" data-c="#64748b"><span class="chip-ic">🔁</span>${t('tx.transfer')}</span>` : catChip(c)}</td>
      <td class="note">${tx.note || ''}${tx.voice ? html` <button type="button" class="vn-play" data-act="vn-play" data-id="${tx.id}" aria-label="${t('vn.play')}" title="${t('vn.play')}">${App.mods ? App.mods.icon('play') : '▶'}</button>` : ''}${tx.attachments && tx.attachments.length ? html` <span class="tag" title="${t('att.title')}">📎${tx.attachments.length}</span>` : ''}${tx.recurringId ? html` <span class="tag" title="${t('tx.recurring')}">↻</span>` : ''}</td>
      <td class="muted hide-sm">${acct}</td>
      <td class="muted hide-sm">${isT ? '' : methodLabel(tx.method)}</td>
      <td class="amt ${isT ? 'transfer' : tx.type}">${sign}${money(tx.amount)}</td>
      ${withActions ? html`<td class="row-actions"><button class="icon-btn" data-act="edit-tx" data-id="${tx.id}" title="${t('edit')}">✎</button><button class="icon-btn" data-act="del-tx" data-id="${tx.id}" title="${t('delete')}">🗑</button></td>` : ''}
    </tr>`;
  }

  // ======================================================================
  // DASHBOARD
  // ======================================================================
  function dashboard() {
    const d = D(), today = TODAY(), ym = Core.ymOf(today);
    const st = Core.monthStats(d, ym);
    const sal = Core.getSalary(d);
    const salaryNow = Core.round2(st.incomeByCategory.c_salary || 0);
    // salary still to come this month counts as expected income, so 'money left' is not misleadingly negative before payday
    const nextSal = sal ? Core.nextOccurrence(sal, today) : null;
    const pendingSalary = sal && !salaryNow && nextSal && Core.ymOf(nextSal) === ym ? sal.amount : 0;
    const expectedIncome = Core.round2(st.income + pendingSalary);
    const left = Core.round2(expectedIncome - st.expense);
    const savedTx = d.transactions.filter((x) => x.type === 'transfer' && Core.ymOf(x.date) === ym && x.date <= today
      && (acctById(x.toAccountId) || {}).type === 'savings' && (acctById(x.accountId) || {}).type !== 'savings');
    const savedNow = sum(savedTx, (x) => x.amount);
    const safe = Core.safeToSpend(d, today);
    const net = Core.netWorth(d, today);

    // spending by category (top 7 + "others")
    const cats = Object.entries(st.byCategory).sort((a, b) => b[1] - a[1]);
    const top = cats.slice(0, 7).map(([id, v]) => ({ label: catName(catById(id)), value: v, color: (catById(id) || {}).color || '#64748b' }));
    const rest = cats.slice(7).reduce((s, [, v]) => s + v, 0);
    if (rest > 0) top.push({ label: t('dash.others'), value: rest, color: '#94a3b8' });
    const months = Core.lastMonths(d, ym, 12);
    const labels = months.map((m) => monthLabel(m.ym, true));
    const recent = Core.filterTransactions(d, {}).slice(0, 8);
    const ups = Core.upcoming(d, today, 30).slice(0, 8);
    const alerts = Core.budgetStatus(d, ym).filter((b) => b.level !== 'ok');

    return html`
      ${App.mods && App.mods.launcher ? App.mods.launcher() : ''}
      ${pageHead(t('nav.dashboard') + ' · ' + monthLabel(ym), html`<button class="btn ghost" data-act="inv-scan">🧾 ${t('inv.scan')}</button>${App.mods && App.mods.affordBtn ? App.mods.affordBtn() : ''}<button class="btn primary" data-act="add-tx">＋ ${t('add')}</button>`)}
      ${d.settings.sample ? html`<div class="banner info">${t('dash.sample')} <button class="link" data-act="reset">${t('set.startFresh')}</button></div>` : ''}
      ${alerts.map((b) => html`<div class="banner ${b.level === 'over' ? 'danger' : 'warn'}">${b.level === 'over' ? '🚨' : '⚠️'} ${t(b.level === 'over' ? 'budget.over' : 'budget.warn', { cat: catName(catById(b.categoryId)), pct: num(b.pct) })}</div>`)}
      <div class="grid stats">
        ${stat(t('dash.salary'), money(salaryNow || (sal ? sal.amount : 0)), 'income',
          salaryNow ? t('dash.received') : sal ? t('dash.expected', { date: dateFmt(Core.nextOccurrence(sal, today) || '') }) : html`<button class="link" data-act="edit-salary">${t('dash.setSalary')}</button>`)}
        ${stat(t('dash.spent'), money(st.expense), 'expense', t('dash.ofIncome', { income: money0(expectedIncome) }))}
        ${stat(t('dash.left'), money(left), left >= 0 ? 'income' : 'expense', t('dash.leftSub'))}
        ${stat(t('dash.saved'), money(savedNow), 'saving', t('dash.savedSub'))}
        ${stat(t('dash.netWorth'), money(net), '', t('dash.netSub', { n: d.accounts.length }))}
        ${stat(t('dash.safe'), money(safe.perDay), 'safe', t('dash.safeSub', { days: safe.days, date: dateFmt(safe.nextPayday, { day: 'numeric', month: 'short' }) }))}
      </div>
      ${Views.goldDash ? Views.goldDash() : ''}
      <div class="grid two">
        <section class="card"><h2>${t('dash.byCategory')}</h2>
          ${top.length ? html`<div class="donut-wrap">${UI.donut(top, money0(st.expense), t('dash.spent'))}
            <ul class="legend">${top.map((i) => html`<li><i data-bg="${i.color}"></i><span>${i.label}</span><b>${money0(i.value)}</b><em>${pct((i.value / st.expense) * 100)}</em></li>`)}</ul></div>` : empty(t('dash.noSpend'))}
        </section>
        <section class="card"><h2>${t('dash.trend')}</h2>
          ${UI.lineChart([{ name: t('income'), color: 'var(--green)', values: months.map((m) => m.income) }, { name: t('expense'), color: 'var(--red)', values: months.map((m) => m.expense) }], labels)}
          <div class="key"><span><i class="dot-green"></i>${t('income')}</span><span><i class="dot-red"></i>${t('expense')}</span></div>
        </section>
      </div>
      <div class="grid two">
        <section class="card"><h2>${t('dash.recent')} <button class="link" data-act="nav" data-view="transactions">${t('dash.viewAll')}</button></h2>
          ${recent.length ? html`<table class="tbl compact"><tbody>${recent.map((x) => txRow(x, false))}</tbody></table>` : empty(t('tx.none'))}
        </section>
        <section class="card"><h2>${t('dash.upcoming')}</h2>
          ${ups.length ? html`<ul class="list">${ups.map((u) => {
            const c = catById(u.categoryId);
            const name = u.kind === 'bill' ? (u.note || catName(c)) : u.note;
            return html`<li><span class="list-ic">${u.kind === 'bill' ? (c ? c.icon : '🧾') : '🤝'}</span>
              <div class="grow"><b>${name}</b><div class="muted small">${u.kind === 'debt-owed' ? t('debt.theyOwe') + ' · ' : ''}${dateFmt(u.date)} · <span class="${u.overdue ? 'neg' : ''}">${dueText(u.date, today)}</span></div></div>
              <span class="amt ${u.kind === 'debt-owed' ? 'income' : 'expense'}">${money(u.amount)}</span></li>`;
          })}</ul>` : empty(t('dash.noUpcoming'))}
        </section>
      </div>`;
  }

  // ======================================================================
  // TRANSACTIONS
  // ======================================================================
  function txFilterFn() {
    const f = App.S.filters;
    return Core.filterTransactions(D(), Object.assign({}, f, { catName }));
  }
  /** The table + totals (re-rendered alone while typing in filters). */
  function txList() {
    const all = txFilterFn(), shown = all.slice(0, App.S.txLimit);
    const inc = sum(all.filter((x) => x.type === 'income'), (x) => x.amount), exp = sum(all.filter((x) => x.type === 'expense'), (x) => x.amount);
    return html`<div class="totals"><span>${t('tx.count', { n: all.length })}</span><span class="income">＋ ${money(inc)}</span><span class="expense">− ${money(exp)}</span><span>${t('tx.net')}: <b class="${inc - exp >= 0 ? 'income' : 'expense'}">${money(inc - exp)}</b></span></div>
      ${shown.length ? html`<div class="table-wrap"><table class="tbl"><thead><tr><th>${t('f.date')}</th><th>${t('f.category')}</th><th>${t('f.note')}</th><th class="hide-sm">${t('f.account')}</th><th class="hide-sm">${t('f.method')}</th><th class="r">${t('f.amount')}</th><th></th></tr></thead>
        <tbody>${shown.map((x) => txRow(x, true))}</tbody></table></div>
        ${all.length > shown.length ? html`<div class="center"><button class="btn ghost" data-act="more-tx">${t('tx.more', { n: all.length - shown.length })}</button></div>` : ''}` : (Object.values(App.S.filters || {}).some((v) => v) ? App.ux.noResults('clear-filters') : App.ux.empty({ art: 'tx', title: t('em.tx.t'), text: t('em.tx.d'), label: t('em.tx.b'), act: 'add-tx', help: 'transactions' }))}`;
  }
  function transactions() {
    const d = D(), f = App.S.filters;
    const catOpts = (kind) => d.categories.filter((c) => c.kind === kind).map((c) => html`<option value="${c.id}" ${f.cat === c.id ? 'selected' : ''}>${c.icon} ${catName(c)}</option>`);
    return html`
      ${pageHead(t('nav.transactions'), html`<button class="btn ghost" data-act="inv-scan">🧾 ${t('inv.scan')}</button><button class="btn ghost" data-act="im-open">⬆ ${t('tx.import')}</button><button class="btn ghost" data-act="export-csv">⬇ CSV</button><button class="btn primary" data-act="add-tx">＋ ${t('add')}</button>`)}
      ${App.mods && App.mods.txBar ? App.mods.txBar() : ''}
      <div class="card filters" id="tx-filters">
        <input type="search" id="tx-search" data-filter="q" placeholder="🔍 ${t('tx.search')}" value="${f.q}" autocomplete="off">
        <select data-filter="type" aria-label="${t('tx.allTypes')}"><option value="">${t('tx.allTypes')}</option>${['income', 'expense', 'transfer'].map((k) => html`<option value="${k}" ${f.type === k ? 'selected' : ''}>${t('tx.' + k)}</option>`)}<option value="gold" ${f.type === 'gold' ? 'selected' : ''}>🪙 ${t('nav.gold')}</option></select>
        <select data-filter="cat" aria-label="${t('tx.allCats')}"><option value="">${t('tx.allCats')}</option><optgroup label="${t('expense')}">${catOpts('expense')}</optgroup><optgroup label="${t('income')}">${catOpts('income')}</optgroup></select>
        <select data-filter="acct" aria-label="${t('tx.allAccts')}"><option value="">${t('tx.allAccts')}</option>${d.accounts.map((a) => html`<option value="${a.id}" ${f.acct === a.id ? 'selected' : ''}>${acctName(a)}</option>`)}</select>
        <label class="inline">${t('tx.from')}<input type="date" data-filter="from" value="${f.from}"></label>
        <label class="inline">${t('tx.to')}<input type="date" data-filter="to" value="${f.to}"></label>
        <input type="number" min="0" step="any" data-filter="min" placeholder="${t('tx.min')}" value="${f.min}">
        <input type="number" min="0" step="any" data-filter="max" placeholder="${t('tx.max')}" value="${f.max}">
        <button class="btn ghost" data-act="clear-filters">✕ ${t('tx.clear')}</button>
      </div>
      <section class="card" id="tx-list">${txList()}</section>`;
  }

  // ======================================================================
  // ACCOUNTS
  // ======================================================================
  function accounts() {
    const d = D(), today = TODAY(), net = Core.netWorth(d, today);
    return html`
      ${pageHead(t('nav.accounts'), html`<button class="btn ghost" data-act="transfer">🔁 ${t('acct.transfer')}</button><button class="btn primary" data-act="add-account">＋ ${t('acct.add')}</button>`)}
      <div class="card hero"><div class="stat-label">${t('dash.netWorth')}</div><div class="stat-value big ${net >= 0 ? 'income' : 'expense'}">${money(net)}</div><div class="muted">${t('acct.netSub')}</div></div>
      <div class="grid cards">${d.accounts.map((a) => {
        const b = Core.accountBalance(d, a.id, today);
        return html`<div class="card acct" data-c="${a.color}">
          <div class="acct-top"><span class="acct-ic">${{ cash: '💵', bank: '🏦', savings: '🐖', wallet: '📱', gold: '🪙', asset: '🏠' }[a.type] || '💰'}</span>
            <div class="grow"><b>${acctName(a)}</b><div class="muted small">${t('acct.' + a.type + 'T')}</div></div>
            ${App.mods && App.mods.cashButton ? App.mods.cashButton(a) : ''}<button class="icon-btn" data-act="edit-account" data-id="${a.id}" title="${t('edit')}">✎</button><button class="icon-btn" data-act="del-account" data-id="${a.id}" title="${t('delete')}">🗑</button></div>
          <div class="stat-value ${b >= 0 ? '' : 'expense'}">${money(b)}</div>
          ${Views.goldAcctNote ? Views.goldAcctNote(a) : ''}
          <button class="link" data-act="acct-tx" data-id="${a.id}">${t('acct.viewTx')} →</button></div>`;
      })}</div>`;
  }

  // ======================================================================
  // BUDGET
  // ======================================================================
  function budgetRow(c, stats) {
    const d = D(), budget = d.budgets[c.id] || 0, spent = Core.round2(stats.byCategory[c.id] || 0);
    const p = budget > 0 ? (spent / budget) * 100 : 0, level = p >= 100 ? 'over' : p >= 80 ? 'warn' : 'ok';
    return html`<div class="brow" data-cat="${c.id}">
      <div class="brow-name">${catChip(c)}</div>
      <input type="number" min="0" step="any" data-budget="${c.id}" value="${budget || ''}" placeholder="${t('budget.set')}" aria-label="${t('budget.monthly')}: ${catName(c)}">
      <div class="brow-bar">${budget > 0 ? html`${bar(p, level)}<div class="small muted">${money0(spent)} / ${money0(budget)} · <span class="${level === 'ok' ? '' : level === 'warn' ? 'warn-t' : 'neg'}">${budget - spent >= 0 ? t('budget.left', { v: money0(budget - spent) }) : t('budget.exceeded', { v: money0(spent - budget) })}</span> · ${pct(p)}</div>` : html`<div class="small muted">${t('dash.spent')}: ${money0(spent)}</div>`}</div>
    </div>`;
  }
  function budgetSummary() {
    const d = D(), ym = App.S.budgetYm, stats = Core.monthStats(d, ym);
    const total = sum(Object.keys(d.budgets).filter((id) => catById(id)), (id) => d.budgets[id]);
    const spentBudgeted = sum(Object.keys(d.budgets).filter((id) => catById(id) && d.budgets[id] > 0), (id) => stats.byCategory[id] || 0);
    const p = total > 0 ? (spentBudgeted / total) * 100 : 0;
    const sal = Core.getSalary(d), salary = sal ? sal.amount : stats.income;
    const r = Core.rule503020(d, ym, salary);
    const rows = [['needs', 'needs'], ['wants', 'wants'], ['savings', 'savings']].map(([k]) => {
      const sg = r.suggested[k], ac = r.actual[k], pp = sg > 0 ? (ac / sg) * 100 : 0;
      const bad = k === 'savings' ? false : pp > 100;
      return html`<div class="rule"><div class="rule-h"><b>${t('rule.' + k)}</b><span class="muted small">${k === 'needs' ? '50%' : k === 'wants' ? '30%' : '20%'}</span></div>
        <div class="rule-v">${money0(ac)} <span class="muted">/ ${money0(sg)}</span></div>${bar(k === 'savings' ? pp : pp, k === 'savings' ? 'ok' : bad ? 'over' : pp >= 80 ? 'warn' : 'ok')}</div>`;
    });
    return html`<div class="card"><h2>${t('budget.total')}</h2>
        <div class="stat-value">${money(spentBudgeted)} <span class="muted small">/ ${money(total)}</span></div>${bar(p, p >= 100 ? 'over' : p >= 80 ? 'warn' : 'ok')}</div>
      <div class="card"><h2>${t('rule.title')}</h2><p class="muted small">${t('rule.desc', { salary: money0(salary) })}</p><div class="grid three">${rows}</div></div>`;
  }
  function budget() {
    const d = D(), ym = App.S.budgetYm, stats = Core.monthStats(d, ym);
    return html`
      ${pageHead(t('nav.budget'), html`<div class="stepper"><button class="icon-btn" data-act="budget-prev" aria-label="prev">‹</button><b>${monthLabel(ym)}</b><button class="icon-btn" data-act="budget-next" aria-label="next">›</button></div>`)}
      <div class="grid two" id="budget-summary">${budgetSummary()}</div>
      <section class="card"><h2>${t('budget.perCat')}</h2><p class="muted small">${t('budget.hint')}</p>
        <div class="brows" id="budget-rows">${d.categories.filter((c) => c.kind === 'expense').map((c) => budgetRow(c, stats))}</div></section>`;
  }

  // ======================================================================
  // GOALS
  // ======================================================================
  function goals() {
    const d = D(), today = TODAY();
    return html`
      ${pageHead(t('nav.goals'), html`<button class="btn primary" data-act="add-goal">＋ ${t('goal.add')}</button>`)}
      ${d.goals.length ? html`<div class="grid cards">${d.goals.map((g) => {
        const p = Core.goalPlan(g, today);
        return html`<div class="card goal">
          <div class="acct-top"><span class="acct-ic">🎯</span><div class="grow"><b>${g.name}</b><div class="muted small">${g.deadline ? t('goal.by', { date: dateFmt(g.deadline, { month: 'long', year: 'numeric' }) }) : t('goal.noDeadline')}</div></div>
            <button class="icon-btn" data-act="edit-goal" data-id="${g.id}" title="${t('edit')}">✎</button><button class="icon-btn" data-act="del-goal" data-id="${g.id}" title="${t('delete')}">🗑</button></div>
          <div class="stat-value">${money0(g.saved)} <span class="muted small">/ ${money0(g.target)}</span></div>
          ${bar(p.pct, p.done ? 'ok' : 'ok')}
          <div class="small muted">${pct(p.pct)} · ${t('goal.remaining', { v: money0(p.remaining) })}</div>
          <div class="goal-plan ${p.overdue ? 'neg' : ''}">${p.done ? '🎉 ' + t('goal.done') : p.overdue ? '⏰ ' + t('goal.overdue') : p.monthly != null ? '📅 ' + t('goal.perMonth', { v: money0(p.monthly), n: p.months }) : ''}</div>
          <button class="btn ghost full" data-act="fund-goal" data-id="${g.id}">＋ ${t('goal.addFunds')}</button></div>`;
      })}</div>` : App.ux.empty({ art: 'goal', title: t('em.goal.t'), text: t('em.goal.d'), label: t('em.goal.b'), act: 'add-goal', help: 'goals' })}`;
  }

  // ======================================================================
  // DEBTS
  // ======================================================================
  function debtCard(x, today) {
    const left = Core.round2(x.amount - x.paid), p = x.amount > 0 ? (x.paid / x.amount) * 100 : 0, settled = left <= 0;
    return html`<div class="card debt ${settled ? 'settled' : ''}">
      <div class="acct-top"><div class="grow"><b>${x.person}</b>${x.note ? html`<div class="muted small">${x.note}</div>` : ''}</div>
        <button class="icon-btn" data-act="edit-debt" data-id="${x.id}" title="${t('edit')}">✎</button><button class="icon-btn" data-act="del-debt" data-id="${x.id}" title="${t('delete')}">🗑</button></div>
      <div class="stat-value ${x.direction === 'owe' ? 'expense' : 'income'}">${money(left)} <span class="muted small">/ ${money0(x.amount)}</span></div>
      ${bar(p, 'ok')}
      <div class="small ${!settled && x.due && x.due < today ? 'neg' : 'muted'}">${settled ? '✅ ' + t('debt.settled') : x.due ? '⏰ ' + dateFmt(x.due) + ' · ' + dueText(x.due, today) : t('debt.noDue')}</div>
      ${settled ? '' : html`<button class="btn ghost full" data-act="pay-debt" data-id="${x.id}">${x.direction === 'owe' ? t('debt.pay') : t('debt.receive')}</button>`}</div>`;
  }
  function debts() {
    const d = D(), today = TODAY();
    const owe = d.debts.filter((x) => x.direction === 'owe'), owed = d.debts.filter((x) => x.direction === 'owed');
    const totOwe = sum(owe, (x) => x.amount - x.paid), totOwed = sum(owed, (x) => x.amount - x.paid);
    return html`
      ${pageHead(t('nav.debts'), html`<button class="btn ghost" data-act="nav" data-view="loans">${t('m.loans.name')}</button><button class="btn primary" data-act="add-debt">＋ ${t('debt.add')}</button>`)}
      ${!d.debts.length ? App.ux.empty({ art: 'debt', title: t('em.debt.t'), text: t('em.debt.d'), label: t('em.debt.b'), act: 'add-debt', help: 'debts' }) : ''}
      <div class="grid two" ${!d.debts.length ? 'hidden' : ''}>
        <section><h2 class="sec">${t('debt.iOwe')} <span class="expense">${money0(totOwe)}</span></h2>${owe.length ? html`<div class="stack">${owe.map((x) => debtCard(x, today))}</div>` : empty(t('debt.none'))}</section>
        <section><h2 class="sec">${t('debt.theyOwe')} <span class="income">${money0(totOwed)}</span></h2>${owed.length ? html`<div class="stack">${owed.map((x) => debtCard(x, today))}</div>` : empty(t('debt.none'))}</section>
      </div>`;
  }

  // ======================================================================
  // REPORTS
  // ======================================================================
  /** Everything the report page, CSV and PDF need for the selected period. */
  /** The data the reports are computed from: everything, or only the entries tagged with the chosen child (Children page). */
  function repData() {
    const d = D(), c = App.S.rep.child;
    if (!c || !d.mods || !d.mods.children || !d.mods.children.list.some((k) => k.id === c)) return d;
    return Object.assign({}, d, { transactions: d.transactions.filter((x) => x.child === c) });
  }
  function reportModel() {
    const d = repData(), R = App.S.rep;
    if (R.mode === 'month') {
      const st = Core.monthStats(d, R.ym), prev = Core.monthStats(d, Core.addMonths(R.ym, -1));
      return { mode: 'month', title: monthLabel(R.ym), st, prev, prevTitle: monthLabel(Core.addMonths(R.ym, -1)), byCategory: st.byCategory, months: null };
    }
    const ys = Core.yearStats(d, R.year), prev = Core.yearStats(d, R.year - 1);
    return { mode: 'year', title: String(R.year), st: ys, prev, prevTitle: String(R.year - 1), byCategory: ys.byCategory, months: ys.months };
  }
  const delta = (cur, prev, inverse) => {
    const diff = Core.round2(cur - prev), p = prev > 0 ? (diff / prev) * 100 : null;
    const good = inverse ? diff <= 0 : diff >= 0;
    return html`<span class="${diff === 0 ? 'muted' : good ? 'income' : 'expense'}">${diff > 0 ? '▲' : diff < 0 ? '▼' : '＝'} ${money0(Math.abs(diff))}${p != null ? ' (' + num(Math.abs(p)) + '%)' : ''}</span>`;
  };
  function topCategories(byCat, total) {
    return Object.entries(byCat).map(([id, v]) => ({ c: catById(id), v })).sort((a, b) => b.v - a.v)
      .map((x) => ({ ...x, p: total > 0 ? (x.v / total) * 100 : 0 }));
  }
  const kidsOf = () => ((D().mods && D().mods.children && D().mods.children.list) || []);
  function reports() {
    const m = reportModel(), R = App.S.rep, st = m.st;
    const rate = st.income > 0 ? (st.saved / st.income) * 100 : 0;
    const top = topCategories(m.byCategory, st.expense);
    const prevByCat = m.mode === 'month' ? m.prev.byCategory : m.prev.byCategory;
    return html`
      ${pageHead(t('nav.reports'), html`${App.mods && App.mods.reportButton ? App.mods.reportButton() : ''}<button class="btn ghost" data-act="export-report-csv">⬇ ${t('rep.excel')}</button><button class="btn ghost" data-act="export-report-pdf">⬇ PDF</button>`)}
      <div class="toolbar"><div class="seg"><button class="${R.mode === 'month' ? 'on' : ''}" data-act="rep-mode" data-mode="month">${t('rep.monthly')}</button><button class="${R.mode === 'year' ? 'on' : ''}" data-act="rep-mode" data-mode="year">${t('rep.yearly')}</button></div>
        <div class="stepper"><button class="icon-btn" data-act="rep-prev" aria-label="prev">‹</button><b>${m.title}</b><button class="icon-btn" data-act="rep-next" aria-label="next">›</button></div>
        ${kidsOf().length ? html`<label class="fld inline"><span class="muted small">${t('rep.child')}</span><select data-rep-child aria-label="${t('rep.child')}"><option value="">${t('rep.allKids')}</option>${kidsOf().map((k) => html`<option value="${k.id}" ${R.child === k.id ? 'selected' : ''}>${k.name}</option>`)}</select></label>` : ''}</div>
      <div class="grid stats four">
        ${stat(t('income'), money(st.income), 'income')}${stat(t('expense'), money(st.expense), 'expense')}
        ${stat(t('rep.saved'), money(st.saved), st.saved >= 0 ? 'income' : 'expense')}${stat(t('rep.rate'), pct(rate), rate >= 20 ? 'income' : '', t('rep.rateSub'))}
      </div>
      ${m.mode === 'year' ? html`<section class="card"><h2>${t('rep.monthByMonth')}</h2>
        ${UI.barChart([{ name: t('income'), color: 'var(--green)', values: m.months.map((x) => x.income) }, { name: t('expense'), color: 'var(--red)', values: m.months.map((x) => x.expense) }], m.months.map((x) => monthLabel(x.ym, true)))}
        <div class="key"><span><i class="dot-green"></i>${t('income')}</span><span><i class="dot-red"></i>${t('expense')}</span></div></section>` : ''}
      <div class="grid two">
        <section class="card"><h2>${t('rep.compare', { a: m.title, b: m.prevTitle })}</h2>
          <table class="tbl compact"><thead><tr><th></th><th class="r">${m.title}</th><th class="r">${m.prevTitle}</th><th class="r">${t('rep.change')}</th></tr></thead><tbody>
            <tr><td>${t('income')}</td><td class="r">${money0(st.income)}</td><td class="r muted">${money0(m.prev.income)}</td><td class="r">${delta(st.income, m.prev.income, false)}</td></tr>
            <tr><td>${t('expense')}</td><td class="r">${money0(st.expense)}</td><td class="r muted">${money0(m.prev.expense)}</td><td class="r">${delta(st.expense, m.prev.expense, true)}</td></tr>
            <tr><td>${t('rep.saved')}</td><td class="r">${money0(st.saved)}</td><td class="r muted">${money0(m.prev.saved)}</td><td class="r">${delta(st.saved, m.prev.saved, false)}</td></tr>
          </tbody></table></section>
        <section class="card"><h2>${t('rep.top')}</h2>
          ${top.length ? html`<div class="toprows">${top.slice(0, 8).map((x) => html`<div class="toprow"><div class="toprow-h">${catChip(x.c)}<b>${money0(x.v)}</b><span class="muted small">${pct(x.p)}</span></div>${bar(x.p, 'ok')}
            ${(prevByCat[x.c ? x.c.id : ''] || 0) > 0 ? html`<div class="small muted">${t('rep.vsPrev')}: ${delta(x.v, prevByCat[x.c.id], true)}</div>` : ''}</div>`)}</div>` : empty(t('dash.noSpend'))}</section>
      </div>
      ${Views.goldReport ? Views.goldReport() : ''}
      ${m.mode === 'year' ? html`<section class="card"><h2>${t('rep.monthByMonth')}</h2><table class="tbl compact"><thead><tr><th></th><th class="r">${t('income')}</th><th class="r">${t('expense')}</th><th class="r">${t('rep.saved')}</th></tr></thead><tbody>
        ${m.months.map((x) => html`<tr><td>${monthLabel(x.ym)}</td><td class="r income">${money0(x.income)}</td><td class="r expense">${money0(x.expense)}</td><td class="r ${x.saved >= 0 ? 'income' : 'expense'}">${money0(x.saved)}</td></tr>`)}</tbody></table></section>` : ''}`;
  }

  // ======================================================================
  // SETTINGS
  // ======================================================================
  function settings() {
    const d = D(), s = d.settings, sal = Core.getSalary(d);
    let currencies = ['MAD', 'EUR', 'USD', 'GBP', 'CAD', 'CHF', 'AED', 'SAR', 'DZD', 'TND', 'EGP', 'TRY', 'XOF', 'JPY', 'CNY', 'INR'];
    if (!currencies.includes(s.currency)) currencies.unshift(s.currency);
    let dn = null; try { dn = new Intl.DisplayNames([UI.fmt.lang], { type: 'currency' }); } catch (_) { /* optional */ }
    const recs = d.recurring.filter((r) => !r.isSalary);
    const sec = (title, body) => html`<section class="card"><h2>${title}</h2>${body}</section>`;
    return html`
      ${pageHead(t('nav.settings'))}
      <div class="grid two">
      ${App.mods ? App.mods.settingsCard() : ''}${App.mods && App.mods.miniCard ? App.mods.miniCard() : ''}${App.mods && App.mods.settings2 ? App.mods.settings2() : ''}
      ${sec(t('set.general'), html`<div class="form-grid">
        <label>${t('set.language')}<select data-setting="lang">${[['en', 'English'], ['fr', 'Français'], ['ar', 'العربية']].map(([k, n]) => html`<option value="${k}" ${s.lang === k ? 'selected' : ''}>${n}</option>`)}</select></label>
        <label>${t('set.currency')}<select data-setting="currency">${currencies.map((c) => html`<option value="${c}" ${s.currency === c ? 'selected' : ''}>${c}${dn && dn.of(c) !== c ? ' - ' + dn.of(c) : ''}</option>`)}</select></label>
        <label>${t('set.theme')}<select data-setting="theme">${['light', 'dark'].map((k) => html`<option value="${k}" ${s.theme === k ? 'selected' : ''}>${t('set.' + k)}</option>`)}</select></label>
        <label class="check"><input type="checkbox" data-fx-toggle checked> ${t('fx.anim')}</label><p class="muted small wide">${t('fx.hint')}</p></div>`)}
      ${sec(t('set.salary'), html`${sal ? html`<div class="salary"><div class="stat-value income">${money(sal.amount)}</div><div class="muted">${t('set.salaryLine', { day: sal.day, employer: sal.employer || '—' })}</div></div>` : html`<p class="muted">${t('set.noSalary')}</p>`}
        <button class="btn primary" data-act="edit-salary">${sal ? t('edit') : t('dash.setSalary')}</button>`)}
      </div>
      ${sec(t('set.recurring'), html`<p class="muted small">${t('set.recurringHint')}</p>
        ${recs.length ? html`<table class="tbl compact"><tbody>${recs.map((r) => html`<tr><td>${catChip(catById(r.categoryId))}</td><td>${r.note || ''}</td><td class="muted">${t('rec.day', { d: r.day })}</td><td class="amt ${r.type}">${r.type === 'income' ? '+' : '−'}${money(r.amount)}</td>
          <td class="row-actions"><button class="icon-btn" data-act="edit-rec" data-id="${r.id}">✎</button><button class="icon-btn" data-act="del-rec" data-id="${r.id}">🗑</button></td></tr>`)}</tbody></table>` : empty(t('set.noRecurring'))}
        <button class="btn ghost" data-act="add-rec">＋ ${t('rec.add')}</button>`)}
      ${sec(t('set.categories'), html`<div class="cat-grid">${d.categories.map((c) => html`<div class="cat-item"><span class="cat-ic" data-c="${c.color}">${c.icon}</span><div class="grow"><b>${catName(c)}</b><div class="muted small">${t(c.kind)}${c.kind === 'expense' ? ' · ' + t('rule.' + c.group) : ''}</div></div>
          <button class="icon-btn" data-act="edit-cat" data-id="${c.id}">✎</button><button class="icon-btn" data-act="del-cat" data-id="${c.id}">🗑</button></div>`)}</div>
        <button class="btn ghost" data-act="add-cat">＋ ${t('cat.add')}</button>`)}
      ${App.notif ? App.notif.card() : ''}
      ${App.secure ? App.secure.card() : ''}
      ${sec(t('set.data'), html`<p class="muted small">${t('set.dataHint')}</p><div class="btn-row">
        <button class="btn ghost" data-act="backup">💾 ${t('set.backup')}</button><button class="btn ghost" data-act="restore">📂 ${t('set.restore')}</button>
        <button class="btn ghost" data-act="im-open">⬆ ${t('tx.import')}</button></div>
        <div class="btn-row"><button class="btn ghost" data-act="sample">🧪 ${t('set.loadSample')}</button><button class="btn danger-ghost" data-act="reset">🗑 ${t('set.startFresh')}</button></div>
        <p class="muted small">${t('set.location')}: <code>${App.S.dataPath || ''}</code></p>`)}
      <p class="muted small center">MyMoney · ${t('set.shortcuts')}</p>`;
  }

  root.Views = { repData, dashboard, transactions, txList, accounts, budget, budgetRow, budgetSummary, goals, debts, reports, settings, reportModel, topCategories, catName, acctName, catById, acctById, methodLabel };
})(window);
