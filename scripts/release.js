#!/usr/bin/env node
/**
 * npm run release            publish the current version if it is not on GitHub yet, otherwise bump the patch number first
 * npm run release -- minor   (or major / patch / 1.6.0) force a bump
 * npm run release -- --dry-run   test + build, upload nothing (no token needed)
 *
 * What it does: refuses to run unless "origin" is chrifi48/mymoney -> runs the tests -> (bumps the version) -> builds the NSIS
 * installer -> creates a DRAFT release v<version> with the notes from CHANGES.md -> uploads MyMoney-Setup-x.y.z.exe, latest.yml and
 * the .blockmap -> only then PUBLISHES it (so users never see a half-uploaded release).
 *
 * The GitHub token is read ONLY from the GH_TOKEN environment variable. It is never written to a file or printed.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const cp = require('child_process');

const OWNER = 'chrifi48', REPO = 'mymoney', ROOT = path.join(__dirname, '..');
const API = 'https://api.github.com', UPLOADS = 'https://uploads.github.com';

const remoteOk = (url) => new RegExp(`^(https://github\\.com/|git@github\\.com:)${OWNER}/${REPO}(\\.git)?$`, 'i').test(String(url).trim());
const isVersion = (v) => /^\d+\.\d+\.\d+$/.test(v);
function bump(v, kind) {
  if (isVersion(kind)) return kind;
  const [a, b, c] = v.split('.').map(Number);
  if (kind === 'major') return `${a + 1}.0.0`;
  if (kind === 'minor') return `${a}.${b + 1}.0`;
  return `${a}.${b}.${c + 1}`;                                   // patch (default)
}
/** Release notes = the newest block of CHANGES.md (from its first "# " heading to the next one). */
function notesFrom(changes) {
  const lines = String(changes).replace(/\r/g, '').split('\n'); const start = lines.findIndex((l) => /^# /.test(l));
  if (start < 0) return '';
  let end = lines.findIndex((l, i) => i > start && /^# /.test(l)); if (end < 0) end = lines.length;
  return lines.slice(start, end).join('\n').trim().slice(0, 60000);
}
const assetsFor = (ver) => [`MyMoney-Setup-${ver}.exe`, `MyMoney-Setup-${ver}.exe.blockmap`, 'latest.yml'];

function die(msg) { console.error('\nRELEASE STOPPED: ' + msg + '\n'); process.exit(1); }
const run = (cmd, env) => { const r = cp.spawnSync(cmd, { cwd: ROOT, shell: true, stdio: 'inherit', env: Object.assign({}, process.env, env || {}) }); if (r.status !== 0) die(`"${cmd}" failed`); };

async function gh(token, method, url, body, extra) {
  let res;                                                       // a connection left idle during the long build can be closed by the server: retry
  for (let i = 0; ; i++) {
    try { res = await fetch(url, { method, headers: Object.assign({ Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'mymoney-release' }, extra || {}), body }); break; }
    catch (e) { if (i >= 3) throw e; await new Promise((ok) => setTimeout(ok, 1500 * (i + 1))); }
  }
  const text = await res.text(); let json = null; try { json = JSON.parse(text); } catch (_) { /* not json */ }
  return { status: res.status, json };
}

async function main() {
  const args = process.argv.slice(2), dry = args.includes('--dry-run'), kind = args.find((a) => !a.startsWith('--'));
  const token = process.env.GH_TOKEN;
  if (!dry && !token) die('GH_TOKEN is not set. Create a fine-grained token (only chrifi48/mymoney, Contents: Read and write) and set it in this terminal: setx GH_TOKEN "..." (then open a NEW terminal). See README, "Publishing a release".');
  const origin = cp.spawnSync('git remote get-url origin', { cwd: ROOT, shell: true, encoding: 'utf8' }).stdout.trim();
  if (!remoteOk(origin)) die(`the git remote "origin" is "${origin || 'missing'}" but must be https://github.com/${OWNER}/${REPO}.git. Nothing was changed.`);
  const pkgFile = path.join(ROOT, 'package.json'), pkg = JSON.parse(fs.readFileSync(pkgFile, 'utf8'));
  let version = pkg.version;

  if (!dry) {
    const c = await gh(token, 'GET', `${API}/repos/${OWNER}/${REPO}/commits?per_page=1`);
    if (c.status === 401 || c.status === 403) die('GitHub refused the token (wrong token, expired, or it lacks "Contents: Read and write" on chrifi48/mymoney).');
    if (c.status === 404) die('the repository chrifi48/mymoney was not found (create it on GitHub first) or the token cannot see it.');
    if (c.status === 409) die('the repository is empty. Push your code first: git add . && git commit -m "MyMoney" && git push -u origin main');
    const exists = (await gh(token, 'GET', `${API}/repos/${OWNER}/${REPO}/releases/tags/v${version}`)).status === 200;
    if (kind) version = bump(version, kind);
    else if (exists) version = bump(version, 'patch');
    if (!isVersion(version)) die('bad version ' + version);
    if (version !== pkg.version && (await gh(token, 'GET', `${API}/repos/${OWNER}/${REPO}/releases/tags/v${version}`)).status === 200) die(`release v${version} already exists`);
  }
  console.log(`\nMyMoney ${version}${dry ? ' (dry run: nothing will be uploaded)' : ''}\n`);

  const skipBuild = args.includes('--skip-build');                // reuse the installer already in dist/ (same version only)
  if (!skipBuild) run('npm test');                                               // never release something that fails its tests
  if (version !== pkg.version) {
    pkg.version = version; fs.writeFileSync(pkgFile, JSON.stringify(pkg, null, 2) + '\n');
    const lock = path.join(ROOT, 'package-lock.json');
    if (fs.existsSync(lock)) { const l = JSON.parse(fs.readFileSync(lock, 'utf8')); l.version = version; if (l.packages && l.packages['']) l.packages[''].version = version; fs.writeFileSync(lock, JSON.stringify(l, null, 2) + '\n'); }
  }
  if (!skipBuild) for (const f of assetsFor(version).concat(['latest.yml'])) { try { fs.rmSync(path.join(ROOT, 'dist', f), { force: true }); } catch (_) { /* ignore */ } }
  if (!skipBuild) run('npx electron-builder --win nsis --publish never', { CSC_IDENTITY_AUTO_DISCOVERY: 'false' });
  const files = assetsFor(version).map((n) => path.join(ROOT, 'dist', n)), missing = files.filter((f) => !fs.existsSync(f));
  if (missing.length) die('the build did not produce: ' + missing.map((f) => path.basename(f)).join(', '));
  if (!fs.readFileSync(path.join(ROOT, 'dist', 'latest.yml'), 'utf8').includes(`version: ${version}`)) die('latest.yml does not describe version ' + version);
  const notes = notesFrom(fs.readFileSync(path.join(ROOT, 'CHANGES.md'), 'utf8'));
  if (dry) { console.log('Dry run done. Files ready in dist/:\n  ' + files.map((f) => path.basename(f)).join('\n  ') + '\n\nRelease notes:\n' + notes.slice(0, 600)); return; }

  const rel = await gh(token, 'POST', `${API}/repos/${OWNER}/${REPO}/releases`, JSON.stringify({ tag_name: `v${version}`, name: `MyMoney ${version}`, body: notes, draft: true, prerelease: false }), { 'Content-Type': 'application/json' });
  if (rel.status !== 201) die(`could not create the release (HTTP ${rel.status}).`);
  const id = rel.json.id;
  for (const f of files) {
    const name = path.basename(f), buf = fs.readFileSync(f);
    console.log(`Uploading ${name} (${(buf.length / 1048576).toFixed(1)} MB)...`);
    const up = await gh(token, 'POST', `${UPLOADS}/repos/${OWNER}/${REPO}/releases/${id}/assets?name=${encodeURIComponent(name)}`, buf, { 'Content-Type': 'application/octet-stream', 'Content-Length': String(buf.length) });
    if (up.status !== 201) die(`upload of ${name} failed (HTTP ${up.status}). The release v${version} is still a DRAFT: delete it on GitHub and run again.`);
  }
  const pub = await gh(token, 'PATCH', `${API}/repos/${OWNER}/${REPO}/releases/${id}`, JSON.stringify({ draft: false, prerelease: false, make_latest: 'true' }), { 'Content-Type': 'application/json' });
  if (pub.status !== 200) die(`uploaded, but publishing failed (HTTP ${pub.status}). Open the draft on GitHub and press "Publish release".`);
  console.log(`\nPublished: https://github.com/${OWNER}/${REPO}/releases/tag/v${version}\nUsers with MyMoney 1.5.0 or newer will update automatically.\n`);
}

if (require.main === module) main().catch((e) => die(String((e && e.message) || e) + (e && e.cause ? ' (' + (e.cause.code || e.cause.message) + ')' : '').replace(/gh[pousr]_\w+|github_pat_\w+/g, '***')));
module.exports = { remoteOk, bump, notesFrom, assetsFor, isVersion };
