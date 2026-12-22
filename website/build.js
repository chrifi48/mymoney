#!/usr/bin/env node
/**
 * Builds the static site into website/dist (plain HTML + CSS, no framework, no tracking, no external fonts or CDN).
 *   node website/build.js            -> website/dist/{index.html, fr/, ar/, style.css, ...}
 * English is at the root, French in /fr/, Arabic in /ar/. All links are relative, so the site works at any URL path
 * (https://chrifi48.github.io/mymoney/ today, a custom domain later).
 */
const fs = require('fs'), path = require('path');
const { L, DL, ISSUES, HISTORY } = require('./content.js');
const SITE_URL = process.env.SITE_URL || 'https://chrifi48.github.io/mymoney/';
const OUT = path.join(__dirname, 'dist'), SRC = path.join(__dirname, 'src');
const VERSION = require('../package.json').version;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const inline = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
const PAGES = ['index', 'install', 'features', 'privacy', 'faq', 'changelog'];
const FILE = (p) => (p === 'index' ? 'index.html' : p + '.html');

/** CHANGES.md -> HTML (headings, lists, bold, code; everything escaped first). */
function md(src) {
  const out = []; let list = null, para = [];
  const fp = () => { if (para.length) { out.push('<p>' + inline(para.join(' ')) + '</p>'); para = []; } }, fl = () => { if (list) { out.push('</' + list + '>'); list = null; } };
  src.replace(/\r/g, '').split('\n').forEach((ln) => {
    let m;
    if (!ln.trim()) { fp(); fl(); return; }
    if ((m = /^#\s+(.*)$/.exec(ln))) return;                                         // the document title is replaced by the page heading
    if ((m = /^#{2,4}\s+(.*)$/.exec(ln))) { fp(); fl(); out.push('<h3>' + inline(m[1]) + '</h3>'); return; }
    if ((m = /^\d+[.)]\s+(.*)$/.exec(ln))) { fp(); if (list !== 'ol') { fl(); out.push('<ol>'); list = 'ol'; } out.push('<li>' + inline(m[1]) + '</li>'); return; }
    if ((m = /^\s*[-*]\s+(.*)$/.exec(ln))) { fp(); if (list !== 'ul') { fl(); out.push('<ul>'); list = 'ul'; } out.push('<li>' + inline(m[1]) + '</li>'); return; }
    fl(); para.push(ln.trim());
  });
  fp(); fl(); return out.join('\n');
}

function page(lang, p) {
  const T = L[lang], root = lang === 'en' ? '' : '../', base = lang === 'en' ? '' : lang + '/';
  const key = { index: 'home', install: 'install', features: 'features', privacy: 'privacy', faq: 'faq', changelog: 'log' }[p];
  const title = T[key === 'home' ? 'home_t' : key + '_t'], desc = T[key === 'home' ? 'home_d' : key + '_d'];
  const nav = PAGES.map((q) => `<a href="${FILE(q)}"${q === p ? ' aria-current="page"' : ''}>${esc(T[q === 'index' ? 'home' : q === 'changelog' ? 'changelog' : q])}</a>`).join('');
  const langs = Object.keys(L).map((c) => `<a href="${root}${c === 'en' ? '' : c + '/'}${FILE(p)}" hreflang="${c}" lang="${c}"${c === lang ? ' aria-current="true"' : ''}>${esc(L[c].name)}</a>`).join('');
  const alt = Object.keys(L).map((c) => `<link rel="alternate" hreflang="${c}" href="${SITE_URL}${c === 'en' ? '' : c + '/'}${FILE(p) === 'index.html' ? '' : FILE(p)}">`).join('\n  ');
  let body = '';
  if (p === 'index') {
    body = `<section class="hero"><h1>${esc(T.h1)}</h1><p class="lead">${esc(T.lead)}</p><p><a class="btn" href="${DL}" rel="noopener">${esc(T.download)}</a> <a class="btn ghost" href="install.html">${esc(T.see)}</a></p><p class="note">${esc(T.dl_note)} · v${esc(VERSION)}</p></section>
<div class="grid">${T.cards.map((c) => `<div class="card"><h3>${esc(c[0])}</h3><p>${esc(c[1])}</p></div>`).join('')}</div>`;
  } else if (p === 'install') {
    body = `<h1>${esc(T.install_h)}</h1><ol class="steps">${T.install_steps.map((s) => `<li>${inline(s)}</li>`).join('')}</ol><p class="warn">${esc(T.install_tip)}</p><p><a class="btn" href="${DL}" rel="noopener">${esc(T.download)}</a></p>`;
  } else if (p === 'features') {
    body = `<h1>${esc(T.features_h)}</h1><div class="grid">${T.feat.map((c) => `<div class="card"><h3>${esc(c[0])}</h3><p>${esc(c[1])}</p></div>`).join('')}</div>`;
  } else if (p === 'privacy') {
    body = `<h1>${esc(T.privacy_h)}</h1>${T.privacy_body.map((s) => `<p>${inline(s)}</p>`).join('')}`;
  } else if (p === 'faq') {
    body = `<h1>${esc(T.faq_h)}</h1>${T.faq.map((q) => `<details><summary>${esc(q[0])}</summary><p>${esc(q[1])}</p></details>`).join('')}<p><a href="${ISSUES}" rel="noopener">${esc(T.report)}</a></p>`;
  } else {
    const cur = fs.existsSync(path.join(__dirname, '..', 'CHANGES.md')) ? md(fs.readFileSync(path.join(__dirname, '..', 'CHANGES.md'), 'utf8')) : '';
    const li = { en: 0, fr: 1, ar: 2 }[lang];
    body = `<h1>${esc(T.log_h)}</h1><div class="log"><h2>${esc(T.log_cur)} (v${esc(VERSION)})</h2>${cur}${lang === 'en' ? '' : '<p class="note">English</p>'}<h2>${esc(T.log_older)}</h2><ul>${HISTORY.map((h) => `<li><strong>${esc(h[0])}</strong>: ${esc(h[1][li])}</li>`).join('')}</ul></div>`;
  }
  return `<!DOCTYPE html>
<html lang="${lang}" dir="${T.dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(desc)}">
  <meta name="color-scheme" content="light dark">
  <link rel="icon" href="${root}favicon.svg" type="image/svg+xml">
  <link rel="stylesheet" href="${root}style.css">
  ${alt}
  <meta property="og:type" content="website"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
  <meta property="og:image" content="${SITE_URL}og.png"><meta property="og:locale" content="${lang}"><meta name="twitter:card" content="summary_large_image">
  <script src="${root}site.js" defer></script>
</head>
<body>
<a class="skip" href="#main">${esc(T.skip)}</a>
<header class="top"><a class="brand" href="index.html"><svg viewBox="0 0 64 64" aria-hidden="true"><rect width="64" height="64" rx="14" fill="#1d4ed8"/><path d="M14 46V20l18 18 18-18v26" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>MyMoney</a>
<nav class="main" aria-label="${esc(T.home)}">${nav}</nav>
<div class="tools"><span class="lang" role="group" aria-label="${esc(T.toggle)}">${langs}</span><button id="theme" type="button" aria-label="${esc(T.theme)}" title="${esc(T.theme)}">◐</button></div></header>
<main id="main">
${body}
</main>
<footer><p>${esc(T.foot)}</p><p><a href="${ISSUES}" rel="noopener">${esc(T.gh)}</a></p></footer>
</body>
</html>
`;
}

fs.rmSync(OUT, { recursive: true, force: true });
Object.keys(L).forEach((lang) => {
  const dir = lang === 'en' ? OUT : path.join(OUT, lang); fs.mkdirSync(dir, { recursive: true });
  PAGES.forEach((p) => fs.writeFileSync(path.join(dir, FILE(p)), page(lang, p)));
});
['style.css', 'site.js', 'favicon.svg', 'og.png'].forEach((f) => { if (fs.existsSync(path.join(SRC, f))) fs.copyFileSync(path.join(SRC, f), path.join(OUT, f)); });
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}sitemap.xml\n`);
fs.writeFileSync(path.join(OUT, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${Object.keys(L).flatMap((l) => PAGES.map((p) => `  <url><loc>${SITE_URL}${l === 'en' ? '' : l + '/'}${p === 'index' ? '' : FILE(p)}</loc></url>`)).join('\n')}\n</urlset>\n`);
console.log('website built:', OUT, `(${Object.keys(L).length * PAGES.length} pages)`);
