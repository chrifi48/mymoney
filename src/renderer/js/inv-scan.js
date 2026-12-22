/**
 * Factures: getting a document in (file, drag & drop, paste, camera, watched folder), cleaning the picture, reading it (local OCR in
 * the main process, or the text layer of a PDF), understanding it (InvParse) and the REVIEW screen where the user checks everything.
 * Nothing is sent anywhere. Everything user-visible is escaped by html``; boxes on the picture are positioned with CSSOM (no inline styles).
 */
(function (root) {
  'use strict';
  const { html, money, dateFmt } = UI;
  const S = App.S, H = () => App.h, D = () => S.data, api = () => window.api, P = root.InvParse;
  const MAX_LONG = 2600, MIN_W = 1400, MAX_PAGES = 6;
  const st = { cancel: false, busy: false, cam: null, progress: null };
  const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
  const tick = () => new Promise((r) => setTimeout(r, 0));
  const toBytes = async (canvas, type, q) => { const blob = await new Promise((r) => canvas.toBlob(r, type, q)); return new Uint8Array(await blob.arrayBuffer()); };

  // ---------------------------------------------------------------- picture cleanup (grayscale, contrast, crop to the paper, deskew)
  const otsu = (hist, total) => {
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sB = 0, wB = 0, best = 0, th = 128;
    for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = total - wB; if (!wF) break; sB += i * hist[i]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; th = i; } }
    return th;
  };
  function lumaOf(canvas) {
    const { width: w, height: h } = canvas, d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, w, h).data, l = new Uint8Array(w * h);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) l[j] = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8;
    return { l, w, h };
  }
  /** The paper: the bright area (when the photo has a darker table around it). Returns [x0,y0,x1,y1] in 0..1 or null. */
  function paperBox(L) {
    const hist = new Uint32Array(256); for (let i = 0; i < L.l.length; i++) hist[L.l[i]]++;
    const th = otsu(hist, L.l.length), rows = new Float32Array(L.h), cols = new Float32Array(L.w);
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) if (L.l[y * L.w + x] >= th) { rows[y]++; cols[x]++; }
    const rm = L.w * 0.3, cm = L.h * 0.3; let y0 = 0, y1 = L.h - 1, x0 = 0, x1 = L.w - 1;
    while (y0 < L.h && rows[y0] < rm) y0++; while (y1 > y0 && rows[y1] < rm) y1--; while (x0 < L.w && cols[x0] < cm) x0++; while (x1 > x0 && cols[x1] < cm) x1--;
    const area = ((x1 - x0) * (y1 - y0)) / (L.w * L.h);
    if (area < 0.25 || area > 0.96) return null;
    const mx = L.w * 0.01, my = L.h * 0.01; return [Math.max(0, x0 - mx) / L.w, Math.max(0, y0 - my) / L.h, Math.min(L.w, x1 + mx) / L.w, Math.min(L.h, y1 + my) / L.h];
  }
  /** Small tilt (+-10 degrees): the angle that makes the rows of text sharpest. Returns degrees. */
  function skewAngle(L, box) {
    const hist = new Uint32Array(256); for (let i = 0; i < L.l.length; i++) hist[L.l[i]]++;
    const th = Math.min(200, otsu(hist, L.l.length)), pts = [], bx0 = box ? Math.floor(box[0] * L.w) : 0, by0 = box ? Math.floor(box[1] * L.h) : 0, bx1 = box ? Math.ceil(box[2] * L.w) : L.w, by1 = box ? Math.ceil(box[3] * L.h) : L.h;
    const step = Math.max(1, Math.floor(Math.sqrt(((bx1 - bx0) * (by1 - by0)) / 60000)));
    for (let y = by0; y < by1; y += step) for (let x = bx0; x < bx1; x += step) if (L.l[y * L.w + x] < th - 25) pts.push(x, y);
    if (pts.length < 400) return 0;
    const cx = (bx0 + bx1) / 2, cy = (by0 + by1) / 2, H = by1 - by0 + 40, score = (deg) => {
      const a = deg * Math.PI / 180, sn = Math.sin(a), cs = Math.cos(a), bins = new Float32Array(H);
      for (let i = 0; i < pts.length; i += 2) { const x = pts[i] - cx, y = pts[i + 1] - cy, yy = Math.round(x * sn + y * cs + H / 2); if (yy >= 0 && yy < H) bins[yy]++; }
      let m = 0; for (let i = 0; i < H; i++) m += bins[i]; m /= H; let v = 0; for (let i = 0; i < H; i++) v += (bins[i] - m) * (bins[i] - m); return v;
    };
    let best = 0, bs = score(0);
    for (let d = -10; d <= 10; d += 1) { const s = score(d); if (s > bs) { bs = s; best = d; } }
    for (let d = best - 1; d <= best + 1; d += 0.25) { const s = score(d); if (s > bs) { bs = s; best = d; } }
    return Math.abs(best) < 0.4 ? 0 : best;
  }
  /** source canvas -> { view (colour, straightened), gray (for the OCR, same geometry) } */
  async function prepare(src) {
    let w = src.width, h = src.height, long = Math.max(w, h), k = 1;
    if (long > MAX_LONG) k = MAX_LONG / long; else if (w < MIN_W) k = Math.min(3, MIN_W / w);
    const c0 = canvasOf(w * k, h * k), x0 = c0.getContext('2d'); x0.fillStyle = '#fff'; x0.fillRect(0, 0, c0.width, c0.height); x0.imageSmoothingQuality = 'high'; x0.drawImage(src, 0, 0, c0.width, c0.height);
    await tick();
    const sk = 700 / Math.max(c0.width, c0.height), small = canvasOf(c0.width * Math.min(1, sk), c0.height * Math.min(1, sk)); small.getContext('2d').drawImage(c0, 0, 0, small.width, small.height);
    const L = lumaOf(small), box = paperBox(L), ang = skewAngle(L, box);
    const bx = box ? box : [0, 0, 1, 1], cw = (bx[2] - bx[0]) * c0.width, ch = (bx[3] - bx[1]) * c0.height, view = canvasOf(cw, ch), vx = view.getContext('2d');
    vx.fillStyle = '#fff'; vx.fillRect(0, 0, view.width, view.height); vx.save(); vx.translate(view.width / 2, view.height / 2); vx.rotate(ang * Math.PI / 180);
    vx.drawImage(c0, -((bx[0] + bx[2]) / 2) * c0.width, -((bx[1] + bx[3]) / 2) * c0.height); vx.restore();
    await tick();
    const gray = canvasOf(view.width, view.height), gx = gray.getContext('2d', { willReadFrequently: true }); gx.drawImage(view, 0, 0);
    const img = gx.getImageData(0, 0, gray.width, gray.height), d = img.data, hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) { const l = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; d[i] = l; hist[l]++; }
    const tot = d.length / 4; let acc = 0, lo = 0, hi = 255; for (let i = 0; i < 256; i++) { acc += hist[i]; if (acc > tot * 0.01) { lo = i; break; } } acc = 0; for (let i = 255; i >= 0; i--) { acc += hist[i]; if (acc > tot * 0.01) { hi = i; break; } }
    const span = Math.max(40, hi - lo), lut = new Uint8Array(256); for (let i = 0; i < 256; i++) lut[i] = Math.max(0, Math.min(255, ((i - lo) * 255) / span));
    for (let i = 0; i < d.length; i += 4) { const v = lut[d[i]]; d[i] = d[i + 1] = d[i + 2] = v; }
    gx.putImageData(img, 0, 0);
    return { view, gray };
  }
  function rotated(canvas, deg) {
    const q = ((deg % 360) + 360) % 360, sw = q === 90 || q === 270, out = canvasOf(sw ? canvas.height : canvas.width, sw ? canvas.width : canvas.height), x = out.getContext('2d');
    x.translate(out.width / 2, out.height / 2); x.rotate(q * Math.PI / 180); x.drawImage(canvas, -canvas.width / 2, -canvas.height / 2); return out;
  }

  // ---------------------------------------------------------------- reading one document
  let pdfMod = null;
  async function pdfjs() {
    if (!pdfMod) { pdfMod = await import('../vendor/pdfjs/pdf.min.mjs'); pdfMod.GlobalWorkerOptions.workerSrc = new URL('vendor/pdfjs/pdf.worker.min.mjs', document.baseURI).href; }
    return pdfMod;
  }
  async function pdfLines(page, vp) {
    const tc = await page.getTextContent(), items = [];
    tc.items.forEach((i) => { const s = String(i.str || ''); if (!s.trim()) return; const pt = vp.convertToViewportPoint(i.transform[4], i.transform[5]), h = Math.max(6, Math.abs(i.height || 10) * vp.scale); items.push({ s, x: pt[0], y: pt[1], w: Math.max(2, (i.width || 0) * vp.scale), h }); });
    items.sort((a, b) => a.y - b.y || a.x - b.x);
    const lines = [];
    items.forEach((it) => { const ln = lines.find((l) => Math.abs(l.y - it.y) < Math.max(3, it.h * 0.5)); if (ln) ln.items.push(it); else lines.push({ y: it.y, items: [it] }); });
    return lines.map((l) => { l.items.sort((a, b) => a.x - b.x); const x0 = Math.min(...l.items.map((i) => i.x)), x1 = Math.max(...l.items.map((i) => i.x + i.w)), hh = Math.max(...l.items.map((i) => i.h));
      return { text: l.items.map((i) => i.s).join(' ').replace(/\s+/g, ' ').trim(), box: [x0, l.y - hh, x1, l.y + hh * 0.3], conf: 100, words: l.items.map((i) => ({ t: i.s, box: [i.x, l.y - i.h, i.x + i.w, l.y + i.h * 0.3], conf: 100 })) }; }).filter((l) => l.text);
  }
  const quality = (lines) => lines.reduce((s, l) => s + l.words.reduce((a, w) => a + (w.conf > 55 ? w.t.replace(/[^A-Za-z0-9\u0600-\u06FF]/g, '').length : 0), 0), 0);
  async function ocrCanvas(prepared, step) {
    const ocr = async (g) => { const png = await toBytes(g, 'image/png'); return H().ipc(api().invOcr(png)); };
    step('ocr', 0);
    let best = await ocr(prepared.gray), view = prepared.view, bestQ = quality(best.lines);
    const cnt = best.lines.length || 1, avg = best.lines.reduce((s, l) => s + l.conf, 0) / cnt;
    if ((avg < 55 || cnt < 4) && !st.cancel) {                                                // maybe the photo is sideways or upside down: try the other directions
      for (const deg of [90, 270, 180]) {
        if (st.cancel) break; step('rotate', 0);
        const g2 = rotated(prepared.gray, deg), r = await ocr(g2), q = quality(r.lines);
        if (q > bestQ * 1.3 + 20) { best = r; bestQ = q; view = rotated(prepared.view, deg); if (r.lines.length >= 6) break; }
      }
    }
    return { lines: best.lines, view };
  }
  /**
   * meta: { token, mime, name, hash }  ->  { meta, pages:[{view, lines}], flat:[{text, page, box}], analysis }
   * step(kind, pct) reports progress.
   */
  async function readDocument(meta, step) {
    const got = await H().ipc(api().invBytes(meta.token)); let bytes = got.bytes, mime = got.mime;
    if (mime === 'image/heic') {                                                              // iPhone photo: convert here if this PC can open it
      let bmp; try { bmp = await createImageBitmap(new Blob([bytes], { type: 'image/heic' })); } catch (_) { throw Object.assign(new Error('heic'), { code: 'HEIC' }); }
      const c = canvasOf(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0); const jpg = await toBytes(c, 'image/jpeg', 0.92);
      await H().ipc(api().invDrop(meta.token)); const r = await H().ipc(api().invStage(jpg, meta.name)); Object.assign(meta, r.file); bytes = jpg; mime = 'image/jpeg';
    }
    const pages = [];
    if (mime === 'application/pdf') {
      const lib = await pdfjs(); let doc;
      try { doc = await lib.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: true }).promise; } catch (_) { throw Object.assign(new Error('pdf'), { code: 'PDF' }); }
      const n = Math.min(doc.numPages, MAX_PAGES);
      for (let p = 1; p <= n && !st.cancel; p++) {
        const page = await doc.getPage(p), base = page.getViewport({ scale: 1 }), scale = Math.min(3, Math.max(1.2, 1800 / Math.max(base.width, 1)));
        let vp = page.getViewport({ scale }); const cv = canvasOf(vp.width, vp.height); const cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: cx, viewport: vp }).promise;
        const lines = await pdfLines(page, vp), chars = lines.reduce((s, l) => s + l.text.length, 0);
        if (chars >= 40) { pages.push({ view: cv, lines, text: true }); step('page', Math.round((p / n) * 100)); continue; }
        const prep = await prepare(cv), r = await ocrCanvas(prep, step); pages.push({ view: r.view, lines: r.lines, text: false });
      }
      try { doc.destroy(); } catch (_) { /* ignore */ }
    } else {
      let bmp; try { bmp = await createImageBitmap(new Blob([bytes], { type: mime }), { imageOrientation: 'from-image' }); } catch (_) { throw Object.assign(new Error('img'), { code: 'IMG' }); }
      const c = canvasOf(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0); if (bmp.close) bmp.close();
      const prep = await prepare(c), r = await ocrCanvas(prep, step); pages.push({ view: r.view, lines: r.lines, text: false });
    }
    if (st.cancel) throw Object.assign(new Error('canceled'), { code: 'CANCELED' });
    const flat = []; pages.forEach((pg, pi) => pg.lines.forEach((l) => flat.push({ text: l.text, page: pi, box: l.box })));
    const dd = D(), iv = dd.invoices;
    const known = Array.from(new Set(iv.items.map((i) => i.merchant).filter(Boolean))).slice(0, 300).concat(iv.billers);
    const analysis = P.analyze(flat.map((f) => f.text), { known, learn: iv.learn, today: Core.today() });
    return { meta: Object.assign({}, meta, { mime }), pages, flat, analysis };
  }

  // ---------------------------------------------------------------- progress dialog (with Cancel)
  function progressDialog(total) {
    let bar, label, count, finished = false;
    const m = UI.openModal({ title: t('inv.reading'), persistent: true, submit: false, cancel: t('cancel'), onClose: () => { if (!finished) { st.cancel = true; api().invCancel(); } },
      body: html`<p class="muted" id="inv-pl">${t('inv.readingHint')}</p><div class="progress"><span id="inv-pb"></span></div><p class="small muted" id="inv-pc"></p>` });
    bar = m.form.querySelector('#inv-pb'); label = m.form.querySelector('#inv-pl'); count = m.form.querySelector('#inv-pc'); bar.style.width = '4%';
    st.progress = (pct) => { if (bar) bar.style.width = Math.max(4, Math.min(100, pct)) + '%'; };
    return {
      set(i, name) { count.textContent = total > 1 ? t('inv.fileOf', { i: i + 1, n: total }) + (name ? ' · ' + name : '') : (name || ''); bar.style.width = '4%'; },
      text(k) { label.textContent = t(k); },
      close() { finished = true; st.progress = null; m.close(); },
    };
  }

  // ---------------------------------------------------------------- the entry points
  /** metas: [{token, mime, size, hash, name}] already staged in the main process. */
  async function scanStaged(metas) {
    if (st.busy) { UI.toast(t('inv.busy'), 'warn'); metas.forEach((m) => api().invDrop(m.token)); return; }
    if (!D().accounts.some((a) => a.type !== 'gold')) { UI.toast(t('err.noAccount'), 'danger'); return; }
    st.busy = true; st.cancel = false; const docs = [], errors = [], pd = progressDialog(metas.length);
    try {
      for (let i = 0; i < metas.length && !st.cancel; i++) {
        const m = metas[i]; pd.set(i, m.name);
        try { docs.push(await readDocument(m, (kind) => pd.text(kind === 'rotate' ? 'inv.rotating' : kind === 'ocr' ? 'inv.reading' : 'inv.reading'))); }
        catch (e) { if (e.code === 'CANCELED') break; errors.push(e.code || 'ERR'); api().invDrop(m.token); }
      }
    } finally { pd.close(); st.busy = false; }
    metas.forEach((m) => { if (!docs.find((d) => d.meta.token === m.token)) api().invDrop(m.token); });
    if (st.cancel) { docs.forEach((d) => api().invDrop(d.meta.token)); return; }
    errors.forEach((c) => UI.toast(t(c === 'HEIC' ? 'inv.errHeic' : c === 'PDF' ? 'inv.errPdf' : c === 'IMG' ? 'inv.errImg' : 'inv.errOcr'), 'danger'));
    for (let i = 0; i < docs.length; i++) { if (S.locked) return; await review(docs[i], i + 1, docs.length); }
    if (docs.length > 1) UI.toast(t('inv.batchDone', { n: docs.length }), 'ok');
  }
  async function stageFiles(files) {                                       // File objects from drag & drop / paste / the camera
    const metas = [];
    for (const f of files.slice(0, 40)) {
      if (f.size > 20 * 1024 * 1024) { UI.toast(t('inv.tooBig', { n: f.name }), 'danger'); continue; }
      try { const r = await H().ipc(api().invStage(new Uint8Array(await f.arrayBuffer()), String(f.name || 'facture').replace(/\.[^.]+$/, ''))); metas.push(r.file); }
      catch (e) { UI.toast(e.message, 'danger'); }
    }
    if (metas.length) await scanStaged(metas);
  }
  async function pickFiles() {
    try { const r = await H().ipc(api().invPick()); if (r.canceled || !r.files.length) return; await scanStaged(r.files); } catch (e) { if (!e.message || !/cancel/i.test(e.message)) UI.toast(e.message, 'danger'); }
  }
  async function takeWatched(ids) {
    const metas = [];
    for (const id of ids.slice(0, 40)) { try { const r = await H().ipc(api().invWatchTake(id)); metas.push(r.file); } catch (e) { UI.toast(e.message, 'warn'); } }
    if (!metas.length) return;
    await H().ipc(api().invWatchIgnore(ids));
    await scanStaged(metas);
  }

  // ---- camera (only after the user presses the button; permission is granted by the main process for a short time)
  async function openCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return UI.toast(t('inv.camNo'), 'danger');
    let stream;
    try { await H().ipc(api().invCamAllow()); stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false }); }
    catch (_) { return UI.toast(t('inv.camDenied'), 'danger'); }
    let shot = null; const stop = () => { stream.getTracks().forEach((x) => x.stop()); };
    UI.openModal({ title: t('inv.camTitle'), wide: true, submit: '📸 ' + t('inv.camShot'), cancel: t('cancel'), onClose: () => { stop(); if (shot) stageFiles([shot]); },
      body: html`<video class="inv-cam" autoplay playsinline muted></video><p class="muted small">${t('inv.camHint')}</p>`,
      onOpen(form) { form.querySelector('video').srcObject = stream; },
      async onSubmit(_fd, form) {
        const v = form.querySelector('video'); if (!v.videoWidth) return false;
        const c = canvasOf(v.videoWidth, v.videoHeight); c.getContext('2d').drawImage(v, 0, 0);
        const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92)); shot = new File([blob], 'camera.jpg', { type: 'image/jpeg' });
      } });
  }

  // ---------------------------------------------------------------- the review screen
  const CONF_LOW = 0.7;
  const typeKey = (k) => 'inv.type.' + k;
  function review(doc, idx, total) {
    return new Promise((resolve) => {
      const d = D(), a = doc.analysis, f = a.fields, cf = a.conf, learn = d.invoices.learn[P.merchantKey(f.merchant)] || null;
      const expCats = d.categories.filter((c) => c.kind === 'expense'), accts = d.accounts.filter((x) => x.type !== 'gold');
      const sugg = P.suggestCategory(f.merchant || '', a.type, d.invoices.learn);
      const catId = (sugg.catId && expCats.some((c) => c.id === sugg.catId)) ? sugg.catId : (expCats.find((c) => c.id === 'c_' + (sugg.catKey || f.catKey))?.id || (expCats.find((c) => c.id === 'c_other') || expCats[0] || {}).id);
      const guessAcct = (learn && accts.some((x) => x.id === learn.acct) && learn.acct) || (f.payment === 'cash' && (accts.find((x) => x.type === 'cash') || {}).id) || (f.payment === 'card' && (accts.find((x) => x.type === 'bank') || {}).id) || S.lastAccount || (accts[0] || {}).id;
      const state = { page: 0, zoom: 1, totalLabel: a.totalLabel || '', picked: {}, finished: false };
      const lowCls = (k, ok) => (!ok || (cf[k] != null && cf[k] < CONF_LOW) ? 'low' : '');
      const isBill = a.type === 'bill';
      const amtVal = (v) => (v == null ? '' : String(v));
      const fld = (label, inner, cls, hint) => html`<label class="fld ${cls || ''}"><span>${label}${cls && cls.includes('low') ? html` <b class="low-flag">⚠ ${t('inv.check')}</b>` : ''}</span>${inner}${hint ? html`<small class="muted">${hint}</small>` : ''}</label>`;
      const dupBox = html`<div id="inv-dup"></div>`;
      const body = html`<div class="inv-rev">
        <div class="inv-left">
          <div class="inv-tools"><button type="button" class="btn ghost sm" data-z="-" aria-label="−">−</button><span class="inv-zoom" id="inv-zl">100%</span><button type="button" class="btn ghost sm" data-z="+" aria-label="+">+</button>
            <button type="button" class="btn ghost sm" data-z="fit">${t('inv.fit')}</button>
            ${doc.pages.length > 1 ? html`<select id="inv-pg">${doc.pages.map((_, i) => html`<option value="${i}">${t('inv.page', { n: i + 1 })}</option>`)}</select>` : ''}
            <label class="check small"><input type="checkbox" id="inv-showbox" checked> ${t('inv.showText')}</label></div>
          <div class="inv-stage" id="inv-stage"></div>
          <p class="muted small">${t('inv.clickHint')}</p>
        </div>
        <div class="inv-right">
          ${total > 1 ? html`<p class="muted small">${t('inv.fileOf', { i: idx, n: total })}</p>` : ''}
          ${dupBox}<div id="inv-anom"></div>
          <div class="form-grid">
            ${fld(t('inv.f.type'), html`<select name="type">${['receipt', 'bill', 'invoice', 'other'].map((k) => html`<option value="${k}" ${a.type === k ? 'selected' : ''}>${t(typeKey(k))}</option>`)}</select>`, lowCls('type', true))}
            ${fld(t('inv.f.merchant'), html`<input name="merchant" maxlength="60" value="${f.merchant}" autocomplete="off">`, lowCls('merchant', f.merchant))}
            ${fld(t('f.date'), html`<input name="date" type="date" value="${f.date || Core.today()}">`, lowCls('date', f.date))}
            ${fld(t('inv.f.total'), html`<input name="total" type="number" step="0.01" min="0" inputmode="decimal" class="big-input" value="${amtVal(f.total)}">`, lowCls('total', f.total != null))}
            ${fld(t('inv.f.vat'), html`<select name="vatRate"><option value="">—</option>${[20, 14, 10, 7, 0].map((r) => html`<option value="${r}" ${f.vatRate === r ? 'selected' : ''}>${r}%</option>`)}</select>`, lowCls('vat', true))}
            ${fld(t('inv.f.vatAmt'), html`<input name="vatAmount" type="number" step="0.01" min="0" value="${amtVal(f.vatAmount)}">`)}
            ${fld(t('f.category'), html`<select name="catId">${expCats.map((c) => html`<option value="${c.id}" ${c.id === catId ? 'selected' : ''}>${c.icon} ${Views.catName(c)}</option>`)}</select>`)}
            ${fld(t('f.account'), html`<select name="acctId">${accts.map((x) => html`<option value="${x.id}" ${x.id === guessAcct ? 'selected' : ''}>${Views.acctName(x)}</option>`)}</select>`)}
            ${fld(t('f.method'), html`<select name="payment">${[['', '—'], ['cash', t('method.cash')], ['card', t('method.card')], ['bank', t('method.bank')]].map(([k, l]) => html`<option value="${k}" ${f.payment === k ? 'selected' : ''}>${l}</option>`)}</select>`)}
            ${fld(t('inv.f.number'), html`<input name="number" maxlength="40" value="${f.number}" autocomplete="off">`)}
            ${fld(t('f.note'), html`<input name="note" maxlength="120" placeholder="${t('f.notePh')}" autocomplete="off">`, 'wide')}
            ${fld(t('inv.f.tags'), html`<input name="tags" maxlength="120" placeholder="${t('inv.f.tagsPh')}" autocomplete="off">`, 'wide')}
          </div>
          <div class="inv-bill" id="inv-bill">
            <div class="form-grid">
              ${fld(t('inv.f.due'), html`<input name="due" type="date" value="${f.due}">`, lowCls('due', f.due))}
              ${fld(t('inv.f.period'), html`<input name="period" maxlength="40" value="${f.period}">`)}
              ${fld(t('inv.f.contract'), html`<input name="contract" maxlength="24" value="${f.contract}" autocomplete="off">`, '', t('inv.f.contractHint'))}
              ${fld(t('inv.f.ice'), html`<input name="ice" maxlength="20" value="${f.ice}" autocomplete="off">`)}
            </div>
            <label class="check"><input type="checkbox" name="monthly"> ${t('inv.f.monthly')}</label>
          </div>
          <div class="inv-war"><label class="check"><input type="checkbox" name="hasWar"> 🛡️ ${t('inv.f.warranty')}</label>
            <select name="wmonths"><option value="6">6 ${t('inv.months')}</option><option value="12" selected>1 ${t('inv.year')}</option><option value="24">2 ${t('inv.years')}</option><option value="36">3 ${t('inv.years')}</option><option value="60">5 ${t('inv.years')}</option><option value="custom">${t('inv.custom')}</option></select>
            <input name="wcustom" type="number" min="1" max="240" placeholder="${t('inv.months')}"></div>
          ${doc.analysis.items.length ? html`<details class="inv-lines" open><summary>${t('inv.f.lines', { n: doc.analysis.items.length })}</summary>
            <label class="check"><input type="checkbox" name="split"> ${t('inv.f.split')}</label>
            <table class="tbl compact"><tbody>${doc.analysis.items.map((it, i) => html`<tr><td>${it.n}</td><td class="r">${money(it.p)}</td><td class="inv-split-cat"><select data-line="${i}">${expCats.map((c) => html`<option value="${c.id}" ${c.id === catId ? 'selected' : ''}>${c.icon} ${Views.catName(c)}</option>`)}</select></td></tr>`)}</tbody></table></details>` : ''}
          <div class="inv-actions">
            <button type="button" class="btn primary" data-save="expense">💸 ${t('inv.saveExpense')}</button>
            <button type="button" class="btn ${isBill ? 'primary' : 'ghost'}" data-save="bill">🧾 ${t('inv.saveBill')}</button>
            <button type="button" class="link" data-save="library">${t('inv.saveOnly')}</button>
            <button type="button" class="btn ghost" data-skip>${total > 1 ? t('inv.skip') : t('inv.discard')}</button>
          </div>
        </div></div>`;
      let settled = false;
      const finish = (res) => { if (settled) return; settled = true; resolve(res); };
      const modal = UI.openModal({ title: t('inv.reviewTitle'), cls: 'xl', submit: false, cancel: false, persistent: false, body,
        onClose: () => { if (!settled) { api().invDrop(doc.meta.token); finish('skip'); } },
        onSubmit() { save('expense'); return false; },
        onOpen(form, close) {
          const stage = form.querySelector('#inv-stage'), boxesOn = () => form.querySelector('#inv-showbox').checked;
          const q = (n) => form.elements[n];
          const wrap = document.createElement('div'); wrap.className = 'inv-page'; stage.appendChild(wrap);
          const popEl = document.createElement('div'); popEl.className = 'inv-pop'; popEl.hidden = true; stage.appendChild(popEl);
          const fieldLine = (pi) => { const m = {}; Object.keys(a.src).forEach((k) => { const sl = doc.flat[a.src[k].line]; if (sl && sl.page === pi) m[doc.flat.indexOf(sl)] = k; }); return m; };
          function drawPage() {
            const pg = doc.pages[state.page], cv = pg.view; wrap.replaceChildren(); wrap.style.width = Math.round(Math.max(200, stage.clientWidth - 8) * state.zoom) + 'px';
            const img = document.createElement('canvas'); img.width = cv.width; img.height = cv.height; img.getContext('2d').drawImage(cv, 0, 0); img.className = 'inv-canvas'; wrap.appendChild(img);
            const fl = fieldLine(state.page);
            doc.flat.forEach((l, i) => {
              if (l.page !== state.page || !l.box || l.box[2] <= l.box[0]) return;
              const b = document.createElement('button'); b.type = 'button'; b.className = 'inv-box' + (fl[i] ? ' f-' + fl[i] : ''); b.dataset.i = String(i); b.title = l.text;
              b.style.left = (l.box[0] / cv.width * 100) + '%'; b.style.top = (l.box[1] / cv.height * 100) + '%'; b.style.width = ((l.box[2] - l.box[0]) / cv.width * 100) + '%'; b.style.height = ((l.box[3] - l.box[1]) / cv.height * 100) + '%';
              wrap.appendChild(b);
            });
            wrap.classList.toggle('boxes-off', !boxesOn()); form.querySelector('#inv-zl').textContent = Math.round(state.zoom * 100) + '%';
          }
          drawPage();
          form.addEventListener('click', (e) => {
            const z = e.target.closest('[data-z]'); if (z) { const k = z.dataset.z; state.zoom = k === 'fit' ? 1 : Math.max(0.5, Math.min(4, state.zoom * (k === '+' ? 1.25 : 0.8))); drawPage(); return; }
            const box = e.target.closest('.inv-box'); if (box) return openPop(box, e);
            const pk = e.target.closest('[data-pick]'); if (pk) return pick(pk.dataset.pick, Number(popEl.dataset.i));
            if (!e.target.closest('.inv-pop')) popEl.hidden = true;
            const sv = e.target.closest('[data-save]'); if (sv) return save(sv.dataset.save);
            if (e.target.closest('[data-skip]')) { api().invDrop(doc.meta.token); finish('skip'); close(); }
          });
          form.querySelector('#inv-showbox').addEventListener('change', () => wrap.classList.toggle('boxes-off', !boxesOn()));
          const pgSel = form.querySelector('#inv-pg'); if (pgSel) pgSel.addEventListener('change', () => { state.page = Number(pgSel.value); drawPage(); });
          // ---- click a text on the picture -> choose which field it fills
          function openPop(box, ev) {
            const i = Number(box.dataset.i), l = doc.flat[i]; popEl.dataset.i = String(i); popEl.hidden = false;
            popEl.replaceChildren(); const title = document.createElement('div'); title.className = 'small muted'; title.textContent = l.text.slice(0, 60); popEl.appendChild(title);
            [['total', 'inv.f.total'], ['date', 'f.date'], ['merchant', 'inv.f.merchant'], ['due', 'inv.f.due'], ['number', 'inv.f.number']].forEach(([k, lab]) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ghost sm'; b.dataset.pick = k; b.textContent = t(lab); popEl.appendChild(b); });
            const r = stage.getBoundingClientRect(); popEl.style.left = Math.max(4, Math.min(ev.clientX - r.left + stage.scrollLeft, stage.clientWidth - 190)) + 'px'; popEl.style.top = (ev.clientY - r.top + stage.scrollTop + 8) + 'px';
          }
          function pick(kind, i) {
            const l = doc.flat[i]; popEl.hidden = true; if (!l) return;
            if (kind === 'total') { const am = P.amountsIn(l.text).filter((x) => !x.bare || x.v >= 1); if (!am.length) return UI.toast(t('inv.noNumber'), 'warn'); const best = am.slice().sort((x, y) => y.v - x.v)[0]; q('total').value = best.v; state.totalLabel = P.labelOf(doc.flat.map((x) => x.text), i) || state.totalLabel; state.picked.total = true; }
            else if (kind === 'date' || kind === 'due') { const ds = P.datesIn(l.text); if (!ds.length) return UI.toast(t('inv.noDate'), 'warn'); q(kind).value = ds[0].date; }
            else if (kind === 'merchant') q('merchant').value = l.text.replace(/[|_~*#]+/g, ' ').trim().slice(0, 60);
            else if (kind === 'number') { const m = l.text.match(/[A-Z0-9][A-Z0-9\/\-_.]{3,24}/i); q('number').value = m ? m[0] : l.text.slice(0, 40); }
            refresh(); q(kind).classList.remove('low'); const lab = q(kind).closest('.fld'); if (lab) lab.classList.remove('low');
          }
          // ---- bill-only fields, warnings (duplicate, much higher than usual), ICE
          function refresh() {
            const type = q('type').value, bill = form.querySelector('#inv-bill'); bill.hidden = type !== 'bill';
            const cand = current();
            const dup = P.findDuplicate(d.invoices.items, cand), dEl = form.querySelector('#inv-dup');
            dEl.replaceChildren(); if (dup) { const b = document.createElement('div'); b.className = 'banner warn'; b.textContent = '⚠ ' + t('inv.dup', { m: dup.item.merchant || '—', d: dateFmt(dup.item.date) || '—' }); dEl.appendChild(b); }
            const an = type === 'bill' ? P.billAnomaly(d.invoices.items, cand) : null, aEl = form.querySelector('#inv-anom');
            aEl.replaceChildren(); if (an) { const b = document.createElement('div'); b.className = 'banner danger'; b.textContent = '📈 ' + t('inv.anom', { m: cand.merchant || '—', pct: an.pct, avg: money(an.avg) }); aEl.appendChild(b); }
          }
          function current() {
            const g = (n) => String(q(n).value || '').trim(), tot = g('total') === '' ? null : Number(g('total').replace(',', '.'));
            return { merchant: g('merchant'), total: Number.isFinite(tot) ? tot : null, date: g('date'), number: g('number'), type: g('type'), hash: doc.meta.hash };
          }
          form.addEventListener('input', (e) => { if (['merchant', 'total', 'date', 'number'].includes(e.target.name)) refresh(); });
          form.addEventListener('change', (e) => { if (['type'].includes(e.target.name)) refresh(); });
          refresh();
          const hasWar = q('hasWar'), wm = q('wmonths'), wc = q('wcustom'); const syncWar = () => { wm.disabled = !hasWar.checked; wc.hidden = wm.value !== 'custom'; wc.disabled = !hasWar.checked; }; hasWar.addEventListener('change', syncWar); wm.addEventListener('change', syncWar); syncWar();
          // ICE field lives with the bill block for bills; show it under "more" for the others

          // ---- SAVE
          async function save(kind) {
            if (settled) return;
            const g = (n) => String(q(n).value || '').trim(), total = Number(g('total').replace(',', '.')), date = g('date'), type = g('type');
            if (kind !== 'library' && !(total > 0 && total <= 1e8)) return UI.toast(t('err.amount'), 'danger');
            if (kind !== 'library' && !H().validDate(date)) return UI.toast(t('err.date'), 'danger');
            if (g('total') !== '' && (!Number.isFinite(total) || total < 0 || Math.abs(total * 100 - Math.round(total * 100)) > 1e-6)) return UI.toast(t('err.amount'), 'danger');
            if (date && !H().validDate(date)) return UI.toast(t('err.date'), 'danger');
            const due = g('due'); if (kind === 'bill' && !H().validDate(due)) return UI.toast(t('inv.errDue'), 'danger');
            const merchant = g('merchant'); if (kind !== 'library' && !merchant) return UI.toast(t('inv.errMerchant'), 'danger');
            const acctId = g('acctId'), cId = g('catId'); if (kind !== 'library' && (!d.accounts.some((x) => x.id === acctId) || !d.categories.some((x) => x.id === cId))) return UI.toast(t('err.category'), 'danger');
            const cand = current(); const dup = P.findDuplicate(d.invoices.items, cand);
            if (dup && !(await UI.confirmBox(t('inv.dupConfirm', { m: dup.item.merchant || '—' }), t('inv.addAnyway'), t('cancel'), false))) return;
            let war = null; if (hasWar.checked) { const mo = wm.value === 'custom' ? Number(wc.value) : Number(wm.value); if (!(Number.isInteger(mo) && mo >= 1 && mo <= 240)) return UI.toast(t('inv.errWar'), 'danger'); war = { months: mo, end: Core.addMonthsDate ? Core.addMonthsDate(date || Core.today(), mo) : addMonthsStr(date || Core.today(), mo) }; }
            const vr = g('vatRate') === '' ? null : Number(g('vatRate')), va = g('vatAmount') === '' ? null : Number(g('vatAmount').replace(',', '.'));
            let att; try { att = (await H().ipc(api().invCommit(doc.meta.token, merchant || doc.meta.name))).att; } catch (e) { return UI.toast(e.message, 'danger'); }
            const id = Core.uid(), now = Date.now(), tags = g('tags').split(/[,;]+/).map((x) => x.trim().slice(0, 20)).filter(Boolean).slice(0, 8);
            const it = { id, type, merchant: merchant.slice(0, 60), date: date || '', total: g('total') === '' ? null : Math.round(total * 100) / 100, vatRate: vr != null && Number.isInteger(vr) ? vr : null, vatAmount: va != null && Number.isFinite(va) && va >= 0 ? Math.round(va * 100) / 100 : null,
              number: g('number').slice(0, 40), ice: g('ice').replace(/\D/g, '').slice(0, 20), payment: g('payment'), catId: cId, acctId, txId: '', recId: '', due: type === 'bill' ? due : '', period: g('period').slice(0, 40), contract: g('contract').slice(0, 24),
              note: g('note').slice(0, 120), lang: ['en', 'fr', 'ar'].includes(a.lang) ? a.lang : 'fr', hash: doc.meta.hash || '', text: doc.flat.map((l) => l.text).join('\n').slice(0, 20000), addedAt: now, tags,
              lines: doc.analysis.items.slice(0, 30).map((x) => ({ n: String(x.n).slice(0, 60), q: x.q || 1, p: x.p })), att, warranty: war, alert: null };
            const ym = date ? Core.ymOf(date) : Core.today().slice(0, 7);
            if (kind === 'expense') {
              const before = Core.budgetStatus(d, ym).find((b) => b.categoryId === cId);
              const base = { type: 'expense', date, accountId: acctId, method: it.payment || 'bank', attachments: [att] };
              const txs = [], split = form.elements.split && form.elements.split.checked;
              if (split) {
                const groups = {}; let sum = 0; form.querySelectorAll('[data-line]').forEach((s) => { const li = doc.analysis.items[Number(s.dataset.line)]; if (!li) return; groups[s.value] = (groups[s.value] || 0) + li.p; sum += li.p; });
                const rest = Math.round((total - sum) * 100) / 100; if (rest > 0.004) groups[cId] = (groups[cId] || 0) + rest;
                Object.keys(groups).forEach((k) => { const amt = Math.round(groups[k] * 100) / 100; if (amt > 0) txs.push(Object.assign({}, base, { amount: amt, categoryId: k })); });
                if (!txs.length) txs.push(Object.assign({}, base, { amount: total, categoryId: cId }));
              } else txs.push(Object.assign({}, base, { amount: total, categoryId: cId }));
              txs.forEach((tx, k) => { tx.id = Core.uid(); tx.ts = now + k; tx.note = (g('note') || merchant).slice(0, 120); if (k > 0) tx.attachments = [att]; d.transactions.push(tx); });
              it.txId = txs[0].id; S.lastAccount = acctId; S.lastCat.expense = cId;
              const after = Core.budgetStatus(d, ym).find((b) => b.categoryId === cId);
              if (after && after.level !== 'ok' && (!before || before.level !== after.level)) UI.toast(t(after.level === 'over' ? 'budget.over' : 'budget.warn', { cat: Views.catName(d.categories.find((c) => c.id === cId)), pct: UI.num(after.pct) }), after.level === 'over' ? 'danger' : 'warn');
            } else if (kind === 'bill') {
              const monthly = !!(form.elements.monthly && form.elements.monthly.checked);
              const rec = { id: Core.uid(), type: 'expense', amount: Math.round(total * 100) / 100, categoryId: cId, accountId: acctId, note: merchant.slice(0, 80), method: it.payment || 'bank', day: Number(due.slice(8)), start: due, end: monthly ? '' : due, lastGenerated: null, isSalary: false, manual: true };
              d.recurring.push(rec); it.recId = rec.id;
            }
            const an = type === 'bill' ? P.billAnomaly(d.invoices.items, Object.assign({}, cand, { total: it.total })) : null; if (an) { it.alert = { pct: Math.min(an.pct, 100000), avg: an.avg }; UI.toast(t('inv.anom', { m: merchant, pct: an.pct, avg: money(an.avg) }), 'warn'); }
            d.invoices.items.push(it);
            d.invoices.learn = P.learnUpdate(d.invoices.learn, { merchant, catId: cId, acctId, totalLabel: state.totalLabel || a.totalLabel });
            UI.toast(kind === 'bill' ? t('inv.savedBill') : t('saved'), 'ok');
            finish(kind); close(); H().commit();
          }
        } });
    });
  }
  function addMonthsStr(s, n) {
    const [y, m, dd] = s.split('-').map(Number), t0 = new Date(y, m - 1 + n, 1), last = new Date(t0.getFullYear(), t0.getMonth() + 1, 0).getDate(), day = Math.min(dd, last);
    return `${t0.getFullYear()}-${String(t0.getMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  }

  // ---------------------------------------------------------------- drag & drop, paste (anywhere in the app)
  let dragDepth = 0;
  const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  const overlay = () => { let o = document.getElementById('inv-drop'); if (!o) { o = document.createElement('div'); o.id = 'inv-drop'; o.className = 'inv-drop'; o.hidden = true; const p = document.createElement('div'); p.textContent = '📎 ' + t('inv.dropHere'); o.appendChild(p); document.body.appendChild(o); } return o; };
  document.addEventListener('dragenter', (e) => { if (S.locked || !S.data || !hasFiles(e)) return; dragDepth++; overlay().hidden = false; });
  document.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) overlay().hidden = true; });
  document.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
  document.addEventListener('drop', (e) => {
    dragDepth = 0; overlay().hidden = true; if (!hasFiles(e)) return; e.preventDefault();
    if (S.locked || !S.data) return; const files = Array.from(e.dataTransfer.files || []).filter((f) => /^(image\/|application\/pdf)/.test(f.type) || /\.(heic|heif|jpe?g|png|webp|pdf)$/i.test(f.name));
    if (files.length) stageFiles(files); else UI.toast(t('inv.errType'), 'warn');
  });
  document.addEventListener('paste', (e) => {
    if (S.locked || !S.data || document.querySelector('.modal-backdrop')) return;
    const imgs = Array.from((e.clipboardData && e.clipboardData.items) || []).filter((i) => i.kind === 'file' && /^image\//.test(i.type)).map((i) => i.getAsFile()).filter(Boolean);
    if (imgs.length) { e.preventDefault(); stageFiles(imgs); }
  });
  // progress of the OCR engine + new files in the watched folder
  if (window.api && window.api.onInvProgress) window.api.onInvProgress((d) => { if (st.progress) st.progress(Math.round(d.pct * 0.92) + 4); });

  App.inv = Object.assign(App.inv || {}, {
    scan: pickFiles, scanStaged, takeWatched, openCamera, stageFiles, review, reset() { st.cancel = true; st.busy = false; st.progress = null; },
    ACT: { 'inv-scan': pickFiles, 'inv-camera': openCamera, 'inv-scan-close': () => { UI.closeAllModals(); pickFiles(); } },
  });
  Object.assign(App.ACT, App.inv.ACT);
})(window);
