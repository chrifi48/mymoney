/**
 * Extras of version 1.9: technical log + error reports (no network), cloud backup to the user's own synced folder,
 * safe "open in my email / GitHub" links, text size, microphone arming, attachment checks.
 * Nothing here opens a network connection: the cloud app on the user's PC does the syncing.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const S = require('./scrub');
const SUPPORT = require('./support');

const DAY = 86400000, KEEP = 14, LOG_MAX = 2 * 1024 * 1024;
const CLOUD_RE = /^mymoney-cloud-\d{4}-\d{2}-\d{2}\.mymoney$/;

function register(ctx) {
  const { handle, V, K, AppError, dialog, app, shell, T } = ctx;
  const logDir = () => path.join(app.getPath('userData'), 'logs'), logFile = () => path.join(logDir(), 'app.log');
  const recent = [];                                                    // last lines in memory (already scrubbed)

  // ---------------------------------------------------------------- technical log (rotating, max 2 MB, no personal data)
  function techLog(level, msg) {
    const line = `${new Date().toISOString()} ${level} ${S.scrubText(msg, 300)}`;
    recent.push(line); if (recent.length > 120) recent.shift();
    try {
      fs.mkdirSync(logDir(), { recursive: true });
      const f = logFile();
      try { if (fs.statSync(f).size > LOG_MAX / 2) { fs.rmSync(f + '.1', { force: true }); fs.renameSync(f, f + '.1'); } } catch (_) { /* no file yet */ }
      fs.appendFileSync(f, line + '\n');
    } catch (_) { /* logging must never break the app */ }
  }
  let lastError = null;
  function noteError(e, where) {
    lastError = { name: String(e && e.name || 'Error').slice(0, 60), message: String(e && e.message || e).slice(0, 400), stack: String(e && e.stack || '').slice(0, 4000), where: where || '' };
    techLog('ERROR', where + ' ' + lastError.name + ': ' + lastError.message);
  }
  process.on('uncaughtException', (e) => { noteError(e, 'main'); try { ctx.send('app:error', { where: 'main' }); } catch (_) { /* ignore */ } });
  process.on('unhandledRejection', (e) => { noteError(e, 'main-promise'); });
  techLog('INFO', 'start ' + app.getVersion());

  const info = () => ({ version: app.getVersion(), os: `${os.type()} ${os.release()} ${os.arch()}`, electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node });
  const reportText = (err) => S.buildReport(info(), err || lastError, recent.slice(-80));

  // renderer errors arrive here (sanitized + scrubbed before anything is stored)
  ctx.ipcMain.on('log:renderer', (e, p) => {
    if (!ctx.isMain(e.sender) || !p || typeof p !== 'object') return;
    noteError({ name: p.name, message: p.message, stack: p.stack }, 'renderer');
  });
  handle('report:build', () => ({ ok: true, text: reportText(), info: info() }), { open: true });
  handle('report:save', async (text) => {
    V.str(text, 'text', { min: 10, max: 60000 });
    const clean = S.scrubStack(text, 60000);                                  // never trust the page: scrub again
    const r = await dialog.showSaveDialog(ctx.win(), { defaultPath: 'mymoney-error-report.txt', filters: [{ name: 'Text', extensions: ['txt'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    K.atomicWrite(r.filePath, clean);
    return { ok: true, path: r.filePath };
  }, { open: true });
  handle('app:relaunch', () => { app.relaunch(); app.exit(0); return { ok: true }; }, { open: true });

  // ---------------------------------------------------------------- feedback links (strict allow-list, nothing else is ever opened)
  handle('ext:info', () => ({ ok: true, hasEmail: SUPPORT.hasEmail(), repo: SUPPORT.REPO, info: info() }), { open: true });
  handle('ext:open', async (kind, title, body) => {
    V.str(kind, 'kind', { min: 1, max: 10 }); V.str(title, 'title', { min: 1, max: 120 }); V.str(body, 'body', { min: 0, max: 5000 });
    let url;
    if (kind === 'mail') { if (!SUPPORT.hasEmail()) throw new AppError('INVALID_INPUT', 'Support email not set'); url = `mailto:${SUPPORT.SUPPORT_EMAIL}?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(body.slice(0, 1700))}`; }
    else if (kind === 'github') url = `${SUPPORT.REPO}/issues/new?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body.slice(0, 5500))}`;
    else throw new AppError('INVALID_INPUT', 'Unknown link');
    await shell.openExternal(url);
    return { ok: true };
  });

  // ---------------------------------------------------------------- text size (zoom) + microphone permission arming
  handle('ui:zoom', (pct) => {
    V.int(pct, 'pct', 100, 150); const w = ctx.win();
    if (w && !w.isDestroyed()) w.webContents.setZoomFactor(pct / 100);
    return { ok: true };
  }, { open: true });
  handle('mic:arm', () => { ctx.micArm(); return { ok: true }; });

  // ---------------------------------------------------------------- attachments: voice notes + file checks
  handle('voice:save', (b64) => {
    V.str(b64, 'audio', { min: 100, max: 12 * 1024 * 1024 });
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > 6 * 1024 * 1024 || !K.isWebm(buf)) throw new AppError('INVALID_FILE', 'Not a valid voice note');
    const id = require('crypto').randomBytes(16).toString('hex'); ctx.storeAttachment(id, buf);
    return { ok: true, id, size: buf.length };
  });
  handle('att:exists', (ids) => {
    if (!Array.isArray(ids) || ids.length > 5000) throw new AppError('INVALID_INPUT', 'Too many ids');
    const have = new Set(ctx.listAtt().map((n) => n.slice(0, 32)));
    return { ok: true, missing: ids.filter((i) => typeof i === 'string' && /^[a-f0-9]{32}$/.test(i) && !have.has(i)) };
  });

  // ---------------------------------------------------------------- cloud backup (to a folder that Drive / OneDrive / Dropbox syncs)
  const home = os.homedir();
  function detect() {
    const c = [], add = (p) => { try { if (p && fs.statSync(p).isDirectory() && !c.some((x) => x.path === p)) c.push({ path: p, name: path.basename(p) }); } catch (_) { /* absent */ } };
    [process.env.OneDriveConsumer, process.env.OneDrive, process.env.OneDriveCommercial].forEach(add);
    try { fs.readdirSync(home).filter((n) => /^(OneDrive|Dropbox|Google Drive|My Drive|iCloudDrive)/i.test(n)).forEach((n) => add(path.join(home, n))); } catch (_) { /* ignore */ }
    ['G', 'H', 'D', 'E'].forEach((l) => { add(`${l}:\\My Drive`); add(`${l}:\\Google Drive`); });
    return c;
  }
  const cfg = () => ctx.sec().cloud;
  const dirOf = () => (cfg().dir ? path.join(cfg().dir, 'MyMoney-Backups') : '');
  const dirOk = () => { try { return !!cfg().dir && fs.statSync(cfg().dir).isDirectory(); } catch (_) { return false; } };
  const listCloud = () => { try { return fs.readdirSync(dirOf()).filter((n) => CLOUD_RE.test(n)).sort(); } catch (_) { return []; } };
  const userDataIn = (d) => { const u = path.resolve(app.getPath('userData')).toLowerCase(), r = path.resolve(d).toLowerCase(); return r === u || r.startsWith(u + path.sep); };

  let running = false;
  async function runCloud(reason) {
    const c = cfg(); if (!c.on || running) return { ok: false, error: 'off' };
    if (!ctx.isUnlocked()) return { ok: false, error: 'locked' };
    if (!dirOk()) { c.ok = false; ctx.saveSec(); techLog('WARN', 'cloud folder missing'); return { ok: false, error: 'FOLDER_MISSING' }; }
    running = true;
    try {
      const b = ctx.buildBackup(); if (!b.encrypted) { c.ok = false; ctx.saveSec(); return { ok: false, error: 'NOT_ENCRYPTED' }; }   // never writes plain data
      const d = dirOf(); fs.mkdirSync(d, { recursive: true });
      K.atomicWrite(path.join(d, `mymoney-cloud-${new Date().toISOString().slice(0, 10)}.mymoney`), b.text);
      listCloud().slice(0, -KEEP).forEach((n) => { try { fs.rmSync(path.join(d, n), { force: true }); } catch (_) { /* ignore */ } });
      c.last = Date.now(); c.ok = true; c.changes = 0; ctx.saveSec(); if (ctx.markSaved) ctx.markSaved(); techLog('INFO', 'cloud backup ok (' + reason + ')');
      return { ok: true, last: c.last };
    } catch (e) { c.ok = false; ctx.saveSec(); techLog('WARN', 'cloud backup failed ' + (e && e.code || '')); return { ok: false, error: e && e.code || 'FAILED' }; }
    finally { running = false; }
  }
  const status = () => { const c = cfg(); return { ok: true, on: c.on, dir: c.dir, dirOk: dirOk(), last: c.last, lastOk: c.ok !== false, files: listCloud().length, keep: KEEP, suggestions: detect() }; };
  handle('cloud:get', () => status());
  handle('cloud:choose', async () => {
    const def = detect()[0];
    const r = await dialog.showOpenDialog(ctx.win(), { properties: ['openDirectory', 'createDirectory'], defaultPath: def ? def.path : undefined });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return { ok: true, path: r.filePaths[0] };
  });
  handle('cloud:set', async (dir, on) => {
    V.str(dir, 'dir', { min: 0, max: 400 });
    if (typeof on !== 'boolean') throw new AppError('INVALID_INPUT', 'Invalid value');
    const c = cfg();
    if (dir) {
      if (!path.isAbsolute(dir)) throw new AppError('INVALID_INPUT', 'Pick a folder');
      let st; try { st = fs.statSync(dir); } catch (_) { throw new AppError('INVALID_INPUT', 'Folder not found'); }
      if (!st.isDirectory()) throw new AppError('INVALID_INPUT', 'Pick a folder');
      if (userDataIn(dir)) throw new AppError('INVALID_INPUT', 'Pick a folder outside the app data');
      try { const t = path.join(dir, '.mymoney-test-' + process.pid); fs.writeFileSync(t, 'x'); fs.rmSync(t, { force: true }); } catch (_) { throw new AppError('INVALID_INPUT', 'This folder is not writable'); }
      c.dir = dir;
    } else c.dir = '';
    c.on = on && !!c.dir; ctx.saveSec();
    const r = c.on ? await runCloud('set') : { ok: true };
    return Object.assign(status(), { run: r });
  });
  handle('cloud:now', async () => { const r = await runCloud('manual'); return Object.assign(status(), { run: r }); });

  // after saves: back up once a day, or after many changes (a big import), never more often than every 2 minutes
  let timer = null;
  function afterSave() {
    const c = cfg(); if (!c.on) return;
    c.changes = (c.changes || 0) + 1;
    if (timer) return;
    timer = setTimeout(() => { timer = null; const cc = cfg(); if (cc.on && ctx.isUnlocked() && (Date.now() - (cc.last || 0) > DAY || (cc.changes || 0) >= 40)) runCloud('auto'); }, 120000 * T);
    if (timer.unref) timer.unref();
  }
  const hourly = setInterval(() => { const c = cfg(); if (c.on && ctx.isUnlocked() && Date.now() - (c.last || 0) > DAY) runCloud('daily'); }, 3600000 * T);
  if (hourly.unref) hourly.unref();

  return { cloudDir: () => (cfg().dir && dirOk() ? dirOf() : ""), techLog, noteError, afterSave, runCloud, status, reportText, detect, dirOk, CLOUD_RE };
}
module.exports = { register };
