/**
 * Life modules framework: SVG icons, the Home screen (tiles), page header with "Home > Page", a small form builder, and shared helpers.
 * The pages themselves are in mods-a.js / mods-b.js / mods-c.js. All text goes through the escaping html`` helper (no innerHTML with user text);
 * icons are fixed SVG strings written here. Data lives in data.mods (inside the encrypted data file).
 */
(function (root) {
  'use strict';
  const { html, raw, money, dateFmt } = UI;
  const S = App.S, H = () => App.h, D = () => S.data, TODAY = () => Core.today(), L = root.ModsLogic;
  const M = App.mods = App.mods || {};

  const P = {   // 24x24 stroke paths
    home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10', health: 'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z M7 12h3l1.5-3 2 6 1.5-3H17',
    car: 'M5 16h14M3 12l2-6h14l2 6v5H3zM7 17v2M17 17v2M3 12h18M7.5 14.5h.01M16.5 14.5h.01', docs: 'M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h6',
    cash: 'M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM6 10h.01M18 14h.01', ramadan: 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z M17 4l.7 1.6L19.3 6l-1.6.7L17 8.3l-.7-1.6L14.7 6l1.6-.4z',
    split: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8', projects: 'M3 8h18v12H3zM8 8V5h8v3M3 13h18',
    loans: 'M3 21h18M5 21V10l7-5 7 5v11M9 21v-6h6v6', invest: 'M3 17l6-6 4 4 8-8M15 7h6v6', chal: 'M5 21V4M5 4h13l-2.5 4L18 12H5',
    review: 'M4 5h16v16H4zM4 9h16M8 3v4M16 3v4M9 15l2 2 4-4', prices: 'M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8zM7.5 7.5h.01', year: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
    salary: 'M6 2h12v20H6zM9 6h6M9 11h.01M12 11h.01M15 11h.01M9 15h.01M12 15h.01M15 15h.01M9 18.5h.01M12 18.5h.01M15 18.5h.01', ach: 'M12 15a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM8.2 13.9L7 22l5-3 5 3-1.2-8.1',
    transactions: 'M7 7h13M16 3l4 4-4 4M17 17H4M8 13l-4 4 4 4', accounts: 'M3 7a2 2 0 0 1 2-2h13v4M3 7v11a2 2 0 0 0 2 2h14V9H5a2 2 0 0 1-2-2zM16 14.5h.01', budget: 'M21 12a9 9 0 1 1-9-9v9zM15 3.5A9 9 0 0 1 20.5 9H15z', goals: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01', debts: 'M6 2h12v20l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', gold: 'M3 17l3-8h12l3 8zM9 9l1.5-4h3L15 9', settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4v6M8 14v6', dashboard: 'M3 3h8v8H3zM13 3h8v5h-8zM13 11h8v10h-8zM3 14h8v7H3z',
    play: 'M8 5v14l11-7z', stop: 'M6 6h12v12H6z', mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3', help: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17h.01', children: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM5 21v-2a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v2', retire: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2', afford: 'M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2M12 12v4',
    invoices: 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h8M9 17h8', report: 'M4 4h16v16H4zM8 16v-4M12 16V8M16 16v-6', mini: 'M3 5h18v14H3zM3 9h18M6 7h.01M9 7h.01', plus: 'M12 5v14M5 12h14', chev: 'M9 6l6 6-6 6',
    up: 'M6 15l6-6 6 6', down: 'M6 9l6 6 6-6', check: 'M5 12l5 5L20 7', lock: 'M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3',
  };
  const icon = (n, cls) => raw(`<svg class="mi ${cls || ''}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[n] || P.docs}"/></svg>`);
  M.icon = icon;

  // ---------------------------------------------------------------- the pages (tiles); attention(d, today) -> true when something needs action
  const CORE = ['transactions', 'accounts', 'budget', 'goals', 'debts', 'gold', 'invoices', 'reports', 'settings'];
  const PAGES = [
    { key: 'transactions', core: true, tint: 3 }, { key: 'accounts', core: true, tint: 2 }, { key: 'budget', core: true, tint: 4 }, { key: 'goals', core: true, tint: 1 }, { key: 'debts', core: true, tint: 8 },
    { key: 'gold', core: true, tint: 3 }, { key: 'invoices', core: true, tint: 2 }, { key: 'reports', core: true, tint: 4 }, { key: 'help', tint: 6 }, { key: 'settings', core: true, tint: 5 },
    { key: 'health', tint: 1, attention: (d, td) => L.healthDue(d.mods.health.claims, td, d.mods.health.cfg).length > 0 },
    { key: 'car', tint: 2, attention: (d, td) => M.carAttention ? M.carAttention(d, td) : false },
    { key: 'docs', tint: 3, attention: (d, td) => d.mods.docs.some((x) => x.expiry && L.days(td, x.expiry) <= Math.max(...(x.lead && x.lead.length ? x.lead : [90]))) },
    { key: 'ramadan', tint: 4, attention: (d, td) => !!L.ramadanSuggest(td, d.mods.ramadan) && !d.mods.ramadan.on && d.mods.ramadan.dismissed !== td.slice(0, 4) },
    { key: 'split', tint: 5, attention: () => false },
    { key: 'projects', tint: 6, attention: (d, td) => d.mods.projects.some((p) => !p.done && L.projectTotals(p, d.transactions, td).lines.some((l) => l.late)) },
    { key: 'loans', tint: 7, attention: () => false },
    { key: 'invest', tint: 8, attention: (d, td) => d.mods.invest.holdings.some((h) => L.priceStale(h, td, 30)) },
    { key: 'chal', tint: 1, attention: (d) => d.mods.chal.some((c) => c.kind === 'weeks52' && !c.done && M.weekDue && M.weekDue(c)) },
    { key: 'review', tint: 2, attention: (d, td) => { const pm = L.addYm(td.slice(0, 7), -1); return Number(td.slice(8)) <= 10 && d.transactions.some((t) => t.date.slice(0, 7) === pm) && !d.mods.review.some((r) => r.ym === pm && r.done); } },
    { key: 'prices', tint: 3, attention: () => false },
    { key: 'year', tint: 4, attention: (d, td) => td.slice(5, 7) === '01' && d.transactions.some((t) => t.date.slice(0, 4) === String(Number(td.slice(0, 4)) - 1)) },
    { key: 'salary', tint: 5, attention: () => false },
    { key: 'ach', tint: 6, attention: () => false }, { key: 'children', tint: 1, attention: (d, td) => M.kidsAttention ? M.kidsAttention(d, td) : false }, { key: 'retire', tint: 2 }, { key: 'afford', tint: 3 },
  ];
  PAGES.forEach((p) => { if (!p.attention) p.attention = () => false; });
  M.PAGES = PAGES;
  const visible = () => { const h = D().mods.home, order = h.order.filter((k) => PAGES.some((p) => p.key === k)); PAGES.forEach((p) => { if (!order.includes(p.key)) order.push(p.key); }); return order.map((k) => PAGES.find((p) => p.key === k)); };

  /** Page header: Home > Title, plus action buttons. */
  M.head = (key, actions) => html`<nav class="crumbs" aria-label="breadcrumb"><button class="link" data-act="nav" data-view="dashboard">${t('m.back')}</button><span class="crumb-sep" aria-hidden="true">${icon('chev')}</span><span aria-current="page">${t('m.' + key + '.name')}</span></nav>
    <div class="page-head"><h1>${t('m.' + key + '.name')}</h1><div class="head-actions">${actions || ''}</div></div>`;

  // ---------------------------------------------------------------- Home
  /** The launcher: greeting + one tile for every page. Shown at the top of the Dashboard. */
  function launcher() {
    const d = D(), td = TODAY(), h = d.mods.home, lg = S.data.settings.lang, loc = lg === 'ar' ? 'ar-MA-u-nu-latn' : lg === 'fr' ? 'fr-FR' : 'en-GB';
    let day = ''; try { day = new Date(td + 'T12:00:00').toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' }); } catch (_) { day = td; }
    const tiles = visible().filter((p) => !h.hidden.includes(p.key));
    tiles.forEach((p) => { if (!h.seen[p.key]) h.seen[p.key] = td; });
    return html`<div class="launch-head"><div><p class="muted launch-day">${day}</p><h1 class="launch-title">${t('m.launch.title')}</h1></div><button class="btn ghost" data-act="home-custom">${t('m.home.custom')}</button></div>
      <div class="tiles" role="list">${tiles.map((p) => { const att = safe(() => p.attention(d, td)), isNew = h.seen[p.key] && L.days(h.seen[p.key], td) < 14 && !p.core;
        return html`<button class="tile tint-${p.tint}" role="listitem" data-act="nav" data-view="${p.key}"><span class="tile-ic">${icon(p.key)}</span><span class="tile-tx"><b>${p.core ? t('nav.' + p.key) : t('m.' + p.key + '.name')}</b><small>${t(p.core ? 'm.core.' + p.key : 'm.' + p.key + '.desc')}</small></span>
          ${att ? html`<span class="tile-dot" title="${t('m.attention')}"><span class="sr">${t('m.attention')}</span></span>` : ''}${isNew ? html`<span class="tile-new">${t('m.new')}</span>` : ''}</button>`; })}</div>`;
  }
  const safe = (f) => { try { return f(); } catch (_) { return false; } };
  function customize() {
    const h = D().mods.home; let order = visible().map((p) => p.key);
    const draw = (form) => { form.querySelector('#hm-list').innerHTML = html`${order.map((k, i) => html`<li><label class="check"><input type="checkbox" data-hk="${k}" ${h.hidden.includes(k) ? '' : 'checked'}> <span class="tile-ic sm tint-${PAGES.find((p) => p.key === k).tint}">${icon(k)}</span> ${(CORE.includes(k) ? t('nav.' + k) : t('m.' + k + '.name'))}</label>
      <span class="row-actions"><button type="button" class="icon-btn" data-mv="${i}" data-dir="-1" aria-label="${t('m.home.up')}" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button><button type="button" class="icon-btn" data-mv="${i}" data-dir="1" aria-label="${t('m.home.down')}" ${i === order.length - 1 ? 'disabled' : ''}>${icon('down')}</button></span></li>`)}`.s; };
    UI.openModal({ title: t('m.home.customTitle'), submit: t('save'), cancel: t('cancel'), body: html`<p class="muted small">${t('m.home.customHint')}</p><ul class="hm-list" id="hm-list"></ul><button type="button" class="link" id="hm-reset">${t('m.home.reset')}</button>`,
      onOpen(form) {
        draw(form);
        form.addEventListener('click', (e) => { const b = e.target.closest('[data-mv]'); if (b) { const i = Number(b.dataset.mv), j = i + Number(b.dataset.dir); if (j >= 0 && j < order.length) { form.querySelectorAll('[data-hk]').forEach((c) => { c.checked ? h.hidden = h.hidden.filter((x) => x !== c.dataset.hk) : (h.hidden.includes(c.dataset.hk) || h.hidden.push(c.dataset.hk)); }); [order[i], order[j]] = [order[j], order[i]]; draw(form); } } if (e.target.id === 'hm-reset') { order = PAGES.map((p) => p.key); h.hidden = []; draw(form); } });
      },
      onSubmit(fd, form) { const f = form || document.querySelector('.modal form'); const hid = []; f.querySelectorAll('[data-hk]').forEach((c) => { if (!c.checked) hid.push(c.dataset.hk); }); h.hidden = hid; h.order = order.slice(); H().commit(); } });
  }

  // ---------------------------------------------------------------- tiny form builder
  /** field: {n, l (label), type: text|number|date|select|check|area|hidden, o: [[value,label]], req, min, max, step, ph, hint, wide, ml} */
  const fieldHtml = (f, v) => {
    const val = v == null ? (f.def == null ? '' : f.def) : v, lab = f.l;
    let inner;
    if (f.type === 'select') inner = html`<select name="${f.n}">${(f.o || []).map(([k, l]) => html`<option value="${k}" ${String(val) === String(k) ? 'selected' : ''}>${l}</option>`)}</select>`;
    else if (f.type === 'check') return html`<label class="check ${f.wide ? 'wide' : ''}"><input type="checkbox" name="${f.n}" ${val ? 'checked' : ''}> ${lab}</label>`;
    else if (f.type === 'area') inner = html`<textarea name="${f.n}" rows="3" maxlength="${f.ml || 300}">${val}</textarea>`;
    else if (f.type === 'number') inner = html`<input name="${f.n}" type="number" inputmode="decimal" step="${f.step || '0.01'}" ${f.min != null ? html`min="${f.min}"` : ''} ${f.max != null ? html`max="${f.max}"` : ''} value="${val}" placeholder="${f.ph || ''}">`;
    else if (f.type === 'date') inner = html`<input name="${f.n}" type="date" value="${val}">`;
    else inner = html`<input name="${f.n}" maxlength="${f.ml || 80}" value="${val}" placeholder="${f.ph || ''}" autocomplete="off" ${f.type === 'secret' ? html`type="password"` : ''}>`;
    return html`<label class="fld ${f.wide ? 'wide' : ''}"><span>${lab}</span>${inner}${f.hint ? html`<small class="muted">${f.hint}</small>` : ''}</label>`;
  };
  M.fields = (fs, vals) => html`<div class="form-grid">${fs.map((f) => fieldHtml(f, vals ? vals[f.n] : undefined))}</div>`;
  /** Read + check the values of the fields. Returns {values} or {error}. */
  M.read = (fs, fd) => {
    const out = {};
    for (const f of fs) {
      if (f.type === 'check') { out[f.n] = fd.get(f.n) === 'on'; continue; }
      let v = fd.get(f.n); v = v == null ? '' : String(v);
      if (f.type === 'number') { const s = v.trim().replace(',', '.'); if (s === '') { if (f.req) return { error: t('m.req', { f: f.l }) }; out[f.n] = null; continue; } const n = Number(s); if (!Number.isFinite(n) || (f.min != null && n < f.min) || (f.max != null && n > f.max)) return { error: t('m.num', { f: f.l }) }; out[f.n] = n; continue; }
      v = v.trim();
      if (f.type === 'date' && v && !H().validDate(v)) return { error: t('m.dateBad', { f: f.l }) };
      if (f.req && !v) return { error: t('m.req', { f: f.l }) };
      out[f.n] = v;
    }
    return { values: out };
  };
  /** Open a modal with the fields; onSave(values, form) may return a string (an error to show), false (stay open) or nothing (close). */
  M.form = (o) => UI.openModal({
    title: o.title, submit: o.submit || t('save'), cancel: t('cancel'), wide: o.wide, cls: o.cls,
    body: html`${o.top || ''}${M.fields(o.fields, o.values)}${o.bottom || ''}`,
    onOpen: o.onOpen,
    onSubmit(fd, form) { const r = M.read(o.fields, fd); if (r.error) return H().fail(r.error); const res = o.onSave(r.values, form || document.querySelector('.modal form')); if (typeof res === 'string') return H().fail(res); if (res === false) return false; H().commit(); },
  });
  M.confirmDel = async (name, fn) => { if (await UI.confirmBox(t('m.confirmDel', { n: name }), t('m.delete'), t('cancel'), true)) { fn(); H().commit(); } };
  M.opts = (list, lbl) => list.map((k) => [k, lbl ? lbl(k) : k]);
  M.catOptions = (kind) => D().categories.filter((c) => c.kind === kind).map((c) => [c.id, `${c.icon} ${Views.catName(c)}`]);
  M.acctOptions = () => D().accounts.filter((a) => a.type !== 'gold').map((a) => [a.id, Views.acctName(a)]);
  M.catByKey = (key) => (D().categories.find((c) => c.id === 'c_' + key) || D().categories.find((c) => c.kind === 'expense') || {}).id;
  M.acct = (id) => D().accounts.find((a) => a.id === id);
  M.defAcct = () => (D().accounts.find((a) => a.id === S.lastAccount && a.type !== 'gold') || D().accounts.find((a) => a.type !== 'gold') || {}).id;
  M.money = money; M.dateFmt = dateFmt; M.td = TODAY;
  M.kpi = (label, value, cls) => html`<div class="card kpi"><span class="muted small">${label}</span><b class="${cls || ''}">${value}</b></div>`;
  M.pill = (txt, cls) => html`<span class="pill ${cls || ''}">${txt}</span>`;
  const EMPTY = { health: ['h-add', 'tx'], car: ['c-addv', 'box'], docs: ['d-add', 'doc'], split: ['s-add', 'account'], projects: ['p-add', 'box'], loans: ['l-add', 'account'], invest: ['i-add', 'chart'], chal: ['ch-add', 'goal'] };
  /** key: page key -> calm illustration + ONE main button + "Learn how" (same look on every page). */
  M.EMPTY = EMPTY;
  M.empty = (msg, key) => (key && EMPTY[key] && App.ux ? App.ux.empty({ art: EMPTY[key][1], title: t('m.' + key + '.name'), text: msg || t('m.none'), label: t('em.add.' + key), act: EMPTY[key][0], help: key }) : html`<div class="empty card">${msg || t('m.none')}</div>`);
  /** Add a real transaction (so every balance, budget and report stays right). Returns its id. */
  M.addTx = (o) => {
    const d = D(), id = Core.uid(), now = Date.now();
    const tx = { id, ts: now, type: o.type || 'expense', amount: Core.round2(o.amount), date: o.date, accountId: o.accountId, categoryId: o.categoryId, note: String(o.note || '').slice(0, 120), method: o.method || 'bank' };
    ['ref', 'proj', 'tag', 'attachments'].forEach((k) => { if (o[k] && (!Array.isArray(o[k]) || o[k].length)) tx[k] = o[k]; }); if (o.adjust) tx.adjust = true;
    d.transactions.push(tx); S.lastAccount = o.accountId; return id;
  };
  M.delTx = (id) => { if (!id) return; const d = D(); d.transactions = d.transactions.filter((x) => x.id !== id); };
  M.byId = (list, id) => list.find((x) => x.id === id);
  M.uid = () => Core.uid();
  M.privacy = () => !!S.hide;
  M.hideAmt = (txt) => (S.hide ? '••••' : txt);

  // ---------------------------------------------------------------- Settings card (Home screen) + "mini window" button live in mods-c
  M.settingsCard = () => html`<section class="card"><h2>${t('m.settings.home')}</h2><p class="muted small">${t('m.settings.homeSub')}</p><button class="btn ghost" data-act="home-custom">${t('m.home.custom')}</button></section>`;

  M.launcher = launcher;
  Views.home = () => { S.view = 'dashboard'; return Views.dashboard(); };
  Object.assign(App.ACT, { 'home-custom': customize });
  if (L && Core.setNwHook) Core.setNwHook((d, asOf) => L.investNW(d, asOf));
})(typeof window !== 'undefined' ? window : globalThis);
