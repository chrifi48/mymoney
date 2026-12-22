/**
 * MyMoney notifications UI: the bell + notification centre (Today / This week / Older, actions, snooze), the settings card,
 * in-app toasts, sounds, confetti, "What's new" and the one-time "start with my computer" question.
 * The engine runs in the main process (src/notifications/*); this file only shows what it stored and sends the user's choices
 * back through the validated IPC calls. Everything is built with the escaping html`` helper (no innerHTML with user text).
 */
(function (root) {
  'use strict';
  const { html, raw, money, dateFmt, toast, confirmBox, openModal } = UI;
  const S = App.S, Cat = root.NCat, api = () => window.api;
  const st = { s: null, info: null, items: [], unread: 0, open: false, filter: '', loading: false };
  const lang = () => I18n.lang;
  const fmt = { money: (n) => money(n), date: (s) => dateFmt(s) };
  const SNOOZE = ['1h', 'evening', 'tomorrow', '3d'];
  const tname = (id) => (Cat.TEXTS[lang()][id] || Cat.TEXTS.en[id])[0];
  const timeFmt = (ms) => new Intl.DateTimeFormat(lang() === 'ar' ? 'ar-u-nu-latn' : lang(), { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(ms));
  const call = async (p) => { const r = await p; if (r && r.ok === false && r.error) throw new Error(App.h.errText(r.error)); return r; };

  // ---------------------------------------------------------------- text of an item
  function textOf(it) {
    if (it.type === 'sec') return { title: it.title || t('n.cat.security'), body: it.text || '' };
    const p = Object.assign({}, it.params), c = p.catId && S.data ? S.data.categories.find((x) => x.id === p.catId) : null;
    if (c) { const n = Views.catName(c); p.cat = n; if (!p.note && it.type.startsWith('bill')) p.name = (S.data.recurring.find((r) => r.id === (it.act && it.act.rid)) || {}).note || n; }   // translated category name
    const r = Cat.render(it.type, lang(), it.priv || S.hide ? 'p' : 'f', p, fmt);
    return { title: r.title, body: r.body };
  }

  // ---------------------------------------------------------------- sounds (3 soft tones made with Web Audio: nothing to download)
  let ac = null;
  const TONES = { 1: [[784, 0], [1047, 0.14]], 2: [[659, 0]], 3: [[523, 0], [659, 0.12], [784, 0.24]] };
  function playTone(n) {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      (TONES[n] || TONES[1]).forEach(([f, d]) => {
        const o = ac.createOscillator(), g = ac.createGain(), t0 = ac.currentTime + d;
        o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(0.06, t0 + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.45);
        o.connect(g); g.connect(ac.destination); o.start(t0); o.stop(t0 + 0.5);
      });
    } catch (_) { /* no audio device */ }
  }

  // ---------------------------------------------------------------- confetti (canvas, ~2.5 s, skipped for reduced motion)
  function confetti() {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const c = document.createElement('canvas'); c.className = 'confetti'; c.width = innerWidth; c.height = innerHeight; document.body.appendChild(c);
    const x = c.getContext('2d'), cols = ['#16a34a', '#eab308', '#2563eb', '#ef4444', '#8b5cf6', '#f59e0b'], P = [];
    for (let i = 0; i < 140; i++) P.push({ x: Math.random() * c.width, y: -20 - Math.random() * c.height * 0.4, vx: (Math.random() - 0.5) * 3, vy: 2 + Math.random() * 4, s: 5 + Math.random() * 6, r: Math.random() * 6, c: cols[i % cols.length] });
    const t0 = performance.now();
    (function frame(now) {
      x.clearRect(0, 0, c.width, c.height);
      P.forEach((p) => { p.x += p.vx; p.y += p.vy; p.r += 0.1; x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore(); });
      if (now - t0 < 2500) requestAnimationFrame(frame); else c.remove();
    })(t0);
  }

  // ---------------------------------------------------------------- bell + centre
  const bell = () => document.getElementById('bell-btn');
  function setBadge(n) {
    st.unread = n; const b = document.getElementById('bell-badge'), btn = bell(); if (!b || !btn) return;
    b.hidden = n < 1; b.textContent = n > 99 ? '99+' : String(n);
    btn.setAttribute('aria-label', t('n.bell') + (n ? ' (' + n + ')' : ''));
  }
  const ago = (ms) => {
    const d = new Date(); d.setHours(0, 0, 0, 0); const day = d.getTime();
    return ms >= day ? 'today' : ms >= day - 6 * 86400e3 ? 'week' : 'older';
  };
  function actionButtons(it) {
    const a = it.act, out = [];
    if (a && a.kind === 'pay' && a.manual) out.push(html`<button class="btn sm primary" data-act="n-pay" data-id="${it.id}">${t(a.salary ? 'n.salary' : 'n.pay')}</button>`);
    else if (a && a.kind === 'gold') out.push(html`<button class="btn sm primary" data-act="n-gold" data-id="${it.id}">${t('n.goldPrice')}</button>`);
    else if (a && a.kind === 'add') out.push(html`<button class="btn sm primary" data-act="n-add" data-id="${it.id}">${t('n.addExp')}</button>`);
    return out;
  }
  function itemHtml(it) {
    const m = Cat.meta(it.type), x = textOf(it), canSnooze = !!it.act || ['bill_pre', 'bill_tmrw', 'bill_due', 'bill_over', 'pay_today', 'pay_missing', 'debt_owe_pre', 'debt_owe_due', 'debt_owed_due', 'debt_over', 'goal_save', 'goal_dead', 'goal_behind', 'gold_stale', 'daily_log'].includes(it.type);
    return html`<div class="np-item ${it.read ? '' : 'unread'}">
      <span class="np-ic" data-bg="${m.color}" aria-hidden="true">${m.icon}</span>
      <div class="np-body">
        <div class="np-main" data-act="n-open" data-id="${it.id}" role="button" tabindex="0"><b>${x.title}</b>${x.body ? html`<span class="np-text">${x.body}</span>` : ''}${it.priv ? html`<span class="np-priv">🔒 ${t('n.priv')}</span>` : ''}<small class="muted">${timeFmt(it.t)}</small></div>
        <div class="np-btns">${actionButtons(it)}
          ${canSnooze && it.key !== null ? html`<select data-nsnooze="${it.id}" aria-label="${t('n.snooze')}"><option value="">⏰ ${t('n.snooze')}</option>${SNOOZE.map((k) => html`<option value="${k}">${t('n.snooze.' + k)}</option>`)}</select>` : ''}
          ${it.read ? '' : html`<button class="icon-btn" data-act="n-read" data-id="${it.id}" title="${t('n.markRead')}" aria-label="${t('n.markRead')}">✓</button>`}
          <button class="icon-btn" data-act="n-del" data-id="${it.id}" title="${t('delete')}" aria-label="${t('delete')}">🗑</button></div>
      </div></div>`;
  }
  function renderPanel() {
    const p = document.getElementById('bell-panel'); if (!p) return;
    p.hidden = !st.open; if (!st.open) return;
    const groups = { today: [], week: [], older: [] }; st.items.forEach((i) => groups[ago(i.t)].push(i));
    const cats = [...Cat.CATS, 'security'];
    p.innerHTML = html`<div class="np-head"><b>${t('n.title')}</b><span><button class="link" data-act="n-readall">${t('n.markAll')}</button> <button class="link" data-act="n-clear">${t('n.clearAll')}</button></span></div>
      <div class="np-filter"><select data-nfilter aria-label="${t('n.filter')}"><option value="">${t('n.filterAll')}</option>${cats.map((c) => html`<option value="${c}" ${st.filter === c ? 'selected' : ''}>${t('n.cat.' + c)}</option>`)}</select></div>
      <div class="np-list">${st.items.length ? ['today', 'week', 'older'].map((g) => groups[g].length ? html`<div class="np-group">${t('n.' + g)}</div>${groups[g].map(itemHtml)}` : '') : html`<p class="muted np-empty">${t('n.none')}</p>`}</div>
      <div class="np-foot muted small">${t('n.keep')}</div>`.s;
  }
  async function refresh() {
    if (S.locked || !S.data) return;
    try { const r = await call(api().notifList(st.filter ? { cat: st.filter } : {})); st.items = r.items; setBadge(r.unread); renderPanel(); } catch (_) { /* locked meanwhile */ }
  }
  function toggle(force) { st.open = typeof force === 'boolean' ? force : !st.open; renderPanel(); if (st.open) refresh(); }

  // ---------------------------------------------------------------- actions of an item
  const itemById = (id) => st.items.find((i) => i.id === id);
  function go(view) {
    if (view === 'whatsnew') return whatsNew(st.info && st.info.version);
    if (view && ['dashboard', 'transactions', 'invoices', 'home', 'help', 'children', 'retire', 'afford', 'health', 'car', 'docs', 'ramadan', 'split', 'projects', 'loans', 'invest', 'chal', 'review', 'prices', 'year', 'salary', 'ach', 'accounts', 'gold', 'budget', 'goals', 'debts', 'reports', 'settings'].includes(view)) App.h.go(view);
  }
  async function markRead(id) { try { await call(api().notifRead(id)); } catch (_) { /* ignore */ } }
  const A = {
    'n-bell': () => toggle(),
    'n-open': async (el) => { const it = itemById(el.dataset.id); if (!it) return; if (!it.read) await markRead(it.id); toggle(false); if (it.link) go(it.link.view); refresh(); },
    'n-read': async (el) => { await markRead(el.dataset.id); refresh(); },
    'n-del': async (el) => { try { await call(api().notifDelete(el.dataset.id)); } catch (e) { toast(e.message, 'danger'); } refresh(); },
    'n-readall': async () => { await call(api().notifReadAll()); refresh(); },
    'n-clear': async () => { if (!(await confirmBox(t('n.clearConfirm'), t('n.clearAll'), t('cancel'), true))) return; await call(api().notifClear()); refresh(); },
    'n-pay': async (el) => {
      const it = itemById(el.dataset.id), a = it && it.act, d = S.data; if (!a || !d || !d.recurring.some((r) => r.id === a.rid)) return;
      Core.payRecurring(d, a.rid, a.ym, Core.today()); toast(t(a.salary ? 'n.salaryDone' : 'n.paid'), 'ok'); await markRead(it.id); App.h.commit(); refresh();
    },
    'n-gold': async (el) => { await markRead(el.dataset.id); toggle(false); App.ACT['gold-price'](); refresh(); },
    'n-add': async (el) => { await markRead(el.dataset.id); toggle(false); App.ACT['add-tx'](); refresh(); },
    // settings card
    'n-test': async () => { try { await call(api().notifTest()); toast(t('n.s.testSent'), 'ok'); } catch (e) { toast(e.message, 'danger'); } },
    'n-testmail': async () => { try { await call(api().notifTestEmail()); toast(t('n.s.testMailSent'), 'ok'); } catch (e) { toast(e.code === 'EMAIL_OFF' ? t('n.s.mailOff') : e.message, 'danger'); } },
    'n-reset': async () => { if (!(await confirmBox(t('n.s.resetConfirm'), t('n.s.reset'), t('cancel'), true))) return; await call(api().notifReset()); await loadSettings(); toast(t('n.s.saved'), 'ok'); },
    'n-dnd': async (el) => { await call(api().notifDnd(el.dataset.k)); await loadSettings(); },
    'n-tone': () => playTone(st.s ? st.s.sound.tone : 1),
  };
  Object.assign(App.ACT, A);
  document.addEventListener('click', (e) => { if (st.open && !e.target.closest('#bell-panel, #bell-btn, .modal-backdrop')) toggle(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && st.open) { toggle(false); const b = bell(); if (b) b.focus(); } else if ((e.key === 'Enter' || e.key === ' ') && e.target.dataset && e.target.dataset.act === 'n-open') { e.preventDefault(); A['n-open'](e.target); } });
  document.addEventListener('change', async (e) => {
    const el = e.target; if (!el.dataset || S.locked) return;
    if (el.dataset.nsnooze !== undefined) {
      if (!el.value) return;
      try { await call(api().notifSnooze(el.dataset.nsnooze, el.value)); toast(t('n.snoozed'), 'ok'); } catch (er) { toast(er.message, 'danger'); }
      refresh();
    } else if (el.dataset.nfilter !== undefined) { st.filter = el.value; refresh(); }
    else if (el.dataset.nset) await setting(el);
  });

  // ---------------------------------------------------------------- settings card
  async function loadSettings() {
    st.loading = true;
    try { const r = await call(api().notifGet()); st.s = r.settings; st.info = r; } catch (_) { /* locked */ }
    st.loading = false; if (S.view === 'settings' && !S.locked) App.h.render();
  }
  /** data-nset="a.b.c": a checkbox / number / time / select. Builds {a:{b:{c:value}}} and sends it; the main process validates again. */
  async function setting(el) {
    const path = el.dataset.nset.split('.'); let v = el.type === 'checkbox' ? el.checked : el.type === 'number' ? Number(el.value) : el.value;
    if (el.dataset.nkind === 'bool') v = el.value === 'true';
    if (el.dataset.nkind === 'int') v = Number(el.value);
    if (el.dataset.nkind === 'md') { v = /^\d{4}-(\d\d-\d\d)$/.test(el.value) ? el.value.slice(5) : ''; }
    if (typeof v === 'number' && !Number.isFinite(v)) return;
    const patch = {}; let o = patch; path.forEach((k, i) => { if (i === path.length - 1) o[k] = v; else { o[k] = {}; o = o[k]; } });
    try { const r = await call(api().notifSet(patch)); st.s = r.settings; toast(t('n.s.saved'), 'ok'); } catch (e) { toast(e.message, 'danger'); }
    await loadSettings();
  }
  const chk = (path, on, label, dis) => html`<label class="check"><input type="checkbox" data-nset="${path}" ${on ? 'checked' : ''} ${dis ? 'disabled' : ''}> ${label}</label>`;
  function typeRow(id) {
    const s = st.s, d = Cat.defaults(id), c = Object.assign({}, d, s.types[id] || {}), m = Cat.meta(id), mailOk = st.info && st.info.mailOn;
    return html`<div class="nt-row ${c.on ? '' : 'off'}"><span class="np-ic sm" data-bg="${m.color}" aria-hidden="true">${m.icon}</span><span class="nt-name">${tname(id)}</span>
      ${chk('types.' + id + '.on', c.on, t('n.s.on'))}
      ${chk('types.' + id + '.popup', c.popup, t('n.s.popup'), !c.on)}
      ${chk('types.' + id + '.email', c.email, t('n.s.email'), !c.on)}
      ${d.days != null ? html`<label class="nt-in">${t('n.s.days')} <input type="number" min="1" max="60" data-nset="types.${id}.days" value="${c.days}"></label>` : ''}
      ${d.time != null ? html`<label class="nt-in">${t('n.s.time')} <input type="time" data-nset="types.${id}.time" value="${c.time}"></label>` : ''}
      ${d.pct != null ? html`<label class="nt-in">${t('n.s.pct')} <input type="number" min="1" max="100" data-nset="types.${id}.pct" value="${c.pct}"></label>` : ''}
      ${chk('types.' + id + '.amounts', c.amounts, t('n.s.amounts'), !c.on)}</div>`;
  }
  // ---------------------------------------------------------------- Settings > About & updates
  const up = { s: null, shown: '' };
  async function loadUpdate() { try { const r = await call(api().updateGet()); up.s = r.state; } catch (_) { /* locked */ } if (S.view === 'settings' && !S.locked) App.h.render(); }
  const lastText = (ms) => (ms ? timeFmt(ms) : t('u.never'));
  function aboutCard() {
    if (!up.s) { loadUpdate(); return html`<section class="card wide-card"><h2>${t('u.title')}</h2><p class="muted">…</p></section>`; }
    const u = up.s, status = u.status === 'downloading' ? t('u.downloading', { v: u.available, p: u.progress }) : u.status === 'ready' ? t('u.ready', { v: u.ready }) : u.status === 'error' ? t('u.err.' + (u.error || 'other')) : t('u.st.' + (u.status || 'idle'));
    return html`<section class="card wide-card"><h2>ℹ️ ${t('u.title')}</h2>
      <p><b>MyMoney</b> · ${t('u.version')} <b dir="ltr">${u.version}</b></p>
      ${u.supported ? html`<p class="${u.status === 'error' ? 'neg' : ''}">${status}</p>
        <p class="muted small">${t('u.last')}: ${lastText(u.lastChecked)}</p>
        <div class="btn-row"><button class="btn ghost" data-act="u-check" ${u.status === 'checking' || u.status === 'downloading' ? 'disabled' : ''}>🔄 ${t('u.check')}</button>
          ${u.status === 'ready' ? html`<button class="btn primary" data-act="u-install">${t('u.restart')}</button>` : ''}</div>
        <label class="check"><input type="checkbox" data-uauto ${u.auto ? 'checked' : ''}> ${t('u.auto')}</label>
        <p class="muted small">${t('u.autoHint')}</p>`
        : html`<p class="muted">${t(u.reason === 'portable' ? 'u.portable' : 'u.dev')}</p>`}
    </section>`;
  }
  /** The "Restart and update now / Later" question (once per version and session). */
  async function offerRestart(v) {
    if (up.shown === v || S.locked) return; up.shown = v;
    const yes = await confirmBox(t('u.readyBody', { v }), t('u.restart'), t('u.later'), false);
    if (yes) { try { await call(api().updateInstall()); } catch (e) { toast(e.message, 'danger'); } }
  }
  Object.assign(A, {
    'u-check': async () => { try { const r = await call(api().updateCheck()); up.s = r.state; } catch (e) { toast(e.message, 'danger'); } App.h.render(); },
    'u-install': () => call(api().updateInstall()).catch((e) => toast(e.message, 'danger')),
  });
  Object.assign(App.ACT, { 'u-check': A['u-check'], 'u-install': A['u-install'] });
  document.addEventListener('change', async (e) => { if (e.target.dataset && e.target.dataset.uauto !== undefined && !S.locked) { try { const r = await call(api().updateSetAuto(e.target.checked)); up.s = r.state; toast(t('n.s.saved'), 'ok'); } catch (er) { toast(er.message, 'danger'); } App.h.render(); } });

  function card() {
    return html`${notifCard()}${aboutCard()}`;
  }
  function notifCard() {
    if (!st.s && !st.loading) loadSettings();
    const s = st.s; if (!s) return html`<section class="card wide-card"><h2>${t('n.s.title')}</h2><p class="muted">…</p></section>`;
    const info = st.info, dndOn = s.dndUntil === -1 || s.dndUntil > Date.now(), off = !s.master;
    const sel = (path, v, opts, kind) => html`<select data-nset="${path}" ${kind ? 'data-nkind="' + kind + '"' : ''}>${opts.map(([k, l]) => html`<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${l}</option>`)}</select>`;
    return html`<section class="card wide-card nset ${off ? 'is-off' : ''}"><h2>🔔 ${t('n.s.title')}</h2><p class="muted small">${t('n.s.intro')}</p>
      <div class="nset-grid">
        ${chk('master', s.master, t('n.s.master'))}
        ${chk('trayKeep', s.trayKeep, t('n.s.tray'))}<p class="muted small wide">${t('n.s.trayHint')}</p>
        ${chk('startWithOs', s.startWithOs, t('n.s.start'))}<p class="muted small wide">${t('n.s.startHint')}</p>
        ${chk('privatePopup', s.privatePopup, t('n.s.privPop'))}${chk('privateEmail', s.privateEmail, t('n.s.privMail'))}
        ${chk('sound.on', s.sound.on, t('n.s.sound'))}
        <label>${t('n.s.tone')} ${sel('sound.tone', s.sound.tone, [[1, '1'], [2, '2'], [3, '3']], 'int')} <button type="button" class="btn ghost sm" data-act="n-tone">▶</button></label>
        <label>${t('n.s.display')} ${sel('display', s.display, [['popup', t('n.s.disp.popup')], ['toast', t('n.s.disp.toast')], ['both', t('n.s.disp.both')]])}</label>
        <label>${t('n.s.weekend')} ${sel('paydayWeekend', s.paydayWeekend, [['none', t('n.s.wk.none')], ['friday', t('n.s.wk.friday')]])}</label>
      </div>
      <h3>${t('n.s.quiet')}</h3>
      <div class="nset-grid">${chk('quiet.on', s.quiet.on, t('n.s.quietOn'))}
        <label>${t('n.s.from')} <input type="time" data-nset="quiet.from" value="${s.quiet.from}"></label><label>${t('n.s.to')} <input type="time" data-nset="quiet.to" value="${s.quiet.to}"></label>
        <label>${t('n.s.maxPop')} <input type="number" min="1" max="50" data-nset="maxPopups" value="${s.maxPopups}"></label>
        <label>${t('n.s.maxMail')} <input type="number" min="1" max="100" data-nset="maxEmails" value="${s.maxEmails}"></label></div>
      <div class="btn-row"><b>${t('n.s.dnd')}:</b> ${dndOn ? html`<span class="tag">${t('n.s.dndOn')}</span>` : ''}
        <button class="btn ghost sm" data-act="n-dnd" data-k="1h">${t('n.s.dnd1h')}</button><button class="btn ghost sm" data-act="n-dnd" data-k="tomorrow">${t('n.s.dndTom')}</button><button class="btn ghost sm" data-act="n-dnd" data-k="forever">${t('n.s.dndForever')}</button>${dndOn ? html`<button class="btn ghost sm" data-act="n-dnd" data-k="off">${t('n.s.dndOff')}</button>` : ''}</div>
      <h3>${t('n.s.mail')}</h3>
      ${info.mailOn ? '' : html`<p class="muted small">${t('n.s.mailOff')}</p>`}
      <div class="nset-grid">${chk('digest.on', s.digest.on, t('n.s.digest'))}<label>${t('n.s.digestAt')} <input type="time" data-nset="digest.time" value="${s.digest.time}"></label>
        <label>${t('n.s.zakat')} <input type="date" data-nkind="md" data-nset="zakatDate" value="${s.zakatDate ? '2000-' + s.zakatDate : ''}"></label></div><p class="muted small">${t('n.s.zakatHint')}</p>
      <h3>${t('n.s.types')}</h3>
      ${Cat.CATS.map((c) => { const ids = Cat.ids().filter((id) => Cat.cat(id) === c); return html`<details class="nt-group"><summary>${t('n.cat.' + c)}</summary>${ids.map(typeRow)}</details>`; })}
      <div class="btn-row"><button class="btn ghost" data-act="n-test">🔔 ${t('n.s.test')}</button><button class="btn ghost" data-act="n-testmail">✉️ ${t('n.s.testMail')}</button><button class="btn danger-ghost" data-act="n-reset">↺ ${t('n.s.reset')}</button></div>
      <h3>${t('n.s.os')}</h3>
      <p class="${info.supported ? '' : 'neg'}">${info.supported ? '✓ ' + t('n.s.osOk') : '✗ ' + t('n.s.osNo')}</p>
      <p class="muted small">${info.platform === 'win32' ? t('n.s.focus') : t('n.s.osHelp')}</p>
    </section>`;
  }

  // ---------------------------------------------------------------- What's new + first-run questions
  function whatsNew(version) {
    const W = Cat.WHATSNEW, v = version && W[version] ? version : Object.keys(W).sort().pop(), notes = (W[v][lang()] || W[v].en);
    openModal({ title: t('n.whatsNew') + ' · ' + v, submit: t('n.gotIt'), cancel: false, body: html`<ul class="whatsnew">${notes.map((x) => html`<li>${x}</li>`)}</ul>`, onSubmit() { call(api().notifWhatsNewSeen()).catch(() => {}); } });
  }
  async function askStart() {
    if (!st.info || !st.info.askStart || document.querySelector('.modal-backdrop')) return;
    const yes = await confirmBox(t('n.askStartBody'), t('n.askYes'), t('n.askNo'), false);
    try { await call(api().notifSet({ startAsked: true, startWithOs: !!yes })); } catch (_) { /* ignore */ }
    loadSettings();
  }
  /** Called by App.loadData after the data is on screen. */
  async function afterLoad(info) {
    await loadSettings(); refresh(); loadUpdate();
    const n = info && info.notif;
    if (n && n.whatsNew) setTimeout(() => whatsNew(n.whatsNew), 600);
    else setTimeout(askStart, 2500);
    if (n && n.open) setTimeout(() => go(n.open.link ? n.open.link.view : ''), 900);
  }

  // ---------------------------------------------------------------- events from the main process
  function init() {
    const b = bell(); if (b) { b.dataset.act = 'n-bell'; b.setAttribute('aria-label', t('n.bell')); b.setAttribute('aria-haspopup', 'dialog'); }
    const a = api();
    a.onNotifChanged((d) => { setBadge(d.unread); if (st.open) refresh(); });
    a.onNotifNew((d) => { if (S.locked) return; if (d.sound && d.sound.on) playTone(d.sound.tone); if (d.confetti) confetti(); });
    a.onNotifToast((d) => { if (!S.locked) toast(d.title + (d.body ? ' — ' + d.body : ''), 'info'); });
    a.onNotifOpen((d) => { if (!S.locked) go(d.view); });
    a.onUpdateState((s) => { up.s = s; if (S.view === 'settings' && !S.locked && !document.querySelector('.modal-backdrop')) App.h.render(); if (s.status === 'ready' && s.ready) offerRestart(s.ready); });
  }
  App.notif = { card, refresh, afterLoad, whatsNew, setBadge, confetti, playTone, init, state: st };
  init();
})(window);
