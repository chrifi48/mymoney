/**
 * "Back up before you leave" - the popup, the Settings card and the list of backups found on connected drives.
 * The main process decides WHEN to ask (data changed, setting, once a day) and sends 'leave:ask'; this file only draws and reports back.
 * The popup is its own overlay (not UI.openModal) so it also works on top of the lock screen and cannot be hidden by it.
 */
(function (root) {
  'use strict';
  const App = root.App, UI = root.UI, { html, raw } = UI, t = (k, p) => root.t(k, p);
  const api = () => root.api, H = () => App.h;
  const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const lang = () => (root.I18n && root.I18n.lang) || 'en';
  const when = (ms) => (ms ? new Date(ms).toLocaleString(lang() === 'ar' ? 'ar' : lang(), { dateStyle: 'medium', timeStyle: 'short' }) : '');
  const gb = (n) => (n == null ? '' : n >= 1073741824 ? (n / 1073741824).toFixed(1) + ' GB' : Math.max(0, Math.round(n / 1048576)) + ' MB');
  const kb = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');
  const ERR = ['NO_SPACE', 'REMOVED', 'DENIED', 'MISSING', 'TIMEOUT', 'VERIFY', 'FAILED', 'NOT_ENCRYPTED'];
  const errText = (c) => t('lv.err.' + (ERR.includes(c) ? c : 'FAILED'));

  let S = null;                       // the popup state (null = closed)
  let poll = null;

  const allDests = (d) => [].concat(d.drives, d.synced, d.other ? [d.other] : []);
  const byList = (d) => { const o = allDests(d).map((x) => x.id); return (a, b) => o.indexOf(a.id) - o.indexOf(b.id); };
  const nameOf = (d, id) => {
    const x = allDests(d).find((y) => y.id === id); if (!x) return id;
    if (x.letter) return t(x.kind === 'phone' ? 'lv.phone' : 'lv.usb.short') + ' (' + x.letter + ':)';
    if (x.provider) return t('lv.prov.' + x.provider);
    return x.name || t('lv.other.short');
  };

  // ------------------------------------------------------------------ the popup
  function optRow(x, label, sub) {
    const on = S.sel.has(x.id), st = S.prog[x.id] || {};
    return html`<div class="lv-opt-wrap"><label class="lv-opt"><input type="checkbox" data-lv-id="${x.id}" ${on ? 'checked' : ''} ${S.busy || x.missing ? 'disabled' : ''}>
      <span class="lv-opt-t"><b>${label}</b>${sub ? html` <span class="muted small">${sub}</span>` : ''}</span>
      <small class="muted lv-last">${x.last ? t('lv.last', { d: when(x.last) }) : t('lv.lastNone')}</small></label>
      ${st.state ? html`<div class="lv-prog" data-st="${st.state}"><div class="lv-bar" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${st.pct || 0}"><span data-w="${st.pct || 0}"></span></div>
        <span class="lv-state" role="status">${st.state === 'failed' ? html`<b class="neg">✕ ${errText(st.error)}</b>` : st.state === 'done' ? html`<b class="income">✓ ${t('lv.st.done')}</b>` : t('lv.st.' + st.state)}</span></div>` : ''}</div>`;
  }
  function body() {
    const d = S.d, locked = S.locked, kindOut = S.kind === 'logout';
    const usb = d.drives.filter((x) => x.kind === 'usb'), ph = d.drives.filter((x) => x.kind === 'phone');
    const lastTxt = d.lastBackup ? when(Date.parse(d.lastBackup)) : t('lv.never');
    const failed = Object.keys(S.prog).filter((id) => S.prog[id].state === 'failed');
    return html`<h2 id="lv-h">${t('lv.title')}</h2>
      <p id="lv-d">${t('lv.text', { when: lastTxt })}</p>
      ${locked ? html`<p class="muted small">${t('lv.locked')}</p>` : ''}
      <fieldset class="lv-grp" ${S.busy ? 'disabled' : ''}><legend>${t('lv.usb')}</legend>
        ${usb.length ? usb.map((x) => optRow(x, x.letter + ': ' + (x.label || t('lv.usb.short')), x.free != null ? t('lv.free', { n: gb(x.free) }) : '')) : html`<p class="lv-none muted">${t('lv.usb.none')}</p>`}</fieldset>
      <fieldset class="lv-grp" ${S.busy ? 'disabled' : ''}><legend>${t('lv.cloud')}</legend><p class="muted small">${t('lv.cloud.sub')}</p>
        ${d.synced.length ? d.synced.map((x) => optRow(x, t('lv.prov.' + x.provider), x.path)) : html`<p class="lv-none muted">${t('lv.cloud.none')}</p>`}</fieldset>
      <fieldset class="lv-grp" ${S.busy ? 'disabled' : ''}><legend>${t('lv.phone')}</legend>
        ${ph.length ? ph.map((x) => optRow(x, x.letter + ': ' + (x.label || t('lv.phone')), x.free != null ? t('lv.free', { n: gb(x.free) }) : '')) : html`<p class="lv-none muted">${t('lv.phone.none')}</p><p class="muted small">${t('lv.phone.help')} <button type="button" class="link" data-lv="help">${t('lv.phone.how')}</button></p>`}</fieldset>
      <fieldset class="lv-grp" ${S.busy ? 'disabled' : ''}><legend>${t('lv.other')}</legend>
        ${d.other ? optRow(d.other, d.other.name, d.other.path) : ''}<button type="button" class="btn ghost sm" data-lv="other" ${S.busy ? 'disabled' : ''}>📁 ${t('lv.other.pick')}</button></fieldset>
      <p class="lv-msg ${S.msgKind || ''}" id="lv-msg" role="status" aria-live="polite">${S.msg || ''}</p>
      ${S.done ? html`<p class="muted small">${t('lv.safeUsb')}</p>` : ''}
      <div class="lv-actions">
        ${S.stage === 'failed' ? html`<button type="button" class="btn primary" data-lv="retry">${t('lv.retry')}</button><button type="button" class="btn ghost" data-lv="another">${t('lv.another')}</button><button type="button" class="btn ghost" data-lv="anyway">${t(kindOut ? 'lv.logoutAnyway' : 'lv.quitAnyway')}</button>`
        : S.kind === 'now' ? html`<button type="button" class="btn primary" data-lv="go" ${S.busy ? 'disabled' : ''}>${t('lv.btn.now')}</button><button type="button" class="btn ghost" data-lv="cancel" ${S.busy ? 'disabled' : ''}>${t('lv.close')}</button>`
        : html`<button type="button" class="btn primary" data-lv="go" ${S.busy ? 'disabled' : ''}>${t(kindOut ? 'lv.btn.out' : 'lv.btn.quit')}</button>
        <button type="button" class="btn ghost" data-lv="skip" ${S.busy ? 'disabled' : ''}>${t(kindOut ? 'lv.skip.out' : 'lv.skip.quit')}</button>
        <button type="button" class="btn ghost" data-lv="cancel" ${S.busy ? 'disabled' : ''}>${t('cancel')}</button>`}
      </div>
      ${S.kind !== 'now' && S.stage !== 'failed' ? html`<label class="check lv-dont"><input type="checkbox" id="lv-dont" ${S.dont ? 'checked' : ''} ${S.busy ? 'disabled' : ''}> ${t('lv.dont')}</label>` : ''}`;
  }
  function draw(keepFocus) {
    const box = $('#leave-ov .leave-box'); if (!box || !S) return;
    const act = document.activeElement, id = act && act.getAttribute && (act.dataset.lvId || act.dataset.lv || act.id);
    box.innerHTML = body().s;
    $$('.lv-bar span', box).forEach((e) => { e.style.width = e.dataset.w + '%'; });
    if (keepFocus && id) { const n = $(`[data-lv-id="${id}"]`, box) || $(`[data-lv="${id}"]`, box) || (id === 'lv-dont' ? $('#lv-dont', box) : null); if (n) n.focus(); }
  }
  async function refresh() {
    if (!S || S.busy) return;
    try {
      const r = await api().leaveGet(); if (!r || !r.ok || !S || S.busy) return;
      const sig = JSON.stringify([r.dests.drives.map((x) => [x.id, x.free]), r.dests.synced.map((x) => x.id), r.dests.other && r.dests.other.id]);
      if (sig !== S.sig) { S.sig = sig; S.d = Object.assign({}, r.dests, { lastBackup: r.lastBackup }); const ids = new Set(allDests(S.d).map((x) => x.id)); S.sel = new Set([...S.sel].filter((i) => ids.has(i))); draw(true); }
    } catch (_) { /* ignore */ }
  }
  async function open(kind, locked) {
    if (S) return;
    let r; try { r = await api().leaveGet(); } catch (_) { r = null; }
    if (!r || !r.ok) { try { await api().leaveFinish(kind === 'now' ? 'quit' : kind, 'go', false); } catch (_) { /* ignore */ } return; }
    const d = Object.assign({}, r.dests, { lastBackup: r.lastBackup }), ids = new Set(allDests(d).map((x) => x.id));
    S = { kind, locked: !!locked, d, sel: new Set((r.dests.sel || []).filter((i) => ids.has(i))), prog: {}, busy: false, stage: 'pick', msg: '', msgKind: '', dont: false, sig: '', prev: document.activeElement };
    const ov = document.createElement('div'); ov.id = 'leave-ov'; ov.className = 'leave-ov';
    ov.innerHTML = '<div class="leave-box" role="dialog" aria-modal="true" aria-labelledby="lv-h" aria-describedby="lv-d"></div>';
    document.body.appendChild(ov); draw();
    const first = $('input[type=checkbox]:not(:disabled)', ov) || $('[data-lv=go]', ov); if (first) first.focus();
    ov.addEventListener('click', onClick); ov.addEventListener('change', onChange); document.addEventListener('keydown', onKey, true);
    poll = setInterval(refresh, 2500);
  }
  function close() { clearInterval(poll); poll = null; document.removeEventListener('keydown', onKey, true); const ov = $('#leave-ov'); if (ov) ov.remove(); const p = S && S.prev; S = null; try { if (p && p.focus && document.contains(p)) p.focus(); } catch (_) { /* ignore */ } }
  function onKey(e) {
    if (!S) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!S.busy) cancel(); return; }
    if (e.key === 'Tab') {                                  // keep the focus inside the popup
      const f = $$('#leave-ov button:not(:disabled), #leave-ov input:not(:disabled)'); if (!f.length) return;
      const a = f[0], z = f[f.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); } else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    }
  }
  function onChange(e) {
    const el = e.target; if (!S) return;
    if (el.dataset.lvId) { if (el.checked) S.sel.add(el.dataset.lvId); else S.sel.delete(el.dataset.lvId); S.msg = ''; }
    else if (el.id === 'lv-dont') S.dont = el.checked;
  }
  async function cancel() {
    if (!S) return;
    const k = S.kind; const dont = S.dont; close();
    if (k !== 'now') { try { await api().leaveFinish(k, 'cancel', dont); } catch (_) { /* ignore */ } }
  }
  async function finish(go) {
    if (!S) return; const k = S.kind, dont = S.dont; close();
    try { await api().leaveFinish(k === 'now' ? 'quit' : k, go ? 'go' : 'cancel', dont); } catch (_) { /* ignore */ }
  }
  async function runBackup(ids) {
    S.busy = true; S.stage = 'run'; S.msg = ''; S.msgKind = ''; ids.forEach((id) => { S.prog[id] = { state: 'checking', pct: 0 }; }); draw();
    let res;
    try { res = await api().leaveRun(ids); } catch (e) { res = null; }
    if (!S) return;
    S.busy = false;
    if (!res || !res.ok) { S.stage = 'failed'; S.msg = errText(res && res.error && res.error.code); S.msgKind = 'neg'; draw(); return; }
    res.results.forEach((r) => { S.prog[r.id] = r.ok ? { state: 'done', pct: 100 } : { state: 'failed', pct: 0, error: r.error }; });
    const srt = byList(S.d), okR = res.results.filter((r) => r.ok).sort(srt), bad = res.results.filter((r) => !r.ok).sort(srt);
    S.d.lastBackup = okR.length ? new Date().toISOString() : S.d.lastBackup;
    if (!bad.length) {
      S.stage = 'done'; S.done = true; const names = okR.map((r) => nameOf(S.d, r.id)).join(' ' + t('lv.and') + ' ');
      S.msg = t('lv.saved', { where: names }); S.msgKind = 'income'; draw();
      if (S.kind === 'now') { setTimeout(() => { if (S) { close(); H().persist && H().persist(); } }, 1500); return; }
      setTimeout(() => finish(true), 1500);
    } else {
      S.stage = 'failed'; S.done = okR.length > 0;
      S.msg = (okR.length ? t('lv.saved', { where: okR.map((r) => nameOf(S.d, r.id)).join(' ' + t('lv.and') + ' ') }) + ' ' : '') + bad.map((r) => nameOf(S.d, r.id) + ': ' + errText(r.error)).join(' · '); S.msgKind = 'neg'; draw();
      const rb = $('[data-lv=retry]'); if (rb) rb.focus();
    }
  }
  async function onClick(e) {
    const b = e.target.closest('[data-lv]'); if (!b || !S || S.busy) return; const a = b.dataset.lv;
    if (a === 'cancel') return cancel();
    if (a === 'skip') return finish(true);
    if (a === 'anyway') return finish(true);
    if (a === 'help') { try { if (App.help && App.help.open) { const k = S.kind; close(); if (k !== 'now') await api().leaveFinish(k, 'cancel', false).catch(() => {}); App.help.open('phone-backup'); } } catch (_) { /* ignore */ } return; }
    if (a === 'other') { try { const r = await api().leaveOther(); if (r.ok && S) { S.d = Object.assign({}, r.dests, { lastBackup: S.d.lastBackup }); const o = r.dests.other; if (o) S.sel.add(o.id); S.sig = ''; draw(); } else if (r.error) { S.msg = H().errText(r.error); S.msgKind = 'neg'; draw(); } } catch (er) { S.msg = String(er && er.message || ''); S.msgKind = 'neg'; draw(); } return; }
    if (a === 'another') { Object.keys(S.prog).forEach((id) => { if (S.prog[id].state === 'failed') S.sel.delete(id); }); S.prog = {}; S.stage = 'pick'; S.msg = ''; draw(); return; }
    if (a === 'retry') { const ids = Object.keys(S.prog).filter((id) => S.prog[id].state === 'failed'); S.prog = {}; return runBackup(ids); }
    if (a === 'go') {
      const ids = [...S.sel]; if (!ids.length) { S.msg = t('lv.choose'); S.msgKind = 'neg'; draw(); const f = $('input[type=checkbox]:not(:disabled)', $('#leave-ov')); if (f) f.focus(); return; }
      S.prog = {}; return runBackup(ids);
    }
  }
  if (root.api && root.api.onLeaveProgress) {
    root.api.onLeaveProgress((p) => {
      if (!S || !p.id) return; S.prog[p.id] = { state: p.state, pct: p.pct, error: p.error };
      const row = $(`#leave-ov [data-lv-id="${p.id}"]`); const wrap = row && row.closest('.lv-opt-wrap');
      const bar = wrap && $('.lv-bar', wrap);
      if (bar) { bar.setAttribute('aria-valuenow', String(p.pct)); const sp = $('span', bar); if (sp) sp.style.width = p.pct + '%'; const st = $('.lv-state', wrap); if (st && p.state !== 'failed' && p.state !== 'done') st.textContent = t('lv.st.' + p.state); }
      else draw(true);
    });
  }
  if (root.api && root.api.onLeaveAsk) root.api.onLeaveAsk((d) => open(d.kind, d.locked));

  // ------------------------------------------------------------------ Settings > Backup card
  const cardSt = { v: null };
  async function cardLoad() { try { cardSt.v = await api().leaveGet(); } catch (_) { return; } const b = $('#lv-card-box'); if (b) b.innerHTML = cardBox().s; }
  function cardBox() {
    const v = cardSt.v; if (!v) return html`<p class="muted">…</p>`;
    const dests = allDests(v.dests);
    return html`<div class="form-grid"><label class="fld"><span>${t('lv.mode')}</span><select data-lvset="mode" aria-label="${t('lv.mode')}">${['always', 'daily', 'never'].map((m) => html`<option value="${m}" ${v.mode === m ? 'selected' : ''}>${t('lv.m.' + m)}</option>`)}</select></label>
      <label class="fld"><span>${t('lv.keep')}</span><select data-lvset="keep" aria-label="${t('lv.keep')}">${[5, 10, 20, 0].map((n) => html`<option value="${n}" ${v.keep === n ? 'selected' : ''}>${n ? n : t('lv.keep.all')}</option>`)}</select></label></div>
      <div class="kv"><span class="muted">${t('lv.lastAny')}</span><b>${v.lastBackup ? when(Date.parse(v.lastBackup)) : t('lv.never')}</b></div>
      ${dests.length ? html`<ul class="plain lv-list">${dests.map((x) => html`<li class="mrow"><span class="grow">${nameOf(v.dests, x.id)} <span class="muted small">${x.letter ? '' : x.path || ''}</span></span><span class="muted small">${x.last ? t('lv.last', { d: when(x.last) }) : t('lv.lastNone')}</span></li>`)}</ul>` : ''}
      <div class="head-actions wrap"><button type="button" class="btn ghost" data-act="lv-now">💾 ${t('lv.now')}</button></div>`;
  }
  function card() { setTimeout(cardLoad, 0); return html`<section class="card" id="set-leave"><h2>${t('lv.card')}</h2><p class="muted small">${t('lv.card.sub')}</p><div id="lv-card-box" aria-live="polite">${cardBox()}</div></section>`; }
  document.addEventListener('change', async (e) => {
    const el = e.target; if (!el.dataset || !el.dataset.lvset) return;
    try { const p = {}; p[el.dataset.lvset] = el.dataset.lvset === 'keep' ? Number(el.value) : el.value; const r = await H().ipc(api().leaveSet(p)); if (cardSt.v) Object.assign(cardSt.v, r); root.UI.toast(t('saved'), 'ok'); } catch (er) { H().errToast(er); }
  });

  // ------------------------------------------------------------------ restore: backups found on drives + synced folders
  async function foundList(onPick, opts) {
    opts = opts || {};
    let r; try { r = await api().leaveFind(); } catch (_) { r = { ok: false, list: [] }; }
    const list = (r && r.list) || [];
    return html`<div class="lv-found" id="lv-found"><p class="muted small">${t(list.length ? 'rs.intro' : 'rs.none')}</p>
      ${list.length ? html`<ul class="plain lv-list" role="list">${list.map((f) => html`<li class="mrow"><span class="grow"><b>${when(f.mtime)}</b> <span class="muted small">· ${kb(f.size)} · ${f.label}</span></span><button type="button" class="btn sm" data-lvfound="${f.i}">${t('rs.use')}</button></li>`)}</ul>` : ''}
      <div class="head-actions wrap"><button type="button" class="btn ghost" data-lvfound="file">📂 ${t('rs.file')}</button></div></div>`;
  }
  /** Settings > Restore: the list of found backups first (with "Choose file..." as the other way). */
  async function restoreFlow() {
    const body = await foundList();
    UI.openModal({
      title: t('rs.title'), cancel: t('cancel'), submit: false, wide: true, noForm: true, body,
      onOpen() {
        const box = document.getElementById('lv-found'); if (!box) return;
        box.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-lvfound]'); if (!b) return; const v = b.dataset.lvfound;
          try {
            if (v === 'file') { UI.closeTopModal(); return App.ACT.restoreFile(); }
            const st = await H().ipc(api().leaveStage(Number(v))); UI.closeTopModal(); App.secure.restoreWith(st);
          } catch (er) { H().errToast(er); }
        });
      },
    });
  }
  App.leave = { open, card, restoreFlow, foundList, close, state: () => S };
  Object.assign(App.ACT, { 'lv-now': () => open('now', false) });
})(typeof window !== 'undefined' ? window : globalThis);
