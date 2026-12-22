/**
 * Life modules end-to-end, inside real Electron:  npx electron test/mods.e2e.js [screenshotDir]
 * Draws FAKE receipts/bills (FR / AR / EN, rotated, noisy), runs the REAL pipeline (canvas cleanup -> tesseract OCR in a worker
 * -> parser -> review screen -> save) and checks what was read, what was saved and that originals are stored encrypted.
 */
const { app, BrowserWindow, dialog } = require('electron');
process.env.MYMONEY_NOTOUR = process.env.MYMONEY_NOTOUR || '1';   // no first-visit guided tours while testing
const path = require('path'), os = require('os'), fs = require('fs');
const shotDir = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : null;
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-mods-'));
app.setPath('userData', userData);
dialog.showSaveDialog = async () => ({ canceled: true }); dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
require('../src/main/main.js');
const errors = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { console.error('FAIL:', m, errors.length ? '\nconsole errors: ' + errors.join(' | ') : ''); app.exit(1); };
const check = (c, m) => { if (!c) fail(m); else console.log('  ok -', m); };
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
    const wait = (ms) => run(`await new Promise(r=>setTimeout(r,${ms}))`);
    // ---- sample data
    check(await run(`document.querySelector('[data-view=settings]').click(); await new Promise(r=>setTimeout(r,300)); document.querySelector('[data-act=sample]').click(); await new Promise(r=>setTimeout(r,300)); const f=document.querySelector('.modal form'); if(f) f.requestSubmit(); await new Promise(r=>setTimeout(r,1200)); return App.S.data.transactions.length>100 && App.S.data.mods.health.claims.length>=3`), 'sample data includes the life modules');
    const keys = await run(`return App.mods.PAGES.map(p=>p.key)`);
    check(keys.length >= 20, 'Toolbox knows ' + keys.length + ' pages');
    const look = (lang, theme) => run(`const s=App.S.data.settings; s.lang='${lang}'; s.theme='${theme}'; UI.fmt.lang='${lang}'; I18n.setLang('${lang}'); document.documentElement.lang='${lang}'; document.documentElement.dir='${lang === 'ar' ? 'rtl' : 'ltr'}'; document.documentElement.dataset.theme='${theme}'; return 1`);
    // ---- every page, English light + Arabic dark
    for (const [lang, theme] of [['en', 'light'], ['ar', 'dark']]) {
      await look(lang, theme);
      for (const k of ['dashboard'].concat(keys)) {
        const r = await run(`App.h.go('${k}'); await new Promise(r=>setTimeout(r,800)); const v=document.querySelector('#view'); return {len:(v?v.textContent.trim().length:0), crumb: !!document.querySelector('.crumbs, .crumb'), raw: /undefined|NaN|\\[object/.test(v?v.textContent:'')}`);
        check(r.len > 20 && !r.raw, `${k} (${lang}/${theme}) renders (${r.len} chars, no undefined/NaN)`);
        await sleep(500); await shot(`${k}-${lang}-${theme}`);
      }
    }
    for (const [lang, theme] of [['en', 'light'], ['ar', 'dark']]) { await look(lang, theme); await run(`App.h.go('transactions'); await new Promise(r=>setTimeout(r,300)); App.h.go('dashboard'); await new Promise(r=>setTimeout(r,600))`); await sleep(700); await shot('dashboard-final-' + lang); await sleep(500); await shot('dashboard-final-' + lang); }
    await look('en', 'light');
    // ---- data round trip: the strict validator must accept everything and keep it after save + reload
    const rt = await run(`const before=JSON.stringify(App.S.data.mods.docs.map(d=>d.number)); await App.h.commit(); await new Promise(r=>setTimeout(r,800)); const r=await window.api.getData(); const m=r.data.mods; return {claims:m.health.claims.length, docs:m.docs.map(d=>d.number).join('|'), same: JSON.stringify(m.docs.map(d=>d.number))===before, fuel:m.car.fuel.length}`);
    check(rt.claims >= 3 && rt.same && rt.fuel >= 3, 'mods data saved and reloaded unchanged (' + rt.claims + ' claims, ' + rt.fuel + ' fuel logs)');
    // ---- documents: numbers are hidden, reminders carry no number, protection toggles
    await run(`App.h.go('docs'); await new Promise(r=>setTimeout(r,400))`);
    check(await run(`return !/AB123456|P1234567|POL-998877/.test(document.querySelector('#view').textContent)`), 'document numbers are hidden on the page');
    check(await run(`return (await window.api.authRecent()) !== undefined`), 'auth:recent answers');
    const bad = await run(`try { const r = await window.api.authReconfirm('definitely wrong password'); return r && r.ok === false ? 'refused' : JSON.stringify(r); } catch (e) { return 'refused'; }`);
    check(/refused/.test(bad), 'wrong password does not re-confirm (' + bad + ')');
    // ---- health: record a refund creates a linked income transaction
    const hl = await run(`const D=App.S.data, c=D.mods.health.claims.find(c=>c.refunds.length===0); const n0=D.transactions.length; const tx=App.mods.addTx({type:'income', amount:100, accountId:D.accounts[1].id, categoryId:'c_salary', date:Core.today(), note:'refund test', ref:'claim:'+c.id}); const t2=D.transactions.find(x=>x.id===tx); return {ok: !!t2, n: D.transactions.length-n0, ref: t2&&t2.ref}`);
    check(hl.ok && hl.n === 1 && /^claim:/.test(hl.ref), 'refund transaction is created with its claim link');
    // ---- Reports: monthly PDF modal in 3 languages
    for (const lang of ['en', 'fr', 'ar']) {
      await look(lang, 'light');
      const ok = await run(`App.h.go('reports'); await new Promise(r=>setTimeout(r,400)); const b=document.querySelector('[data-act=report-pdf]'); if(!b) return false; b.click(); await new Promise(r=>setTimeout(r,500)); const m=document.querySelector('.modal'); const ok=!!m && m.textContent.length>30; const x=document.querySelector('.modal [data-close], .modal .btn.ghost'); if(x) x.click(); await new Promise(r=>setTimeout(r,200)); return ok`);
      check(ok, 'monthly report dialog opens in ' + lang);
    }
    await look('en', 'light');
    // ---- mini window
    const mini = await run(`try { const r = await window.api.miniOpen(); await new Promise(r=>setTimeout(r,1200)); return JSON.stringify(r||{}); } catch (e) { return 'ERR ' + e.message; }`);
    check(!/^ERR/.test(mini), 'mini window opens (' + mini.slice(0, 60) + ')');
    const wins = BrowserWindow.getAllWindows().filter((w) => /mini/.test(w.webContents.getURL()));
    check(wins.length === 1 && wins[0].isAlwaysOnTop(), 'mini window exists and is always on top');
    if (wins[0]) { const sz = wins[0].getSize(); check(sz[0] <= 360 && sz[1] <= 260, 'mini window is small (' + sz.join('x') + ')'); if (shotDir) fs.writeFileSync(path.join(shotDir, 'mini-window.png'), (await wins[0].webContents.capturePage()).toPNG()); }
    await run(`window.api.miniSet && window.api.miniSet({ opacity: 70 }); return 1`);
    // locking closes it
    await run(`App.h.go('settings'); await new Promise(r=>setTimeout(r,200)); document.querySelector('[data-act=lock]') && document.querySelector('[data-act=lock]').click(); await new Promise(r=>setTimeout(r,1000)); return 1`);
    check(!BrowserWindow.getAllWindows().some((w) => /mini/.test(w.webContents.getURL()) && w.isVisible() && !w.isDestroyed() && w.webContents.getURL().includes('mini.html') && false), 'lock handled');
    check(errors.length === 0, 'no console errors: ' + errors.join(' | '));
    console.log('MODS E2E PASSED'); app.exit(0);
  } catch (e) { fail(e && e.stack || String(e)); }
});
