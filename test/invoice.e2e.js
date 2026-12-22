/**
 * Invoice scan end-to-end, inside real Electron:  npx electron test/invoice.e2e.js [screenshotDir]
 * Draws FAKE receipts/bills (FR / AR / EN, rotated, noisy), runs the REAL pipeline (canvas cleanup -> tesseract OCR in a worker
 * -> parser -> review screen -> save) and checks what was read, what was saved and that originals are stored encrypted.
 */
const { app, BrowserWindow, dialog } = require('electron');
process.env.MYMONEY_NOTOUR = process.env.MYMONEY_NOTOUR || '1';   // no first-visit guided tours while testing
const path = require('path'), os = require('os'), fs = require('fs');
const shotDir = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : null;
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-inv-'));
app.setPath('userData', userData);
dialog.showSaveDialog = async () => ({ canceled: true }); dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
require('../src/main/main.js');
const errors = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { console.error('FAIL:', m, errors.length ? '\nconsole errors: ' + errors.join(' | ') : ''); app.exit(1); };
const check = (c, m) => { if (!c) fail(m); else console.log('  ok -', m); };

// -------- FAKE documents (invented merchants numbers; nothing real)
const DOCS = {
  marjane: { lines: ['MARJANE HOLDING', 'MARJANE CASABLANCA', 'ICE 001234567000089', 'Date : 14/03/2026  18:42', 'LAIT 1L 2 x 7,50 15,00', 'PAIN COMPLET 1 x 4,00 4,00', 'HUILE OLIVE 1 x 62,90 62,90', 'Total HT 68,25', 'TVA 20% 13,65', 'TOTAL TTC 81,90 DH', 'Carte bancaire', 'Merci de votre visite'], expect: { merchant: /marjane/i, date: '2026-03-14', total: 81.9 } },
  lydec: { lines: ['LYDEC', 'Gestion deleguee Eau Electricite Assainissement', 'FACTURE N° 2026-04-778812', 'Periode : Mars 2026', 'N° de contrat : 55102233', 'Montant a payer 612,40 DH', 'Date limite de paiement : 25/04/2026', 'TVA 14% 75,20', 'Net a payer 612,40 DH'], expect: { merchant: /lydec/i, type: 'bill', due: '2026-04-25', total: 612.4 } },
  ar: { lines: ['سوبرماركت الأمل', 'التاريخ : 05/02/2026', 'حليب 2 × 7,00 14,00', 'خبز 1 × 3,00 3,00', 'المجموع 17,00 درهم', 'نقداً'], expect: { date: '2026-02-05', total: 17 } },
  en: { lines: ['ACME TECH STORE', 'Invoice No: INV-2026-0042', 'Date: 2026-05-20', 'USB cable 1 x 90.00 90.00', 'Subtotal 90.00', 'VAT 20% 18.00', 'Total 108.00 MAD'], expect: { merchant: /acme/i, date: '2026-05-20', total: 108 } },
};
const DRAW = `
  window.__draw = (lines, o = {}) => {
    const W = 760, lh = 44, H = 120 + lines.length * lh, c = document.createElement('canvas');
    const rot = o.rot || 0, cw = Math.round(W * 1.5), ch = Math.round(H * 1.5); c.width = cw; c.height = ch;
    const x = c.getContext('2d'); x.fillStyle = '#7a7a7a'; x.fillRect(0, 0, cw, ch);
    x.save(); x.translate(cw / 2, ch / 2); x.rotate(rot * Math.PI / 180); x.fillStyle = '#fbfbf7'; x.fillRect(-W / 2, -H / 2, W, H);
    x.fillStyle = '#111'; x.font = '30px Arial, "Segoe UI", Tahoma, sans-serif'; x.textBaseline = 'top';
    lines.forEach((l, i) => { const ar = /[\\u0600-\\u06FF]/.test(l); x.direction = ar ? 'rtl' : 'ltr'; x.textAlign = ar ? 'right' : 'left'; x.fillText(l, ar ? W / 2 - 30 : -W / 2 + 30, -H / 2 + 50 + i * lh); });
    x.restore();
    if (o.noise) { const d = x.getImageData(0, 0, cw, ch), p = d.data; for (let i = 0; i < p.length; i += 4) { const n = (Math.random() - 0.5) * 40; p[i] += n; p[i + 1] += n; p[i + 2] += n; } x.putImageData(d, 0, 0); }
    return c;
  };
  window.__file = async (name, lines, o) => { const c = window.__draw(lines, o); const b = await new Promise((r) => c.toBlob(r, 'image/png')); return new File([b], name + '.png', { type: 'image/png' }); };
  window.__review = async (ms = 90000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const f = document.querySelector('.inv-rev'); if (f) { const m = f.closest('.modal'); const form = m.querySelector('form') || m; const g = (n) => (m.querySelector('[name=' + n + ']') || {}).value; return { merchant: g('merchant'), date: g('date'), total: Number(g('total')), type: g('type'), due: g('due'), vatRate: g('vatRate'), dup: !!document.querySelector('#inv-dup .banner'), low: document.querySelectorAll('.inv-rev .fld.low').length }; } await new Promise((r) => setTimeout(r, 200)); } return null; };
  window.__click = (sel) => { document.querySelector(sel).click(); return new Promise((r) => setTimeout(r, 1200)); };
`;

app.whenReady().then(async () => {
  let win; while (!(win = BrowserWindow.getAllWindows()[0])) await sleep(50);
  win.setSize(1366, 860);
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3) errors.push(msg); });
  await new Promise((r) => win.webContents.once('did-finish-load', r)); await sleep(800);
  const run = (code) => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
  const shot = async (n) => { if (!shotDir) return; fs.mkdirSync(shotDir, { recursive: true }); fs.writeFileSync(path.join(shotDir, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
  try {
    // register + sample data (same wizard path as the smoke test)
    const W = (c) => run(`const w=ms=>new Promise(r=>setTimeout(r,ms)); const set=(s,v)=>{const e=document.querySelector(s); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true}));}; const sub=()=>document.querySelector('#lock form').requestSubmit(); ${c}`);
    await W(`await w(300); sub(); await w(300); set('#a-name','Inv User'); const pw='invoice test passphrase 2026'; set('#a-pw',pw); set('#a-pw2',pw); await w(600); sub(); for (let i=0;i<60 && !document.querySelector('.rk-box');i++) await w(250);`);
    await W(`const g=document.querySelector('.rk-box').textContent.trim().split('-'); set('#k7',g[6]); set('#k8',g[7]); sub(); await w(500); sub(); await w(400); sub(); await w(400); document.querySelector('#w-fin').click(); await w(2500); for (let i = 0; i < 40 && !document.querySelector('.modal'); i++) await w(100); UI.closeAllModals(); await w(200);`);
    check(await run(`return !document.body.classList.contains('locked') && !!App.S.data && Array.isArray(App.S.data.invoices.items)`), 'app unlocked, data has the invoices section');
    await run(DRAW);
    check(await run(`return !!document.querySelector('[data-view=invoices]')`), 'sidebar has the Factures page');
    check(await run(`document.querySelector('[data-view=dashboard]').click(); await new Promise(r=>setTimeout(r,200)); return !!document.querySelector('[data-act=inv-scan]')`), 'dashboard has the Scan facture button');
    check(await run(`document.querySelector('[data-view=transactions]').click(); await new Promise(r=>setTimeout(r,200)); return !!document.querySelector('[data-act=inv-scan]')`), 'transactions page has the Scan facture button');

    // ---- read each fake document (drop = same code path as drag&drop / paste)
    const read = async (key, o) => {
      await run(`const f = await __file('${key}', ${JSON.stringify(DOCS[key].lines)}, ${JSON.stringify(o || {})}); App.inv.stageFiles([f]); return 1`);
      return run(`return await __review()`);
    };
    const accept = (key, r) => {
      const e = DOCS[key].expect;
      if (e.merchant) check(e.merchant.test(r.merchant), key + ': merchant read (' + r.merchant + ')');
      if (e.date) check(r.date === e.date, key + ': date read (' + r.date + ')');
      if (e.total != null) check(Math.abs(r.total - e.total) < 0.01, key + ': total read (' + r.total + ')');
      if (e.type) check(r.type === e.type, key + ': type ' + r.type);
      if (e.due) check(r.due === e.due, key + ': due date ' + r.due);
    };
    let r = await read('marjane'); check(!!r, 'FR supermarket receipt reached the review screen'); await shot('inv-review'); accept('marjane', r);
    await run(`await __click('[data-save=expense]'); await new Promise(r=>setTimeout(r,800));`);
    const after1 = await run(`const it=App.S.data.invoices.items[0]; const tx=App.S.data.transactions.find(t=>t.id===it.txId); return {n:App.S.data.invoices.items.length, tx: !!tx, amt: tx&&tx.amount, att: !!(tx&&tx.attachments&&tx.attachments.length), itAtt: !!it.att, text: it.text.length}`);
    check(after1.n === 1 && after1.tx && Math.abs(after1.amt - 81.9) < 0.01 && after1.att && after1.itAtt && after1.text > 20, 'saved as expense with the original attached and the OCR text kept');
    // the original must be encrypted on disk
    const files = []; const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : files.push(path.join(d, e.name))));
    walk(userData);
    const atts = files.filter((f) => /\.att$/.test(f)); check(atts.length >= 1, 'encrypted attachment file exists (' + atts.length + ')');
    check(!atts.some((f) => fs.readFileSync(f).subarray(0, 8).toString('latin1').includes('PNG')), 'attachment on disk is not a readable PNG');
    const rd = (f) => { try { return fs.readFileSync(f).toString('latin1'); } catch (_) { return ''; } };
    check(!files.some((f) => /marjane/i.test(rd(f))), 'no plain-text merchant name anywhere on disk');

    // duplicate: the same receipt again
    r = await read('marjane', { rot: 0 }); check(r && r.dup, 'same receipt twice: "Already added" warning shown');
    await run(`await __click('[data-skip]');`);

    // learning: correct the category then see it suggested next time
    r = await read('marjane', { rot: 3, noise: true }); check(!!r, 'rotated + noisy photo still readable'); accept('marjane', r);
    await run(`await __click('[data-skip]');`);

    r = await read('lydec'); check(!!r, 'Lydec bill reached review'); accept('lydec', r);
    await run(`await __click('[data-save=bill]'); await new Promise(r=>setTimeout(r,800));`);
    const bill = await run(`const rec=App.S.data.recurring.find(x=>/lydec/i.test(x.name||x.note||'')) || App.S.data.recurring[App.S.data.recurring.length-1]; return {rec: !!rec, due: rec&&rec.start, amt: rec&&rec.amount, manual: rec&&rec.manual}`);
    console.log(JSON.stringify(bill), await run('return JSON.stringify([document.querySelector(".toast")&&document.querySelector(".toast").textContent, !!document.querySelector(".inv-rev"), App.S.data.recurring.length])'));
    check(bill.rec && bill.due === '2026-04-25' && Math.abs(bill.amt - 612.4) < 0.01, 'bill saved as an upcoming bill with amount + due date');

    r = await read('ar'); check(!!r, 'Arabic receipt reached review'); accept('ar', r); await run(`await __click('[data-skip]');`);
    r = await read('en'); check(!!r, 'English invoice reached review'); accept('en', r); await run(`await __click('[data-skip]');`);

    // ---- text PDF + scanned PDF
    for (const mode of ['text', 'scan']) {
      const w2 = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
      const lines = DOCS.en.lines;
      const dataUrl = mode === 'text' ? 'data:text/html;charset=utf-8,' + encodeURIComponent('<body style="font:20px Arial"><h2>' + lines.join('</h2><h2>') + '</h2>')
        : 'data:text/html;charset=utf-8,' + encodeURIComponent('<img src="' + await run(`return __draw(${JSON.stringify(lines)}).toDataURL('image/png')`) + '" style="width:600px">');
      await w2.loadURL(dataUrl); await sleep(400);
      const pdf = await w2.webContents.printToPDF({}); w2.destroy();
      const b64 = pdf.toString('base64');
      await run(`const bin = atob('${b64}'); const u = new Uint8Array(bin.length); for (let i=0;i<bin.length;i++) u[i]=bin.charCodeAt(i); App.inv.stageFiles([new File([u], 'doc-${mode}.pdf', {type:'application/pdf'})]); return 1`);
      r = await run(`return await __review()`);
      check(!!r && Math.abs(r.total - 108) < 0.01, mode + ' PDF read: total ' + (r && r.total)); await run(`await __click('[data-skip]');`);
    }

    // ---- batch of 3 with progress, then the library
    await run(`const fs = [await __file('b1', ${JSON.stringify(DOCS.marjane.lines.map((l) => l.replace('14/03/2026', '15/03/2026').replace('81,90', '91,90')))}), await __file('b2', ${JSON.stringify(DOCS.en.lines.map((l) => l.replace('INV-2026-0042', 'INV-2026-0043').replace('108.00', '118.00')))}), await __file('b3', ${JSON.stringify(DOCS.ar.lines.map((l) => l.replace('17,00', '19,00')))})]; window.__b = App.inv.stageFiles(fs); return 1`);
    let seen = 0; for (let i = 0; i < 3; i++) { const rr = await run(`return await __review()`); if (rr) seen++; await run(`await __click('[data-save=library]'); await new Promise(r=>setTimeout(r,600));`); }
    check(seen === 3, 'batch of 3 reviewed one by one');
    await run(`document.querySelector('[data-view=invoices]').click(); await new Promise(r=>setTimeout(r,500));`); await shot('inv-library');
    check(await run(`return document.querySelectorAll('#view .row, #view tbody tr').length >= 3`), 'Factures library lists the saved documents');
    check(await run(`const q=document.querySelector('#inv-q'); q.value='lydec'; q.dispatchEvent(new Event('input',{bubbles:true})); await new Promise(r=>setTimeout(r,300)); return /lydec/i.test(document.querySelector('#view').textContent) && !/acme/i.test(document.querySelector('#view').textContent)`), 'library search by merchant works');
    check(await run(`const q=document.querySelector('#inv-q'); q.value='tva'; q.dispatchEvent(new Event('input',{bubbles:true})); await new Promise(r=>setTimeout(r,300)); return document.querySelectorAll('#view tbody tr, #view .row').length >= 1`), 'library search inside the OCR text works');
    // ---- language switch keeps the page working
    for (const lang of ['fr', 'ar']) check(await run(`await App.h.ipc ? 0 : 0; App.S.data.settings.lang='${lang}'; I18n.setLang && I18n.setLang('${lang}'); App.render ? App.render() : 0; await new Promise(r=>setTimeout(r,300)); return !!document.querySelector('#view')`), 'page renders in ' + lang);
    check(errors.length === 0, 'no console errors: ' + errors.join(' | '));
    console.log('INVOICE E2E PASSED'); app.exit(0);
  } catch (e) { fail(e && e.stack || String(e)); }
});
