/**
 * Factures page: library (search, filters, export), bills (history per biller, "higher than usual"), warranties, watched folder and
 * the list of known merchants. The scan itself is in inv-scan.js. Everything is drawn with the escaping html`` helper; the OCR text
 * is only ever shown as text. Data: data.invoices (inside the encrypted data file).
 */
(function (root) {
  'use strict';
  const { html, money, dateFmt, num } = UI;
  const S = App.S, H = () => App.h, D = () => S.data, api = () => window.api, P = root.InvParse;
  const V = { tab: 'lib', q: '', type: '', month: '', sel: new Set(), watch: null, showExpired: false };
  const TABS = ['lib', 'bills', 'war', 'set'];
  const items = () => D().invoices.items;
  const tname = (k) => t('inv.type.' + k);
  const daysLeft = (end) => Core.daysBetween(Core.today(), end);

  // ---------------------------------------------------------------- library
  function matches(it, qf) {
    if (V.type && it.type !== V.type) return false;
    if (V.month && !(it.date || '').startsWith(V.month)) return false;
    if (!qf) return true;
    const hay = P.fold([it.merchant, it.number, it.tags.join(' '), it.date, it.total == null ? '' : String(it.total), it.note, it.text].join(' '));
    return qf.split(/\s+/).every((w) => hay.includes(w));
  }
  const filtered = () => { const qf = P.fold(V.q).trim(); return items().filter((it) => matches(it, qf)).sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.addedAt - a.addedAt); };
  function rows(list) {
    if (!list.length) return html`<tr><td colspan="7" class="empty">${items().length ? t('inv.noMatch') : App.ux.empty({ art: 'doc', title: t('em.inv.t'), text: t('inv.empty'), label: t('inv.scan'), act: 'inv-scan', help: 'invoices' })}</td></tr>`;
    return html`${list.map((it) => html`<tr>
      <td><input type="checkbox" data-inv-sel="${it.id}" ${V.sel.has(it.id) ? 'checked' : ''} aria-label="select"></td>
      <td class="nowrap">${it.date ? dateFmt(it.date) : '—'}</td>
      <td><b>${it.merchant || '—'}</b>${it.number ? html` <span class="muted small" dir="ltr">#${it.number}</span>` : ''}${it.tags.map((g) => html` <span class="tag">${g}</span>`)}</td>
      <td><span class="pill off">${tname(it.type)}</span></td>
      <td class="amt r">${it.total == null ? '—' : money(it.total)}</td>
      <td>${it.warranty ? html`<span title="${t('inv.warUntil', { d: dateFmt(it.warranty.end) })}">🛡️</span>` : ''}${it.recId ? html` <span title="${t('inv.isBill')}">🧾</span>` : ''}</td>
      <td class="row-actions"><button class="icon-btn" data-act="inv-view" data-id="${it.id}" title="${t('inv.open')}" aria-label="${t('inv.open')}">👁</button><button class="icon-btn" data-act="inv-edit" data-id="${it.id}" title="${t('edit')}" aria-label="${t('edit')}">✏️</button><button class="icon-btn" data-act="inv-del" data-id="${it.id}" title="${t('delete')}" aria-label="${t('delete')}">🗑</button></td></tr>`)}`;
  }
  function libTab() {
    const list = filtered(), months = Array.from(new Set(items().map((i) => (i.date || '').slice(0, 7)).filter(Boolean))).sort().reverse();
    const sum = list.reduce((s, i) => s + (i.total || 0), 0);
    return html`<div class="card filters"><input type="search" id="inv-q" placeholder="🔍 ${t('inv.search')}" value="${V.q}" autocomplete="off">
        <select data-inv-f="type" aria-label="${t('tx.allTypes')}"><option value="">${t('tx.allTypes')}</option>${['receipt', 'bill', 'invoice', 'other'].map((k) => html`<option value="${k}" ${V.type === k ? 'selected' : ''}>${tname(k)}</option>`)}</select>
        <select data-inv-f="month" aria-label="${t('inv.allMonths')}"><option value="">${t('inv.allMonths')}</option>${months.map((m) => html`<option value="${m}" ${V.month === m ? 'selected' : ''}>${UI.monthLabel(m)}</option>`)}</select></div>
      <div class="card"><div class="totals"><span id="inv-count">${t('inv.count', { n: list.length })}</span><span id="inv-sum">${money(sum)}</span>
        <span class="grow"></span><button class="btn ghost sm" data-act="inv-export" ${V.sel.size ? '' : 'disabled'}>⬇ ${t('inv.exportSel', { n: V.sel.size })}</button><button class="btn ghost sm" data-act="inv-export-all">⬇ ${t('inv.exportAll')}</button></div>
        <div class="table-wrap"><table class="tbl"><thead><tr><th><input type="checkbox" id="inv-selall" aria-label="all"></th><th>${t('f.date')}</th><th>${t('inv.f.merchant')}</th><th>${t('inv.f.type')}</th><th class="r">${t('inv.f.total')}</th><th></th><th></th></tr></thead>
        <tbody id="inv-rows">${rows(list)}</tbody></table></div></div>`;
  }

  // ---------------------------------------------------------------- bills
  function billGroups() {
    const g = {}; items().filter((i) => i.type === 'bill' && i.total > 0).forEach((i) => { const k = P.merchantKey(i.merchant); if (!k) return; (g[k] = g[k] || { key: k, name: i.merchant, list: [] }).list.push(i); });
    return Object.values(g).map((x) => { x.list.sort((a, b) => (a.date || '').localeCompare(b.date || '')); return x; }).sort((a, b) => b.list.length - a.list.length);
  }
  function billsTab() {
    const d = D(), today = Core.today(), up = [];
    d.recurring.filter((r) => r.manual && r.type === 'expense' && !r.isSalary).forEach((r) => Core.openOccurrences(r, today).forEach((o) => up.push({ r, o })));
    up.sort((a, b) => a.o.date.localeCompare(b.o.date));
    const groups = billGroups();
    return html`<div class="card"><h2>${t('inv.upcoming')}</h2>${up.length ? html`<ul class="list">${up.map(({ r, o }) => { const dl = Core.daysBetween(today, o.date);
        return html`<li><span class="list-ic">🧾</span><span class="grow"><b>${r.note || '—'}</b><br><span class="muted small ${dl < 0 ? 'neg' : ''}">${dl < 0 ? t('inv.overdue', { n: -dl }) : dl === 0 ? t('inv.today') : t('inv.inDays', { n: dl })} · ${dateFmt(o.date)}</span></span><span class="amt">${money(r.amount)}</span><button class="btn primary sm" data-act="inv-pay" data-rid="${r.id}" data-ym="${o.ym}">✓ ${t('inv.markPaid')}</button></li>`; })}</ul>` : html`<p class="empty">${t('inv.noUpcoming')}</p>`}</div>
      <h2 class="sec">${t('inv.history')}</h2>
      ${groups.length ? html`<div class="grid two">${groups.map((g) => billCard(g))}</div>` : html`<div class="card"><p class="empty">${t('inv.noBills')}</p></div>`}`;
  }
  function billCard(g) {
    const last = g.list[g.list.length - 1], avg = g.list.reduce((s, i) => s + i.total, 0) / g.list.length, recent = g.list.slice(-12);
    const labels = recent.map((i) => (i.date ? UI.monthLabel(i.date.slice(0, 7), true) : '—')), prev = g.list.slice(0, -1), pavg = prev.length ? prev.reduce((s, i) => s + i.total, 0) / prev.length : null;
    const pct = pavg ? Math.round(((last.total - pavg) / pavg) * 100) : null;
    return html`<div class="card"><h2><span>🧾 ${g.name}</span><span class="${pct != null && pct >= 30 ? 'neg' : 'muted'} small">${pct == null ? '' : (pct >= 0 ? '▲ +' : '▼ ') + pct + '%'}</span></h2>
      <div class="gold-kpis"><div><span class="muted small">${t('inv.last')}</span><b>${money(last.total)}</b></div><div><span class="muted small">${t('inv.average')}</span><b>${money(avg)}</b></div><div><span class="muted small">${t('inv.billsN')}</span><b>${g.list.length}</b></div></div>
      ${recent.length >= 2 ? UI.lineChart([{ name: g.name, color: '#6366f1', values: recent.map((i) => i.total) }], labels) : html`<p class="muted small">${t('inv.needTwo')}</p>`}
      ${pct != null && pct >= 30 && prev.length >= 2 ? html`<div class="banner danger">📈 ${t('inv.anom', { m: g.name, pct, avg: money(pavg) })}</div>` : ''}</div>`;
  }

  // ---------------------------------------------------------------- warranties
  function warTab() {
    const all = items().filter((i) => i.warranty).map((i) => ({ i, dl: daysLeft(i.warranty.end) })).sort((a, b) => a.dl - b.dl);
    const list = all.filter((x) => V.showExpired || x.dl >= 0);
    return html`<div class="card"><div class="totals"><span>${t('inv.warCount', { n: all.filter((x) => x.dl >= 0).length })}</span><span class="grow"></span><label class="check small"><input type="checkbox" data-inv-expired ${V.showExpired ? 'checked' : ''}> ${t('inv.showExpired')}</label></div>
      ${list.length ? html`<ul class="list">${list.map(({ i, dl }) => html`<li><span class="list-ic">🛡️</span><span class="grow"><b>${i.merchant || '—'}</b>${i.note ? html` <span class="muted">· ${i.note}</span>` : ''}<br><span class="muted small">${t('inv.boughtOn', { d: i.date ? dateFmt(i.date) : '—' })} · ${t('inv.warUntil', { d: dateFmt(i.warranty.end) })}</span></span>
        <span class="pill ${dl < 0 ? 'off' : dl <= 30 ? 'off' : 'on'} ${dl < 0 ? 'neg' : dl <= 30 ? 'warn-t' : ''}">${dl < 0 ? t('inv.expired') : t('inv.daysLeft', { n: dl })}</span>
        <button class="icon-btn" data-act="inv-view" data-id="${i.id}" aria-label="${t('inv.open')}">👁</button></li>`)}</ul>` : html`<p class="empty">${t('inv.noWar')}</p>`}</div>`;
  }

  // ---------------------------------------------------------------- settings: watched folder + known merchants
  function setTab() {
    const w = V.watch, d = D(), cats = d.categories.filter((c) => c.kind === 'expense');
    if (!w) loadWatch();
    return html`<div class="card"><h2>📁 ${t('inv.watch')}</h2><p class="muted">${t('inv.watchHint')}</p>
        ${w && w.dir ? html`<p><b dir="ltr">${w.dir}</b></p><div class="btn-row"><button class="btn ghost sm" data-act="inv-watch-choose">${t('inv.watchChange')}</button><button class="btn ghost sm" data-act="inv-watch-clear">${t('inv.watchStop')}</button></div>
          ${w.pending.length ? html`<div class="banner info">🧾 ${t('inv.watchFound', { n: w.pending.length })} <button class="btn primary sm" data-act="inv-watch-take">${t('inv.analyze')}</button> <button class="link" data-act="inv-watch-ignore">${t('inv.ignore')}</button></div>` : html`<p class="muted small">${t('inv.watchNone')}</p>`}`
          : html`<button class="btn primary" data-act="inv-watch-choose">${t('inv.watchChoose')}</button>`}</div>
      <div class="card"><h2>🏷️ ${t('inv.known')}</h2><p class="muted small">${t('inv.knownHint')}</p>
        <form id="inv-biller-form" class="form-grid"><label class="fld"><span>${t('inv.f.merchant')}</span><input name="name" maxlength="40" required></label>
          <label class="fld"><span>${t('inv.kind')}</span><select name="kind"><option value="shop">${t('inv.kind.shop')}</option><option value="bill">${t('inv.kind.bill')}</option></select></label>
          <label class="fld"><span>${t('f.category')}</span><select name="cat">${cats.map((c) => html`<option value="${c.key || ''}">${c.icon} ${Views.catName(c)}</option>`)}</select></label>
          <div class="fld"><span>&nbsp;</span><button class="btn primary" type="submit">＋ ${t('inv.addKnown')}</button></div></form>
        ${d.invoices.billers.length ? html`<ul class="list">${d.invoices.billers.map((b, i) => html`<li><span class="list-ic">${b.kind === 'bill' ? '🧾' : '🛒'}</span><span class="grow"><b>${b.name}</b> <span class="muted small">${t('inv.kind.' + b.kind)}</span></span><button class="icon-btn" data-act="inv-biller-del" data-i="${i}" aria-label="${t('delete')}">🗑</button></li>`)}</ul>` : ''}
        <p class="muted small">${t('inv.starter')}</p></div>
      <div class="card"><h2>🔒 ${t('inv.privacy')}</h2><p class="muted">${t('inv.privacyText')}</p></div>`;
  }
  async function loadWatch() { try { const r = await H().ipc(api().invWatchGet()); V.watch = { dir: r.dir, pending: r.pending }; } catch (_) { V.watch = { dir: '', pending: [] }; } if (S.view === 'invoices' && V.tab === 'set') H().render(); }

  // ---------------------------------------------------------------- the page
  function invoices() {
    if (!D().invoices) D().invoices = { v: 1, items: [], learn: {}, billers: [] };
    const bill = items().filter((i) => i.type === 'bill').length;
    return html`<div class="page-head"><h1>📎 ${t('nav.invoices')}</h1><div class="head-actions"><button class="btn ghost" data-act="inv-camera">📷 ${t('inv.camera')}</button><button class="btn primary" data-act="inv-scan">🧾 ${t('inv.scan')}</button></div></div>
      <div class="inv-dropzone" data-act="inv-scan" role="button" tabindex="0"><span class="done-ic">📥</span><div><b>${t('inv.dropTitle')}</b><br><span class="muted small">${t('inv.dropSub')}</span></div></div>
      <div class="seg">${TABS.map((k) => html`<button type="button" class="${V.tab === k ? 'on' : ''}" data-act="inv-tab" data-tab="${k}">${t('inv.tab.' + k)}${k === 'bills' && bill ? html` <span class="tag">${bill}</span>` : ''}</button>`)}</div>
      ${V.tab === 'bills' ? billsTab() : V.tab === 'war' ? warTab() : V.tab === 'set' ? setTab() : libTab()}`;
  }

  // ---------------------------------------------------------------- actions
  const find = (id) => items().find((i) => i.id === id);
  function exportRows(list) { return list.map((i) => ({ date: i.date, type: i.type, merchant: i.merchant, total: i.total, vat: i.vatAmount, number: i.number, due: i.due, warranty: i.warranty ? i.warranty.end : '', att: i.att ? i.att.id : '' })); }
  async function doExport(list) {
    if (!list.length) return;
    if (!(await UI.confirmBox(t('inv.exportWarn'), t('inv.exportGo'), t('cancel'), true))) return;
    try { const r = await H().ipc(api().invExport(exportRows(list))); if (!r.canceled) UI.toast(t('inv.exported', { n: r.count }), 'ok'); } catch (e) { UI.toast(e.message, 'danger'); }
  }
  function editForm(it) {
    const fld = H().fld;
    UI.openModal({ title: t('inv.editTitle'), submit: t('save'), cancel: t('cancel'),
      body: html`<div class="form-grid">${fld(t('inv.f.merchant'), html`<input name="merchant" maxlength="60" value="${it.merchant}">`)}${fld(t('f.date'), html`<input name="date" type="date" value="${it.date}">`)}
        ${fld(t('inv.f.total'), html`<input name="total" type="number" step="0.01" min="0" value="${it.total == null ? '' : it.total}">`)}
        ${fld(t('inv.f.type'), html`<select name="type">${['receipt', 'bill', 'invoice', 'other'].map((k) => html`<option value="${k}" ${it.type === k ? 'selected' : ''}>${tname(k)}</option>`)}</select>`)}
        ${fld(t('inv.f.number'), html`<input name="number" maxlength="40" value="${it.number}">`)}${fld(t('inv.f.tags'), html`<input name="tags" maxlength="120" value="${it.tags.join(', ')}">`)}
        ${fld(t('f.note'), html`<input name="note" maxlength="120" value="${it.note}">`, 'wide')}
        <label class="check wide"><input type="checkbox" name="hasWar" ${it.warranty ? 'checked' : ''}> 🛡️ ${t('inv.f.warranty')}</label>
        ${fld(t('inv.months'), html`<input name="wmonths" type="number" min="1" max="240" value="${it.warranty ? it.warranty.months : 12}">`)}</div>`,
      onSubmit(fd) {
        const total = String(fd.get('total') || '').trim() === '' ? null : Number(String(fd.get('total')).replace(',', '.')), date = String(fd.get('date') || '');
        if (total != null && !(Number.isFinite(total) && total >= 0 && Math.abs(total * 100 - Math.round(total * 100)) < 1e-6)) return H().fail(t('err.amount'));
        if (date && !H().validDate(date)) return H().fail(t('err.date'));
        it.merchant = String(fd.get('merchant') || '').trim().slice(0, 60); it.date = date; it.total = total; it.type = String(fd.get('type')); it.number = String(fd.get('number') || '').trim().slice(0, 40);
        it.tags = String(fd.get('tags') || '').split(/[,;]+/).map((x) => x.trim().slice(0, 20)).filter(Boolean).slice(0, 8); it.note = String(fd.get('note') || '').trim().slice(0, 120);
        if (fd.get('hasWar')) { const mo = Number(fd.get('wmonths')); if (!(Number.isInteger(mo) && mo >= 1 && mo <= 240)) return H().fail(t('inv.errWar')); it.warranty = { months: mo, end: addMonths(date || Core.today(), mo) }; } else it.warranty = null;
        UI.toast(t('saved'), 'ok'); H().commit();
      } });
  }
  function addMonths(s, n) { const [y, m, dd] = s.split('-').map(Number), t0 = new Date(y, m - 1 + n, 1), last = new Date(t0.getFullYear(), t0.getMonth() + 1, 0).getDate(); return `${t0.getFullYear()}-${String(t0.getMonth() + 1).padStart(2, '0')}-${String(Math.min(dd, last)).padStart(2, '0')}`; }

  const A = {
    'inv-tab': (el) => { if (TABS.includes(el.dataset.tab)) { V.tab = el.dataset.tab; V.sel.clear(); H().render(); } },
    'inv-view': (el) => { const it = find(el.dataset.id); if (it && it.att) App.secure.viewAttachment(Object.assign({}, it.att, { label: it.merchant || it.att.label })); else UI.toast(t('inv.noFile'), 'warn'); },
    'inv-edit': (el) => { const it = find(el.dataset.id); if (it) editForm(it); },
    'inv-del': async (el) => { const it = find(el.dataset.id); if (!it) return; if (!(await UI.confirmBox(t('inv.confirmDel', { m: it.merchant || '—' }), t('delete'), t('cancel'), true))) return; D().invoices.items = items().filter((x) => x.id !== it.id); V.sel.delete(it.id); H().commit(); },
    'inv-export': () => doExport(items().filter((i) => V.sel.has(i.id))),
    'inv-export-all': () => doExport(filtered()),
    'inv-pay': (el) => { const tx = Core.payRecurring(D(), el.dataset.rid, el.dataset.ym, Core.today()); if (tx) { UI.toast(t('n.paid'), 'ok'); H().commit(); } },
    'inv-watch-choose': async () => { try { const r = await H().ipc(api().invWatchChoose()); if (!r.canceled) { V.watch = null; await loadWatch(); } } catch (e) { UI.toast(e.message, 'danger'); } },
    'inv-watch-clear': async () => { try { await H().ipc(api().invWatchClear()); V.watch = { dir: '', pending: [] }; H().render(); } catch (e) { UI.toast(e.message, 'danger'); } },
    'inv-watch-take': async () => { const p = (V.watch && V.watch.pending) || []; V.watch = null; await App.inv.takeWatched(p.map((x) => x.id)); loadWatch(); },
    'inv-watch-ignore': async () => { const p = (V.watch && V.watch.pending) || []; try { await H().ipc(api().invWatchIgnore(p.map((x) => x.id))); } catch (_) { /* ignore */ } V.watch = null; loadWatch(); },
    'inv-biller-del': (el) => { const i = Number(el.dataset.i); if (D().invoices.billers[i]) { D().invoices.billers.splice(i, 1); H().commit(); } },
  };
  Object.assign(App.ACT, A);

  document.addEventListener('input', (e) => {
    if (S.locked || S.view !== 'invoices' || !e.target || e.target.id !== 'inv-q') return;
    V.q = e.target.value; const list = filtered(), tb = document.getElementById('inv-rows'); if (!tb) return;
    tb.innerHTML = rows(list).s; document.getElementById('inv-count').textContent = t('inv.count', { n: list.length }); document.getElementById('inv-sum').textContent = money(list.reduce((s, i) => s + (i.total || 0), 0));
  });
  document.addEventListener('change', (e) => {
    const el = e.target; if (S.locked || S.view !== 'invoices' || !el) return;
    if (el.dataset.invF) { V[el.dataset.invF] = el.value; V.sel.clear(); H().render(); }
    else if (el.dataset.invSel) { if (el.checked) V.sel.add(el.dataset.invSel); else V.sel.delete(el.dataset.invSel); H().render(); }
    else if (el.id === 'inv-selall') { filtered().forEach((i) => { if (el.checked) V.sel.add(i.id); else V.sel.delete(i.id); }); H().render(); }
    else if (el.dataset.invExpired !== undefined) { V.showExpired = el.checked; H().render(); }
  });
  document.addEventListener('submit', (e) => {
    if (!e.target || e.target.id !== 'inv-biller-form') return; e.preventDefault();
    const fd = new FormData(e.target), name = String(fd.get('name') || '').trim(); if (name.length < 2) return;
    const b = D().invoices.billers; if (b.length >= 100) return UI.toast(t('inv.maxKnown'), 'warn');
    b.push({ name: name.slice(0, 40), kind: fd.get('kind') === 'bill' ? 'bill' : 'shop', cat: String(fd.get('cat') || '').replace(/[^a-z_]/g, '').slice(0, 20) }); H().commit();
  });
  if (window.api && window.api.onInvFound) window.api.onInvFound((d) => { if (S.locked) return; V.watch = null; UI.toast(t('inv.watchFound', { n: d.n }), 'ok'); if (S.view === 'invoices' && V.tab === 'set') loadWatch(); });

  Views.invoices = invoices;
  App.inv = Object.assign(App.inv || {}, { invoices, V });
})(window);
