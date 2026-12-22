/**
 * Factures (invoices / receipts) - main-process side. Everything is local: files are read here, checked by their real type
 * (magic bytes), held in MEMORY only until the user saves (then stored as an encrypted attachment) and never sent anywhere.
 *
 *   inv:pick / inv:stage / inv:bytes / inv:drop   get a file in (dialog, drag & drop, paste, camera, watched folder)
 *   inv:ocr / inv:cancel                         read the text (local OCR worker)
 *   inv:commit                                   keep the original as an encrypted attachment
 *   inv:watch*                                   optional watched folder: offers new files, never imports by itself
 *   inv:export                                   ZIP of originals + CSV summary (NOT encrypted - the user is warned in the page)
 *   inv:camAllow                                 camera permission for the scan screen only, for a short time
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Zip = require('../invoice/zip');
const Ocr = require('../invoice/ocr');

const MAX_FILE = 20 * 1024 * 1024, MAX_STAGED = 12, STAGE_TTL = 30 * 60 * 1000, WATCH_MAX = 200;
const EXT_RE = /\.(jpe?g|png|webp|heic|heif|pdf)$/i;

function register(c) {
  const { handle, V, K, AppError, dialog } = c;
  const staged = new Map();                                              // token -> { buf, mime, at, name }
  let ocr = null, watchTimer = null, lastFound = 0;
  const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
  const tokenOk = (t) => { V.str(t, 'token', { min: 32, max: 32, pattern: /^[a-f0-9]{32}$/ }); const s = staged.get(t); if (!s) throw new AppError('NOT_FOUND', 'This file is no longer available. Add it again.'); return s; };
  const sweep = () => { const now = Date.now(); for (const [k, s] of staged) if (now - s.at > STAGE_TTL * c.T()) staged.delete(k); while (staged.size > MAX_STAGED) staged.delete(staged.keys().next().value); };
  /** Check the REAL type and size, keep the bytes in memory, hand back a token. HEIC is accepted for staging only (the page converts it). */
  function stage(buf, name) {
    if (!Buffer.isBuffer(buf) || !buf.length) throw new AppError('INVALID_FILE', 'Empty file');
    if (buf.length > MAX_FILE) throw new AppError('TOO_BIG', 'The file is larger than 20 MB');
    const mime = K.sniffType(buf) || (K.isHeic(buf) ? 'image/heic' : null);
    if (!mime) throw new AppError('INVALID_FILE', 'Only JPG, PNG, WEBP, HEIC and PDF files are accepted');
    sweep(); const token = crypto.randomBytes(16).toString('hex');
    staged.set(token, { buf, mime, at: Date.now(), name: String(name || '').replace(/[\u0000-\u001F<>]/g, '').slice(0, 60) });
    return { token, mime, size: buf.length, hash: sha(buf), name: staged.get(token).name };
  }
  const toBuf = (v) => { if (Buffer.isBuffer(v)) return v; if (v instanceof Uint8Array) return Buffer.from(v.buffer, v.byteOffset, v.byteLength); if (v instanceof ArrayBuffer) return Buffer.from(v); throw new AppError('INVALID_INPUT', 'bytes: invalid'); };

  handle('inv:pick', async () => {
    const r = await dialog.showOpenDialog(c.win(), { properties: ['openFile', 'multiSelections'], filters: [{ name: 'JPG, PNG, WEBP, HEIC, PDF', extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'heif', 'pdf'] }] });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    const files = [], errors = [];
    r.filePaths.slice(0, 40).forEach((fp) => {
      try { files.push(stage(K.readLimited(fp, MAX_FILE), path.basename(fp, path.extname(fp)))); } catch (e) { errors.push(e.code || 'INVALID_FILE'); }
    });
    return { ok: true, files, errors };
  });
  handle('inv:stage', (bytes, name) => ({ ok: true, file: stage(toBuf(bytes), typeof name === 'string' ? name : '') }));
  handle('inv:bytes', (token) => { const s = tokenOk(token); return { ok: true, bytes: new Uint8Array(s.buf), mime: s.mime }; });
  handle('inv:drop', (token) => { V.str(token, 'token', { min: 32, max: 32 }); staged.delete(token); return { ok: true }; });

  // ---- OCR (one job at a time; the engine lives in a worker thread)
  handle('inv:ocr', async (png) => {
    const buf = toBuf(png); if (buf.length > 30 * 1024 * 1024 || K.sniffType(buf) !== 'image/png') throw new AppError('INVALID_FILE', 'The prepared image is not valid');
    if (!ocr) ocr = Ocr.create();
    try {
      const out = await ocr.run(buf, (pct) => c.send('inv:progress', { pct }));
      return { ok: true, lines: out.lines.slice(0, 600), text: out.text.slice(0, 40000) };
    } catch (e) { if (e && e.message === 'CANCELED') throw new AppError('CANCELED', 'Canceled'); throw new AppError('OCR', 'The text could not be read on this computer'); }
  });
  handle('inv:cancel', async () => { if (ocr) await ocr.cancel(); return { ok: true }; });

  // ---- keep the original (encrypted attachment)
  handle('inv:commit', (token, label) => {
    const s = tokenOk(token); if (s.mime === 'image/heic') throw new AppError('INVALID_FILE', 'Convert the photo first');
    const id = crypto.randomBytes(16).toString('hex'); c.storeAttachment(id, s.buf);
    staged.delete(token);
    return { ok: true, att: { id, mime: s.mime, size: s.buf.length, label: V.str(typeof label === 'string' ? label : '', 'label', { max: 60 }) } };
  });

  // ---- camera: allowed only after the user presses "Use the camera", for 2 minutes
  handle('inv:camAllow', () => { c.camAllow(); return { ok: true }; });

  // ---- watched folder (chosen by the user in a dialog; the page can never pass a path)
  const inv = () => c.acct().inv;
  const fid = (name, st) => crypto.createHash('sha256').update(name + '|' + st.size + '|' + Math.floor(st.mtimeMs)).digest('hex').slice(0, 16);
  function listWatch() {
    const dir = inv().watch; if (!dir) return [];
    let names; try { names = fs.readdirSync(dir); } catch (_) { return []; }
    const seen = new Set(inv().seen), out = [];
    for (const n of names) {
      if (out.length >= WATCH_MAX) break; if (!EXT_RE.test(n)) continue;
      const fp = path.join(dir, n); let st; try { st = fs.statSync(fp); } catch (_) { continue; }
      if (!st.isFile() || st.size < 1024 || st.size > MAX_FILE) continue;
      const id = fid(n, st); if (!seen.has(id)) out.push({ id, name: path.basename(n, path.extname(n)).slice(0, 60), size: st.size, mtime: Math.floor(st.mtimeMs), fp });
    }
    return out;
  }
  const pub = (l) => l.map((x) => ({ id: x.id, name: x.name, size: x.size, mtime: x.mtime }));
  handle('inv:watchGet', () => ({ ok: true, dir: inv().watch, pending: pub(listWatch()) }));
  handle('inv:watchChoose', async () => {
    const r = await dialog.showOpenDialog(c.win(), { properties: ['openDirectory'] }); if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const dir = r.filePaths[0]; if (!fs.statSync(dir).isDirectory()) throw new AppError('INVALID_INPUT', 'Not a folder');
    const a = c.acct(); a.inv.watch = dir; a.inv.seen = []; const now = listWatch(); a.inv.seen = now.map((x) => x.id);       // files already there are NOT offered: only new ones
    c.saveAcct(); lastFound = 0; return { ok: true, dir };
  });
  handle('inv:watchClear', () => { const a = c.acct(); a.inv.watch = ''; a.inv.seen = []; c.saveAcct(); lastFound = 0; return { ok: true }; });
  handle('inv:watchTake', (id) => {
    V.str(id, 'id', { min: 16, max: 16, pattern: /^[a-f0-9]{16}$/ });
    const f = listWatch().find((x) => x.id === id); if (!f) throw new AppError('NOT_FOUND', 'The file is gone');
    return { ok: true, file: stage(K.readLimited(f.fp, MAX_FILE), f.name) };
  });
  handle('inv:watchIgnore', (ids) => {
    if (!Array.isArray(ids) || ids.length > 500) throw new AppError('INVALID_INPUT', 'ids: invalid');
    const a = c.acct(), set = new Set(a.inv.seen); ids.forEach((x) => { if (/^[a-f0-9]{16}$/.test(x)) set.add(x); });
    a.inv.seen = Array.from(set).slice(-1000); c.saveAcct(); return { ok: true };
  });
  /** Looks for new files now and then (only while unlocked); tells the user once per batch. Never imports. */
  function poll() {
    try {
      if (!c.unlocked() || !c.acct().inv.watch) return;
      const p = listWatch(); if (!p.length || p.length === lastFound) return; lastFound = p.length;
      if (c.NS()) c.NS().push('inv_found', { n: p.length }, 'invf:' + p.map((x) => x.id).join('').slice(0, 24));
      c.send('inv:found', { n: p.length });
    } catch (_) { /* ignore */ }
  }
  const startWatch = () => { if (!watchTimer) { watchTimer = setInterval(poll, 60000 * c.T()); if (watchTimer.unref) watchTimer.unref(); } setTimeout(poll, 3000 * c.T()); };

  // ---- export: ZIP of the originals + summary.csv. The page asks for confirmation first (the ZIP is not encrypted).
  handle('inv:export', async (rows) => {
    if (!Array.isArray(rows) || !rows.length || rows.length > 2000) throw new AppError('INVALID_INPUT', 'rows: invalid');
    const files = [], head = ['Date', 'Type', 'Merchant', 'Total', 'VAT', 'Facture no.', 'Due date', 'Warranty until', 'File'], lines = [head.map(Zip.csvCell).join(',')];
    rows.forEach((r, i) => {
      if (!r || typeof r !== 'object') return; let file = '';
      if (typeof r.att === 'string' && /^[a-f0-9]{32}$/.test(r.att)) {
        try { const { buf, mime } = c.loadAttachment(r.att); const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf' }[mime] || 'bin'; file = `${String(i + 1).padStart(3, '0')}-${V.safeFileName(String(r.merchant || 'facture'), 'facture')}.${ext}`; files.push({ name: file, data: buf }); } catch (_) { file = ''; }
      }
      const s = (v, m) => String(v == null ? '' : v).slice(0, m || 80);
      lines.push([s(r.date, 10), s(r.type, 10), s(r.merchant, 60), r.total == null ? '' : Number(r.total).toFixed(2), r.vat == null ? '' : Number(r.vat).toFixed(2), s(r.number, 40), s(r.due, 10), s(r.warranty, 10), file].map(Zip.csvCell).join(','));
    });
    files.push({ name: 'summary.csv', data: Buffer.from('\uFEFF' + lines.join('\r\n') + '\r\n', 'utf8') });
    const r = await dialog.showSaveDialog(c.win(), { defaultPath: 'MyMoney-factures.zip', filters: [{ name: 'ZIP', extensions: ['zip'] }] });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    K.atomicWrite(r.filePath, Zip.zip(files)); return { ok: true, count: files.length - 1 };
  });

  return {
    /** Called when the user logs in / the app locks. Staged files and the OCR engine never outlive the session. */
    onUnlock: startWatch,
    onLock() { staged.clear(); lastFound = 0; if (ocr) { ocr.close(); ocr = null; } },
    _staged: staged, _poll: poll,
  };
}
module.exports = { register };
