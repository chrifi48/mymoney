/**
 * MyMoney UI toolkit: safe HTML templating, formatting, modal / toast helpers and SVG charts.
 * Everything user-typed goes through html`` which escapes by default, so there is no XSS path.
 */
(function (root) {
  'use strict';

  // ---------- safe templating ----------
  class Safe { constructor(s) { this.s = s; } }
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ESC[c]);
  const raw = (s) => new Safe(String(s));
  const toS = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(toS).join('') : v == null || v === false ? '' : esc(v));
  /** Tagged template: interpolated values are escaped unless they are Safe (nested html``) or arrays of Safe. */
  function html(strings, ...vals) {
    let out = strings[0];
    vals.forEach((v, i) => { out += toS(v) + strings[i + 1]; });
    return new Safe(out);
  }
  const $ = (sel, el) => (el || document).querySelector(sel);
  const $$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));

  // ---------- formatting ----------
  const LOCALES = { en: 'en-US', fr: 'fr-FR', ar: 'ar-u-nu-latn' };
  const fmt = { lang: 'en', currency: 'MAD', hide: false };   // hide = privacy mode: amounts shown as ••••
const MASK = '••••';
  const loc = () => LOCALES[fmt.lang] || 'en-US';
  function money(n, opts) {
    if (fmt.hide) return MASK;
    try { return new Intl.NumberFormat(loc(), Object.assign({ style: 'currency', currency: fmt.currency }, opts)).format(n || 0); }
    catch (_) { return (n || 0).toFixed(2) + ' ' + fmt.currency; }
  }
  const money0 = (n) => money(n, { maximumFractionDigits: 0, minimumFractionDigits: 0 });   // (masked too, through money)
  const compact = (n) => fmt.hide ? '' : new Intl.NumberFormat(loc(), { notation: 'compact', maximumFractionDigits: 1 }).format(n || 0);
  const num = (n, d = 0) => new Intl.NumberFormat(loc(), { maximumFractionDigits: d }).format(n || 0);
  const pct = (n) => num(n, 0) + '%';
  /** Weights: up to 3 decimals + "g" (12.500 g); masked in privacy mode like money. */
  const grams = (n) => (fmt.hide ? MASK : new Intl.NumberFormat(loc(), { minimumFractionDigits: 3, maximumFractionDigits: 3 }).format(n || 0) + ' g');
  /** 'YYYY-MM-DD' -> localized date. Parsed manually to avoid timezone shifts. */
  function dateFmt(s, opts) {
    if (!s) return '';
    const [y, m, d] = s.split('-').map(Number);
    return new Intl.DateTimeFormat(loc(), opts || { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(y, m - 1, d));
  }
  const monthLabel = (ym, short) => dateFmt(ym + '-01', short ? { month: 'short' } : { month: 'long', year: 'numeric' });

  // ---------- toast ----------
  function toast(msg, kind) {
    const host = $('#toasts'); if (!host) return null;
    const el = document.createElement('div');
    el.className = 'toast ' + (kind || 'info');
    el.textContent = msg;
    host.appendChild(el);
    setTimeout(() => { if (el.dataset.keep) return; el.classList.add('out'); setTimeout(() => el.remove(), 300); }, 4200);
    if (root.App && root.App.undo && root.App.undo.noteToast) root.App.undo.noteToast(el);
    return el;
  }

  // ---------- modal ----------
  let modalStack = [];
  /**
   * openModal({ title, body, submit, cancel, wide, onSubmit(formData, form), onOpen(form), noForm })
   * onSubmit may return false (stay open) or a Promise.
   */
  function openModal(o) {
    const host = $('#modal-root');
    const wrap = document.createElement('div');
    wrap.className = 'modal-backdrop';
    wrap.innerHTML = html`<div class="modal ${o.wide ? 'wide' : ''} ${o.cls || ''}" role="dialog" aria-modal="true" aria-label="${o.title}">
      <div class="modal-head"><h3>${o.title}</h3>${o.persistent ? '' : html`<button type="button" class="icon-btn" data-modal-close aria-label="Close">✕</button>`}</div>
      <form class="modal-body" novalidate>${o.body}
        <div class="modal-foot">
          ${o.cancel === false ? '' : html`<button type="button" class="btn ghost" data-modal-close>${o.cancel || 'Cancel'}</button>`}
          ${o.submit === false ? '' : html`<button type="submit" class="btn primary">${o.submit || 'Save'}</button>`}
        </div></form></div>`.s;
    host.appendChild(wrap);
    const form = $('form', wrap);
    const close = () => { wrap.remove(); modalStack = modalStack.filter((m) => m.wrap !== wrap); if (o.onClose) o.onClose(); };
    modalStack.push({ wrap, close, persistent: !!o.persistent });
    wrap.addEventListener('click', (e) => { if (e.target.closest('[data-modal-close]')) close(); });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!o.onSubmit) return close();
      const btn = $('button[type=submit]', form); if (btn) btn.disabled = true;
      try { const r = await o.onSubmit(new FormData(form), form); if (r !== false) close(); }
      finally { if (btn) btn.disabled = false; }
    });
    if (o.onOpen) o.onOpen(form, close);
    const first = $('[autofocus], input:not([type=hidden]):not([type=radio]), select', form); if (first) first.focus();
    return { close, form };
  }
  /** Esc / backdrop: closes the top dialog unless it is "persistent" (recovery-key and forced-password dialogs must be completed). */
  const closeTopModal = () => { const m = modalStack[modalStack.length - 1]; if (m && !m.persistent) { m.close(); return true; } return !!m; };
  const closeAllModals = () => { modalStack.slice().forEach((m) => m.close()); };

  /** Promise-based confirm dialog (native confirm() steals focus in Electron). */
  function confirmBox(message, okLabel, cancelLabel, danger) {
    return new Promise((resolve) => {
      let done = false;
      const m = openModal({
        title: message, body: html``, submit: okLabel, cancel: cancelLabel,
        onSubmit: () => { done = true; resolve(true); },
      });
      if (danger) $('button[type=submit]', m.form).classList.replace('primary', 'danger');
      const obs = new MutationObserver(() => { if (!document.body.contains(m.form)) { obs.disconnect(); if (!done) resolve(false); } });
      obs.observe($('#modal-root'), { childList: true });
    });
  }

  // ---------- charts (plain SVG, no libraries, works offline) ----------
  /** Donut chart. items: [{label, value, color}]. */
  function donut(items, centerTop, centerBottom) {
    const total = items.reduce((s, i) => s + i.value, 0);
    const R = 70, C = 2 * Math.PI * R;
    let off = 0;
    const segs = total > 0 ? items.map((i) => {
      const len = (i.value / total) * C;
      const el = html`<circle r="${R}" cx="100" cy="100" fill="none" stroke="${i.color}" stroke-width="30" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 100 100)"><title>${i.label}: ${money(i.value)} (${pct((i.value / total) * 100)})</title></circle>`;
      off += len; return el;
    }) : [html`<circle r="${R}" cx="100" cy="100" fill="none" stroke="var(--line)" stroke-width="30"/>`];
    return html`<svg viewBox="0 0 200 200" class="donut" role="img" aria-label="${centerBottom || ''}">${segs}
      <text x="100" y="98" text-anchor="middle" class="donut-top">${centerTop}</text>
      <text x="100" y="118" text-anchor="middle" class="donut-sub">${centerBottom}</text></svg>`;
  }

  /** Nice rounded maximum for an axis. */
  function niceMax(v) {
    if (v <= 0) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
  }
  /** Line chart. series: [{name, color, values[]}], labels: [] (same length). */
  function lineChart(series, labels) {
    const W = 640, H = 240, L = 46, Rr = 12, T = 12, B = 28, iw = W - L - Rr, ih = H - T - B;
    const max = niceMax(Math.max(...series.flatMap((s) => s.values), 1));
    const x = (i) => L + (labels.length === 1 ? iw / 2 : (i / (labels.length - 1)) * iw);
    const y = (v) => T + ih - (v / max) * ih;
    const grid = [0, 1, 2, 3, 4].map((k) => { const v = (max / 4) * k; return html`<line x1="${L}" x2="${W - Rr}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="axis">${compact(v)}</text>`; });
    const xl = labels.map((l, i) => html`<text x="${x(i)}" y="${H - 8}" text-anchor="middle" class="axis">${l}</text>`);
    const lines = series.map((s) => {
      const pts = s.values.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
      return html`<polyline points="${pts}" fill="none" stroke="${s.color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>
        ${s.values.map((v, i) => html`<circle cx="${x(i)}" cy="${y(v)}" r="3.5" fill="${s.color}"><title>${s.name} - ${labels[i]}: ${money(v)}</title></circle>`)}`;
    });
    return html`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${t('a11y.chart')}">${grid}${xl}${lines}</svg>`;
  }
  /** Grouped bar chart (two series). */
  function barChart(series, labels) {
    const W = 640, H = 240, L = 46, Rr = 12, T = 12, B = 28, iw = W - L - Rr, ih = H - T - B;
    const max = niceMax(Math.max(...series.flatMap((s) => s.values), 1));
    const y = (v) => T + ih - (v / max) * ih;
    const gw = iw / labels.length, bw = Math.min(16, (gw - 6) / series.length);
    const grid = [0, 1, 2, 3, 4].map((k) => { const v = (max / 4) * k; return html`<line x1="${L}" x2="${W - Rr}" y1="${y(v)}" y2="${y(v)}" class="gl"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" class="axis">${compact(v)}</text>`; });
    const bars = labels.map((l, i) => {
      const gx = L + i * gw + (gw - bw * series.length) / 2;
      return html`${series.map((s, k) => html`<rect x="${gx + k * bw}" y="${y(s.values[i])}" width="${bw - 1}" height="${Math.max(0, T + ih - y(s.values[i]))}" rx="2" fill="${s.color}"><title>${s.name} - ${l}: ${money(s.values[i])}</title></rect>`)}
        <text x="${L + i * gw + gw / 2}" y="${H - 8}" text-anchor="middle" class="axis">${l}</text>`;
    });
    return html`<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="${t('a11y.chart')}">${grid}${bars}</svg>`;
  }

  // ---------- dynamic styles without inline style attributes ----------
  // CSP style-src 'self' forbids style="..." attributes, so markup carries data-c / data-bg / data-w and this code
  // sets the real style through the CSSOM. Values are VALIDATED here, so even a tampered data file or backup
  // cannot inject CSS (only #RRGGBB colors and numbers 0-100 are ever applied).
  const HEX = /^#[0-9a-fA-F]{6}$/;
  function applyDynamic(el) {
    if (el.nodeType !== 1) return;
    const nodes = [el, ...el.querySelectorAll('[data-c],[data-bg],[data-w]')];
    nodes.forEach((n) => {
      const d = n.dataset; if (!d) return;
      if ('c' in d) n.style.setProperty('--c', HEX.test(d.c) ? d.c : '#64748b');
      if ('bg' in d) n.style.setProperty('background', HEX.test(d.bg) ? d.bg : '#64748b');
      if ('w' in d) { const w = Number(d.w); n.style.setProperty('width', (isFinite(w) ? Math.max(0, Math.min(100, w)) : 0) + '%'); }
    });
  }
  // Runs before the browser paints: every node added by innerHTML gets styled automatically.
  new MutationObserver((muts) => muts.forEach((m) => m.addedNodes.forEach(applyDynamic))).observe(document.documentElement, { childList: true, subtree: true });

  root.UI = { applyDynamic, Safe, esc, raw, html, $, $$, fmt, money, money0, compact, num, pct, grams, dateFmt, monthLabel, toast, openModal, closeTopModal, closeAllModals, confirmBox, donut, lineChart, barChart };
})(window);
