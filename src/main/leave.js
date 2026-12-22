/**
 * "Back up before you leave": the popup shown when the user quits or logs out after changing data.
 * This file does everything the popup needs in the MAIN process: finds the places a backup can go (USB drives, synced folders,
 * a folder the user picked), writes the backup safely (temp file -> flush -> verify -> rename), keeps the last N, and lists
 * the backups found on connected drives for the "new computer" restore. It only writes files; it never uses the network.
 *
 * The renderer never sends a path: it sends the ids of destinations that this module detected itself (d:E, s:ab12cd34, o:ab12cd34).
 */
'use strict';
const fs = require('fs'), fsp = require('fs').promises, path = require('path'), os = require('os'), crypto = require('crypto'), cp = require('child_process');

const DIRNAME = 'MyMoney-Backups';
const FILE_RE = /^MyMoney-backup-\d{4}-\d{2}-\d{2}-\d{4}\.mymoney$/;        // the ONLY files this code ever deletes (old backups of its own)
const ID_RE = /^[dso]:[A-Za-z0-9]{1,16}$/;
const sha1 = (x) => crypto.createHash('sha1').update(String(x).toLowerCase()).digest('hex').slice(0, 8);
const pad = (n) => String(n).padStart(2, '0');
const stampOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}`;
const dayOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Test hooks (the tests run inside the main process and can replace the outside world). */
const hooks = { drives: null, fault: null, now: null, synced: null, free: null, timeout: 60000 };

function register(ctx) {
  const { handle, V, K, AppError, dialog, app } = ctx;
  const T = ctx.T || 1, sec = () => ctx.sec(), cfg = () => ctx.sec().leave;
  const now = () => (hooks.now ? hooks.now() : new Date());
  const win = () => ctx.win();
  const userDataIn = (d) => { const u = path.resolve(app.getPath('userData')).toLowerCase(), r = path.resolve(d).toLowerCase(); return r === u || r.startsWith(u + path.sep); };

  // ---------------------------------------------------------------- removable drives
  let driveCache = { key: '', t: 0, list: [] };
  const freeOf = async (p) => { if (hooks.free) { const v = hooks.free(p); if (v !== undefined) return v; } try { const s = await fsp.statfs(p); return Number(s.bavail) * Number(s.bsize); } catch (_) { return null; } };
  const lettersNow = () => { const out = []; for (const c of 'DEFGHIJKLMNOPQRSTUVWXYZ') { try { if (fs.existsSync(c + ':\\')) out.push(c); } catch (_) { /* ignore */ } } return out; };
  function psDrives() {
    return new Promise((resolve) => {
      try {
        cp.execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_LogicalDisk -Filter "DriveType=2" | Select-Object DeviceID,VolumeName,Size | ConvertTo-Json -Compress'],
          { windowsHide: true, timeout: 8000 }, (err, out) => {
            if (err || !out) return resolve([]);
            try { let j = JSON.parse(String(out)); if (!Array.isArray(j)) j = [j]; resolve(j.filter((x) => x && /^[A-Z]:$/.test(x.DeviceID || '')).map((x) => ({ letter: x.DeviceID[0], label: String(x.VolumeName || '').replace(/[\u0000-\u001F<>]/g, '').slice(0, 40), size: Number(x.Size) || 0 }))); } catch (_) { resolve([]); }
          });
      } catch (_) { resolve([]); }
    });
  }
  /** Removable drives (USB sticks, SD cards in a reader, phones that show up as a drive letter). */
  async function removable() {
    let base;
    if (hooks.drives) base = await hooks.drives();
    else if (process.platform !== 'win32') base = [];
    else {
      const ls = lettersNow(), key = ls.join('');
      if (driveCache.key !== key || Date.now() - driveCache.t > 120000) { driveCache = { key, t: Date.now(), list: ls.length ? (await psDrives()).filter((d) => ls.includes(d.letter)) : [] }; }
      base = driveCache.list;
    }
    const out = [];
    for (const d of base) {
      const root = d.root || d.letter + ':\\', free = await freeOf(root);
      out.push({ id: 'd:' + d.letter, letter: d.letter, label: d.label || '', root, free, size: d.size || 0, kind: /\b(sd|card|mmc|phone|android|iphone|galaxy|pixel|huawei|xiaomi|oppo)\b/i.test(d.label || '') ? 'phone' : 'usb' });
    }
    return out;
  }
  // ---------------------------------------------------------------- synced folders (Google Drive, OneDrive, Dropbox, iCloud)
  function providerOf(p) { const n = p.toLowerCase(); return /google|my drive/.test(n) ? 'gdrive' : /onedrive/.test(n) ? 'onedrive' : /dropbox/.test(n) ? 'dropbox' : /icloud/.test(n) ? 'icloud' : 'other'; }
  function syncedList() {
    const raw = hooks.synced ? hooks.synced() : (ctx.detectSynced ? ctx.detectSynced() : []);
    return raw.map((c) => ({ id: 's:' + sha1(c.path), path: c.path, name: c.name, provider: providerOf(c.path) }));
  }
  const otherDest = () => { const c = cfg(); if (!c.other) return null; try { if (!fs.statSync(c.other).isDirectory()) return null; } catch (_) { return { id: 'o:' + sha1(c.other), path: c.other, name: path.basename(c.other) || c.other, missing: true }; } return { id: 'o:' + sha1(c.other), path: c.other, name: path.basename(c.other) || c.other }; };

  async function destinations() {
    const c = cfg(), drives = await removable(), synced = syncedList(), other = otherDest();
    const lastOf = (id) => c.last[id] || 0;
    const free = async (p) => await freeOf(p);
    return {
      drives: drives.map((d) => ({ id: d.id, letter: d.letter, label: d.label, free: d.free, size: d.size, kind: d.kind, last: lastOf(d.id) })),
      synced: await Promise.all(synced.map(async (s) => ({ id: s.id, path: s.path, name: s.name, provider: s.provider, free: await free(s.path), last: lastOf(s.id) }))),
      other: other ? { id: other.id, path: other.path, name: other.name, missing: !!other.missing, last: lastOf(other.id) } : null,
      sel: c.sel.slice(),
    };
  }
  /** id -> destination (root folder), only among what is detected right now. */
  async function resolve(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) return null;
    if (id[0] === 'd') { const d = (await removable()).find((x) => x.id === id); return d ? { id, type: d.kind, root: d.root, name: d.letter + ':' + (d.label ? ' ' + d.label : ''), tag: 'USB' } : null; }
    if (id[0] === 's') { const s = syncedList().find((x) => x.id === id); return s ? { id, type: 'cloud', root: s.path, name: s.name, tag: 'Sync' } : null; }
    const o = otherDest(); return o && o.id === id ? { id, type: 'other', root: o.path, name: o.name, tag: 'Folder', missing: o.missing } : null;
  }

  // ---------------------------------------------------------------- the safe write
  const errCode = (e, root) => {
    const c = e && e.code;
    if (c === 'NO_SPACE' || c === 'ENOSPC') return 'NO_SPACE';
    if (c === 'TIMEOUT' || c === 'MISSING' || c === 'REMOVED' || c === 'VERIFY' || c === 'DENIED') return c;
    if (c === 'EACCES' || c === 'EPERM' || c === 'EROFS') return 'DENIED';
    try { if (root && !fs.existsSync(root)) return 'REMOVED'; } catch (_) { /* ignore */ }
    if (c === 'ENOENT' || c === 'EIO' || c === 'ENXIO' || c === 'ENODEV' || c === 'EBUSY' || c === 'UNKNOWN') return 'REMOVED';
    return 'FAILED';
  };
  const mkErr = (code, msg) => { const e = new Error(msg || code); e.code = code; return e; };
  async function pruneOld(dir, keep) {
    if (!keep) return 0;
    let names = []; try { names = (await fsp.readdir(dir)).filter((n) => FILE_RE.test(n)).sort(); } catch (_) { return 0; }
    let n = 0; for (const f of names.slice(0, Math.max(0, names.length - keep))) { try { await fsp.rm(path.join(dir, f), { force: true }); n++; } catch (_) { /* ignore */ } }
    return n;
  }
  /** One destination: space check -> temp file -> flush -> verify -> rename -> prune. Never touches any file that is not ours. */
  async function writeOne(dest, text, hash, progress, ctl) {
    const buf = Buffer.from(text, 'utf8'), size = buf.length, say = (pct, state) => progress({ id: dest.id, pct, state });
    say(2, 'checking');
    const fault = async (stage) => { if (hooks.fault) await hooks.fault(dest.id, stage); };
    if (dest.missing || !fs.existsSync(dest.root)) throw mkErr('MISSING');
    await fault('start');
    const free = await freeOf(dest.root);
    if (free != null && free < size * 1.05 + 1048576) throw mkErr('NO_SPACE');
    await fault('space');
    const dir = path.join(dest.root, DIRNAME); await fsp.mkdir(dir, { recursive: true });
    const name = `MyMoney-backup-${stampOf(now())}.mymoney`, fin = path.join(dir, name), tmp = path.join(dir, '.' + name + '.' + crypto.randomBytes(4).toString('hex') + '.part');
    let fh;
    try {
      ctl.tmp = tmp; fh = await fsp.open(tmp, 'w'); ctl.fh = fh;
      const CH = 1 << 20; let off = 0;
      while (off < size) {
        if (ctl.cancelled) throw mkErr('TIMEOUT');
        await fault('write');
        const part = buf.subarray(off, Math.min(size, off + CH)); await fh.write(part, 0, part.length); off += part.length;
        say(5 + Math.round((off / size) * 70), 'writing'); await new Promise((r) => setImmediate(r));
      }
      await fh.sync(); await fh.close(); fh = null;
      say(80, 'verifying'); await fault('verify');
      const st = await fsp.stat(tmp); if (st.size !== size) throw mkErr('VERIFY', 'size');
      const back = await fsp.readFile(tmp);
      if (crypto.createHash('sha256').update(back).digest('hex') !== hash) throw mkErr('VERIFY', 'hash');
      ctx.verify(back.toString('utf8'));                                    // opens it again like a restore would (authentication tag / checksum)
      if (ctl.cancelled) throw mkErr('TIMEOUT');
      await fsp.rename(tmp, fin);
      say(95, 'finishing');
      await pruneOld(dir, cfg().keep);
      return { path: fin, name };
    } catch (e) {
      try { if (fh) await fh.close(); } catch (_) { /* ignore */ }
      try { await fsp.rm(tmp, { force: true }); } catch (_) { /* ignore */ }
      throw e;
    }
  }
  let running = false;
  /** Runs the backup for the chosen destinations in parallel. One failing destination never stops the others. */
  async function run(ids, send) {
    if (running) throw new AppError('STATE', 'A backup is already running');
    running = true;
    try {
      const made = ctx.isUnlocked() ? ctx.buildBackup() : ctx.buildSnapshot();
      if (!made.encrypted) throw new AppError('NOT_ENCRYPTED', 'Only encrypted data can be copied outside the app');
      const text = made.text, hash = crypto.createHash('sha256').update(text, 'utf8').digest('hex');
      const dests = []; const results = [];
      for (const id of ids) { const d = await resolve(id); if (d) dests.push(d); else results.push({ id, ok: false, error: 'REMOVED' }); }
      const jobs = dests.map(async (d) => {
        const ctl = { cancelled: false }; let timer;
        const to = new Promise((_, rej) => { timer = setTimeout(() => { ctl.cancelled = true; rej(mkErr('TIMEOUT')); }, hooks.timeout); });
        try {
          const r = await Promise.race([writeOne(d, text, hash, send, ctl), to]);
          send({ id: d.id, pct: 100, state: 'done' }); results.push({ id: d.id, ok: true, path: r.path, name: d.name, type: d.type });
        } catch (e) {
          if (ctl.cancelled) { try { if (ctl.fh) await ctl.fh.close(); } catch (_) { /* ignore */ } try { if (ctl.tmp) await fsp.rm(ctl.tmp, { force: true }); } catch (_) { /* ignore */ } }   // a hanging write: close and delete its half-written temp file
          const code = errCode(e, d.root); send({ id: d.id, pct: 0, state: 'failed', error: code }); results.push({ id: d.id, ok: false, error: code, name: d.name, type: d.type }); }
        finally { clearTimeout(timer); }
      });
      await Promise.all(jobs);
      const ok = results.filter((r) => r.ok), c = cfg();
      if (ok.length) {
        ok.forEach((r) => { c.last[r.id] = Date.now(); });
        const ks = Object.keys(c.last); if (ks.length > 40) ks.sort((a, b) => c.last[a] - c.last[b]).slice(0, ks.length - 40).forEach((k) => delete c.last[k]);
        c.ext = Date.now(); ctx.markSaved(); ctx.sec().lastBackup = new Date().toISOString(); ctx.sec().lastBackupEncrypted = true; ctx.saveSec();
      }
      try { ctx.log('backup.leave', { ok: ok.length, fail: results.length - ok.length, d: results.map((r) => (r.type || '?') + (r.ok ? '+' : '-')).join(',').slice(0, 80) }); } catch (_) { /* ignore */ }
      return { ok: true, results, saved: ok.length > 0 };
    } finally { running = false; }
  }

  // ---------------------------------------------------------------- backups found on this computer (restore side)
  async function findBackups() {
    const found = []; const add = async (root, label, type) => {
      const dir = path.join(root, DIRNAME);
      let names = []; try { names = (await fsp.readdir(dir)).filter((n) => FILE_RE.test(n) || /^mymoney-cloud-\d{4}-\d{2}-\d{2}\.mymoney$/.test(n)); } catch (_) { return; }
      for (const n of names.slice(-30)) { try { const f = path.join(dir, n), st = await fsp.stat(f); if (st.isFile() && st.size > 100) found.push({ file: f, name: n, size: st.size, mtime: st.mtimeMs, label, type }); } catch (_) { /* ignore */ } }
    };
    for (const d of await removable()) await add(d.root, d.letter + ':' + (d.label ? ' ' + d.label : ''), 'usb');
    for (const s of syncedList()) await add(s.path, s.name, 'cloud');
    const o = otherDest(); if (o && !o.missing) await add(o.path, o.name, 'other');
    try { const cd = ctx.cloudDir && ctx.cloudDir(); if (cd) { const root = path.dirname(cd); if (!found.some((f) => f.file.startsWith(cd))) await add(root, path.basename(root), 'cloud'); } } catch (_) { /* ignore */ }
    found.sort((a, b) => b.mtime - a.mtime);
    return found.slice(0, 60);
  }
  let lastFound = [];

  // ---------------------------------------------------------------- IPC
  const sendTo = (ch, d) => { try { const w = win(); if (w && !w.isDestroyed()) w.webContents.send(ch, d); } catch (_) { /* ignore */ } };
  const settings = () => { const c = cfg(); return { mode: c.mode, keep: c.keep, lastBackup: ctx.sec().lastBackup, lastExt: c.ext, dirty: ctx.dirty(), skipDay: c.skipDay === dayOf(now()) }; };
  handle('leave:get', async () => Object.assign({ ok: true }, settings(), { dests: await destinations() }), { open: true });
  handle('leave:set', (p) => {
    if (!p || typeof p !== 'object' || Array.isArray(p)) throw new AppError('INVALID_INPUT', 'Invalid value'); const c = cfg();
    if ('mode' in p) { if (!['always', 'daily', 'never'].includes(p.mode)) throw new AppError('INVALID_INPUT', 'mode'); c.mode = p.mode; }
    if ('keep' in p) { if (![0, 5, 10, 20].includes(p.keep)) throw new AppError('INVALID_INPUT', 'keep'); c.keep = p.keep; }
    if ('sel' in p) { if (!Array.isArray(p.sel) || p.sel.length > 20 || p.sel.some((x) => typeof x !== 'string' || !ID_RE.test(x))) throw new AppError('INVALID_INPUT', 'sel'); c.sel = p.sel.slice(); }
    ctx.saveSec(); return Object.assign({ ok: true }, settings());
  });
  handle('leave:other', async () => {
    const r = await dialog.showOpenDialog(win(), { properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const dir = r.filePaths[0];
    if (!path.isAbsolute(dir) || userDataIn(dir)) throw new AppError('INVALID_INPUT', 'Pick a folder outside the app data');
    try { const t = path.join(dir, '.mymoney-test-' + process.pid); fs.writeFileSync(t, 'x'); fs.rmSync(t, { force: true }); } catch (_) { throw new AppError('INVALID_INPUT', 'This folder is not writable'); }
    const c = cfg(); c.other = dir; const id = 'o:' + sha1(dir); if (!c.sel.includes(id)) c.sel.push(id); ctx.saveSec();
    return { ok: true, dests: await destinations() };
  });
  handle('leave:run', async (ids) => {
    if (!Array.isArray(ids) || !ids.length || ids.length > 20 || ids.some((x) => typeof x !== 'string' || !ID_RE.test(x))) throw new AppError('INVALID_INPUT', 'Choose at least one place');
    cfg().sel = ids.slice(); ctx.saveSec();
    return await run(ids, (p) => sendTo('leave:progress', p));
  }, { open: true });
  handle('leave:finish', (kind, action, dontAsk) => {
    if (!['quit', 'logout'].includes(kind) || !['cancel', 'go'].includes(action)) throw new AppError('INVALID_INPUT', 'Invalid value');
    const c = cfg(); const today = dayOf(now());
    if (action === 'go') { c.askedDay = today; if (dontAsk === true) c.skipDay = today; ctx.saveSec(); }
    else if (dontAsk === true) { c.skipDay = today; ctx.saveSec(); }
    ctx.leaveDone(kind, action); return { ok: true };
  }, { open: true });
  handle('leave:find', async () => { lastFound = await findBackups(); return { ok: true, list: lastFound.map((f, i) => ({ i, name: f.name, size: f.size, mtime: f.mtime, label: f.label, type: f.type })) }; }, { open: true });
  /** Stage one of the found backups (by index into the last list) exactly like picking the file by hand. */
  handle('leave:stage', (i) => {
    V.int(i, 'i', 0, 200); const f = lastFound[i]; if (!f) throw new AppError('STATE', 'Search again');
    return ctx.stageFile(f.file);
  }, { open: true });

  /** Do we have to ask right now? (data changed, setting, once a day) */
  function shouldAsk() {
    const c = cfg(), today = dayOf(now());
    if (c.mode === 'never') return false;
    if (!ctx.dirty()) return false;
    if (c.skipDay === today) return false;
    if (c.mode === 'daily' && c.askedDay === today) return false;
    return true;
  }
  return { shouldAsk, run, destinations, findBackups, resolve, dayOf, FILE_RE, DIRNAME, hooks };
}
module.exports = { register, FILE_RE, DIRNAME, hooks, stampOf, dayOf };
