/**
 * End-to-end smoke test inside real Electron:  npx electron test/smoke.js [screenshotDir]
 * Walks every page, adds a transaction through the UI, switches language/theme, and fails on any console error.
 */
const { app, BrowserWindow, dialog } = require('electron');
process.env.MYMONEY_NOTOUR = process.env.MYMONEY_NOTOUR || '1';   // no first-visit guided tours while testing
const path = require('path'), os = require('os'), fs = require('fs');

const shotDir = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : null;
app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-smoke-')));   // never touch real data
// Stub native file dialogs: "save" writes into outDir, "open" returns nextOpen.
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-out-'));
let nextOpen = null, saveCount = 0;
dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: path.join(outDir, ++saveCount + '-' + path.basename(o.defaultPath)) });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [nextOpen] });
require('../src/main/main.js');

const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { console.error('FAIL:', m, errors.length ? '\nconsole errors: ' + errors.join(' | ') : ''); app.exit(1); };

app.whenReady().then(async () => {
  let win;
  while (!(win = BrowserWindow.getAllWindows()[0])) await sleep(50);
  win.setSize(1366, 860);
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 2) errors.push(msg); });
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  await sleep(800);
  const run = (code) => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
  const shot = async (name) => { if (!shotDir) return; if (process.env.MYMONEY_FX) await new Promise((r) => setTimeout(r, 1700)); fs.mkdirSync(shotDir, { recursive: true }); fs.writeFileSync(path.join(shotDir, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const check = (cond, msg) => { if (!cond) fail(msg); else console.log('  ok -', msg); };

  try {
    // ---- first run: the REAL register wizard, driven through the DOM
    const W = (c) => run(`const w=ms=>new Promise(r=>setTimeout(r,ms)); const set=(s,v)=>{const e=document.querySelector(s); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true}));}; const sub=()=>document.querySelector('#lock form').requestSubmit(); ${c}`);
    check(await W(`await w(300); return document.body.classList.contains('locked') && !!document.querySelector('.wizard') && App.S.data===null && document.querySelector('#view').children.length===0`), 'first run shows the register wizard, nothing of the app behind it');
    await shot('00-wizard-1');
    check(await W(`sub(); await w(300); return !!document.querySelector('#a-name') && document.querySelector('#a-email').value===''`), 'step 1 -> 2: email field is empty (no built-in address)');
    check(await W(`set('#a-name','Smoke User'); set('#a-pw','password123'); set('#a-pw2','password123'); for (let i=0;i<40 && !document.querySelector('.meter-msg').textContent.length;i++) await w(150); const weak=document.querySelector('.meter-msg').textContent.length>0; sub(); for (let i=0;i<40 && !document.querySelector('#w-err').textContent.length;i++) await w(150);  return weak && !!document.querySelector('#a-name') && document.querySelector('#w-err').textContent.length>0`), 'weak/common password is blocked in the wizard');
    await shot('00-wizard-2');
    check(await W(`const pw='smoke test passphrase 2026'; set('#a-pw',pw); set('#a-pw2',pw); await w(500); sub(); for (let i=0;i<60 && !document.querySelector('.rk-box');i++) await w(250); return !!document.querySelector('.rk-box') && !!document.querySelector('#k7')`), 'strong password accepted: recovery key screen');
    await shot('00-wizard-3');
    check(await W(`set('#k7','AAAA'); set('#k8','BBBB'); sub(); await w(400); return !!document.querySelector('#k7') && document.querySelector('#w-err').textContent.length>0`), 'wrong recovery-key confirmation is refused');
    check(await W(`const g=document.querySelector('.rk-box').textContent.trim().split('-'); set('#k7',g[6]); set('#k8',g[7]); sub(); await w(500); return !!document.querySelector('#tf-start')`), 'right confirmation: 2FA step');
    await shot('00-wizard-4');
    check(await W(`sub(); await w(400); return !!document.querySelector('#s-cur')`), 'skip 2FA + email: basic setup step (skippable)');
    check(await W(`sub(); await w(400); return !!document.querySelector('#w-fin')`), 'basic setup -> done');
    await shot('00-wizard-6');
    check(await W(`document.querySelector('#w-fin').click(); await w(2500); for (let i = 0; i < 40 && !document.querySelector('.modal'); i++) await w(100); UI.closeAllModals(); await w(200); return !document.body.classList.contains('locked') && App.S.data && App.S.data.transactions.length===0`), 'wizard finishes: the app starts EMPTY');
    check(await run(`document.querySelector('[data-view=settings]').click(); await new Promise(r=>setTimeout(r,300)); document.querySelector('[data-act=sample]').click(); await new Promise(r=>setTimeout(r,300)); const f=document.querySelector('.modal form'); if(f) f.requestSubmit(); await new Promise(r=>setTimeout(r,900)); return App.S.data.transactions.length>100`), 'Settings > "Load sample data" fills the app');
    check(await run(`document.querySelector('[data-view=dashboard]').click(); await new Promise(r=>setTimeout(r,200)); return !!document.querySelector('.stat-value') && App.S.data.transactions.length > 100`), 'dashboard renders with sample data');
    await shot('01-dashboard');
    // ---- gold: by karat + grams, value calculated from the typed-in price
    const G = (c) => run('const w=ms=>new Promise(r=>setTimeout(r,ms)); const fill=(n,v)=>{const e=document.querySelector(".modal [name="+n+"]"); e.value=v; e.dispatchEvent(new Event("input",{bubbles:true})); e.dispatchEvent(new Event("change",{bubbles:true}));}; const sub=async()=>{document.querySelector(".modal form").requestSubmit(); await w(300);}; ' + c);
    check(await G("document.querySelector('[data-view=gold]').click(); await w(300); const rows=document.querySelectorAll('.gold-hero ~ section tbody tr'); return !!document.querySelector('.gold-hero') && document.body.textContent.includes('Bracelet') && document.body.textContent.includes('20.000 g') && document.body.textContent.includes('Gold bar')"), 'Gold page lists the 3 sample items with grams (20.000 g)');
    await shot('06-gold');
    check(await G("document.querySelector('[data-act=add-gold]').click(); await w(300); const f=document.querySelector('.modal form'); return !f.elements.amount && !f.elements.balance && !!f.elements.karat && !!f.elements.grams && f.elements.karat.value==='18'"), 'Add gold form: karat (default 18k) + grams, no amount/balance field');
    check(await G("fill('name','Necklace'); fill('grams','12.5'); await w(150); const prev=document.querySelector('#g-prev').textContent; fill('paid','9000'); await sub(); const it=App.S.data.gold.items.find(i=>i.name==='Necklace'); return prev.length>0 && !!it && it.grams===12.5 && it.karat===18 && Core.itemValue(App.S.data,it,Core.today()).value===8750"), 'add an 18k item by grams: value 12.5 g x 700 (manual 18k price) = 8,750.00');
    check(await G("document.querySelector('[data-act=add-gold]').click(); await w(300); fill('name','Bad'); fill('grams','10001'); await sub(); const still=!!document.querySelector('.modal'); document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await w(100); return still && !App.S.data.gold.items.some(i=>i.name==='Bad')"), 'grams above 10,000 are refused');
    check(await G("const before=Core.netWorth(App.S.data,Core.today()); document.querySelector('[data-act=gold-price]').click(); await w(300); const f=document.querySelector('.modal form'); fill('p24','1000'); fill('o18',''); await sub(); const it=App.S.data.gold.items.find(i=>i.name==='Necklace'); const e=Core.priceAt(App.S.data,Core.today()); return e.p24===1000 && Core.perGram(e,18)===750 && Core.itemValue(App.S.data,it,Core.today()).value===9375 && Core.netWorth(App.S.data,Core.today())>before"), 'update the 24k price: 18k becomes 750/g, the item and net worth update');
    check(await G("document.querySelector('[data-act=gold-price]').click(); await w(300); fill('o18','800'); await sub(); const e=Core.priceAt(App.S.data,Core.today()); const it=App.S.data.gold.items.find(i=>i.name==='Necklace'); return Core.perGram(e,18)===800 && Core.itemValue(App.S.data,it,Core.today()).value===10000"), 'override the 18k price manually (800/g)');
    check(await G("document.querySelector('[data-act=sell-gold][data-id]').click(); await w(300); const f=document.querySelector('.modal form'); const sel=f.elements.itemId; const it=App.S.data.gold.items.find(i=>i.name==='Necklace'); sel.value=it.id; sel.dispatchEvent(new Event('change',{bubbles:true})); fill('grams','5'); fill('price','3900'); fill('to','a_bank'); const bank0=Core.accountBalance(App.S.data,'a_bank',Core.today()); await sub(); return it.grams===7.5 && Core.accountBalance(App.S.data,'a_bank',Core.today())===Core.round2(bank0+3900) && App.S.data.gold.moves.some(m=>m.type==='sell'&&m.realized!==null)"), 'sell part of an item (5 g): grams drop to 7.5, money arrives in the bank account');
    check(await G("document.querySelector('[data-view=gold]').click(); await w(300); return !!document.querySelector('[data-gold-nisab]') && document.body.textContent.includes('Zakat')"), 'zakat card is on the Gold page');
    check(await G("document.querySelector('[data-view=dashboard]').click(); await w(300); return !!document.querySelector('.gold-dash') && document.querySelector('.gold-dash').textContent.includes(' g')"), 'dashboard shows the Gold card with grams and value');
    check(await G("document.querySelector('[data-act=toggle-hide]') ? 0:0; document.querySelector('#eye-btn').click(); await w(200); document.querySelector('[data-view=gold]').click(); await w(300); const hidden=!/\\d+\\.\\d{3} g/.test(document.querySelector('#view').textContent); document.querySelector('#eye-btn').click(); await w(200); return hidden"), 'privacy mode hides gold grams and values');
    check(await G("document.querySelector('[data-view=transactions]').click(); await w(200); const s=document.querySelector('[data-filter=type]'); s.value='gold'; s.dispatchEvent(new Event('change',{bubbles:true})); await w(200); return document.querySelectorAll('#tx-list tbody tr').length>=1 && document.querySelector('#tx-list').textContent.includes('Gold')"), 'Transactions page has a Gold filter');
    // old account banner: an asset account that has an amount but no karat / grams
    check(await G("App.S.data.accounts.push({id:'a_legacy',name:'Old gold',type:'gold',opening:15000,color:'#d4a017',legacy:true}); App.h.render(); document.querySelector('[data-view=gold]').click(); await w(300); const b=document.querySelector('.banner.info'); const before=Core.netWorth(App.S.data,Core.today()); return !!b && b.textContent.includes('Old gold') && !!b.querySelector('[data-act=add-gold]') && before>0"), 'old gold account: banner asks for karat and grams, old amount still counted');
    check(await G("App.S.data.accounts=App.S.data.accounts.filter(a=>a.id!=='a_legacy'); App.S.filters={q:'',type:'',cat:'',acct:'',from:'',to:'',min:'',max:''}; App.h.render(); return true"), 'cleanup');
    // ---- notifications: bell, centre, settings
    const N = (c) => run('const w=ms=>new Promise(r=>setTimeout(r,ms)); ' + c);
    check(await N("const b=document.querySelector('#bell-btn'); b.click(); await w(400); const p=document.querySelector('#bell-panel'); return !p.hidden && !!p.querySelector('.np-head')"), 'bell opens the notification centre');
    check(await N("await window.api.notifTest(); await w(500); const p=document.querySelector('#bell-panel'); return p.textContent.includes('Test notification') && !document.querySelector('#bell-badge').hidden"), 'a test notification appears in the centre with an unread badge');
    await shot('07-notif-panel');
    check(await N("document.querySelector('[data-act=n-readall]').click(); await w(500); return document.querySelector('#bell-badge').hidden"), 'mark all read clears the badge');
    check(await N("const n=document.querySelectorAll('.np-item').length; document.querySelector('[data-act=n-del]').click(); await w(500); return document.querySelectorAll('.np-item').length===n-1"), 'delete one notification');
    check(await N("document.querySelector('[data-act=n-clear]').click(); await w(300); document.querySelector('.modal form').requestSubmit(); await w(500); return document.querySelectorAll('.np-item').length===0 && !!document.querySelector('.np-empty')"), 'clear all (with confirmation)');
    check(await N("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await w(200); return document.querySelector('#bell-panel').hidden"), 'Esc closes the panel');
    check(await N("document.querySelector('[data-view=settings]').click(); await w(800); const c=document.querySelector('.nset'); return !!c && c.querySelectorAll('.nt-row').length>=30 && !!document.querySelector('[data-nset=master]')"), 'Settings > Notifications card lists every type');
    await N("document.querySelector('.nset').scrollIntoView(); await w(300); return 1"); await shot('08-notif-settings');
    check(await N("const e=document.querySelector('[data-nset=\"quiet.from\"]'); e.value='23:30'; e.dispatchEvent(new Event('change',{bubbles:true})); await w(800); const r=await window.api.notifGet(); return r.settings.quiet.from==='23:30'"), 'a setting is saved and validated by the main process');
    check(await N("const r=await window.api.notifSet({quiet:{from:'99:99'}}); const g=await window.api.notifGet(); return g.settings.quiet.from==='22:00'"), 'invalid values fall back to the default');
    check(await N("const e=document.querySelector('[data-nset=\"types.bill_pre.on\"]'); e.checked=false; e.dispatchEvent(new Event('change',{bubbles:true})); await w(800); const r=await window.api.notifGet(); return r.settings.types.bill_pre.on===false"), 'a type can be switched off');
    check(await N("document.querySelector('[data-act=n-reset]').click(); await w(300); document.querySelector('.modal form').requestSubmit(); await w(800); const r=await window.api.notifGet(); return !r.settings.types.bill_pre && r.settings.quiet.from==='22:00'"), 'reset to defaults');
    // RTL + dark look of the centre and of the settings card
    await N("const sel=document.querySelector('[data-setting=lang]'); sel.value='ar'; sel.dispatchEvent(new Event('change',{bubbles:true})); await w(800); document.documentElement.dataset.theme='dark'; document.querySelector('.nset').scrollIntoView(); await w(300); return 1"); await shot('09-notif-settings-ar-dark');
    check(await N("document.querySelector('#bell-btn').click(); await w(500); const ok=document.documentElement.dir==='rtl' && !document.querySelector('#bell-panel').hidden && /[\\u0600-\\u06FF]/.test(document.querySelector('.np-head').textContent); return ok"), 'notification centre in Arabic (right-to-left)');
    await shot('10-notif-panel-ar-dark');
    await N("document.querySelector('#bell-btn').click(); await w(200); const sel=document.querySelector('[data-setting=lang]'); sel.value='en'; sel.dispatchEvent(new Event('change',{bubbles:true})); await w(800); document.documentElement.dataset.theme='light'; return 1");
    check(await N("const r=await window.api.notifTestEmail(); return r.ok===false && r.error.code==='EMAIL_OFF'"), 'test e-mail is refused while e-mail alerts are off');
    check(await N("const r=await window.api.notifDnd('1h'); const g=await window.api.notifGet(); const ok=g.quiet===true; await window.api.notifDnd('off'); return r.ok && ok"), 'Do Not Disturb works');
    for (const v of ['transactions', 'accounts', 'budget', 'goals', 'debts', 'reports', 'settings']) {
      check(await run(`document.querySelector('[data-view=${v}]').click(); await new Promise(r=>setTimeout(r,150)); return document.querySelector('#view h1') && document.querySelector('#view h1').textContent.length>0`), 'page ' + v);
      await shot('02-' + v);
    }
    await run(`document.querySelector('.seccard').scrollIntoView(); await new Promise(r=>setTimeout(r,200));`); await shot('02-settings-security');
    // quick add through the real UI (Ctrl+N shortcut path)
    check(await run(`
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'n',ctrlKey:true,bubbles:true}));
      await new Promise(r=>setTimeout(r,100));
      const f=document.querySelector('.modal form'); if(!f) return false;
      const before=App.S.data.transactions.length;
      f.elements.amount.value='123.45'; f.elements.note.value='<b>smoke</b>';
      f.requestSubmit(); await new Promise(r=>setTimeout(r,200));
      return App.S.data.transactions.length===before+1 && !document.querySelector('.modal');`), 'Ctrl+N opens form and saves a transaction');
    check(await run(`document.querySelector('[data-view=transactions]').click(); const s=document.querySelector('#tx-search'); s.value='smoke'; s.dispatchEvent(new Event('input',{bubbles:true}));
      await new Promise(r=>setTimeout(r,100)); const rows=document.querySelectorAll('#tx-list tbody tr'); return rows.length===1 && rows[0].innerHTML.includes('&lt;b&gt;smoke') && !rows[0].querySelector('b');`), 'search works and user text is HTML-escaped');
    await shot('03-search');
    // budget alert path: huge food expense must produce a toast
    check(await run(`
      document.querySelector('[data-act=add-tx]').click(); await new Promise(r=>setTimeout(r,100));
      const f=document.querySelector('.modal form'); f.elements.amount.value='99999'; f.elements.categoryId.value='c_food'; f.requestSubmit();
      await new Promise(r=>setTimeout(r,200)); return !!document.querySelector('.toast.danger');`), 'budget exceeded toast');
    // recurring checkbox
    check(await run(`
      const n=App.S.data.recurring.length; document.querySelector('[data-act=add-tx]').click(); await new Promise(r=>setTimeout(r,100));
      const f=document.querySelector('.modal form'); f.elements.amount.value='50'; f.elements.repeat.checked=true; f.requestSubmit(); await new Promise(r=>setTimeout(r,200));
      return App.S.data.recurring.length===n+1;`), 'repeat-every-month creates a recurring item');
    // transfer
    check(await run(`
      document.querySelector('[data-view=accounts]').click(); document.querySelector('[data-act=transfer]').click(); await new Promise(r=>setTimeout(r,100));
      const f=document.querySelector('.modal form'); const b0=Core.accountBalance(App.S.data,f.elements.from.value);
      f.elements.amount.value='10'; f.requestSubmit(); await new Promise(r=>setTimeout(r,200));
      return Core.accountBalance(App.S.data,f.elements.from.value)===Core.round2(b0-10);`), 'transfer moves money');
    // languages & theme
    for (const [lang, theme] of [['fr', 'light'], ['ar', 'light'], ['ar', 'dark'], ['en', 'dark']]) {
      check(await run(`const s=App.S.data.settings; s.lang='${lang}'; s.theme='${theme}'; document.querySelector('[data-view=settings]').click();
        const sel=document.querySelector('[data-setting=lang]'); sel.value='${lang}'; sel.dispatchEvent(new Event('change',{bubbles:true}));
        const th=document.querySelector('[data-setting=theme]'); th.value='${theme}'; th.dispatchEvent(new Event('change',{bubbles:true}));
        await new Promise(r=>setTimeout(r,150)); return document.documentElement.dir===('${lang}'==='ar'?'rtl':'ltr') && document.documentElement.dataset.theme==='${theme}';`), `language ${lang}/${theme}`);
      for (const v of ['dashboard', 'budget', 'reports']) { await run(`document.querySelector('[data-view=${v}]').click(); await new Promise(r=>setTimeout(r,150));`); await shot(`04-${lang}-${theme}-${v}`); }
    }
    // open every modal once to catch template errors
    check(await run(`
      let ok=true; const acts=['add-account','add-goal','add-debt','edit-salary','add-rec','add-cat','import-csv-skip'];
      for (const a of acts.filter(x=>!x.endsWith('skip'))) { document.querySelector('[data-view=${'settings'}]').click(); App.S.view='settings';
        const el=document.querySelector('[data-act='+a+']'); if(!el){ continue; } el.click(); await new Promise(r=>setTimeout(r,80));
        if(!document.querySelector('.modal')) ok=false; document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); await new Promise(r=>setTimeout(r,30)); }
      return ok;`), 'settings modals open and close');
    // exports / backup (dialogs stubbed above)
    const wait = (ms) => `await new Promise(r=>setTimeout(r,${ms}));`;
    const ack = `${wait(250)} document.querySelector('.modal form').requestSubmit(); `;   // confirm the "this file is not encrypted" warning
    await run(`document.querySelector('[data-view=reports]').click(); ${wait(150)}
      document.querySelector('[data-act=export-report-pdf]').click(); ${ack} ${wait(2000)}
      document.querySelector('[data-act=export-report-csv]').click(); ${ack} ${wait(500)}
      document.querySelector('[data-view=transactions]').click(); ${wait(150)}
      document.querySelector('[data-act=export-csv]').click(); ${ack} ${wait(500)}
      document.querySelector('[data-view=settings]').click(); ${wait(150)}
      document.querySelector('[data-act=backup]').click(); ${wait(1200)}`);   // backups are always encrypted: no warning step
    const outs = fs.readdirSync(outDir);
    const pdf = outs.find((f) => f.endsWith('.pdf')), csv = outs.find((f) => f.includes('report') && f.endsWith('.csv')), bak = outs.find((f) => f.includes('backup'));
    check(pdf && fs.readFileSync(path.join(outDir, pdf)).slice(0, 4).toString() === '%PDF' && fs.statSync(path.join(outDir, pdf)).size > 3000, 'PDF export produces a real PDF');
    check(csv && fs.readFileSync(path.join(outDir, csv), 'utf8').startsWith('\uFEFF'), 'report CSV export (UTF-8 BOM for Excel)');
    check(outs.some((f) => f.includes('transactions') && f.endsWith('.csv')), 'transactions CSV export');
    check(bak && fs.statSync(path.join(outDir, bak)).size > 1000 && !fs.readFileSync(path.join(outDir, bak), 'utf8').includes('transactions') && !!JSON.parse(fs.readFileSync(path.join(outDir, bak), 'utf8')).enc, 'backup file written and encrypted');
    // CSV import: semicolons, DD/MM/YYYY, decimal comma, one bad row
    const csvIn = path.join(outDir, 'bank.csv');
    fs.writeFileSync(csvIn, 'Date;Libell\u00e9;Montant\n05/12/2026;Caf\u00e9 Atlas;-32,50\n06/12/2026;Virement client;1500\nnot a date;x;y\n');
    nextOpen = csvIn;
    check(await run(`const n=App.S.data.transactions.length; document.querySelector('[data-act=im-open]').click(); ${wait(400)}
      document.querySelector('[data-im=file]').click(); ${wait(700)}
      for (let i=0;i<3;i++){ const nx=document.querySelector('[data-im=next]'); if(!nx||nx.disabled) return 'stuck'+i; nx.click(); ${wait(250)} }
      const go=document.querySelector('[data-im=go]'); if(!go) return false; go.click(); ${wait(500)}
      return App.S.data.transactions.length===n+2 && App.S.data.transactions.some(t=>t.note==='Caf\u00e9 Atlas'&&t.amount===32.5&&t.type==='expense');`), 'CSV import (wizard)');
    // restore from the backup written above (must drop the imported rows)
    nextOpen = path.join(outDir, bak);
    check(await run(`document.querySelector('[data-view=settings]').click(); document.querySelector('[data-act=restore]').click(); ${wait(900)}
      document.querySelector('[data-lvfound=file]').click(); ${wait(700)}
      const sf=document.querySelector('.modal input[type=password]'); sf.value='smoke test passphrase 2026'; sf.dispatchEvent(new Event('input',{bubbles:true})); document.querySelector('.modal form').requestSubmit(); ${wait(2500)}
      document.querySelector('.modal form').requestSubmit(); ${wait(1500)}
      return !App.S.data.transactions.some(t=>t.note==='Caf\u00e9 Atlas') && App.S.data.transactions.length>100;`), 'restore from backup');
    // ---- Section 1: Electron hardening, verified in the running app ----
    const before = errors.length;
    check(await run(`return typeof require==='undefined' && typeof process==='undefined' && typeof module==='undefined' && !window.ipcRenderer`), 'renderer has no Node / require / ipcRenderer');
    check(await run(`return Object.keys(window.api).every(k=>typeof window.api[k]==='function') && !('send' in window.api) && !('invoke' in window.api)`), 'preload exposes only named functions (no generic channel)');
    check(await run(`try{ await fetch('https://example.com'); return false; }catch(e){ return true; }`), 'network request (fetch) is blocked');
    check(await run(`return window.open('https://example.com')===null`), 'window.open is denied');
    check(await run(`const d=document.createElement('div'); d.setAttribute('style','width:77px;position:fixed'); d.textContent='x'; document.body.appendChild(d); await new Promise(r=>setTimeout(r,50)); const w=getComputedStyle(d).width; d.remove(); return w!=='77px';`), 'CSP blocks inline style attributes');
    check(await run(`window.__x=0; const sc=document.createElement('script'); sc.textContent='window.__x=1'; document.body.appendChild(sc); await new Promise(r=>setTimeout(r,50)); sc.remove(); return window.__x===0;`), 'CSP blocks inline scripts');
    check(await run(`const d=document.createElement('div'); d.dataset.c='red;background:url(x)'; d.dataset.w='999'; document.body.appendChild(d); await new Promise(r=>setTimeout(r,50)); const ok=d.style.getPropertyValue('--c')==='#64748b' && d.style.width==='100%'; d.remove(); return ok;`), 'dynamic styles are validated (CSS injection rejected)');
    check(await run(`return !!document.querySelector('meta[http-equiv="Content-Security-Policy"]') && document.querySelector('meta[http-equiv="Content-Security-Policy"]').content.includes("connect-src 'none'") && !document.querySelector('meta[http-equiv="Content-Security-Policy"]').content.includes('unsafe-inline')`), 'CSP meta tag present');
    check(await run(`return document.querySelectorAll('[style]').length>=0 && ![...document.querySelectorAll('*')].some(n=>n.hasAttribute('onclick')||n.hasAttribute('onload'))`), 'no inline event handlers');
    const sec = BrowserWindow.getAllWindows()[0].webContents;
    check((sec.getLastWebPreferences().devTools === false) === require('electron').app.isPackaged, 'devTools enabled only in development');
    const wp = sec.getLastWebPreferences();
    check(wp.contextIsolation && !wp.nodeIntegration && wp.sandbox && wp.webSecurity && !wp.allowRunningInsecureContent && !wp.webviewTag, 'window webPreferences hardened');
    const nav = { stopped: false, preventDefault() { this.stopped = true; } };
    sec.emit('will-navigate', nav, 'https://evil.example/');
    check(nav.stopped, 'navigation to a remote URL is blocked');
    const own = { stopped: false, preventDefault() { this.stopped = true; } };
    sec.emit('will-navigate', own, require('url').pathToFileURL(require('path').join(__dirname, '..', 'src', 'renderer', 'index.html')).href);
    check(!own.stopped, 'navigation to the app\'s own page is allowed');
    errors.length = before;   // the CSP violations above were expected; discard them
    // old insecure API is gone; new one answers {ok}
    check(await run(`return !('hashPin' in window.api) && !('load' in window.api) && (await window.api.getAuthStatus()).ok`), 'old renderer API removed');
    check(await run(`const r=await window.api.saveData({transactions:'x'}); return r.ok===false && r.error.code==='INVALID_INPUT'`), 'main rejects invalid data');
    // privacy mode
    check(await run(`document.querySelector('[data-view=dashboard]').click(); document.querySelector('#eye-btn').click(); await new Promise(r=>setTimeout(r,100));
      const hidden=document.querySelector('#view').textContent.includes('••••') && !/\\d{3,}[.,]\\d{2}\\s?(MAD|DH)/.test(document.querySelector('.stat-value').textContent);
      document.querySelector('#eye-btn').click(); await new Promise(r=>setTimeout(r,100)); return hidden && !document.querySelector('#view').textContent.includes('••••');`), 'hide-amounts toggle masks and restores amounts');
    // login screen through the real UI (the password was set in the wizard)
    check(await run(`const r=await window.api.lock(); await new Promise(r=>setTimeout(r,500));
      return r.ok && document.body.classList.contains('locked') && App.S.data===null && document.querySelector('#view').children.length===0 && !document.querySelector('#lock').hidden && !!document.querySelector('#l-pw');`), 'locking wipes data + view from the page and shows the login screen');
    await shot('05-login');
    check(await run(`const t=document.querySelector('#lock').textContent; return t.includes('Smoke User');`), 'login screen says "Welcome back, <name>"');
    check(await run(`const i=document.querySelector('#l-pw'); i.value='wrong password here'; document.querySelector('#lock form').requestSubmit(); await new Promise(r=>setTimeout(r,2500));
      return document.querySelector('#l-err').textContent.length>0 && App.S.data===null;`), 'wrong password keeps the app locked');
    check(await run(`const i=document.querySelector('#l-pw'); i.value='smoke test passphrase 2026'; document.querySelector('#lock form').requestSubmit(); await new Promise(r=>setTimeout(r,5000));
      return !document.body.classList.contains('locked') && App.S.data && App.S.data.transactions.length>100 && document.querySelector('#lock').hidden;`), 'correct password unlocks and reloads the data');
    check(await run(`document.querySelector('[data-view=settings]').click(); await new Promise(r=>setTimeout(r,500)); const c=document.querySelector('.seccard'); return !!c && c.textContent.length>200 && !!c.querySelector('.score, .checks');`), 'Security page renders (score + checklist)');
    await run(`document.querySelector('.seccard').scrollIntoView(); await new Promise(r=>setTimeout(r,200));`); await shot('05-security-card');
    // persistence
    await sleep(500);
    const ud = app.getPath('userData'), raw = fs.readFileSync(path.join(ud, 'mymoney-data.json'), 'utf8');
    check(JSON.parse(raw).enc && !raw.includes('transactions') && !raw.includes('smoke') && fs.existsSync(path.join(ud, 'mymoney-account.json')), 'data persisted to disk, encrypted, with an account file');
    check(await run(`return (await window.api.getData()).data.transactions.some(t=>t.note==='<b>smoke</b>')`), 'saved data reads back after the restore round trip');
    check(errors.length === 0, 'no console errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
  } catch (e) { fail(e.stack || e); return; }
  console.log('SMOKE OK');
  app.exit(0);
});
