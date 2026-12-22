/**
 * Accessibility + display: text size (100/115/130/150 %), high-contrast theme, reduce motion, "skip to content", the shortcuts list
 * (Ctrl+/) and keyboard help (F1). Preferences are stored on this computer (localStorage, no personal data) so the login screen
 * already uses them. Text size uses the window zoom (like Ctrl +), so every layout scales together.
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {}), A = (App.a11y = {}), t = (k, p) => root.t(k, p), { html } = root.UI;
  const KEY = 'mm-a11y', SIZES = [100, 115, 130, 150];
  const read = () => { try { const p = JSON.parse(localStorage.getItem(KEY) || '{}'); return { size: SIZES.includes(p.size) ? p.size : 100, contrast: p.contrast === 'high' ? 'high' : 'normal', motion: ['reduce', 'full'].includes(p.motion) ? p.motion : 'auto' }; } catch (_) { return { size: 100, contrast: 'normal', motion: 'auto' }; } };
  let prefs = read();
  const sysReduce = () => !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
  A.get = () => Object.assign({}, prefs);
  A.reduced = () => prefs.motion === 'reduce' || (prefs.motion === 'auto' && sysReduce());
  A.apply = () => {
    const d = document.documentElement;
    d.dataset.contrast = prefs.contrast; d.dataset.motion = A.reduced() ? 'reduce' : 'full'; d.dataset.size = String(prefs.size);
    try { if (root.api && root.api.uiZoom) root.api.uiZoom(prefs.size); } catch (_) { /* ignore */ }
    root.dispatchEvent(new Event('mm-motion'));
  };
  A.set = (patch) => { prefs = Object.assign(prefs, patch); try { localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (_) { /* ignore */ } A.apply(); if (App.h && App.S.data && !App.S.locked) App.h.render(); };
  if (root.matchMedia) { const q = root.matchMedia('(prefers-reduced-motion: reduce)'); if (q.addEventListener) q.addEventListener('change', A.apply); }

  /** Settings > Display card. */
  A.card = () => html`<section class="card" id="set-display"><h2>${t('a11y.title')}</h2><p class="muted small">${t('a11y.sub')}</p>
    <div class="fld"><span id="a11y-size-l">${t('a11y.size')}</span><div class="seg-tabs" role="group" aria-labelledby="a11y-size-l">${SIZES.map((s) => html`<button type="button" class="${prefs.size === s ? 'on' : ''}" data-act="a11y-size" data-v="${s}" aria-pressed="${prefs.size === s}">${s}%</button>`)}</div></div>
    <div class="fld"><span id="a11y-con-l">${t('a11y.contrast')}</span><div class="seg-tabs" role="group" aria-labelledby="a11y-con-l">${['normal', 'high'].map((s) => html`<button type="button" class="${prefs.contrast === s ? 'on' : ''}" data-act="a11y-contrast" data-v="${s}" aria-pressed="${prefs.contrast === s}">${t('a11y.c.' + s)}</button>`)}</div></div>
    <div class="fld"><span id="a11y-mot-l">${t('a11y.motion')}</span><div class="seg-tabs" role="group" aria-labelledby="a11y-mot-l">${['auto', 'reduce', 'full'].map((s) => html`<button type="button" class="${prefs.motion === s ? 'on' : ''}" data-act="a11y-motion" data-v="${s}" aria-pressed="${prefs.motion === s}">${t('a11y.m.' + s)}</button>`)}</div><small class="muted">${t('a11y.motionHint')}</small></div>
    <button type="button" class="btn ghost" data-act="shortcuts">${t('sc.title')} <kbd>Ctrl+/</kbd></button></section>`;

  const SHORTCUTS = [['Ctrl+N', 'sc.add'], ['Ctrl+Z', 'sc.undo'], ['Ctrl+Y', 'sc.redo'], ['Ctrl+L', 'sc.lock'], ['F1', 'sc.help'], ['Ctrl+/', 'sc.list'], ['Esc', 'sc.esc'], ['Tab / Shift+Tab', 'sc.tab'], ['Enter / Space', 'sc.press'], ['Ctrl+Alt+M', 'sc.mini'], ['← →', 'sc.arrows']];
  A.shortcuts = () => root.UI.openModal({ title: t('sc.title'), cancel: t('close'), noForm: true, body: html`<table class="tbl compact"><tbody>${SHORTCUTS.map(([k, d]) => html`<tr><th scope="row"><kbd>${k}</kbd></th><td>${t(d)}</td></tr>`)}</tbody></table>` });

  Object.assign(App.ACT || (App.ACT = {}), {
    'a11y-size': (el) => A.set({ size: Number(el.dataset.v) }), 'a11y-contrast': (el) => A.set({ contrast: el.dataset.v }), 'a11y-motion': (el) => A.set({ motion: el.dataset.v }), shortcuts: A.shortcuts,
  });
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === '/') { e.preventDefault(); A.shortcuts(); }
    else if (e.key === 'F1') { e.preventDefault(); if (App.help && App.S.data && !App.S.locked) App.help.open(); }
  });
  // "Skip to content": first focusable element of the page
  const skip = document.getElementById('skip-link');
  if (skip) skip.addEventListener('click', (e) => { e.preventDefault(); const m = document.getElementById('view'); if (m) m.focus(); });
  A.apply();
})(typeof window !== 'undefined' ? window : globalThis);
