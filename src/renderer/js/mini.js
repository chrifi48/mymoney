(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const set = (id, txt) => { $(id).textContent = txt == null ? '' : String(txt); };
  window.mini.onState((s) => {
    const tx = (s && s.tx) || {};
    document.documentElement.dir = s && s.rtl ? 'rtl' : 'ltr';
    document.body.classList.toggle('dark', !!(s && s.theme === 'dark'));
    $('b-min').setAttribute('aria-label', tx.min || 'Minimize'); $('b-close').setAttribute('aria-label', tx.close || 'Close');
    if (!s || s.locked) { $('live').hidden = true; $('locked').hidden = false; set('l-msg', tx.locked || 'Locked'); set('l-btn', tx.unlock || 'Unlock'); return; }
    $('locked').hidden = true; $('live').hidden = false;
    set('k-safe', tx.safe); set('v-safe', s.hidden || s.safe == null ? '••••' : s.safe); $('q').placeholder = tx.quick || ''; set('q-add', tx.add); set('k-next', tx.next);
    set('v-next', s.next ? `${s.next.name} · ${s.next.date}${s.next.amount ? ' · ' + s.next.amount : ''}` : (tx.noBill || '—'));
  });
  $('l-btn').addEventListener('click', () => window.mini.unlock());
  $('b-close').addEventListener('click', () => window.mini.close()); $('b-min').addEventListener('click', () => window.mini.minimize());
  $('qf').addEventListener('submit', (e) => { e.preventDefault(); const v = $('q').value.trim(); if (v) { window.mini.quick(v); $('q').value = ''; } });
  window.mini.ready();
})();
