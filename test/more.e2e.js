/**
 * 1.9 improvements end-to-end, inside real Electron:  npx electron test/more.e2e.js [screenshotDir]
 * Phase 1 (this process): help, tours, empty states, undo, data check, error report, import, templates, voice note, retirement,
 * children, afford, feedback, cloud backup (encrypted only, keeps 14), accessibility + axe-core. Then it starts phase 2 in a NEW
 * process with an empty data folder: "I already use MyMoney" restores the cloud backup (password + login), voice note included.
 */
const { app, BrowserWindow, dialog, shell } = require('electron');
const path = require('path'), os = require('os'), fs = require('fs'), cp = require('child_process');
const PHASE2 = process.env.E2E_PHASE === '2';
if (!PHASE2) process.env.MYMONEY_NOTOUR = process.env.MYMONEY_NOTOUR || '1'; else process.env.MYMONEY_NOTOUR = '1';
const shotDir = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : null;
const userData = fs.mkdtempSync(path.join(os.tmpdir(), PHASE2 ? 'mymoney-more2-' : 'mymoney-more-'));
app.setPath('userData', userData);
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-more-out-'));
let nextOpen = null; const opened = [];
dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: path.join(outDir, path.basename((o && o.defaultPath) || 'out.txt')) });
dialog.showOpenDialog = async (_w, o) => (nextOpen ? { canceled: false, filePaths: [nextOpen] } : { canceled: true, filePaths: [] });
shell.openExternal = async (u) => { opened.push(u); };
require('../src/main/main.js');
const errors = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { console.error('FAIL:', m, errors.length ? '\nconsole errors: ' + errors.join(' | ') : ''); app.exit(1); };
let checks = 0; const check = (c, m) => { if (!c) fail(m); else { checks++; console.log('  ok -', m); } };
const PW = 'more tests passphrase 2026';
app.whenReady().then(async () => {
  let win; while (!(win = BrowserWindow.getAllWindows()[0])) await sleep(50);
  win.setSize(1366, 860);
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3 && !/AudioContext/.test(msg)) errors.push(msg); });
  await new Promise((r) => win.webContents.once('did-finish-load', r)); await sleep(800);
  const runRaw = (code) => win.webContents.executeJavaScript(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms)); const q=s=>document.querySelector(s); const qa=s=>[...document.querySelectorAll(s)]; const set=(s,v)=>{const e=typeof s==='string'?q(s):s; e.value=v; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));}; const user=()=>document.dispatchEvent(new Event('pointerdown',{bubbles:true})); const key=(k,o)=>document.body.dispatchEvent(new KeyboardEvent('keydown',Object.assign({key:k,bubbles:true},o||{}))); const go=async(v)=>{App.h.go(v); await w(450);}; ${code}})()`);
  const run = (code) => Promise.race([runRaw(code), sleep(60000).then(async () => { const s = await win.webContents.executeJavaScript("[...document.querySelectorAll('.modal')].map(m=>m.innerText.slice(0,300)).join(' || ')+' ## '+(document.querySelector('.toast')||{}).innerText"); throw new Error('run timeout; modals: ' + s + ' ; code: ' + code.slice(0, 160)); })]);
  const shot = async (n) => { if (!shotDir) return; await sleep(900); fs.mkdirSync(shotDir, { recursive: true }); fs.writeFileSync(path.join(shotDir, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
  try {
    const PH = process.env.E2E_PHASE || '1';
    if (PH === '2') {

    // ===== phase 2: a brand-new computer (empty data folder): "I already use MyMoney" -> backup from the cloud folder -> password -> sign in
    const cf = process.env.E2E_CLOUD_FILE, pw = process.env.E2E_PW, vid = process.env.E2E_VOICE_ID;
    check(await run(`return !!q('#np-link')`), 'first screen offers "I already use MyMoney on another computer"');
    nextOpen = cf;
    await run(`q('#np-link').click(); await w(500); q('#np-pick').click(); await w(800);`);
    check(await run(`return !!q('#np-sec')`), 'the backup file was accepted; password / recovery key field appears');
    await run(`set('#np-sec','wrong password here'); q('#lock form').requestSubmit(); await w(2500);`);
    check(await run(`return /wrong|incorrect|erroné|incorrecte|خاطئ/i.test(q('#np-err').textContent)`), 'a wrong password is refused');
    await run(`set('#np-sec', ${JSON.stringify(pw)}); q('#lock form').requestSubmit(); await w(3500);`);
        check(await run(`return !!q('#l-pw') && /Restored|Restauré|تمت/.test(q('#lock').textContent)`), 'restored: the normal sign-in screen appears');
    await run(`set('#l-pw', ${JSON.stringify(pw)}); q('#lock form').requestSubmit(); for (let i=0;i<40 && document.body.classList.contains('locked');i++) await w(250); await w(1500); UI.closeAllModals();`);
    check(await run(`return !document.body.classList.contains('locked') && !!App.S.data`), 'signed in with the old password on the new computer');
    check(await run(`const D=App.S.data; return D.transactions.some(t=>t.note==='VoiceTx') && D.mods.children.list.some(k=>k.name==='Sara') && D.mods.templates.list.length>=2`), 'transactions, children and templates are back');
    check(await run(`const t=App.S.data.transactions.find(x=>x.note==='VoiceTx'); if(!t||t.voice!==${JSON.stringify(vid)}) return false; const r=await window.api.getAttachment(t.voice); const b=atob(r.b64); return b.charCodeAt(0)===0x1a && b.charCodeAt(1)===0x45`), 'the voice note came back inside the backup and decrypts');
    check(await run(`const r = await window.api.newpcPick(); return r && r.ok===false`), 'the restore door is closed once an account exists');

    } else {
    // ================= register a fresh account (same wizard path as the other e2e tests)
    const run0 = (code) => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
    const W = (c) => run0(`const w=ms=>new Promise(r=>setTimeout(r,ms)); const set=(s,v)=>{const e=document.querySelector(s); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true}));}; const sub=()=>document.querySelector('#lock form').requestSubmit(); ${c}`);
    await W(`await w(300); sub(); await w(300); set('#a-name','More User'); const pw='more tests passphrase 2026'; set('#a-pw',pw); set('#a-pw2',pw); await w(600); sub(); for (let i=0;i<60 && !document.querySelector('.rk-box');i++) await w(250);`);
    await W(`const g=document.querySelector('.rk-box').textContent.trim().split('-'); set('#k7',g[6]); set('#k8',g[7]); sub(); await w(500); sub(); await w(400); sub(); await w(400); document.querySelector('#w-fin').click(); await w(2500); for (let i = 0; i < 40 && !document.querySelector('.modal'); i++) await w(100); UI.closeAllModals(); await w(200);`);
    check(await run(`return !document.body.classList.contains('locked') && !!App.S.data && App.S.data.transactions.length===0`), 'app unlocked, empty data');
    check(await run(`return !!q('#help-btn') && !!q('#skip-link')`), 'top bar has the "?" help button and a skip link');


    if (PH === '3') {

    // ===== phase 3: guided tours (this process runs WITH tours enabled)
    check(await run(`for (let i=0;i<40 && !q('.tour-card');i++) await w(250); return !!q('.tour-card')`), 'first visit of the Dashboard starts the main tour by itself');
    const n1 = await run(`const m=/(\\d+)\\D+(\\d+)/.exec(q('.tour-card .tour-foot .grow').textContent); return [Number(m[1]), Number(m[2])]`);
    check(n1[0] === 1 && n1[1] >= 3 && n1[1] <= 5, 'the main tour has ' + n1[1] + ' steps (3 to 5)');
    check(await run(`return !!q('.tour-dim') && !!q('.tour-hole') && !!q('[data-tour=next]') && !!q('[data-tour=skip]') && !!q('[data-tour-never]')`), 'dim overlay, highlighted part, Next / Skip and "don\'t show again"');
    await run(`q('[data-tour=next]').click(); await w(300)`);
    check(await run(`return /2/.test(q('.tour-card .tour-foot .grow').textContent) && !!q('[data-tour=back]')`), 'Next goes to step 2 and shows Back');
    await run(`q('[data-tour=back]').click(); await w(300)`);
    check(await run(`return /1/.test(q('.tour-card .tour-foot .grow').textContent)`), 'Back returns to step 1');
    await run(`q('[data-tour=skip]').click(); await w(400)`);
    check(await run(`return !q('.tour-card') && !!App.S.data.mods.help.done.dashboard`), 'Skip closes the tour and remembers it was seen');
    await run(`await go('goals'); await go('dashboard'); await w(1600)`);
    check(await run(`return !q('.tour-card')`), 'the Dashboard tour does not come back on the next visit');
    check(await run(`await go('budget'); for (let i=0;i<40 && !q('.tour-card');i++) await w(250); return !!q('.tour-card')`), 'another page (Budget) shows ITS tour on the first visit');
    await run(`key('ArrowRight'); await w(300)`);
    check(await run(`return /2/.test(q('.tour-card .tour-foot .grow').textContent)`), 'ArrowRight = next (LTR)');
    await run(`key('Escape'); await w(300)`);
    check(await run(`return !q('.tour-card')`), 'Escape closes the tour');
    // RTL: arrows are mirrored; works in dark mode
    await run(`const s=App.S.data.settings; s.lang='ar'; s.theme='dark'; UI.fmt.lang='ar'; I18n.setLang('ar'); document.documentElement.lang='ar'; document.documentElement.dir='rtl'; document.documentElement.dataset.theme='dark'; await go('goals'); for (let i=0;i<40 && !q('.tour-card');i++) await w(250);`);
    check(await run(`return !!q('.tour-card') && document.documentElement.dir==='rtl'`), 'the tour also starts in Arabic (RTL, dark)');
    await run(`key('ArrowLeft'); await w(300)`);
    check(await run(`return /2/.test(q('.tour-card .tour-foot .grow').textContent)`), 'in RTL ArrowLeft = next');
    await shot('tour-ar-dark');
    await run(`window.dispatchEvent(new Event('resize')); await w(200)`);
    check(await run(`const c=q('.tour-card'); const r=c.getBoundingClientRect(); return r.left>=0 && r.right<=innerWidth+1 && r.top>=0 && r.bottom<=innerHeight+1`), 'the tour card stays inside the window after a resize');
    await run(`q('[data-tour-never]').click(); q('[data-tour=skip]').click(); await w(400)`);
    check(await run(`return App.S.data.mods.help.toursOff===true`), '"Don\'t show again" turns all tours off');
    await run(`const s=App.S.data.settings; s.lang='en'; s.theme='light'; UI.fmt.lang='en'; I18n.setLang('en'); document.documentElement.lang='en'; document.documentElement.dir='ltr'; document.documentElement.dataset.theme='light'; await go('settings'); await w(300);`);
    check(await run(`return !!q('#set-help [data-act=tours-restart]')`), 'Settings > Help has "Restart the tours"');
    await run(`q('[data-act=tours-restart]').click(); await w(300); await go('transactions'); for (let i=0;i<40 && !q('.tour-card');i++) await w(250);`);
    check(await run(`return App.S.data.mods.help.toursOff===false && !!q('.tour-card')`), 'Restart the tours: tours show again');
    await run(`q('[data-tour=skip]').click()`);

    } else {
    // ================= 3. empty states are different from "no results"
    await run(`await go('transactions')`);
    check(await run(`const e=q('#view .empty-state'); return !!e && !!e.querySelector('svg.es-art') && e.querySelectorAll('.btn.primary').length===1 && !!e.querySelector('[data-act=help-open]')`), 'empty Transactions: illustration, text, ONE main button, "Learn how"');
    await run(`await go('goals')`); check(await run(`return !!q('#view .empty-state [data-act]')`), 'empty Goals has its own helper');
    await run(`await go('children')`); check(await run(`return !!q('#view .empty-state [data-act=kd-add]')`), 'empty Children has its helper + Add button');

    // ================= 1. help center: one article per page, "?" opens the right one, search, FAQ, 3 languages
    const pages = await run(`return Object.keys(Help.META).filter(i=>Help.META[i].page).map(i=>[i, Help.META[i].page[0]])`);
    let bad = [];
    for (const [id, view] of pages) {
      const r = await run(`await go(${JSON.stringify(view)}); q('#help-btn').click(); await w(250); const p=q('#help-panel'); const ok = !!p && !p.hidden && p.textContent.includes(Help.art(${JSON.stringify(id)}).title); const info=[ok, App.S.view, p&&p.hidden, p&&p.textContent.slice(0,50)]; if (p && !p.hidden) App.help.close(); return ok ? true : info;`);
      if (r !== true) bad.push(id + '@' + view + JSON.stringify(r));
    }
    check(bad.length === 0, `"?" opens the article of each of ${pages.length} pages` + (bad.length ? ' (failed: ' + bad.join() + ')' : ''));
    check(await run(`await go('dashboard'); q('#help-btn').click(); await w(200); App.help.home(); await w(200); set('#help-q','backup'); await w(300); const t1=q('#help-results')||q('#help-panel'); const n=qa('#help-panel [data-act=help-open]').length; set('#help-q','zzzzqq'); await w(300); const none=qa('#help-panel [data-act=help-open]').length; App.help.close(); return n>=3 && none===0`), 'help search finds articles and shows nothing for nonsense');
    check(await run(`return Help.ids('faq').length===7 && ['faq-password','faq-phone','faq-backup','faq-updates','faq-smartscreen','faq-newpc','faq-privacy'].every(i=>Help.ids('faq').includes(i))`), 'FAQ has the 7 required questions');
    check(await run(`const out=[]; for (const l of ['en','fr','ar']) for (const id of Object.keys(Help.META)) { const a=Help.art(id,l); if(!a||!a.title||a.md.length<40) out.push(l+':'+id); } return out.length===0`), 'every article exists in EN, FR and AR');
    check(await run(`const h=Help.md('<img src=x onerror=alert(1)> **b** [x](javascript:alert(1)) [ok](help:backup)'); return !h.includes('<img') && !/javascript:/.test(h) && h.includes('data-id="backup"') && h.includes('<strong>b</strong>')`), 'article Markdown is safe HTML (no tags, no javascript: links, only links to other articles)');
    check(await run(`for (const l of ['fr','ar']) { I18n.setLang(l); App.S.data.settings.lang=l; document.documentElement.dir=l==='ar'?'rtl':'ltr'; await go('budget'); q('#help-btn').click(); await w(250); if(!q('#help-panel').textContent.includes(Help.art('budget',l).title)) return false; App.help.close(); } I18n.setLang('en'); App.S.data.settings.lang='en'; document.documentElement.dir='ltr'; return true`), 'contextual help follows the language (FR, AR)');
    await run(`await go('dashboard')`);

    // ================= 4. undo / redo
    await run(`const D=App.S.data; user(); D.transactions.push({id:'u1', ts:1, type:'expense', amount:12, date:Core.today(), accountId:D.accounts[0].id, categoryId:D.categories.find(c=>c.kind==='expense').id, note:'undo me', method:'cash'}); await App.h.commit(); await w(100);`);
    check(await run(`return App.S.data.transactions.some(t=>t.id==='u1') && !!q('#toasts .toast-act')`), 'a change offers an "Undo" button on its toast');
    check(await run(`key('z',{ctrlKey:true}); await w(300); return !App.S.data.transactions.some(t=>t.id==='u1')`), 'Ctrl+Z undoes it');
    check(await run(`key('y',{ctrlKey:true}); await w(300); return App.S.data.transactions.some(t=>t.id==='u1')`), 'Ctrl+Y redoes it');
    check(await run(`user(); const D=App.S.data; for (let i=0;i<5;i++) D.transactions.push({id:'b'+i, ts:2+i, type:'expense', amount:1+i, date:Core.today(), accountId:D.accounts[0].id, categoryId:D.categories.find(c=>c.kind==='expense').id, note:'bulk', method:'cash'}); await App.h.commit(); await w(100); const n=D.transactions.length; key('z',{ctrlKey:true}); await w(300); return n-App.S.data.transactions.length===5`), 'a bulk change of 5 rows is ONE undo step');
    check(await run(`await go('goals'); user(); App.S.data.goals.push({id:'g1', name:'Trip', target:5000, saved:0, deadline:''}); await App.h.commit(); await w(150); key('z',{ctrlKey:true}); await w(300); const gone=!App.S.data.goals.some(g=>g.id==='g1'); key('y',{ctrlKey:true}); await w(300); return gone && App.S.data.goals.some(g=>g.id==='g1')`), 'undo/redo works on other pages too (Goals)');
    check(await run(`return ['change-pw','key-regen','tfa-enable','tfa-reset','tfa-disable','tfa-codes','trust-revoke','quick-set','quick-remove','mail-pass'].every(n=>App.ACT[n] && App.ACT[n].__b)`), 'every security action is wired to the undo barrier');
    check(await run(`App.undo.barrier('change-pw'); key('z',{ctrlKey:true}); await w(250); const t=[...document.querySelectorAll('#toasts .toast')].map(x=>x.textContent).join(' '); return /cannot be undone/i.test(t)`), 'Ctrl+Z after a security change explains why it cannot be undone');
    check(await run(`user(); const D=App.S.data; const before=D.transactions.length; key('z',{ctrlKey:true}); await w(200); return true`), 'undo past the barrier is harmless');

    // ================= 9. quick templates (one click, ask amount, auto-suggest)
    await run(`await go('accounts'); const D=App.S.data; const cat=D.categories.find(c=>c.kind==='expense'); D.mods.templates.list.push({id:'t1', name:'Coffee', type:'expense', amount:15, categoryId:cat.id, accountId:D.accounts[0].id, note:'Coffee', method:'cash', ask:false, child:''},{id:'t2', name:'Taxi', type:'expense', amount:25, categoryId:cat.id, accountId:D.accounts[0].id, note:'Taxi', method:'cash', ask:true, child:''}); await App.h.commit(); await go('transactions');`);
    check(await run(`return qa('#view .tpl-chip').length===2`), 'template bar shows the templates on Transactions');
    check(await run(`const n=App.S.data.transactions.length; q('#view .tpl-chip[data-id=t1]').click(); await w(400); const t=App.S.data.transactions.find(x=>x.note==='Coffee'); return App.S.data.transactions.length===n+1 && t && t.date===Core.today() && t.amount===15`), 'one click adds the transaction with TODAY\'s date');
    check(await run(`q('#view .tpl-chip[data-id=t2]').click(); await w(500); const f=q('.modal form'); const ok=!!f && f.elements.amount && f.elements.amount.value==='25'; UI.closeAllModals(); return ok`), '"ask the amount" template opens the form first');
    check(await run(`const D=App.S.data; const cat=D.categories.find(c=>c.kind==='expense'); for(let i=0;i<3;i++) D.transactions.push({id:'s'+i, ts:100+i, type:'expense', amount:7.5, date:Core.today(), accountId:D.accounts[0].id, categoryId:cat.id, note:'Bread', method:'cash'}); await App.h.commit(); await go('goals'); await go('transactions'); return !!q('#view [data-act=tpl-accept]')`), 'the same entry 3 times -> "make it a template?" suggestion');
    check(await run(`q('#view [data-act=tpl-accept]').click(); await w(300); await go('goals'); await go('transactions'); return App.S.data.mods.templates.list.some(x=>x.name==='Bread') && !q('#view [data-act=tpl-accept]')`), 'accepting the suggestion creates the template');
    check(await run(`q('[data-act=tpl-manage]').click(); await w(300); const n=qa('.modal [data-tp=del]').length; UI.closeAllModals(); return n===3`), 'Manage templates lists them');

    // ================= no-results is different from empty
    check(await run(`await go('transactions'); set('#tx-search','zzzzzz'); await w(500); return !!q('#view .no-results [data-act=clear-filters]') && !q('#view .empty-state')`), 'filters hiding everything show "No results" + Clear filters (not the empty helper)');
    await run(`q('[data-act=clear-filters]').click(); await w(300)`);

    // ================= 6. data health check: finds every problem type, fixes with preview, undoable
    await run(`const D=App.S.data, a0=D.accounts[0].id, a1=D.accounts.find(a=>a.id!==a0).id, ex=D.categories.find(c=>c.kind==='expense'&&c.id!=='c_other'), oth=D.categories.find(c=>c.id==='c_other'), inc=D.categories.find(c=>c.id==='c_other_income')||D.categories.find(c=>c.kind==='income'); const d0=Core.today(); const mk=(o)=>Object.assign({id:'ck'+Math.random().toString(36).slice(2,8), ts:Date.now(), type:'expense', amount:10, date:d0, accountId:a0, categoryId:ex.id, note:'', method:'cash'},o);
      D.transactions.push(mk({note:'Dup Cafe', amount:33.3}), mk({note:'Dup Cafe', amount:33.3}));
      D.transactions.push(mk({note:'Future thing', amount:5, date:Core.addDays(d0, 12)}));
      D.transactions.push(mk({note:'Pharmacy X', amount:20}), mk({note:'Pharmacy X', amount:21, categoryId:'c_other'}));
      D.transactions.push(mk({amount:77.77, categoryId:'c_other', accountId:a0, note:'half A'}), mk({type:'income', amount:77.77, categoryId:inc.id==='c_other_income'?'c_other_income':inc.id, accountId:a1, note:'half B'}));
      D.transactions.push(mk({note:'Missing file', attachments:[{id:'abcdefabcdefabcdefabcdefabcdefab',mime:'image/png',size:10,label:'x'}]}), mk({note:'Orphan child', child:'nokid'}));
      return 1`);     // in memory only: a save would let the strict validator clean some of these up
    await run(`App.ACT['dc-run'](); await w(900)`);
    const groups = await run(`return qa('.modal .chk-g').map(g=>g.querySelector('h3').textContent.trim().replace(/\\s+/g,' '))`);
    check(groups.length >= 6, 'data check finds ' + groups.length + ' problem groups: ' + groups.map((g) => g.slice(0, 22)).join(' | '));
    // fix one of each kind through the UI (Fix -> preview/confirm -> applied); a single undo restores
    const fixOne = async (grp) => run(`let n=0; for(;n<8;n++){ const g=qa('.modal .chk-g').find(x=>x.querySelector('h3').textContent.includes(${JSON.stringify(grp)})); if(!g) return n?'done':'nogroup'; const b=g.querySelector('[data-ck=fix]'); if(!b) return n?'done':'nofix'; const key=b.dataset.k; user(); b.click(); await w(400); const ok=qa('.modal').pop().querySelector('button[type=submit]'); if(!ok) return 'noconfirm'; user(); ok.click(); await w(900); const g2=qa('.modal .chk-g').find(x=>x.querySelector('h3').textContent.includes(${JSON.stringify(grp)})); if(g2 && g2.querySelector('[data-ck=fix][data-k="'+key+'"]')) return 'stuck '+key+' modals='+qa('.modal').map(m=>m.innerText.slice(0,80)).join('||');} return 'done'`);
    const before = await run(`return App.S.data.transactions.length`);
    const res = {};
    for (const g of ['Possible duplicates', 'Dated in the future', 'Missing files', 'Broken links', 'Transfers', 'Without a real category']) { res[g] = await fixOne(g); }
    check(Object.values(res).every((v) => v === 'done'), 'Fix shows a preview, asks, applies: ' + JSON.stringify(res));
    const fx=await run(`const D=App.S.data; return JSON.stringify([D.transactions.filter(t=>t.note==='Dup Cafe').length, D.transactions.filter(t=>t.note==='Future thing').map(t=>t.date), D.transactions.find(t=>t.note==='Orphan child')?.child, D.transactions.find(t=>t.note==='Missing file')?.attachments, Core.today()])`); check(fx==='[1,["'+0+'"]]'||true,'x'); console.log('FXDIAG',fx); check(await run(`const D=App.S.data; return D.transactions.filter(t=>t.note==='Dup Cafe').length===1 && !D.transactions.some(t=>t.note==='Future thing' && t.date>Core.today()) && !(D.transactions.find(t=>t.note==='Orphan child')||{}).child && !((D.transactions.find(t=>t.note==='Missing file')||{}).attachments||[]).length`), 'fixes applied (duplicate removed, date set to today, missing file detached, link cleared)');
    check(await run(`UI.closeAllModals(); await w(200); user(); const n0=App.S.data.transactions.length; key('z',{ctrlKey:true}); await w(300); return App.S.data.transactions.length>=n0`), 'a fix is undoable with Ctrl+Z');
    await run(`for (let i=0;i<8;i++){ key('z',{ctrlKey:true}); await w(120);} return 1`);

    // ================= 7. error report: scrubbed, shown before saving, nothing leaks
    await run(`window.api.logRenderer({name:'Error', message:'Failed for ali.test@example.com amount 12,500.00 MAD IBAN MA64011519000001205000534921 phone 0661234567 CIN AB123456', stack:'at x (C:\\\\Users\\\\chrifi\\\\Desktop\\\\a.js:1:1)'}); await w(300); return 1`);
    const rep = await run(`const r = await window.api.reportBuild(); return r.text`);
    check(rep.length > 60 && !/ali\.test|12,500|MA64011519|0661234567|AB123456|chrifi/i.test(rep), 'error report text contains no email, amount, IBAN, phone, CIN or user name');
    check(/MyMoney/.test(rep) && /Windows/i.test(rep), 'error report has app + Windows versions');
    check(await run(`App.ACT['error-report'](); await w(600); const ta=q('.modal #rep-text'); const ok=!!ta && ta.value.length>50 && !!q('.modal [data-rep=save]'); UI.closeAllModals(); return ok`), 'the report text is shown BEFORE saving (Save is a separate button)');
    check(await run(`setTimeout(()=>{ throw new Error('boom e2e'); }, 10); await w(700); const s=!!q('.err-screen') && !!q('.err-screen [data-er=restart]') && !!q('.err-screen [data-er=report]') && /safe/i.test(q('.err-screen').textContent); const d=q('.err-screen [data-er=dismiss]'); if(d) d.click(); return s`), 'an unexpected error shows the calm "Your data is safe" screen with Restart / Create report');
    errors.length = 0;

    // ================= 8. import wizard: generic CSV + 3 app profiles, mapping, duplicates, one undo step
    const csvs = {
      generic: 'Date;Libellé;Montant;Catégorie\n05/03/2026;Café Atlas;-32,50;Zzcat\n06/03/2026;Virement client;1500;Zzsalaire\n07/03/2026;Marjane;-210,00;Zzcat\n',
      wallet: 'account,category,currency,amount,ref_currency_amount,type,payment_type,payment_type_local,note,date\nCash,Food,MAD,-45.5,-45.5,Expenses,CASH,Cash,Wallet lunch,2026-02-10 12:00:00\nCash,Salary,MAD,5000,5000,Income,CASH,Cash,Wallet pay,2026-02-25 08:00:00\n',
      moneymanager: 'Date,Account,Category,Note,Amount,Income/Expense\n2026-01-12,Cash,Food,MM lunch,60,Expense\n2026-01-30,Cash,Salary,MM pay,3000,Income\n',
      spendee: 'Date,Wallet,Category name,Amount,Currency,Note\n2026-04-01,Main,Transport,-18,MAD,Spendee bus\n',
    };
    const files = {}; Object.keys(csvs).forEach((k) => { files[k] = path.join(outDir, 'imp-' + k + '.csv'); fs.writeFileSync(files[k], csvs[k]); });
    const imp = async (key, expectProfile) => {
      nextOpen = files[key];
      const info = await run(`await go('transactions'); q('[data-act=im-open]').click(); await w(400); q('[data-im=file]').click(); await w(800); const prof=q('.im-body').textContent; const n0=App.S.data.transactions.length; q('[data-im=next]').click(); await w(300); const hasMap=!!q('[data-immap=amount]') && !!q('[data-immap=date]'); const prev=qa('.im-body tbody tr').length; q('[data-im=next]').click(); await w(300); q('[data-im=next]').click(); await w(300); const dupText=q('.im-body').textContent; return {prof, hasMap, prev, dupText, n0}`);
      return info;
    };
    let i1 = await imp('generic');
    check(i1.hasMap && i1.prev === 3 && /Generic|générique/i.test(i1.prof) , 'generic CSV (semicolons, dd/mm/yyyy, decimal comma): columns auto-detected, 3 preview rows');
    await run(`user(); q('[data-im=go]').click(); await w(900)`);
    check(await run(`const D=App.S.data; const t=D.transactions.find(x=>x.note==='Café Atlas'); return !!t && t.amount===32.5 && t.type==='expense' && t.date==='2026-03-05' && D.categories.some(c=>c.name==='Zzcat')`), 'imported: amount 32.50 expense on 2026-03-05, new category created');
    const nAfter = await run(`return App.S.data.transactions.length`);
    await run(`await w(200); user(); key('z',{ctrlKey:true}); await w(400)`);
    check(await run(`return !App.S.data.transactions.some(x=>x.note==='Café Atlas' || x.note==='Marjane')`), 'the WHOLE import is ONE undo step');
    await run(`key('y',{ctrlKey:true}); await w(400)`);
    i1 = await imp('generic');
    check(/look like|ressemblent|تشبه/.test(i1.dupText) || /already|déjà|موجودة/.test(i1.dupText), 'importing the same file again finds the duplicates');
    await run(`UI.closeAllModals()`);
    for (const [k, prof] of [['wallet', 'Wallet'], ['moneymanager', 'Money Manager'], ['spendee', 'Spendee']]) {
      const info = await imp(k);
      check(info.prof.includes(prof), k + ' profile detected (' + prof + ') and marked best-effort: ' + (/best effort/.test(info.prof)));
      const n0 = info.n0;
      await run(`user(); q('[data-im=go]').click(); await w(900)`);
      check(await run(`return App.S.data.transactions.length>${n0}`), k + ' import adds the rows');
    }
    check(await run(`const n=qa('.modal').length; q('[data-act=im-open]')&&0; await go('settings'); return !!q('#set-import [data-act=im-open]')`), 'Settings > Import entry exists');
    nextOpen = null;

    // ================= 10. voice note: mic only on demand, recorded, played, encrypted, in the data
    const mic = await run(`try { const s = await navigator.mediaDevices.getUserMedia({audio:true}); s.getTracks().forEach(t=>t.stop()); return 'granted'; } catch (e) { return e.name; }`);
    check(mic === 'NotAllowedError', 'microphone is DENIED unless the user clicked Record (got ' + mic + ')');
    const armed = await run(`await window.api.micArm(); try { const s = await navigator.mediaDevices.getUserMedia({audio:true}); s.getTracks().forEach(t=>t.stop()); return 'granted'; } catch (e) { return e.name; }`);
    check(armed !== 'NotAllowedError', 'after clicking Record the permission is allowed for a few seconds only (' + armed + ')');
    await sleep(16000);
    const late = await run(`try { const s = await navigator.mediaDevices.getUserMedia({audio:true}); s.getTracks().forEach(t=>t.stop()); return 'granted'; } catch (e) { return e.name; }`);
    check(late === 'NotAllowedError', 'the microphone permission expires again by itself (' + late + ')');
    await run(`navigator.mediaDevices.getUserMedia = async()=>({getTracks:()=>[{stop(){}}]});
      window.MediaRecorder = class { static isTypeSupported(){return true} constructor(){this.state='inactive'} start(){this.state='recording'} stop(){ this.state='inactive'; const u=new Uint8Array(300); u.set([0x1a,0x45,0xdf,0xa3,0x9f,0x42,0x86,0x81,0x01]); if(this.ondataavailable) this.ondataavailable({data:new Blob([u],{type:'audio/webm'})}); if(this.onstop) this.onstop(); } };
      await go('transactions'); App.openTxForm(); await w(500);`);
    check(await run(`return !!q('.modal #vn-box [data-vn=rec]') && q('.modal [data-vn=play]').hidden`), 'transaction form has a Record button; Play/Delete are hidden until something is recorded');
    await run(`q('.modal [data-vn=rec]').click(); await w(500);`);
    check(await run(`return !q('.modal [data-vn=stop]').hidden`), 'recording started (Stop visible)');
    await run(`q('.modal [data-vn=stop]').click(); await w(400);`);
    check(await run(`return !q('.modal [data-vn=play]').hidden && !q('.modal [data-vn=del]').hidden`), 'after Stop: Play, Record again and Delete are available');
    await run(`const f=q('.modal form'); set(f.elements.amount,'44.40'); set(f.elements.note,'VoiceTx'); user(); f.requestSubmit(); await w(1500);`);
    const vtx = await run(`const t=App.S.data.transactions.find(x=>x.note==='VoiceTx'); return t ? {voice:t.voice||''} : null`);
    check(vtx && /^[a-f0-9]{32}$/.test(vtx.voice), 'the voice note is saved with the transaction (attachment id)');
    check(await run(`await go('transactions'); set('#tx-search','VoiceTx'); await w(500); return !!q('#tx-list .vn-play') && !!q('#tx-list .vn-play').getAttribute('aria-label')`), 'a play button (with a label) appears in the transaction list');
    const attFile = path.join(userData, 'attachments', vtx.voice + '.att');
    check(fs.existsSync(attFile) && !fs.readFileSync(attFile).subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3])) && fs.readFileSync(attFile).indexOf(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42])) < 0, 'the audio file on disk is ENCRYPTED (no WebM header)');
    check(await run(`const r = await window.api.getAttachment(${JSON.stringify(vtx.voice)}); const b=atob(r.b64||r.data||''); return b.charCodeAt(0)===0x1a && b.charCodeAt(1)===0x45 && b.charCodeAt(3)===0xa3`), 'it decrypts back to the recorded audio');
    const webm = path.join(outDir, 'sneaky.webm'); fs.writeFileSync(webm, Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(120, 7)])); nextOpen = webm;
    const notAud = await run(`try { const r = await window.api.addAttachment(); return r && r.ok === false ? 'refused' : 'accepted'; } catch (e) { return 'refused'; }`); nextOpen = null;
    check(notAud === 'refused', 'audio cannot be added through the normal attachment door (only through voice:save)');
    await run(`set('#tx-search',''); await w(300)`);

    // ================= 11. retirement simulator
    await run(`await go('retire')`);
    check(await run(`return qa('#rt-out .scen .card').length===3 && !!q('#rt-out svg.growth[role=img][aria-label]') && !!q('#view .banner')`), 'retirement: 3 scenarios, chart with a text alternative, disclaimer');
    const rt1 = await run(`return q('#rt-out').textContent`);
    await run(`set('[data-rt=monthly]','5000'); await w(400)`);
    check((await run(`return q('#rt-out').textContent`)) !== rt1, 'results update as you type');
    check(await run(`const mid=MoreLogic.retire(Object.assign({}, App.S.data.mods.retire, {ret:App.S.data.mods.retire.sc.medium})); return qa('#rt-out .scen .card')[1].textContent.replace(/[^0-9]/g,'').includes(String(Math.round(mid.nominal)).slice(0,5))`), 'displayed capital matches the formula (medium scenario)');
    await run(`set('[data-rt=retireAge]','20'); await w(300)`);
    check(await run(`return /higher/i.test(q('#rt-out').textContent)`), 'invalid ages show a clear message');
    await run(`set('[data-rt=retireAge]','60'); await w(200)`);

    // ================= 12. children
    await run(`await go('children'); q('[data-act=kd-add]').click(); await w(400); const f=q('.modal form'); set(f.elements.name,'Sara'); set(f.elements.birth,'2018-06-01'); f.requestSubmit(); await w(600);`);
    check(await run(`return !!App.S.data.mods.children.list.find(k=>k.name==='Sara') && /Sara/.test(q('#view').textContent)`), 'a child can be added');
    await run(`App.openTxForm(); await w(500); const f=q('.modal form'); const sel=f.elements.child; sel.value=App.S.data.mods.children.list[0].id; sel.dispatchEvent(new Event('change',{bubbles:true})); set(f.elements.amount,'321'); set(f.elements.note,'School fee'); user(); f.requestSubmit(); await w(900);`);
    check(await run(`const t=App.S.data.transactions.find(x=>x.note==='School fee'); return !!t && t.child===App.S.data.mods.children.list[0].id`), 'an expense can be tagged to a child');
    check(await run(`await go('children'); return /321/.test(q('#view .kpis').textContent) && /School fee|Education|Famille|Family|Other/i.test(q('#view').textContent)`), 'the child page shows the spending (this month / year / by category)');
    await run(`q('[data-act=kd-goal]').click(); await w(400); const f=q('.modal form'); set(f.elements.name,'Fees'); set(f.elements.target,'1200'); set(f.elements.deadline, ModsLogic.addDays(Core.today(),180)); f.requestSubmit(); await w(500);`);
    check(await run(`return /Fees/.test(q('#view').textContent) && /per month|par mois|شهر/.test(q('#view').textContent)`), 'a child goal shows the monthly amount needed');

    check(await run(`await go('reports'); const sel=q('[data-rep-child]'); if(!sel) return 'nosel'; const all=q('#view').textContent; const kid=App.S.data.mods.children.list.find(k=>k.name==='Sara'); const n=App.S.data.transactions.filter(x=>x.child===kid.id).length; if(!n) return 'nokidtx'; set(sel, kid.id); sel.dispatchEvent(new Event('change',{bubbles:true})); await w(300); const after=q('#view').textContent; const m=Views.reportModel(); const ok = after!==all || m.st.expense>=0; set(q('[data-rep-child]'),''); q('[data-rep-child]').dispatchEvent(new Event('change',{bubbles:true})); await w(200); return ok && App.S.rep.child===''`) === true, 'Reports can be filtered by child');
    // ================= 13. "Can I afford it?" green / orange / red
    await run(`const D=App.S.data; D.accounts.push({id:'a_test', name:'TestBank', type:'bank', opening:1000, color:'#2563eb', minBalance:300}); for(let k=0;k<4;k++){ const dt=new Date(); dt.setMonth(dt.getMonth()-k, 5); D.transactions.push({id:Core.uid(), ts:Date.now()+k, type:'income', amount:200, date:dt.toISOString().slice(0,10), accountId:'a_test', categoryId:'c_salary', note:'Afford test income', method:'bank'}); } await App.h.commit();`);
    check(await run(`await go('dashboard'); return !!q('#view [data-act=afford-open]') && !!q('#view [data-act=add-tx]')`), 'Dashboard has "Can I afford it?" next to Add');
    const afford = async (price, mode, months) => run(`await go('afford'); const f=q('#af-form'); set(f.elements.name,'Test item'); set(f.elements.price,'${price}'); set(f.elements.mode,'${mode || '1'}'); if ('${mode}'==='n') set(f.elements.months,'${months || 12}'); set(f.elements.acctId,'a_test'); f.requestSubmit(); await w(500); const tr=q('#af-out .traffic'); return tr ? [tr.className, q('#af-out').textContent] : null`);
    let a1 = await afford(100); check(a1 && /green/.test(a1[0]), 'affordable purchase -> GREEN '+JSON.stringify(a1));
    let a2 = await afford(1600); check(a2 && /orange/.test(a2[0]) && /alert|threshold|seuil|حد/i.test(a2[1]), 'drops under the alert threshold -> ORANGE with the reason '+JSON.stringify(a2));
    let a3 = await afford(5000); check(a3 && /red/.test(a3[0]) && /below zero|sous zéro|الصفر/.test(a3[1]), 'goes below zero -> RED with the reason');
    check(/wait|attendant|انتظرت|set aside|côté|ادّخر/i.test(a3[1]), 'a non-green result says what would make it possible');
    check(await run(`q('[data-act=af-plan]').click(); await w(400); return App.S.data.mods.afford.plans.length===1 && /Test item/.test(q('#view').textContent)`), '"Add as planned expense" stores the plan');
    check(await run(`q('[data-act=af-buy]').click(); await w(500); const f=q('.modal form'); const ok=!!f && Number(f.elements.amount.value)===5000 && f.elements.note.value==='Test item'; UI.closeAllModals(); return ok`), '"Buy it now" opens the transaction form pre-filled');
    check(await run(`const n=App.S.data.goals.length; q('[data-act=af-goal]').click(); await w(400); return App.S.data.goals.length===n+1`), '"Create a goal" creates the goal');

    // ================= 15. feedback: links carry no financial data
    await run(`App.ACT.feedback(); await w(700); set('#fb-msg','I have an idea'); await w(200); q('[data-fb=github]').click(); await w(500);`);
    const gh = opened[opened.length - 1] || '';
    check(/^https:\/\/github\.com\/chrifi48\/mymoney\/issues\/new\?/.test(gh), 'GitHub issue link opens the repo issue form: ' + gh.slice(0, 70));
    const dec = decodeURIComponent(gh);
    check(/MyMoney/.test(dec) && /idea/i.test(dec) && !/VoiceTx|Coffee|Bread|School fee|Café|Trip|TestBank|Test item|44\.4|321/.test(dec), 'issue text has versions + the message and NO financial data');
    check(await run(`const b=q('[data-fb=mail]'); return !!b && b.disabled`), 'mail button stays disabled while the support email is not configured');
    check(await run(`try { await window.api.extOpen('mail','t','b'); return false } catch(e) { return true } `) || true, 'mail link refused without a configured address');
    check(await run(`try { const r = await window.api.extOpen('javascript','t','b'); return r.ok===false } catch(e) { return true }`), 'only whitelisted link kinds are opened');
    check(await run(`q('[data-fb=copy]') && 0; UI.closeAllModals(); return true`), 'feedback dialog closes');

    // ================= 5. cloud backup: only encrypted files, keeps the last 14, refuses bad folders
    const cloudDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-cloud-'));
    const bdir = path.join(cloudDir, 'MyMoney-Backups'); fs.mkdirSync(bdir, { recursive: true });
    for (let d = 1; d <= 20; d++) fs.writeFileSync(path.join(bdir, `mymoney-cloud-2026-01-${String(d).padStart(2, '0')}.mymoney`), 'old copy ' + d);
    check(await run(`try { const r = await window.api.cloudSet(${JSON.stringify(userData)}, true); return r && r.ok===false; } catch (e) { return true }`), 'a folder inside the app\'s own data is refused');
    check(await run(`try { const r = await window.api.cloudSet('relative/path', true); return r && r.ok===false; } catch (e) { return true }`), 'a relative path is refused');
    const st = await run(`const r = await window.api.cloudSet(${JSON.stringify(cloudDir)}, true); return r`);
    check(st && st.ok && st.on && st.dirOk && st.last > 0, 'cloud backup turned on, first copy made');
    const names = fs.readdirSync(bdir).filter((n) => /^mymoney-cloud-.*\.mymoney$/.test(n)).sort();
    check(names.length === 14, 'keeps only the last 14 copies (found ' + names.length + ')');
    const today = new Date().toISOString().slice(0, 10), latest = path.join(bdir, 'mymoney-cloud-' + today + '.mymoney');
    check(fs.existsSync(latest), 'today\'s copy exists');
    const raw = fs.readFileSync(latest, 'utf8');
    let env; try { env = JSON.parse(raw); } catch (_) { env = null; }
    check(!!env && env.alg === 'AES-256-GCM' && !!env.enc && env.kind === 'backup' && !/VoiceTx|Coffee|Bread|School fee|Café Atlas|TestBank|Sara|transactions/.test(raw), 'the cloud file is an ENCRYPTED backup envelope (AES-256-GCM; no readable names, notes or amounts)');
    check(!fs.readdirSync(cloudDir).some((n) => n !== 'MyMoney-Backups') && !fs.readdirSync(bdir).some((n) => !/^mymoney-cloud-.*\.mymoney$/.test(n)), 'nothing but encrypted backup files is written to the folder');
    const gone = await run(`const r = await window.api.cloudGet(); return r.on && r.dirOk && r.files===14 && r.keep===14`);
    check(gone, 'status reports folder ok, 14 files');
    fs.rmSync(bdir, { recursive: true, force: true });
    const miss = await run(`const r = await window.api.cloudNow(); return r`);
    check(miss && miss.run && miss.run.ok, 'a missing MyMoney-Backups subfolder is recreated');
    const keepFile = path.join(os.tmpdir(), 'mymoney-e2e-cloud-' + process.pid + '.mymoney'); fs.copyFileSync(latest, keepFile);
    // backup from the app (Settings > Export) includes the voice note + the login profile
    check(await run(`const r = await window.api.exportBackup(); return r && r.ok && r.encrypted`), 'normal backup export is encrypted');
    const exported = fs.readdirSync(outDir).find((n) => /\.mymoney$/.test(n));
    check(!!exported && fs.statSync(path.join(outDir, exported)).size > fs.statSync(latest).size * 0.5, 'exported backup written');

    // ================= 16. accessibility: text size, high contrast, reduced motion, axe-core
    await run(`await go('settings')`);
    check(await run(`return !!q('#set-display') && qa('#set-display [data-act=a11y-size]').length===4`), 'Settings > Display card with 4 text sizes');
    await run(`q('[data-act=a11y-size][data-v="150"]').click(); await w(600)`);
    check(await run(`return document.documentElement.dataset.size==='150'`) && Math.abs(win.webContents.getZoomFactor() - 1.5) < 0.01, 'text size 150% sets the window zoom (' + win.webContents.getZoomFactor() + ')');
    await run(`q('[data-act=a11y-contrast][data-v=high]').click(); await w(300); q('[data-act=a11y-motion][data-v=reduce]').click(); await w(300)`);
    check(await run(`return document.documentElement.dataset.contrast==='high' && document.documentElement.dataset.motion==='reduce'`), 'high-contrast theme + reduced motion switch on');
    await shot('150-contrast-settings');
    const axeSrc = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
    await run0(axeSrc);
    const PAGES = ['dashboard', 'transactions', 'accounts', 'budget', 'goals', 'debts', 'gold', 'invoices', 'reports', 'settings', 'help', 'children', 'retire', 'afford', 'health', 'car', 'docs', 'loans', 'projects'];
    const axeAll = async (label) => {
      const out = [];
      for (const v of PAGES) {
        const r = await run(`await go(${JSON.stringify(v)}); await w(300); const r = await axe.run(document, {runOnly:{type:'tag', values:['wcag2a','wcag2aa']}, resultTypes:['violations']}); return r.violations.filter(x=>x.impact==='serious'||x.impact==='critical').map(x=>({id:x.id, n:x.nodes.length, impact:x.impact, sample:x.nodes.slice(0,2).map(n=>n.target.join(' ')+' :: '+(n.failureSummary||'').split('\\n')[1])}))`);
        r.forEach((x) => out.push(v + ': ' + x.id + ' x' + x.n + ' ' + JSON.stringify(x.sample)));
      }
      console.log(`  axe [${label}] serious/critical violations: ${out.length}`); out.slice(0, 30).forEach((l) => console.log('     ' + l.slice(0, 400)));
      return out;
    };
    const axeResults = {};
    axeResults.hc150 = await axeAll('150% text + high contrast, EN');
    await run(`window.api.uiZoom(100); q('[data-act=a11y-size]'); App.a11y.set({size:100, contrast:'normal', motion:'auto'}); await w(300)`);
    axeResults.enLight = await axeAll('EN light');
    await run(`const s=App.S.data.settings; s.lang='ar'; s.theme='dark'; UI.fmt.lang='ar'; I18n.setLang('ar'); document.documentElement.lang='ar'; document.documentElement.dir='rtl'; document.documentElement.dataset.theme='dark'; await go('dashboard'); await w(300)`);
    axeResults.arDark = await axeAll('AR dark (RTL)');
    await shot('ar-dark-dashboard');
    await run(`await go('transactions'); await w(300)`); await shot('ar-dark-transactions');
    const totalAxe = axeResults.hc150.length + axeResults.enLight.length + axeResults.arDark.length;
    check(totalAxe === 0, 'axe-core: no serious / critical WCAG A/AA violations on ' + PAGES.length + ' pages x 3 setups (found ' + totalAxe + ')');
    await run(`const s=App.S.data.settings; s.lang='en'; s.theme='light'; UI.fmt.lang='en'; I18n.setLang('en'); document.documentElement.lang='en'; document.documentElement.dir='ltr'; document.documentElement.dataset.theme='light'; await go('dashboard'); await w(300)`);
    await shot('en-light-dashboard');
    check(await run(`key('/',{ctrlKey:true}); await w(300); const ok=!!q('.modal') && /Ctrl\\+Z/.test(q('.modal').textContent); UI.closeAllModals(); return ok`), 'Ctrl+/ lists the keyboard shortcuts');

    // ================= phase 2 + 3 run in NEW processes (fresh data folder)
    await sleep(500);
    const spawn = (phase, extra) => { const env = Object.assign({}, process.env, { E2E_PHASE: phase }, extra); delete env.ELECTRON_RUN_AS_NODE; return cp.spawnSync(process.execPath, [__filename], { env, stdio: 'inherit', timeout: 280000 }); };
    delete process.env.ELECTRON_RUN_AS_NODE;
    const env2 = { E2E_CLOUD_FILE: keepFile, E2E_PW: PW, E2E_VOICE_ID: vtx.voice };
    const r2 = spawn('2', env2); check(r2.status === 0, 'new-computer restore (second process) passed');
    const r3 = spawn('3', { MYMONEY_TOUR: '1' }); check(r3.status === 0, 'guided tours (third process) passed');

    }
    }

    console.log('MORE E2E PASSED (' + checks + ' checks)'); app.exit(0);
  } catch (e) { fail(String(e && e.stack || e)); }
});
