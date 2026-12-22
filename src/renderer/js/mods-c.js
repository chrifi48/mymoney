/**
 * Life modules, part C: monthly review, price tracker, year in review, salary estimator, achievements, monthly report PDF,
 * mini window feed and the quick-add parser.
 */
(function (root) {
  'use strict';
  const { html, money, dateFmt, num, monthLabel } = UI;
  const M = App.mods, S = App.S, H = () => App.h, D = () => S.data, L = root.ModsLogic, td = () => Core.today(), api = () => window.api;
  const sub = (x) => (S.hide ? '••••' : money(x));
  const catName = (id) => { const c = D().categories.find((x) => x.id === id); return c ? `${c.icon} ${Views.catName(c)}` : '—'; };
  const bar = (pct, cls) => html`<div class="bar ${cls || ''}"><span class="w-${Math.max(0, Math.min(20, Math.round(pct / 5))) * 5}"></span></div>`;
  const prevYm = (ym) => L.addYm(ym, -1);
  const realAccts = () => D().accounts.filter((a) => a.type !== 'gold');

  /** One shared "adjust balance" helper (monthly review and cash counter): an adjustment transaction that makes the balance equal to `real`. */
  M.adjust = (acct, diff, note) => {
    let cat = D().categories.find((c) => c.id === 'c_cashadj'); if (!cat) { cat = { id: 'c_cashadj', key: 'cashadj', name: t('cc.adjCat'), icon: '💱', color: '#64748b', kind: 'expense', group: 'needs' }; D().categories.push(cat); }
    M.addTx({ type: diff < 0 ? 'expense' : 'income', amount: Math.abs(diff), date: td(), accountId: acct, categoryId: diff < 0 ? cat.id : (D().categories.find((c) => c.id === 'c_other_income') || D().categories.find((c) => c.kind === 'income')).id, note: note || t('cc.adjNote'), method: 'bank', adjust: true, ref: 'cash:' + M.uid().slice(0, 8) });
  };

  // ================================================================= 11. MONTHLY REVIEW
  const rv = { ym: '', step: 1 };
  const reviews = () => D().mods.review;
  const lastMonth = () => prevYm(td().slice(0, 7));
  const rvOf = (ym) => reviews().find((r) => r.ym === ym);
  function goalResult(r) { if (!r || !r.goal || !r.goal.text) return null; if (r.goal.met) return r.goal.met; if (!r.goal.catId || !r.goal.limit) return 'unknown'; const nm = L.addYm(r.ym, 1); if (td().slice(0, 7) <= r.ym) return 'unknown'; const spent = D().transactions.filter((x) => x.type === 'expense' && x.categoryId === r.goal.catId && x.date.startsWith(nm)).reduce((s, x) => s + x.amount, 0); return spent <= r.goal.limit ? 'yes' : 'no'; }
  function review() {
    if (rv.ym) return wizard();
    const lm = lastMonth(), cur = rvOf(lm), past = reviews().filter((r) => r.done).sort((a, b) => b.ym.localeCompare(a.ym));
    return html`${M.head('review')}<section class="card"><p class="muted">${t('m.review.desc')}</p><button class="btn primary" data-act="rv-start" data-ym="${lm}">${t(cur && !cur.done ? 'rv.resume' : 'rv.start', { m: monthLabel(lm) })}</button></section>
      <section class="card"><h2>${t('rv.past')}</h2>${past.length ? past.map((r) => { const g = goalResult(r); return html`<div class="mrow"><b class="grow">${monthLabel(r.ym)}${r.goal.text ? html`<span class="muted small"> · ${r.goal.text}</span>` : ''}</b>${g === 'yes' ? M.pill(t('rv.met'), 'ok') : g === 'no' ? M.pill(t('rv.notMet'), 'warn') : r.goal.text ? M.pill(t('rv.unknown')) : ''}</div>`; }) : M.empty(t('rv.none'))}</section>`;
  }
  function wizard() {
    const ym = rv.ym, d = D(), r = rvOf(ym), step = rv.step, from = ym + '-01', to = ym + '-31', N = L.periodNumbers(d.transactions, from, to), Pn = L.periodNumbers(d.transactions, prevYm(ym) + '-01', prevYm(ym) + '-31');
    const prevR = rvOf(prevYm(ym)), pg = prevR && prevR.goal.text ? goalResult(prevR) : null;
    const nav = html`<div class="head-actions"><button class="btn ghost" data-act="rv-later">${t('rv.later')}</button>${step > 1 ? html`<button class="btn ghost" data-act="rv-go" data-d="-1">${t('rv.prev')}</button>` : ''}<button class="link" data-act="rv-go" data-d="1">${t('rv.skip')}</button>${step < 6 ? html`<button class="btn primary" data-act="rv-go" data-d="1">${t('rv.next')}</button>` : html`<button class="btn primary" data-act="rv-finish">${t('rv.finish')}</button>`}</div>`;
    let body = '';
    if (step === 1) body = html`<p class="muted">${t('rv.s1h')}</p>${realAccts().map((a) => { const bal = Core.plainBalance ? Core.plainBalance(d, a.id) : Core.accountBalance(d, a.id), real = r && r.balances[a.id] != null ? r.balances[a.id] : '', diff = real === '' ? null : Core.round2(real - bal);
      return html`<div class="mrow"><b class="grow">${Views.acctName(a)}<span class="muted small"> · ${t('rv.inApp')}: ${sub(bal)}</span></b><input type="number" step="0.01" data-rvbal="${a.id}" value="${real}" placeholder="${t('rv.real')}" aria-label="${t('rv.real')}">${diff == null ? '' : diff === 0 ? M.pill(t('rv.matches'), 'ok') : html`<span class="${diff < 0 ? 'expense' : 'income'}">${sub(diff)}</span> <button class="btn ghost sm" data-act="rv-adj" data-id="${a.id}">${t('rv.adjust')}</button>`}</div>`; })}`;
    if (step === 2) body = html`<div class="kpis">${M.kpi(t('rv.income'), sub(N.income), 'income')}${M.kpi(t('rv.spent'), sub(N.spent), 'expense')}${M.kpi(t('rv.saved'), sub(N.saved))}${M.kpi(t('rv.rate'), N.rate == null ? '—' : N.rate + '%')}</div><p class="muted">${N.rate != null && Pn.rate != null ? (N.rate === Pn.rate ? t('rv.same') : t('rv.vsPrev', { d: (N.rate - Pn.rate > 0 ? '+' : '') + (N.rate - Pn.rate) })) : ''}</p>${pg ? html`<div class="banner info">${t('rv.lastGoal', { g: prevR.goal.text })} — <b>${pg === 'yes' ? t('rv.met') : pg === 'no' ? t('rv.notMet') : t('rv.unknown')}</b></div>` : ''}`;
    if (step === 3) body = html`<h3>${t('rv.topExp')}</h3>${N.topExpenses.length ? N.topExpenses.map((x) => html`<div class="mrow"><span class="grow">${x.note || '—'} <span class="muted small">${dateFmt(x.date)}</span></span><b>${sub(x.amount)}</b></div>`) : M.empty()}<h3>${t('rv.topCat')}</h3>${N.topCats.slice(0, 3).map((x) => html`<div class="mrow"><span class="grow">${catName(x.k)}</span><b>${sub(x.v)}</b></div>`)}`;
    if (step === 4) { const over = Core.budgetStatus(d, ym).filter((b) => b.level === 'over'); body = over.length ? html`${over.map((b) => { const sug = L.suggestBudget(d.transactions, b.categoryId, ym); return html`<div class="mrow"><div class="grow"><b>${catName(b.categoryId)}</b><span class="small expense">${t('rv.over', { a: sub(b.spent), b: sub(b.budget) })}</span><br><span class="small muted">${t('rv.suggest')}</span> <input type="number" min="0" step="1" data-rvbud="${b.categoryId}" value="${sug}" aria-label="${t('rv.suggest')}"></div><button class="btn primary sm" data-act="rv-bud" data-id="${b.categoryId}">${t('rv.apply')}</button></div>`; })}` : html`<div class="banner info">${t('rv.allOk')}</div>`; }
    if (step === 5) { const cm = td().slice(0, 7), start = cm + '-01', up = Core.upcoming(d, td(), 31), docs = d.mods.docs.filter((x) => x.expiry && L.days(td(), x.expiry) <= 60), rems = d.mods.car.rem.filter((x) => L.carDue(x, td(), null).due);
      body = (up.length || docs.length || rems.length) ? html`${up.map((x) => html`<div class="mrow"><span class="grow">${x.note || x.kind} <span class="muted small">${dateFmt(x.date)}</span></span><b>${sub(x.amount)}</b></div>`)}${docs.map((x) => html`<div class="mrow"><span class="grow">${t('rv.doc', { n: x.name || t('d.t.' + x.type) })}</span><span class="muted">${dateFmt(x.expiry)}</span></div>`)}${rems.map((x) => html`<div class="mrow"><span class="grow">${t('rv.carRem', { n: t('c.rk.' + x.kind) })}</span></div>`)}` : M.empty(t('rv.nothingUp')); }
    if (step === 6) { const g = r ? r.goal : { text: '', catId: '', limit: 0 }; body = html`<div class="form-grid"><label class="fld wide"><span>${t('rv.goalText')}</span><input id="rv-gt" maxlength="100" value="${g.text}" placeholder="${t('rv.goalPh')}"></label><label class="fld"><span>${t('rv.goalCat')}</span><select id="rv-gc"><option value="">—</option>${M.catOptions('expense').map(([k, l]) => html`<option value="${k}" ${g.catId === k ? 'selected' : ''}>${l}</option>`)}</select></label><label class="fld"><span>${t('rv.goalLimit')}</span><input id="rv-gl" type="number" min="0" step="1" value="${g.limit || ''}"></label></div>`; }
    return html`${M.head('review')}<h2>${monthLabel(ym)} · ${t('rv.step', { n: step })}</h2><section class="card"><h3>${t(['rv.s1', 'rv.s2', 'rv.s3', 'rv.s4', 'rv.s5', 'rv.s6'][step - 1])}</h3>${bar((step / 6) * 100)}${body}</section>${nav}`;
  }
  const ensureRv = (ym) => { let r = rvOf(ym); if (!r) { r = { id: M.uid(), ym, done: false, step: 1, balances: {}, goal: { text: '', catId: '', limit: 0, met: '' }, budgets: {} }; reviews().push(r); } return r; };
  const saveStepInputs = () => { const r = ensureRv(rv.ym); document.querySelectorAll('[data-rvbal]').forEach((i) => { if (i.value !== '' && Number.isFinite(Number(i.value))) r.balances[i.dataset.rvbal] = Number(i.value); }); const gt = document.getElementById('rv-gt'); if (gt) { r.goal.text = gt.value.trim().slice(0, 100); r.goal.catId = document.getElementById('rv-gc').value; r.goal.limit = Math.max(0, Number(document.getElementById('rv-gl').value) || 0); } r.step = rv.step; return r; };
  Object.assign(App.ACT, {
    'rv-start': (el) => { rv.ym = el.dataset.ym; const r = ensureRv(rv.ym); rv.step = r.step || 1; H().render(); },
    'rv-later': () => { saveStepInputs(); rv.ym = ''; H().commit(); },
    'rv-go': (el) => { saveStepInputs(); rv.step = Math.max(1, Math.min(6, rv.step + Number(el.dataset.d))); H().render(); },
    'rv-adj': (el) => { const r = saveStepInputs(), a = M.acct(el.dataset.id), bal = Core.plainBalance ? Core.plainBalance(D(), a.id) : Core.accountBalance(D(), a.id), diff = Core.round2(r.balances[a.id] - bal); if (!diff) return; M.adjust(a.id, diff); UI.toast(t('rv.adjusted'), 'ok'); H().commit(); },
    'rv-bud': (el) => { const i = document.querySelector(`[data-rvbud="${el.dataset.id}"]`), v = Math.max(0, Math.round(Number(i.value) || 0)); D().budgets[el.dataset.id] = v; ensureRv(rv.ym).budgets[el.dataset.id] = v; UI.toast(t('rv.applied'), 'ok'); H().commit(); },
    'rv-finish': () => { const r = saveStepInputs(); r.done = true; r.step = 6; rv.ym = ''; UI.toast(t('rv.done'), 'ok'); H().commit(); },
  });

  // ================================================================= 12. PRICE TRACKER
  const pr = () => D().mods.prices, prod = (id) => pr().products.find((p) => p.id === id);
  const findProd = (name) => { const k = L.productKey(name); return pr().products.find((p) => p.key === k || (p.alias || []).includes(k)); };
  const ensureProd = (name, unit, watch) => { let p = findProd(name); if (!p) { p = { id: M.uid(), name: name.slice(0, 60), key: L.productKey(name), alias: [], unit: unit || '', watch: !!watch }; pr().products.push(p); } return p; };
  const WATCH = ['milk', 'bread', 'oil', 'sugar', 'flour', 'eggs', 'tea', 'butane'];
  function seedWatch() { const m = pr(); if (m.products.length || m.seeded) return; WATCH.forEach((k) => ensureProd(t('pr.w.' + k), '', true)); }
  function importFromFactures() {
    let n = 0; const m = pr();
    (D().invoices.items || []).forEach((it) => { (it.lines || []).forEach((ln) => { if (!(ln.q > 0) || !(ln.p > 0) || !it.date) return; const price = Core.round2(ln.p / ln.q), p = ensureProd(ln.n, '', false); if (m.obs.some((o) => o.pid === p.id && o.date === it.date && o.shop === (it.merchant || '').slice(0, 40) && o.price === price)) return; m.obs.push({ id: M.uid(), pid: p.id, date: it.date, shop: (it.merchant || '').slice(0, 40), price, src: 'inv' }); n++; }); });
    return n;
  }
  const fuelObs = () => { const out = []; D().mods.car.fuel.forEach((f) => { if (f.price > 0) out.push({ date: f.date, shop: f.station, price: f.price }); }); return out; };
  function prices() {
    seedWatch(); const m = pr(), list = m.products.slice().sort((a, b) => (b.watch - a.watch) || a.name.localeCompare(b.name)), fo = fuelObs();
    const row = (name, st, p) => html`<div class="mrow"><div class="grow"><b>${name}</b>${st ? html`<span class="small muted">${t('pr.low')} ${sub(st.min)} · ${t('pr.high')} ${sub(st.max)} · ${dateFmt(st.lastDate)}</span>
      <span class="small">${st.ch3 != null ? html`${t('pr.ch3')}: <b class="${st.ch3 > 0 ? 'expense' : 'income'}">${st.ch3 > 0 ? '▲' : '▼'} ${num(Math.abs(st.ch3), 1)}%</b> · ` : ''}${st.ch12 != null ? html`${t('pr.ch12')}: <b class="${st.ch12 > 0 ? 'expense' : 'income'}">${st.ch12 > 0 ? '▲' : '▼'} ${num(Math.abs(st.ch12), 1)}%</b>` : ''}</span>${Object.keys(st.shops).length > 1 ? html`<span class="small muted">${t('pr.shops')}: ${Object.keys(st.shops).map((k) => `${k} ${S.hide ? '••' : money(st.shops[k])}`).join(' · ')}</span>` : ''}` : html`<span class="muted small">—</span>`}</div>
      <b>${st ? sub(st.last) : '—'}</b>${p ? html`<span class="row-actions"><button class="btn ghost sm" data-act="pr-chart" data-id="${p.id}">⌁</button><button class="icon-btn" data-act="pr-edit" data-id="${p.id}" aria-label="${t('pr.rename')}">✎</button></span>` : ''}</div>`;
    return html`${M.head('prices', html`<button class="btn ghost" data-act="pr-settings">${t('pr.settings')}</button><button class="btn ghost" data-act="pr-import">${t('pr.import')}</button><button class="btn primary" data-act="pr-add">＋ ${t('pr.add')}</button>`)}
      <section class="card">${list.map((p) => row(p.name, L.priceStats(m.obs.filter((o) => o.pid === p.id), td()), p))}${row(t('pr.fuel'), fo.length ? L.priceStats(fo, td()) : null, null)}</section>${!m.obs.length ? html`<p class="muted">${t('pr.none')}</p>` : ''}`;
  }
  Object.assign(App.ACT, {
    'pr-import': () => { const n = importFromFactures(); UI.toast(t('pr.imported', { n }), 'ok'); H().commit(); },
    'pr-add': () => M.form({ title: t('pr.add'), values: { date: td() }, fields: [{ n: 'name', l: t('pr.product'), type: 'text', req: true, ml: 60, wide: true }, { n: 'price', l: t('pr.price'), type: 'number', min: 0.01, req: true }, { n: 'date', l: t('m.date'), type: 'date', req: true }, { n: 'shop', l: t('pr.shop'), type: 'text', ml: 40 }, { n: 'unit', l: t('pr.unit'), type: 'text', ml: 10 }],
      onSave(v) { const p = ensureProd(v.name, v.unit, true); pr().obs.push({ id: M.uid(), pid: p.id, date: v.date, shop: v.shop, price: v.price, src: 'hand' }); } }),
    'pr-edit': (el) => { const p = prod(el.dataset.id); UI.openModal({ title: p.name, submit: t('save'), cancel: t('cancel'), body: html`<div class="form-grid"><label class="fld wide"><span>${t('pr.rename')}</span><input name="name" maxlength="60" value="${p.name}"></label><label class="fld wide"><span>${t('pr.mergeInto')}</span><select name="into"><option value="">—</option>${pr().products.filter((x) => x.id !== p.id).map((x) => html`<option value="${x.id}">${x.name}</option>`)}</select></label><label class="check wide"><input type="checkbox" name="del"> ${t('pr.delProduct')}</label></div>`,
      onSubmit(fd) { if (fd.get('del') === 'on') { pr().obs = pr().obs.filter((o) => o.pid !== p.id); pr().products = pr().products.filter((x) => x !== p); return H().commit(); } const into = prod(fd.get('into')); if (into) { pr().obs.forEach((o) => { if (o.pid === p.id) o.pid = into.id; }); into.alias = Array.from(new Set((into.alias || []).concat([p.key], p.alias || []))).slice(0, 20); pr().products = pr().products.filter((x) => x !== p); return H().commit(); } const nm = String(fd.get('name') || '').trim(); if (nm) p.name = nm.slice(0, 60); H().commit(); } }); },
    'pr-chart': (el) => { const p = prod(el.dataset.id), obs = pr().obs.filter((o) => o.pid === p.id).sort((a, b) => a.date.localeCompare(b.date)).slice(-24); if (obs.length < 2) return UI.toast(t('pr.none'), 'info'); UI.openModal({ title: p.name, submit: false, cancel: t('m.close'), body: UI.lineChart([{ name: p.name, color: '#6366f1', values: obs.map((o) => o.price) }], obs.map((o) => dateFmt(o.date).slice(0, 6))) }); },
    'pr-settings': () => M.form({ title: t('pr.settings'), values: { pct: pr().pct, notify: pr().notify }, fields: [{ n: 'pct', l: t('pr.alertPct'), type: 'number', step: '1', min: 1, max: 100, req: true }, { n: 'notify', l: t('pr.settings'), type: 'check' }], onSave(v) { pr().pct = Math.round(v.pct); pr().notify = v.notify; } }),
  });
  /** After a facture with line items is saved: remember the prices. */
  M.priceFromInvoice = (it) => { try { importFromFactures(); } catch (_) { /* optional */ } };

  // ================================================================= 13. YEAR IN REVIEW
  const yv = { year: 0, slide: 0, priv: false };
  const defaultYear = () => { const y = Number(td().slice(0, 4)); return td().slice(5, 7) === '01' || !D().transactions.some((x) => x.date.startsWith(String(y))) ? y - 1 : y; };
  function slides(y) {
    const d = D(), R = L.yearReview(d.transactions, y), T = R.total, priv = yv.priv, v = (x) => (priv ? '•••' : money(x)), out = [];
    if (!T.count) return [];
    const pct = (x) => (T.income > 0 ? Math.round((x / T.income) * 100) : 0), cmp = (a, b) => (b ? (a >= b ? t('y.up', { n: Math.round(((a - b) / b) * 100) }) : t('y.down', { n: Math.round(((b - a) / b) * 100) })) : '');
    out.push({ k: 'y.earned', big: priv ? '100%' : money(T.income), sub: R.prev ? t('y.vs', { y: y - 1 }) + ' ' + cmp(T.income, R.prev.income) : '' }, { k: 'y.spent', big: priv ? pct(T.spent) + '%' : money(T.spent), sub: priv ? t('y.ofIncome', { n: pct(T.spent) }) : R.prev ? cmp(T.spent, R.prev.spent) : '' }, { k: 'y.saved', big: priv ? pct(T.saved) + '%' : money(T.saved), sub: T.rate == null ? '' : t('y.rate') + ': ' + T.rate + '%' });
    if (R.bestMonth) out.push({ k: 'y.best', big: monthLabel(R.bestMonth), sub: priv ? '' : money(R.months.find((m) => m.ym === R.bestMonth).saved) });
    if (R.priciestMonth) out.push({ k: 'y.priciest', big: monthLabel(R.priciestMonth), sub: priv ? '' : money(R.months.find((m) => m.ym === R.priciestMonth).spent) });
    out.push({ k: 'y.cats', list: T.topCats.slice(0, 5).map((c) => [catName(c.k), priv ? Math.round((c.v / Math.max(1, T.spent)) * 100) + '%' : money(c.v)]) });
    if (T.topMerchants.length) out.push({ k: 'y.merch', list: T.topMerchants.slice(0, 5).map((c) => [c.k, priv ? Math.round((c.v / Math.max(1, T.spent)) * 100) + '%' : money(c.v)]) });
    out.push({ k: 'y.count', big: String(T.count) });
    const gr = d.goals.filter((g) => g.target > 0 && g.saved >= g.target).length, ch = d.mods.chal.filter((c) => c.done && (c.doneDate || '').startsWith(String(y))).length; out.push({ k: 'y.goals', big: String(gr) }, { k: 'y.chal', big: String(ch) });
    const nw0 = Core.netWorth(d, `${y - 1}-12-31`), nw1 = Core.netWorth(d, `${y}-12-31`); out.push({ k: 'y.nw', big: priv ? (nw0 ? (nw1 >= nw0 ? '+' : '−') + Math.abs(Math.round(((nw1 - nw0) / Math.abs(nw0)) * 100)) + '%' : '—') : money(nw1 - nw0) });
    if (Core.goldTotals && Core.goldOf(d).items.length) { const g0 = Core.goldTotals(d, `${y - 1}-12-31`).value || 0, g1 = Core.goldTotals(d, `${y}-12-31`).value || 0; out.push({ k: 'y.gold', big: priv ? (g0 ? Math.round(((g1 - g0) / g0) * 100) + '%' : '—') : money(g1 - g0) }); }
    if (d.mods.invest.holdings.length) out.push({ k: 'y.inv', big: priv ? '•••' : money(L.investTotals(d.mods.invest.holdings, d.mods.loans, td()).value) });
    if (R.prev) out.push({ k: 'y.vs', k2: y - 1, list: [[t('y.earned'), priv ? cmp(T.income, R.prev.income) : money(R.prev.income) + ' → ' + money(T.income)], [t('y.spent'), priv ? cmp(T.spent, R.prev.spent) : money(R.prev.spent) + ' → ' + money(T.spent)], [t('y.saved'), priv ? '' : money(R.prev.saved) + ' → ' + money(T.saved)]] }); else out.push({ k: 'y.noPrev', big: '—' });
    return out;
  }
  const slideHtml = (s, tint) => html`<div class="story tint-${tint}" aria-live="polite"><h2>${s.k === 'y.noPrev' ? t('y.noPrev') : s.k === 'y.vs' ? t('y.vs', { y: s.k2 }) : t(s.k)}</h2>${s.big ? html`<div class="big">${s.big}</div>` : ''}${s.sub ? html`<p>${s.sub}</p>` : ''}${s.list ? html`<div class="story-list">${s.list.map(([a, b]) => html`<div class="mrow"><span class="grow">${a}</span><b>${b}</b></div>`)}</div>` : ''}</div>`;
  function year() {
    if (!yv.year) yv.year = defaultYear();
    const years = Array.from(new Set(D().transactions.map((x) => Number(x.date.slice(0, 4))))).sort((a, b) => b - a); if (!years.includes(yv.year)) years.unshift(yv.year);
    const sl = slides(yv.year), i = Math.max(0, Math.min(sl.length - 1, yv.slide));
    return html`${M.head('year', html`<label class="fld inline"><span class="sr">${t('y.pick')}</span><select data-act="y-year" aria-label="${t('y.pick')}">${years.map((y) => html`<option value="${y}" ${y === yv.year ? 'selected' : ''}>${y}</option>`)}</select></label><button class="btn ghost" data-act="y-pdf">${t('y.pdf')}</button>`)}
      <label class="check"><input type="checkbox" data-act="y-priv" ${yv.priv ? 'checked' : ''}> ${t('y.private')}</label>
      ${sl.length ? html`<h2>${t('y.title', { y: yv.year })}</h2>${slideHtml(sl[i], (i % 8) + 1)}<div class="head-actions"><button class="btn ghost" data-act="y-nav" data-d="-1" ${i === 0 ? 'disabled' : ''}>${t('y.prev')}</button><span class="muted">${t('y.slide', { a: i + 1, b: sl.length })}</span><button class="btn primary" data-act="y-nav" data-d="1" ${i === sl.length - 1 ? 'disabled' : ''}>${t('y.next')}</button></div>` : M.empty(t('y.noData'))}`;
  }
  Object.assign(App.ACT, {
    'y-year': (el) => { yv.year = Number(el.value); yv.slide = 0; H().render(); }, 'y-priv': (el) => { yv.priv = el.checked; H().render(); }, 'y-nav': (el) => { yv.slide += Number(el.dataset.d); H().render(); },
    'y-pdf': async () => { if (!(await App.secure.confirmExport())) return; const sl = slides(yv.year); if (!sl.length) return; const doc = html`<h1>MyMoney · ${t('y.title', { y: yv.year })}</h1><div class="sub">${dateFmt(td())}</div>${sl.map((s) => html`<h2>${s.k === 'y.noPrev' ? t('y.noPrev') : s.k === 'y.vs' ? t('y.vs', { y: s.k2 }) : t(s.k)}</h2>${s.big ? html`<p><b>${s.big}</b> ${s.sub || ''}</p>` : ''}${s.list ? html`<table>${s.list.map(([a, b]) => html`<tr><td>${a}</td><td class="r">${b}</td></tr>`)}</table>` : ''}`)}`; const r = await H().ipc(api().savePdf(`mymoney-year-${yv.year}${yv.priv ? '-private' : ''}.pdf`, doc.s, D().settings.lang)); if (r && r.path) UI.toast(t('saved'), 'ok'); },
  });
  document.addEventListener('keydown', (e) => { if (S.locked || S.view !== 'year' || document.querySelector('.modal-backdrop') || /INPUT|SELECT|TEXTAREA/.test((e.target || {}).tagName || '')) return; if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const rtl = D().settings.lang === 'ar', d = (e.key === 'ArrowRight') !== rtl ? 1 : -1; yv.slide = Math.max(0, yv.slide + d); H().render(); } });

  // ================================================================= 14. SALARY ESTIMATOR
  const sv = { mode: 'g2n', amount: 10000, deps: 0, cimr: 0 };
  const rules = () => { const r = JSON.parse(JSON.stringify(D().mods.tax.rules)); r.cimrRate = sv.cimr; return r; };
  function salary() {
    const tx = D().mods.tax, R = rules(), res = sv.mode === 'g2n' ? L.salaryFromGross(sv.amount, R, sv.deps) : L.salaryFromNet(sv.amount, R, sv.deps), Y = (x) => sub(x * 12);
    const lines = [['sal.gross', res.gross, 1], ['sal.cnss', -res.cnss], ['sal.amo', -res.amo], ...(res.cimr ? [['sal.cimrL', -res.cimr]] : []), ['sal.taxable', res.taxable, 0, 1], ['sal.pro', res.pro, 0, 1], ['sal.fam', res.family, 0, 1], ['sal.ir', -res.ir], ['sal.net', res.net, 1]];
    return html`${M.head('salary', html`<button class="btn ghost" data-act="sal-rules">${t('sal.rules')}</button>`)}
      <div class="banner warn">${t('sal.rulesNote')} ${t('sal.updated', { d: tx.updated ? dateFmt(tx.updated) : '—' })}${tx.custom ? '' : ' · ' + t('sal.example')}</div>
      <section class="card"><div class="form-grid"><label class="fld"><span>${t('sal.mode')}</span><select data-sal="mode"><option value="g2n" ${sv.mode === 'g2n' ? 'selected' : ''}>${t('sal.g2n')}</option><option value="n2g" ${sv.mode === 'n2g' ? 'selected' : ''}>${t('sal.n2g')}</option></select></label><label class="fld"><span>${t('sal.amount')}</span><input type="number" min="0" step="1" data-sal="amount" value="${sv.amount}"></label><label class="fld"><span>${t('sal.deps')}</span><input type="number" min="0" max="20" step="1" data-sal="deps" value="${sv.deps}"></label><label class="fld"><span>${t('sal.cimr')}</span><input type="number" min="0" max="30" step="0.1" data-sal="cimr" value="${sv.cimr}"></label></div></section>
      <section class="card"><div class="table-wrap"><table class="tbl"><thead><tr><th></th><th class="r">${t('sal.monthly')}</th><th class="r">${t('sal.yearly')}</th></tr></thead><tbody>${lines.map(([k, v, strong, info]) => html`<tr class="${info ? 'muted' : ''}"><td>${strong ? html`<b>${t(k)}</b>` : t(k)}</td><td class="r">${strong ? html`<b>${sub(v)}</b>` : sub(v)}</td><td class="r">${Y(v)}</td></tr>`)}</tbody></table></div>
        <div class="mrow"><span class="grow">${t('sal.net')}</span>${bar((res.net / Math.max(1, res.gross)) * 100, 'good')}<b>${Math.round((res.net / Math.max(1, res.gross)) * 100)}%</b></div><div class="mrow"><span class="grow">${t('sal.ir')}</span>${bar((res.ir / Math.max(1, res.gross)) * 100, 'bad')}<b>${Math.round((res.ir / Math.max(1, res.gross)) * 100)}%</b></div>
        <p class="muted small">${t('sal.disclaimer')}</p><button class="btn primary" data-act="sal-use">${t('sal.use')}</button></section>`;
  }
  document.addEventListener('change', (e) => { const k = e.target.dataset && e.target.dataset.sal; if (!k || S.view !== 'salary') return; sv[k] = k === 'mode' ? e.target.value : Math.max(0, Number(e.target.value) || 0); H().render(); });
  Object.assign(App.ACT, {
    'sal-use': async () => { const R = rules(), res = sv.mode === 'g2n' ? L.salaryFromGross(sv.amount, R, sv.deps) : L.salaryFromNet(sv.amount, R, sv.deps), sal = Core.getSalary(D()); if (!sal) return UI.toast(t('sal.noSalary'), 'warn'); if (!(await UI.confirmBox(t('sal.useAsk', { a: money(res.net) }), t('sal.use'), t('cancel'), false))) return; sal.amount = res.net; UI.toast(t('sal.set'), 'ok'); H().commit(); },
    'sal-rules': () => { const tx = D().mods.tax, r = tx.rules; const f = [{ n: 'cnssRate', l: t('sal.cnssRate'), type: 'number', min: 0, max: 100 }, { n: 'cnssCeilingMonthly', l: t('sal.cnssCeil'), type: 'number', min: 0 }, { n: 'amoRate', l: t('sal.amoRate'), type: 'number', min: 0, max: 100 }, { n: 'proThreshold', l: t('sal.proThr'), type: 'number', min: 0 }, { n: 'proRateLow', l: t('sal.proLow'), type: 'number', min: 0, max: 100 }, { n: 'proRateHigh', l: t('sal.proHigh'), type: 'number', min: 0, max: 100 }, { n: 'proCapYear', l: t('sal.proCap'), type: 'number', min: 0 }, { n: 'perDependent', l: t('sal.perDep'), type: 'number', min: 0 }, { n: 'maxDependents', l: t('sal.maxDep'), type: 'number', step: '1', min: 0, max: 20 }, { n: 'brackets', l: t('sal.brackets'), type: 'area', ml: 300, wide: true }];
      M.form({ title: t('sal.rules'), wide: true, top: html`<p class="muted small">${t('sal.rulesNote')}</p>`, bottom: html`<button type="button" class="link" id="sal-reset">${t('sal.resetRules')}</button>`, fields: f, values: Object.assign({}, r, { brackets: r.brackets.map((b) => `${b.upTo == null ? '-' : b.upTo} : ${b.rate}`).join('\n') }),
        onOpen(form) { form.querySelector('#sal-reset').addEventListener('click', () => { const def = L.TAX_DEFAULT; f.forEach((x) => { if (x.n !== 'brackets') form.elements[x.n].value = def[x.n]; }); form.elements.brackets.value = def.brackets.map((b) => `${b.upTo == null ? '-' : b.upTo} : ${b.rate}`).join('\n'); }); },
        onSave(v) { const br = []; for (const line of v.brackets.split(/\n+/).map((x) => x.trim()).filter(Boolean)) { const m = /^(-|\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)$/.exec(line); if (!m) return t('sal.badBrackets'); br.push({ upTo: m[1] === '-' ? null : Number(m[1]), rate: Number(m[2]) }); } if (!br.length || br.some((b, i) => b.rate > 100 || (b.upTo == null && i !== br.length - 1) || (i > 0 && b.upTo != null && br[i - 1].upTo != null && b.upTo <= br[i - 1].upTo))) return t('sal.badBrackets');
          f.forEach((x) => { if (x.n !== 'brackets') r[x.n] = x.n === 'maxDependents' ? Math.round(v[x.n] || 0) : (v[x.n] || 0); }); r.brackets = br; tx.custom = true; tx.updated = td(); } }); },
  });

  // ================================================================= 16. ACHIEVEMENTS
  const ach = () => D().mods.ach;
  const liquid = () => Core.spendableBalance ? Core.spendableBalance(D(), td()) : 0;
  function checkAch() {
    if (S.locked || !S.data) return; const d = D(), got = L.achievements(d, { today: td(), balance: liquid() }), a = ach(); let fresh = [];
    Object.keys(got).forEach((k) => { if (!a.earned[k]) { a.earned[k] = td(); fresh.push(k); } });
    if (fresh.length) { fresh.forEach((k) => UI.toast(t('ach.new', { n: t('ach.' + k) }), 'ok')); if (a.celebrate && App.notif && App.notif.confetti) App.notif.confetti(); return true; }
    return false;
  }
  M.checkAch = checkAch;
  function achievements() {
    checkAch(); const a = ach(), n = Object.keys(a.earned).length;
    return html`${M.head('ach', html`<label class="check"><input type="checkbox" data-act="ach-cel" ${a.celebrate ? 'checked' : ''}> ${t('ach.celebrate')}</label>`)}<p class="muted">${t('ach.count', { a: n, b: L.BADGES.length })}</p>
      <div class="badge-grid">${L.BADGES.map((k) => html`<div class="badge ${a.earned[k] ? '' : 'locked'}"><span class="tile-ic tint-${(L.BADGES.indexOf(k) % 8) + 1}">${M.icon(a.earned[k] ? 'ach' : 'lock')}</span><div><b>${t('ach.' + k)}</b><div class="small muted">${a.earned[k] ? t('ach.earned', { d: dateFmt(a.earned[k]) }) : t('ach.' + k + '.d')}</div></div></div>`)}</div>`;
  }
  Object.assign(App.ACT, { 'ach-cel': (el) => { ach().celebrate = el.checked; H().commit(); } });

  // ================================================================= 17. MONTHLY REPORT PDF
  function reportModal() {
    const lm = lastMonth(), months = Array.from(new Set(D().transactions.map((x) => x.date.slice(0, 7)))).sort().reverse(); if (!months.includes(lm)) months.unshift(lm);
    const secs = ['summary', 'categories', 'budgets', 'goals', 'networth', 'top', 'accounts'];
    UI.openModal({ title: t('rp.title'), wide: true, submit: t('rp.make'), cancel: t('cancel'), body: html`<div class="form-grid"><label class="fld"><span>${t('rp.month')}</span><select name="ym">${months.map((m) => html`<option value="${m}" ${m === lm ? 'selected' : ''}>${monthLabel(m)}</option>`)}</select></label><label class="fld"><span>${t('rp.lang')}</span><select name="lang">${[['en', 'English'], ['fr', 'Français'], ['ar', 'العربية']].map(([k, l]) => html`<option value="${k}" ${D().settings.lang === k ? 'selected' : ''}>${l}</option>`)}</select></label>
      <label class="fld wide"><span>${t('rp.template')}</span><select name="tpl"><option value="standard">${t('rp.t.standard')}</option><option value="loan">${t('rp.t.loan')}</option></select></label></div><h3>${t('rp.sections')}</h3>${secs.map((s) => html`<label class="check"><input type="checkbox" name="s_${s}" ${s === 'accounts' ? '' : 'checked'}> ${t('rp.s.' + s)}</label>`)}<label class="check"><input type="checkbox" name="priv"> ${t('rp.private')}</label><label class="fld wide"><span>${t('rp.notes')}</span><textarea name="notes" rows="2" maxlength="400"></textarea></label><p class="muted small">⚠ ${t('rp.warn')}</p>`,
      async onSubmit(fd) { if (!(await App.secure.confirmExport())) return false; const o = { ym: fd.get('ym'), lang: fd.get('lang'), tpl: fd.get('tpl'), priv: fd.get('priv') === 'on', notes: String(fd.get('notes') || '').slice(0, 400), s: {} }; secs.forEach((s) => { o.s[s] = fd.get('s_' + s) === 'on'; });
        const docHtml = withLang(o.lang, () => buildReport(o)); const r = await H().ipc(api().savePdf(`mymoney-${o.tpl === 'loan' ? 'loan-summary' : 'report'}-${o.ym}${o.priv ? '-private' : ''}.pdf`, docHtml, o.lang)); if (r && r.path) UI.toast(t('rp.done'), 'ok'); } });
  }
  /** Build the document with another language (texts, number and date formats), then put everything back. */
  function withLang(lang, fn) { const oldL = I18n.lang, oldF = UI.fmt.lang; try { I18n.setLang(lang); UI.fmt.lang = lang; return fn(); } finally { I18n.setLang(oldL); UI.fmt.lang = oldF; } }
  function buildReport(o) {
    const d = D(), ym = o.ym, N = L.periodNumbers(d.transactions, ym + '-01', ym + '-31'), priv = o.priv, v = (x) => (priv ? '' : money(x)), pc = (x, base) => (base > 0 ? Math.round((x / base) * 100) + '%' : '—');
    const head = html`<h1>MyMoney · ${o.tpl === 'loan' ? t('rp.t.loan') : t('rp.title')}</h1><div class="sub">${monthLabel(ym)} · ${t('rp.on', { d: dateFmt(td()) })}${d.settings.name ? ' · ' + t('rp.prepared', { n: d.settings.name }) : ''}</div>`;
    if (o.tpl === 'loan') {
      const fixed = d.recurring.filter((r) => r.type === 'expense' && !r.isSalary).reduce((s, r) => s + r.amount, 0), sal = Core.getSalary(d), income = sal ? sal.amount : N.income, sav = Core.spendableBalance ? Core.round2(d.accounts.filter((a) => Core.isInvestment(a)).reduce((s, a) => s + Core.accountBalance(d, a.id), 0)) : 0;
      return html`${head}<table><tr><td>${t('rp.income')}</td><td class="r">${v(income)}</td></tr><tr><td>${t('rp.fixed')}</td><td class="r">${priv ? pc(fixed, income) : money(fixed)}</td></tr><tr><td>${t('rp.savings')}</td><td class="r">${v(sav)}</td></tr><tr><td>${t('rep.saved')}</td><td class="r">${priv ? (N.rate == null ? '—' : N.rate + '%') : money(N.saved)}</td></tr></table>
        <h2>${t('rp.loans')}</h2><table>${d.mods.loans.length ? d.mods.loans.map((l) => { const st = L.loanStatus(l, td()); return html`<tr><td>${l.lender || t('l.k.' + l.kind)}</td><td class="r">${priv ? pc(st.schedule.payment + (l.insurance || 0), income) + ' ' + t('rp.pctInc') : money(st.schedule.payment + (l.insurance || 0)) + ' / ' + t('l.monthly')}</td><td class="r">${t('rp.remaining')}: ${priv ? st.pct + '%' : money(st.balance)}</td></tr>`; }) : html`<tr><td>—</td></tr>`}</table>${o.notes ? html`<p>${o.notes}</p>` : ''}`;
    }
    const S1 = o.s;
    return html`${head}
      ${S1.summary ? html`<div class="kpi"><div>${t('rv.income')}<b class="g">${priv ? '100%' : money(N.income)}</b></div><div>${t('rv.spent')}<b class="r2">${priv ? pc(N.spent, N.income) : money(N.spent)}</b></div><div>${t('rv.saved')}<b>${priv ? pc(N.saved, N.income) : money(N.saved)}</b></div><div>${t('rv.rate')}<b>${N.rate == null ? '—' : N.rate + '%'}</b></div></div>` : ''}
      ${S1.categories ? html`<h2>${t('rp.s.categories')}</h2><table>${N.topCats.map((c) => html`<tr><td>${catName(c.k)}</td><td class="r">${priv ? pc(c.v, N.spent) : money(c.v)}</td><td class="wcol"><svg class="pb" viewBox="0 0 100 6" preserveAspectRatio="none"><rect width="${Math.round((c.v / Math.max(1, N.spent)) * 100)}" height="6" rx="3" fill="#6366f1"/></svg></td></tr>`)}</table>` : ''}
      ${S1.budgets ? html`<h2>${t('rp.s.budgets')}</h2><table>${Core.budgetStatus(d, ym).map((b) => html`<tr><td>${catName(b.categoryId)}</td><td class="r">${priv ? Math.round(b.pct || 0) + '%' : t('rp.budgetOf', { a: money(b.spent), b: money(b.budget) })}</td></tr>`)}</table>` : ''}
      ${S1.goals ? html`<h2>${t('rp.s.goals')}</h2><table>${d.goals.map((g) => html`<tr><td>${g.name}</td><td class="r">${priv ? pc(g.saved, g.target) : t('rp.budgetOf', { a: money(g.saved), b: money(g.target) })}</td></tr>`)}</table>` : ''}
      ${S1.networth ? html`<h2>${t('rp.s.networth')}</h2><p><b>${priv ? '•••' : money(Core.netWorth(d, ym + '-28' > td() ? td() : ym + '-28'))}</b></p>` : ''}
      ${S1.top ? html`<h2>${t('rp.s.top')}</h2><table>${N.topExpenses.map((x) => html`<tr><td>${dateFmt(x.date)}</td><td>${x.note}</td><td class="r">${priv ? pc(x.amount, N.spent) : money(x.amount)}</td></tr>`)}</table>` : ''}
      ${S1.accounts ? html`<h2>${t('rp.s.accounts')}</h2><table>${realAccts().map((a) => html`<tr><td>${Views.acctName(a)}</td><td class="r">${priv ? '' : money(Core.accountBalance(d, a.id))}</td></tr>`)}</table>` : ''}${o.notes ? html`<p>${o.notes}</p>` : ''}`.s;
  }
  M.buildReport = (o) => withLang(o.lang, () => buildReport(o));
  Object.assign(App.ACT, { 'report-pdf': reportModal });
  M.reportButton = () => html`<button class="btn ghost" data-act="report-pdf">⬇ ${t('rp.btn')}</button>`;

  // ================================================================= quick-add parser + mini window feed
  /** "coffee 15" / "15 coffee" / "taxi 30,5 dh" -> {amount, note} or null */
  M.parseQuick = (text) => { const s = String(text || '').trim().slice(0, 100), m = /(\d+(?:[.,]\d{1,2})?)/.exec(s); if (!m) return null; const amount = Number(m[1].replace(',', '.')); const note = s.replace(m[0], '').replace(/\b(dh|dhs|mad|د\.م)\b/gi, '').replace(/\s+/g, ' ').trim(); if (!(amount > 0) || !note) return null; return { amount, note }; };
  M.quickAdd = (text) => {
    const q = M.parseQuick(text); if (!q) { UI.toast(t('mini.quickBad'), 'warn'); return false; }
    const P = root.InvParse, sg = P && P.suggestCategory ? P.suggestCategory(q.note, 'receipt') : null; const cat = M.catByKey((sg && sg.catKey) || 'other');
    M.addTx({ type: 'expense', amount: q.amount, date: td(), accountId: M.defAcct(), categoryId: cat, note: q.note, method: 'cash' }); UI.toast(t('mini.quickDone', { a: money(q.amount), n: q.note }), 'ok'); H().commit(); return true;
  };
  function miniState() {
    if (S.locked || !S.data) return { locked: true };
    const d = D(), tt = td(); let safe = null, next = null;
    try { const s = Core.safeToSpend(d, tt); safe = s && typeof s === 'object' ? (s.perDay != null ? s.perDay : s.today != null ? s.today : s.amount) : s; } catch (_) { /* optional */ }
    try { const up = Core.upcoming(d, tt, 31).find((x) => x.kind === 'bill' || x.kind === 'debt-owe'); if (up) next = { name: String(up.note || '').slice(0, 30), date: up.date, amount: up.amount }; } catch (_) { /* optional */ }
    const fmtm = (x) => new Intl.NumberFormat(UI.fmt.lang === 'ar' ? 'ar-u-nu-latn' : UI.fmt.lang === 'fr' ? 'fr-FR' : 'en-US', { style: 'currency', currency: d.settings.currency || 'MAD' }).format(x);
    return { locked: false, hidden: !!S.hide, rtl: d.settings.lang === 'ar', lang: d.settings.lang, theme: d.settings.theme, safe: safe == null || S.hide ? null : fmtm(safe), next: next ? { name: next.name, date: dateFmt(next.date), amount: S.hide ? null : fmtm(next.amount) } : null,
      tx: { safe: t('mini.safe'), next: t('mini.next'), noBill: t('mini.noBill'), quick: t('mini.quick'), add: t('mini.add'), locked: t('mini.locked'), unlock: t('mini.unlock'), close: t('mini.close'), min: t('mini.min') } };
  }
  let pushT = null; const pushMini = () => { clearTimeout(pushT); pushT = setTimeout(() => { try { if (api().miniPush) api().miniPush(miniState()); } catch (_) { /* ignore */ } }, 400); };
  M.pushMini = pushMini;
  if (api().onMiniQuick) api().onMiniQuick((text) => { if (!S.locked && S.data) M.quickAdd(String(text || '')); });
  Object.assign(App.ACT, { 'mini-open': () => api().miniOpen && api().miniOpen(), 'mini-save': () => null });
  M.miniCard = () => html`<section class="card"><h2>${t('mini.title')}</h2><p class="muted small">${t('mini.hint')}</p><div class="head-actions"><button class="btn ghost" data-act="mini-open">${t('mini.open')}</button><button class="btn ghost" data-act="mini-cfg">${t('mini.shortcut')}</button></div></section>`;
  Object.assign(App.ACT, { 'mini-cfg': async () => { const cur = (await api().miniGet()) || {}; M.form({ title: t('mini.title'), values: { shortcut: cur.shortcut || 'CommandOrControl+Alt+M', opacity: cur.opacity || 100 }, fields: [{ n: 'shortcut', l: t('mini.shortcut'), type: 'text', ml: 40, req: true }, { n: 'opacity', l: t('mini.opacity'), type: 'number', step: '1', min: 40, max: 100, req: true }],
    async onSave(v) { const r = await api().miniSet({ shortcut: v.shortcut, opacity: Math.round(v.opacity) }); if (!r || r.ok === false || r.valid === false) return t('mini.bad'); return false; } }); } });

  // ---------------------------------------------------------------- hooks: Reports page button, commit -> achievements + mini feed
  const origCommit = App.h && App.h.commit;
  if (origCommit) { let busy = false; App.h.commit = function () { const r = origCommit.apply(this, arguments); if (!busy && !S.locked) { busy = true; try { if (checkAch()) origCommit.call(this); } finally { busy = false; } pushMini(); } return r; }; }
  // ---------------------------------------------------------------- page protection (Documents) + mini feed after every page draw
  const prot = { on: null };
  const PAGE_KEYS = ['dashboard', 'transactions', 'accounts', 'budget', 'goals', 'debts', 'reports', 'settings', 'gold', 'invoices', 'home', 'loans'].concat(M.PAGES.map((p) => p.key));
  PAGE_KEYS.forEach((k) => { const f = Views[k]; if (typeof f !== 'function' || f.__w) return; const g = function () { const on = k === 'docs'; if (prot.on !== on) { prot.on = on; try { api().uiProtect(on); } catch (_) { /* ignore */ } } pushMini(); return f.apply(this, arguments); }; g.__w = true; Views[k] = g; });
  M.resets = (M.resets || []).concat(() => { prot.on = null; rv.ym = ''; yv.slide = 0; });
  M.reset = () => { (M.resets || []).forEach((f) => { try { f(); } catch (_) { /* ignore */ } }); };
  Views.review = review; Views.prices = prices; Views.year = year; Views.salary = salary; Views.ach = achievements;
})(typeof window !== 'undefined' ? window : globalThis);
