/**
 * Life modules, part A: health refunds, car, documents vault, cash counter, Ramadan mode.
 * Every expense or refund created here is a REAL transaction (balances, budgets and reports stay right) with a small `ref` link back.
 */
(function (root) {
  'use strict';
  const { html, money, dateFmt, num } = UI;
  const M = App.mods, S = App.S, H = () => App.h, D = () => S.data, L = root.ModsLogic, td = () => Core.today(), api = () => window.api;
  const sub = (x) => (S.hide ? '••••' : money(x));
  const pill = (st) => M.pill(t('h.st.' + st), { to_send: 'warn', sent: 'info', partly: 'info', refunded: 'ok', rejected: 'bad' }[st]);
  const tabs = (cur, list, act) => html`<div class="seg-tabs" role="tablist">${list.map(([k, l]) => html`<button role="tab" aria-selected="${cur === k}" class="${cur === k ? 'on' : ''}" data-act="${act}" data-tab="${k}">${l}</button>`)}</div>`;
  const ask = (title, fields, vals, onSave) => M.form({ title, fields, values: vals, onSave });

  // ================================================================= 1. HEALTH REFUNDS
  const KINDS = ['doctor', 'pharmacy', 'lab', 'dentist', 'optician', 'hospital'];
  const hv = { open: null };
  const hCat = () => M.catByKey('health'), orgsOf = () => D().mods.health.orgs;
  function health() {
    const d = D(), m = d.mods.health, st = L.healthStats(m.claims, td()), due = L.healthDue(m.claims, td(), m.cfg);
    const claims = m.claims.slice().sort((a, b) => b.date.localeCompare(a.date));
    return html`${M.head('health', html`<button class="btn ghost" data-act="h-settings">${t('h.settings')}</button><button class="btn primary" data-act="h-add">＋ ${t('h.add')}</button>`)}
      <p class="muted small">${t('h.help')}</p>
      <div class="kpis">${M.kpi(t('h.waiting'), sub(st.waiting))}${M.kpi(t('h.year'), sub(st.refundedYear), 'income')}${M.kpi(t('h.avg'), st.avgDays == null ? t('h.avgNone') : t('m.days', { n: st.avgDays }))}</div>
      ${due.map((x) => { const c = M.byId(m.claims, x.id); return html`<div class="banner warn">${c.desc || c.org} · ${t(x.kind === 'send' ? 'h.st.to_send' : 'h.st.sent')} · ${t('m.days', { n: x.age })}</div>`; })}
      ${st.perOrg.length ? html`<section class="card"><h2>${t('h.byOrg')}</h2><div class="table-wrap"><table class="tbl"><thead><tr><th>${t('h.org')}</th><th class="r">${t('h.waiting')}</th><th class="r">${t('h.st.refunded')}</th></tr></thead><tbody>${st.perOrg.map((o) => html`<tr><td>${o.org}</td><td class="r">${sub(o.waiting)}</td><td class="r income">${sub(o.refunded)}</td></tr>`)}</tbody></table></div></section>` : ''}
      <section class="card">${claims.length ? claims.map((c) => claimRow(c)) : M.empty(t('h.none'), 'health')}</section>`;
  }
  function claimRow(c) {
    const s = L.claimStatus(c), got = L.received(c), exp = L.expected(c);
    return html`<div class="mrow"><div class="grow"><b>${c.desc || t('h.kind.' + (c.kind || 'doctor'))}</b><span class="muted small">${c.org} · ${dateFmt(c.date)}${c.number ? html` · <span dir="ltr">#${c.number}</span>` : ''} · ${t('h.paid')}: ${sub(c.paid)}</span>
      <span class="small">${t('h.expected', { a: sub(exp) })} · ${t('h.received', { a: sub(got) })}</span></div>${pill(s)}
      <span class="row-actions">${!c.sent && s === 'to_send' ? html`<button class="btn ghost sm" data-act="h-sent" data-id="${c.id}">${t('h.markSent')}</button>` : ''}
      ${s !== 'refunded' && s !== 'rejected' ? html`<button class="btn primary sm" data-act="h-refund" data-id="${c.id}">${t('h.recordRefund')}</button><button class="link" data-act="h-reject" data-id="${c.id}">${t('h.reject')}</button>` : ''}
      ${s === 'rejected' ? html`<button class="link" data-act="h-reopen" data-id="${c.id}">${t('h.reopen')}</button>` : ''}
      ${(c.atts || []).map((a) => html`<button class="icon-btn" data-act="h-att" data-att="${a}" aria-label="${t('att.title')}">${M.icon('docs')}</button>`)}
      <button class="icon-btn" data-act="h-edit" data-id="${c.id}" aria-label="${t('m.edit')}">✎</button><button class="icon-btn" data-act="h-del" data-id="${c.id}" aria-label="${t('m.delete')}">🗑</button></span></div>`;
  }
  function claimForm(c, pre) {
    const m = D().mods.health, cur = c || pre || {};
    const orgs = orgsOf().slice(); if (cur.org && !orgs.includes(cur.org)) orgs.push(cur.org);
    const exp = D().transactions.filter((x) => x.type === 'expense' && x.categoryId === hCat() && x.date >= Core.addDays(td(), -120) && !m.claims.some((k) => k.txId === x.id)).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 30);
    const fields = [
      { n: 'org', l: t('h.org'), type: 'select', o: orgs.map((o) => [o, o]).concat([['__new', t('h.orgAdd')]]), def: orgs[0] },
      { n: 'orgNew', l: t('h.orgName'), type: 'text', ml: 40 },
      { n: 'desc', l: t('h.desc'), type: 'text', ml: 80, wide: true }, { n: 'kind', l: t('h.kind'), type: 'select', o: KINDS.map((k) => [k, t('h.kind.' + k)]), def: 'doctor' },
      { n: 'paid', l: t('h.paid'), type: 'number', req: true, min: 0.01 }, { n: 'rate', l: t('h.rate'), type: 'number', min: 0, max: 100, step: '1', hint: t('h.rateHint') }, { n: 'expectedAmount', l: t('h.expAmt'), type: 'number', min: 0 },
      { n: 'date', l: t('h.dateExp'), type: 'date', req: true, def: td() }, { n: 'sent', l: t('h.dateSent'), type: 'date' }, { n: 'number', l: t('h.number'), type: 'text', ml: 40 },
    ];
    if (!c && exp.length) fields.unshift({ n: 'link', l: t('h.link'), type: 'select', o: [['', t('h.linkNone')]].concat(exp.map((x) => [x.id, `${dateFmt(x.date)} · ${money(x.amount)} · ${x.note || ''}`])), wide: true });
    let getAtts = () => (cur.atts || []);
    M.form({ title: c ? t('h.edit') : t('h.add'), fields, values: { org: cur.org, desc: cur.desc, kind: cur.kind, paid: cur.paid, rate: cur.rate, expectedAmount: cur.expectedAmount, date: cur.date, sent: cur.sent, number: cur.number }, wide: true,
      bottom: App.secure.attField(cur.atts || []), onOpen(form) { getAtts = App.secure.bindAttachments(form, cur.atts || []); const lk = form.elements.link; if (lk) lk.addEventListener('change', () => { const x = D().transactions.find((y) => y.id === lk.value); if (x) { form.elements.paid.value = x.amount; form.elements.date.value = x.date; form.elements.desc.value = form.elements.desc.value || x.note || ''; } }); },
      onSave(v) {
        const org = v.org === '__new' ? v.orgNew.slice(0, 40) : v.org; if (!org) return t('m.req', { f: t('h.org') });
        if (v.rate == null && v.expectedAmount == null) return t('m.req', { f: t('h.rate') });
        if (v.sent && v.sent < v.date) return t('m.dateBad', { f: t('h.dateSent') });
        if (org && !m.orgs.includes(org)) m.orgs.push(org);
        const rec = { org, desc: v.desc, kind: v.kind, paid: v.paid, rate: v.rate == null ? 0 : v.rate, expectedAmount: v.expectedAmount, date: v.date, sent: v.sent, number: v.number, atts: getAtts() };
        if (c) Object.assign(c, rec); else m.claims.push(Object.assign({ id: M.uid(), status: '', txId: v.link || '', invId: '', refunds: [], note: '' }, rec));
      } });
  }
  /** Called by the transaction form / facture review when an expense is ticked "To claim". */
  M.claimFromTx = (tx, atts) => { const m = D().mods.health; m.claims.push({ id: M.uid(), org: m.orgs[0] || 'AMO-CNSS', desc: tx.note || '', kind: 'doctor', paid: tx.amount, rate: 70, expectedAmount: null, date: tx.date, sent: '', number: '', status: '', txId: tx.id, invId: '', refunds: [], atts: (atts || tx.attachments || []).slice(0, 5), note: '' }); UI.toast(t('h.claimAdded'), 'ok'); };
  Object.assign(App.ACT, {
    'h-add': () => claimForm(null), 'h-edit': (el) => claimForm(M.byId(D().mods.health.claims, el.dataset.id)),
    'h-del': (el) => { const c = M.byId(D().mods.health.claims, el.dataset.id); M.confirmDel(c.desc || c.org, () => { D().mods.health.claims = D().mods.health.claims.filter((x) => x !== c); }); },
    'h-sent': (el) => { const c = M.byId(D().mods.health.claims, el.dataset.id); ask(t('h.markSent'), [{ n: 'sent', l: t('h.dateSent'), type: 'date', req: true, def: td() }], { sent: td() }, (v) => { if (v.sent < c.date) return t('m.dateBad', { f: t('h.dateSent') }); c.sent = v.sent; }); },
    'h-reject': (el) => { const c = M.byId(D().mods.health.claims, el.dataset.id); c.status = 'rejected'; H().commit(); }, 'h-reopen': (el) => { const c = M.byId(D().mods.health.claims, el.dataset.id); c.status = ''; H().commit(); },
    'h-att': (el) => App.secure.viewAttachment(el.dataset.att),
    'h-refund': (el) => {
      const c = M.byId(D().mods.health.claims, el.dataset.id), left = Math.max(0, Core.round2(L.expected(c) - L.received(c)));
      ask(t('h.recordRefund'), [{ n: 'amount', l: t('h.refundAmt'), type: 'number', req: true, min: 0.01, def: left || '' }, { n: 'date', l: t('h.refundDate'), type: 'date', req: true, def: td() }, { n: 'acct', l: t('m.account'), type: 'select', o: M.acctOptions(), def: M.defAcct() }], { amount: left || '', date: td(), acct: M.defAcct() }, (v) => {
        const cat = (D().categories.find((x) => x.id === 'c_other_income') || D().categories.find((x) => x.kind === 'income') || {}).id; if (!cat) return t('err.category');
        const txId = M.addTx({ type: 'income', amount: v.amount, date: v.date, accountId: v.acct, categoryId: cat, note: (c.desc || c.org).slice(0, 100), ref: 'claim:' + c.id });
        c.refunds.push({ id: M.uid(), amount: v.amount, date: v.date, acctId: v.acct, txId }); UI.toast(t('h.refundSaved'), 'ok');
      });
    },
    'h-settings': () => { const m = D().mods.health; M.form({ title: t('h.settings'), fields: [{ n: 'sendDays', l: t('h.sendDays'), type: 'number', step: '1', min: 1, max: 365, req: true }, { n: 'waitDays', l: t('h.waitDays'), type: 'number', step: '1', min: 1, max: 730, req: true }, { n: 'orgs', l: t('h.orgs'), type: 'area', ml: 400, wide: true }], values: { sendDays: m.cfg.sendDays, waitDays: m.cfg.waitDays, orgs: m.orgs.join('\n') },
      onSave(v) { m.cfg.sendDays = Math.round(v.sendDays); m.cfg.waitDays = Math.round(v.waitDays); const l = Array.from(new Set(v.orgs.split(/\n+/).map((x) => x.trim().slice(0, 40)).filter(Boolean))).slice(0, 30); if (l.length) m.orgs = l; } }); },
  });

  // ================================================================= 2. CAR
  const cv = { vid: '', tab: 'fuel' };
  const vehicles = () => D().mods.car.vehicles, curV = () => vehicles().find((v) => v.id === cv.vid) || vehicles()[0];
  const carCat = () => M.catByKey('transport');
  const lastOdo = (vid) => { const m = D().mods.car; return Math.max(0, ...m.fuel.filter((f) => f.vid === vid).map((f) => f.odo), ...m.maint.filter((x) => x.vid === vid).map((x) => x.km)); };
  const dueOf = (r) => L.carDue(r, td(), lastOdo(r.vid) || null);
  M.carAttention = (d) => d.mods.car.rem.some((r) => L.carDue(r, td(), lastOdo(r.vid) || null).due);
  function car() {
    const m = D().mods.car, v = curV();
    if (!v) return html`${M.head('car', html`<button class="btn primary" data-act="c-addv">＋ ${t('c.addVehicle')}</button>`)}${M.empty(t('c.none'), 'car')}`;
    cv.vid = v.id;
    const fuel = m.fuel.filter((f) => f.vid === v.id), maint = m.maint.filter((x) => x.vid === v.id), extra = m.extra.filter((x) => x.vid === v.id), rem = m.rem.filter((r) => r.vid === v.id);
    const st = L.carStats(fuel, maint, td(), extra), sorted = (a) => a.slice().sort((x, y) => y.date.localeCompare(x.date));
    const body = cv.tab === 'fuel' ? html`<div class="head-actions"><button class="btn primary" data-act="c-addfuel">＋ ${t('c.addFuel')}</button></div><section class="card"><div class="table-wrap"><table class="tbl"><thead><tr><th>${t('m.date')}</th><th class="r">${t('c.liters')}</th><th class="r">${t('c.price')}</th><th class="r">${t('c.total')}</th><th class="r">${t('c.odo')}</th><th>${t('c.station')}</th><th></th></tr></thead><tbody>
        ${fuel.length ? sorted(fuel).map((f) => html`<tr><td>${dateFmt(f.date)}</td><td class="r">${num(f.liters, 2)}</td><td class="r">${num(f.price, 2)}</td><td class="r">${sub(f.total)}</td><td class="r">${num(f.odo, 0)}</td><td>${f.station}${f.full ? '' : html` <span class="muted small">(½)</span>`}</td><td class="row-actions"><button class="icon-btn" data-act="c-delfuel" data-id="${f.id}" aria-label="${t('m.delete')}">🗑</button></td></tr>`) : html`<tr><td colspan="7" class="empty">${t('m.none')}</td></tr>`}</tbody></table></div></section>`
      : cv.tab === 'maint' ? html`<div class="head-actions"><button class="btn primary" data-act="c-addmaint">＋ ${t('c.addMaint')}</button><button class="btn ghost" data-act="c-addextra">＋ ${t('c.addExtra')}</button></div><section class="card">
        ${maint.concat(extra.map((x) => ({ id: x.id, date: x.date, kind: x.kind, cost: x.amount, extra: true }))).length ? sorted(maint.concat(extra.map((x) => ({ id: x.id, date: x.date, kind: x.kind, cost: x.amount, extra: true })))).map((x) => html`<div class="mrow"><div class="grow"><b>${x.extra ? t('c.xk.' + x.kind) : t('c.mk.' + x.kind)}</b><span class="muted small">${dateFmt(x.date)}${x.garage ? ' · ' + x.garage : ''}${x.km ? ' · ' + num(x.km, 0) + ' km' : ''}</span></div><b>${sub(x.cost)}</b><button class="icon-btn" data-act="${x.extra ? 'c-delextra' : 'c-delmaint'}" data-id="${x.id}" aria-label="${t('m.delete')}">🗑</button></div>`) : M.empty()}</section>`
      : html`<div class="head-actions"><button class="btn primary" data-act="c-addrem">＋ ${t('c.addRem')}</button></div><section class="card">${rem.length ? rem.map((r) => remRow(r)) : M.empty(t('c.noRem'))}</section>`;
    return html`${M.head('car', html`<button class="btn ghost" data-act="c-editv">${t('c.editVehicle')}</button><button class="btn ghost danger" data-act="c-delv">${t('c.delVehicle')}</button><button class="btn ghost" data-act="c-addv">＋ ${t('c.addVehicle')}</button>`)}
      ${vehicles().length > 1 ? tabs(v.id, vehicles().map((x) => [x.id, x.name]), 'c-pickv') : ''}
      <div class="kpis">${M.kpi(t('c.l100'), st.lPer100 == null ? t('c.needFull') : num(st.lPer100, 1) + ' L')}${M.kpi(t('c.cost100'), st.costPer100 == null ? '—' : sub(st.costPer100))}${M.kpi(t('c.fuelMonth'), sub(st.fuelMonth))}${M.kpi(t('c.totalYear'), sub(st.totalYear))}</div>
      ${tabs(cv.tab, [['fuel', t('c.log')], ['maint', t('c.maint')], ['rem', t('c.rem')]], 'c-tab')}${body}`;
  }
  function remRow(r) {
    const x = dueOf(r), txt = x.by === 'km' ? (x.left >= 0 ? t('c.kmLeft', { n: num(x.left, 0) }) : t('c.kmOver', { n: num(-x.left, 0) })) : x.left == null ? '' : x.left >= 0 ? t('c.dueIn', { n: x.left }) : t('c.overdue', { n: -x.left });
    const nxt = r.date || (r.everyMonths && r.lastDate ? L.addMonthsDate(r.lastDate, r.everyMonths) : '');
    return html`<div class="mrow"><div class="grow"><b>${t('c.rk.' + r.kind)}</b><span class="muted small">${nxt ? dateFmt(nxt) : ''}${r.everyKm ? ' · ' + t('c.everyKm') + ' ' + num(r.everyKm, 0) : ''}${r.everyMonths ? ' · ' + t('c.everyMonths') + ' ' + r.everyMonths : ''}</span></div>${x.due ? M.pill(txt, x.left < 0 ? 'bad' : 'warn') : M.pill(t('c.ok'), 'ok')}
      <button class="btn ghost sm" data-act="c-remdone" data-id="${r.id}">${t('c.done')}</button><button class="icon-btn" data-act="c-editrem" data-id="${r.id}" aria-label="${t('m.edit')}">✎</button><button class="icon-btn" data-act="c-delrem" data-id="${r.id}" aria-label="${t('m.delete')}">🗑</button></div>`;
  }
  const fuelOpts = ['diesel', 'petrol', 'hybrid', 'electric', 'lpg'].map((k) => [k, t('c.fuel.' + k)]);
  function vehicleForm(v) {
    M.form({ title: v ? t('c.editVehicle') : t('c.addVehicle'), values: v || {}, fields: [{ n: 'name', l: t('c.name'), type: 'text', req: true, ml: 40, wide: true }, { n: 'plate', l: t('c.plate'), type: 'text', ml: 20 }, { n: 'fuel', l: t('c.fuelType'), type: 'select', o: fuelOpts, def: 'diesel' }, { n: 'cv', l: t('c.cv'), type: 'number', step: '1', min: 0, max: 100 }, { n: 'bought', l: t('c.bought'), type: 'date' }],
      onSave(x) { const rec = { name: x.name, plate: x.plate, fuel: x.fuel, cv: Math.round(x.cv || 0), bought: x.bought };
        if (v) Object.assign(v, rec); else { const nv = Object.assign({ id: M.uid() }, rec); D().mods.car.vehicles.push(nv); cv.vid = nv.id; const y = Number(td().slice(0, 4)); const rm = D().mods.car.rem;
          rm.push({ id: M.uid(), vid: nv.id, kind: 'vignette', date: `${td().slice(5, 7) === '01' ? y : y + 1}-01-01`, everyKm: 0, everyMonths: 0, lastKm: null, lastDate: '', lead: 30, amount: 0 }, { id: M.uid(), vid: nv.id, kind: 'oil', date: '', everyKm: 10000, everyMonths: 12, lastKm: null, lastDate: td(), lead: 30, amount: 0 }); } } });
  }
  function expenseFor(v, o) { const acct = o.acct; return M.addTx({ type: 'expense', amount: o.amount, date: o.date, accountId: acct, categoryId: carCat(), note: o.note, tag: 'car', ref: o.ref, method: 'cash' }); }
  Object.assign(App.ACT, {
    'c-tab': (el) => { cv.tab = el.dataset.tab; H().render(); }, 'c-pickv': (el) => { cv.vid = el.dataset.tab; H().render(); }, 'c-addv': () => vehicleForm(null), 'c-delv': () => { const v = curV(), m = D().mods.car; M.confirmDel(v.name, () => { ['fuel', 'maint', 'extra', 'rem'].forEach((k) => { m[k] = m[k].filter((x) => x.vid !== v.id); }); m.vehicles = m.vehicles.filter((x) => x !== v); cv.vid = ''; }); }, 'c-editv': () => vehicleForm(curV()),
    'c-addfuel': () => { const v = curV(); M.form({ title: t('c.addFuel'), top: html`<p class="muted small">${t('c.fuelHint')}</p>`, wide: true, fields: [{ n: 'date', l: t('m.date'), type: 'date', req: true, def: td() }, { n: 'odo', l: t('c.odo'), type: 'number', step: '1', min: 0, max: 5000000, req: true, def: lastOdo(v.id) || '' }, { n: 'liters', l: t('c.liters'), type: 'number', min: 0 }, { n: 'price', l: t('c.price'), type: 'number', step: '0.001', min: 0 }, { n: 'total', l: t('c.total'), type: 'number', min: 0 }, { n: 'station', l: t('c.station'), type: 'text', ml: 40 }, { n: 'full', l: t('c.full'), type: 'check', def: true }, { n: 'acct', l: t('c.account'), type: 'select', o: M.acctOptions(), def: M.defAcct() }],
      values: { date: td(), full: true, acct: M.defAcct(), odo: lastOdo(v.id) || '' },
      onSave(x) { const f = L.fuelFill({ liters: x.liters, price: x.price, total: x.total }); if (!f) return t('c.fuelErr'); const id = M.uid();
        const txId = expenseFor(v, { amount: f.total, date: x.date, acct: x.acct, note: (v.name + ' · ' + (x.station || '')).slice(0, 100), ref: 'fuel:' + id });
        D().mods.car.fuel.push({ id, vid: v.id, date: x.date, liters: f.liters, price: f.price, total: f.total, odo: Math.round(x.odo), station: x.station, full: x.full, txId }); } }); },
    'c-delfuel': (el) => { const m = D().mods.car, f = M.byId(m.fuel, el.dataset.id); M.confirmDel(dateFmt(f.date), () => { M.delTx(f.txId); m.fuel = m.fuel.filter((x) => x !== f); }); },
    'c-addmaint': () => { const v = curV(); M.form({ title: t('c.addMaint'), wide: true, fields: [{ n: 'kind', l: t('c.kind'), type: 'select', o: ['oil', 'tires', 'brakes', 'repair', 'other'].map((k) => [k, t('c.mk.' + k)]) }, { n: 'date', l: t('m.date'), type: 'date', req: true, def: td() }, { n: 'km', l: t('c.km'), type: 'number', step: '1', min: 0, max: 5000000, def: lastOdo(v.id) || '' }, { n: 'cost', l: t('c.cost'), type: 'number', min: 0, req: true }, { n: 'garage', l: t('c.garage'), type: 'text', ml: 40 }, { n: 'acct', l: t('c.account'), type: 'select', o: M.acctOptions(), def: M.defAcct() }], values: { date: td(), acct: M.defAcct(), km: lastOdo(v.id) || '' },
      onSave(x) { const id = M.uid(); const txId = x.cost > 0 ? expenseFor(v, { amount: x.cost, date: x.date, acct: x.acct, note: (t('c.mk.' + x.kind) + ' · ' + v.name).slice(0, 100), ref: 'maint:' + id }) : ''; D().mods.car.maint.push({ id, vid: v.id, date: x.date, kind: x.kind, km: Math.round(x.km || 0), cost: x.cost, garage: x.garage, invId: '', txId, note: '' });
        D().mods.car.rem.filter((r) => r.vid === v.id && r.kind === x.kind).forEach((r) => { r.lastKm = Math.round(x.km || 0) || r.lastKm; r.lastDate = x.date; }); } }); },
    'c-delmaint': (el) => { const m = D().mods.car, f = M.byId(m.maint, el.dataset.id); M.confirmDel(dateFmt(f.date), () => { M.delTx(f.txId); m.maint = m.maint.filter((x) => x !== f); }); },
    'c-addextra': () => { const v = curV(); M.form({ title: t('c.addExtra'), fields: [{ n: 'kind', l: t('c.kind'), type: 'select', o: ['insurance', 'vignette', 'parking', 'toll', 'other'].map((k) => [k, t('c.xk.' + k)]) }, { n: 'date', l: t('m.date'), type: 'date', req: true, def: td() }, { n: 'amount', l: t('m.amount'), type: 'number', min: 0.01, req: true }, { n: 'acct', l: t('c.account'), type: 'select', o: M.acctOptions(), def: M.defAcct() }], values: { date: td(), acct: M.defAcct() },
      onSave(x) { const id = M.uid(); const txId = expenseFor(v, { amount: x.amount, date: x.date, acct: x.acct, note: (t('c.xk.' + x.kind) + ' · ' + v.name).slice(0, 100), ref: 'maint:' + id }); D().mods.car.extra.push({ id, vid: v.id, date: x.date, amount: x.amount, kind: x.kind, txId }); } }); },
    'c-delextra': (el) => { const m = D().mods.car, f = M.byId(m.extra, el.dataset.id); M.confirmDel(dateFmt(f.date), () => { M.delTx(f.txId); m.extra = m.extra.filter((x) => x !== f); }); },
    'c-addrem': () => remForm(null), 'c-editrem': (el) => remForm(M.byId(D().mods.car.rem, el.dataset.id)),
    'c-delrem': (el) => { const m = D().mods.car, r = M.byId(m.rem, el.dataset.id); M.confirmDel(t('c.rk.' + r.kind), () => { m.rem = m.rem.filter((x) => x !== r); }); },
    'c-remdone': (el) => { const r = M.byId(D().mods.car.rem, el.dataset.id), odo = lastOdo(r.vid);
      if (r.date) { const next = L.addMonthsDate(r.date > td() ? r.date : td(), r.kind === 'visite' || r.kind === 'insurance' || r.kind === 'vignette' ? 12 : (r.everyMonths || 12)); ask(t('c.done'), [{ n: 'date', l: t('c.doneAsk'), type: 'date', req: true, def: next }], { date: next }, (v) => { r.date = v.date; }); }
      else { r.lastKm = odo || r.lastKm; r.lastDate = td(); H().commit(); } },
  });
  function remForm(r) {
    M.form({ title: r ? t('m.edit') : t('c.addRem'), wide: true, values: r || { lead: 30 }, fields: [{ n: 'kind', l: t('c.kind'), type: 'select', o: ['vignette', 'insurance', 'visite', 'oil', 'tires'].map((k) => [k, t('c.rk.' + k)]) }, { n: 'date', l: t('c.remDate'), type: 'date' }, { n: 'everyKm', l: t('c.everyKm'), type: 'number', step: '1', min: 0, max: 500000 }, { n: 'everyMonths', l: t('c.everyMonths'), type: 'number', step: '1', min: 0, max: 120 }, { n: 'lead', l: t('c.lead'), type: 'number', step: '1', min: 0, max: 365 }, { n: 'amount', l: t('c.amount'), type: 'number', min: 0 }],
      onSave(x) { if (!x.date && !x.everyKm && !x.everyMonths) return t('m.req', { f: t('c.remDate') }); const rec = { kind: x.kind, date: x.date, everyKm: Math.round(x.everyKm || 0), everyMonths: Math.round(x.everyMonths || 0), lead: Math.round(x.lead == null ? 30 : x.lead), amount: x.amount || 0 };
        if (r) Object.assign(r, rec); else D().mods.car.rem.push(Object.assign({ id: M.uid(), vid: curV().id, lastKm: lastOdo(curV().id) || null, lastDate: td() }, rec)); } });
  }

  // ================================================================= 3. DOCUMENTS VAULT
  const dv = { shown: new Set() };
  const docState = (x) => { if (!x.expiry) return { k: 'none', n: null }; const n = L.days(td(), x.expiry); return { k: n < 0 ? 'expired' : n <= Math.max(...(x.lead && x.lead.length ? x.lead : [90])) ? 'soon' : 'valid', n }; };
  const docList = () => D().mods.docs.slice().sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
  function docs() {
    const list = docList();
    return html`${M.head('docs', html`<button class="btn primary" data-act="d-add">＋ ${t('d.add')}</button>`)}
      <p class="muted small">🔒 ${t('d.protect')}</p><section class="card">${list.length ? list.map((x) => { const st = docState(x), shown = dv.shown.has(x.id) && !S.hide;
      return html`<div class="mrow"><span class="tile-ic sm tint-3">${M.icon('docs')}</span><div class="grow"><b>${x.name || t('d.t.' + x.type)}</b><span class="muted small">${t('d.t.' + x.type)} · ${x.person || t('d.me')}${x.expiry ? ' · ' + dateFmt(x.expiry) : ''}</span>
        ${x.number ? html`<span class="small"><span class="muted">${t('d.number')}:</span> <span dir="ltr" class="${shown ? '' : 'mask'}">${shown ? x.number : '••••••'}</span> <button class="link" data-act="d-toggle" data-id="${x.id}">${shown ? t('d.hide') : t('d.show')}</button></span>` : ''}</div>
        ${st.k === 'none' ? M.pill(t('d.noExpiry')) : M.pill(st.k === 'expired' ? t('d.ago', { n: -st.n }) : t('d.left', { n: st.n }), { valid: 'ok', soon: 'warn', expired: 'bad' }[st.k])}
        <span class="row-actions">${(x.atts || []).map((a) => html`<button class="icon-btn" data-act="d-att" data-att="${a}" aria-label="${t('d.files')}">${M.icon('docs')}</button>`)}<button class="icon-btn" data-act="d-edit" data-id="${x.id}" aria-label="${t('m.edit')}">✎</button><button class="icon-btn" data-act="d-del" data-id="${x.id}" aria-label="${t('m.delete')}">🗑</button></span></div>`; }) : M.empty(t('d.none'), 'docs')}</section>`;
  }
  function docForm(x) {
    const cur = x || { lead: [90, 30, 7], type: 'cin' }; let getAtts = () => (cur.atts || []);
    M.form({ title: x ? t('d.edit') : t('d.add'), wide: true, values: Object.assign({}, cur, { lead: (cur.lead || [90, 30, 7]).join(', ') }),
      fields: [{ n: 'type', l: t('d.type'), type: 'select', o: ['cin', 'passport', 'license', 'carte_grise', 'insurance', 'contract', 'warranty', 'diploma', 'other'].map((k) => [k, t('d.t.' + k)]) }, { n: 'name', l: t('d.name'), type: 'text', ml: 60 }, { n: 'person', l: t('d.person'), type: 'text', ml: 40 }, { n: 'number', l: t('d.number'), type: 'text', ml: 40 },
        { n: 'issue', l: t('d.issue'), type: 'date' }, { n: 'expiry', l: t('d.expiry'), type: 'date' }, { n: 'lead', l: t('d.lead'), type: 'text', ml: 30, wide: true }, { n: 'note', l: t('d.notes'), type: 'area', ml: 300, wide: true }],
      bottom: App.secure.attField(cur.atts || []), onOpen(form) { getAtts = App.secure.bindAttachments(form, cur.atts || []); },
      onSave(v) { const lead = Array.from(new Set(v.lead.split(/[,;\s]+/).map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 730))).sort((a, b) => b - a).slice(0, 5); if (v.expiry && v.issue && v.expiry < v.issue) return t('m.dateBad', { f: t('d.expiry') });
        const rec = { type: v.type, name: v.name, person: v.person, number: v.number, issue: v.issue, expiry: v.expiry, lead: lead.length ? lead : [90, 30, 7], note: v.note, atts: getAtts() }; if (x) Object.assign(x, rec); else D().mods.docs.push(Object.assign({ id: M.uid() }, rec)); } });
  }
  Object.assign(App.ACT, {
    'd-add': () => docForm(null), 'd-edit': (el) => docForm(M.byId(D().mods.docs, el.dataset.id)), 'd-att': (el) => App.secure.viewAttachment(el.dataset.att),
    'd-del': (el) => { const x = M.byId(D().mods.docs, el.dataset.id); M.confirmDel(x.name || t('d.t.' + x.type), () => { D().mods.docs = D().mods.docs.filter((y) => y !== x); }); },
    'd-toggle': async (el) => {
      const id = el.dataset.id; if (dv.shown.has(id)) { dv.shown.delete(id); return H().render(); }
      const r = await api().authRecent(); if (r && r.recent) { dv.shown.add(id); return H().render(); }
      UI.openModal({ title: t('d.reauth'), submit: t('d.show'), cancel: t('cancel'), body: html`<label class="fld"><span>${t('d.password')}</span><input name="pw" type="password" autocomplete="current-password" autofocus></label>`,
        async onSubmit(fd) { const res = await api().authReconfirm(String(fd.get('pw') || '')); if (!res || res.ok === false) { UI.toast(t('d.wrongPw'), 'danger'); return false; } dv.shown.add(id); H().render(); } });
    },
  });

  // ================================================================= 4. CASH COUNTER
  const COINS = [0.5, 0.2, 0.1];
  function cashCounter(acctId) {
    const a = M.acct(acctId); if (!a) return; const counts = {}; const bal = Core.plainBalance ? Core.plainBalance(D(), a.id) : Core.accountBalance(D(), a.id);
    const row = (v) => html`<div class="denom"><span>${v >= 1 ? t('cc.coin', { v }) : t('cc.cent', { v: Math.round(v * 100) })}</span><span class="qty"><button type="button" class="icon-btn" data-dn="${v}" data-d="-1" aria-label="−">−</button><input type="number" inputmode="numeric" min="0" max="100000" step="1" data-q="${v}" value="0" aria-label="${v}"><button type="button" class="icon-btn" data-dn="${v}" data-d="1" aria-label="+">＋</button></span></div>`;
    UI.openModal({ title: `${t('cc.title')} · ${Views.acctName(a)}`, wide: true, submit: t('cc.save'), cancel: t('m.close'),
      body: html`<h3>${t('cc.notes')}</h3><div class="denoms">${[200, 100, 50, 20].map(row)}</div><h3>${t('cc.coins')}</h3><div class="denoms">${[10, 5, 2, 1, 0.5, 0.2, 0.1].map(row)}</div>
        <div class="kpis"><div class="card kpi"><span class="muted small">${t('cc.total')}</span><b id="cc-tot">0</b></div><div class="card kpi"><span class="muted small">${t('cc.balance')}</span><b>${money(bal)}</b></div><div class="card kpi"><span class="muted small">${t('cc.diff')}</span><b id="cc-diff">0</b></div></div><p id="cc-msg" class="muted"></p>
        <div class="head-actions"><button type="button" class="btn ghost" id="cc-adj">${t('cc.adjust')}</button><button type="button" class="btn ghost" id="cc-find">${t('cc.find')}</button></div>
        ${D().mods.cash.counts.filter((c) => c.acctId === a.id).length ? html`<h3>${t('cc.history')}</h3>${D().mods.cash.counts.filter((c) => c.acctId === a.id).slice(-5).reverse().map((c) => html`<div class="small muted">${dateFmt(c.date)} · ${money(c.total)} · ${t('cc.diff')} ${money(c.diff)}</div>`)}` : ''}`,
      onOpen(form) {
        const total = () => { form.querySelectorAll('[data-q]').forEach((i) => { counts[i.dataset.q] = Math.max(0, Math.min(100000, Math.floor(Number(i.value) || 0))); }); return L.cashTotal(counts); };
        const refresh = () => { const tt = total(), diff = Core.round2(tt - bal); form.querySelector('#cc-tot').textContent = money(tt); form.querySelector('#cc-diff').textContent = money(diff); form.querySelector('#cc-msg').textContent = diff === 0 ? t('cc.same') : diff < 0 ? t('cc.less', { a: money(-diff) }) : t('cc.more', { a: money(diff) }); form.querySelector('#cc-adj').disabled = diff === 0; };
        form.addEventListener('input', refresh); refresh();
        form.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-dn]'); if (b) { const i = form.querySelector(`[data-q="${b.dataset.dn}"]`); i.value = Math.max(0, (Number(i.value) || 0) + Number(b.dataset.d)); refresh(); return; }
          if (e.target.id === 'cc-adj') { const diff = Core.round2(total() - bal); if (!diff) return; if (await UI.confirmBox(t('cc.adjustAsk', { a: money(diff) }), t('cc.adjust'), t('cancel'), false)) {
            let cat = D().categories.find((c) => c.id === 'c_cashadj'); if (!cat) { cat = { id: 'c_cashadj', key: 'cashadj', name: t('cc.adjCat'), icon: '💱', color: '#64748b', kind: 'expense', group: 'needs' }; D().categories.push(cat); }
            M.addTx({ type: diff < 0 ? 'expense' : 'income', amount: Math.abs(diff), date: td(), accountId: a.id, categoryId: diff < 0 ? cat.id : (D().categories.find((c) => c.id === 'c_other_income') || D().categories.find((c) => c.kind === 'income')).id, note: t('cc.adjNote'), method: 'cash', adjust: true, ref: 'cash:' + M.uid().slice(0, 8) });
            UI.toast(t('cc.adjusted'), 'ok'); H().commit(); refresh(); } }
          if (e.target.id === 'cc-find') findMissing(a);
        });
      },
      onSubmit(fd, form) { const tt = L.cashTotal(counts); D().mods.cash.counts.push({ id: M.uid(), acctId: a.id, date: td(), total: tt, balance: bal, diff: Core.round2(tt - bal), counts: Object.fromEntries(Object.entries(counts).filter(([, v]) => v > 0)) }); if (D().mods.cash.counts.length > 400) D().mods.cash.counts.shift(); UI.toast(t('cc.saved'), 'ok'); H().commit(); },
    });
  }
  function findMissing(a) {
    const days = []; for (let i = 0; i < 14; i++) { const dd = Core.addDays(td(), -i); if (!D().transactions.some((x) => x.date === dd && x.accountId === a.id && x.type === 'expense')) days.push(dd); }
    UI.openModal({ title: t('cc.findTitle'), submit: false, cancel: t('m.close'), body: html`<p class="muted">${t('cc.findHint')}</p>${days.map((dd) => html`<div class="mrow"><span class="grow">${dateFmt(dd)}</span><button type="button" class="btn ghost sm" data-act="cc-addon" data-date="${dd}" data-acct="${a.id}">${t('cc.addOn')}</button></div>`)}` });
  }
  Object.assign(App.ACT, { 'cc-count': (el) => cashCounter(el.dataset.acct), 'cc-addon': (el) => { UI.closeAllModals(); App.openTxForm ? App.openTxForm(null, { date: el.dataset.date, accountId: el.dataset.acct }) : H().go('transactions'); } });
  M.cashButton = (a) => (a.type === 'cash' ? html`<button class="btn ghost sm" data-act="cc-count" data-acct="${a.id}">${t('cc.btn')}</button>` : '');

  // ================================================================= 5. RAMADAN MODE
  const rm = () => D().mods.ramadan;
  const rwin = () => { const r = rm(); if (r.start && r.end) return { start: r.start, end: r.end }; return L.ramadanNext(td()); };
  const rname = (k) => (rm().names[k] || t('r.k.' + k));
  const rSpent = (key) => { const w = rwin(); return Core.round2(D().transactions.filter((x) => x.type === 'expense' && x.proj === 'ramadan:' + key && w && x.date >= w.start && x.date <= Core.addDays(w.end, 4)).reduce((s, x) => s + x.amount, 0)); };
  M.ramadanProgress = () => { const r = rm(); if (!r.on) return null; const b = Object.values(r.budget).reduce((s, x) => s + x, 0), s = L.RAMADAN_CATS.reduce((a, k) => a + rSpent(k), 0); return { b, s }; };
  function ramadan() {
    const r = rm(), w = rwin(), sug = L.ramadanSuggest(td(), r), lastY = r.history.slice().sort((a, b) => b.year - a.year)[0];
    const keys = L.RAMADAN_CATS, tot = { b: keys.reduce((s, k) => s + (r.budget[k] || 0), 0), s: keys.reduce((s, k) => s + rSpent(k), 0) };
    const all = w ? D().transactions.filter((x) => x.type === 'expense' && x.date >= w.start && x.date <= w.end) : [], perDay = {}; all.forEach((x) => { perDay[x.date] = (perDay[x.date] || 0) + x.amount; });
    const days = w ? Array.from({ length: 30 }, (_, i) => Core.addDays(w.start, i)) : [], maxDay = Math.max(1, ...days.map((x) => perDay[x] || 0));
    return html`${M.head('ramadan', r.on ? html`<button class="btn ghost" data-act="r-dates">${t('r.dates')}</button><button class="btn primary" data-act="r-finish">${t('r.off')}</button>` : html`<button class="btn primary" data-act="r-on">${t('r.on')}</button>`)}
      ${!r.on && sug ? html`<div class="banner info">${t('r.suggest', { d: dateFmt(sug.start) })} <button class="btn primary sm" data-act="r-on">${t('r.on')}</button> <button class="link" data-act="r-later">${t('r.later')}</button></div>` : ''}
      ${!r.on ? html`<p class="muted">${t('r.off.msg')}</p>` : html`<p class="muted small">${t('r.approx')} ${w ? dateFmt(w.start) + ' → ' + dateFmt(w.end) : ''}</p>
      <section class="card"><h2>${t('r.budget')}</h2><p class="muted small">${t('r.catHint')}</p>${keys.map((k) => { const b = r.budget[k] || 0, s = rSpent(k), pct = b ? Math.min(100, Math.round((s / b) * 100)) : 0;
        return html`<div class="mrow"><div class="grow"><b>${rname(k)}</b><div class="bar ${s > b && b ? 'bad' : pct > 85 ? 'warn' : ''}"><span class="w-${Math.round(pct / 5) * 5}"></span></div><span class="small muted">${t('r.spent')} ${sub(s)} / ${t('r.planned')} ${sub(b)} · ${t('r.left')} ${sub(Math.max(0, b - s))}</span></div><button class="btn ghost sm" data-act="r-plan" data-k="${k}">${t('m.edit')}</button><button class="btn primary sm" data-act="r-exp" data-k="${k}">${t('cc.addOn')}</button></div>`; })}
        <div class="mrow"><b class="grow">${t('m.total')}</b><b>${sub(tot.s)} / ${sub(tot.b)}</b></div></section>
      <section class="card"><h2>${t('r.zakat')}</h2><p class="muted small">${t('r.zakatHint')}</p><div class="form-grid"><label class="fld"><span>${t('r.people')}</span><input type="number" min="0" max="100" step="1" data-rz="people" value="${r.zakat.people}"></label><label class="fld"><span>${t('r.per')}</span><input type="number" min="0" step="0.01" data-rz="per" value="${r.zakat.per}"></label></div>
        <p><b>${t('r.zakatTotal')}: <span id="rz-tot">${sub(L.zakatFitr(r.zakat.people, r.zakat.per))}</span></b> <button class="btn ghost sm" data-act="r-zuse">${t('r.useZakat')}</button></p></section>
      <section class="card"><h2>${t('r.daily')}</h2><div class="dailybars">${days.map((x, i) => html`<div class="mrow"><span class="small daylbl">${t('r.day', { n: i + 1 })}</span><div class="bar grow"><span class="w-${Math.round(((perDay[x] || 0) / maxDay) * 20) * 5}"></span></div><span class="small">${sub(perDay[x] || 0)}</span></div>`)}</div></section>`}
      <section class="card"><h2>${t('r.compare')}</h2>${lastY ? html`<p>${t('r.spent')} ${lastY.year}: <b>${sub(lastY.total)}</b>${r.on ? html` · ${t('r.spent')}: <b>${sub(tot.s)}</b>` : ''}</p>${keys.map((k) => html`<div class="mrow"><span class="grow">${rname(k)}</span><span class="muted">${sub(lastY.byKey[k] || 0)}</span><b>${sub(rSpent(k))}</b></div>`)}` : html`<p class="muted">${t('r.noLast')}</p>`}</section>`;
  }
  Object.assign(App.ACT, {
    'r-on': () => { const r = rm(), n = r.start ? { start: r.start, end: r.end } : L.ramadanNext(td()); r.on = true; r.start = n.start; r.end = n.end; if (!Object.keys(r.budget).length) L.RAMADAN_CATS.forEach((k) => { r.budget[k] = 0; }); H().commit(); },
    'r-later': () => { rm().dismissed = td().slice(0, 4); H().commit(); },
    'r-dates': () => { const r = rm(); M.form({ title: t('r.dates'), values: r, fields: [{ n: 'start', l: t('r.start'), type: 'date', req: true }, { n: 'end', l: t('r.end'), type: 'date', req: true }], onSave(v) { if (v.end < v.start) return t('m.dateBad', { f: t('r.end') }); r.start = v.start; r.end = v.end; } }); },
    'r-plan': (el) => { const r = rm(), k = el.dataset.k; M.form({ title: rname(k), values: { name: rname(k), amount: r.budget[k] || 0 }, fields: [{ n: 'name', l: t('m.name'), type: 'text', req: true, ml: 40 }, { n: 'amount', l: t('r.planned'), type: 'number', min: 0, req: true }], onSave(v) { r.budget[k] = v.amount; if (v.name !== t('r.k.' + k)) r.names[k] = v.name; else delete r.names[k]; } }); },
    'r-exp': (el) => { const k = el.dataset.k; M.form({ title: rname(k), fields: [{ n: 'amount', l: t('m.amount'), type: 'number', min: 0.01, req: true }, { n: 'date', l: t('m.date'), type: 'date', req: true, def: td() }, { n: 'acct', l: t('m.account'), type: 'select', o: M.acctOptions(), def: M.defAcct() }, { n: 'cat', l: t('m.category'), type: 'select', o: M.catOptions('expense'), def: M.catByKey(k === 'clothes' || k === 'gifts' ? 'shopping' : k === 'charity' ? 'family' : 'food') }, { n: 'note', l: t('m.note'), type: 'text', ml: 100, wide: true }], values: { date: td(), acct: M.defAcct() },
      onSave(v) { M.addTx({ type: 'expense', amount: v.amount, date: v.date, accountId: v.acct, categoryId: v.cat, note: v.note || rname(k), proj: 'ramadan:' + k }); } }); },
    'r-zuse': () => { const r = rm(); r.budget.zakat = L.zakatFitr(r.zakat.people, r.zakat.per); H().commit(); },
    'r-finish': async () => { const r = rm(), w = rwin(); if (!(await UI.confirmBox(t('r.off') + '?', t('r.off'), t('cancel'), false))) return; const byKey = {}; L.RAMADAN_CATS.forEach((k) => { byKey[k] = rSpent(k); });
      const total = Core.round2(D().transactions.filter((x) => x.type === 'expense' && w && x.date >= w.start && x.date <= w.end).reduce((s, x) => s + x.amount, 0)); const year = Number(w.start.slice(0, 4)); r.history = r.history.filter((h) => h.year !== year); r.history.push({ year, total, byKey });
      r.on = false; r.start = ''; r.end = ''; UI.toast(t('r.saved'), 'ok'); H().commit(); },
  });
  document.addEventListener('input', (e) => { const k = e.target.dataset && e.target.dataset.rz; if (!k || S.view !== 'ramadan') return; const z = rm().zakat; z[k] = Math.max(0, Number(e.target.value) || 0); const el = document.getElementById('rz-tot'); if (el) el.textContent = sub(L.zakatFitr(z.people, z.per)); });

  M.resets = (M.resets || []).concat(() => { dv.shown.clear(); cv.vid = ''; hv.open = null; });
  Views.health = health; Views.car = car; Views.docs = docs; Views.ramadan = ramadan;
})(typeof window !== 'undefined' ? window : globalThis);
