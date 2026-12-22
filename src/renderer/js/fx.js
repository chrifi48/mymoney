/* Visual effects only (no data, no network, no innerHTML): page entrance, number "decode", chart drawing, pointer glow, button ripple.
   Everything uses classes and CSSOM (el.style.prop = ...), which the strict CSP allows. Off with: Settings > Animations, the system
   "reduce motion" option, or ?fx=off (used by the automated tests). */
(function () {
  'use strict';
  const FORCED_OFF = /[?&]fx=off/.test(location.search);
  const KEY = 'mm-fx';
  const reduce = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  const stored = () => { try { return localStorage.getItem(KEY); } catch (_) { return null; } };
  const enabled = () => !FORCED_OFF && !reduce.matches && stored() !== 'off';
  const apply = () => { document.documentElement.dataset.fx = enabled() ? 'on' : 'off'; };
  apply(); if (reduce.addEventListener) reduce.addEventListener('change', apply);

  const view = () => document.getElementById('view');
  let lastView = null, enterTimer = null, busy = false;

  // ---- 1. when the PAGE changes (not on every redraw): entrance animation, count "decode", chart drawing ----
  function currentView() { const on = document.querySelector('.nav-item.on'); return on ? on.dataset.view : null; }
  function onRender() {
    if (busy) return; busy = true;
    Promise.resolve().then(() => {
      busy = false;
      const v = currentView(), main = view(); if (!main || !v) return;
      if (v === lastView) return; lastView = v;
      if (!enabled()) return;
      main.classList.remove('fx-enter'); void main.offsetWidth; main.classList.add('fx-enter');
      clearTimeout(enterTimer); enterTimer = setTimeout(() => main.classList.remove('fx-enter'), 1300);
      main.querySelectorAll('.stat-value').forEach(decode);
      main.querySelectorAll('.chart polyline').forEach(draw);
    });
  }
  /** Digits of a figure flip like a decoder and settle left to right; the real text is always put back at the end. */
  function decode(el) {
    const nodes = []; const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (/[0-9\u0660-\u0669]/.test(n.nodeValue)) nodes.push([n, n.nodeValue]);
    if (!nodes.length) return;
    const total = nodes.reduce((s, [, v]) => s + (v.match(/[0-9\u0660-\u0669]/g) || []).length, 0), t0 = performance.now(), D = 650;
    const arabic = /[\u0660-\u0669]/.test(nodes[0][1]);
    const rnd = () => (arabic ? String.fromCharCode(0x660 + Math.floor(Math.random() * 10)) : String(Math.floor(Math.random() * 10)));
    (function frame(now) {
      const p = Math.min(1, ((now || performance.now()) - t0) / D), settled = Math.floor(p * total); let seen = 0;
      for (const [n, orig] of nodes) {
        n.nodeValue = p >= 1 ? orig : orig.replace(/[0-9\u0660-\u0669]/g, (c) => (seen++ < settled ? c : rnd()));
      }
      if (p < 1 && el.isConnected) requestAnimationFrame(frame); else for (const [n, orig] of nodes) n.nodeValue = orig;
    })();
  }
  function draw(pl) {
    let len = 0; try { len = pl.getTotalLength(); } catch (_) { return; }
    if (!len) return; pl.style.setProperty('--len', String(Math.ceil(len)));
    pl.style.strokeDasharray = String(Math.ceil(len)); pl.classList.add('fx-draw');
    setTimeout(() => { pl.classList.remove('fx-draw'); pl.style.strokeDasharray = ''; }, 1500);
  }

  // ---- 2. pointer glow on cards + 3. button ripple (delegated, one listener each) ----
  let raf = 0;
  document.addEventListener('pointermove', (e) => {
    if (raf || document.documentElement.dataset.fx !== 'on') return;
    raf = requestAnimationFrame(() => {
      raf = 0; const c = e.target.closest && e.target.closest('.card'); if (!c) return;
      const r = c.getBoundingClientRect(); c.style.setProperty('--mx', (e.clientX - r.left) + 'px'); c.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  }, { passive: true });
  document.addEventListener('pointerdown', (e) => {
    if (document.documentElement.dataset.fx !== 'on') return;
    const b = e.target.closest && e.target.closest('.btn'); if (!b || b.disabled) return;
    const r = b.getBoundingClientRect(), s = document.createElement('span'); s.className = 'ripple';
    s.style.left = (e.clientX - r.left) + 'px'; s.style.top = (e.clientY - r.top) + 'px'; b.appendChild(s); setTimeout(() => s.remove(), 700);
  }, { passive: true });

  // ---- 4. Settings > Animations switch (checkbox with data-fx-toggle, drawn by views.js) ----
  function syncToggle() { document.querySelectorAll('input[data-fx-toggle]').forEach((i) => { i.checked = stored() !== 'off'; i.disabled = FORCED_OFF || reduce.matches; }); }
  document.addEventListener('change', (e) => {
    if (!(e.target.matches && e.target.matches('input[data-fx-toggle]'))) return;
    try { localStorage.setItem(KEY, e.target.checked ? 'on' : 'off'); } catch (_) { /* ignore */ }
    apply(); if (e.target.checked) { lastView = null; onRender(); }
  });

  function start() {
    const main = view(); if (!main) return;
    new MutationObserver(() => { onRender(); syncToggle(); }).observe(main, { childList: true });
    const nav = document.getElementById('nav'); if (nav) new MutationObserver(onRender).observe(nav, { childList: true, subtree: true });
    onRender(); syncToggle();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
