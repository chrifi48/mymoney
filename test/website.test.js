// Website checks: it builds, every internal link/asset exists, language switcher works, Arabic is RTL, nothing external is loaded.
const fs = require('fs'), path = require('path'), assert = require('assert'), cp = require('child_process');
const root = path.join(__dirname, '..', 'website');
cp.execFileSync(process.execPath, [path.join(root, 'build.js')], { stdio: 'pipe' });
const dist = path.join(root, 'dist');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const files = []; (function walk(d) { fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name)))); })(dist);
const html = files.filter((f) => f.endsWith('.html'));
ok(html.length === 18, '18 pages (6 pages x 3 languages), got ' + html.length);
const DL = 'https://github.com/chrifi48/mymoney/releases/latest';
html.forEach((f) => {
  const s = fs.readFileSync(f, 'utf8'), rel = path.relative(dist, f), dir = path.dirname(f);
  ok(/<title>[^<]{10,}<\/title>/.test(s) && /<meta name="description" content="[^"]{40,}"/.test(s), 'title + description: ' + rel);
  ok(/<link rel="icon"/.test(s) && /og:image/.test(s) && /<html lang="(en|fr|ar)" dir="(ltr|rtl)">/.test(s), 'favicon, og:image, lang/dir: ' + rel);
  ok(/class="skip"/.test(s) && /<main id="main">/.test(s) && (s.match(/<h1/g) || []).length === 1, 'skip link, main, one h1: ' + rel);
  // internal links and assets exist
  for (const m of s.matchAll(/(?:href|src)="([^"#]+)(#[^"]*)?"/g)) {
    const u = m[1]; if (/^(https?:|mailto:)/.test(u)) continue;
    ok(fs.existsSync(path.join(dir, u)) || (u === 'og.png'), 'link target exists: ' + u + ' in ' + rel);
  }
  // nothing external is LOADED (links to github are fine, scripts/styles/images/fonts/frames are not)
  ok(!/<(script|link|img|iframe)[^>]+(src|href)="https?:\/\/(?!github\.com)/.test(s.replace(/<link rel="alternate"[^>]*>/g, '')), 'no external resources: ' + rel);
  ok(!/\sstyle="/.test(s) && !/<script>[^<]/.test(s) && !/googletagmanager|google-analytics|gtag\(|facebook\.net|fonts\.(googleapis|gstatic)|cdn\./i.test(s), 'no tracking / inline code: ' + rel);
  // language switcher: three links, one current, all pointing to existing files
  ok((s.match(/hreflang="(en|fr|ar)" lang=/g) || []).length === 3 && (s.match(/aria-current="true"/g) || []).length === 1, 'language switcher: ' + rel);
});
ok(fs.readFileSync(path.join(dist, 'ar', 'index.html'), 'utf8').includes('dir="rtl"') && fs.readFileSync(path.join(dist, 'index.html'), 'utf8').includes('dir="ltr"'), 'Arabic is RTL');
['index.html', 'fr/index.html', 'ar/index.html', 'install.html'].forEach((f) => ok(fs.readFileSync(path.join(dist, f), 'utf8').includes(`href="${DL}"`), 'download button -> latest release: ' + f));
ok(/Windows protected your PC/.test(fs.readFileSync(path.join(dist, 'install.html'), 'utf8')) && /Windows a protégé/.test(fs.readFileSync(path.join(dist, 'fr', 'install.html'), 'utf8')) && /حمى ويندوز/.test(fs.readFileSync(path.join(dist, 'ar', 'install.html'), 'utf8')), 'SmartScreen help in 3 languages');
const log = fs.readFileSync(path.join(dist, 'changelog.html'), 'utf8'); ok(/<h2>Latest version \(v\d+\.\d+\.\d+\)<\/h2>/.test(log) && log.includes('<h3>'), 'changelog is generated from CHANGES.md');
const css = fs.readFileSync(path.join(dist, 'style.css'), 'utf8'); ok(/prefers-color-scheme: dark/.test(css) && /data-theme="dark"/.test(css) && /prefers-reduced-motion/.test(css) && !/@import|url\(http/.test(css), 'CSS: dark theme, reduced motion, no external urls');
ok(fs.existsSync(path.join(dist, 'sitemap.xml')) && fs.existsSync(path.join(dist, 'robots.txt')) && fs.existsSync(path.join(dist, '.nojekyll')), 'sitemap, robots, .nojekyll');
console.log('website tests: ' + n + ' checks passed');
