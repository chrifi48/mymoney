/** UX helpers: empty states (calm illustration + one button + "Learn how"), "no results", feedback form, error screen, Settings > Help card. */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {}), { html, raw } = root.UI, t = (k, p) => root.t(k, p), S = () => App.S, X = (App.ux = {});

  // ---------------------------------------------------------------- empty states
  const ART = {
    tx: '<rect x="42" y="18" width="76" height="98" rx="10"/><path d="M56 44h48M56 60h48M56 76h30"/><circle cx="108" cy="104" r="16" class="fill"/><path d="M108 97v14M101 104h14"/>',
    goal: '<circle cx="80" cy="66" r="44"/><circle cx="80" cy="66" r="28"/><circle cx="80" cy="66" r="10" class="fill"/><path d="M80 66l38-38M108 22l10 6-6 10"/>',
    debt: '<rect x="30" y="40" width="100" height="62" rx="10"/><path d="M30 60h100M48 84h26"/><circle cx="108" cy="84" r="8" class="fill"/>',
    account: '<path d="M26 54l54-30 54 30z"/><path d="M38 58v44M66 58v44M94 58v44M122 58v44M30 106h100"/>',
    doc: '<path d="M52 20h40l22 22v70H52z"/><path d="M92 20v24h22M64 66h38M64 82h38M64 98h24"/>',
    chart: '<path d="M30 112h104M42 112V70M70 112V48M98 112V82M126 112V36"/><path d="M42 58l28-22 28 28 28-34" class="fill-none"/>',
    box: '<path d="M30 52l50-28 50 28v54l-50 28-50-28z"/><path d="M30 52l50 28 50-28M80 80v54"/>',
  };
  const art = (k) => raw(`<svg class="es-art" viewBox="0 0 160 136" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><ellipse cx="80" cy="124" rx="50" ry="6" class="shadow"/>${ART[k] || ART.box}</svg>`);
  /** o: {art, title, text, label (button), act, attrs: {data-x: v}, help: article id} */
  X.empty = (o) => html`<div class="empty-state card" role="status">${art(o.art)}<h3>${o.title}</h3><p class="muted">${o.text}</p>
    <div class="es-actions">${o.act ? html`<button type="button" class="btn primary" data-act="${o.act}" ${raw(Object.entries(o.attrs || {}).map(([k, v]) => `${/^data-[a-z-]+$/.test(k) ? k : 'data-x'}="${root.UI.esc(v)}"`).join(' '))}>＋ ${o.label}</button>` : ''}
    ${o.help ? html`<button type="button" class="help-link" data-act="help-open" data-id="${o.help}">${t('em.learn')}</button>` : ''}</div></div>`;
  /** Different from "empty": there ARE items, but the search / filters hide them all. */
  X.noResults = (act) => html`<div class="no-results" role="status"><span>${t('em.noResults')}</span><button type="button" class="btn ghost" data-act="${act || 'clear-filters'}">${t('em.clear')}</button></div>`;

  // ---------------------------------------------------------------- Settings > Help
  X.helpCard = () => html`<section class="card" id="set-help"><h2>${t('hp.settings')}</h2><p class="muted small">${t('hp.settingsSub')}</p>
    <div class="row-actions wrap"><button type="button" class="btn ghost" data-act="help-home">${t('hp.open')}</button><button type="button" class="btn ghost" data-act="tours-restart">${t('tour.restart')}</button><button type="button" class="btn ghost" data-act="feedback">${t('fb.title')}</button></div>
    <label class="check"><input type="checkbox" data-tours-off ${S().data.mods.help.toursOff ? 'checked' : ''}> ${t('tour.never')}</label></section>`;
  document.addEventListener('change', (e) => { if (e.target.matches && e.target.matches('[data-tours-off]')) { S().data.mods.help.toursOff = e.target.checked; App.h.persist(); } });

  // ---------------------------------------------------------------- feedback (the app sends NOTHING: it opens the user's email app / browser)
  let info = null;
  X.feedback = async () => {
    try { info = (await App.h.ipc(root.api.extInfo())); } catch (_) { info = { hasEmail: false, info: {} }; }
    const i = info.info || {}, lang = root.I18n.lang;
    root.UI.openModal({
      title: t('fb.title'), wide: true, noForm: true, cancel: t('close'),
      body: html`<p class="muted small">${t('fb.intro')}</p><div class="form-grid">
        <label class="fld"><span>${t('fb.type')}</span><select id="fb-type"><option value="idea">${t('fb.idea')}</option><option value="problem">${t('fb.problem')}</option><option value="question">${t('fb.question')}</option></select></label>
        <label class="fld"><span>${t('fb.email')}</span><input id="fb-email" type="email" maxlength="120" autocomplete="off" placeholder="${t('fb.emailPh')}"></label>
        <label class="fld wide"><span>${t('fb.message')}</span><textarea id="fb-msg" rows="5" maxlength="1500"></textarea></label>
        <label class="check wide"><input type="checkbox" id="fb-rep"> ${t('fb.attach')}</label></div>
        <p class="warn small">${t('fb.noFinance')}</p>
        <label class="fld"><span>${t('fb.preview')}</span><textarea id="fb-prev" class="report-box" rows="8" readonly></textarea></label>
        <div class="row-actions wrap"><button type="button" class="btn primary" data-fb="mail" ${info.hasEmail ? '' : 'disabled'}>${t('fb.mail')}</button><button type="button" class="btn" data-fb="github">${t('fb.github')}</button><button type="button" class="btn ghost" data-fb="copy">${t('fb.copy')}</button></div>
        ${info.hasEmail ? '' : html`<p class="muted small">${t('fb.noMail')}</p>`}`,
      onOpen(form) {
        const m = document.querySelector('.modal'), g = (id) => m.querySelector('#' + id);
        let rep = '';
        const label = () => ({ idea: t('fb.idea'), problem: t('fb.problem'), question: t('fb.question') }[g('fb-type').value]);
        const build = () => {
          const email = g('fb-email').value.trim();
          const text = `[${label()}]\n${g('fb-msg').value.trim()}\n\n${email ? t('fb.replyTo') + ': ' + email + '\n\n' : ''}---\nMyMoney ${i.version || ''} / ${i.os || ''} / ${lang}${g('fb-rep').checked && rep ? '\n\n' + rep : ''}`;
          g('fb-prev').value = text; return text;
        };
        m.addEventListener('input', build); m.addEventListener('change', async (e) => { if (e.target.id === 'fb-rep') { if (e.target.checked && !rep) { try { rep = (await App.h.ipc(root.api.reportBuild())).text; } catch (_) { rep = ''; } } build(); } });
        m.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-fb]'); if (!b) return; const text = build(), title = 'MyMoney ' + (i.version || '') + ': ' + label();
          if (b.dataset.fb === 'copy') { try { await navigator.clipboard.writeText(text); root.UI.toast(t('fb.copied'), 'ok'); } catch (_) { g('fb-prev').select(); root.UI.toast(t('fb.copyFail'), 'warn'); } }
          else { try { await App.h.ipc(root.api.extOpen(b.dataset.fb, title, text)); } catch (er) { App.h.errToast(er); } }
        });
        build();
      },
    });
  };

  // ---------------------------------------------------------------- error screen (calm, data is safe; the report is shown BEFORE it is saved)
  let shown = false, count = 0;
  function errorScreen() {
    if (shown || document.querySelector('.err-screen')) return; shown = true;
    const d = document.createElement('div'); d.className = 'err-screen'; d.setAttribute('role', 'alertdialog'); d.setAttribute('aria-modal', 'true'); d.setAttribute('aria-labelledby', 'err-t');
    d.innerHTML = html`<div class="err-card"><h2 id="err-t">${t('er.title')}</h2><p>${t('er.text')}</p><div id="err-more"></div>
      <div class="row"><button type="button" class="btn primary" data-er="restart">${t('er.restart')}</button><button type="button" class="btn" data-er="report">${t('er.report')}</button><button type="button" class="btn ghost" data-er="dismiss">${t('er.dismiss')}</button></div></div>`.s;
    document.body.appendChild(d); const f = d.querySelector('[data-er=restart]'); if (f) f.focus();
    d.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-er]'); if (!b) return;
      if (b.dataset.er === 'restart') { try { await root.api.appRelaunch(); } catch (_) { location.reload(); } }
      else if (b.dataset.er === 'dismiss') { d.remove(); shown = false; }
      else X.report(d.querySelector('#err-more'));
    });
  }
  /** Show the report text first; saving is a second, explicit step. host: element to draw in (default: a dialog). */
  X.report = async (host) => {
    let text = ''; try { text = (await App.h.ipc(root.api.reportBuild())).text; } catch (e) { text = String(e && e.message || e); }
    const box = html`<p class="small">${t('er.preview')}</p><textarea class="report-box" id="rep-text" readonly rows="10">${text}</textarea>
      <p class="muted small">${t('er.how')}</p><div class="row-actions wrap"><button type="button" class="btn primary" data-rep="save">${t('er.save')}</button><button type="button" class="btn ghost" data-rep="copy">${t('fb.copy')}</button><button type="button" class="btn ghost" data-act="feedback">${t('fb.title')}</button></div>`;
    const wire = (el) => el.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-rep]'); if (!b) return;
      if (b.dataset.rep === 'copy') { try { await navigator.clipboard.writeText(text); root.UI.toast(t('fb.copied'), 'ok'); } catch (_) { /* ignore */ } }
      else { try { const r = await root.api.reportSave(text); if (r && r.ok) root.UI.toast(t('er.saved'), 'ok'); } catch (_) { /* ignore */ } }
    });
    if (host) { host.innerHTML = box.s; wire(host); } else root.UI.openModal({ title: t('er.report'), wide: true, noForm: true, cancel: t('close'), body: box, onOpen() { wire(document.querySelector('.modal')); } });
  };
  const report = (e) => { try { root.api && root.api.logRenderer && root.api.logRenderer(e); } catch (_) { /* ignore */ } };
  root.addEventListener('error', (ev) => {
    if (/ResizeObserver/.test(ev.message || '')) return;
    report(ev.error || { name: 'Error', message: ev.message, stack: (ev.filename || '') + ':' + ev.lineno + ':' + ev.colno });
    if (++count >= 1 && S() && S().data && !S().locked) errorScreen();
  });
  root.addEventListener('unhandledrejection', (ev) => { const r = ev.reason; report(r && r.stack ? r : { name: 'Rejection', message: String(r && r.message || r) }); });
  if (root.api && root.api.onAppError) root.api.onAppError(() => { if (S() && S().data && !S().locked) errorScreen(); });

  Object.assign(App.ACT || (App.ACT = {}), { feedback: () => X.feedback(), 'help-home': () => App.help.home(), 'error-report': () => X.report(), 'a11y-open': () => App.h.go('settings') });
})(typeof window !== 'undefined' ? window : globalThis);
