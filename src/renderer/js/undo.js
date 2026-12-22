/**
 * Undo / redo for the whole app (last 50 actions, kept in memory for the session only - never saved to disk).
 * Every commit() records WHICH parts of the data changed (before/after text of those parts only), so a bulk action
 * (an import of 120 rows) is one single step. Security actions (password, 2FA, recovery key) are not part of the data
 * and can never be undone: they leave a "barrier" so Ctrl+Z explains why.
 */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {}), S = new Proxy({}, { get: (_, k) => (App.S || {})[k], set: (_, k, v) => { App.S[k] = v; return true; } }), t = (k, p) => root.t(k, p);
  const LIMIT = 50, MAX_BYTES = 120 * 1024 * 1024;
  const SKIP = new Set(['notified', 'mods.ach', 'mods.home', 'mods.help']);     // background bookkeeping: never an undo step by itself
  let snap = {}, stack = [], redo = [], bytes = 0, lastUser = 0, suspend = false, lastToast = null;
  const U = (App.undo = {});

  const sections = (d) => {
    const o = {};
    Object.keys(d).forEach((k) => {
      if (k === 'mods' && d.mods && typeof d.mods === 'object') Object.keys(d.mods).forEach((m) => { o['mods.' + m] = JSON.stringify(d.mods[m]); });
      else o[k] = JSON.stringify(d[k]);
    });
    return o;
  };
  const setSection = (k, str) => {
    if (k.startsWith('mods.')) { if (str === undefined) delete S.data.mods[k.slice(5)]; else S.data.mods[k.slice(5)] = JSON.parse(str); }
    else if (str === undefined) delete S.data[k]; else S.data[k] = JSON.parse(str);
  };
  const size = (e) => Object.keys(e.before).reduce((s, k) => s + (e.before[k] || '').length + (e.after[k] || '').length, 0);
  const trim = () => { while (stack.length > LIMIT || (bytes > MAX_BYTES && stack.length > 1)) { const e = stack.shift(); bytes -= e.size || 0; } };

  U.reset = () => { snap = S.data ? sections(S.data) : {}; stack = []; redo = []; bytes = 0; };
  U.clear = () => { snap = {}; stack = []; redo = []; bytes = 0; };
  U.canUndo = () => stack.some((e) => !e.barrier);
  U.depth = () => stack.length;
  U.barrier = (label) => { stack.push({ barrier: true, label, before: {}, after: {}, size: 0 }); redo = []; trim(); };

  /** Called by commit() after the data was changed. */
  U.record = (label) => {
    if (!S.data || S.locked || suspend) return;
    const now = sections(S.data), before = {}, after = {}; let n = 0, tracked = 0;
    new Set(Object.keys(now).concat(Object.keys(snap))).forEach((k) => { if (now[k] !== snap[k]) { before[k] = snap[k]; after[k] = now[k]; n++; if (!SKIP.has(k)) tracked++; } });
    snap = now;
    if (!n || !tracked || Date.now() - lastUser > 4000) return;                  // only changes the user just made become steps
    const e = { before, after, label: label || '', t: Date.now() }; e.size = size(e);
    stack.push(e); bytes += e.size; redo = []; trim();
    offer(e);
  };

  function offer(e) {
    const host = document.getElementById('toasts'); if (!host) return;
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'toast-act'; btn.textContent = t('undo.btn');
    btn.addEventListener('click', () => { U.undo(); btn.closest('.toast') && btn.closest('.toast').remove(); });
    let el = lastToast && lastToast.el.isConnected && Date.now() - lastToast.at < 1500 && !lastToast.el.querySelector('.toast-act') ? lastToast.el : null;
    if (!el) el = root.UI.toast(t('undo.done'), 'ok');
    if (!el) return;
    el.appendChild(btn); el.dataset.keep = '1'; el.dataset.until = String(Date.now() + 8000);
    setTimeout(() => { if (el.isConnected) { el.classList.add('out'); setTimeout(() => el.remove(), 300); } }, 8000);
  }
  U.noteToast = (el) => { lastToast = { el, at: Date.now() }; };

  function apply(e, dir) {
    suspend = true;
    try {
      const from = dir === 'undo' ? e.before : e.after;
      Object.keys(from).forEach((k) => setSection(k, from[k]));
      snap = sections(S.data);
    } finally { suspend = false; }
    App.h.persist(); App.h.render();
  }
  U.undo = () => {
    if (S.locked || !S.data) return;
    const top = stack[stack.length - 1];
    if (!top) return root.UI.toast(t('undo.nothing'), 'info');
    if (top.barrier) { stack.pop(); return root.UI.toast(t('undo.sec'), 'warn'); }
    stack.pop(); bytes -= top.size || 0; apply(top, 'undo'); redo.push(top);
    root.UI.toast(t('undo.undone') + ' · Ctrl+Y', 'info');
  };
  U.redo = () => {
    if (S.locked || !S.data) return;
    const e = redo.pop(); if (!e) return root.UI.toast(t('undo.nothingRedo'), 'info');
    apply(e, 'redo'); stack.push(e); bytes += e.size || 0; root.UI.toast(t('undo.redone'), 'info');
  };

  // what counts as "the user just did something"
  ['pointerdown', 'keydown', 'submit', 'change'].forEach((ev) => document.addEventListener(ev, () => { lastUser = Date.now(); }, true));
  document.addEventListener('keydown', (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const k = e.key.toLowerCase(); if (k !== 'z' && k !== 'y') return;
    const a = document.activeElement, typing = a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.tagName === 'SELECT' || a.isContentEditable);
    if (typing || document.querySelector('#modal-root .modal') || S.locked) return;                 // keep the normal text undo inside fields and dialogs
    e.preventDefault();
    if (k === 'y' || e.shiftKey) U.redo(); else U.undo();
  });
})(typeof window !== 'undefined' ? window : globalThis);
