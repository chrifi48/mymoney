/**
 * MyMoney gold: page, forms and actions. Gold is entered by KARAT and GRAMS; the value is calculated by Core from the
 * price list the user types in (offline). All text goes through the escaping html`` helper; nothing is built with
 * innerHTML from user text. The data lives in data.gold (items, prices, moves) inside the encrypted data file.
 */
(function (root) {
  'use strict';
  const { html, raw, money, num, dateFmt } = UI;
  const S = App.S, H = () => App.h;
  const D = () => S.data, TODAY = () => Core.today();
  const grams = (n) => UI.grams(n);
  const mad = (n) => new Intl.NumberFormat(UI.fmt.lang === 'ar' ? 'ar-u-nu-latn' : UI.fmt.lang === 'fr' ? 'fr-FR' : 'en-US', { style: 'currency', currency: 'MAD' }).format(n || 0);   // prices are quoted in MAD
  const karatName = (k) => k + 'k';
  const acctName = (a) => Views.acctName(a);
  const goldAccounts = () => D().accounts.filter((a) => a.type === 'gold');
  const fx = () => Core.goldFx(D());
  const readNum = (fd, k) => Number(String(fd.get(k) == null ? '' : fd.get(k)).trim().replace(',', '.'));
  const decOk = (v, n) => Number.isFinite(v) && Math.abs(v * 10 ** n - Math.round(v * 10 ** n)) < 1e-6;

  // ---------------------------------------------------------------- small view pieces
  const plBadge = (pl, pct) => (pl == null ? html`<span class="muted">—</span>` : html`<span class="${pl >= 0 ? 'income' : 'expense'}">${pl >= 0 ? '▲ +' : '▼ '}${money(pl)}${pct != null ? html` (${num(pct, 1)}%)` : ''}</span>`);
  const priceNote = (d) => {
    const age = Core.goldPriceAge(d, TODAY());
    return age ? t('g.priceOn', { date: dateFmt(age.date) }) : t('g.noPrice');
  };
  /** "Gold price not updated since <date>" (only when there is gold and the price is older than 30 days). */
  function staleBanner() {
    const d = D(), st = Core.goldPriceStale(d, TODAY());
    if (st) return html`<div class="banner warn">⏰ ${t('g.stale', { date: dateFmt(st.date) })} <button class="link" data-act="gold-price">${t('g.updatePrice')}</button></div>`;
    if (Core.goldOf(d).items.some((i) => !i.sold) && !Core.goldPriceAge(d, TODAY())) return html`<div class="banner warn">⚠️ ${t('g.noPriceBanner')} <button class="link" data-act="gold-price">${t('g.updatePrice')}</button></div>`;
    return '';
  }
  function legacyBanners() {
    const d = D();
    return html`${Core.legacyGoldAccounts(d).map((a) => html`<div class="banner info">🪙 ${t('g.legacy', { name: acctName(a), v: money(Core.plainBalance(d, a.id)) })}
      <button class="btn primary sm" data-act="add-gold" data-acct="${a.id}">${t('g.enterNow')}</button> <button class="link" data-act="gold-keep-asset" data-id="${a.id}">${t('g.notGold')}</button></div>`)}`;
  }

  // ---------------------------------------------------------------- the Gold page
  function gold() {
    const d = D(), today = TODAY(), g = Core.goldOf(d), T = Core.goldTotals(d, today), entry = Core.priceAt(d, today);
    const hasItems = T.rows.length > 0;
    const zk = Core.goldZakat(d, today);
    const prices = g.prices.slice(-24);
    const moves = g.moves.slice().sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1)).slice(0, 60);
    const accts = goldAccounts();
    return html`
      <div class="page-head"><h1>🪙 ${t('nav.gold')}</h1><div class="head-actions">
        <button class="btn ghost" data-act="gold-price">🏷 ${t('g.updatePrice')}</button>
        ${hasItems ? html`<button class="btn ghost" data-act="sell-gold">💱 ${t('g.sell')}</button><button class="btn ghost" data-act="export-gold">⬇ CSV</button>` : ''}
        <button class="btn primary" data-act="add-gold">＋ ${t('g.add')}</button></div></div>
      ${legacyBanners()}${staleBanner()}
      <div class="card hero gold-hero">
        <div class="stat-label">${t('g.totalValue')}</div><div class="stat-value big">${money(T.value)}</div>
        <div class="gold-kpis">
          <div><span class="muted small">${t('g.totalGrams')}</span><b>${grams(T.grams)}</b></div>
          <div><span class="muted small">${t('g.pureGrams')}</span><b>${grams(T.pure)}</b></div>
          <div><span class="muted small">${t('g.pl')}</span><b>${T.plItems ? plBadge(T.pl, T.cost > 0 ? Core.round2(T.pl / T.cost * 100) : null) : html`<span class="muted">—</span>`}</b></div>
        </div>
        ${Object.keys(T.byKarat).length ? html`<div class="gold-karats">${Object.keys(T.byKarat).sort((a, b) => b - a).map((k) => html`<span class="chip gold-chip">${karatName(k)} · ${grams(T.byKarat[k].grams)} <small class="muted">(${grams(T.byKarat[k].pure)} ${t('g.pureShort')})</small></span>`)}</div>` : ''}
        <div class="muted small">${priceNote(d)}</div>
      </div>

      <div class="grid two">
        <section class="card"><h2>${t('g.prices')} <button class="link" data-act="gold-price">${t('g.updatePrice')}</button></h2>
          ${entry ? html`<p class="muted small">${t('g.mode.' + entry.mode)} · ${dateFmt(entry.date)}</p>
            <table class="tbl compact"><thead><tr><th>${t('g.karat')}</th><th class="r">${t('g.perGram')}</th><th class="r">${t('g.purity')}</th></tr></thead><tbody>
            ${Core.KARATS.map((k) => html`<tr><td><b>${karatName(k)}</b></td><td class="r">${mad(Core.perGram(entry, k))} ${entry.over && entry.over[k] ? html`<span class="tag" title="${t('g.manual')}">✎</span>` : ''}</td><td class="r muted">${num(Core.PURITY[k] * 100, 1)}%</td></tr>`)}</tbody></table>
            ${d.settings.currency !== 'MAD' ? html`<p class="muted small">${t('g.fxNote', { cur: d.settings.currency, rate: num(fx(), 4) })}</p>` : ''}`
          : html`<div class="empty">${t('g.noPrice')}</div>`}
        </section>
        <section class="card"><h2>${t('g.history')}</h2>
          ${prices.length >= 2 ? html`${UI.lineChart([{ name: '24k', color: '#d4a017', values: prices.map((p) => Core.perGram(p, 24)) }, { name: '18k', color: '#f59e0b', values: prices.map((p) => Core.perGram(p, 18)) }], prices.map((p) => dateFmt(p.date, { day: 'numeric', month: 'short' })))}
            <div class="key"><span><i class="dot-gold"></i>24k</span><span><i class="dot-amber"></i>18k</span></div>`
            : html`<div class="empty">${t('g.historyNeed')}</div>`}
          ${prices.length ? html`<details class="gold-hist"><summary>${t('g.priceList')}</summary><ul class="list">${prices.slice().reverse().map((p) => html`<li><div class="grow"><b>${dateFmt(p.date)}</b> <span class="muted small">24k ${mad(p.p24)}${Object.keys(p.over || {}).length ? ' · ' + t('g.manual') : ''}</span></div><button class="icon-btn" data-act="del-gold-price" data-date="${p.date}" title="${t('delete')}">🗑</button></li>`)}</ul></details>` : ''}
        </section>
      </div>

      <section class="card"><h2>${t('g.items')}</h2>
        ${hasItems ? html`<div class="table-wrap"><table class="tbl"><thead><tr><th>${t('f.name')}</th><th>${t('g.karat')}</th><th class="r">${t('g.grams')}</th><th class="r hide-sm">${t('g.pureShort')}</th><th class="r">${t('g.value')}</th><th class="r hide-sm">${t('g.pl')}</th><th></th></tr></thead><tbody>
          ${T.rows.map((r) => html`<tr><td><b>${r.item.name}</b><div class="muted small">${t('g.kind.' + r.item.kind)}${r.item.date ? ' · ' + dateFmt(r.item.date) : ''}${r.item.attachments && r.item.attachments.length ? html` <span class="tag">📎${r.item.attachments.length}</span>` : ''}${r.item.zakat === false ? html` <span class="tag">${t('g.zakatOut')}</span>` : ''}</div></td>
            <td>${karatName(r.item.karat)}</td><td class="r">${grams(r.grams)}</td><td class="r muted hide-sm">${grams(r.pure)}</td>
            <td class="r"><b>${money(r.value)}</b><div class="muted small">${r.priceDate ? dateFmt(r.priceDate, { day: 'numeric', month: 'short' }) : '—'}</div></td>
            <td class="r hide-sm">${plBadge(r.pl, r.plPct)}</td>
            <td class="row-actions"><button class="icon-btn" data-act="sell-gold" data-id="${r.item.id}" title="${t('g.sell')}">💱</button><button class="icon-btn" data-act="edit-gold" data-id="${r.item.id}" title="${t('edit')}">✎</button><button class="icon-btn" data-act="del-gold" data-id="${r.item.id}" title="${t('delete')}">🗑</button></td></tr>`)}
          </tbody></table></div>` : App.ux.empty({ art: 'account', title: t('em.gold.t'), text: t('g.none'), label: t('g.add'), act: 'add-gold', help: 'gold' })}
        ${accts.filter((a) => a.oldValue > 0).map((a) => html`<p class="muted small">${acctName(a)} · ${t('g.oldValue')}: ${money(a.oldValue)}</p>`)}
      </section>

      <section class="card"><h2>🕌 ${t('g.zakat')}</h2>
        <p class="muted small">${t('g.zakatHint')}</p>
        <div class="form-grid">
          <label class="fld"><span>${t('g.nisab')}</span><input type="number" step="0.001" min="1" max="10000" data-gold-nisab value="${d.settings.goldNisab || 85}"></label>
          <div class="fld"><span>${t('g.pureGrams')}</span><b>${grams(zk.pure)}</b></div>
          <div class="fld"><span>${t('g.zakatStatus')}</span><b class="${zk.reached ? 'warn-t' : ''}">${zk.reached ? t('g.nisabYes') : t('g.nisabNo', { n: grams(Core.round3(zk.nisab - zk.pure)) })}</b></div>
          <div class="fld"><span>${t('g.zakatDue')}</span><b>${zk.reached ? money(zk.due) : '—'}</b></div></div>
        ${T.rows.length ? html`<ul class="list">${T.rows.map((r) => html`<li><label class="check grow"><input type="checkbox" data-gold-zakat="${r.item.id}" ${r.item.zakat !== false ? 'checked' : ''}> ${r.item.name} <span class="muted small">${karatName(r.item.karat)} · ${grams(r.pure)} ${t('g.pureShort')}</span></label></li>`)}</ul>` : ''}
        <p class="muted small">⚠ ${t('g.zakatNote')}</p>
      </section>

      <section class="card"><h2>${t('g.moves')} <button class="link" data-act="gold-moves">${t('g.viewTx')}</button></h2>
        ${moves.length ? html`<table class="tbl compact"><tbody>${moves.map((m) => html`<tr><td class="nowrap muted">${dateFmt(m.date)}</td><td>${t('g.mv.' + m.type)}</td><td><b>${m.name}</b> <span class="muted small">${karatName(m.karat)}</span></td>
          <td class="r ${m.grams < 0 ? 'expense' : 'income'}">${m.grams > 0 ? '+' : '−'}${grams(Math.abs(m.grams))}</td><td class="r">${m.money != null ? money(m.money) : ''}${m.realized != null ? html`<div class="small ${m.realized >= 0 ? 'income' : 'expense'}">${t('g.realized')}: ${money(m.realized)}</div>` : ''}</td></tr>`)}</tbody></table>` : html`<div class="empty">${t('g.noMoves')}</div>`}
      </section>`;
  }

  /** Dashboard card: total grams, value, change since the last price update. */
  function dashCard() {
    const d = D(), today = TODAY(), T = Core.goldTotals(d, today);
    if (!T.rows.length) return '';
    const ps = Core.goldOf(d).prices, last = ps.length ? ps[ps.length - 1] : null, prev = ps.length > 1 ? ps[ps.length - 2] : null;
    let delta = null;
    if (last && prev) { const before = Core.goldTotals(d, prev.date).value; delta = Core.round2(T.value - before); }
    return html`${staleBanner()}<section class="card gold-dash"><h2>🪙 ${t('nav.gold')} <button class="link" data-act="nav" data-view="gold">${t('dash.viewAll')}</button></h2>
      <div class="gold-kpis"><div><span class="muted small">${t('g.totalValue')}</span><b class="big-sm">${money(T.value)}</b></div><div><span class="muted small">${t('g.totalGrams')}</span><b>${grams(T.grams)}</b></div>
      <div><span class="muted small">${t('g.sinceUpdate')}</span><b>${delta == null ? '—' : html`<span class="${delta >= 0 ? 'income' : 'expense'}">${delta >= 0 ? '▲ +' : '▼ '}${money(delta)}</span>`}</b></div></div></section>`;
  }
  function acctNote(a) {
    const d = D(); if (a.type !== 'gold') return '';
    if (a.legacy && !Core.goldOf(d).items.some((i) => i.accountId === a.id)) return html`<div class="banner info small">${t('g.legacyShort')} <button class="link" data-act="add-gold" data-acct="${a.id}">${t('g.enterNow')}</button></div>`;
    const T = Core.goldTotals(d, TODAY());
    return html`<div class="muted small">${grams(T.grams)} · <button class="link" data-act="nav" data-view="gold">${t('nav.gold')} →</button></div>`;
  }

  // ---------------------------------------------------------------- reports
  function reportSection() {
    const d = D(); if (!Core.goldOf(d).items.length) return '';
    const R = Core.goldReport(d, TODAY(), 12), labels = R.series.map((x) => UI.monthLabel(x.ym, true));
    return html`<section class="card"><h2>🪙 ${t('g.reportTitle')}</h2>
      ${UI.lineChart([{ name: t('nav.gold'), color: '#d4a017', values: R.series.map((x) => x.value) }], labels)}
      ${R.years.length ? html`<table class="tbl compact"><thead><tr><th>${t('g.year')}</th><th class="r">${t('g.boughtG')}</th><th class="r">${t('g.soldG')}</th><th class="r">${t('g.realized')}</th></tr></thead><tbody>
        ${R.years.map((y) => html`<tr><td>${y.year}</td><td class="r">${grams(y.bought)}</td><td class="r">${grams(y.sold)}</td><td class="r ${y.realized >= 0 ? 'income' : 'expense'}">${money(y.realized)}</td></tr>`)}</tbody></table>
        <p class="muted small">${t('g.realizedTotal')}: <b>${money(R.realized)}</b></p>` : ''}</section>`;
  }

  // ---------------------------------------------------------------- exports
  /** CSV rows (header + items) and an HTML block for the PDF report. Values are the current ones. */
  function csvRows() {
    const d = D(), T = Core.goldTotals(d, TODAY());
    const rows = [[t('nav.gold')], [t('f.name'), t('g.kindL'), t('g.karat'), t('g.grams'), t('g.pureGrams'), t('g.value'), t('g.pl'), t('g.valueDate')]];
    T.rows.forEach((r) => rows.push([r.item.name, t('g.kind.' + r.item.kind), karatName(r.item.karat), r.grams, r.pure, r.value, r.pl == null ? '' : r.pl, r.priceDate || '']));
    rows.push([t('g.total'), '', '', T.grams, T.pure, T.value, T.plItems ? T.pl : '', '']);
    return rows;
  }
  function pdfBlock() {
    const d = D(), T = Core.goldTotals(d, TODAY()); if (!T.rows.length) return html``;
    return html`<h2>${t('nav.gold')}</h2><table><tr><th>${t('f.name')}</th><th>${t('g.karat')}</th><th class="r">${t('g.grams')}</th><th class="r">${t('g.pureGrams')}</th><th class="r">${t('g.value')}</th></tr>
      ${T.rows.map((r) => html`<tr><td>${r.item.name}</td><td>${karatName(r.item.karat)}</td><td class="r">${grams(r.grams)}</td><td class="r">${grams(r.pure)}</td><td class="r">${money(r.value)}</td></tr>`)}
      <tr><td><b>${t('g.total')}</b></td><td></td><td class="r"><b>${grams(T.grams)}</b></td><td class="r"><b>${grams(T.pure)}</b></td><td class="r"><b>${money(T.value)}</b></td></tr></table>`;
  }

  // ---------------------------------------------------------------- forms
  const kindOptions = (sel) => html`${Core.GOLD_KINDS.map((k) => html`<option value="${k}" ${sel === k ? 'selected' : ''}>${t('g.kind.' + k)}</option>`)}`;
  const karatOptions = (sel) => html`${Core.KARATS.map((k) => html`<option value="${k}" ${sel === k ? 'selected' : ''}>${karatName(k)}</option>`)}`;
  const payOptions = () => html`${D().accounts.filter((a) => a.type !== 'gold').map((a) => html`<option value="${a.id}">${acctName(a)}</option>`)}`;

  function openGoldForm(item, preAcct) {
    const d = D(), fld = H().fld, cur = item || { name: '', kind: 'jewelry', karat: 18, grams: '', date: TODAY(), paid: null, making: 0, note: '', zakat: true };
    const legacy = !item && Core.legacyGoldAccounts(d).find((a) => a.id === preAcct);
    let getAtts = () => [];
    openModal2({
      title: item ? t('g.edit') : t('g.add'), submit: t('save'), cancel: t('cancel'),
      body: html`<div class="form-grid">
        ${legacy ? html`<div class="banner info wide">${t('g.legacyForm', { v: money(Core.plainBalance(d, legacy.id)) })}</div>` : ''}
        ${fld(t('f.name'), html`<input name="name" maxlength="60" value="${cur.name}" placeholder="${t('g.namePh')}" autofocus>`, 'wide')}
        ${fld(t('g.kindL'), html`<select name="kind">${kindOptions(cur.kind)}</select>`)}
        ${fld(t('g.karat'), html`<select name="karat">${karatOptions(cur.karat)}</select>`)}
        ${fld(t('g.gramsL'), html`<input name="grams" type="number" step="0.001" min="0.001" max="10000" inputmode="decimal" value="${cur.grams}" placeholder="0.000" class="big-input">`, 'wide')}
        <div class="muted small wide" id="g-prev" aria-live="polite"></div>
        ${item ? '' : fld(t('g.how'), html`<select name="how"><option value="owned">${t('g.how.owned')}</option><option value="buy">${t('g.how.buy')}</option><option value="gift">${t('g.how.gift')}</option></select>`)}
        ${item ? '' : fld(t('g.payFrom'), html`<select name="payFrom">${payOptions()}</select>`, 'only-buy')}
        ${fld(t('g.date'), html`<input name="date" type="date" value="${cur.date || ''}">`)}
        ${fld(t('g.paid'), html`<input name="paid" type="number" step="0.01" min="0" inputmode="decimal" value="${cur.paid == null ? '' : cur.paid}" placeholder="${t('a.optional')}">`)}
        ${fld(t('g.making'), html`<input name="making" type="number" step="0.01" min="0" inputmode="decimal" value="${cur.making || ''}" placeholder="${t('a.optional')}">`)}
        <small class="muted wide">${t('g.makingHint')}</small>
        ${fld(t('f.note'), html`<input name="note" maxlength="120" value="${cur.note || ''}">`, 'wide')}
        <label class="check wide"><input type="checkbox" name="zakat" ${cur.zakat !== false ? 'checked' : ''}> ${t('g.inZakat')}</label>
        ${App.secure.attField(cur.attachments || [])}</div>`,
      onOpen(form) {
        getAtts = App.secure.bindAttachments(form, cur.attachments || []);
        const prev = form.querySelector('#g-prev'), buy = form.querySelector('.only-buy'), how = form.elements.how;
        const upd = () => {
          const g = readNum(new FormData(form), 'grams'), k = Number(form.elements.karat.value), e = Core.priceAt(d, TODAY());
          if (!(g > 0) || !e) { prev.textContent = e ? '' : t('g.noPriceShort'); return; }
          const pg = Core.perGram(e, k);
          prev.textContent = t('g.preview', { v: money(Core.round2(g * pg * fx())), pure: grams(Core.round3(g * Core.purityOf(k))), p: mad(pg) });
        };
        const sync = () => { if (buy) buy.hidden = !how || how.value !== 'buy'; };
        form.addEventListener('input', upd); form.addEventListener('change', () => { sync(); upd(); }); sync(); upd();
      },
      onSubmit(fd) {
        const name = String(fd.get('name') || '').trim(), karat = Number(fd.get('karat')), g = readNum(fd, 'grams');
        const paidRaw = String(fd.get('paid') || '').trim(), makeRaw = String(fd.get('making') || '').trim();
        const paid = paidRaw === '' ? null : readNum(fd, 'paid'), making = makeRaw === '' ? 0 : readNum(fd, 'making'), date = String(fd.get('date') || '');
        if (!name) return H().fail(t('err.name'));
        if (!Core.KARATS.includes(karat)) return H().fail(t('g.errKarat'));
        if (!(g > 0 && g <= Core.GOLD_MAX_GRAMS) || !decOk(g, 3)) return H().fail(t('g.errGrams'));
        if (paid != null && !(paid >= 0 && paid <= 1e9 && decOk(paid, 2))) return H().fail(t('err.amount'));
        if (!(making >= 0 && making <= 1e9 && decOk(making, 2)) || (making > 0 && (paid == null || making > paid))) return H().fail(t('g.errMaking'));
        if (date && !H().validDate(date)) return H().fail(t('err.date'));
        const kind = String(fd.get('kind')), zakat = fd.get('zakat') === 'on', atts = getAtts();
        try {
          if (item) {
            if (g !== item.grams || karat !== item.karat) Core.adjustGold(d, item, { grams: g, karat, date: TODAY() });
            Object.assign(item, { name, kind: Core.GOLD_KINDS.includes(kind) ? kind : item.kind, date: date || item.date, paid, making: paid == null ? 0 : making, note: String(fd.get('note') || '').trim().slice(0, 120), zakat });
            if (atts.length) item.attachments = atts; else delete item.attachments;
          } else {
            const how = String(fd.get('how') || 'owned'), payFrom = how === 'buy' ? String(fd.get('payFrom') || '') : null;
            if (how === 'buy' && !(paid > 0)) return H().fail(t('g.errPaid'));
            Core.addGold(d, { accountId: preAcct || undefined, name, kind, karat, grams: g, date: date || TODAY(), paid, making, note: String(fd.get('note') || '').trim(), zakat, attachments: atts, how, payFrom: payFrom || null });
          }
        } catch (e) { return H().fail(t('g.errGrams')); }
        toast2(t('saved'), 'ok'); H().commit();
      },
    });
  }

  function openSellForm(itemId) {
    const d = D(), fld = H().fld, items = Core.goldTotals(d, TODAY()).rows.map((r) => r.item);
    if (!items.length) return toast2(t('g.none'), 'danger');
    const first = items.find((i) => i.id === itemId) || items[0];
    openModal2({
      title: t('g.sell'), submit: t('g.doSell'), cancel: t('cancel'),
      body: html`<div class="form-grid">
        ${fld(t('g.item'), html`<select name="itemId">${items.map((i) => html`<option value="${i.id}" data-g="${i.grams}" ${i.id === first.id ? 'selected' : ''}>${i.name} · ${karatName(i.karat)} · ${grams(i.grams)}</option>`)}</select>`, 'wide')}
        ${fld(t('g.sellGrams'), html`<input name="grams" type="number" step="0.001" min="0.001" value="${first.grams}">`)}
        ${fld(t('g.salePrice'), html`<input name="price" type="number" step="0.01" min="0" inputmode="decimal" class="big-input" autofocus>`)}
        <div class="muted small wide" id="g-sell-prev" aria-live="polite"></div>
        ${fld(t('g.receive'), html`<select name="to"><option value="">${t('g.noMoney')}</option>${payOptions()}</select>`)}
        ${fld(t('g.date'), html`<input name="date" type="date" value="${TODAY()}">`)}</div>`,
      onOpen(form) {
        const prev = form.querySelector('#g-sell-prev'), sel = form.elements.itemId;
        const upd = () => {
          const it = items.find((i) => i.id === sel.value), g = Number(form.elements.grams.value), p = Number(form.elements.price.value);
          if (!it || !(g > 0)) { prev.textContent = ''; return; }
          const v = Core.itemValue(d, Object.assign({}, it, { grams: g }), TODAY()).value, cost = Core.itemCost(it);
          const part = cost == null ? null : Core.round2(p - cost * g / it.grams);
          prev.textContent = t('g.sellPrev', { v: money(v) }) + (part != null && p > 0 ? ' · ' + t('g.realized') + ': ' + money(part) : '');
        };
        sel.addEventListener('change', () => { const it = items.find((i) => i.id === sel.value); if (it) form.elements.grams.value = it.grams; upd(); });
        form.addEventListener('input', upd); upd();
      },
      onSubmit(fd) {
        const it = items.find((i) => i.id === fd.get("itemId")), g = readNum(fd, 'grams'), price = readNum(fd, 'price'), date = String(fd.get('date') || '');
        if (!it) return H().fail(t('g.none'));
        if (!(g > 0 && g <= it.grams + 1e-9) || !decOk(g, 3)) return H().fail(t('g.errSellGrams', { n: grams(it.grams) }));
        if (!(price > 0 && price <= 1e9 && decOk(price, 2))) return H().fail(t('err.amount'));
        if (!H().validDate(date)) return H().fail(t('err.date'));
        try { Core.sellGold(d, { itemId: it.id, grams: g, price, date, toAccountId: String(fd.get('to') || '') || null }); } catch (e) { return H().fail(t('g.errSellGrams', { n: grams(it.grams) })); }
        toast2(t('saved'), 'ok'); H().commit();
      },
    });
  }

  function openPriceForm() {
    const d = D(), fld = H().fld, e = Core.priceAt(d, TODAY()), cur = e || { date: TODAY(), p24: '', over: {}, mode: 'buy' };
    openModal2({
      title: t('g.updatePrice'), submit: t('save'), cancel: t('cancel'), wide: true,
      body: html`<p class="muted small">${t('g.priceHelp')}</p><div class="form-grid">
        ${fld(t('g.price24'), html`<input name="p24" type="number" step="0.01" min="0" inputmode="decimal" class="big-input" value="${cur.p24}" autofocus placeholder="950.00">`)}
        ${fld(t('f.date'), html`<input name="date" type="date" value="${TODAY()}">`)}
        ${fld(t('g.priceType'), html`<select name="mode"><option value="buy" ${cur.mode === 'buy' ? 'selected' : ''}>${t('g.mode.buy')}</option><option value="sell" ${cur.mode === 'sell' ? 'selected' : ''}>${t('g.mode.sell')}</option></select>`, 'wide')}
        ${d.settings.currency !== 'MAD' ? fld(t('g.fx', { cur: d.settings.currency }), html`<input name="fx" type="number" step="0.000001" min="0.000001" value="${fx()}">`, 'wide') : ''}
        <div class="wide"><b>${t('g.override')}</b><div class="muted small">${t('g.overrideHint')}</div></div>
        ${Core.KARATS.filter((k) => k !== 24).map((k) => fld(karatName(k) + ' (' + num(Core.PURITY[k] * 100, 1) + '%)', html`<input name="o${k}" data-k="${k}" type="number" step="0.01" min="0" inputmode="decimal" value="${cur.over && cur.over[k] ? cur.over[k] : ''}">`))}</div>`,
      onOpen(form) {
        const upd = () => { const p = Number(form.elements.p24.value); form.querySelectorAll('[data-k]').forEach((i) => { i.placeholder = p > 0 ? Core.round2(p * Core.PURITY[i.dataset.k]).toFixed(2) : ''; }); };
        form.addEventListener('input', upd); upd();
      },
      onSubmit(fd) {
        const p24 = readNum(fd, 'p24'), date = String(fd.get('date') || ''), over = {};
        if (!(p24 > 0 && p24 <= 1e7 && decOk(p24, 2))) return H().fail(t('g.errPrice'));
        if (!H().validDate(date)) return H().fail(t('err.date'));
        for (const k of Core.KARATS.filter((x) => x !== 24)) {
          const raw = String(fd.get('o' + k) || '').trim(); if (raw === '') continue;
          const v = Number(raw.replace(',', '.')); if (!(v > 0 && v <= 1e7 && decOk(v, 2))) return H().fail(t('g.errPrice')); over[k] = v;
        }
        if (d.settings.currency !== 'MAD') { const r = readNum(fd, 'fx'); if (!(r > 0 && r <= 1e6 && decOk(r, 6))) return H().fail(t('g.errFx')); d.settings.goldFx = r; }
        Core.setGoldPrice(d, { date, p24, over, mode: String(fd.get('mode')) === 'sell' ? 'sell' : 'buy' });
        toast2(t('saved'), 'ok'); H().commit();
      },
    });
  }

  // small wrappers so this file does not depend on how app.js names its helpers
  const openModal2 = (o) => UI.openModal(o), toast2 = (m, k) => UI.toast(m, k);

  // ---------------------------------------------------------------- actions
  const A = {
    'add-gold': (el) => openGoldForm(null, el.dataset.acct || null),
    'edit-gold': (el) => openGoldForm(Core.goldOf(D()).items.find((i) => i.id === el.dataset.id)),
    'sell-gold': (el) => openSellForm(el.dataset ? el.dataset.id : null),
    'del-gold': async (el) => {
      const it = Core.goldOf(D()).items.find((i) => i.id === el.dataset.id); if (!it) return;
      if (!(await UI.confirmBox(t('g.confirmDel', { n: it.name }), t('delete'), t('cancel'), true))) return;
      Core.deleteGold(D(), it.id); H().commit();
    },
    'gold-price': openPriceForm,
    'del-gold-price': async (el) => {
      if (!(await UI.confirmBox(t('g.confirmDelPrice', { date: dateFmt(el.dataset.date) }), t('delete'), t('cancel'), true))) return;
      const g = Core.goldOf(D()); g.prices = g.prices.filter((p) => p.date !== el.dataset.date); H().commit();
    },
    'gold-keep-asset': async (el) => {
      const a = D().accounts.find((x) => x.id === el.dataset.id); if (!a) return;
      if (!(await UI.confirmBox(t('g.confirmKeep', { n: acctName(a) }), t('yes'), t('cancel'), false))) return;
      a.type = 'asset'; delete a.legacy; H().commit();
    },
    'gold-moves': () => { S.filters = { q: '', type: 'gold', cat: '', acct: '', from: '', to: '', min: '', max: '' }; App.h.go('transactions'); },
    'export-gold': () => App.exportGoldCsv && App.exportGoldCsv(),
  };
  Object.assign(App.ACT, A);

  document.addEventListener('change', (e) => {
    const el = e.target, d = S.data; if (!d || S.locked) return;
    if (el.dataset && el.dataset.goldNisab !== undefined) {
      const v = Number(el.value);
      if (v >= 1 && v <= 10000 && decOk(v, 3)) { d.settings.goldNisab = v; H().commit(); } else { toast2(t('err.amount'), 'danger'); el.value = d.settings.goldNisab || 85; }
    } else if (el.dataset && el.dataset.goldZakat) {
      const it = Core.goldOf(d).items.find((i) => i.id === el.dataset.goldZakat); if (it) { it.zakat = el.checked; H().commit(); }
    }
  });

  App.gold = root.Gold = { gold, dashCard, acctNote, reportSection, csvRows, pdfBlock, staleBanner, legacyBanners };
  Views.gold = gold; Views.goldDash = dashCard; Views.goldAcctNote = acctNote; Views.goldReport = reportSection;
})(window);
