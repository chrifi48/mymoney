/** 1.9 Settings cards (cloud backup, data check, import) + the import wizard + the data-health check. */
(function (root) {
  'use strict';
  const App = root.App, M = App.mods, { html, raw } = root.UI, t = (k, p) => root.t(k, p), Core = root.Core, DC = root.DataCheck, IM = root.Importer, Views = root.Views;
  const H = () => App.h, D = () => App.S.data, td = () => Core.today(), money = (n) => root.UI.money(n), api = () => root.api;
  const $ = (s, r) => (r || document).querySelector(s);
  const acctName = (id) => { const a = D().accounts.find((x) => x.id === id); return a ? Views.acctName(a) : '—'; };
  const catName = (id) => { const c = D().categories.find((x) => x.id === id); return c ? Views.catName(c) : '—'; };

  // ================================================================= DATA HEALTH CHECK
  async function scan() {
    const d = D(), ids = new Set();
    d.transactions.forEach((x) => { (x.attachments || []).forEach((a) => ids.add((a && a.id) || a)); if (x.voice) ids.add(x.voice); });
    let missing = []; try { if (ids.size && ids.size <= 5000) missing = (await H().ipc(api().attExists([...ids]))).missing; } catch (_) { /* skip the file check */ }
    return DC.scan(d, { today: td(), missingAtts: missing, balanceOf: (id) => Core.accountBalance(d, id) });
  }
  const itemText = (it) => {
    const p = Object.assign({}, it.params); if (p.acct) p.acct = acctName(p.acct); if (p.cat) p.cat = catName(p.cat); if (p.amount != null) p.amount = money(p.amount); if (p.balance != null) p.balance = money(p.balance);
    if (p.date) p.date = root.UI.dateFmt(p.date); p.note = p.note ? '“' + p.note + '”' : ''; if (it.group === 'link') return t('dc.i.link.' + p.what);
    return t('dc.i.' + it.group, p);
  };
  const SAFE_BULK = new Set(['setCat', 'dropBudget', 'dropAtt', 'dropVoice', 'clear', 'clearTx', 'clearLineTx', 'dropTemplate', 'setDate']);
  async function openCheck(after) {
    const res = await scan(), d = D();
    d.mods.check.last = td();
    const body = !res.total ? html`<p class="banner ok" role="status">${t('dc.ok')}</p>` : html`<p class="muted">${t('dc.found', { n: res.total })}</p>${res.groups.map((g) => html`<section class="card chk-g"><h3>${t('dc.g.' + g.id)} <span class="pill">${g.items.length}</span>
        ${g.items.filter((i) => i.fix && SAFE_BULK.has(i.fix.kind)).length > 1 ? html`<button type="button" class="btn ghost sm" data-ck="bulk" data-g="${g.id}">${t('dc.fixAll')}</button>` : ''}</h3><p class="muted small">${t('dc.h.' + g.id)}</p>
        <ul class="plain">${g.items.slice(0, 50).map((i) => html`<li class="mrow"><span class="grow">${itemText(i)}</span>${i.fix ? html`<button type="button" class="btn sm" data-ck="fix" data-k="${i.key}">${t('dc.fix')}</button>` : ''}<button type="button" class="btn ghost sm" data-ck="ign" data-k="${i.key}">${t('dc.ignore')}</button></li>`)}${g.items.length > 50 ? html`<li class="muted small">${t('dc.more', { n: g.items.length - 50 })}</li>` : ''}</ul></section>`)}`;
    root.UI.openModal({ title: t('dc.title'), wide: true, noForm: true, cancel: t('close'), body: html`<div id="ck-box">${body}</div><p class="muted small">${t('dc.note')}</p>`,
      onOpen() {
        const box = $('#ck-box'); if (!box) return; H().persist();
        box.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-ck]'); if (!b) return; const a = b.dataset.ck, all = res.groups.flatMap((g) => g.items);
          if (a === 'ign') { const ig = d.mods.check.ignored; if (!ig.includes(b.dataset.k)) ig.push(b.dataset.k); if (ig.length > 500) ig.shift(); H().commit(); root.UI.closeAllModals(); return openCheck(); }
          if (a === 'fix') {
            const it = all.find((i) => i.key === b.dataset.k); if (!it) return;
            const ok = await root.UI.confirmBox(t('dc.pv.' + it.fix.kind, { n: it.fix.ids ? it.fix.ids.length : 1 }) + '\n\n' + itemText(it), t('dc.fix'), t('cancel'), it.fix.kind === 'delete');
            if (!ok) return; DC.fix(d, it.fix); H().commit(); root.UI.toast(t('dc.fixed'), 'ok'); root.UI.closeAllModals(); return openCheck();
          }
          if (a === 'bulk') {
            const g = res.groups.find((x) => x.id === b.dataset.g), list = g.items.filter((i) => i.fix && SAFE_BULK.has(i.fix.kind));
            if (!await root.UI.confirmBox(t('dc.bulkAsk', { n: list.length }), t('dc.fixAll'), t('cancel'), false)) return;
            list.forEach((i) => DC.fix(d, i.fix)); H().commit(); root.UI.toast(t('dc.fixed'), 'ok'); root.UI.closeAllModals(); return openCheck();
          }
        });
      } });
  }
  /** Monthly automatic check: once per month after unlock; only tells the user when something was found. */
  M.autoCheck = async () => {
    const c = D() && D().mods && D().mods.check; if (!c || !c.monthly || (c.last && c.last.slice(0, 7) === td().slice(0, 7))) return;
    const res = await scan(); c.last = td(); c.found = res.total; H().persist();
    if (res.total) root.UI.toast(t('dc.autoFound', { n: res.total }), 'warn');
  };

  // ================================================================= CLOUD BACKUP CARD
  const cl = { st: null };
  const fmtWhen = (ms) => (ms ? new Date(ms).toLocaleString(root.I18n.lang === 'ar' ? 'ar' : root.I18n.lang) : '—');
  const cloudBox = () => {
    const s = cl.st; if (!s) return html`<p class="muted">…</p>`;
    const old = s.on && s.last && Date.now() - s.last > 7 * 86400000, miss = s.dir && !s.dirOk;
    return html`${s.on ? html`<p class="banner ${miss || old || !s.lastOk ? 'warn' : 'ok'}" role="status">${miss ? t('cl.missing') : old ? t('cl.old') : !s.lastOk ? t('cl.failed') : t('cl.ok')}</p>` : ''}
      <div class="kv"><span class="muted">${t('cl.folder')}</span><b>${s.dir || t('cl.none')}</b></div>
      <div class="kv"><span class="muted">${t('cl.last')}</span><b>${fmtWhen(s.last)}</b></div><div class="kv"><span class="muted">${t('cl.count')}</span><b>${s.files} / ${s.keep}</b></div>
      ${!s.dir && s.suggestions.length ? html`<p class="muted small">${t('cl.found')}</p><div class="head-actions wrap">${s.suggestions.map((x, i) => html`<button type="button" class="btn ghost sm" data-cl="use" data-i="${i}">${x.name}</button>`)}</div>` : ''}
      <div class="head-actions wrap spaced"><button type="button" class="btn ghost" data-cl="choose">${t('cl.choose')}</button>
      ${s.dir ? html`<button type="button" class="btn ${s.on ? 'ghost' : 'primary'}" data-cl="toggle">${s.on ? t('cl.off') : t('cl.on')}</button>` : ''}${s.on ? html`<button type="button" class="btn ghost" data-cl="now">${t('cl.now')}</button>` : ''}
      <button type="button" class="btn ghost" data-cl="restore">${t('cl.restore')}</button></div>`;
  };
  M.cloudCard = () => { setTimeout(cloudLoad, 0); return html`<section class="card" id="set-backup"><h2>${t('cl.title')}</h2><p class="muted small">${t('cl.explain')}</p><div id="cl-box" aria-live="polite">${cloudBox()}</div></section>`; };
  async function cloudLoad() { try { cl.st = await H().ipc(api().cloudGet()); } catch (_) { return; } const b = $('#cl-box'); if (b) b.innerHTML = cloudBox().s; }
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-cl]'); if (!b) return; const a = b.dataset.cl, s = cl.st || {};
    try {
      if (a === 'use') cl.st = await H().ipc(api().cloudSet(s.suggestions[Number(b.dataset.i)].path, true));
      else if (a === 'choose') { const r = await H().ipc(api().cloudChoose()); if (r.canceled) return; cl.st = await H().ipc(api().cloudSet(r.path, true)); }
      else if (a === 'toggle') cl.st = await H().ipc(api().cloudSet(s.dir, !s.on));
      else if (a === 'now') { cl.st = await H().ipc(api().cloudNow()); if (cl.st.run && !cl.st.run.ok) root.UI.toast(t('cl.failed'), 'danger'); else root.UI.toast(t('cl.done'), 'ok'); }
      else if (a === 'restore') return App.ACT.restore ? App.ACT.restore() : App.ACT['restore-backup'] && App.ACT['restore-backup']();
      const box = $('#cl-box'); if (box) box.innerHTML = cloudBox().s;
    } catch (er) { H().errToast(er); }
  });

  // ================================================================= IMPORT WIZARD
  const W = {};
  const reset = () => Object.assign(W, { step: 1, rows: [], file: '', profile: 'generic', header: true, map: {}, opts: { dateFmt: 'auto', decimal: 'auto', typeMode: 'sign', positive: 'income' }, conv: null, catMap: {}, accMap: {}, defAcct: '', skipDup: true, dup: [] });
  const FIELD_L = { date: 'im.f.date', amount: 'im.f.amount', debit: 'im.f.debit', credit: 'im.f.credit', type: 'im.f.type', category: 'im.f.category', account: 'im.f.account', note: 'im.f.note' };
  const sel = (name, opts, cur, extra) => html`<select ${raw(extra || '')} name="${name}">${opts.map(([k, l]) => html`<option value="${k}" ${String(cur) === String(k) ? 'selected' : ''}>${l}</option>`)}</select>`;
  function recompute() { W.conv = IM.convert(W.rows, W.map, Object.assign({ header: W.header }, W.opts)); }
  function load(rows, name) {
    W.rows = rows.slice(0, 200000); W.file = name; if (!W.rows.length) return false;
    W.header = IM.looksHeader(W.rows[0]); W.profile = W.header ? IM.detectProfile(W.rows[0]) : 'generic';
    const p = IM.PROFILES.find((x) => x.id === W.profile); W.map = W.header ? IM.autoMap(W.rows[0], W.profile) : { date: 0, amount: 1, category: 2, note: 3, account: -1, type: -1, debit: -1, credit: -1 };
    if (p) Object.assign(W.opts, { dateFmt: p.dateFmt || 'auto', typeMode: p.typeMode || 'sign' });
    recompute(); return true;
  }
  const colOpts = () => [[-1, t('im.none')]].concat((W.header ? W.rows[0] : W.rows[0].map((_, i) => '#' + (i + 1))).map((h, i) => [i, `${i + 1}. ${String(h).slice(0, 30)}`]));
  function stepHtml() {
    if (W.step === 1) return html`<p>${t('im.s1')}</p><div class="head-actions wrap"><button type="button" class="btn primary" data-im="file">${t('im.pick')}</button><button type="button" class="btn ghost" data-im="tpl">${t('im.tpl')}</button></div>
      <p class="muted small">${t('im.sources')}</p>${W.file ? html`<p role="status"><b>${W.file}</b> · ${t('im.rows', { n: W.rows.length })}</p>` : ''}${W.file ? html`<p class="muted">${t('im.profile')}: <b>${(IM.PROFILES.find((p) => p.id === W.profile) || { label: t('im.generic') }).label}</b>${(IM.PROFILES.find((p) => p.id === W.profile) || {}).best ? ' · ' + t('im.best') : ''}</p>` : ''}`;
    if (W.step === 2) {
      const c = W.conv, prev = c.items.slice(0, 5);
      return html`<p class="muted small">${t('im.s2')}</p><div class="form-grid">
        <label class="check wide"><input type="checkbox" data-imo="header" ${W.header ? 'checked' : ''}> ${t('im.header')}</label>
        ${['date', 'amount', 'debit', 'credit', 'type', 'category', 'account', 'note'].map((f) => html`<label class="fld"><span>${t(FIELD_L[f])}</span>${sel('m_' + f, colOpts(), W.map[f], 'data-immap="' + f + '"')}</label>`)}
        <label class="fld"><span>${t('im.dateFmt')}</span>${sel('dateFmt', [['auto', t('im.auto')], ['dmy', 'DD/MM/YYYY'], ['mdy', 'MM/DD/YYYY'], ['ymd', 'YYYY-MM-DD']], W.opts.dateFmt, 'data-imo="dateFmt"')}</label>
        <label class="fld"><span>${t('im.decimal')}</span>${sel('decimal', [['auto', t('im.auto')], ['dot', '1,234.56'], ['comma', '1.234,56']], W.opts.decimal, 'data-imo="decimal"')}</label>
        <label class="fld"><span>${t('im.signs')}</span>${sel('typeMode', [['sign', t('im.bySign')], ['column', t('im.byType')], ['split', t('im.byDC')]], W.opts.typeMode, 'data-imo="typeMode"')}</label>
        <label class="fld"><span>${t('im.positive')}</span>${sel('positive', [['income', t('income')], ['expense', t('expense')]], W.opts.positive, 'data-imo="positive"')}</label></div>
        <h3>${t('im.preview')} · ${t('im.ready', { n: c.items.length, e: c.errors.length })}</h3>
        ${prev.length ? html`<div class="table-wrap short"><table class="tbl compact"><thead><tr><th scope="col">${t('im.f.date')}</th><th scope="col">${t('im.f.note')}</th><th scope="col">${t('im.f.category')}</th><th scope="col">${t('im.f.amount')}</th></tr></thead><tbody>${prev.map((x) => html`<tr><td>${x.date}</td><td>${x.note}</td><td>${x.category}</td><td class="amt ${x.type}">${x.type === 'income' ? '+' : '−'}${money(x.amount)}</td></tr>`)}</tbody></table></div>` : html`<p class="banner warn">${t('im.noRows')}</p>`}${c.transfers ? html`<p class="muted small">${t('im.transfers', { n: c.transfers })}</p>` : ''}`;
    }
    if (W.step === 3) {
      const items = W.conv.items, cats = IM.nameMap(items, 'category', D().categories.map((c) => ({ id: c.id, name: Views.catName(c) }))), accs = IM.nameMap(items, 'account', D().accounts.map((a) => ({ id: a.id, name: Views.acctName(a) })));
      cats.forEach((c) => { if (W.catMap[c.name] == null) W.catMap[c.name] = c.match || '__new__'; }); accs.forEach((a) => { if (W.accMap[a.name] == null) W.accMap[a.name] = a.match || '__new__'; });
      const co = [['__def__', t('im.defCat')], ['__new__', t('im.create')]].concat(D().categories.map((c) => [c.id, c.icon + ' ' + Views.catName(c)]));
      const ao = [['__new__', t('im.create')]].concat(D().accounts.filter((a) => a.type !== 'gold').map((a) => [a.id, Views.acctName(a)]));
      return html`<p class="muted small">${t('im.s3')}</p>
        <label class="fld"><span>${t('im.defAcct')}</span>${sel('defAcct', M.acctOptions(), W.defAcct || M.defAcct(), 'data-imd="defAcct"')}</label>
        ${accs.length ? html`<h3>${t('im.accounts')}</h3><ul class="plain">${accs.map((a, i) => html`<li class="mrow"><span class="grow"><b>${a.name}</b> <span class="muted small">×${a.count}</span></span>${sel('a' + i, ao, W.accMap[a.name], 'data-imacc="' + i + '" data-nm="' + root.UI.esc(a.name) + '" aria-label="' + root.UI.esc(a.name) + '"')}</li>`)}</ul>` : ''}
        ${cats.length ? html`<h3>${t('im.categories')}</h3><ul class="plain">${cats.slice(0, 80).map((c, i) => html`<li class="mrow"><span class="grow"><b>${c.name}</b> <span class="muted small">×${c.count}</span></span>${sel('c' + i, co, W.catMap[c.name], 'data-imcat="' + i + '" data-nm="' + root.UI.esc(c.name) + '" aria-label="' + root.UI.esc(c.name) + '"')}</li>`)}</ul>${cats.length > 80 ? html`<p class="muted small">${t('im.moreCats', { n: cats.length - 80 })}</p>` : ''}` : ''}`;
    }
    const n = W.conv.items.length, dup = W.dup.length;
    return html`<p>${t('im.s4', { n })}</p><p class="${dup ? 'banner warn' : 'banner ok'}" role="status">${dup ? t('im.dups', { n: dup }) : t('im.noDups')}</p>
      ${dup ? html`<label class="check"><input type="checkbox" data-imo="skipDup" ${W.skipDup ? 'checked' : ''}> ${t('imp.dedupe')}</label>` : ''}<p class="muted small">${t('im.undo')}</p>`;
  }
  function accOf(it) { const nm = (it.account || '').trim(); if (!nm) return W.defAcct || M.defAcct(); const m = W.accMap[nm]; return m && m !== '__new__' ? m : '__n:' + nm; }
  function computeDup() { W.dup = IM.duplicates(W.conv.items, D().transactions, (it) => { const a = accOf(it); return a; }); }
  function draw() {
    const box = $('#im-box'); if (!box) return;
    if (W.step === 4) computeDup();
    const last = W.step === 4;
    box.innerHTML = html`<ol class="steps" aria-label="${t('im.steps')}">${[1, 2, 3, 4].map((i) => html`<li class="${i === W.step ? 'on' : ''}" ${i === W.step ? raw('aria-current="step"') : ''}>${t('im.st' + i)}</li>`)}</ol><div class="im-body">${stepHtml()}</div>
      <div class="modal-actions">${W.step > 1 ? html`<button type="button" class="btn ghost" data-im="back">${t('im.back')}</button>` : ''}<span class="grow"></span>${last ? html`<button type="button" class="btn primary" data-im="go" ${W.conv.items.length ? '' : 'disabled'}>${t('imp.go', { n: W.skipDup ? W.conv.items.length - W.dup.length : W.conv.items.length })}</button>` : html`<button type="button" class="btn primary" data-im="next" ${W.step === 1 && !W.file || (W.step === 2 && !W.conv.items.length) ? 'disabled' : ''}>${t('im.next')}</button>`}</div>`.s;
  }
  function doImport() {
    const d = D(), items = W.conv.items, defA = W.defAcct || M.defAcct(); if (!d.accounts.some((a) => a.id === defA)) return H().fail(t('err.account'));
    const accIds = {}, catIds = {}; let made = 0;
    const mkAcct = (nm) => { if (accIds[nm]) return accIds[nm]; const a = { id: Core.uid(), name: nm.slice(0, 60), type: 'bank', opening: 0, color: '#2563eb' }; d.accounts.push(a); accIds[nm] = a.id; return a.id; };
    const defCat = (type) => (type === 'income' ? (d.categories.find((c) => c.id === 'c_other_income') || d.categories.find((c) => c.kind === 'income')) : (d.categories.find((c) => c.id === 'c_other') || d.categories.find((c) => c.kind === 'expense'))).id;
    const mkCat = (nm, type) => { const k = type + '|' + nm; if (catIds[k]) return catIds[k]; const c = { id: Core.uid(), key: null, name: nm.slice(0, 40), icon: '🏷️', color: type === 'income' ? '#10b981' : '#64748b', kind: type, group: type === 'income' ? 'needs' : 'wants' }; d.categories.push(c); catIds[k] = c.id; return c.id; };
    let added = 0, skipped = 0, i = 0; const dup = new Set(W.skipDup ? W.dup : []);
    items.forEach((it, idx) => {
      if (dup.has(idx)) { skipped++; return; }
      const am = (it.account || '').trim() ? W.accMap[it.account.trim()] : null, acc = am && am !== '__new__' ? am : ((it.account || '').trim() ? mkAcct(it.account.trim()) : defA);
      const cm = (it.category || '').trim() ? W.catMap[it.category.trim()] : '__def__'; let cat;
      if (cm === '__new__') cat = mkCat(it.category.trim(), it.type); else if (cm && cm !== '__def__') { const c = d.categories.find((x) => x.id === cm); cat = c && c.kind === it.type ? c.id : defCat(it.type); } else cat = defCat(it.type);
      d.transactions.push({ id: Core.uid(), ts: Date.now() + i++, type: it.type, amount: it.amount, date: it.date, accountId: acc, categoryId: cat, note: it.note, method: 'bank' }); added++;
    });
    root.UI.closeTopModal(); root.UI.toast(t('imp.done', { n: added, d: skipped }), 'ok');
    H().commit();                                                                            // ONE commit = ONE undo step for the whole import
    if (added > 50) { try { api().cloudNow(); } catch (_) { /* best effort */ } }
  }
  async function pickFile() {
    const r = await H().ipc(api().importOpen()); if (r.canceled) return;
    try {
      let rows; if (r.kind === 'xlsx') { const bin = atob(r.b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); rows = await IM.readXlsx(u.buffer); }
      else rows = IM.parseTable(r.text).rows;
      if (!load(rows, r.kind === 'xlsx' ? 'Excel' : 'CSV')) throw new Error('empty');
    } catch (_) { return root.UI.toast(t('im.bad'), 'danger'); }
    draw();
  }
  function openImport() {
    reset();
    root.UI.openModal({ title: t('tx.import'), wide: true, noForm: true, persistent: false, cancel: t('cancel'), body: html`<div id="im-box"></div>`,
      onOpen() {
        draw(); const box = $('#im-box');
        box.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-im]'); if (!b) return; const a = b.dataset.im;
          if (a === 'file') return pickFile();
          if (a === 'tpl') return H().ipc(api().saveTextFile('mymoney-import-template.csv', IM.template(root.I18n.lang))).catch((er) => H().errToast(er));
          if (a === 'next') { if (W.step === 2) W.defAcct = W.defAcct || M.defAcct(); W.step++; draw(); }
          else if (a === 'back') { W.step--; draw(); } else if (a === 'go') doImport();
        });
        box.addEventListener('change', (e) => {
          const el = e.target, ds = el.dataset;
          if (ds.immap) { W.map[ds.immap] = Number(el.value); recompute(); draw(); }
          else if (ds.imo) { if (ds.imo === 'header') { W.header = el.checked; if (W.header) W.map = IM.autoMap(W.rows[0], W.profile); } else if (ds.imo === 'skipDup') W.skipDup = el.checked; else W.opts[ds.imo] = el.value; recompute(); draw(); }
          else if (ds.imd) W.defAcct = el.value; else if (ds.imcat != null) W.catMap[ds.nm] = el.value; else if (ds.imacc != null) { W.accMap[ds.nm] = el.value; }
        });
      } });
  }

  // ================================================================= SETTINGS CARDS
  M.checkCard = () => html`<section class="card" id="set-check"><h2>${t('dc.card')}</h2><p class="muted small">${t('dc.cardSub')}</p><div class="head-actions wrap"><button type="button" class="btn ghost" data-act="dc-run">${t('dc.run')}</button></div>
    <label class="check"><input type="checkbox" data-dcm ${D().mods.check.monthly ? 'checked' : ''}> ${t('dc.monthly')}</label><p class="muted small">${t('dc.last')}: ${D().mods.check.last ? root.UI.dateFmt(D().mods.check.last) : '—'}</p></section>`;
  M.importCard = () => html`<section class="card" id="set-import"><h2>${t('im.card')}</h2><p class="muted small">${t('im.cardSub')}</p><div class="head-actions wrap"><button type="button" class="btn ghost" data-act="im-open">⬆ ${t('tx.import')}</button></div></section>`;
  M.settings2 = () => html`${App.a11y ? App.a11y.card() : ''}${App.leave ? App.leave.card() : ''}${M.cloudCard()}${M.checkCard()}${M.importCard()}${App.ux ? App.ux.helpCard() : ''}`;
  document.addEventListener('change', (e) => { if (e.target.matches && e.target.matches('[data-dcm]')) { D().mods.check.monthly = e.target.checked; H().persist(); } });
  Object.assign(App.ACT, { 'dc-run': () => openCheck(), 'im-open': openImport });
  M.openCheck = openCheck; M.openImport = openImport;
})(typeof window !== 'undefined' ? window : globalThis);
// Security actions are never undoable: they leave a barrier in the undo list so Ctrl+Z explains why.
(function (root) {
  'use strict';
  const App = root.App;
  ['change-pw', 'key-regen', 'tfa-enable', 'tfa-reset', 'tfa-disable', 'tfa-codes', 'trust-revoke', 'quick-set', 'quick-remove', 'mail-pass'].forEach((n) => {
    const f = App.ACT[n]; if (typeof f !== 'function' || f.__b) return;
    const g = function () { try { App.undo.barrier(n); } catch (_) { /* ignore */ } return f.apply(this, arguments); }; g.__b = true; App.ACT[n] = g;
  });
})(typeof window !== 'undefined' ? window : globalThis);
