/**
 * "Back up before you leave" end-to-end, inside real Electron:  npx electron test/leave.e2e.js [screenshotDir]
 * Drives the real popup. USB drives / synced folders are temporary folders handed to the code through test hooks.
 * Quitting is stubbed (app.quit counts calls) so the test can look at what the app would have done.
 */
const { app, BrowserWindow, dialog, shell } = require('electron');
process.env.MYMONEY_NOTOUR = '1'; process.env.MYMONEY_LEAVE = '1';
const path = require('path'), os = require('os'), fs = require('fs'), crypto = require('crypto');
const shotDir = process.argv[2] && !process.argv[2].startsWith('-') ? process.argv[2] : null;
const PH = process.env.E2E_PHASE || '1';
const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-leave' + PH + '-'));
app.setPath('userData', userData);
const world = fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-leave-world-'));
const USB = path.join(world, 'USB-E'), GD = path.join(world, 'My Drive'), OTHER = path.join(world, 'Other');
[USB, GD, OTHER].forEach((d) => fs.mkdirSync(d, { recursive: true }));
let nextOpen = null;
dialog.showSaveDialog = async () => ({ canceled: true });
dialog.showOpenDialog = async (_w, o) => ((o && o.properties || []).includes('openDirectory') ? { canceled: false, filePaths: [OTHER] } : nextOpen ? { canceled: false, filePaths: [nextOpen] } : { canceled: true, filePaths: [] });
let quitCalls = 0; app.quit = () => { quitCalls++; };
require('../src/main/main.js');
const L = require('../src/main/leave.js');
const errors = [], sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { console.error('FAIL:', m, errors.length ? '\nconsole errors: ' + errors.join(' | ') : ''); app.exit(1); };
let checks = 0; const check = (c, m) => { if (!c) fail(m); else { checks++; console.log('  ok -', m); } };
const PW = 'leave tests passphrase 2026';
const driveE = () => ({ letter: 'E', label: 'MYUSB', size: 8e9, root: process.env.E2E_USB || USB });
let clock = Date.now(); L.hooks.now = () => new Date(clock);
const files = (d) => { try { return fs.readdirSync(path.join(d, 'MyMoney-Backups')); } catch (_) { return []; } };
const real = (d) => files(d).filter((n) => L.FILE_RE.test(n));
app.whenReady().then(async () => {
  let win; while (!(win = BrowserWindow.getAllWindows()[0])) await sleep(50);
  win.setSize(1366, 860);
  win.webContents.on('console-message', (_e, level, msg) => { if (level >= 3 && !/AudioContext/.test(msg)) errors.push(msg); });
  await new Promise((r) => win.webContents.once('did-finish-load', r)); await sleep(800);
  const runRaw = (code) => win.webContents.executeJavaScript(`(async()=>{const w=ms=>new Promise(r=>setTimeout(r,ms)); const q=s=>document.querySelector(s); const qa=s=>[...document.querySelectorAll(s)]; const set=(s,v)=>{const e=typeof s==='string'?q(s):s; e.value=v; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true}));}; const user=()=>document.dispatchEvent(new Event('pointerdown',{bubbles:true})); const key=(k,o)=>document.body.dispatchEvent(new KeyboardEvent('keydown',Object.assign({key:k,bubbles:true},o||{}))); const go=async(v)=>{App.h.go(v); await w(450);}; ${code}})()`);
  const run = (code) => Promise.race([runRaw(code), sleep(60000).then(() => { throw new Error('run timeout: ' + code.slice(0, 160)); })]);
  const shot = async (n) => { if (!shotDir) return; await sleep(500); fs.mkdirSync(shotDir, { recursive: true }); fs.writeFileSync(path.join(shotDir, n + '.png'), (await win.webContents.capturePage()).toPNG()); };
  const run0 = (code) => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
  const W = (c) => run0(`const w=ms=>new Promise(r=>setTimeout(r,ms)); const set=(s,v)=>{const e=document.querySelector(s); e.value=v; e.dispatchEvent(new Event('input',{bubbles:true}));}; const sub=()=>document.querySelector('#lock form').requestSubmit(); ${c}`);
  const quit = (kind) => app.emit('mymoney-test-quit', kind || 'quit');
  const popup = () => run(`return !!q('#leave-ov')`);
  const closePopup = async () => { await run(`if (q('#leave-ov')) key('Escape'); await w(200);`); };
  try {
    if (PH !== '1') {
      // ===== a brand-new computer (empty data folder): "I already use MyMoney" finds the backups on the USB drive by itself
      L.hooks.drives = async () => [driveE()]; L.hooks.synced = () => [];
      check(await run(`return !!q('#np-link')`), 'new PC: first screen offers "I already use MyMoney - restore my backup"');
      await run(`q('#np-link').click(); await w(1800)`);
      const n = await run(`return qa('[data-npf]').length`);
      check(n >= 5, 'new PC: the backups on the connected USB drive are listed automatically (' + n + ')');
      await shot('restore-new-pc-en-light');
      if (PH === '2') await run(`q('[data-npf="0"]').click(); await w(700)`);
      else { nextOpen = process.env.E2E_NORMAL; await run(`q('#np-pick').click(); await w(900)`); }
      check(await run(`return !!q('#np-sec')`), 'new PC: the backup is accepted, password / recovery key field appears');
      await run(`set('#np-sec','wrong password here'); q('#lock form').requestSubmit(); await w(2500);`);
      check(await run(`return /wrong|incorrect|erroné|incorrecte|خاطئ/i.test(q('#np-err').textContent)`), 'new PC: a wrong password is refused');
      const secret = PH === '2' ? process.env.E2E_RK : process.env.E2E_PW;
      await run(`set('#np-sec', ${JSON.stringify(secret)}); q('#lock form').requestSubmit(); await w(4000);`);
      check(await run(`return !!q('#l-pw') && /Restored/.test(q('#lock').textContent)`), 'new PC: restored with the ' + (PH === '2' ? 'RECOVERY KEY (backup made while locked)' : 'password (normal backup)') + ' -> normal sign-in screen');
      await run(`set('#l-pw', ${JSON.stringify(process.env.E2E_PW)}); q('#lock form').requestSubmit(); for (let i=0;i<60 && document.body.classList.contains('locked');i++) await w(200); await w(1500); UI.closeAllModals();`);
      check(await run(`return !document.body.classList.contains('locked') && App.S.data.transactions.some(t=>t.note==='LeaveSecretNote')`), 'new PC: signed in with the old password, the transactions are back');
      if (PH === '2') check(await run(`return App.S.data.transactions.some(t=>t.note==='before shutdown')`), 'new PC: the backup made while the app was locked contains the latest data');
      console.log(`LEAVE E2E PHASE ${PH} PASSED (${checks} checks)`); app.exit(0); return;
    }
    // ================= a fresh account, then one change
    await W(`await w(300); sub(); await w(300); set('#a-name','Leave User'); const pw='${PW}'; set('#a-pw',pw); set('#a-pw2',pw); await w(600); sub(); for (let i=0;i<60 && !document.querySelector('.rk-box');i++) await w(250);`);
    const rk = await W(`const k=document.querySelector('.rk-box').textContent.trim(); const g=k.split('-'); set('#k7',g[6]); set('#k8',g[7]); sub(); await w(500); sub(); await w(400); sub(); await w(400); document.querySelector('#w-fin').click(); await w(2500); for (let i = 0; i < 40 && !document.querySelector('.modal'); i++) await w(100); UI.closeAllModals(); await w(200); return k;`);
    check(/^[A-Z0-9-]{20,}$/i.test(rk), 'account created (recovery key noted for the restore test)');
    await run(`if (document.body.classList.contains('locked') && q('#l-pw')) { set('#l-pw','${PW}'); q('#lock form').requestSubmit(); } for (let i=0;i<80 && (document.body.classList.contains('locked') || !App.S.data);i++) await w(250); UI.closeAllModals(); const D=App.S.data; D.transactions.push({id:Core.uid(), ts:Date.now(), type:'expense', amount:12.5, date:Core.today(), accountId:D.accounts[0].id, categoryId:D.categories.find(c=>c.kind==='expense').id, note:'LeaveSecretNote', method:'cash'}); user(); await App.h.commit(); await w(800)`);
    let g = await run(`return await window.api.leaveGet()`);
    check(g.ok && g.dirty === true && g.mode === 'always' && g.keep === 10, 'data changed since the last backup -> "dirty"; defaults: ask every time, keep 10');

    // ================= setting: Never
    await run(`await window.api.leaveSet({mode:'never'})`);
    quit(); await sleep(300);
    check(!(await popup()) && quitCalls === 1, 'setting "Never": quit happens at once, no popup');
    quitCalls = 0;

    // ================= setting: every time
    await run(`await window.api.leaveSet({mode:'always'})`);
    L.hooks.drives = async () => []; L.hooks.synced = () => [];
    quit(); await sleep(900);
    check(await popup() && quitCalls === 0, 'quit with changes -> the popup appears and the app does NOT quit yet');
    const txt = await run(`return q('#leave-ov').innerText`);
    check(/Save a backup before you leave\?/.test(txt) && /last backup \(never\)/.test(txt) && /Back up and quit/.test(txt) && /Quit without backup/.test(txt) && /Cancel/.test(txt) && /Don.t ask again today/.test(txt), 'popup text: title, "last backup (never)", the three buttons and "Don\'t ask again today"');
    check(/No USB drive connected/.test(txt) && /Google Drive/.test(txt) && /Phone \/ SD card/.test(txt) && /Other folder/.test(txt), 'popup lists USB (none connected), Google Drive/OneDrive/Dropbox, Phone/SD card and Other folder');
    check(await run(`const d=q('#leave-ov [role=dialog]'); return d.getAttribute('aria-modal')==='true' && !!d.getAttribute('aria-labelledby') && document.activeElement && q('#leave-ov').contains(document.activeElement)`), 'accessible dialog: role, aria-modal, label, focus inside');
    await shot('popup-en-light');
    const axeSrc = fs.readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8'); await run0(axeSrc);
    const axePop = async () => run(`const r = await axe.run(q('#leave-ov'), {runOnly:{type:'tag', values:['wcag2a','wcag2aa']}, resultTypes:['violations']}); return r.violations.filter(v=>['serious','critical'].includes(v.impact)).map(v=>v.id+':'+v.nodes.length+':'+(v.nodes[0].failureSummary||'').slice(0,140))`);
    let ax = await axePop(); check(ax.length === 0, 'axe-core: the popup has no serious / critical WCAG A/AA violations (EN light) ' + ax.join(' | '));
    await run(`key('Escape'); await w(300)`);
    check(!(await popup()) && quitCalls === 0, 'Esc = Cancel: stays in the app');
    // Arabic (RTL) + dark theme
    await run(`I18n.setLang('ar'); UI.fmt.lang='ar'; document.documentElement.lang='ar'; document.documentElement.dir='rtl'; document.documentElement.dataset.theme='dark';`);
    quit(); await sleep(900);
    check(await run(`return /نسخة احتياطية/.test(q('#leave-ov').innerText) && getComputedStyle(q('#leave-ov .leave-box')).direction==='rtl'`), 'Arabic: the popup is translated and right-to-left');
    await shot('popup-ar-dark');
    ax = await axePop(); check(ax.length === 0, 'axe-core: the popup has no serious / critical violations (AR dark) ' + ax.join(' | '));
    await run(`key('Escape'); await w(300); I18n.setLang('en'); UI.fmt.lang='en'; document.documentElement.lang='en'; document.documentElement.dir='ltr'; document.documentElement.dataset.theme='light';`);
    app.emit('mymoney-test-reset');
    await run(`q('#leave-ov')`);
    quit(); await sleep(700); check(await popup(), 'after Cancel the next quit asks again');
    await closePopup();

    // ================= USB detection (mock) + live update
    quit(); await sleep(700);
    L.hooks.drives = async () => [driveE()];
    await sleep(3500);
    check(await run(`const t=q('#leave-ov').innerText; return /E: MYUSB/.test(t) && /free/.test(t)`), 'a USB drive plugged in while the popup is open appears (letter, label, free space)');
    L.hooks.synced = () => [{ path: GD, name: 'My Drive' }];
    await sleep(3500);
    check(await run(`return /Google Drive/.test(q('#leave-ov').innerText) && !!q('[data-lv-id^="s:"]')`), 'a Google Drive folder found on this PC is listed (detected, not typed)');
    L.hooks.drives = async () => [driveE(), { letter: 'F', label: 'SD Card', size: 3e10, root: OTHER }];
    await sleep(3500);
    check(await run(`const t=q('#leave-ov').innerText; return /F: SD Card/.test(t)`), 'an SD card / phone that appears as a drive letter is listed under "Phone / SD card"');
    L.hooks.drives = async () => [driveE()];
    await sleep(3500);

    // ================= nothing chosen
    await run(`q('[data-lv=go]').click(); await w(300)`);
    check(await run(`return /Tick at least one place/.test(q('#lv-msg').textContent)`) && quitCalls === 0, '"Back up and quit" with nothing ticked explains what to do');

    // ================= two destinations succeed
    await run(`q('[data-lv-id="d:E"]').click(); q('[data-lv-id^="s:"]').click(); await w(200); q('[data-lv=go]').click();`);
    await sleep(600);
    await run(`for (let i=0;i<40 && !/Backup saved/.test(q('#lv-msg').textContent);i++) await w(100);`);
    const msg = await run(`return q('#lv-msg').textContent`);
    check(/Backup saved to USB \(E:\) and Google Drive\./.test(msg), 'green result: "' + msg + '"');
    check(real(USB).length === 1 && real(GD).length === 1 && /^MyMoney-backup-\d{4}-\d{2}-\d{2}-\d{4}\.mymoney$/.test(real(USB)[0]), 'one file in each place, named MyMoney-backup-YYYY-MM-DD-HHmm.mymoney');
    check(!files(USB).some((n) => n.endsWith('.part')) && !files(GD).some((n) => n.endsWith('.part')), 'no temporary file is left behind');
    const raw = fs.readFileSync(path.join(USB, 'MyMoney-Backups', real(USB)[0]), 'utf8'), env = JSON.parse(raw);
    check(env.alg === 'AES-256-GCM' && env.kind === 'backup' && !!env.enc && !/LeaveSecretNote|Leave User/.test(raw), 'the file is the existing ENCRYPTED backup format (no plain data inside)');
    check(await run(`return /Tip: remove the USB drive safely/.test(q('#leave-ov').innerText)`), 'a "remove the USB safely" tip is shown');
    check(fs.readFileSync(path.join(GD, 'MyMoney-Backups', real(GD)[0]), 'utf8') === raw, 'both copies are identical');
    await sleep(1900);
    check(quitCalls === 1 && !(await popup()), 'after 1.5 s the app quits by itself');
    quitCalls = 0;
    g = await run(`return await window.api.leaveGet()`);
    check(g.dirty === false && g.dests.drives[0].last > 0 && g.dests.synced[0].last > 0 && g.lastBackup, 'remembered: last backup per place, nothing changed any more');
    check(JSON.stringify(g.dests.sel.slice().sort()) === JSON.stringify(['d:E', g.dests.synced[0].id].sort()), 'the chosen places are remembered for next time');

    // ================= nothing changed -> no popup
    quit(); await sleep(400);
    check(!(await popup()) && quitCalls === 1, 'nothing changed since the last backup: quit at once, no popup');
    quitCalls = 0;

    // ================= tray mode: the window X only hides
    await run(`const D=App.S.data; D.transactions.push({id:Core.uid(), ts:Date.now(), type:'expense', amount:3, date:Core.today(), accountId:D.accounts[0].id, categoryId:D.categories.find(c=>c.kind==='expense').id, note:'second change', method:'cash'}); user(); await App.h.commit(); await w(800)`);
    app.emit('mymoney-test-tray', true); app.emit('mymoney-test-reset'); win.close(); await sleep(600);
    check(!win.isDestroyed() && !win.isVisible() && !(await popup()) && quitCalls === 0, '"Keep running in tray" ON: the window X only hides the app (no popup)');
    win.show(); await sleep(300);
    app.emit('mymoney-test-tray', false); app.emit('mymoney-test-reset'); win.close(); await sleep(900);
    check(!win.isDestroyed() && await popup() && quitCalls === 0, '"Keep running in tray" OFF: the window X (or Alt+F4) shows the popup first');
    await closePopup();
    app.emit('mymoney-test-tray', null);

    // ================= logout
    await run(`await window.api.leaveSet({mode:'always'})`);
    await run(`document.querySelector('#logout-btn').click(); await w(900)`);
    check(await popup() && await run(`return /Back up and log out/.test(q('#leave-ov').innerText) && /Log out without backup/.test(q('#leave-ov').innerText)`), 'Log out with changes -> popup with "Back up and log out" / "Log out without backup"');
    check(await run(`return !document.body.classList.contains('locked')`), '...and the user is still logged in until they choose');
    // "once a day": log out without backup, then quit again the same day
    await run(`await window.api.leaveSet({mode:'daily'})`);
    await run(`q('[data-lv=skip]').click(); await w(900)`);
    check(await run(`return document.body.classList.contains('locked')`), '"Log out without backup" logs out');
    const unlock = `const pw='${PW}'; const i=q('#l-pw'); set(i,pw); q('#lock form').requestSubmit(); for (let k=0;k<60 && document.body.classList.contains('locked');k++) await w(200); await w(1200); UI.closeAllModals();`;
    await run(unlock);
    check(await run(`return !document.body.classList.contains('locked')`), 'signed in again');
    quit(); await sleep(500);
    check(!(await popup()) && quitCalls === 1, 'setting "Once a day at most": already asked today -> no second popup');
    quitCalls = 0;
    clock += 86400000 + 60000;
    quit(); await sleep(900);
    check(await popup(), 'the next day the popup comes back');
    // don't ask again today
    await run(`q('#lv-dont').click(); q('[data-lv=cancel]').click(); await w(400)`);
    await run(`await window.api.leaveSet({mode:'always'})`);
    quit(); await sleep(400);
    check(!(await popup()) && quitCalls === 1, '"Don\'t ask again today" is respected (even with "every time")');
    quitCalls = 0; clock += 86400000;

    // ================= one destination fails, the others go on
    L.hooks.fault = (id, stage) => { if (id === 'd:E' && stage === 'write') { const e = new Error('device removed'); e.code = 'ENODEV'; throw e; } };
    quit(); await sleep(900);
    await run(`q('[data-lv-id="d:E"]').checked || q('[data-lv-id="d:E"]').click(); const s=q('[data-lv-id^="s:"]'); if(!s.checked) s.click(); await w(200); q('[data-lv=go]').click();`);
    await run(`for (let i=0;i<50 && !q('[data-lv=retry]');i++) await w(100);`);
    const m2 = await run(`return q('#lv-msg').textContent`);
    check(/Backup saved to Google Drive/.test(m2) && /USB \(E:\): The drive was removed/.test(m2), 'USB removed during the write: clear error for USB, Google Drive still succeeded: ' + m2.slice(0, 120));
    check(await run(`return !!q('[data-lv=retry]') && !!q('[data-lv=another]') && !!q('[data-lv=anyway]')`) && quitCalls === 0, 'offers Try again / Choose another place / Quit anyway (and does not quit by itself)');
    check(!files(USB).some((n) => n.endsWith('.part')) && real(USB).length === 1, 'the half-written file on the USB was removed, the older backup is untouched');
    await shot('popup-error-en-light');
    L.hooks.fault = null;
    await run(`q('[data-lv=retry]').click();`);
    await run(`for (let i=0;i<50 && !/Backup saved/.test(q('#lv-msg').textContent) ;i++) await w(100);`);
    await sleep(1900);
    check(quitCalls === 1 && real(USB).length === 2, 'Try again works, then the app quits');
    quitCalls = 0;

    // ================= not enough space / timeout / wrong folder
    await run(`const D=App.S.data; D.transactions.push({id:Core.uid(), ts:Date.now(), type:'expense', amount:4, date:Core.today(), accountId:D.accounts[0].id, categoryId:D.categories.find(c=>c.kind==='expense').id, note:'third change', method:'cash'}); user(); await App.h.commit(); await w(800)`);
    clock += 120000;
    L.hooks.free = (p) => (p === USB + path.sep || p.startsWith(USB) ? 1000 : undefined);
    let r = await run(`return await window.api.leaveRun(['d:E'])`);
    check(r.ok && r.results[0].ok === false && r.results[0].error === 'NO_SPACE' && r.saved === false, 'not enough free space -> clear NO_SPACE error before anything is written');
    L.hooks.free = null;
    L.hooks.timeout = 1200; L.hooks.fault = (id, stage) => (id === 'd:E' && stage === 'write' ? new Promise(() => {}) : null);
    r = await run(`return await window.api.leaveRun(['d:E', '${g.dests.synced[0].id}'])`);
    check(r.results.find((x) => x.id === 'd:E').error === 'TIMEOUT' && r.results.find((x) => x.id !== 'd:E').ok === true, 'a destination that hangs is marked failed (TIMEOUT) and the others continue');
    L.hooks.fault = null; L.hooks.timeout = 60000;
    await sleep(300);
    check(!files(USB).some((n) => n.endsWith('.part')), 'the hanging write left no temp file');
    r = await run(`return await window.api.leaveRun(['d:Z'])`);
    check(r.results[0].ok === false && r.results[0].error === 'REMOVED', 'a drive that is no longer there is refused (REMOVED)');
    r = await run(`try { return await window.api.leaveRun(['C:/Windows']) } catch (e) { return {bad:true} }`);
    check(r.bad === true || r.ok === false || (r.error && r.error.code === 'INVALID_INPUT'), 'the UI can not send a path: only detected destination ids are accepted');

    // ================= keep the last N (and never touch other files)
    fs.writeFileSync(path.join(USB, 'MyMoney-Backups', 'holiday-photos.txt'), 'keep me'); fs.writeFileSync(path.join(USB, 'MyMoney-Backups', 'MyMoney-backup-notes.mymoney'), 'not ours');
    fs.writeFileSync(path.join(USB, 'important.docx'), 'keep me too');
    for (let i = 0; i < 12; i++) { clock += 61000; await run(`await window.api.leaveRun(['d:E'])`); }
    check(real(USB).length === 10, 'keeps the last 10 backups per destination (' + real(USB).length + ')');
    check(fs.existsSync(path.join(USB, 'MyMoney-Backups', 'holiday-photos.txt')) && fs.existsSync(path.join(USB, 'MyMoney-Backups', 'MyMoney-backup-notes.mymoney')) && fs.existsSync(path.join(USB, 'important.docx')), 'only MyMoney backup files are ever deleted (other files untouched)');
    await run(`await window.api.leaveSet({keep:5})`); clock += 61000; await run(`await window.api.leaveRun(['d:E'])`);
    check(real(USB).length === 5, 'setting "keep 5" prunes to 5');
    await run(`await window.api.leaveSet({keep:0})`); for (let i = 0; i < 3; i++) { clock += 61000; await run(`await window.api.leaveRun(['d:E'])`); }
    check(real(USB).length === 8, 'setting "keep all" deletes nothing');
    await run(`await window.api.leaveSet({keep:10})`);
    check((await run(`try { return await window.api.leaveSet({keep:7}) } catch (e) { return {ok:false} }`)).ok !== true, 'invalid settings are refused');

    // ================= verification of the written file: corrupt copy must be refused
    const newest = path.join(USB, 'MyMoney-Backups', real(USB).pop());
    const good = fs.readFileSync(newest, 'utf8');
    L.hooks.fault = (id, stage) => { if (id === 'd:E' && stage === 'verify') { const f = fs.readdirSync(path.join(USB, 'MyMoney-Backups')).find((n) => n.endsWith('.part')); const p = path.join(USB, 'MyMoney-Backups', f); const b = fs.readFileSync(p); b[b.length - 40] ^= 0xff; fs.writeFileSync(p, b); } };
    clock += 61000; r = await run(`return await window.api.leaveRun(['d:E'])`);
    check(r.results[0].ok === false && r.results[0].error === 'VERIFY' && !files(USB).some((n) => n.endsWith('.part')), 'a corrupted write fails the verification step and is deleted (never renamed)');
    L.hooks.fault = null;
    const stamp = real(USB).length;
    check(real(USB).length === 8 && fs.readFileSync(newest, 'utf8') === good, 'older backups are still intact (' + stamp + ')');

    // ================= other folder
    r = await run(`return await window.api.leaveOther()`);
    check(r.ok && r.dests.other && r.dests.other.path === OTHER, '"Other folder..." picks and remembers a folder');
    clock += 61000; r = await run(`return await window.api.leaveRun([${JSON.stringify(r.dests.other.id)}])`);
    check(r.saved && real(OTHER).length === 1, 'a backup can go to the other folder');

    // ================= restore on a "new PC": list found backups, wrong password, recovery key
    r = await run(`return await window.api.leaveFind()`);
    check(r.ok && r.list.length >= 8 && r.list[0].mtime >= r.list[r.list.length - 1].mtime, 'backups found on drives/synced folders are listed newest first (' + r.list.length + ')');
    const usbCopy = path.join(world, 'to-restore.mymoney'); fs.copyFileSync(path.join(USB, 'MyMoney-Backups', real(USB).pop()), usbCopy);
    fs.writeFileSync(path.join(world, 'rk.txt'), rk);
    check(await run(`const s=await window.api.getAuthStatus(); return !!s`), 'status readable');
    // in-app restore from the list (Settings > Restore)
    await run(`await go('settings'); q('[data-act=restore]').click(); await w(1200)`);
    check(await run(`const t=q('.modal').innerText; return /Restore a backup/.test(t) && /Use this one/.test(t) && /Choose file/.test(t)`), 'Settings > Restore shows the backups found, plus "Choose file..."');
    await run(`UI.closeAllModals()`);

    await run(`await go('settings'); await w(600); const c=q('#set-leave'); c && c.scrollIntoView(); await w(800)`);
    check(await run(`const t=q('#set-leave').innerText; return /Backup when I leave/.test(t) && /Every time data changed|Once a day|Never/.test(t) && /Back up now/.test(t)`), 'Settings has the "Backup when I leave" card (mode, keep count, last backup per place, "Back up now")');
    await shot('settings-card-en-light');
    // ================= Windows shutdown: quick local backup, never a popup
    await run(`const D=App.S.data; D.transactions.push({id:Core.uid(), ts:Date.now(), type:'expense', amount:5, date:Core.today(), accountId:D.accounts[0].id, categoryId:D.categories.find(c=>c.kind==='expense').id, note:'before shutdown', method:'cash'}); user(); await App.h.commit(); await w(800)`);
    app.emit('mymoney-test-sessionend'); await sleep(500);
    const bdir = path.join(userData, 'backups'), sd = fs.existsSync(bdir) ? fs.readdirSync(bdir).filter((n) => n.startsWith('shutdown-')) : [];
    check(sd.length === 1 && !(await popup()), 'Windows shutdown: a quick local backup is written, no popup');
    const sraw = fs.readFileSync(path.join(bdir, sd[0]), 'utf8');
    check(JSON.parse(sraw).kind === 'backup' && !/before shutdown/.test(sraw), 'the shutdown backup is encrypted');
    quit(); await sleep(400);
    check(quitCalls === 1 && !(await popup()), 'while Windows is shutting down the app never blocks (no popup)');
    quitCalls = 0; app.emit('mymoney-test-shutdown-reset');

    // ================= locked app: the backup still works (copies the already-encrypted files, no password)
    await run(`document.querySelector('#logout-btn').click(); await w(700); if (q('#leave-ov')) { q('[data-lv=skip]').click(); await w(900); }`);
    check(await run(`return document.body.classList.contains('locked')`), 'logged out (locked)');
    await run(`await window.api.leaveSet && 0`);
    clock += 61000; r = await run(`return await window.api.leaveRun(['d:E'])`);
    check(r.saved === true && r.results[0].ok, 'locked app: backup written without any password');
    const snapName = real(USB).pop(), snapRaw = fs.readFileSync(path.join(USB, 'MyMoney-Backups', snapName), 'utf8');
    check(JSON.parse(snapRaw).kind === 'snapshot' && !/LeaveSecretNote|second change/.test(snapRaw), 'the locked-app backup is a snapshot of the already-encrypted files (nothing readable)');
    fs.copyFileSync(path.join(USB, 'MyMoney-Backups', snapName), path.join(world, 'snapshot.mymoney'));
    await run(unlock);
    check(await run(`return !document.body.classList.contains('locked')`), 'signed in again');

    // hand over to phase 2 (a brand-new computer) in a child process
    const cp = require('child_process');
    for (const ph of ['2', '3']) {
      const env2 = Object.assign({}, process.env, { E2E_PHASE: ph, E2E_NORMAL: usbCopy, E2E_PW: PW, E2E_RK: rk, E2E_USB: USB });
      delete env2.ELECTRON_RUN_AS_NODE;
      const r2 = cp.spawnSync(process.execPath, shotDir ? [__filename, shotDir] : [__filename], { env: env2, stdio: 'inherit', timeout: 240000 });
      check(r2.status === 0, ph === '2' ? 'new-computer restore of a LOCKED-app backup with the recovery key passed' : 'new-computer restore of a normal backup with the password passed');
    }
    console.log(`LEAVE E2E PASSED (${checks} checks)`); app.exit(0);
  } catch (e) { fail(e && e.stack || e); }
});
