/**
 * Local OCR (main process). tesseract.js runs in its own worker thread, so the app never freezes; the WebAssembly engine and the
 * French / Arabic / English language data are shipped inside the app (no download, no network). Images are never sent anywhere.
 * One job at a time; cancel() stops the current job (the engine restarts on the next scan).
 */
'use strict';
const path = require('path');
const unpacked = (p) => p.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1');        // worker threads cannot read inside app.asar

function create(opts) {
  opts = opts || {};
  const core = unpacked(path.dirname(require.resolve('tesseract.js-core/package.json')));
  const langPath = unpacked(opts.langPath || path.join(__dirname, 'tessdata'));
  const workerPath = unpacked(require.resolve('tesseract.js/src/worker-script/node/index.js'));
  let worker = null, starting = null, progress = null, chain = Promise.resolve(), gen = 0;

  async function start() {
    if (worker) return worker;
    if (!starting) {
      const { createWorker } = require('tesseract.js'), my = ++gen;
      starting = createWorker(['fra', 'ara', 'eng'], 1, {
        workerPath, corePath: core, langPath, gzip: true, cacheMethod: 'none', workerBlobURL: false,
        logger: (m) => { if (progress && m && m.status === 'recognizing text') progress(Math.round((m.progress || 0) * 100)); },
      }).then((w) => { if (my !== gen) { w.terminate().catch(() => {}); throw new Error('CANCELED'); } worker = w; return w; })
        .finally(() => { starting = null; });
    }
    return starting;
  }
  const box = (b) => (b ? [b.x0, b.y0, b.x1, b.y1] : [0, 0, 0, 0]);
  /** Flatten the engine's answer into lines with word boxes (all numbers: pixels of the image that was scanned). */
  function lines(data) {
    const out = [];
    (data.blocks || []).forEach((b) => (b.paragraphs || []).forEach((p) => (p.lines || []).forEach((l) => {
      const text = String(l.text || '').replace(/\s+/g, ' ').trim(); if (!text) return;
      out.push({ text, box: box(l.bbox), conf: Math.round(l.confidence || 0), words: (l.words || []).map((w) => ({ t: String(w.text || ''), box: box(w.bbox), conf: Math.round(w.confidence || 0) })).filter((w) => w.t.trim()) });
    })));
    if (!out.length && data.text) String(data.text).split(/\r?\n/).forEach((t) => { t = t.trim(); if (t) out.push({ text: t, box: [0, 0, 0, 0], conf: 0, words: [] }); });
    return out;
  }
  /** buf: PNG/JPEG bytes of the cleaned image. onProgress(0..100). Resolves { lines, text }. */
  function run(buf, onProgress) {
    const job = chain.then(async () => {
      progress = onProgress || null;
      const w = await start();
      const { data } = await w.recognize(buf, {}, { blocks: true, text: true });
      progress = null;
      const ls = lines(data); return { lines: ls, text: ls.map((l) => l.text).join('\n') };
    });
    chain = job.catch(() => {});
    return job;
  }
  /** Stop now (the user pressed Cancel). */
  async function cancel() { gen++; const w = worker; worker = null; starting = null; progress = null; if (w) { try { await w.terminate(); } catch (_) { /* ignore */ } } }
  const close = cancel;
  return { run, cancel, close };
}
module.exports = { create };
