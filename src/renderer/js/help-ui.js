/** Help center screens: the Help page (search, categories, FAQ) and the side panel that opens one article (also from the "?" button / F1). */
(function (root) {
  'use strict';
  const App = (root.App = root.App || {}), { html, raw } = root.UI, Help = root.Help, t = (k, p) => root.t(k, p), S = () => App.S;
  const st = { id: null, q: '', cat: '', back: [] };
  let panel = null, opener = null;
  const A = (App.help = {});

  const catName = (c) => t('hp.cat.' + c);
  function results() {
    const q = st.q.trim();
    if (q.length > 1) {
      const r = Help.search(q);
      return r.length ? html`<ul class="help-list">${r.map((x) => html`<li><button type="button" data-act="help-open" data-id="${x.id}">${x.title}<small>${catName(x.cat)} · ${x.snippet}</small></button></li>`)}</ul>` : html`<div class="no-results"><span>${t('em.noResults')}</span><button type="button" class="btn ghost" data-act="help-clear">${t('em.clear')}</button></div>`;
    }
    const cats = st.cat ? [st.cat] : Help.CATS;
    return html`${cats.map((c) => { const ids = Help.ids(c); return ids.length ? html`<h3 class="help-h">${catName(c)}</h3><ul class="help-list">${ids.map((id) => { const a = Help.art(id); return html`<li><button type="button" data-act="help-open" data-id="${id}">${a.title}</button></li>`; })}</ul>` : ''; })}`;
  }
  function listView() {
    return html`<label class="sr-only" for="help-q">${t('hp.search')}</label><input id="help-q" class="help-search" type="search" data-help-q value="${st.q}" placeholder="${t('hp.search')}" autocomplete="off">
      <div class="help-cats" role="group" aria-label="${t('hp.categories')}"><button type="button" class="${st.cat ? '' : 'on'}" data-act="help-cat" data-cat="" aria-pressed="${!st.cat}">${t('hp.all')}</button>${Help.CATS.map((c) => html`<button type="button" class="${st.cat === c ? 'on' : ''}" data-act="help-cat" data-cat="${c}" aria-pressed="${st.cat === c}">${catName(c)}</button>`)}</div>
      <div id="help-results">${results()}</div>`;
  }
  function articleView(id) {
    const a = Help.art(id); if (!a) return listView();
    const rel = ((Help.META[id] || {}).related || []).map((r) => Help.art(r)).filter(Boolean);
    return html`<article class="help-art" lang="${root.I18n.lang}"><p class="muted small">${catName(a.cat)}</p>${raw(Help.md(a.md))}</article>
      ${rel.length ? html`<h3 class="help-h">${t('hp.related')}</h3><ul class="help-list">${rel.map((r) => html`<li><button type="button" data-act="help-open" data-id="${r.id}">${r.title}</button></li>`)}</ul>` : ''}
      <div class="help-more"><button type="button" class="btn ghost" data-act="feedback">${t('fb.title')}</button><button type="button" class="btn ghost" data-act="help-all">${t('hp.all')}</button></div>`;
  }
  function draw() {
    if (!panel) return;
    const a = st.id ? Help.art(st.id) : null;
    panel.innerHTML = html`<div class="help-head">${st.id ? html`<button type="button" class="icon-btn" data-act="help-back" aria-label="${t('hp.back')}">${root.App.mods ? App.mods.icon('chev') : '‹'}</button>` : ''}<h2 id="help-title">${a ? a.title : t('hp.title')}</h2><button type="button" class="icon-btn" data-act="help-close" aria-label="${t('close')}">✕</button></div>
      <div class="help-body" tabindex="-1">${st.id ? articleView(st.id) : listView()}</div>`.s;
    panel.setAttribute('aria-labelledby', 'help-title');
  }
  function ensure() {
    if (panel) return panel;
    panel = document.createElement('aside'); panel.id = 'help-panel'; panel.className = 'help-panel'; panel.hidden = true; panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'false');
    document.body.appendChild(panel);
    panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); A.close(); } });
    panel.addEventListener('input', (e) => { if (e.target.matches('[data-help-q]')) { st.q = e.target.value; const r = panel.querySelector('#help-results'); if (r) r.innerHTML = results().s; } });
    return panel;
  }
  /** Open the panel on one article (or the page's own article when no id is given). */
  A.open = (id) => {
    ensure(); opener = document.activeElement;
    st.id = id || Help.forPage(S().view); st.q = '';
    draw(); panel.hidden = false;
    const b = panel.querySelector('.help-body'); if (b) { b.scrollTop = 0; b.focus(); }
  };
  A.home = () => { ensure(); st.id = null; draw(); panel.hidden = false; const i = panel.querySelector('#help-q'); if (i) i.focus(); };
  A.close = () => { if (!panel) return; panel.hidden = true; st.id = null; if (opener && opener.isConnected) { try { opener.focus(); } catch (_) { /* ignore */ } } };
  A.isOpen = () => !!panel && !panel.hidden;
  A.redraw = () => { if (A.isOpen()) draw(); };

  // the Help page (tile)
  function page() {
    const M = App.mods;
    return html`${M.head('help', html`<button class="btn ghost" data-act="feedback">${t('fb.title')}</button>`)}
      <section class="card help-page">${listView()}</section>`;
  }
  root.Views.help = page;

  Object.assign(App.ACT || (App.ACT = {}), {
    'help-open': (el) => { const id = el.dataset.id; if (!Help.META[id]) return; if (!A.isOpen()) { A.open(id); return; } st.id = id; draw(); const b = panel.querySelector('.help-body'); if (b) { b.scrollTop = 0; b.focus(); } },
    'help-page': () => A.open(), 'help-close': () => A.close(), 'help-back': () => { st.id = null; draw(); const i = panel.querySelector('#help-q'); if (i) i.focus(); }, 'help-all': () => { st.id = null; draw(); },
    'help-cat': (el) => { st.cat = el.dataset.cat || ''; if (A.isOpen()) draw(); else App.h.render(); }, 'help-clear': () => { st.q = ''; if (A.isOpen()) draw(); else App.h.render(); },
  });
  // search typed on the Help PAGE (not the panel)
  document.addEventListener('input', (e) => { if (e.target.matches && e.target.matches('[data-help-q]') && !e.target.closest('#help-panel')) { st.q = e.target.value; const r = document.getElementById('help-results'); if (r) r.innerHTML = results().s; } });
  A.reset = () => { if (panel) panel.hidden = true; st.id = null; st.q = ''; st.cat = ''; };
})(typeof window !== 'undefined' ? window : globalThis);
