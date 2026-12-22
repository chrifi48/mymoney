/**
 * MyMoney security UI (renderer): the Security settings page (account, two-factor, recovery key, locking, email alerts,
 * activity log, security score), the "since your last visit" banners, backup / restore with preview, and receipts.
 *
 * The renderer never holds a key, hash, 2FA secret or App Password: it only sends what the user typed to the main
 * process (which does the cryptography, the lockout and the validation) and shows the answer. Every sensitive change
 * asks for the password again (and a 2FA code when 2FA is on). Everything shown is built with html`` (escaped).
 */
(function (root) {
  'use strict';
  const { html, $, toast, openModal, confirmBox, dateFmt } = UI;
  const App = (root.App = root.App || {});
  const S = () => App.S, h = () => App.h, api = () => root.api;
  const curLang = () => document.documentElement.lang || 'en';

  /** Load the (non-secret) security preferences + account summary from the main process. */
  async function refresh() { const r = await h().ipc(api().getSecurity()); S().sec = r.sec; S().dataPath = r.sec.dataPath; }
  const reloadSec = async () => { await refresh(); h().render(); };
  const pinFields = (...pairs) => pairs.map(([name, label]) => h().fld(label, html`<input type="password" name="${name}" autocomplete="off" spellcheck="false" maxlength="128">`, 'wide'));
  const guard = (fn) => async (...a) => { try { return await fn(...a); } catch (e) { return h().fail(e.message); } };
  const fmtTime = (ms) => (ms ? new Date(ms).toLocaleString(curLang(), { dateStyle: 'medium', timeStyle: 'short' }) : '—');
  const revokeBlobs = () => { blobs.forEach((u) => URL.revokeObjectURL(u)); blobs.clear(); };
  const blobs = new Set();

  /** The data file is damaged / was modified (GCM tag or schema check failed). Offer the last good backup. */
  function loadFailed(e) {
    return new Promise((resolve) => {
      const can = !!(e.info && e.info.canRestore);
      openModal({
        title: t('load.title'), persistent: true, cancel: false, submit: can ? t('load.restore') : false,
        body: html`<p>${e.code === 'DAMAGED' ? t('load.damaged') : t('load.invalid')}</p><p class="muted small">${can ? t('load.canRestore') : t('load.noBackup')}</p>
          <button type="button" class="btn ghost" data-quit>${t('load.close')}</button>`,
        onOpen(form) { form.addEventListener('click', (ev) => { if (ev.target.closest('[data-quit]')) window.close(); }); },
        async onSubmit() {
          try { await h().ipc(api().restoreLastGoodBackup()); toast(t('restored'), 'ok'); resolve(); }
          catch (er) { return h().fail(er.message); }
        },
      });
    });
  }

  // ======================================================================
  // Re-authentication: password (+ 2FA code when on) before any sensitive change
  // ======================================================================
  const tfaOn = () => !!(S().sec && S().sec.twofa);
  function proofFields() {
    return html`${pinFields(['pw', t('a.currentPw')])}${tfaOn() ? h().fld(t('a.code6'), html`<input name="code" inputmode="numeric" autocomplete="off" maxlength="12" dir="ltr">`, 'wide') : ''}${tfaOn() ? html`<p class="muted small wide">${t('a.proofHint')}</p>` : ''}`;
  }
  const readProof = (fd) => ({ password: String(fd.get('pw') || ''), code: String(fd.get('code') || '').trim() });
  /** Ask for the proof (and extra fields), run fn(proof, fd). An error stays inside the dialog. */
  function withProof(titleKey, fn, o = {}) {
    openModal({
      title: t(titleKey), submit: o.submit || t('save'), cancel: t('cancel'),
      body: html`${o.intro ? html`<p class="muted">${o.intro}</p>` : ''}<div class="form-grid">${o.extra || ''}${proofFields()}</div>`,
      async onSubmit(fd) { try { await fn(readProof(fd), fd); } catch (e) { return h().fail(e.message + (e.info && e.info.attemptsLeft != null && e.info.attemptsLeft <= 3 ? ' · ' + t('lock.attempts', { n: e.info.attemptsLeft }) : '')); } },
    });
  }

  // ======================================================================
  // Recovery key / backup codes (shown once)
  // ======================================================================
  const grouped = (k) => html`<div class="rk-box" dir="ltr">${k}</div>`;
  const saveButtons = () => html`<div class="btn-row"><button type="button" class="btn ghost" data-sv="copy">📋 ${t('rk.copy')}</button><button type="button" class="btn ghost" data-sv="print">🖨 ${t('rk.print')}</button><button type="button" class="btn ghost" data-sv="file">💾 ${t('a.saveFile')}</button></div>`;
  function bindSave(scope, text, fileName, isKey) {
    scope.addEventListener('click', async (ev) => {
      const b = ev.target.closest('[data-sv]'); if (!b) return;
      try {
        if (b.dataset.sv === 'copy') { await h().ipc(api().copyText(text.replace(/\n/g, ' '))); toast(t('rk.copied'), 'ok'); }
        else if (b.dataset.sv === 'print') await h().ipc(isKey ? api().printRecoveryKey(text, curLang()) : api().printCodes(text.split('\n'), curLang()));
        else await h().ipc(api().saveTextFile(fileName, 'MyMoney\n\n' + text + '\n'));
      } catch (e) { h().errToast(e); }
    });
  }
  /** Persistent: cannot be dismissed until the user confirms having saved it. */
  function showSecretOnce({ title, warn, text, display, fileName, isKey, onDone }) {
    return new Promise((resolve) => {
      openModal({
        title, persistent: true, cancel: false, submit: t('a.continue'),
        body: html`<div class="banner danger">${warn}</div>${display}${saveButtons()}<label class="check"><input type="checkbox" name="ok"> ${t(isKey ? 'a.keySavedCheck' : 'a.codesSaved')}</label>`,
        onOpen(form) { bindSave(form, text, fileName, isKey); },
        async onSubmit(fd) { if (!fd.get('ok')) return h().fail(t(isKey ? 'a.keySavedCheck' : 'a.codesAckReq')); if (onDone) await onDone(); resolve(); },
      });
    });
  }
  const showKey = (key) => showSecretOnce({ title: t('a.newKeyTitle'), warn: t('rk.warn'), text: key, display: grouped(key), fileName: 'mymoney-recovery-key.txt', isKey: true, onDone: async () => { await h().ipc(api().keySaved()); await reloadSec(); } });
  const showCodes = (codes) => showSecretOnce({ title: t('a.codesTitle'), warn: t('a.codesWarn'), text: codes.join('\n'), display: html`<div class="codes" dir="ltr">${codes.map((c) => html`<code>${c}</code>`)}</div>`, fileName: 'mymoney-backup-codes.txt', isKey: false, onDone: reloadSec });

  // ======================================================================
  // Account actions
  // ======================================================================
  const editProfile = () => openModal({
    title: t('a.profile'), submit: t('save'), cancel: t('cancel'),
    body: html`<div class="form-grid">${h().fld(t('a.name'), html`<input name="name" maxlength="40" value="${S().sec.name}">`, 'wide')}${h().fld(t('a.hint'), html`<input name="hint" maxlength="100" value="${S().sec.hint}">`, 'wide')}<p class="warn-text wide small">${t('a.hintWarn')}</p></div>`,
    onSubmit: guard(async (fd) => { await h().ipc(api().setProfile({ name: String(fd.get('name') || ''), hint: String(fd.get('hint') || '') })); toast(t('saved'), 'ok'); await reloadSec(); }),
  });
  const changePassword = () => withProof('a.changePw', async (proof, fd) => {
    const a = String(fd.get('np') || ''), b = String(fd.get('np2') || '');
    if (a !== b) throw new Error(t('pin.mismatch'));
    try { await h().ipc(api().changePassword(proof, a)); } catch (e) { throw new Error(e.code === 'WEAK' ? t('a.pw.' + ((e.info && e.info.reason) || 'short'), { n: 10 }) : e.message); }
    toast(t('saved'), 'ok'); await reloadSec();
  }, { extra: pinFields(['np', t('pin.new')], ['np2', t('pin.again')]), intro: t('a.pwRule') });
  const regenKey = () => withProof('sec.regen', async (proof) => { const r = await h().ipc(api().regenerateRecoveryKey(proof)); await refresh(); await showKey(r.recoveryKey); h().render(); }, { intro: t('rk.regenHint'), submit: t('sec.regen') });

  // ---- two-factor ----
  /** Show the QR + secret and ask for the first code. Used for "turn on" and for "reset authenticator". */
  function tfaSetupModal(info, isReset) {
    return new Promise((resolve) => {
      let timer = null;
      openModal({
        title: t(isReset ? 'a.2faReset' : 'a.2faSetup'), submit: t('a.verify'), cancel: t('cancel'), wide: true, onClose: () => { clearInterval(timer); resolve(); },
        body: html`<div class="banner info small">${t('a.2faLimit')}</div><div class="qr-row"><img id="qr-img" class="qr" alt="QR" width="180" height="180"><div><p class="muted small">${t('a.qrHint')}</p><div class="secret" dir="ltr">${info.secret}</div><div class="clock muted small">${t('a.pcTime')}: <b id="pc-clock"></b></div></div></div>
          <div class="form-grid">${h().fld(t('a.enter6'), html`<input name="code" inputmode="numeric" maxlength="8" autocomplete="off" dir="ltr">`, 'wide')}</div><div class="banner warn small">${t('a.timeHelp')}</div>`,
        onOpen(form) {
          try { const q = root.qrcode(0, 'M'); q.addData(info.uri); q.make(); $('#qr-img', form).src = q.createDataURL(5, 2); } catch (_) { /* text secret still works */ }
          const set = () => { const c = $('#pc-clock', form); if (c) c.textContent = new Date().toLocaleTimeString(curLang()); }; set(); timer = setInterval(set, 1000);
        },
        async onSubmit(fd) {
          try { const r = await h().ipc(api().tfaConfirm(String(fd.get('code') || ''))); clearInterval(timer); await refresh(); await showCodes(r.codes); h().render(); toast(t('a.2faOn'), 'ok'); }
          catch (e) { return h().fail(e.code === 'BAD_CODE' ? t('a.codeWrong') + ' · ' + t('a.timeHelpShort') : e.message); }
        },
      });
    });
  }
  const tfaEnable = () => withProof('a.2faSetup', async (proof) => { const info = await h().ipc(api().tfaBegin(proof)); await tfaSetupModal(info, false); }, { intro: t('a.2faWhy'), submit: t('a.continue') });
  const tfaReset = () => withProof('a.2faReset', async (proof) => { const info = await h().ipc(api().tfaBegin(proof)); await tfaSetupModal(info, true); }, { intro: t('a.2faResetHint'), submit: t('a.continue') });
  const tfaDisable = () => withProof('a.2faDisable', async (proof) => { await h().ipc(api().tfaDisable(proof)); toast(t('saved'), 'ok'); await reloadSec(); }, { intro: t('a.2faDisableHint'), submit: t('a.disable2fa') });
  const tfaCodes = () => withProof('a.codesRegen', async (proof) => { const r = await h().ipc(api().tfaRegenerateCodes(proof)); await showCodes(r.codes); }, { intro: t('a.codesRegenHint'), submit: t('a.codesRegen') });
  const trustRevoke = async () => { try { await h().ipc(api().revokeTrusted()); toast(t('saved'), 'ok'); await reloadSec(); } catch (e) { h().errToast(e); } };

  // ---- quick unlock ----
  const quickSet = () => openModal({
    title: t('a.quickSet'), submit: t('save'), cancel: t('cancel'),
    body: html`<p class="muted small">${t('a.quickHint')}</p><div class="form-grid">${pinFields(['pin', t('a.quickPin')], ['pw', t('a.currentPw')])}</div>`,
    onSubmit: guard(async (fd) => { const pin = String(fd.get('pin') || ''); if (!/^\d{4,8}$/.test(pin)) return h().fail(t('a.quickRule')); await h().ipc(api().setQuickPin(pin, String(fd.get('pw') || ''))); toast(t('saved'), 'ok'); await reloadSec(); }),
  });
  const quickRemove = async () => { try { await h().ipc(api().removeQuickPin()); toast(t('saved'), 'ok'); await reloadSec(); } catch (e) { h().errToast(e); } };

  // ---- email alerts ----
  const mailSettings = () => {
    const m = S().sec.mail;
    withProof('a.mailTitle', async (proof, fd) => { await h().ipc(api().saveMail({ enabled: !!fd.get('en'), from: String(fd.get('from') || '').trim(), to: String(fd.get('to') || '').trim() }, proof)); toast(t('saved'), 'ok'); await reloadSec(); }, {
      extra: html`${h().fld(t('a.mailTo'), html`<input name="to" type="email" dir="ltr" value="${m.to}" maxlength="254">`, 'wide')}${h().fld(t('a.mailFrom'), html`<input name="from" type="email" dir="ltr" value="${m.from}" maxlength="254">`, 'wide')}<label class="check wide"><input type="checkbox" name="en" ${m.enabled ? 'checked' : ''}> ${t('a.mailOn')}</label>`,
    });
  };
  const mailPass = () => {
    withProof('a.gmailPwTitle', async (proof, fd) => {
      try { await h().ipc(api().setMailPassword(String(fd.get('app') || ''), proof, String(fd.get('gfrom') || '').trim())); }
      catch (e) { if (e.code === 'MAIL') { await reloadSec(); throw new Error(t('mail.err.' + ((e.info && e.info.mailCode) || 'other'))); } throw e; }
      toast(t('a.mailOk'), 'ok'); await reloadSec();
    }, {
      intro: t('a.mailWhy'),
      extra: html`${h().fld(t('a.mailFrom'), html`<input type="email" name="gfrom" dir="ltr" value="${S().sec.mail.from}" placeholder="name@gmail.com" maxlength="254">`, 'wide')}${h().fld(t('a.gmailPw'), html`<input type="password" name="app" dir="ltr" autocomplete="off" spellcheck="false" maxlength="80">`, 'wide')}<div class="wide"><button type="button" class="link" data-help>${t('a.gmailHelpLink')}</button><details class="help"><summary>${t('a.gmailHelpTitle')}</summary><ol><li>${t('a.gh1')}</li><li>${t('a.gh2')}</li><li>${t('a.gh3')}</li><li>${t('a.gh4')}</li></ol></details></div>`,
    });
    const f = document.querySelector('.modal form'); if (f) f.addEventListener('click', (e) => { if (e.target.closest('[data-help]')) api().openGmailHelp(); });
  };
  const mailTest = async () => {
    toast(t('a.mailSending'), 'ok');
    try { await h().ipc(api().testMail()); toast(t('a.mailOk'), 'ok'); } catch (e) { toast(e.code === 'MAIL' ? t('mail.err.' + ((e.info && e.info.mailCode) || 'other')) : e.message, 'danger'); }
    await reloadSec();
  };

  // ---- activity log ----
  const logDetail = (e) => {
    const m = e.meta || {};
    if (e.type === 'backup.used') return t('a.log.left', { n: m.left });
    if (e.type === 'lockout') return t('a.log.attempts', { n: m.n });
    if (e.type.startsWith('email.') && m.t) return t('a.log.mailType', { x: t('log.mail.' + m.t) }) + (m.c ? ' · ' + t('mail.err.' + m.c) : '');
    if (e.type === 'email.settings') return m.on ? t('sec.on') : t('sec.off');
    return '';
  };
  async function viewActivity() {
    let r; try { r = await h().ipc(api().getLog()); } catch (e) { return h().errToast(e); }
    const draw = (rows) => html`<div class="log-list">${rows.length ? rows.map((e) => html`<div class="log-row ${/failed|lockout|tamper|recovery|\.off|reset/.test(e.type) ? 'bad' : ''}"><span class="log-t">${fmtTime(e.t)}</span><span class="grow"><b>${t('log.' + e.type)}</b> <span class="muted small">${logDetail(e)}</span></span>${e.retry ? html`<button type="button" class="btn ghost sm" data-retry="${e.meta.id}">${t('a.retry')}</button>` : ''}</div>`) : html`<p class="muted">${t('a.log.none')}</p>`}</div>`;
    openModal({
      title: t('a.activity'), cancel: t('close'), submit: false, wide: true,
      body: html`<p class="muted small">${t('a.log.keep')}</p><div id="log-box">${draw(r.log)}</div>`,
      onOpen(form) {
        form.addEventListener('click', async (ev) => {
          const b = ev.target.closest('[data-retry]'); if (!b) return;
          try { await h().ipc(api().retryMail(b.dataset.retry)); toast(t('a.retrying'), 'ok'); } catch (e) { h().errToast(e); }
        });
      },
    });
  }

  // ======================================================================
  // Security settings card
  // ======================================================================
  const daysSince = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 86400000 : Infinity);
  /** The checklist: each failing item has a button that fixes it. */
  function checklist(s) {
    return [
      { k: 'pw', ok: s.pwScore >= 3, fix: 'change-pw' },
      { k: 'tfa', ok: s.twofa, fix: 'tfa-enable' },
      { k: 'codes', ok: s.twofa && s.backupLeft >= 3, fix: s.twofa ? 'tfa-codes' : 'tfa-enable' },
      { k: 'backup', ok: daysSince(s.lastBackup) <= 7, fix: 'backup' },
      { k: 'key', ok: s.recoverySaved, fix: 'key-regen' },
      { k: 'mail', ok: s.mail.enabled && s.mail.lastOk === true, fix: s.mail.hasPass ? 'mail-test' : 'mail-pass' },
    ];
  }
  const sub = (title, body, pill) => html`<h3 class="sub">${title}${pill ? html` <span class="pill ${pill[0] ? 'on' : 'off'}">${pill[1]}</span>` : ''}</h3>${body}`;
  function card() {
    const s = S().sec;
    if (!s) return html`<section class="card"><h2>${t('set.security')}</h2></section>`;
    const items = checklist(s), score = items.filter((i) => i.ok).length, m = s.mail;
    const bk = s.lastBackup ? dateFmt(s.lastBackup.slice(0, 10)) + ' · ' + t(s.lastBackupEncrypted ? 'sec.backupEnc' : 'sec.backupPlain') : t('sec.noBackup');
    const mailState = !m.hasPass ? t('a.mailNoPw') : m.lastOk === false ? t('mail.err.' + (m.lastCode || 'other')) : m.lastOk ? t('a.mailLastOk', { d: fmtTime(m.lastAt) }) : t('a.mailUntested');
    return html`<section class="card seccard wide-card"><h2>${t('set.security')}</h2>
      <div class="score"><b>${t('sec.score')}: ${score}/${items.length}</b><div class="bar"><span class="${score >= 5 ? 'ok' : score >= 3 ? 'warn' : 'over'}" data-w="${(score / items.length) * 100}"></span></div></div>
      <ul class="checks">${items.map((i) => html`<li class="${i.ok ? 'good' : 'bad'}"><span>${i.ok ? '✓' : '✗'}</span><span class="grow">${t('a.i.' + i.k)}</span>${!i.ok && i.fix ? html`<button class="btn ghost sm" data-act="${i.fix}">${t('sec.fix')}</button>` : ''}</li>`)}</ul>
      ${sub(t('a.account'), html`<p>${s.name}${s.email ? html` · <span dir="ltr" class="muted">${s.email}</span>` : ''}</p><p class="muted small">${t('a.pwChanged')}: ${fmtTime(s.pwChangedAt)}</p>
        <div class="btn-row"><button class="btn ghost" data-act="acct-profile">✎ ${t('a.profile')}</button><button class="btn ghost" data-act="change-pw">🔑 ${t('a.changePw')}</button></div>`)}
      ${sub(t('a.2faTitle'), html`<p class="muted small">${t('a.2faLimit')}</p>
        ${s.twofa ? html`<p>${t('a.codesLeft', { n: s.backupLeft })}${s.backupLeft < 3 ? html` <span class="neg">⚠ ${t('a.codesLow')}</span>` : ''}</p>
          <div class="btn-row"><button class="btn ghost" data-act="tfa-reset">${t('a.2faReset')}</button><button class="btn ghost" data-act="tfa-codes">${t('a.codesRegen')}</button><button class="btn danger-ghost" data-act="tfa-disable">${t('a.2faDisable')}</button></div>`
          : html`<div class="btn-row"><button class="btn primary" data-act="tfa-enable">🔐 ${t('a.2faSetup')}</button></div>`}`, [s.twofa, t(s.twofa ? 'sec.on' : 'sec.off')])}
      ${sub(t('a.keyTitle'), html`<p class="muted small">${s.recoverySaved ? t('a.keyOk') : t('a.keyNotSaved')}</p><div class="btn-row"><button class="btn ghost" data-act="key-regen">🔑 ${t('sec.regen')}</button></div>`)}
      ${sub(t('a.trustTitle'), html`<p class="muted small">${s.trustedCount ? t('a.trustOn', { d: fmtTime(s.trustedExpires) }) : t('a.trustOff')}</p>${s.trustedCount ? html`<div class="btn-row"><button class="btn ghost" data-act="trust-revoke">${t('a.trustRevoke')}</button></div>` : ''}`)}
      ${sub(t('a.locking'), html`<div class="form-grid">
          <label class="fld"><span>${t('sec.autolock')}</span><select data-sec="autoLockMin">${[1, 5, 15, 30, 0].map((n) => html`<option value="${n}" ${s.autoLockMin === n ? 'selected' : ''}>${n === 0 ? t('sec.never') : t('sec.min', { n })}</option>`)}</select></label>
          <label class="fld"><span>${t('a.session')}</span><select data-sec="sessionMaxHours">${[0, 8, 24].map((n) => html`<option value="${n}" ${s.sessionMaxHours === n ? 'selected' : ''}>${n === 0 ? t('sec.never') : t('a.hours', { n })}</option>`)}</select></label></div>
        <p class="muted small">${s.quick ? t('a.quickOn') : t('a.quickHint')}</p>
        <div class="btn-row"><button class="btn ghost" data-act="${s.quick ? 'quick-remove' : 'quick-set'}">${t(s.quick ? 'a.quickRemove' : 'a.quickSet')}</button><button class="btn ghost" data-act="lock">🔒 ${t('set.lockNow')}</button><button class="btn ghost" data-act="logout">↩ ${t('a.logout')}</button></div>`)}
      ${sub(t('a.mailTitle'), html`<p class="muted small">${t('a.mailWhy')}</p>
        <p><span dir="ltr">${m.to}</span> · ${m.hasPass ? '••••••' : t('a.mailNoPw')} · <span class="muted small">${mailState}</span></p>${m.pending || m.failed ? html`<p class="muted small">${t('a.mailQueue', { p: m.pending, f: m.failed })}</p>` : ''}
        <div class="btn-row"><button class="btn ghost" data-act="mail-pass">${t(m.hasPass ? 'a.change' : 'a.gmailPwTitle')}</button><button class="btn ghost" data-act="mail-settings">${t('a.mailSettings')}</button>${m.hasPass ? html`<button class="btn ghost" data-act="mail-test">✉ ${t('a.mailSend')}</button>` : ''}</div>`, [m.enabled, t(m.enabled ? 'sec.on' : 'sec.off')])}
      ${sub(t('sec.privacy'), html`<label class="check"><input type="checkbox" data-sec="privateNotifications" ${s.privateNotifications ? 'checked' : ''}> ${t('sec.privNotif')}</label>
        <label class="check"><input type="checkbox" data-sec="screenshotProtection" ${s.screenshotProtection ? 'checked' : ''}> ${t('sec.screenshot')}</label>
        <label class="check"><input type="checkbox" data-sec="hideAmountsOnStart" ${s.hideAmountsOnStart ? 'checked' : ''}> ${t('sec.hideStart')}</label>`)}
      ${sub(t('a.activity'), html`<div class="btn-row"><button class="btn ghost" data-act="view-activity">📋 ${t('a.activity')}</button></div>`)}
      <p class="muted small">${t('sec.lastBackup')}: <b>${bk}</b></p><p class="muted small">${t('sec.version', { v: s.version })}</p></section>`;
  }
  document.addEventListener('change', async (e) => {
    const el = e.target, k = el.dataset && el.dataset.sec; if (!k) return;
    try { await h().ipc(api().setSecurity({ [k]: el.type === 'checkbox' ? el.checked : Number(el.value) })); await reloadSec(); }
    catch (err) { h().errToast(err); await reloadSec(); }
  });

  // ======================================================================
  // Banners after login: "since your last visit", 2FA reminder, backup codes, used backup code
  // ======================================================================
  const bannerBox = () => $('#banners');
  function showLoginNotices(info) {
    const box = bannerBox(); const items = [];
    const sn = info && info.since;
    if (sn && sn.failed > 0) items.push({ cls: 'danger', text: t('a.since', { n: sn.failed, d: fmtTime(sn.last) }), acts: [['view-activity', t('a.viewActivity')]] });
    if (info && info.usedBackup) items.push({ cls: 'warn', text: t('a.usedBackup', { n: info.left }), acts: [['tfa-reset', t('a.2faReset')]] });
    ((info && info.notices) || []).forEach((n) => {
      if (n.type === 'twofa_remind') items.push({ cls: 'info', text: t('a.remind2fa'), acts: [['tfa-enable', t('a.2faSetup')], ['remind-never', t('a.dontRemind')]] });
      if (n.type === 'pw_old') items.push({ cls: 'info', text: t('a.pwOld'), acts: [['change-pw', t('a.changePw')]] });
      if (n.type === 'backup_low' && !(info.usedBackup)) items.push({ cls: 'warn', text: t('a.codesLow') + ' (' + t('a.codesLeft', { n: n.left }) + ')', acts: [['tfa-codes', t('a.codesRegen')]] });
    });
    box.innerHTML = items.map((i) => html`<div class="banner ${i.cls} dismiss"><span class="grow">${i.text}</span>${i.acts.map(([a, l]) => html`<button class="btn ghost sm" data-act="${a}">${l}</button>`)}<button class="icon-btn" data-act="banner-close" aria-label="${t('close')}">✕</button></div>`.s).join('');
  }

  // ======================================================================
  // Backup / restore
  // ======================================================================
  /** Exports (CSV, PDF, unencrypted backup) are plain files: make the user acknowledge it. */
  const confirmExport = () => confirmBox(t('exp.warn'), t('exp.go'), t('cancel'), false);

  async function backup() {
    try {
      if (!(S().sec && S().sec.encrypted) && !(await confirmExport())) return;
      const r = await h().ipc(api().exportBackup());
      if (r.canceled) return;
      toast(t(r.encrypted ? 'bk.savedEnc' : 'bk.savedPlain'), r.encrypted ? 'ok' : 'warn');
      await reloadSec();
    } catch (e) { h().errToast(e); }
  }
  function askBackupSecret(token) {
    return new Promise((resolve) => {
      let done = false;
      openModal({
        title: t('bk.encrypted'), submit: t('bk.open'), cancel: t('cancel'), onClose: () => { if (!done) resolve(null); },
        body: html`<div class="form-grid">${pinFields(['secret', t('bk.secret')])}</div>`,
        async onSubmit(fd) {
          try { const r = await h().ipc(api().decryptBackup(token, String(fd.get('secret') || ''))); done = true; resolve(r); }
          catch (e) { return h().fail(e.message); }
        },
      });
    });
  }
  async function restore(pre) {
    try {
      const r = pre && pre.token ? pre : await h().ipc(api().pickBackup());
      if (r.canceled) return;
      const info = r.encrypted ? await askBackupSecret(r.token) : r;
      if (!info) return;
      const p = info.preview;
      openModal({
        title: t('set.restore'), submit: t('bk.apply'), cancel: t('cancel'), wide: true,
        body: html`<p>${t('bk.preview', { t: p.transactions, a: p.accounts, from: p.from ? dateFmt(p.from) : '—', to: p.to ? dateFmt(p.to) : '—' })}</p>
          <p class="${p.legacy ? 'neg' : 'income'}">${p.legacy ? t('bk.legacy') : t('bk.checked')}</p>
          <div class="banner warn">${t('bk.replace')}</div>`,
        async onSubmit() {
          try { await h().ipc(api().applyBackup(info.token)); await h().loadData(); toast(t('restored'), 'ok'); }
          catch (e) { return h().fail(e.message); }
        },
      });
    } catch (e) { h().errToast(e); }
  }

  // ======================================================================
  // Attachments (receipts)
  // ======================================================================
  const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const attList = (list) => html`${list.map((a, i) => html`<div class="att-item"><span>${a.mime === 'application/pdf' ? '📄' : '🖼️'}</span><span class="grow">${a.label || t('att.title')} · ${kb(a.size)}</span><button type="button" class="icon-btn" data-att-view="${i}" title="${t('att.view')}">👁</button><button type="button" class="icon-btn" data-att-del="${i}" title="${t('att.remove')}">🗑</button></div>`)}`;
  const attField = (list) => html`<div class="fld wide att-box"><span>${t('att.title')}</span><div data-att-list>${attList(list)}</div>
    <div class="btn-row"><button type="button" class="btn ghost" data-att-add>📎 ${t('att.add')}</button></div><small class="muted">${t('att.hint')}</small></div>`;

  /** Wire the attachments block of the transaction form. Returns a getter for the current list. */
  function bindAttachments(form, initial) {
    const list = initial.map((a) => Object.assign({}, a)), box = form.querySelector('[data-att-list]');
    const redraw = () => { box.innerHTML = attList(list).s; };
    form.addEventListener('click', async (e) => {
      try {
        if (e.target.closest('[data-att-add]')) {
          if (list.length >= 5) return toast(t('att.max'), 'warn');
          const r = await h().ipc(api().addAttachment()); if (r.canceled || !r.att) return;
          list.push(r.att); redraw();
        }
        const del = e.target.closest('[data-att-del]'); if (del) { list.splice(Number(del.dataset.attDel), 1); redraw(); }
        const view = e.target.closest('[data-att-view]'); if (view) await viewAttachment(list[Number(view.dataset.attView)]);
      } catch (err) { h().errToast(err); }
    });
    return () => list;
  }
  /** Images open in a dialog (blob URL, allowed by the CSP); PDFs in a separate sandboxed viewer window. Never shell.openPath. */
  async function viewAttachment(a) {
    if (!a) return;
    if (a.mime === 'application/pdf') {
      try { await h().ipc(api().viewPdf(a.id)); }
      catch (e) { toast(e.message, 'warn'); await h().ipc(api().saveAttachmentCopy(a.id, a.label)); }   // viewer unavailable: fall back to saving a copy
      return;
    }
    const r = await h().ipc(api().getAttachment(a.id));
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(r.b64), (c) => c.charCodeAt(0))], { type: r.mime })); blobs.add(url);
    openModal({
      title: a.label || t('att.title'), wide: true, submit: t('att.saveCopy'), cancel: t('close'), onClose: () => { URL.revokeObjectURL(url); blobs.delete(url); },
      body: html`<img class="att-img" alt="">`,
      onOpen(form) { form.querySelector('img').src = url; },
      async onSubmit() { try { await h().ipc(api().saveAttachmentCopy(a.id, a.label)); } catch (e) { h().errToast(e); } return false; },
    });
  }


  // ======================================================================
  // Actions
  // ======================================================================
  Object.assign(App.ACT || (App.ACT = {}), {
    lock: async () => { try { await h().ipc(api().lock()); } catch (e) { h().errToast(e); } },
    logout: async () => { try { await h().ipc(api().logout()); } catch (e) { h().errToast(e); } },
    'acct-profile': editProfile, 'change-pw': changePassword, 'key-regen': regenKey,
    'tfa-enable': tfaEnable, 'tfa-reset': tfaReset, 'tfa-disable': tfaDisable, 'tfa-codes': tfaCodes, 'trust-revoke': trustRevoke,
    'quick-set': quickSet, 'quick-remove': quickRemove,
    'mail-settings': mailSettings, 'mail-pass': mailPass, 'mail-test': mailTest,
    'view-activity': viewActivity,
    'banner-close': (el) => { const b = el.closest('.banner'); if (b) b.remove(); },
    'remind-never': async (el) => { try { await h().ipc(api().remind('never')); } catch (_) { /* ignore */ } const b = el.closest('.banner'); if (b) b.remove(); },
    backup, restore: (el) => (App.leave ? App.leave.restoreFlow() : restore()), restoreFile: () => restore(),
  });

  App.secure = { restoreWith: (st) => restore(st), refresh, loadFailed, card, confirmExport, attField, bindAttachments, viewAttachment, showLoginNotices, revokeBlobs };
})(window);
