/**
 * Help center: articles are plain Markdown stored in help-en.js / help-fr.js / help-ar.js (HelpData). A tiny SAFE Markdown renderer turns
 * them into HTML: everything is escaped first, only a few markers are understood, and links can only point to other articles.
 * Contextual help ("?" button, F1) opens the article of the current page in a side panel.
 */
(function (root, factory) {
  const H = factory(root);
  if (typeof module === 'object' && module.exports) module.exports = H; else root.Help = H;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';
  const DATA = { en: {}, fr: {}, ar: {} };
  /** id -> {cat, page?, related?: [ids]}. cat: start | daily | plan | sec | trouble | faq. Order here is the order shown. */
  const META = {
    welcome: { cat: 'start', related: ['privacy', 'transactions', 'faq-backup'] }, privacy: { cat: 'start', related: ['backup', 'faq-privacy'] },
    dashboard: { cat: 'daily', page: ['dashboard', 'home'], related: ['transactions', 'budget'] }, transactions: { cat: 'daily', page: ['transactions'], related: ['templates', 'voice', 'import', 'undo'] },
    accounts: { cat: 'daily', page: ['accounts'], related: ['transactions'] }, budget: { cat: 'daily', page: ['budget'], related: ['transactions'] }, goals: { cat: 'daily', page: ['goals'], related: ['afford'] },
    debts: { cat: 'daily', page: ['debts'], related: ['loans'] }, gold: { cat: 'daily', page: ['gold'], related: [] }, invoices: { cat: 'daily', page: ['invoices'], related: ['transactions'] }, reports: { cat: 'daily', page: ['reports'], related: ['year'] },
    templates: { cat: 'daily', related: ['transactions'] }, voice: { cat: 'daily', related: ['transactions'] }, import: { cat: 'daily', related: ['transactions', 'undo'] }, undo: { cat: 'daily', related: [] },
    health: { cat: 'plan', page: ['health'] }, car: { cat: 'plan', page: ['car'] }, docs: { cat: 'plan', page: ['docs'], related: ['privacy'] }, ramadan: { cat: 'plan', page: ['ramadan'] }, split: { cat: 'plan', page: ['split'] }, projects: { cat: 'plan', page: ['projects'] },
    loans: { cat: 'plan', page: ['loans'], related: ['debts'] }, invest: { cat: 'plan', page: ['invest'] }, chal: { cat: 'plan', page: ['chal'], related: ['goals'] }, review: { cat: 'plan', page: ['review'] }, prices: { cat: 'plan', page: ['prices'], related: ['invoices'] },
    year: { cat: 'plan', page: ['year'] }, salary: { cat: 'plan', page: ['salary'] }, ach: { cat: 'plan', page: ['ach'] }, children: { cat: 'plan', page: ['children'] }, retire: { cat: 'plan', page: ['retire'] }, afford: { cat: 'plan', page: ['afford'], related: ['goals', 'budget'] },
    settings: { cat: 'sec', page: ['settings'], related: ['backup', 'display', 'faq-password'] }, backup: { cat: 'sec', related: ['cloud', 'faq-newpc'] }, cloud: { cat: 'sec', related: ['backup', 'faq-newpc'] }, check: { cat: 'sec', related: ['undo'] }, display: { cat: 'sec', related: [] },
    help: { cat: 'trouble', page: ['help'], related: ['feedback'] }, errors: { cat: 'trouble', related: ['feedback'] }, feedback: { cat: 'trouble', related: ['errors'] }, mini: { cat: 'daily', related: [] },
    'leave-backup': { cat: 'sec', related: ['backup', 'cloud', 'new-pc'] }, 'new-pc': { cat: 'sec', related: ['leave-backup', 'faq-newpc'] }, 'phone-backup': { cat: 'sec', related: ['cloud', 'leave-backup'] },
    'faq-password': { cat: 'faq' }, 'faq-phone': { cat: 'faq' }, 'faq-backup': { cat: 'faq', related: ['backup', 'cloud'] }, 'faq-updates': { cat: 'faq' }, 'faq-smartscreen': { cat: 'faq' }, 'faq-newpc': { cat: 'faq', related: ['cloud'] }, 'faq-privacy': { cat: 'faq', related: ['privacy'] },
  };
  const CATS = ['start', 'daily', 'plan', 'sec', 'trouble', 'faq'];

  // ---------------------------------------------------------------- safe Markdown -> HTML (a string of ALREADY ESCAPED html)
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  function inline(s) {
    let o = esc(s);
    o = o.replace(/`([^`]+)`/g, '<code>$1</code>');
    o = o.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/(^|[\s(])\*([^*\s][^*]*)\*(?=$|[\s).,;:!?])/g, '$1<em>$2</em>');
    o = o.replace(/\[([^\]]+)\]\(help:([a-z0-9-]{1,30})\)/g, (m, txt, id) => (META[id] ? `<button type="button" class="help-link" data-act="help-open" data-id="${id}">${txt}</button>` : txt));
    o = o.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');                                // any other link is dropped: only links between articles are allowed
    return o;
  }
  function md(src) {
    const lines = String(src || '').replace(/\r/g, '').split('\n'), out = []; let list = null, para = [];
    const flushP = () => { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } };
    const flushL = () => { if (list) { out.push(`</${list}>`); list = null; } };
    lines.forEach((ln) => {
      let m;
      if (!ln.trim()) { flushP(); flushL(); return; }
      if ((m = /^#{1,3}\s+(.*)$/.exec(ln))) { flushP(); flushL(); out.push('<h3>' + inline(m[1]) + '</h3>'); return; }
      if ((m = /^\d+[.)]\s+(.*)$/.exec(ln))) { flushP(); if (list !== 'ol') { flushL(); out.push('<ol>'); list = 'ol'; } out.push('<li>' + inline(m[1]) + '</li>'); return; }
      if ((m = /^[-*]\s+(.*)$/.exec(ln))) { flushP(); if (list !== 'ul') { flushL(); out.push('<ul>'); list = 'ul'; } out.push('<li>' + inline(m[1]) + '</li>'); return; }
      if ((m = /^>\s*(tip|warn)?:?\s*(.*)$/i.exec(ln))) { flushP(); flushL(); out.push(`<p class="${/^warn/i.test(m[1] || '') ? 'warn' : 'tip'}">` + inline(m[2]) + '</p>'); return; }
      flushL(); para.push(ln.trim());
    });
    flushP(); flushL(); return out.join('\n');
  }

  // ---------------------------------------------------------------- articles + search
  const lang = () => (root.I18n && root.I18n.lang) || 'en';
  const add = (l, obj) => { Object.assign(DATA[l], obj); };
  const art = (id, l) => { const d = DATA[l || lang()] || DATA.en; const a = d[id] || DATA.en[id]; return a ? { id, title: a[0], md: a[1], cat: (META[id] || {}).cat } : null; };
  const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f\u064B-\u065F]/g, '').toLowerCase();
  function search(q, l) {
    const toks = fold(q).split(/\s+/).filter((x) => x.length > 1); if (!toks.length) return [];
    return Object.keys(META).map((id) => {
      const a = art(id, l); if (!a) return null; const ti = fold(a.title), tx = fold(a.md); let sc = 0;
      for (const tk of toks) { if (ti.includes(tk)) sc += 5; if (tx.includes(tk)) sc += 1; else if (!ti.includes(tk)) return null; }     // every word must appear somewhere
      return { id, title: a.title, cat: a.cat, score: sc, snippet: snip(a.md, toks) };
    }).filter(Boolean).sort((a, b) => b.score - a.score);
  }
  function snip(text, toks) { const t = text.replace(/[#*`>\n]+/g, ' '), f = fold(t); let i = -1; for (const tk of toks) { i = f.indexOf(tk); if (i >= 0) break; } i = Math.max(0, i - 30); return t.slice(i, i + 100).trim(); }
  const forPage = (view) => Object.keys(META).find((id) => (META[id].page || []).includes(view)) || 'welcome';
  const ids = (cat) => Object.keys(META).filter((id) => META[id].cat === cat && (DATA.en[id] || DATA[lang()][id]));

  return { DATA, META, CATS, md, inline, esc, add, art, search, forPage, ids };
});
