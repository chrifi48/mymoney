/** 1.9 pages and helpers: Children, Retirement simulator, "Can I afford it?", transaction templates, voice notes. */
(function (root) {
  'use strict';
  const App = root.App, M = App.mods, { html, raw } = root.UI, t = (k, p) => root.t(k, p), Core = root.Core, ML = root.MoreLogic, Views = root.Views;
  const H = () => App.h, D = () => App.S.data, td = () => Core.today(), money = (n) => root.UI.money(n);
  const COLORS = ['#6366f1', '#ec4899', '#f59e0b', '#10b981', '#3b82f6', '#ef4444', '#8b5cf6', '#14b8a6'];
  const colIdx = (c) => Math.max(0, COLORS.indexOf(c));
  const tabs = (cur, list, act) => html`<div class="seg-tabs" role="tablist">${list.map(([k, l]) => html`<button type="button" role="tab" aria-selected="${cur === k}" class="${cur === k ? 'on' : ''}" data-act="${act}" data-tab="${k}">${l}</button>`)}</div>`;
  const catName = (id) => { const c = D().categories.find((x) => x.id === id); return c ? Views.catName(c) : '—'; };
  const pct = (a, b) => (b > 0 ? Math.max(0, Math.min(100, Math.round((a / b) * 100))) : 0);
  const bar = (p) => html`<div class="bar" role="progressbar" aria-label="${t('a11y.progress')}" aria-valuenow="${p}" aria-valuemin="0" aria-valuemax="100"><span class="ok" data-w="${p}"></span></div>`;
  

  // ================================================================= CHILDREN
  const kv = { id: '', year: null };
  const kids = () => D().mods.children.list, kid = () => kids().find((k) => k.id === kv.id) || kids()[0];
  const ageOf = (b) => { if (!b) return null; const y = Number(td().slice(0, 4)) - Number(b.slice(0, 4)); return td().slice(5) < b.slice(5) ? y - 1 : y; };
  M.kidsAttention = (d, today) => ((d.mods.children && d.mods.children.list) || []).some((c) => (c.back && ML.nextRentree(today) <= ML_add(today, 30)) || (c.bday && c.birth && ML.nextBirthday(c.birth, today) <= ML_add(today, 14)));
  const ML_add = (day, n) => root.ModsLogic.addDays(day, n);
  function kidsPage() {
    const list = kids(), c = kid();
    if (!c) return html`${M.head('children', html`<button class="btn primary" data-act="kd-add">＋ ${t('kd.add')}</button>`)}${M.empty(t('kd.none'), 'children')}`;
    const year = kv.year || Number(td().slice(0, 4)), st = ML.childStats(D().transactions, c.id, year, td().slice(0, 7));
    const cats = Object.entries(st.byCat).sort((a, b) => b[1] - a[1]), max = cats.length ? cats[0][1] : 1;
    const acct = c.acctId && M.acct(c.acctId), bal = acct ? Core.accountBalance(D(), acct.id) : null, age = ageOf(c.birth);
    const nb = c.bday && c.birth ? ML.nextBirthday(c.birth, td()) : null, nr = c.back ? ML.nextRentree(td()) : null;
    return html`${M.head('children', html`<button class="btn ghost" data-act="kd-exp">＋ ${t('kd.expense')}</button><button class="btn ghost" data-act="kd-edit">${t('m.edit')}</button><button class="btn danger-ghost" data-act="kd-del">${t('m.delete')}</button><button class="btn primary" data-act="kd-add">＋ ${t('kd.add')}</button>`)}
      ${list.length > 1 ? tabs(c.id, list.map((k) => [k.id, k.name]), 'kd-pick') : ''}
      <p class="kid-line"><span class="kid-dot col-${colIdx(c.color) + 1}" aria-hidden="true"></span><b>${c.name}</b>${age != null ? html` · ${t('kd.age', { n: age })}` : ''}</p>
      <div class="kpis">${M.kpi(t('kd.month'), money(st.monthTotal))}${M.kpi(t('kd.year', { y: year }), money(st.yearTotal))}${bal != null ? M.kpi(t('kd.saved'), money(bal)) : ''}${nr || nb ? M.kpi(t('kd.next'), [nr ? t('kd.rentree') + ' ' + M.dateFmt(nr) : '', nb ? t('kd.bday') + ' ' + M.dateFmt(nb) : ''].filter(Boolean).join(' · ')) : ''}</div>
      <section class="card"><h2>${t('kd.byCat')}<span class="row-actions"><button type="button" class="icon-btn" data-act="kd-year" data-d="-1" aria-label="${t('kd.prevYear')}">‹</button><b>${year}</b><button type="button" class="icon-btn" data-act="kd-year" data-d="1" aria-label="${t('kd.nextYear')}">›</button></span></h2>
        ${cats.length ? html`<ul class="plain">${cats.map(([id, v]) => html`<li class="mrow"><span class="grow"><b>${catName(id)}</b>${bar(pct(v, max))}</span><b>${money(v)}</b></li>`)}</ul>` : html`<p class="muted">${t('kd.noSpend')}</p>`}</section>
      <section class="card"><h2>${t('kd.byMonth')}</h2><div class="table-wrap" tabindex="0"><table class="tbl compact"><thead><tr>${st.byMonth.map((_, i) => html`<th scope="col">${i + 1}</th>`)}</tr></thead><tbody><tr>${st.byMonth.map((v) => html`<td>${v ? root.UI.compact ? root.UI.compact(v) : Math.round(v) : '·'}</td>`)}</tr></tbody></table></div></section>
      <section class="card"><h2>${t('kd.goals')}<button type="button" class="btn ghost sm" data-act="kd-goal">＋ ${t('kd.addGoal')}</button></h2>
        ${c.goals.length ? c.goals.map((g) => { const n = ML.childGoalNeed(g, td()); return html`<div class="mrow"><div class="grow"><b>${g.name}</b>${bar(pct(g.saved, g.target))}<span class="muted small">${money(g.saved)} / ${money(g.target)}${g.deadline ? ' · ' + M.dateFmt(g.deadline) : ''}${n.monthly != null && n.left > 0 ? ' · ' + t('kd.need', { a: money(n.monthly) }) : ''}</span></div>
          <button type="button" class="btn ghost sm" data-act="kd-goal-add" data-id="${g.id}">＋ ${t('kd.addMoney')}</button><button type="button" class="icon-btn" data-act="kd-goal" data-id="${g.id}" aria-label="${t('m.edit')}">✎</button><button type="button" class="icon-btn" data-act="kd-goal-del" data-id="${g.id}" aria-label="${t('m.delete')}">🗑</button></div>`; }) : html`<p class="muted">${t('kd.noGoals')}</p>`}</section>`;
  }
  const kidFields = () => [{ n: 'name', l: t('kd.name'), type: 'text', req: true, ml: 40, wide: true }, { n: 'birth', l: t('kd.birth'), type: 'date' }, { n: 'color', l: t('kd.color'), type: 'select', o: COLORS.map((c, i) => [c, t('kd.c' + (i + 1))]), def: COLORS[0] },
    { n: 'acctId', l: t('kd.acct'), type: 'select', o: [['', '—']].concat(M.acctOptions()), hint: t('kd.acctHint') }, { n: 'back', l: t('kd.remBack'), type: 'check', def: true, wide: true }, { n: 'bday', l: t('kd.remBday'), type: 'check', def: true, wide: true }];
  const kidForm = (c) => M.form({ title: c ? t('kd.edit') : t('kd.add'), fields: kidFields(), values: c || {}, onSave(v) {
    const rec = { name: v.name, birth: v.birth, color: v.color, acctId: v.acctId, back: v.back, bday: v.bday };
    if (c) Object.assign(c, rec); else { const n = Object.assign({ id: M.uid(), goals: [] }, rec); kids().push(n); kv.id = n.id; } } });
  M.childField = (cur) => (kids().length ? html`<label class="fld wide"><span>${t('kd.forChild')}</span><select name="child"><option value="">—</option>${kids().map((k) => html`<option value="${k.id}" ${cur.child === k.id ? 'selected' : ''}>${k.name}</option>`)}</select></label>` : '');
  M.childSubmit = (fd, tx) => { const v = fd.get('child'); if (v) tx.child = v; else if (fd.has('child')) delete tx.child; };

  // ================================================================= RETIREMENT
  const RT_FIELDS = [['age', 'rt.age', 0, 100, 1], ['retireAge', 'rt.retireAge', 1, 100, 1], ['savings', 'rt.savings', 0, 1e10, 100], ['monthly', 'rt.monthly', 0, 1e8, 50], ['inc', 'rt.inc', 0, 100, 0.5], ['pension', 'rt.pension', 0, 1e8, 50], ['years', 'rt.years', 1, 60, 1], ['infl', 'rt.infl', -5, 50, 0.1]];
  const num = (v) => root.UI.num ? root.UI.num(v) : String(v);
  function growthSvg(scen) {
    const W = 620, Hh = 230, P = 34, n = Math.max(1, scen[0].res.rows.length - 1), max = Math.max(1, ...scen.map((s) => s.res.nominal));
    const path = (rows) => rows.map((r, i) => `${i ? 'L' : 'M'}${(P + (i / n) * (W - P - 10)).toFixed(1)} ${(Hh - 26 - (r.balance / max) * (Hh - 46)).toFixed(1)}`).join('');
    const r0 = scen[0].res.rows[0], rN = scen[0].res.rows[n];
    return raw(`<svg class="growth" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${root.UI.esc(t('rt.chartAlt', { a: r0.age, b: rN.age, v: Math.round(scen[1].res.nominal) }))}"><path d="M${P} ${Hh - 26}H${W - 10}M${P} 10V${Hh - 26}" stroke="currentColor" stroke-opacity=".3" fill="none"/>${scen.map((s, i) => `<path class="l${i + 1}" d="${path(s.res.rows)}" fill="none" stroke-width="3" stroke-linecap="round"/>`).join('')}<text x="${P}" y="${Hh - 6}" font-size="12" fill="currentColor">${r0.age}</text><text x="${W - 30}" y="${Hh - 6}" font-size="12" fill="currentColor">${rN.age}</text></svg>`);
  }
  function retireOut() {
    const r = D().mods.retire, sc = ML.retireScenarios(r, r.sc);
    if (!(r.retireAge > r.age)) return html`<p class="muted" role="status">${t('rt.ageErr')}</p>`;
    const mid = sc[1].res;
    return html`<div class="scen">${sc.map((s, i) => html`<div class="card"><h3><span class="sw sw-${i + 1}" aria-hidden="true"></span>${t('rt.s.' + s.key)} · ${num(s.ret)}%</h3>
        <p class="muted small">${t('rt.atRet')}</p><b class="big">${money(s.res.nominal)}</b><p class="muted small">${t('rt.today')}: <b>${money(s.res.real)}</b></p>
        <p class="muted small">${t('rt.income', { n: r.years })}</p><b>${money(s.res.income)}</b> <span class="muted small">(${t('rt.today')}: ${money(s.res.incomeReal)})</span>
        ${r.pension > 0 ? html`<p class="muted small">${t('rt.withPension')}: <b>${money(s.res.totalIncomeReal)}</b> ${t('rt.today')}</p>` : ''}</div>`)}</div>
      <section class="card"><h2>${t('rt.growth')}</h2>${growthSvg(sc)}<p class="muted small">${t('rt.legend')}</p></section>
      <section class="card"><h2>${t('rt.table')} · ${num(r.sc.medium)}%</h2><div class="table-wrap short" tabindex="0"><table class="tbl compact"><thead><tr><th scope="col">${t('rt.ageCol')}</th><th scope="col">${t('rt.nominal')}</th><th scope="col">${t('rt.real')}</th><th scope="col">${t('rt.paid')}</th></tr></thead><tbody>${mid.rows.map((x) => html`<tr><td>${x.age}</td><td>${money(x.balance)}</td><td>${money(x.real)}</td><td>${money(x.contributed)}</td></tr>`)}</tbody></table></div></section>`;
  }
  function retirePage() {
    const r = D().mods.retire;
    return html`${M.head('retire')}<p class="banner info">${t('rt.disclaimer')}</p>
      <section class="card"><h2>${t('rt.inputs')}</h2><div class="form-grid">${RT_FIELDS.map(([k, l, mn, mx, st]) => html`<label class="fld"><span>${t(l)}</span><input type="number" data-rt="${k}" min="${mn}" max="${mx}" step="${st}" inputmode="decimal" value="${r[k]}"></label>`)}</div>
        <h3 class="sec">${t('rt.rates')}</h3><div class="form-grid">${['careful', 'medium', 'optimistic'].map((k) => html`<label class="fld"><span>${t('rt.s.' + k)} (%)</span><input type="number" data-rts="${k}" min="-20" max="50" step="0.1" inputmode="decimal" value="${r.sc[k]}"></label>`)}</div></section>
      <div id="rt-out" aria-live="polite">${retireOut()}</div>`;
  }
  document.addEventListener('input', (e) => {
    const el = e.target; if (!el.dataset || (el.dataset.rt == null && el.dataset.rts == null) || App.S.view !== 'retire') return;
    const r = D().mods.retire, v = Number(String(el.value).replace(',', '.')); if (!Number.isFinite(v)) return;
    const lim = el.dataset.rt ? RT_FIELDS.find((f) => f[0] === el.dataset.rt) : null, lo = lim ? lim[2] : -20, hi = lim ? lim[3] : 50;
    if (v < lo || v > hi) return;
    if (el.dataset.rt) r[el.dataset.rt] = ['age', 'retireAge', 'years'].includes(el.dataset.rt) ? Math.round(v) : v; else r.sc[el.dataset.rts] = v;
    const out = document.getElementById('rt-out'); if (out) { out.innerHTML = retireOut().s; root.UI.applyDynamic && root.UI.applyDynamic(out); }
    clearTimeout(retireTimer); retireTimer = setTimeout(() => H().persist(), 600);
  });
  let retireTimer = null;

  // ================================================================= CAN I AFFORD IT?
  const av = { res: null, inp: null };
  const liquid = () => D().accounts.filter((a) => ['cash', 'bank', 'savings', 'wallet'].includes(a.type)).reduce((s, a) => s + Core.accountBalance(D(), a.id), 0);
  function avgNet() {
    const t0 = root.ModsLogic.addDays(td(), -90); let inc = 0, exp = 0;
    D().transactions.forEach((x) => { if (x.date < t0 || x.date > td() || x.adjust) return; if (x.type === 'income') inc += x.amount; else if (x.type === 'expense') exp += x.amount; });
    return { net: (inc - exp) / 3, spend: exp / 3 };
  }
  const planFlows = () => { const out = []; D().mods.afford.plans.filter((p) => !p.done).forEach((p) => { const per = p.price / p.months; for (let i = 0; i < p.months; i++) out.push({ date: ML.ymAdd(p.date.slice(0, 7), i) + '-01', amount: -per }); }); return out; };
  function affordRun(o) {
    const d = D(), ym = td().slice(0, 7), a = M.acct(o.acctId), n = avgNet(), horizon = Math.max(180, o.months * 31 + 60);
    const flows = (Core.upcoming(d, td(), horizon) || []).filter((i) => i.kind === 'debt-owe' || i.kind === 'debt-owed').map((i) => ({ date: i.date, amount: i.kind === 'debt-owe' ? -i.amount : i.amount }));
    const b = Core.budgetStatus(d, ym).find((x) => x.categoryId === o.catId);
    const goals = d.goals.map((g) => { const p = Core.goalPlan(g, td()); return { id: g.id, name: g.name, remaining: p.remaining, monthly: p.monthly || 0 }; }).filter((g) => g.remaining > 0 && g.monthly > 0);
    const inp = { price: o.price, months: o.months, today: td(), balance: a ? Core.accountBalance(d, a.id) : 0, minBalance: a && a.minBalance ? a.minBalance : 0, net: n.net, flows, extraPlanned: planFlows(), budget: b ? { limit: b.budget, spent: b.spent } : null, goals, emergency: n.spend > 0 ? { liquid: liquid(), monthlySpend: n.spend, target: 3 } : null };
    return { inp, res: ML.afford(inp), o };
  }
  function reasonText(r, cur) {
    switch (r.k) {
      case 'below0': return t('af.r.below0', { m: r.month, a: money(r.amt) });
      case 'belowAlert': return t('af.r.belowAlert', { m: r.month });
      case 'budget': return t('af.r.budget', { a: money(r.over) });
      case 'goals': return r.list.map((g) => (g.delay < 0 ? t('af.r.goalNever', { g: g.name }) : t('af.r.goal', { g: g.name, n: g.delay }))).join(' ');
      case 'emergency': return t('af.r.emergency', { n: num(r.after), t: r.target });
      case 'emergencyLow': return t('af.r.emergencyLow', { n: num(r.after), t: r.target });
      default: return '';
    }
  }
  function affordOut() {
    if (!av.res) return '';
    const { res, o } = av.res, lv = res.level, lab = t('af.' + lv);
    const way = lv === 'green' ? '' : (res.waitMonths ? t('af.wait', { n: res.waitMonths }) : '') + (res.saveMore ? ' ' + t('af.save', { a: money(res.saveMore) }) : '');
    return html`<div class="traffic ${lv}" role="status"><span class="dot" aria-hidden="true">${lv === 'green' ? '✓' : lv === 'orange' ? '!' : '✕'}</span><div><h3>${lab}</h3><p>${t('af.sum', { p: money(o.months === 1 ? o.price : res.payment), w: o.months === 1 ? t('af.now') : t('af.perMonth', { n: o.months }) })}</p>
        ${res.reasons.length ? html`<ul>${res.reasons.map((r) => html`<li>${reasonText(r)}</li>`)}</ul>` : html`<p>${t('af.fine')}</p>`}${way ? html`<p><b>${way}</b></p>` : ''}</div></div>
      <div class="row-actions wrap spaced"><button type="button" class="btn" data-act="af-plan">${t('af.plan')}</button><button type="button" class="btn" data-act="af-goal">${t('af.goal')}</button><button type="button" class="btn primary" data-act="af-buy">${t('af.buy')}</button></div>`;
  }
  function affordPage() {
    const plans = D().mods.afford.plans, v = av.o || { name: '', price: '', months: 1, acctId: M.defAcct(), catId: M.catByKey('shopping') || M.catByKey('other') };
    return html`${M.head('afford')}<p class="muted">${t('af.intro')}</p>
      <section class="card"><form id="af-form" class="form-grid" autocomplete="off">
        <label class="fld wide"><span>${t('af.item')}</span><input name="name" maxlength="60" value="${v.name}"></label>
        <label class="fld"><span>${t('af.price')}</span><input name="price" type="number" step="0.01" min="0.01" max="1000000000" inputmode="decimal" required value="${v.price}"></label>
        <label class="fld"><span>${t('af.how')}</span><select name="mode"><option value="1" ${v.months === 1 ? 'selected' : ''}>${t('af.payNow')}</option><option value="n" ${v.months > 1 ? 'selected' : ''}>${t('af.installments')}</option></select></label>
        <label class="fld"><span>${t('af.months')}</span><input name="months" type="number" min="2" max="120" step="1" value="${v.months > 1 ? v.months : 12}"></label>
        <label class="fld"><span>${t('af.from')}</span><select name="acctId">${M.acctOptions().map(([k, l]) => html`<option value="${k}" ${v.acctId === k ? 'selected' : ''}>${l}</option>`)}</select></label>
        <label class="fld"><span>${t('af.cat')}</span><select name="catId">${M.catOptions('expense').map(([k, l]) => html`<option value="${k}" ${v.catId === k ? 'selected' : ''}>${l}</option>`)}</select></label>
        <div class="fld"><span>&nbsp;</span><button class="btn primary" type="submit">${t('af.check')}</button></div></form></section>
      <div id="af-out" aria-live="polite">${affordOut()}</div>
      <section class="card"><h2>${t('af.plans')}</h2>${plans.length ? plans.map((p) => html`<div class="mrow"><div class="grow"><b>${p.name || '—'}</b><span class="muted small">${money(p.price)}${p.months > 1 ? ' · ' + t('af.perMonth', { n: p.months }) : ''} · ${M.dateFmt(p.date)}</span></div>${p.done ? M.pill(t('af.bought'), 'ok') : html`<button type="button" class="btn ghost sm" data-act="af-done" data-id="${p.id}">${t('af.markBought')}</button>`}<button type="button" class="icon-btn" data-act="af-del" data-id="${p.id}" aria-label="${t('m.delete')}">🗑</button></div>`) : html`<p class="muted">${t('af.noPlans')}</p>`}<p class="muted small">${t('af.plansHint')}</p></section>`;
  }
  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'af-form') return; e.preventDefault();
    const f = new FormData(e.target), price = Number(f.get('price')), months = f.get('mode') === 'n' ? Math.round(Number(f.get('months'))) : 1;
    if (!(price > 0) || !(months >= 1 && months <= 120)) return App.h.fail(t('err.amount'));
    av.o = { name: String(f.get('name') || '').trim().slice(0, 60), price: Core.round2(price), months, acctId: f.get('acctId'), catId: f.get('catId') };
    av.res = affordRun(av.o); const out = document.getElementById('af-out'); if (out) out.innerHTML = affordOut().s;
  });

  // ================================================================= TEMPLATES (one-click transactions)
  const tpls = () => D().mods.templates.list;
  const tplLabel = (x) => `${x.name} · ${money(x.amount)}`;
  M.tplBar = (isEdit) => {
    if (isEdit || !tpls().length) return '';
    return html`<div class="tpl-bar" role="group" aria-label="${t('tp.title')}">${tpls().slice(0, 12).map((x) => html`<button type="button" class="tpl-chip" data-act="tpl-use" data-id="${x.id}">${x.name} <small>${money(x.amount)}</small></button>`)}</div>`;
  };
  M.tplSaveField = (isEdit) => html`<label class="check wide"><input type="checkbox" name="savetpl"> ${t('tp.saveAs')}</label>`;
  M.tplSubmit = (fd, tx) => {
    if (fd.get('savetpl') !== 'on' || tx.type === 'transfer') return;
    if (tpls().length >= 30) return root.UI.toast(t('tp.max'), 'warn');
    const c = D().categories.find((k) => k.id === tx.categoryId);
    tpls().push({ id: M.uid(), name: (tx.note || (c ? Views.catName(c) : '')).slice(0, 40) || t('tp.new'), type: tx.type, amount: tx.amount, categoryId: tx.categoryId, accountId: tx.accountId, note: tx.note || '', method: tx.method || 'bank', ask: false, child: tx.child || '' });
    root.UI.toast(t('tp.saved'), 'ok');
  };
  function useTemplate(x) {
    const preset = { type: x.type, amount: x.amount, categoryId: x.categoryId, accountId: x.accountId, note: x.note, method: x.method, date: td(), child: x.child };
    if (x.ask || D().mods.templates.askAll) { root.UI.closeTopModal && root.UI.closeTopModal(); setTimeout(() => App.openTxForm(null, preset), 60); return; }       // amount editable first
    if (!D().accounts.some((a) => a.id === x.accountId) || !D().categories.some((c) => c.id === x.categoryId)) return root.UI.toast(t('tp.broken'), 'danger');
    const nt = { id: Core.uid(), ts: Date.now(), type: x.type, amount: x.amount, date: td(), accountId: x.accountId, categoryId: x.categoryId, note: x.note, method: x.method || 'bank' };
    if (x.child && kids().some((k) => k.id === x.child)) nt.child = x.child;
    D().transactions.push(nt); App.S.lastAccount = x.accountId;
    root.UI.closeTopModal && root.UI.closeTopModal(); root.UI.toast(t('tp.added', { n: x.name }), 'ok'); H().commit();
  }
  /** Bar on the Transactions page: template chips + "save as template?" suggestions for entries repeated 3+ times. */
  M.txBar = () => {
    const sug = ML.suggestTemplates(D().transactions, tpls(), D().mods.templates.dismissed);
    return html`${tpls().length ? html`<div class="tpl-bar" role="group" aria-label="${t('tp.title')}"><span class="muted small">${t('tp.title')}:</span>${tpls().slice(0, 12).map((x) => html`<button type="button" class="tpl-chip" data-act="tpl-use" data-id="${x.id}">${x.name} <small>${money(x.amount)}</small></button>`)}<button type="button" class="btn ghost sm" data-act="tpl-manage">${t('tp.manage')}</button></div>` : ''}
      ${sug.slice(0, 1).map((s) => html`<div class="banner info" role="status">${t('tp.suggest', { n: s.sample.note || catName(s.sample.categoryId), a: money(s.sample.amount), c: s.count })} <button type="button" class="link" data-act="tpl-accept" data-key="${s.key}">${t('tp.yes')}</button> · <button type="button" class="link" data-act="tpl-dismiss" data-key="${s.key}">${t('tp.no')}</button></div>`)}`;
  };
  function manageTemplates() {
    const draw = () => html`${tpls().length ? html`<ul class="plain">${tpls().map((x, i) => html`<li class="mrow"><span class="grow"><b>${x.name}</b><span class="muted small">${money(x.amount)} · ${catName(x.categoryId)}${x.ask ? ' · ' + t('tp.askShort') : ''}</span></span>
        <button type="button" class="icon-btn" data-tp="up" data-i="${i}" aria-label="${t('m.home.up')}" ${i === 0 ? 'disabled' : ''}>↑</button><button type="button" class="icon-btn" data-tp="down" data-i="${i}" aria-label="${t('m.home.down')}" ${i === tpls().length - 1 ? 'disabled' : ''}>↓</button>
        <button type="button" class="icon-btn" data-tp="edit" data-i="${i}" aria-label="${t('m.edit')}">✎</button><button type="button" class="icon-btn" data-tp="del" data-i="${i}" aria-label="${t('m.delete')}">🗑</button></li>`)}</ul>` : html`<p class="muted">${t('tp.none')}</p>`}
      <label class="check"><input type="checkbox" data-tp-ask ${D().mods.templates.askAll ? 'checked' : ''}> ${t('tp.askAll')}</label><p class="muted small">${t('tp.max30', { n: tpls().length })}</p>`;
    root.UI.openModal({ title: t('tp.manage'), noForm: true, cancel: t('close'), body: html`<div id="tp-list">${draw()}</div>`,
      onOpen() {
        const m = document.querySelector('.modal'), box = m.querySelector('#tp-list'), redraw = () => { box.innerHTML = draw().s; };
        box.addEventListener('change', (e) => { if (e.target.matches('[data-tp-ask]')) { D().mods.templates.askAll = e.target.checked; H().persist(); } });
        box.addEventListener('click', (e) => {
          const b = e.target.closest('[data-tp]'); if (!b) return; const i = Number(b.dataset.i), l = tpls();
          if (b.dataset.tp === 'del') { l.splice(i, 1); H().commit(); redraw(); }
          else if (b.dataset.tp === 'up' && i > 0) { [l[i - 1], l[i]] = [l[i], l[i - 1]]; H().commit(); redraw(); }
          else if (b.dataset.tp === 'down' && i < l.length - 1) { [l[i + 1], l[i]] = [l[i], l[i + 1]]; H().commit(); redraw(); }
          else if (b.dataset.tp === 'edit') {
            const x = l[i]; root.UI.closeTopModal();
            M.form({ title: t('m.edit'), values: x, fields: [{ n: 'name', l: t('tp.name'), type: 'text', req: true, ml: 40, wide: true }, { n: 'amount', l: t('f.amount'), type: 'number', req: true, min: 0.01, max: 1e9 }, { n: 'categoryId', l: t('f.category'), type: 'select', o: M.catOptions(x.type) }, { n: 'accountId', l: t('f.account'), type: 'select', o: M.acctOptions() }, { n: 'note', l: t('f.note'), type: 'text', ml: 120, wide: true }, { n: 'ask', l: t('tp.ask'), type: 'check', wide: true }],
              onSave(v) { Object.assign(x, { name: v.name, amount: Core.round2(v.amount), categoryId: v.categoryId, accountId: v.accountId, note: v.note, ask: v.ask }); } });
          }
        });
      } });
  }

  // ================================================================= VOICE NOTE
  const vn = { blob: null, id: '', removed: false, rec: null, stream: null, timer: null, t0: 0, audio: null };
  const fmtSec = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  M.voiceField = (cur) => html`<div class="voice-box wide" id="vn-box" role="group" aria-label="${t('vn.title')}"><span><b>${t('vn.title')}</b></span>
    <button type="button" class="btn ghost sm" data-vn="rec">${M.icon('mic')} ${t('vn.rec')}</button><button type="button" class="btn ghost sm" data-vn="stop" hidden>${M.icon('stop')} ${t('vn.stop')}</button>
    <button type="button" class="btn ghost sm" data-vn="play" hidden>${M.icon('play')} ${t('vn.play')}</button><button type="button" class="btn ghost sm" data-vn="del" hidden>🗑 ${t('vn.del')}</button><span class="muted small" id="vn-status" role="status" aria-live="polite"></span></div>`;
  function vnStopStream() { try { if (vn.stream) vn.stream.getTracks().forEach((x) => x.stop()); } catch (_) { /* ignore */ } vn.stream = null; clearInterval(vn.timer); vn.timer = null; }
  function vnRefresh(box, recording) {
    const has = !!(vn.blob || (vn.id && !vn.removed)), q = (n) => box.querySelector(`[data-vn=${n}]`);
    q('rec').hidden = recording; q('rec').textContent = ''; q('rec').append(...[M.icon('mic').s ? new DOMParser().parseFromString(M.icon('mic').s, 'text/html').body.firstChild : '', document.createTextNode(' ' + (has ? t('vn.again') : t('vn.rec')))]);
    q('stop').hidden = !recording; q('play').hidden = recording || !has; q('del').hidden = recording || !has;
  }
  M.txOpen = (form, cur) => {
    const box = form.querySelector('#vn-box'); if (!box) return;
    Object.assign(vn, { blob: null, id: cur && cur.voice ? cur.voice : '', removed: false, rec: null, audio: null });
    const st = box.querySelector('#vn-status'); vnRefresh(box, false);
    const gone = new MutationObserver(() => { if (!document.contains(box)) { gone.disconnect(); vnStopStream(); try { if (vn.rec && vn.rec.state === 'recording') vn.rec.stop(); } catch (_) { /* ignore */ } if (vn.audio) vn.audio.pause(); } });
    gone.observe(document.getElementById('modal-root') || document.body, { childList: true, subtree: true });
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-vn]'); if (!b) return; const a = b.dataset.vn;
      if (a === 'rec') {
        try {
          await H().ipc(root.api.micArm());                                               // the microphone is allowed for a few seconds only, right now
          vn.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const mime = ['audio/webm;codecs=opus', 'audio/webm'].find((m) => root.MediaRecorder && MediaRecorder.isTypeSupported(m)); if (!mime) throw new Error('nomime');
          const chunks = []; vn.rec = new MediaRecorder(vn.stream, { mimeType: mime, audioBitsPerSecond: 24000 });
          vn.rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };
          vn.rec.onstop = () => { vnStopStream(); vn.blob = new Blob(chunks, { type: 'audio/webm' }); vn.removed = false; st.textContent = t('vn.saved'); vnRefresh(box, false); };
          vn.rec.start(); vn.t0 = Date.now(); vnRefresh(box, true);
          vn.timer = setInterval(() => { const s = Math.floor((Date.now() - vn.t0) / 1000); st.textContent = t('vn.recording') + ' ' + fmtSec(s) + ' / 1:00'; if (s >= 60) { try { vn.rec.stop(); } catch (_) { /* ignore */ } } }, 250);
        } catch (er) { vnStopStream(); st.textContent = t('vn.denied'); vnRefresh(box, false); }
      } else if (a === 'stop') { try { vn.rec.stop(); } catch (_) { /* ignore */ } }
      else if (a === 'del') { vn.blob = null; vn.removed = true; st.textContent = ''; if (vn.audio) vn.audio.pause(); vnRefresh(box, false); }
      else if (a === 'play') { try { await playBlob(vn.blob || (vn.id ? await fetchVoice(vn.id) : null)); } catch (_) { st.textContent = t('vn.err'); } }
    });
  };
  async function fetchVoice(id) {
    const r = await H().ipc(root.api.getAttachment(id)); const bin = atob(r.b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Blob([u], { type: 'audio/webm' });
  }
  async function playBlob(blob) {
    if (!blob) return; if (vn.audio) { vn.audio.pause(); }
    const url = URL.createObjectURL(blob), a = new Audio(url); vn.audio = a; a.onended = () => URL.revokeObjectURL(url); await a.play();
  }
  const toB64 = (blob) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(blob); });
  M.txVoice = (tx) => {
    vnStopStream(); if (!tx) return;
    if (vn.blob) { const b = vn.blob; vn.blob = null; toB64(b).then((s) => H().ipc(root.api.voiceSave(s))).then((r) => { tx.voice = r.id; H().commit(); }).catch((e) => H().errToast(e)); }
    else if (vn.removed) { delete tx.voice; vn.removed = false; }
  };

  Object.assign(App.ACT, {
    'kd-add': () => kidForm(null), 'kd-edit': () => kidForm(kid()), 'kd-pick': (el) => { kv.id = el.dataset.tab; H().render(); }, 'kd-year': (el) => { kv.year = (kv.year || Number(td().slice(0, 4))) + Number(el.dataset.d); H().render(); },
    'kd-del': () => { const c = kid(); M.confirmDel(c.name, () => { D().transactions.forEach((x) => { if (x.child === c.id) delete x.child; }); D().mods.children.list = kids().filter((k) => k !== c); kv.id = ''; }); },
    'kd-exp': () => App.openTxForm(null, { type: 'expense', child: kid().id }),
    'kd-goal': (el) => { const c = kid(), g = el.dataset.id ? c.goals.find((x) => x.id === el.dataset.id) : null;
      M.form({ title: g ? t('m.edit') : t('kd.addGoal'), values: g || {}, fields: [{ n: 'name', l: t('kd.goalName'), type: 'text', req: true, ml: 60, wide: true }, { n: 'target', l: t('kd.target'), type: 'number', req: true, min: 1, max: 1e9 }, { n: 'saved', l: t('kd.savedSoFar'), type: 'number', min: 0, max: 1e9, def: 0 }, { n: 'deadline', l: t('kd.deadline'), type: 'date' }],
        onSave(v) { const rec = { name: v.name, target: Core.round2(v.target), saved: Core.round2(v.saved || 0), deadline: v.deadline }; if (g) Object.assign(g, rec); else if (c.goals.length >= 20) return t('m.tooMany'); else c.goals.push(Object.assign({ id: M.uid() }, rec)); } }); },
    'kd-goal-add': (el) => { const c = kid(), g = c.goals.find((x) => x.id === el.dataset.id); M.form({ title: g.name, fields: [{ n: 'amt', l: t('kd.addMoney'), type: 'number', req: true, min: 0.01, max: 1e9 }], onSave(v) { g.saved = Core.round2(g.saved + v.amt); } }); },
    'kd-goal-del': (el) => { const c = kid(), g = c.goals.find((x) => x.id === el.dataset.id); M.confirmDel(g.name, () => { c.goals = c.goals.filter((x) => x !== g); }); },
    'af-plan': () => { const { o } = av.res; D().mods.afford.plans.push({ id: M.uid(), name: o.name || t('af.item'), price: o.price, months: o.months, date: td(), acctId: o.acctId, catId: o.catId, done: false }); H().commit(); root.UI.toast(t('af.planned'), 'ok'); },
    'af-goal': () => { const { o } = av.res; D().goals.push({ id: Core.uid(), name: o.name || t('af.item'), target: o.price, saved: 0, deadline: '' }); H().commit(); root.UI.toast(t('af.goalMade'), 'ok'); },
    'af-buy': () => { const { o } = av.res; App.openTxForm(null, { type: 'expense', amount: o.months === 1 ? o.price : Core.round2(o.price / o.months), note: o.name, accountId: o.acctId, categoryId: o.catId }); },
    'af-done': (el) => { const p = D().mods.afford.plans.find((x) => x.id === el.dataset.id); if (p) p.done = true; H().commit(); },
    'af-del': (el) => { D().mods.afford.plans = D().mods.afford.plans.filter((x) => x.id !== el.dataset.id); H().commit(); },
    'tpl-use': (el) => { const x = tpls().find((k) => k.id === el.dataset.id); if (x) useTemplate(x); }, 'tpl-manage': manageTemplates,
    'tpl-accept': (el) => { const s = ML.suggestTemplates(D().transactions, tpls(), D().mods.templates.dismissed).find((x) => x.key === el.dataset.key); if (!s || tpls().length >= 30) return; const x = s.sample; tpls().push({ id: M.uid(), name: (x.note || catName(x.categoryId)).slice(0, 40), type: x.type, amount: x.amount, categoryId: x.categoryId, accountId: x.accountId, note: x.note || '', method: x.method || 'bank', ask: false, child: '' }); H().commit(); root.UI.toast(t('tp.saved'), 'ok'); },
    'tpl-dismiss': (el) => { const l = D().mods.templates.dismissed; if (!l.includes(el.dataset.key)) l.push(el.dataset.key); if (l.length > 200) l.shift(); H().commit(); },
    'vn-play': async (el) => { const tx = D().transactions.find((x) => x.id === el.dataset.id); if (!tx || !tx.voice) return; try { await playBlob(await fetchVoice(tx.voice)); } catch (e) { root.UI.toast(t('vn.err'), 'danger'); } },
    'afford-open': () => H().go('afford'),
  });
  M.affordBtn = () => html`<button type="button" class="btn ghost" data-act="afford-open" title="${t('af.tip')}">${M.icon('afford')} ${t('af.btn')}</button>`;
  Object.assign(M.EMPTY, { children: ['kd-add', 'goal'] });
  Views.children = kidsPage; Views.retire = retirePage; Views.afford = affordPage;
  M.resets = (M.resets || []).concat(() => { kv.id = ''; kv.year = null; av.res = null; av.o = null; });
})(typeof window !== 'undefined' ? window : globalThis);
