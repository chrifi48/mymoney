/** Guided tour engine: dim overlay + highlighted part + a small card (Next / Back / Skip). Keyboard, RTL, dark mode and resize aware. */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {}), { html } = root.UI, t = (k, p) => root.t(k, p), S = () => App.S, T = (App.tour = {});
  if (/[?&]tour=off/.test(location.search)) { T.after = () => {}; T.start = () => {}; T.off = true; return; }   // automated tests
  let run = null, timer = null;
  const help = () => (S().data && S().data.mods && S().data.mods.help) || null;
  const visible = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.bottom > 0 && r.top < innerHeight; };
  const find = (sel) => { for (const part of String(sel).split(',')) { const e = document.querySelector(part.trim()); if (visible(e)) return e; } return null; };
  const view = () => S().view;
  const pageName = (v) => { const k = 'm.' + v + '.name'; const n = t(k); return n === k ? t('nav.' + v) : n; };
  const pageDesc = (v) => { const k = 'm.' + v + '.desc'; const n = t(k); return n === k ? t('m.core.' + v) : n; };

  function steps(v) { return (root.Tours.CONFIG[v] || root.Tours.generic()); }
  T.stop = (markDone) => {
    if (!run) return; const v = run.view;
    ['tour-dim', 'tour-hole', 'tour-card'].forEach((c) => { const e = document.querySelector('.' + c); if (e) e.remove(); });
    document.removeEventListener('keydown', onKey, true); root.removeEventListener('resize', place); document.getElementById('view') && document.getElementById('view').removeEventListener('scroll', place);
    const h = help(); if (markDone && h) { h.done[v] = root.Core.today(); if (v === 'dashboard') h.homeTour = true; App.h.persist(); }
    const prev = run.opener; run = null; if (prev && prev.isConnected) try { prev.focus(); } catch (_) { /* ignore */ }
  };
  function place() {
    if (!run) return; const st = run.list[run.i]; const el = find(st.sel);
    if (!el) { next(1, true); return; }
    el.scrollIntoView({ block: 'nearest' });
    const r = el.getBoundingClientRect(), pad = 6, hole = document.querySelector('.tour-hole'), card = document.querySelector('.tour-card');
    hole.style.left = (r.left - pad) + 'px'; hole.style.top = (r.top - pad) + 'px'; hole.style.width = (r.width + pad * 2) + 'px'; hole.style.height = (r.height + pad * 2) + 'px';
    const cw = card.offsetWidth, ch = card.offsetHeight, rtl = document.documentElement.dir === 'rtl';
    let top = r.bottom + 14; if (top + ch > innerHeight - 8) top = Math.max(8, r.top - ch - 14); if (top + ch > innerHeight - 8) top = Math.max(8, innerHeight - ch - 8);
    let left = rtl ? r.right - cw : r.left; left = Math.min(Math.max(8, left), innerWidth - cw - 8);
    card.style.top = top + 'px'; card.style.left = left + 'px';
  }
  function render() {
    const st = run.list[run.i], g = st.k.startsWith('gen.');
    const title = g ? t('tour.' + st.k + '.t', { name: pageName(run.view) }) : t('tour.' + st.k + '.t'), body = g ? t('tour.' + st.k + '.d', { name: pageName(run.view), desc: pageDesc(run.view) }) : t('tour.' + st.k + '.d');
    const card = document.querySelector('.tour-card'), last = run.i === run.list.length - 1;
    card.innerHTML = html`<h3 id="tour-t">${title}</h3><p id="tour-d">${body}</p>
      <div class="tour-foot"><span class="grow">${t('tour.step', { n: run.i + 1, m: run.list.length })}</span>${run.i > 0 ? html`<button type="button" class="btn ghost sm" data-tour="back">${t('tour.back')}</button>` : ''}<button type="button" class="btn ghost sm" data-tour="skip">${t('tour.skip')}</button><button type="button" class="btn primary sm" data-tour="next">${last ? t('tour.done') : t('tour.next')}</button></div>
      <label class="tour-never"><input type="checkbox" data-tour-never> ${t('tour.never')}</label>`.s;
    card.setAttribute('aria-labelledby', 'tour-t'); card.setAttribute('aria-describedby', 'tour-d');
    place(); const n = card.querySelector('[data-tour=next]'); if (n) n.focus();
  }
  function next(dir, skipping) {
    if (!run) return; let i = run.i + dir;
    while (i >= 0 && i < run.list.length && !find(run.list[i].sel)) i += dir;           // steps whose part is not on screen are skipped
    if (i < 0) { if (skipping) return T.stop(true); return; }
    if (i >= run.list.length) return T.stop(true);
    run.i = i; render();
  }
  function onKey(e) {
    if (!run) return;
    const rtl = document.documentElement.dir === 'rtl';
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); T.stop(true); }
    else if (e.key === 'Enter' && !(e.target.matches && e.target.matches('[data-tour=back],[data-tour=skip],[data-tour-never]'))) { e.preventDefault(); next(1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); next(rtl ? -1 : 1); } else if (e.key === 'ArrowLeft') { e.preventDefault(); next(rtl ? 1 : -1); }
    else if (e.key === 'Tab') { const f = Array.from(document.querySelectorAll('.tour-card button, .tour-card input')); if (!f.length) return; const a = document.activeElement, i = f.indexOf(a); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length].focus(); }
  }
  /** Start the tour of a page now (used by "Restart tours" and by first visits). */
  T.start = (v) => {
    if (run) return; const list = steps(v).filter((s) => find(s.sel)); if (!list.length) return;
    const dim = document.createElement('div'); dim.className = 'tour-dim'; const hole = document.createElement('div'); hole.className = 'tour-hole';
    const card = document.createElement('div'); card.className = 'tour-card'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'true');
    document.body.append(dim, hole, card); run = { view: v, list, i: 0, opener: document.activeElement };
    card.addEventListener('click', (e) => {
      const b = e.target.closest('[data-tour]'); if (!b) return; const a = b.dataset.tour;
      if (a === 'next') next(1); else if (a === 'back') next(-1); else T.stop(true);
    });
    card.addEventListener('change', (e) => { if (e.target.matches('[data-tour-never]')) { const h = help(); if (h) { h.toursOff = e.target.checked; App.h.persist(); } } });
    document.addEventListener('keydown', onKey, true); root.addEventListener('resize', place); const m = document.getElementById('view'); if (m) m.addEventListener('scroll', place);
    render();
  };
  /** Called after every page draw: first visit of a page -> its short tour. */
  T.after = (v) => {
    clearTimeout(timer); const h = help(); if (!h || h.toursOff || h.done[v] || run) return;
    timer = setTimeout(() => { const hh = help(); if (!hh || hh.toursOff || hh.done[v] || run || S().view !== v || S().locked || document.querySelector('#modal-root .modal') || document.getElementById('lock') && !document.getElementById('lock').hidden) return; T.start(v); }, 900);
  };
  T.restart = () => { const h = help(); if (!h) return; h.done = {}; h.toursOff = false; h.homeTour = false; App.h.persist(); App.h.go('dashboard'); };
  Object.assign(App.ACT || (App.ACT = {}), { 'tours-restart': () => { T.restart(); root.UI.toast(t('tour.restarted'), 'ok'); } });
})(typeof window !== 'undefined' ? window : globalThis);
