/**
 * MyMoney authentication screens (renderer): register wizard (also used to migrate an existing install), login,
 * two-factor step, forgot password (recovery key), lost phone.
 *
 * The page NEVER holds a key, hash or the 2FA secret for longer than the screen that shows it: every check happens in the
 * main process. While any of these screens is visible the whole app is hidden (body.locked) and holds no data.
 * Everything shown is built with html`` (auto-escaped); the only DOM property set from non-literal data is img.src
 * (a data: URL made by the bundled QR library from the otpauth URI).
 */
(function (root) {
  'use strict';
  const { html, $, toast } = UI;
  const App = (root.App = root.App || {});
  const api = () => root.api, h = () => App.h;
  const ipc = (p) => h().ipc(p);
  let clockTimer = null, tickTimer = null, redraw = null;

  // ---------------------------------------------------------------- small helpers
  const LANGS = [['en', 'English'], ['fr', 'Français'], ['ar', 'العربية']];
  function setPrefs(lang, theme) {
    if (lang) { I18n.setLang(lang); UI.fmt.lang = lang; document.documentElement.lang = lang; document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'; }
    if (theme) document.documentElement.dataset.theme = theme;
    try { const p = JSON.parse(localStorage.getItem('mm-ui') || '{}'); if (lang) p.lang = lang; if (theme) p.theme = theme; localStorage.setItem('mm-ui', JSON.stringify(p)); } catch (_) { /* ignore */ }
  }
  const curLang = () => document.documentElement.lang || 'en';
  const curTheme = () => document.documentElement.dataset.theme || 'light';

  /** Draw a screen into the full-page overlay. Nothing of the app is visible or even present behind it. */
  function show(inner, redrawFn) {
    clearInterval(clockTimer); clearInterval(tickTimer); redraw = redrawFn || null;
    const st = App.S; st.locked = true; document.body.classList.add('locked');
    const el = $('#lock'); el.hidden = false;
    el.innerHTML = html`<div class="auth-wrap"><div class="auth-top"><select id="auth-lang" aria-label="Language">${LANGS.map(([k, n]) => html`<option value="${k}" ${curLang() === k ? 'selected' : ''}>${n}</option>`)}</select></div>${inner}</div>`.s;
    $('#auth-lang').addEventListener('change', (e) => { setPrefs(e.target.value); if (redraw) redraw(); });
    return el;
  }
  function hide() {
    clearInterval(clockTimer); clearInterval(tickTimer);
    const el = $('#lock'); el.hidden = true; el.innerHTML = '';
    App.S.locked = false; document.body.classList.remove('locked');
  }
  /** Disable the form and count down a lockout (the main process enforces it; this is only the display). */
  function countdown(ms, errEl, controls, key) {
    clearInterval(tickTimer); const end = Date.now() + ms;
    const tick = () => {
      const left = Math.ceil((end - Date.now()) / 1000);
      if (left <= 0) { clearInterval(tickTimer); errEl.textContent = ''; controls.forEach((c) => { c.disabled = false; }); if (controls[0]) controls[0].focus(); return; }
      errEl.textContent = t(key || 'lock.wait', { s: left }); controls.forEach((c) => { c.disabled = true; });
    };
    tick(); tickTimer = setInterval(tick, 250);
  }
  const eyeRow = (id, label, extra = '') => html`<div class="pw-row"><input type="password" id="${id}" autocomplete="off" spellcheck="false" maxlength="128" aria-label="${label}" ${raw(extra)}><button type="button" class="icon-btn" data-eye="${id}" aria-label="${t('a.show')}">👁</button></div>`;
  const raw = (s) => UI.raw(s);
  function bindEyes(scope) {
    scope.querySelectorAll('[data-eye]').forEach((b) => b.addEventListener('click', () => { const i = $('#' + b.dataset.eye, scope); i.type = i.type === 'password' ? 'text' : 'password'; }));
  }
  function bindCaps(input, warn) {
    const f = (e) => { if (e.getModifierState) warn.hidden = !e.getModifierState('CapsLock'); };
    input.addEventListener('keydown', f); input.addEventListener('keyup', f);
  }
  const clockHtml = () => html`<div class="clock muted small">${t('a.pcTime')}: <b id="pc-clock"></b></div>`;
  function startClock() {
    const set = () => { const c = $('#pc-clock'); if (c) c.textContent = new Date().toLocaleTimeString(curLang()); };
    set(); clockTimer = setInterval(set, 1000);
  }
  /** Six boxes: auto-advance, backspace goes back, paste fills all. onFull(code) is called when 6 digits are in. */
  function bindDigits(scope, onFull) {
    const boxes = [...scope.querySelectorAll('.digit')];
    const code = () => boxes.map((b) => b.value).join('');
    const fire = () => { const c = code(); if (/^\d{6}$/.test(c)) onFull(c); };
    boxes.forEach((b, i) => {
      b.addEventListener('input', () => { b.value = b.value.replace(/\D/g, '').slice(-1); if (b.value && boxes[i + 1]) boxes[i + 1].focus(); fire(); });
      b.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !b.value && boxes[i - 1]) { boxes[i - 1].focus(); boxes[i - 1].value = ''; } });
      b.addEventListener('paste', (e) => {
        e.preventDefault(); const d = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 6);
        d.split('').forEach((ch, k) => { if (boxes[k]) boxes[k].value = ch; }); if (boxes[Math.min(d.length, 5)]) boxes[Math.min(d.length, 5)].focus(); fire();
      });
    });
    return { code, clear: () => { boxes.forEach((b) => { b.value = ''; }); boxes[0].focus(); }, boxes };
  }
  const digitsHtml = () => html`<div class="digits" dir="ltr" role="group" aria-label="${t('a.code6')}">${[0, 1, 2, 3, 4, 5].map((i) => html`<input class="digit" inputmode="numeric" autocomplete="off" maxlength="1" aria-label="${i + 1}">`)}</div>`;

  // ---------------------------------------------------------------- password strength meter (main process decides)
  function bindMeter(scope, pwId, nameGetter, emailGetter) {
    const pw = $('#' + pwId, scope), bar = $('.meter-bar', scope), lab = $('.meter-label', scope), msg = $('.meter-msg', scope);
    let timer = null, seq = 0;
    const run = async () => {
      const v = pw.value, my = ++seq;
      if (!v) { bar.dataset.s = '0'; lab.textContent = ''; msg.textContent = ''; return; }
      const r = await api().checkPassword(v, nameGetter(), emailGetter()); if (my !== seq || !r.ok) return;
      bar.dataset.s = String(r.score); lab.textContent = t('a.str.' + r.label);
      msg.textContent = r.common ? t('a.pw.common') : r.personal ? t('a.pw.personal') : r.tooShort ? t('a.pw.short', { n: r.min }) : '';
    };
    pw.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 200); });
  }
  const meterHtml = () => html`<div class="meter"><div class="meter-bar" data-s="0"><span></span><span></span><span></span></div><span class="meter-label"></span></div><div class="meter-msg lock-err" role="status"></div>`;
  const reasonText = (er) => (er.code === 'WEAK' ? t('a.pw.' + (er.reason || 'short'), { n: 10 }) : er.code === 'HINT' ? t('a.hintHasPw') : h().errText(er));

  // ---------------------------------------------------------------- recovery key / backup codes display
  const grouped = (k) => html`<div class="rk-box" dir="ltr">${k}</div>`;
  function saveButtons() {
    return html`<div class="btn-row"><button type="button" class="btn ghost" data-sv="copy">📋 ${t('rk.copy')}</button><button type="button" class="btn ghost" data-sv="print">🖨 ${t('rk.print')}</button><button type="button" class="btn ghost" data-sv="file">💾 ${t('a.saveFile')}</button></div>`;
  }
  /** Copy / Print / Save as file for a secret shown once (recovery key or backup codes). */
  function bindSave(scope, text, fileName, isKey) {
    scope.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-sv]'); if (!b) return;
      try {
        if (b.dataset.sv === 'copy') { await ipc(api().copyText(text.replace(/\n/g, ' '))); toast(t('rk.copied'), 'ok'); }
        else if (b.dataset.sv === 'print') await ipc(isKey ? api().printRecoveryKey(text, curLang()) : api().printCodes(text.split('\n'), curLang()));
        else await ipc(api().saveTextFile(fileName, 'MyMoney\n\n' + text + '\n'));
      } catch (e) { h().errToast(e); }
    });
  }

  /** The recovery key after a recovery (forced, nothing else can be done until it is acknowledged). */
  function keyScreen(key, titleKey) {
    return new Promise((resolve) => {
      const draw = () => {
        const el = show(html`<form class="auth-card wide" autocomplete="off"><h2>${t(titleKey || 'a.newKeyTitle')}</h2>
          <div class="banner danger">${t('rk.warn')}</div>${grouped(key)}${saveButtons()}
          <label class="check"><input type="checkbox" id="k-ok"> ${t('a.keySavedCheck')}</label>
          <button class="btn primary full" type="submit" id="k-go" disabled>${t('a.continue')}</button></form>`, draw);
        bindSave(el, key, 'mymoney-recovery-key.txt', true);
        $('#k-ok', el).addEventListener('change', (e) => { $('#k-go', el).disabled = !e.target.checked; });
        $('form', el).addEventListener('submit', async (e) => { e.preventDefault(); try { await ipc(api().keySaved()); } catch (_) { /* ignore */ } resolve(); });
      };
      draw();
    });
  }

  // ---------------------------------------------------------------- LOGIN
  function loginScreen(st) {
    return new Promise((resolve) => {
      let quickMode = !!st.quick;
      const draw = () => {
        const el = show(html`<form class="auth-card" autocomplete="off"><div class="lock-ic">🔒</div><h2>MyMoney</h2>
          <p class="welcome">${st.name ? t('a.welcome', { name: st.name }) : t('lock.enter')}</p>
          ${quickMode ? html`<input type="password" id="l-pin" inputmode="numeric" maxlength="8" autocomplete="off" spellcheck="false" aria-label="PIN" placeholder="${t('a.quickPin')}">` : eyeRow('l-pw', t('a.password'))}
          <div class="caps" id="l-caps" hidden>⚠ ${t('a.caps')}</div>
          <div class="lock-err" id="l-err" role="alert"></div>
          <button class="btn primary full" type="submit" id="l-go">${t('lock.unlock')}</button>
          ${st.quick ? html`<button type="button" class="link" id="l-switch">${quickMode ? t('a.usePassword') : t('a.useQuick')}</button>` : ''}
          <button type="button" class="link" id="l-forgot">${t('a.forgot')}</button>
          ${st.tampered ? html`<div class="banner warn small">${t('a.tampered')}</div>` : ''}</form>`, draw);
        bindEyes(el);
        const input = $(quickMode ? '#l-pin' : '#l-pw', el), err = $('#l-err', el), go = $('#l-go', el);
        input.focus(); if (!quickMode) bindCaps(input, $('#l-caps', el));
        if (st.note) { err.textContent = st.note; st.note = null; }
        if (st.waitMs > 0) countdown(st.waitMs, err, [input, go]);
        const sw = $('#l-switch', el); if (sw) sw.addEventListener('click', () => { quickMode = !quickMode; draw(); });
        $('#l-forgot', el).addEventListener('click', () => resolve({ next: 'recover' }));
        $('form', el).addEventListener('submit', async (e) => {
          e.preventDefault(); const val = input.value; input.value = ''; if (!val) return;
          go.disabled = true;
          const r = quickMode ? await api().quickUnlock(val) : await api().unlock(val);
          if (r.ok) { resolve(r.need2fa ? { next: 'twofa', now: r.now } : { next: 'done', info: r }); return; }
          const er = r.error || {};
          go.disabled = false;
          if (er.code === 'LOCKED_OUT' || er.waitMs > 0) { st.waitMs = er.waitMs || 0; if (st.waitMs > 0) countdown(st.waitMs, err, [input, go]); else err.textContent = h().errText(er); return; }
          if (er.back) { st.quick = false; quickMode = false; st.name = st.name; draw(); $('#l-err').textContent = t('a.quickGone'); return; }
          err.textContent = er.code === 'BAD_SECRET' ? t('a.wrong') + (er.attemptsLeft != null && er.attemptsLeft <= 3 ? ' · ' + t('lock.attempts', { n: er.attemptsLeft }) : '') : h().errText(er);
          input.focus();
        });
      };
      draw();
    });
  }

  // ---------------------------------------------------------------- 2FA step
  function twofaScreen(st) {
    return new Promise((resolve) => {
      let backupMode = false, failed = false;
      const draw = () => {
        const el = show(html`<form class="auth-card" autocomplete="off"><div class="lock-ic">🔐</div><h2>${t('a.2faTitle')}</h2>
          <p class="muted">${backupMode ? t('a.backupHint') : t('a.2faHint')}</p>
          ${backupMode ? html`<input id="t-backup" class="backup-in" dir="ltr" maxlength="12" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX" aria-label="${t('a.backupCode')}">` : digitsHtml()}
          <div class="lock-err" id="t-err" role="alert"></div>
          ${failed ? html`<div class="banner warn small">${t('a.timeHelp')}</div>` : ''}
          ${clockHtml()}
          ${backupMode ? html`<button class="btn primary full" type="submit" id="t-go">${t('lock.unlock')}</button>` : html`<label class="check"><input type="checkbox" id="t-trust" ${st.safeAvailable ? '' : 'disabled'}> ${t('a.trust')}</label>`}
          <button type="button" class="link" id="t-switch">${backupMode ? t('a.useAuthenticator') : t('a.useBackup')}</button>
          <button type="button" class="link" id="t-lost">${t('a.lostPhone')}</button>
          <button type="button" class="link" id="t-back">${t('a.backPw')}</button></form>`, draw);
        startClock();
        const err = $('#t-err', el);
        const finish = async (promise) => {
          const r = await promise;
          if (r.ok) { resolve({ next: 'done', info: r }); return; }
          const er = r.error || {}; failed = true;
          if (er.back || er.code === 'LOCKED_OUT') { resolve({ next: 'login', msg: er.waitMs > 0 ? t('a.backLocked') : t('a.backFails') }); return; }
          draw(); $('#t-err').textContent = t('a.codeWrong') + (er.attemptsLeft != null ? ' · ' + t('lock.attempts', { n: er.attemptsLeft }) : '');
        };
        if (!backupMode) {
          const d = bindDigits(el, (code) => { const trust = $('#t-trust', el).checked; d.boxes.forEach((b) => { b.disabled = true; }); finish(api().verify2fa(code, trust)); });
          d.boxes[0].focus();
        } else {
          $('#t-backup', el).focus();
          $('form', el).addEventListener('submit', (e) => { e.preventDefault(); const v = $('#t-backup', el).value; if (v) finish(api().verifyBackupCode(v)); });
        }
        $('#t-switch', el).addEventListener('click', () => { backupMode = !backupMode; draw(); });
        $('#t-lost', el).addEventListener('click', async () => { await api().abort2fa(); resolve({ next: 'lost' }); });
        $('#t-back', el).addEventListener('click', async () => { await api().abort2fa(); resolve({ next: 'login' }); });
      };
      draw();
    });
  }

  // ---------------------------------------------------------------- forgot password
  function recoverScreen() {
    return new Promise((resolve) => {
      let lostBoth = false;
      const draw = () => {
        const el = show(html`<form class="auth-card" autocomplete="off"><div class="lock-ic">🔑</div><h2>${t('a.recoverTitle')}</h2>
          <p class="muted">${t('a.recoverHint')}</p>
          <input id="r-key" dir="ltr" maxlength="48" autocomplete="off" spellcheck="false" placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" aria-label="${t('lock.recoveryKey')}">
          <div class="lock-err" id="r-err" role="alert"></div>
          <button class="btn primary full" type="submit" id="r-go">${t('a.continue')}</button>
          <button type="button" class="link" id="r-lost">${t('a.lostKey')}</button>
          ${lostBoth ? html`<div class="banner danger">${t('a.lostBoth')}</div>` : ''}
          <button type="button" class="link" id="r-back">${t('lock.back')}</button></form>`, draw);
        $('#r-key', el).focus();
        $('#r-lost', el).addEventListener('click', () => { lostBoth = true; draw(); });
        $('#r-back', el).addEventListener('click', () => resolve({ next: 'login' }));
        $('form', el).addEventListener('submit', async (e) => {
          e.preventDefault(); const v = $('#r-key', el).value.trim(); if (!v) return;
          $('#r-go', el).disabled = true;
          const r = await api().recover(v); $('#r-go', el).disabled = false;
          if (r.ok) { resolve({ next: 'reset' }); return; }
          const er = r.error || {}; $('#r-err', el).textContent = er.waitMs > 0 ? t('lock.wait', { s: Math.ceil(er.waitMs / 1000) }) : er.code === 'BAD_SECRET' ? t('a.keyWrong') : h().errText(er);
        });
      };
      draw();
    });
  }
  /** After the recovery key was accepted: choose a new password. Returns {recoveryKey, need2fa, info?}. */
  function resetScreen() {
    return new Promise((resolve) => {
      const draw = () => {
        const el = show(html`<form class="auth-card" autocomplete="off"><h2>${t('rec.resetTitle')}</h2><p class="muted">${t('a.resetHint')}</p>
          ${eyeRow('n-pw', t('pin.new'))}${meterHtml()}${eyeRow('n-pw2', t('pin.again'))}
          <div class="lock-err" id="n-err" role="alert"></div>
          <button class="btn primary full" type="submit" id="n-go">${t('save')}</button></form>`, draw);
        bindEyes(el); bindMeter(el, 'n-pw', () => '', () => ''); $('#n-pw', el).focus();
        $('form', el).addEventListener('submit', async (e) => {
          e.preventDefault(); const a = $('#n-pw', el).value, b = $('#n-pw2', el).value, err = $('#n-err', el);
          if (a !== b) { err.textContent = t('pin.mismatch'); return; }
          $('#n-go', el).disabled = true; err.textContent = t('a.working');
          const r = await api().resetPassword(a); $('#n-go', el).disabled = false;
          if (r.ok) { resolve(r); return; }
          err.textContent = reasonText(r.error || {});
        });
      };
      draw();
    });
  }
  /** Lost phone AND backup codes: recovery key + password switch 2FA off (logged, announced, new recovery key). */
  function lostPhoneScreen() {
    return new Promise((resolve) => {
      const draw = () => {
        const el = show(html`<form class="auth-card wide" autocomplete="off"><div class="lock-ic">📱</div><h2>${t('a.lostPhoneTitle')}</h2>
          <p>${t('a.lostPhone1')}</p><div class="banner warn">${t('a.lostPhoneWarn')}</div>
          <label class="fld"><span>${t('lock.recoveryKey')}</span><input id="p-key" dir="ltr" maxlength="48" autocomplete="off" spellcheck="false"></label>
          <label class="fld"><span>${t('a.password')}</span>${eyeRow('p-pw', t('a.password'))}</label>
          <div class="lock-err" id="p-err" role="alert"></div>
          <button class="btn danger full" type="submit" id="p-go">${t('a.disable2fa')}</button>
          <button type="button" class="link" id="p-back">${t('lock.back')}</button></form>`, draw);
        bindEyes(el); $('#p-key', el).focus();
        $('#p-back', el).addEventListener('click', () => resolve({ next: 'login' }));
        $('form', el).addEventListener('submit', async (e) => {
          e.preventDefault(); const k = $('#p-key', el).value.trim(), pw = $('#p-pw', el).value; if (!k || !pw) return;
          $('#p-go', el).disabled = true;
          const r = await api().lostPhone(k, pw); $('#p-go', el).disabled = false;
          if (r.ok) { resolve({ next: 'done', info: r, key: r.recoveryKey }); return; }
          const er = r.error || {}; $('#p-err', el).textContent = er.waitMs > 0 ? t('lock.wait', { s: Math.ceil(er.waitMs / 1000) }) : er.code === 'BAD_SECRET' ? t('a.lostWrong') : h().errText(er);
        });
      };
      draw();
    });
  }

  // ---------------------------------------------------------------- REGISTER / MIGRATE WIZARD
  const CURRENCIES = ['MAD', 'EUR', 'USD', 'GBP', 'CAD', 'CHF', 'AED', 'SAR', 'DZD', 'TND', 'EGP', 'TRY', 'XOF'];
  /** "I already use MyMoney on another computer": pick a backup (cloud folder / USB), enter its password or recovery key, then sign in as usual. */
  function newPcScreen() {
    return new Promise((resolve) => {
      let token = '', picked = false, found = [];
      const draw = () => {
        const el = show(html`<form class="auth-card" autocomplete="off"><div class="lock-ic">💾</div><h2>${t('np.title')}</h2><p class="muted">${t('np.intro')}</p>
          ${!picked && found.length ? html`<h3>${t('np.found')}</h3><ul class="plain lv-list">${found.slice(0, 8).map((f) => html`<li class="mrow"><span class="grow"><b>${new Date(f.mtime).toLocaleString(window.I18n.lang, { dateStyle: 'medium', timeStyle: 'short' })}</b> <span class="muted small">· ${f.label} · ${Math.max(1, Math.round(f.size / 1024))} KB</span></span><button type="button" class="btn sm" data-npf="${f.i}">${t('rs.use')}</button></li>`)}</ul>` : ''}
          <button type="button" class="btn ghost full" id="np-pick">${t('np.pick')}</button>${picked ? html`<p class="banner ok" role="status">✓ ${t('np.file')}</p>` : ''}
          ${picked ? html`<label class="fld"><span>${t('np.secret')}</span><input id="np-sec" type="password" dir="ltr" maxlength="128" autocomplete="off" spellcheck="false"></label>` : ''}
          <div class="lock-err" id="np-err" role="alert"></div>
          ${picked ? html`<button class="btn primary full" type="submit" id="np-go">${t('np.go')}</button>` : ''}
          <button type="button" class="link" id="np-back">${t('lock.back')}</button></form>`, draw);
        $('#np-pick', el).addEventListener('click', async () => {
          const r = await api().newpcPick();
          if (r.ok) { token = r.token; picked = true; draw(); const i = $('#np-sec'); if (i) i.focus(); }
          else if (!(r.error && r.error.code === 'CANCELED') && !r.canceled) $('#np-err', el).textContent = h().errText(r.error || {});
        });
        [...el.querySelectorAll('[data-npf]')].forEach((b) => b.addEventListener('click', async () => {
          const r = await api().leaveStage(Number(b.dataset.npf));
          if (r.ok) { token = r.token; picked = true; draw(); const i = $('#np-sec'); if (i) i.focus(); } else $('#np-err', el).textContent = h().errText(r.error || {});
        }));
        $('#np-back', el).addEventListener('click', () => resolve({ next: 'back' }));
        $('form', el).addEventListener('submit', async (e) => {
          e.preventDefault(); const v = ($('#np-sec', el) || {}).value; if (!picked || !v) return;
          const b = $('#np-go', el); b.disabled = true;
          const r = await api().newpcApply(token, v); b.disabled = false;
          if (r.ok) return resolve({ next: 'login', msg: t('np.done') });
          const er = r.error || {}; $('#np-err', el).textContent = er.waitMs > 0 ? t('lock.wait', { s: Math.ceil(er.waitMs / 1000) }) : er.code === 'BAD_SECRET' ? t('a.wrong') : er.code === 'NO_ACCOUNT' ? t('np.old') : h().errText(er);
        });
      };
      draw();
      api().leaveFind().then((r) => { if (r && r.ok && r.list.length && !picked) { found = r.list; draw(); } }).catch(() => { /* no list: the file picker still works */ });
    });
  }
  function wizard(st) {
    return new Promise((resolve) => {
      const migrate = st.state === 'migrate';
      const steps = migrate ? [1, 2, 3, 4, 6] : [1, 2, 3, 4, 5, 6];
      const W = { i: 0, lang: curLang(), theme: curTheme(), name: '', email: '', hint: '', pw: '', key: null, legacyOk: !!st.legacyOk, tfa: null, mail: null, currency: 'MAD', salary: '', day: 28, employer: '', bank: '', cash: '' };
      const go = (i) => { W.i = Math.max(0, Math.min(steps.length - 1, i)); draw(); };
      const head = (title) => html`<div class="steps"><div class="progress" role="progressbar" aria-label="${t('a11y.progress')}" aria-valuemin="1" aria-valuemax="${steps.length}" aria-valuenow="${W.i + 1}"><span data-w="${((W.i + 1) / steps.length) * 100}"></span></div><div class="muted small">${t('a.step', { n: W.i + 1, m: steps.length })}</div></div><h2>${title}</h2>`;
      const nav = (opts = {}) => html`<div class="wiz-nav">${W.i > 0 ? html`<button type="button" class="btn ghost" data-nav="back">← ${t('a.back')}</button>` : '<span></span>'}<span class="grow"></span>${opts.skip ? html`<button type="button" class="btn ghost" data-nav="skip">${t('a.skip')}</button>` : ''}<button type="submit" class="btn primary" data-nav="next">${opts.next || t('a.next')} →</button></div>`;
      const wrap = (inner, rd) => show(html`<form class="auth-card wide wizard" autocomplete="off" novalidate>${inner}</form>`, rd || draw);
      const kind = () => steps[W.i];
      const bindNav = (el, onNext, onSkip) => {
        const f = $('form', el), b = $('[data-nav=back]', el), s = $('[data-nav=skip]', el);
        if (b) b.addEventListener('click', () => go(W.i - 1));
        if (s) s.addEventListener('click', () => (onSkip ? onSkip() : go(W.i + 1)));
        f.addEventListener('submit', (e) => { e.preventDefault(); onNext(); });
      };

      function draw() {
        const k = kind();
        if (k === 1) step1(); else if (k === 2) step2(); else if (k === 3) step3(); else if (k === 4) step4(); else if (k === 5) step5(); else step6();
      }
      // 1 - welcome
      function step1() {
        const needOld = migrate && !W.legacyOk;
        const el = wrap(html`${head(t('a.welcomeTitle'))}<p class="muted">${migrate ? t('a.migrateIntro') : t('a.welcomeIntro')}</p>
          <div class="fld"><span>${t('set.language')}</span><div class="seg">${LANGS.map(([k2, n]) => html`<button type="button" class="seg-btn ${W.lang === k2 ? 'on' : ''}" data-lang="${k2}">${n}</button>`)}</div></div>
          <div class="fld"><span>${t('set.theme')}</span><div class="seg">${['light', 'dark'].map((k2) => html`<button type="button" class="seg-btn ${W.theme === k2 ? 'on' : ''}" data-theme="${k2}">${t('set.' + k2)}</button>`)}</div></div>
          ${needOld ? html`<div class="banner warn">${st.legacy === 'enc' ? t('a.oldPw') : t('a.oldPin')}</div>${eyeRow('o-pw', st.legacy === 'enc' ? t('a.password') : 'PIN')}` : ''}
          <div class="lock-err" id="w-err" role="alert"></div>${nav()}${migrate ? '' : html`<p class="center"><button type="button" class="link" id="np-link">${t('np.link')}</button></p>`}`);
        bindEyes(el);
        const npl = $('#np-link', el); if (npl) npl.addEventListener('click', async () => { const x = await newPcScreen(); if (x.next === 'back') draw(); else resolve(x); });
        el.querySelectorAll('[data-lang]').forEach((b) => b.addEventListener('click', () => { W.lang = b.dataset.lang; setPrefs(W.lang, null); draw(); }));
        el.querySelectorAll('[data-theme]').forEach((b) => b.addEventListener('click', () => { W.theme = b.dataset.theme; setPrefs(null, W.theme); draw(); }));
        bindNav(el, async () => {
          if (needOld) {
            const v = $('#o-pw', el).value; if (!v) return;
            const r = await api().legacyUnlock(v);
            if (!r.ok) { const er = r.error || {}; $('#w-err', el).textContent = er.waitMs > 0 ? t('lock.wait', { s: Math.ceil(er.waitMs / 1000) }) : er.code === 'BAD_SECRET' ? t('a.wrong') : h().errText(er); return; }
            W.legacyOk = true;
          }
          go(1);
        });
      }
      // 2 - create account
      function step2() {
        const el = wrap(html`${head(t('a.createTitle'))}
          <div class="form-grid">
            <label class="fld wide"><span>${t('a.name')}</span><input id="a-name" maxlength="40" value="${W.name}" autocomplete="off"></label>
            <label class="fld wide"><span>${t('a.email')} <small class="muted">(${t('a.optional')})</small></span><input id="a-email" type="email" maxlength="254" value="${W.email}" autocomplete="off" dir="ltr"></label>
            <div class="fld wide"><span>${t('a.password')}</span>${eyeRow('a-pw', t('a.password'))}${meterHtml()}<small class="muted">${t('a.pwRule')}</small></div>
            <div class="fld wide"><span>${t('pin.again')}</span>${eyeRow('a-pw2', t('pin.again'))}</div>
            <label class="fld wide"><span>${t('a.hint')} <small class="muted">(${t('a.optional')})</small></span><input id="a-hint" maxlength="100" value="${W.hint}" autocomplete="off"><small class="warn-text">${t('a.hintWarn')}</small></label>
          </div><div class="lock-err" id="w-err" role="alert"></div>${nav()}`);
        bindEyes(el); const nameI = $('#a-name', el), emailI = $('#a-email', el); nameI.focus();
        $('#a-pw', el).value = W.pw; $('#a-pw2', el).value = W.pw;
        bindMeter(el, 'a-pw', () => nameI.value, () => emailI.value);
        bindNav(el, async () => {
          const err = $('#w-err', el), name = nameI.value.trim(), pw = $('#a-pw', el).value;
          if (!name) { err.textContent = t('a.nameReq'); return; }
          if (pw !== $('#a-pw2', el).value) { err.textContent = t('pin.mismatch'); return; }
          const btn = $('[data-nav=next]', el); btn.disabled = true; err.textContent = t('a.working');
          const r = await api().regCreate({ name, email: emailI.value.trim(), hint: $('#a-hint', el).value, password: pw, lang: W.lang });
          btn.disabled = false;
          if (!r.ok) { err.textContent = reasonText(r.error || {}); return; }
          Object.assign(W, { name, email: emailI.value.trim(), hint: $('#a-hint', el).value, pw, key: r.recoveryKey, keyOk: false, tfa: null });
          go(2);
        });
      }
      // 3 - recovery key
      function step3() {
        const groups = W.key.split('-');
        const el = wrap(html`${head(t('a.keyTitle'))}<div class="banner danger">${t('rk.warn')}</div>${grouped(W.key)}${saveButtons()}
          <p>${t('a.keyConfirm')}</p><div class="form-grid">
            <label class="fld"><span>${t('rk.group', { n: 7 })}</span><input id="k7" maxlength="4" dir="ltr" autocomplete="off" spellcheck="false" value="${W.keyOk ? groups[6] : ''}"></label>
            <label class="fld"><span>${t('rk.group', { n: 8 })}</span><input id="k8" maxlength="4" dir="ltr" autocomplete="off" spellcheck="false" value="${W.keyOk ? groups[7] : ''}"></label></div>
          <div class="lock-err" id="w-err" role="alert"></div>${nav()}`);
        bindSave(el, W.key, 'mymoney-recovery-key.txt', true); $('#k7', el).focus();
        bindNav(el, async () => {
          const r = await api().regVerifyKey($('#k7', el).value, $('#k8', el).value);
          if (!r.ok) { $('#w-err', el).textContent = t('rk.wrong'); return; }
          W.keyOk = true; go(3);
        });
      }
      // 4 - two-factor + Gmail app password
      function step4() {
        const tf = W.tfa || {}, mail = W.mail || {};
        const el = wrap(html`${head(t('a.2faSetup'))}
          <div class="banner info">${t('a.2faLimit')}</div>
          <section class="sub-card"><h3>${t('a.2faTitle')} <span class="pill ${tf.done ? 'on' : 'off'}">${tf.done ? t('sec.on') : t('sec.off')}</span></h3>
            ${tf.done ? html`<p class="income">✓ ${t('a.2faOn')}</p>${tf.codes ? backupCodesBlock(tf.codes) : ''}<label class="check"><input type="checkbox" id="bc-ok" ${tf.ack ? 'checked' : ''}> ${t('a.codesSaved')}</label>`
              : tf.secret ? twofaSetupBlock(tf) : html`<p class="muted">${t('a.2faWhy')}</p><button type="button" class="btn primary" id="tf-start">🔐 ${t('a.2faStart')}</button>`}
          </section>
          <section class="sub-card"><h3>${t('a.mailTitle')} <span class="pill ${mail.ok ? 'on' : 'off'}">${mail.ok ? t('sec.on') : t('sec.off')}</span></h3>
            <p class="muted small">${t('a.mailWhy')}</p>
            ${mail.ok ? html`<p class="income">✓ ${t('a.mailOk')}</p>` : html`<label class="fld"><span>${t('a.mailFrom')}</span><input id="m-from" type="email" dir="ltr" autocomplete="off" maxlength="254" value="${/@gmail\.com$/i.test(W.email) ? W.email : ''}" placeholder="name@gmail.com"></label><label class="fld"><span>${t('a.gmailPw')}</span>${eyeRow('m-pw', t('a.gmailPw'), 'dir="ltr"')}</label>
              <div class="btn-row"><button type="button" class="btn primary" id="m-send">✉ ${t('a.mailSend')}</button><button type="button" class="link" id="m-help">${t('a.gmailHelpLink')}</button></div>
              <div class="lock-err" id="m-err" role="alert"></div>${mailHelp()}`}
          </section>
          <div class="lock-err" id="w-err" role="alert"></div>${nav({ skip: !tf.done && !mail.ok })}`);
        bindEyes(el);
        const st1 = $('#tf-start', el); if (st1) st1.addEventListener('click', async () => { const r = await api().regTotpBegin(); if (!r.ok) { h().errToast(new Error(h().errText(r.error))); return; } W.tfa = { secret: r.secret, uri: r.uri }; draw(); });
        if (tf.secret && !tf.done) {
          qrInto($('#qr-img', el), tf.uri); startClock();
          const confirm = async (code) => {
            const r = await api().regTotpConfirm(code);
            if (r.ok) { W.tfa = { done: true, codes: r.codes, ack: false }; draw(); return; }
            $('#tf-err', el).textContent = t('a.codeWrong'); $('#tf-help', el).hidden = false; d.clear();
          };
          const d = bindDigits(el, confirm);
        }
        if (tf.done && tf.codes) { bindSave(el, tf.codes.join('\n'), 'mymoney-backup-codes.txt', false); const ck = $('#bc-ok', el); if (ck) ck.addEventListener('change', () => { tf.ack = ck.checked; }); }
        const ms = $('#m-send', el);
        if (ms) { ms.addEventListener('click', async () => {
          const v = $('#m-pw', el).value, fr = $('#m-from', el).value.trim(); if (!v || !fr) { $('#m-err', el).textContent = t('a.mailNeedBoth'); return; } ms.disabled = true; $('#m-err', el).textContent = t('a.mailSending');
          const r = await api().regMail(v, fr); ms.disabled = false;
          if (r.ok) { W.mail = { ok: true }; draw(); } else $('#m-err', el).textContent = t('mail.err.' + ((r.error && r.error.mailCode) || 'other'));
        }); $('#m-help', el).addEventListener('click', () => api().openGmailHelp()); }
        bindNav(el, () => {
          if (tf.done && !tf.ack) { $('#w-err', el).textContent = t('a.codesAckReq'); return; }
          go(W.i + 1);
        }, () => go(W.i + 1));
      }
      // 5 - basic setup (new installs only)
      function step5() {
        const el = wrap(html`${head(t('a.setupTitle'))}<p class="muted">${t('a.setupHint')}</p><div class="form-grid">
          <label class="fld"><span>${t('set.currency')}</span><select id="s-cur">${CURRENCIES.map((c) => html`<option ${W.currency === c ? 'selected' : ''}>${c}</option>`)}</select></label>
          <label class="fld"><span>${t('sal.amount')}</span><input id="s-sal" type="number" min="0" step="0.01" value="${W.salary}"></label>
          <label class="fld"><span>${t('sal.day')}</span><input id="s-day" type="number" min="1" max="31" value="${W.day}"></label>
          <label class="fld"><span>${t('sal.employer')}</span><input id="s-emp" maxlength="60" value="${W.employer}"></label>
          <label class="fld"><span>${t('a.openBank')}</span><input id="s-bank" type="number" step="0.01" value="${W.bank}"></label>
          <label class="fld"><span>${t('a.openCash')}</span><input id="s-cash" type="number" step="0.01" value="${W.cash}"></label></div>
          <div class="lock-err" id="w-err" role="alert"></div>${nav({ skip: true })}`);
        const grab = () => Object.assign(W, { currency: $('#s-cur', el).value, salary: $('#s-sal', el).value, day: $('#s-day', el).value, employer: $('#s-emp', el).value, bank: $('#s-bank', el).value, cash: $('#s-cash', el).value });
        bindNav(el, () => {
          grab(); const bad = [W.salary, W.bank, W.cash].some((v) => v !== '' && (!isFinite(Number(v)) || Math.abs(Number(v)) > 1e9));
          if (bad || (W.salary !== '' && !(Number(W.day) >= 1 && Number(W.day) <= 31))) { $('#w-err', el).textContent = t('err.amount'); return; }
          go(W.i + 1);
        }, () => { Object.assign(W, { salary: '', bank: '', cash: '' }); go(W.i + 1); });
      }
      // 6 - done: this is where everything is written (after a safety backup, with verification and automatic rollback)
      function step6() {
        const el = wrap(html`${head(t('a.doneTitle'))}<div class="done-ic">✅</div><p>${migrate ? t('a.doneMigrate') : t('a.doneNew')}</p>
          <ul class="ticks"><li>${t('a.doneEnc')}</li><li>${W.tfa && W.tfa.done ? t('a.done2fa') : t('a.done2faNo')}</li><li>${W.mail && W.mail.ok ? t('a.doneMail') : t('a.doneMailNo')}</li></ul>
          <div class="lock-err" id="w-err" role="alert"></div>
          <div class="wiz-nav"><button type="button" class="btn ghost" data-nav="back">← ${t('a.back')}</button><span class="grow"></span><button type="submit" class="btn primary" id="w-fin">${t('a.open')}</button></div>`);
        $('[data-nav=back]', el).addEventListener('click', () => go(W.i - 1));
        $('form', el).addEventListener('submit', async (e) => {
          e.preventDefault(); const b = $('#w-fin', el), err = $('#w-err', el); b.disabled = true; err.textContent = t('a.securing');
          const r = await api().regCommit(migrate ? null : buildDoc());
          if (r.ok) { W.pw = ''; resolve({ next: 'done', info: r }); return; }
          b.disabled = false; err.textContent = (r.error && r.error.code === 'MIGRATION' ? t('a.migFail') + ' ' : '') + h().errText(r.error || {});
        });
      }
      function buildDoc() {
        const d = Core.newData(), today = Core.today();
        d.settings.lang = W.lang; d.settings.theme = W.theme; d.settings.currency = W.currency;
        const bank = d.accounts.find((a) => a.type === 'bank'), cash = d.accounts.find((a) => a.type === 'cash');
        if (bank && W.bank !== '') bank.opening = Core.round2(Number(W.bank)); if (cash && W.cash !== '') cash.opening = Core.round2(Number(W.cash));
        if (W.salary !== '' && Number(W.salary) > 0) {
          const day = Math.round(Number(W.day)); d.settings.payday = day;
          d.recurring.push({ id: Core.uid(), type: 'income', categoryId: 'c_salary', note: t('cat.salary'), method: 'bank', start: today.slice(0, 8) + '01', end: '', lastGenerated: null, isSalary: true, amount: Core.round2(Number(W.salary)), day, employer: W.employer.trim().slice(0, 60), accountId: bank ? bank.id : d.accounts[0].id });
          Core.generateRecurring(d, today);
        }
        return d;
      }
      function twofaSetupBlock(tf) {
        return html`<div class="qr-row"><img id="qr-img" class="qr" alt="QR" width="180" height="180"><div><p class="muted small">${t('a.qrHint')}</p><div class="secret" dir="ltr">${tf.secret}</div>${clockHtml()}</div></div>
          <p>${t('a.enter6')}</p>${digitsHtml()}<div class="lock-err" id="tf-err" role="alert"></div><div class="banner warn small" id="tf-help" hidden>${t('a.timeHelp')}</div>`;
      }
      const mailHelp = () => html`<details class="help"><summary>${t('a.gmailHelpTitle')}</summary><ol><li>${t('a.gh1')}</li><li>${t('a.gh2')}</li><li>${t('a.gh3')}</li><li>${t('a.gh4')}</li></ol></details>`;
      draw();
    });
  }
  /** Backup codes block (shown once). */
  function backupCodesBlock(codes) {
    return html`<div class="banner warn small">${t('a.codesWarn')}</div><div class="codes" dir="ltr">${codes.map((c) => html`<code>${c}</code>`)}</div>${saveButtons()}`;
  }
  /** QR code made locally by the bundled library: nothing leaves the machine. */
  function qrInto(img, uri) {
    try { const q = root.qrcode(0, 'M'); q.addData(uri); q.make(); img.src = q.createDataURL(5, 2); } catch (e) { img.alt = 'QR'; }
  }

  // ---------------------------------------------------------------- the controller
  /** Show whatever screen is needed until the user is fully logged in. Resolves with {since, notices, ...}. */
  async function run(msg) {
    let note = msg || null;
    for (let guard = 0; guard < 200; guard++) {
      const st = await ipc(api().getAuthStatus()); App.S.auth = st;
      if (st.state === 'unlocked') { hide(); return { }; }
      let r;
      if (st.state === 'register' || st.state === 'migrate') r = await wizard(st);
      else if (st.state === 'login') { st.note = note; r = await loginScreen(st); }
      else if (st.state === 'twofa') r = await twofaScreen(st);
      else if (st.state === 'reset') { const rr = await resetScreen(); r = rr.need2fa ? { next: 'twofa-after', key: rr.recoveryKey } : { next: 'done', info: rr, key: rr.recoveryKey }; }
      else r = { next: 'login' };
      note = null;
      if (r.next === 'recover') { await recoverScreen(); continue; }
      if (r.next === 'lost') { const x = await lostPhoneScreen(); if (x.next === 'done') { hide(); await keyScreenAfter(x.key); return x.info; } continue; }
      if (r.next === 'twofa-after') { pendingKey = r.key; continue; }
      if (r.next === 'done') { hide(); if (r.key) await keyScreenAfter(r.key); else if (pendingKey) { const k = pendingKey; pendingKey = null; await keyScreenAfter(k); } return r.info || {}; }
      if (r.next === 'login' && r.msg) note = r.msg;
    }
    return {};
  }
  let pendingKey = null;
  /** The new recovery key must be shown (and acknowledged) before anything else, even though login already succeeded. */
  async function keyScreenAfter(key) {
    App.S.locked = true; document.body.classList.add('locked');
    await keyScreen(key); hide();
  }

  /** The main process locked us (idle, sleep, Ctrl+L, tray, session expired): wipe the page, then run the login again. */
  async function enterLock() {
    const st = App.S; if (st.locked) return;
    st.locked = true; st.data = null; st.sec = null;
    document.body.classList.add('locked');
    UI.closeAllModals(); $('#modal-root').replaceChildren(); $('#view').replaceChildren(); $('#toasts').replaceChildren();
    App.secure.revokeBlobs(); if (App.inv && App.inv.reset) App.inv.reset(); if (App.mods && App.mods.reset) App.mods.reset(); if (App.help && App.help.reset) App.help.reset(); if (App.tour && App.tour.stop) App.tour.stop(false); if (App.undo) App.undo.clear();
    const info = await run(); st.loginInfo = info;
    await h().loadData();
    App.secure.showLoginNotices(info);
  }

  App.auth = { run, enterLock, setPrefs };
})(window);
