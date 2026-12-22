/**
 * MyMoney controller: state, navigation, forms, import/export, lock screen, reminders.
 * Rendering lives in views.js; data logic in core.js. Events use delegation on [data-act].
 */
(function (root) {
  'use strict';
  const { html, raw, $, $$, money, toast, openModal, confirmBox, dateFmt } = UI;
  const V = () => Views;

  const S = {
    data: null, view: 'dashboard', dataPath: '', locked: false, lastAccount: null, lastCat: {},
    filters: { q: '', type: '', cat: '', acct: '', from: '', to: '', min: '', max: '' }, txLimit: 200,
    budgetYm: '', rep: { mode: 'month', ym: '', year: 0 },
  };
  const App = (root.App = Object.assign(root.App || {}, { S }));
  const NAV = [['dashboard', '📊'], ['transactions', '🧾'], ['invoices', '📎'], ['accounts', '🏦'], ['gold', '🪙'], ['budget', '🧮'], ['goals', '🎯'], ['debts', '🤝'], ['reports', '📈'], ['settings', '⚙️']];

  // ======================================================================
  // persistence & rendering
  // ======================================================================
  const errText = (er) => {
    const k = 'e.' + (er && er.code), m = t(k);
    if (m === k) return (er && er.message) || t('e.INTERNAL');
    return er.code === 'INVALID_INPUT' && er.message ? m + ' (' + er.message + ')' : m;
  };
  /** Call the main process. Throws an Error (with .code / .info) when it answers {ok:false,error}; a cancelled dialog is {ok:false,canceled:true}. */
  async function ipc(promise) {
    const r = await promise;
    if (r && r.ok === false && r.error) { const e = new Error(errText(r.error)); e.code = r.error.code; e.info = r.error; throw e; }
    return r;
  }
  let saving = Promise.resolve();
  /** Saves are queued so two quick edits can never write out of order. The main process validates everything it receives. */
  function persist() {
    if (!S.data || S.locked) return saving;
    saving = saving.then(async () => {
      if (!S.data || S.locked) return;
      try { await ipc(window.api.saveData(S.data)); }
      catch (e) {
        if (e.code === 'LOCKED') return;
        toast(t('err.save', { e: e.message }), 'danger');
        if (e.code === 'INVALID_INPUT') { try { await reload(); } catch (_) { /* ignore */ } }   // UI and disk disagree: reload what is on disk
      }
    });
    return saving;
  }
  /** Save + redraw. Call after every data change. */
  function commit() { if (App.undo) App.undo.record(); persist(); render(); }
  async function reload() { const r = await ipc(window.api.getData()); if (r.data) { S.data = Core.normalize(r.data); if (App.undo) App.undo.reset(); applySettings(); render(); } }

  /** Language / theme are remembered outside the data file so the lock screen can use them before anything is decrypted. */
  function applyUiPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem('mm-ui') || '{}');
      if (['en', 'fr', 'ar'].includes(p.lang)) { I18n.setLang(p.lang); UI.fmt.lang = p.lang; document.documentElement.lang = p.lang; document.documentElement.dir = p.lang === 'ar' ? 'rtl' : 'ltr'; }
      if (['light', 'dark'].includes(p.theme)) document.documentElement.dataset.theme = p.theme;
    } catch (_) { /* ignore */ }
  }
  function applySettings() {
    const s = S.data.settings;
    UI.fmt.lang = s.lang; UI.fmt.currency = s.currency; I18n.setLang(s.lang);
    document.documentElement.lang = s.lang;
    document.documentElement.dir = s.lang === 'ar' ? 'rtl' : 'ltr';
    document.documentElement.dataset.theme = s.theme;
    try { localStorage.setItem('mm-ui', JSON.stringify({ lang: s.lang, theme: s.theme })); } catch (_) { /* ignore */ }
    if (S.auth && S.auth.lang !== s.lang && !S.locked) { S.auth.lang = s.lang; window.api.setSecurity({ lang: s.lang }); }   // alerts/emails use the app language
  }

  function renderChrome() {
    $('#nav').innerHTML = html`${NAV.map(([k, ic]) => html`<button class="nav-item ${S.view === k ? 'on' : ''}" data-act="nav" data-view="${k}"><span class="nav-ic">${ic}</span><span>${t('nav.' + k)}</span></button>`)}`.s;
    $('#add-label').textContent = t('add');
    $('#add-hint').textContent = 'Ctrl+N';
    $('#fab').setAttribute('aria-label', t('tx.new'));
    const hb = $('#help-btn'); if (hb) { hb.setAttribute('aria-label', t('hp.pageHelp')); hb.title = t('hp.pageHelp') + ' (F1)'; }
    const sk = $('#skip-link'); if (sk) sk.textContent = t('a11y.skip');
    const bb = $('#bell-btn'); if (bb && !bb.getAttribute('aria-label')) bb.setAttribute('aria-label', t('n.bell'));
    const lockBtn = $('#lock-btn'); lockBtn.hidden = false; lockBtn.textContent = '🔒 ' + t('set.lockNow') + ' (Ctrl+L)';
    const outBtn = $('#logout-btn'); outBtn.textContent = '↩ ' + t('a.logout');
    const eye = $('#eye-btn'); eye.textContent = (S.hide ? '🙈 ' : '👁 ') + t(S.hide ? 'priv.show' : 'priv.hide'); eye.setAttribute('aria-pressed', String(!!S.hide));
  }

  function render() {
    if (!S.data || S.locked) return;
    const main = $('#view'), top = main.scrollTop;
    main.innerHTML = Views[S.view]().s;
    main.scrollTop = top;
    renderChrome();
    if (App.tour) App.tour.after(S.view);
  }
  function go(view) {
    S.view = view; $('#view').scrollTop = 0; render();                      // draw at once, then refresh the security status and redraw
    if (view === 'settings' && App.secure) App.secure.refresh().then(() => { if (S.view === 'settings') render(); }).catch(() => {});
  }

  // ======================================================================
  // small helpers
  // ======================================================================
  const fld = (label, inner, cls) => html`<label class="fld ${cls || ''}"><span>${label}</span>${inner}</label>`;
  const catOptions = (kind, sel) => html`${S.data.categories.filter((c) => c.kind === kind).map((c) => html`<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${c.icon} ${Views.catName(c)}</option>`)}`;
  const acctOptions = (sel, exclude) => html`${S.data.accounts.filter((a) => a.id !== exclude && a.type !== 'gold').map((a) => html`<option value="${a.id}" ${a.id === sel ? 'selected' : ''}>${Views.acctName(a)}</option>`)}`;
  const defaultAccount = () => (S.data.accounts.find((a) => a.id === S.lastAccount) || S.data.accounts.find((a) => !Core.isInvestment(a)) || S.data.accounts[0] || {}).id;
  const incomeCat = (key) => (S.data.categories.find((c) => c.id === 'c_' + key) || S.data.categories.find((c) => c.kind === 'income') || {}).id;
  const expenseCat = (key) => (S.data.categories.find((c) => c.id === 'c_' + key) || S.data.categories.find((c) => c.kind === 'expense') || {}).id;
  /** Amount from a form: NaN when not a number or beyond the allowed maximum (1 billion). Callers treat NaN as invalid. */
  const getAmount = (fd, name) => { const v = Number(String(fd.get(name) || '').replace(',', '.')); return Math.abs(v) > 1e9 ? NaN : Core.round2(v); };
  const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && Core.fmtDate(Core.parseDate(s)) === s;
  const csvOpts = () => (S.data.settings.lang === 'fr' ? { delim: ';', decimalComma: true } : {});
  const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  const fail = (msg) => { toast(msg, 'danger'); return false; };
  const byId = (arr, id) => arr.find((x) => x.id === id);

  // ======================================================================
  // transaction form (the "2 second" add)
  // ======================================================================
  App.openTxForm = (a, b) => openTxForm(a, b);
  function openTxForm(tx, preset) {
    const d = S.data;
    if (!d.accounts.length) { toast(t('err.noAccount'), 'danger'); return openAccountForm(); }
    let getAtts = () => [];
    const cur = tx || Object.assign({ type: 'expense', amount: '', date: Core.today(), accountId: defaultAccount(), toAccountId: '', categoryId: '', note: '', method: 'bank' }, preset || {});
    openModal({
      title: tx ? t('tx.edit') : t('tx.new'), submit: t('save'), cancel: t('cancel'),
      body: html`${tx ? '' : html`<div class="quick-scan"><button type="button" class="link" data-act="inv-scan-close">🧾 ${t('inv.scan')}</button></div>`}${App.mods && App.mods.tplBar ? App.mods.tplBar(!!tx) : ''}<div class="seg full">${['expense', 'income', 'transfer'].map((k) => html`<label class="seg-${k}"><input type="radio" name="type" value="${k}" ${cur.type === k ? 'checked' : ''}><span>${t('tx.' + k)}</span></label>`)}</div>
        <div class="form-grid">
          ${fld(t('f.amount'), html`<input name="amount" type="number" step="0.01" min="0" inputmode="decimal" autofocus value="${cur.amount}" placeholder="0.00" class="big-input">`, 'wide')}
          ${fld(t('f.date'), html`<input name="date" type="date" value="${cur.date}">`)}
          ${fld(t('f.category'), html`<select name="categoryId"></select>`, 'only-cat')}
          ${fld(t('f.account'), html`<select name="accountId">${acctOptions(cur.accountId)}</select>`)}
          ${fld(t('f.toAccount'), html`<select name="toAccountId">${acctOptions(cur.toAccountId || (d.accounts.find((a) => a.id !== cur.accountId) || {}).id)}</select>`, 'only-to')}
          ${fld(t('f.method'), html`<select name="method">${['cash', 'card', 'bank'].map((m) => html`<option value="${m}" ${cur.method === m ? 'selected' : ''}>${t('method.' + m)}</option>`)}</select>`, 'only-method')}
          ${fld(t('f.note'), html`<input name="note" maxlength="120" value="${cur.note || ''}" placeholder="${t('f.notePh')}">`, 'wide')}
          ${App.mods && App.mods.txExtras ? App.mods.txExtras(cur, !!tx) : ''}
          ${tx ? '' : html`<label class="check wide only-rep"><input type="checkbox" name="repeat"> ${t('tx.repeat')}</label>`}
          ${App.secure.attField(cur.attachments || [])}
        </div>`,
      onOpen(form) {
        getAtts = App.secure.bindAttachments(form, cur.attachments || []);
        if (App.mods && App.mods.txOpen) App.mods.txOpen(form, cur, !!tx);
        const sync = () => {
          const type = form.elements.type.value, sel = form.elements.categoryId;
          form.classList.toggle('is-transfer', type === 'transfer');
          if (type !== 'transfer') {
            const keep = sel.value && (byId(d.categories, sel.value) || {}).kind === type ? sel.value : (cur.categoryId && (byId(d.categories, cur.categoryId) || {}).kind === type ? cur.categoryId : S.lastCat[type]);
            sel.innerHTML = catOptions(type, keep).s;
          }
        };
        form.addEventListener('change', (e) => { if (e.target.name === 'type') sync(); });
        sync();
      },
      onSubmit(fd) {
        const type = fd.get('type'), amount = getAmount(fd, 'amount'), date = fd.get('date');
        if (!(amount > 0) || !isFinite(amount)) return fail(t('err.amount'));
        if (!validDate(date)) return fail(t('err.date'));
        const rec = { type, amount, date, accountId: fd.get('accountId'), note: String(fd.get('note') || '').trim(), method: fd.get('method') };
        if (!byId(d.accounts, rec.accountId)) return fail(t('err.account'));
        if (type === 'transfer') {
          rec.toAccountId = fd.get('toAccountId'); rec.categoryId = null; rec.method = 'bank';
          if (rec.toAccountId === rec.accountId || !byId(d.accounts, rec.toAccountId)) return fail(t('err.sameAccount'));
        } else {
          rec.categoryId = fd.get('categoryId'); rec.toAccountId = undefined;
          if (!byId(d.categories, rec.categoryId)) return fail(t('err.category'));
          S.lastCat[type] = rec.categoryId;
        }
        S.lastAccount = rec.accountId;
        const ym = Core.ymOf(date), before = type === 'expense' ? Core.budgetStatus(d, ym).find((b) => b.categoryId === rec.categoryId) : null;
        const atts = getAtts().slice(0, 5);
        let savedTx = tx;
        if (tx) { Object.assign(tx, rec); if (atts.length) tx.attachments = atts; else delete tx.attachments; }
        else {
          const nt = Object.assign({ id: Core.uid(), ts: Date.now() }, rec);
          if (atts.length) nt.attachments = atts;
          if (fd.get('repeat') && type !== 'transfer') {
            const r = { id: Core.uid(), type, amount, categoryId: rec.categoryId, accountId: rec.accountId, note: rec.note, method: rec.method, day: Number(date.slice(8)), start: date, end: '', lastGenerated: ym };
            d.recurring.push(r); nt.recurringId = r.id;
          }
          d.transactions.push(nt); savedTx = nt;
        }
        if (App.mods && App.mods.txSubmit) App.mods.txSubmit(fd, savedTx);
        if (App.mods && App.mods.txVoice) App.mods.txVoice(savedTx);
        toast(t('saved'), 'ok');
        // budget warnings at 80% / 100%
        const after = type === 'expense' ? Core.budgetStatus(d, ym).find((b) => b.categoryId === rec.categoryId) : null;
        if (after && after.level !== 'ok' && (!before || before.level !== after.level)) {
          toast(t(after.level === 'over' ? 'budget.over' : 'budget.warn', { cat: Views.catName(byId(d.categories, rec.categoryId)), pct: UI.num(after.pct) }), after.level === 'over' ? 'danger' : 'warn');
        }
        commit();
      },
    });
  }

  function openTransferForm() {
    const d = S.data;
    if (d.accounts.length < 2) return toast(t('err.needTwo'), 'danger');
    openModal({
      title: t('acct.transfer'), submit: t('acct.doTransfer'), cancel: t('cancel'),
      body: html`<div class="form-grid">
        ${fld(t('f.from'), html`<select name="from">${acctOptions(defaultAccount())}</select>`)}
        ${fld(t('f.toAccount'), html`<select name="to">${acctOptions((d.accounts.find((a) => a.id !== defaultAccount()) || {}).id)}</select>`)}
        ${fld(t('f.amount'), html`<input name="amount" type="number" step="0.01" min="0" autofocus class="big-input">`)}
        ${fld(t('f.date'), html`<input name="date" type="date" value="${Core.today()}">`)}
        ${fld(t('f.note'), html`<input name="note" maxlength="120">`, 'wide')}</div>`,
      onSubmit(fd) {
        const amount = getAmount(fd, 'amount');
        if (!(amount > 0)) return fail(t('err.amount'));
        if (!validDate(fd.get('date'))) return fail(t('err.date'));
        if (fd.get('from') === fd.get('to')) return fail(t('err.sameAccount'));
        d.transactions.push({ id: Core.uid(), ts: Date.now(), type: 'transfer', amount, date: fd.get('date'), accountId: fd.get('from'), toAccountId: fd.get('to'), categoryId: null, note: String(fd.get('note') || '').trim(), method: 'bank' });
        toast(t('saved'), 'ok'); commit();
      },
    });
  }

  // ======================================================================
  // accounts
  // ======================================================================
  function openAccountForm(a) {
    const d = S.data;
    openModal({
      title: a ? t('acct.edit') : t('acct.add'), submit: t('save'), cancel: t('cancel'),
      body: html`<div class="form-grid">
        ${fld(t('f.name'), html`<input name="name" maxlength="40" value="${a ? Views.acctName(a) : ''}" autofocus>`, 'wide')}
        ${fld(t('f.type'), html`<select name="type">${Core.ACCOUNT_TYPES.map((k) => html`<option value="${k}" ${a && a.type === k ? 'selected' : ''}>${t('acct.' + k + 'T')}</option>`)}</select>`)}
        ${a && a.type === 'gold' ? '' : fld(t('acct.opening'), html`<input name="opening" type="number" step="0.01" value="${a ? a.opening : 0}">`, 'only-open')}
        ${fld(t('f.color'), html`<input name="color" type="color" value="${a ? a.color : '#2563eb'}">`)}
        ${fld(t('acct.min'), html`<input name="minBalance" type="number" step="0.01" min="0" value="${a && a.minBalance ? a.minBalance : ''}" placeholder="${t('acct.minPh')}">`, 'wide')}</div>`,
      onSubmit(fd) {
        const name = String(fd.get('name') || '').trim(), isGold = fd.get('type') === 'gold', opening = isGold ? 0 : getAmount(fd, 'opening'), color = fd.get('color');
        if (!name) return fail(t('err.name'));
        if (!isFinite(opening)) return fail(t('err.amount'));
        const rec = { name, type: fd.get('type'), opening, color: COLOR_RE.test(color) ? color : '#2563eb' };
        const mb = getAmount(fd, 'minBalance'); if (fd.get('minBalance') && isFinite(mb) && mb > 0 && !isGold) rec.minBalance = mb;
        if (a) { Object.assign(a, rec); if (!rec.minBalance) delete a.minBalance; } else d.accounts.push(Object.assign({ id: Core.uid() }, rec));
        toast(t('saved'), 'ok'); commit();
      },
    });
  }
  async function deleteAccount(a) {
    const d = S.data;
    if (d.transactions.some((x) => x.accountId === a.id || x.toAccountId === a.id) || d.recurring.some((r) => r.accountId === a.id) || (d.gold && d.gold.items.some((i) => i.accountId === a.id))) return toast(t('err.accountUsed'), 'danger');
    if (!(await confirmBox(t('confirm.delAccount', { n: Views.acctName(a) }), t('delete'), t('cancel'), true))) return;
    d.accounts = d.accounts.filter((x) => x.id !== a.id); commit();
  }

  // ======================================================================
  // goals & debts
  // ======================================================================
  function openGoalForm(g) {
    openModal({
      title: g ? t('goal.edit') : t('goal.add'), submit: t('save'), cancel: t('cancel'),
      body: html`<div class="form-grid">
        ${fld(t('f.name'), html`<input name="name" maxlength="60" value="${g ? g.name : ''}" placeholder="${t('goal.ph')}" autofocus>`, 'wide')}
        ${fld(t('goal.target'), html`<input name="target" type="number" step="0.01" min="0" value="${g ? g.target : ''}">`)}
        ${fld(t('goal.saved'), html`<input name="saved" type="number" step="0.01" min="0" value="${g ? g.saved : 0}">`)}
        ${fld(t('goal.deadline'), html`<input name="deadline" type="date" value="${g ? g.deadline : ''}">`, 'wide')}</div>`,
      onSubmit(fd) {
        const name = String(fd.get('name') || '').trim(), target = getAmount(fd, 'target'), saved = getAmount(fd, 'saved'), deadline = fd.get('deadline') || '';
        if (!name) return fail(t('err.name'));
        if (!(target > 0)) return fail(t('err.amount'));
        if (!(saved >= 0)) return fail(t('err.amount'));
        if (deadline && !validDate(deadline)) return fail(t('err.date'));
        const rec = { name, target, saved, deadline };
        if (g) Object.assign(g, rec); else S.data.goals.push(Object.assign({ id: Core.uid() }, rec));
        toast(t('saved'), 'ok'); commit();
      },
    });
  }
  function openFundForm(g) {
    openModal({
      title: t('goal.addFunds') + ' · ' + g.name, submit: t('save'), cancel: t('cancel'),
      body: html`<div class="form-grid">${fld(t('f.amount'), html`<input name="amount" type="number" step="0.01" autofocus class="big-input">`, 'wide')}<p class="muted small wide">${t('goal.fundHint')}</p></div>`,
      onSubmit(fd) {
        const a = getAmount(fd, 'amount');
        if (!a || !isFinite(a)) return fail(t('err.amount'));
        g.saved = Math.max(0, Core.round2(g.saved + a));
        if (g.saved >= g.target) toast('🎉 ' + t('goal.reached', { n: g.name }), 'ok'); else toast(t('saved'), 'ok');
        commit();
      },
    });
  }
  function openDebtForm(x) {
    openModal({
      title: x ? t('debt.edit') : t('debt.add'), submit: t('save'), cancel: t('cancel'),
      body: html`<div class="seg full">${['owe', 'owed'].map((k) => html`<label><input type="radio" name="direction" value="${k}" ${(x ? x.direction : 'owe') === k ? 'checked' : ''}><span>${t(k === 'owe' ? 'debt.iOwe' : 'debt.theyOwe')}</span></label>`)}</div>
        <div class="form-grid">
        ${fld(t('debt.person'), html`<input name="person" maxlength="60" value="${x ? x.person : ''}" autofocus>`, 'wide')}
        ${fld(t('f.amount'), html`<input name="amount" type="number" step="0.01" min="0" value="${x ? x.amount : ''}">`)}
        ${fld(t('debt.paid'), html`<input name="paid" type="number" step="0.01" min="0" value="${x ? x.paid : 0}">`)}
        ${fld(t('debt.due'), html`<input name="due" type="date" value="${x ? x.due : ''}">`)}
        ${fld(t('f.note'), html`<input name="note" maxlength="120" value="${x ? x.note || '' : ''}">`)}</div>`,
      onSubmit(fd) {
        const person = String(fd.get('person') || '').trim(), amount = getAmount(fd, 'amount'), paid = getAmount(fd, 'paid'), due = fd.get('due') || '';
        if (!person) return fail(t('err.name'));
        if (!(amount > 0) || !(paid >= 0)) return fail(t('err.amount'));
        if (paid > amount) return fail(t('err.paidMore'));
        if (due && !validDate(due)) return fail(t('err.date'));
        const rec = { direction: fd.get('direction'), person, amount, paid, due, note: String(fd.get('note') || '').trim() };
        if (x) Object.assign(x, rec); else S.data.debts.push(Object.assign({ id: Core.uid() }, rec));
        toast(t('saved'), 'ok'); commit();
      },
    });
  }
  function openDebtPayForm(x) {
    const left = Core.round2(x.amount - x.paid), d = S.data;
    openModal({
      title: (x.direction === 'owe' ? t('debt.pay') : t('debt.receive')) + ' · ' + x.person, submit: t('save'), cancel: t('cancel'),
      body: html`<div class="form-grid">
        ${fld(t('f.amount'), html`<input name="amount" type="number" step="0.01" min="0" value="${left}" autofocus class="big-input">`)}
        ${fld(t('f.date'), html`<input name="date" type="date" value="${Core.today()}">`)}
        ${fld(t('debt.record'), html`<select name="accountId"><option value="">${t('debt.dontRecord')}</option>${acctOptions(defaultAccount())}</select>`, 'wide')}</div>`,
      onSubmit(fd) {
        const a = getAmount(fd, 'amount');
        if (!(a > 0) || a > left + 0.001) return fail(t('err.amount'));
        if (!validDate(fd.get('date'))) return fail(t('err.date'));
        x.paid = Core.round2(x.paid + a);
        const acc = fd.get('accountId');
        if (acc && byId(d.accounts, acc)) {   // optionally reflect the payment in an account
          d.transactions.push({ id: Core.uid(), ts: Date.now(), type: x.direction === 'owe' ? 'expense' : 'income', amount: a, date: fd.get('date'), accountId: acc,
            categoryId: x.direction === 'owe' ? expenseCat('debt') : incomeCat('other_income'), note: x.person, method: 'bank' });
        }
        toast(t('saved'), 'ok'); commit();
      },
    });
  }

  // ======================================================================
  // salary, recurring, categories
  // ======================================================================
  function openSalaryForm() {
    const d = S.data, sal = Core.getSalary(d), first = Core.today().slice(0, 8) + '01';
    openModal({
      title: t('set.salary'), submit: t('save'), cancel: t('cancel'),
      body: html`<div class="form-grid">
        ${fld(t('sal.amount'), html`<input name="amount" type="number" step="0.01" min="0" value="${sal ? sal.amount : ''}" autofocus class="big-input">`, 'wide')}
        ${fld(t('sal.day'), html`<input name="day" type="number" min="1" max="31" value="${sal ? sal.day : d.settings.payday}">`)}
        ${fld(t('sal.employer'), html`<input name="employer" maxlength="60" value="${sal ? sal.employer || '' : ''}">`)}
        ${fld(t('f.account'), html`<select name="accountId">${acctOptions(sal ? sal.accountId : (d.accounts.find((a) => a.type === 'bank') || d.accounts[0] || {}).id)}</select>`)}
        ${fld(t('sal.manual'), html`<label class="chk"><input type="checkbox" name="manual" ${sal && sal.manual ? 'checked' : ''}> ${t('rec.manualHint')}</label>`, 'wide')}
        ${sal ? '' : fld(t('sal.start'), html`<input name="start" type="date" value="${first}">`)}
        <p class="muted small wide">${t('sal.hint')}</p></div>`,
      onSubmit(fd) {
        const amount = getAmount(fd, 'amount'), day = Math.round(Number(fd.get('day')));
        if (!(amount > 0)) return fail(t('err.amount'));
        if (!(day >= 1 && day <= 31)) return fail(t('err.day'));
        if (!byId(d.accounts, fd.get('accountId'))) return fail(t('err.account'));
        const rec = { amount, day, employer: String(fd.get('employer') || '').trim(), accountId: fd.get('accountId') };
        if (fd.get('manual')) rec.manual = true;
        if (sal) { Object.assign(sal, rec); if (!fd.get('manual')) delete sal.manual; }
        else {
          const start = fd.get('start') || first;
          if (!validDate(start)) return fail(t('err.date'));
          d.recurring.push(Object.assign({ id: Core.uid(), type: 'income', categoryId: incomeCat('salary'), note: t('cat.salary'), method: 'bank', start, end: '', lastGenerated: null, isSalary: true }, rec));
        }
        d.settings.payday = day;
        Core.generateRecurring(d, Core.today());
        toast(t('saved'), 'ok'); commit();
      },
    });
  }

  function openRecurringForm(r) {
    const d = S.data, cur = r || { type: 'expense', amount: '', categoryId: '', accountId: defaultAccount(), note: '', method: 'bank', day: new Date().getDate(), start: Core.today(), end: '' };
    openModal({
      title: r ? t('rec.edit') : t('rec.add'), submit: t('save'), cancel: t('cancel'),
      body: html`<div class="seg full">${['expense', 'income'].map((k) => html`<label class="seg-${k}"><input type="radio" name="type" value="${k}" ${cur.type === k ? 'checked' : ''}><span>${t(k)}</span></label>`)}</div>
        <div class="form-grid">
        ${fld(t('f.amount'), html`<input name="amount" type="number" step="0.01" min="0" value="${cur.amount}" autofocus>`)}
        ${fld(t('f.category'), html`<select name="categoryId"></select>`)}
        ${fld(t('f.note'), html`<input name="note" maxlength="80" value="${cur.note || ''}" placeholder="${t('rec.notePh')}">`, 'wide')}
        ${fld(t('f.account'), html`<select name="accountId">${acctOptions(cur.accountId)}</select>`)}
        ${fld(t('f.method'), html`<select name="method">${['cash', 'card', 'bank'].map((m) => html`<option value="${m}" ${cur.method === m ? 'selected' : ''}>${t('method.' + m)}</option>`)}</select>`)}
        ${fld(t('rec.dayOfMonth'), html`<input name="day" type="number" min="1" max="31" value="${cur.day}">`)}
        ${fld(t('rec.start'), html`<input name="start" type="date" value="${cur.start}">`)}
        ${fld(t('rec.end'), html`<input name="end" type="date" value="${cur.end || ''}">`, 'wide')}
        ${fld(t('rec.manual'), html`<label class="chk"><input type="checkbox" name="manual" ${cur.manual ? 'checked' : ''}> ${t('rec.manualHint')}</label>`, 'wide')}</div>`,
      onOpen(form) {
        const sync = () => { const type = form.elements.type.value, sel = form.elements.categoryId; const keep = (byId(d.categories, sel.value) || {}).kind === type ? sel.value : cur.categoryId; sel.innerHTML = catOptions(type, keep).s; };
        form.addEventListener('change', (e) => { if (e.target.name === 'type') sync(); }); sync();
      },
      onSubmit(fd) {
        const amount = getAmount(fd, 'amount'), day = Math.round(Number(fd.get('day'))), start = fd.get('start'), end = fd.get('end') || '';
        if (!(amount > 0)) return fail(t('err.amount'));
        if (!(day >= 1 && day <= 31)) return fail(t('err.day'));
        if (!validDate(start) || (end && !validDate(end))) return fail(t('err.date'));
        if (end && end < start) return fail(t('err.endBefore'));
        const rec = { type: fd.get('type'), amount, day, start, end, categoryId: fd.get('categoryId'), accountId: fd.get('accountId'), method: fd.get('method'), note: String(fd.get('note') || '').trim() };
        if (!byId(d.accounts, rec.accountId) || !byId(d.categories, rec.categoryId)) return fail(t('err.category'));
        if (fd.get('manual')) rec.manual = true;
        if (r) {
          if (!rec.manual) delete r.manual;
          // if the start moved to a later month, don't re-post months before it; earlier start stays caught up from lastGenerated
          Object.assign(r, rec);
          if (r.lastGenerated && r.lastGenerated < Core.ymOf(start)) r.lastGenerated = Core.addMonths(Core.ymOf(start), -1);
        } else d.recurring.push(Object.assign({ id: Core.uid(), lastGenerated: rec.manual ? Core.addMonths(Core.today().slice(0, 7), -1) : null }, rec));
        Core.generateRecurring(d, Core.today());
        toast(t('saved'), 'ok'); commit();
      },
    });
  }

  const EMOJI = ['🏠', '🍽️', '🚗', '💡', '🩺', '👪', '🛍️', '🎬', '🎓', '💳', '📦', '✈️', '🐾', '🎁', '☕', '📱', '🏋️', '👶', '🔧', '💼', '💻', '💰', '🕌', '⚽'];
  function openCategoryForm(c) {
    const d = S.data;
    openModal({
      title: c ? t('cat.edit') : t('cat.add'), submit: t('save'), cancel: t('cancel'),
      body: html`<div class="form-grid">
        ${fld(t('f.name'), html`<input name="name" maxlength="30" value="${c ? Views.catName(c) : ''}" autofocus>`, 'wide')}
        ${c ? '' : fld(t('f.type'), html`<select name="kind"><option value="expense">${t('expense')}</option><option value="income">${t('income')}</option></select>`)}
        ${fld(t('f.color'), html`<input name="color" type="color" value="${c ? c.color : '#6366f1'}">`)}
        ${fld(t('f.icon'), html`<input name="icon" maxlength="4" value="${c ? c.icon : '📦'}" class="emoji-in">`)}
        ${(!c || c.kind === 'expense') ? fld(t('cat.group'), html`<select name="group">${['needs', 'wants'].map((g) => html`<option value="${g}" ${c && c.group === g ? 'selected' : ''}>${t('rule.' + g)}</option>`)}</select>`) : ''}
        <div class="emoji-pick wide">${EMOJI.map((e) => html`<button type="button" data-emoji="${e}">${e}</button>`)}</div></div>`,
      onOpen(form) { form.addEventListener('click', (e) => { const b = e.target.closest('[data-emoji]'); if (b) form.elements.icon.value = b.dataset.emoji; }); },
      onSubmit(fd) {
        const name = String(fd.get('name') || '').trim(), icon = String(fd.get('icon') || '').trim() || '📦', color = fd.get('color');
        if (!name) return fail(t('err.name'));
        if (!COLOR_RE.test(color)) return fail(t('err.color'));
        if (!Core.isEmoji(icon)) return fail(t('err.icon'));
        const group = fd.get('group') || (c ? c.group : 'needs');
        if (c) {
          Object.assign(c, { icon, color, group });
          c.name = c.key && name === t('cat.' + c.key) ? null : name;   // keep following the UI language if unchanged
        } else d.categories.push({ id: Core.uid(), key: null, name, icon, color, kind: fd.get('kind'), group });
        toast(t('saved'), 'ok'); commit();
      },
    });
  }
  async function deleteCategory(c) {
    const d = S.data;
    if (c.id === 'c_other' || c.id === 'c_other_income') return toast(t('err.catProtected'), 'danger');
    if (!(await confirmBox(t('confirm.delCat', { n: Views.catName(c) }), t('delete'), t('cancel'), true))) return;
    const fallback = c.kind === 'expense' ? expenseCat('other') : incomeCat('other_income');   // re-home everything that used it
    d.transactions.forEach((x) => { if (x.categoryId === c.id) x.categoryId = fallback; });
    d.recurring.forEach((x) => { if (x.categoryId === c.id) x.categoryId = fallback; });
    delete d.budgets[c.id];
    d.categories = d.categories.filter((x) => x.id !== c.id); commit();
  }

  // PIN / lock / encryption / backup UI lives in secure.js (App.secure)

  // ======================================================================
  // CSV import / export, backup / restore, PDF
  // ======================================================================
  async function importCsv() {
    const r = await ipc(window.api.openCsv());
    if (!r.ok) return null;
    const { items, skipped } = Core.mapCSVRows(Core.parseCSV(r.text));
    if (!items.length) return toast(t('imp.empty'), 'danger');
    const d = S.data;
    openModal({
      title: t('tx.import'), submit: t('imp.go', { n: items.length }), cancel: t('cancel'), wide: true,
      body: html`<p>${t('imp.found', { n: items.length, s: skipped })}</p><p class="muted small">${t('imp.hint')}</p>
        <div class="form-grid">${fld(t('imp.into'), html`<select name="accountId">${acctOptions(defaultAccount())}</select>`)}
        <label class="check"><input type="checkbox" name="dedupe" checked> ${t('imp.dedupe')}</label></div>
        <div class="table-wrap short"><table class="tbl compact"><tbody>${items.slice(0, 8).map((x) => html`<tr><td>${x.date}</td><td>${x.note}</td><td class="amt ${x.type}">${x.type === 'income' ? '+' : '−'}${money(x.amount)}</td></tr>`)}</tbody></table></div>`,
      onSubmit(fd) {
        const acc = fd.get('accountId'); if (!byId(d.accounts, acc)) return fail(t('err.account'));
        const seen = new Set(d.transactions.map((x) => [x.date, x.amount, x.accountId, (x.note || '').toLowerCase()].join('|')));
        const byName = new Map(d.categories.map((c) => [Views.catName(c).toLowerCase(), c]));
        let added = 0, dup = 0;
        items.forEach((x, i) => {
          const key = [x.date, x.amount, acc, x.note.toLowerCase()].join('|');
          if (fd.get('dedupe') && seen.has(key)) { dup++; return; }
          seen.add(key);
          const c = byName.get(x.category.toLowerCase());
          const cat = c && c.kind === x.type ? c.id : (x.type === 'income' ? incomeCat('other_income') : expenseCat('other'));
          d.transactions.push({ id: Core.uid(), ts: Date.now() + i, type: x.type, amount: x.amount, date: x.date, accountId: acc, categoryId: cat, note: x.note.trim(), method: 'bank' });
          added++;
        });
        toast(t('imp.done', { n: added, d: dup }), 'ok'); commit();
      },
    });
  }

  async function saveFile(name, text) {
    if (!(await App.secure.confirmExport())) return;                 // exported files are NOT encrypted: ask first
    const r = await ipc(window.api.saveFile(name, text));
    if (r.ok) toast(t('exp.saved', { p: r.path }), 'ok');
  }
  function exportTransactionsCsv() {
    const d = S.data, rows = [[t('f.date'), t('f.type'), t('f.category'), t('f.account'), t('f.toAccount'), t('f.method'), t('f.amount'), t('f.note')]];
    Core.filterTransactions(d, Object.assign({}, S.filters, { catName: Views.catName })).forEach((x) => rows.push([
      x.date, t('tx.' + x.type), x.type === 'transfer' ? '' : Views.catName(Views.catById(x.categoryId)), Views.acctName(Views.acctById(x.accountId)),
      x.toAccountId ? Views.acctName(Views.acctById(x.toAccountId)) : '', x.type === 'transfer' ? '' : t('method.' + (x.method || 'bank')),
      x.type === 'expense' ? -x.amount : x.amount, x.note || '']));
    saveFile(`mymoney-transactions-${Core.today()}.csv`, Core.toCSV(rows, csvOpts()));
  }
  /** Rows of the transactions inside the report period. */
  function periodTransactions(m) {
    const R = S.rep, from = m.mode === 'month' ? R.ym + '-01' : `${R.year}-01-01`, to = m.mode === 'month' ? R.ym + '-31' : `${R.year}-12-31`;
    return Core.filterTransactions(Views.repData(), { from, to, catName: Views.catName });
  }
  function exportReportCsv() {
    const m = Views.reportModel(), st = m.st, rows = [];
    rows.push([t('nav.reports'), m.title], [t('income'), st.income], [t('expense'), st.expense], [t('rep.saved'), st.saved], [], [t('rep.top')]);
    Views.topCategories(m.byCategory, st.expense).forEach((x) => rows.push([Views.catName(x.c), x.v, Core.round2(x.p)]));
    if (m.months) { rows.push([], [t('rep.monthByMonth'), t('income'), t('expense'), t('rep.saved')]); m.months.forEach((x) => rows.push([x.ym, x.income, x.expense, x.saved])); }
    if (App.gold) { rows.push([]); App.gold.csvRows().forEach((r) => rows.push(r)); }
    rows.push([], [t('f.date'), t('f.category'), t('f.account'), t('f.amount'), t('f.note')]);
    periodTransactions(m).forEach((x) => rows.push([x.date, x.type === 'transfer' ? t('tx.transfer') : Views.catName(Views.catById(x.categoryId)), Views.acctName(Views.acctById(x.accountId)), x.type === 'expense' ? -x.amount : x.amount, x.note || '']));
    saveFile(`mymoney-report-${S.rep.mode === 'month' ? S.rep.ym : S.rep.year}.csv`, Core.toCSV(rows, csvOpts()));
  }
  async function exportReportPdf() {
    if (!(await App.secure.confirmExport())) return;
    const m = Views.reportModel(), st = m.st, rtl = S.data.settings.lang === 'ar';
    const top = Views.topCategories(m.byCategory, st.expense);
    const doc = html`
      <h1>MyMoney · ${t('nav.reports')}</h1><div class="sub">${m.title} · ${dateFmt(Core.today())}</div>
      <div class="kpi"><div>${t('income')}<b class="g">${money(st.income)}</b></div><div>${t('expense')}<b class="r2">${money(st.expense)}</b></div><div>${t('rep.saved')}<b>${money(st.saved)}</b></div><div>${t('dash.netWorth')}<b>${money(Core.netWorth(S.data, Core.today()))}</b></div></div>
      <h2>${t('rep.top')}</h2><table>${top.map((x) => html`<tr><td>${x.c ? x.c.icon : ''} ${Views.catName(x.c)}</td><td class="wcol"><svg class="pb" viewBox="0 0 100 6" preserveAspectRatio="none"><rect width="100" height="6" fill="#e2e8f0"/><rect width="${Math.max(0, Math.min(100, x.p)).toFixed(1)}" height="6" fill="#6366f1"/></svg></td><td class="r">${money(x.v)}</td><td class="r">${UI.pct(x.p)}</td></tr>`)}</table>
      ${m.months ? html`<h2>${t('rep.monthByMonth')}</h2><table><tr><th></th><th class="r">${t('income')}</th><th class="r">${t('expense')}</th><th class="r">${t('rep.saved')}</th></tr>${m.months.map((x) => html`<tr><td>${UI.monthLabel(x.ym)}</td><td class="r">${money(x.income)}</td><td class="r">${money(x.expense)}</td><td class="r">${money(x.saved)}</td></tr>`)}</table>` : ''}
      ${App.gold ? App.gold.pdfBlock() : ''}
      <h2>${t('rep.compare', { a: m.title, b: m.prevTitle })}</h2><table><tr><th></th><th class="r">${m.title}</th><th class="r">${m.prevTitle}</th></tr>
        <tr><td>${t('income')}</td><td class="r">${money(st.income)}</td><td class="r">${money(m.prev.income)}</td></tr>
        <tr><td>${t('expense')}</td><td class="r">${money(st.expense)}</td><td class="r">${money(m.prev.expense)}</td></tr>
        <tr><td>${t('rep.saved')}</td><td class="r">${money(st.saved)}</td><td class="r">${money(m.prev.saved)}</td></tr></table>
      ${m.mode === 'month' ? html`<h2>${t('nav.transactions')}</h2><table>${periodTransactions(m).slice(0, 120).map((x) => html`<tr><td>${x.date}</td><td>${x.type === 'transfer' ? t('tx.transfer') : Views.catName(Views.catById(x.categoryId))}</td><td>${x.note || ''}</td><td class="r ${x.type === 'income' ? 'g' : x.type === 'expense' ? 'r2' : ''}">${x.type === 'expense' ? '−' : x.type === 'income' ? '+' : ''}${money(x.amount)}</td></tr>`)}</table>` : ''}
    `;
    const r = await ipc(window.api.savePdf(`mymoney-report-${S.rep.mode === 'month' ? S.rep.ym : S.rep.year}.pdf`, doc.s, S.data.settings.lang));
    if (r.ok) toast(t('exp.saved', { p: r.path }), 'ok');
  }

  function exportGoldCsv() { saveFile(`mymoney-gold-${Core.today()}.csv`, Core.toCSV(App.gold.csvRows(), csvOpts())); }
  App.exportGoldCsv = exportGoldCsv;

  /** Replace all data while keeping language / currency / theme (the PIN / encryption are separate and untouched). */
  async function replaceData(fresh, confirmKey) {
    if (!(await confirmBox(t(confirmKey), t('yes'), t('cancel'), true))) return;
    const s = S.data.settings;
    Object.assign(fresh.settings, { lang: s.lang, currency: s.currency, theme: s.theme, notifications: s.notifications });
    S.data = fresh; Core.generateRecurring(S.data, Core.today()); applySettings(); commit();
  }

  // Reminders now live in the main process (src/notifications/*): scheduler, popups, e-mail, notification centre (js/notif.js).

  // ======================================================================
  // actions (data-act="...") and listeners
  // ======================================================================
  const ACT = App.ACT = {
    nav: (el) => go(el.dataset.view),
    'add-tx': () => openTxForm(),
    'edit-tx': (el) => openTxForm(byId(S.data.transactions, el.dataset.id)),
    'del-tx': async (el) => {
      if (!(await confirmBox(t('confirm.delTx'), t('delete'), t('cancel'), true))) return;
      S.data.transactions = S.data.transactions.filter((x) => x.id !== el.dataset.id); commit();
    },
    'more-tx': () => { S.txLimit += 200; refreshTxList(); },
    'clear-filters': () => { S.filters = { q: '', type: '', cat: '', acct: '', from: '', to: '', min: '', max: '' }; S.txLimit = 200; render(); },
    'import-csv': importCsv, 'export-csv': exportTransactionsCsv,
    'add-account': () => openAccountForm(), 'edit-account': (el) => openAccountForm(byId(S.data.accounts, el.dataset.id)),
    'del-account': (el) => deleteAccount(byId(S.data.accounts, el.dataset.id)), transfer: openTransferForm,
    'acct-tx': (el) => { S.filters = Object.assign({ q: '', type: '', cat: '', acct: '', from: '', to: '', min: '', max: '' }, { acct: el.dataset.id }); go('transactions'); },
    'budget-prev': () => { S.budgetYm = Core.addMonths(S.budgetYm, -1); render(); }, 'budget-next': () => { S.budgetYm = Core.addMonths(S.budgetYm, 1); render(); },
    'add-goal': () => openGoalForm(), 'edit-goal': (el) => openGoalForm(byId(S.data.goals, el.dataset.id)), 'fund-goal': (el) => openFundForm(byId(S.data.goals, el.dataset.id)),
    'del-goal': async (el) => { if (await confirmBox(t('confirm.delGoal'), t('delete'), t('cancel'), true)) { S.data.goals = S.data.goals.filter((x) => x.id !== el.dataset.id); commit(); } },
    'add-debt': () => openDebtForm(), 'edit-debt': (el) => openDebtForm(byId(S.data.debts, el.dataset.id)), 'pay-debt': (el) => openDebtPayForm(byId(S.data.debts, el.dataset.id)),
    'del-debt': async (el) => { if (await confirmBox(t('confirm.delDebt'), t('delete'), t('cancel'), true)) { S.data.debts = S.data.debts.filter((x) => x.id !== el.dataset.id); commit(); } },
    'rep-mode': (el) => { S.rep.mode = el.dataset.mode; render(); },
    'rep-prev': () => { S.rep.mode === 'month' ? (S.rep.ym = Core.addMonths(S.rep.ym, -1)) : S.rep.year--; render(); },
    'rep-next': () => { S.rep.mode === 'month' ? (S.rep.ym = Core.addMonths(S.rep.ym, 1)) : S.rep.year++; render(); },
    'export-report-csv': exportReportCsv, 'export-report-pdf': exportReportPdf,
    'edit-salary': openSalaryForm, 'add-rec': () => openRecurringForm(), 'edit-rec': (el) => openRecurringForm(byId(S.data.recurring, el.dataset.id)),
    'del-rec': async (el) => { if (await confirmBox(t('confirm.delRec'), t('delete'), t('cancel'), true)) { S.data.recurring = S.data.recurring.filter((x) => x.id !== el.dataset.id); commit(); } },
    'add-cat': () => openCategoryForm(), 'edit-cat': (el) => openCategoryForm(byId(S.data.categories, el.dataset.id)), 'del-cat': (el) => deleteCategory(byId(S.data.categories, el.dataset.id)),
    'toggle-hide': () => { S.hide = !S.hide; UI.fmt.hide = S.hide; render(); },
    sample: () => replaceData(Core.sampleData(Core.today()), 'confirm.sample'),
    reset: () => replaceData(Core.newData(), 'confirm.reset'),
  };

  function refreshTxList() { const el = $('#tx-list'); if (el) el.innerHTML = Views.txList().s; }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || S.locked) return;
    const fn = ACT[el.dataset.act];
    if (fn) Promise.resolve(fn(el)).catch((err) => toast(String(err && err.message || err), 'danger'));
  });
  document.addEventListener('input', (e) => {
    const f = e.target.dataset && e.target.dataset.filter;
    if (f) { S.filters[f] = e.target.value; S.txLimit = 200; refreshTxList(); }
  });
  document.addEventListener('change', (e) => {
    const el = e.target, d = S.data;
    if (el.hasAttribute('data-rep-child')) { S.rep.child = el.value; render(); return; }
    if (el.dataset.filter) { S.filters[el.dataset.filter] = el.value; S.txLimit = 200; refreshTxList(); return; }
    if (el.dataset.budget) {              // inline budget edit
      const v = Number(el.value);
      if (el.value === '' || v === 0) delete d.budgets[el.dataset.budget];
      else if (isFinite(v) && v > 0 && v <= 1e9) d.budgets[el.dataset.budget] = Core.round2(v);
      else { toast(t('err.amount'), 'danger'); el.value = d.budgets[el.dataset.budget] || ''; return; }
      persist();
      const c = byId(d.categories, el.dataset.budget), row = el.closest('.brow');
      row.outerHTML = Views.budgetRow(c, Core.monthStats(d, S.budgetYm)).s;
      $('#budget-summary').innerHTML = Views.budgetSummary().s;
      return;
    }
    if (el.dataset.setting) {
      const k = el.dataset.setting; d.settings[k] = el.type === 'checkbox' ? el.checked : el.value;
      if (k !== 'notifications') applySettings();
      commit();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (S.locked) return;
    const mod = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
    if (e.key === 'Escape') { if (UI.closeTopModal()) e.preventDefault(); }
    else if (mod && key === 'l') { e.preventDefault(); App.ACT.lock(); }
    else if (mod && key === 'h') { e.preventDefault(); App.ACT['toggle-hide'](); }
    else if (mod && key === 'n') { e.preventDefault(); if (!$('.modal-backdrop')) openTxForm(); }
    else if (mod && key === 'f') { e.preventDefault(); if (S.view !== 'transactions') go('transactions'); const i = $('#tx-search'); if (i) { i.focus(); i.select(); } }
  });
  window.addEventListener('error', (e) => toast(String(e.message), 'danger'));
  window.addEventListener('unhandledrejection', (e) => toast(String(e.reason && e.reason.message || e.reason), 'danger'));
  $('#add-btn').addEventListener('click', () => openTxForm());
  $('#fab').addEventListener('click', () => openTxForm());
  $('#lock-btn').addEventListener('click', () => App.ACT.lock());
  $('#logout-btn').addEventListener('click', () => App.ACT.logout());
  $('#eye-btn').addEventListener('click', () => App.ACT['toggle-hide']());
  // inactivity: tell the main process the user is active (it decides when to lock); copied text is cleared from the clipboard after 30 s
  let lastPing = 0;
  ['mousemove', 'mousedown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => document.addEventListener(ev, () => { const n = Date.now(); if (n - lastPing > 4000) { lastPing = n; window.api.activity(); } }, { passive: true }));
  document.addEventListener('copy', () => { window.api.scheduleClipboardClear(); });

  // ======================================================================
  // boot
  // ======================================================================
  let lastDay = '';
  /** Runs at start and every few minutes: posts due recurring items, handles midnight rollover, reminders. */
  function tick() {
    const today = Core.today();
    if (S.locked) return;
    if (!S.data) return;
    const added = Core.generateRecurring(S.data, today);
    if (added) persist();
    if (today !== lastDay) { lastDay = today; if (!$('.modal-backdrop')) render(); }
  }

  /** Load the data from the main process (only possible when unlocked), or start with sample data on the very first run. */
  async function loadData() {
    let r;
    try { r = await ipc(window.api.getData()); }
    catch (e) { if (e.code === 'LOCKED') return App.auth.enterLock(); await App.secure.loadFailed(e); return loadData(); }       // damaged file: the dialog offers the last good backup
    S.data = Core.normalize(r.data || Core.newData());                    // the wizard already wrote the (empty) data file
    if (App.undo) App.undo.reset();
    if (r.migration === 'restored') setTimeout(() => toast(t('u.restored'), 'ok'), 800); else if (r.migration === 'migrated') setTimeout(() => toast(t('g.migrated'), 'ok'), 800); else if (r.migration === 'failed') setTimeout(() => toast(t('g.migFailed'), 'danger'), 800);
    applySettings();
    await App.secure.refresh();
    if (!S.booted) { S.booted = true; S.hide = !!S.sec.hideAmountsOnStart; UI.fmt.hide = S.hide; }
    lastDay = Core.today();
    if (Core.generateRecurring(S.data, lastDay)) persist();
    render();
    if (App.notif) App.notif.afterLoad(S.loginInfo);
    if (App.mods && App.mods.autoCheck) setTimeout(() => App.mods.autoCheck().catch(() => {}), 4000);
  }
  App.h = { fld, catOptions, acctOptions, fail, byId, getAmount, ipc, errText, render, commit, persist, go, loadData, reload, validDate, errToast: (e) => toast(e.message || String(e), 'danger') };

  async function boot() {
    applyUiPrefs();
    S.auth = await ipc(window.api.getAuthStatus());
    window.api.onLocked(() => App.auth.enterLock());                           // the main process locks on idle / sleep / screen lock / tray / session end
    const ym = Core.today().slice(0, 7);
    S.budgetYm = ym; S.rep = { mode: 'month', ym, year: Number(ym.slice(0, 4)) };
    renderChrome();
    S.locked = true;
    const info = await App.auth.run();                                        // register / migrate / login / 2FA, until fully unlocked
    S.locked = false; S.loginInfo = info;
    await loadData();
    App.secure.showLoginNotices(info);
    setInterval(tick, 5 * 60 * 1000);
  }
  const start = () => boot().catch((e) => {   // show the failure as plain text (textContent: nothing is parsed as HTML)
    const pre = document.createElement('pre'); pre.className = 'fatal';
    pre.textContent = 'MyMoney failed to start:\n' + String((e && e.message) || e); document.body.replaceChildren(pre);
  });
  // start after ALL scripts (auth.js, secure.js) have been loaded
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})(window);
