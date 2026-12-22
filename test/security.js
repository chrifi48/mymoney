/**
 * Auth + security end-to-end test inside real Electron (main-process logic, real files, real crypto):
 *   npx electron test/security.js          (npm run test:security)
 * Drives the IPC handlers directly (like a compromised renderer would) and inspects the files on disk.
 * Lockout / auto-lock / retry timers run 1000x faster and scrypt is lowered to 2^14 in this mode only (never in a packaged app).
 * Time is skewed with a Date.now offset so TOTP steps (30 s) and mail retry delays (minutes) can be crossed instantly.
 */
process.env.MYMONEY_TEST = '1';
const { app, BrowserWindow, ipcMain, dialog, powerMonitor } = require('electron');
process.env.MYMONEY_NOTOUR = process.env.MYMONEY_NOTOUR || '1';   // no first-visit guided tours while testing
const path = require('path'), os = require('os'), fs = require('fs'), crypto = require('crypto');

const ud = fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-sec-'));
app.setPath('userData', ud);
const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mymoney-secout-'));
let nextSave = null, nextOpen = null;
dialog.showSaveDialog = async () => ({ canceled: false, filePath: nextSave });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [nextOpen] });
const realNow = Date.now; let skew = 0; Date.now = () => realNow() + skew;
require('../src/main/main.js');
const Core = require('../src/renderer/js/core.js'), TOTP = require('../src/auth/totp.js'), Mailer = require('../src/auth/mailer.js'), K = require('../src/main/vault.js');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (m) => { console.error('FAIL:', m); app.exit(1); };
const check = (c, m) => { if (!c) throw new Error(m); console.log('  ok -', m); };
const F = (n) => path.join(ud, n);
const read = (n) => fs.readFileSync(F(n), 'utf8');
const PW = 'blue tiger jumps over 42 lamps', PW2 = 'green parrot sings under 77 clouds', PW3 = 'silver comet drifts past 19 moons';
const popups = []; app.on('mymoney-test-popup', (type, p) => popups.push({ type, p }));
const sent = []; let mailDown = false;
Mailer.setTransportFactory(() => ({ sendMail: async (m) => { if (mailDown) { const e = new Error('offline'); e.code = 'ENOTFOUND'; throw e; } sent.push(m); }, close() {} }));
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).filter((e) => d !== ud || /^mymoney-|^attachments$|^backups$/.test(e.name)).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

app.whenReady().then(async () => {
  let win; while (!(win = BrowserWindow.getAllWindows()[0])) await sleep(50);
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  await sleep(600);
  const indexUrl = win.webContents.getURL();
  await win.loadURL('about:blank');                                // stop the real UI: from here this test plays the renderer
  const H = ipcMain._invokeHandlers;
  const ev = (url) => ({ sender: win.webContents, senderFrame: { url: url || indexUrl } });
  const call = async (ch, ...a) => { if (ch !== 'auth:lock') await H.get('auth:activity')(ev()); return H.get(ch)(ev(), ...a); };
  const restart = async () => { app.emit('mymoney-test-restart'); await sleep(50); };
  const wipeUd = () => { for (const n of fs.readdirSync(ud).filter((n) => /^mymoney-|^attachments$|^backups$/.test(n))) fs.rmSync(F(n), { recursive: true, force: true }); };
  const err = (r) => (r && r.error && r.error.code) || (r && r.ok ? 'OK' : 'NOERR');
  const state = async () => (await call('auth:status')).state;
  let secret = null;                                               // the TOTP secret of the account under test
  const nextCode = () => { skew += 30000; return TOTP.codeAt(secret, Date.now()); };   // always a fresh step: never a replay
  const doc = () => Core.sampleData(Core.today());

  wipeUd(); await restart();
  try {
    // ---- IPC sender validation
    check(err(await H.get('data:get')(ev('https://evil.example/'))) === 'FORBIDDEN', 'IPC from a foreign URL is refused');
    check(err(await H.get('data:get')({ sender: {}, senderFrame: { url: indexUrl } })) === 'FORBIDDEN', 'IPC from a foreign window is refused');
    check(err(await H.get('data:get')({ sender: win.webContents })) === 'FORBIDDEN', 'IPC without a frame URL is refused');

    // ---- 1. first run: register wizard
    check(await state() === 'register', 'first run: state is "register" and no data file exists');
    check(!fs.existsSync(F('mymoney-data.json')), 'nothing is written to disk before the wizard ends');
    check(err(await call('data:get')) === 'LOCKED' && err(await call('data:save', doc())) === 'LOCKED', 'data is unreachable before login');
    check(err(await call('tfa:begin', {})) === 'LOCKED' && err(await call('mail:test')) === 'LOCKED', 'account actions are unreachable before login');
    for (const [ch, args] of [['leave:set', [{ mode: 'never' }]], ['leave:other', []]]) check(err(await call(ch, ...args)) === 'LOCKED', 'IPC ' + ch + ' (backup-when-leaving settings) is refused while logged out');
    check(err(await call('leave:run', ['C:/Windows'])) === 'INVALID_INPUT' && err(await call('leave:run', [])) === 'INVALID_INPUT' && err(await call('leave:finish', 'x', 'go')) === 'INVALID_INPUT', 'leave:run / leave:finish refuse paths, empty lists and unknown actions even though they work while locked');
    for (const [ch, args] of [['mic:arm', []], ['voice:save', ['AAAA']], ['att:exists', [['a'.repeat(32)]]], ['cloud:get', []], ['cloud:choose', []], ['cloud:set', ['C:/x', true]], ['cloud:now', []], ['ext:open', ['feedback', 'x', 'y']], ['import:open', []]]) check(err(await call(ch, ...args)) === 'LOCKED', 'IPC ' + ch + ' is refused while logged out');
    check((await call('pw:check', 'password123', 'Test', 't@x.com')).common === true, 'password meter flags a common password');
    for (const [pw, why] of [['short1', 'short'], ['password123', 'common'], ['Password1234', 'common'], ['qwertyuiop', 'common'], ['x'.repeat(129), 'long']]) {
      const r0 = await call('reg:create', { name: 'T', email: '', password: pw, hint: '', lang: 'en' });
      check(err(r0) === (why === 'long' ? 'INVALID_INPUT' : 'WEAK'), `weak password blocked (${why})`);
    }
    check(err(await call('reg:create', { name: 'Test', email: '', password: 'testtesttest99!', hint: '', lang: 'en' })) === 'WEAK', 'password containing the name is blocked');
    check(err(await call('reg:create', { name: 'T', email: 'not-an-email', password: PW, hint: '', lang: 'en' })) === 'INVALID_INPUT', 'invalid email rejected');
    check(err(await call('reg:create', { name: 'T', email: '', password: PW, hint: 'my ' + PW + ' hint', lang: 'en' })) === 'HINT', 'hint containing the password rejected');
    let r = await call('reg:create', { name: 'Test User', email: 'user@example.com', password: PW, hint: '', lang: 'en' });
    check(r.ok && /^([A-Z2-9]{4}-){7}[A-Z2-9]{4}$/.test(r.recoveryKey), 'strong password accepted, recovery key shown (8 groups of 4)');
    const rk0 = r.recoveryKey, g = rk0.split('-');
    check(err(await call('reg:totpBegin')) === 'STATE' && err(await call('reg:commit', Core.newData())) === 'STATE', 'cannot skip the recovery-key confirmation');
    check(err(await call('reg:verifyKey', 'AAAA', 'BBBB')) === 'KEY_MISMATCH', 'wrong last two groups refused');
    check((await call('reg:verifyKey', g[6].toLowerCase(), g[7])).ok, 'correct last two groups accepted');
    const b = await call('reg:totpBegin'); secret = b.secret.replace(/\s/g, '');
    check(b.uri.startsWith('otpauth://totp/MyMoney:') && b.uri.includes('secret=' + secret) && b.uri.includes('issuer=MyMoney'), '2FA setup gives an otpauth URI + grouped secret');
    check(err(await call('reg:totpConfirm', '000000')) === 'BAD_CODE', 'a wrong code does not turn 2FA on');
    r = await call('reg:totpConfirm', nextCode()); check(r.ok && r.codes.length === 10 && r.codes.every((c) => /^[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(c)), 'right code turns 2FA on and shows 10 backup codes');
    const codes = r.codes;
    check(!fs.existsSync(F('mymoney-data.json')), 'still nothing on disk before the last step');
    r = await call('reg:commit', Core.newData()); check(r.ok, 'registration committed');
    check(await state() === 'unlocked', 'registered user is logged in');
    const raw = read('mymoney-data.json'), acctRaw = read('mymoney-account.json');
    check(JSON.parse(raw).enc && !raw.includes('transactions') && !raw.includes('Test User'), 'data file is encrypted from the start');
    check(!acctRaw.includes(secret) && !acctRaw.includes('Test User') && !acctRaw.includes('user@example.com'), 'account file is encrypted (no 2FA secret, name or email in clear)');
    check(!read('mymoney-security.json').includes(secret) && !read('mymoney-security.json').includes(PW), 'security file holds no secret and no password');
    check(!walk(ud).some((f) => fs.readFileSync(f).includes(Buffer.from(secret))), '2FA secret appears in no file in clear');
    let d = (await call('data:get')).data; check(d && d.transactions.length === 0, 'the new account starts EMPTY');
    await call('sec:set', { autoLockMin: 0 });                     // timers run 1000x faster in tests

    // ---- data validation (carried over)
    const dc = doc();
    check((await call('data:save', dc)).ok, 'valid document saves');
    check(err(await call('data:save', { transactions: 'x' })) === 'INVALID_INPUT', 'invalid document rejected');
    const bad = JSON.parse(JSON.stringify(dc)); bad.transactions[0].amount = 1e12;
    check(err(await call('data:save', bad)) === 'INVALID_INPUT', 'absurd amount rejected');
    const bad2 = JSON.parse(JSON.stringify(dc)); bad2.transactions[0].accountId = 'nope';
    check(err(await call('data:save', bad2)) === 'INVALID_INPUT', 'dangling reference rejected');
    const evil = JSON.parse(JSON.stringify(dc)); evil.settings.pinHash = 'x'; evil.__proto__x = 1; evil.transactions[0].note = '<img src=x onerror=alert(1)>';
    await call('data:save', evil); d = (await call('data:get')).data;
    check(!JSON.stringify(d).includes('pinHash') && !('__proto__x' in d), 'unknown fields are dropped on save');
    check(d.transactions[0].note.includes('<img'), 'note stored verbatim (escaped at display time)');
    check(fs.existsSync(F('mymoney-data.json.bak')) && !read('mymoney-data.json.bak').includes('transactions'), 'encrypted .bak safety copy exists');
    const csv = Core.toCSV([['=1+1', '+SUM(A1)', '-2+3', '@x', '\t=1', '\r=1', 'ok']]);
    check(csv.split(',').slice(0, 6).every((c) => c.replace(/^"/, '').startsWith("'")), 'CSV: = + - @ TAB CR prefixes are neutralised');

    // ---- 2. login with password + 2FA
    await call('auth:logout'); await restart();
    check(await state() === 'login', 'after restart: login screen');
    check((await call('auth:status')).name === 'Test User', 'login screen knows the display name (for "Welcome back")');
    check(err(await call('data:get')) === 'LOCKED', 'data is unreachable while logged out');
    r = await call('auth:unlock', 'wrong password here'); check(err(r) === 'BAD_SECRET' && r.error.attemptsLeft === 4, 'wrong password refused, attempts counted');
    r = await call('auth:unlock', PW); check(r.ok && r.need2fa === true, 'right password asks for the 2FA code');
    check(await state() === 'twofa' && err(await call('data:get')) === 'LOCKED', 'password alone does not open the data when 2FA is on');
    r = await call('auth:verify2fa', '123456'); check(err(r) === 'BAD_CODE' && r.error.attemptsLeft === 4, 'wrong 2FA code refused');
    const good = nextCode();
    r = await call('auth:verify2fa', good); check(r.ok && r.since.failed >= 2, 'right code logs in; "since your last visit" counts the failures');
    check((await call('data:get')).ok, 'data is reachable after the second factor');
    await call('auth:logout'); await restart();
    r = await call('auth:unlock', PW); check(r.need2fa, 'password OK again');
    check(err(await call('auth:verify2fa', good)) === 'BAD_CODE', 'replay: the same code is refused a second time');
    await call('auth:abort2fa'); check(await state() === 'login', 'abort returns to the password step');
    await call('auth:unlock', PW); skew += 60000;                  // PC 30 s ahead of the phone: still accepted
    check((await call('auth:verify2fa', TOTP.codeAt(secret, Date.now() - 30000))).ok, '30 s clock drift is tolerated');
    await call('auth:logout'); await restart();
    await call('auth:unlock', PW); skew += 60000;
    check(err(await call('auth:verify2fa', TOTP.codeAt(secret, Date.now() - 120000))) === 'BAD_CODE', '2 minutes of drift is refused');
    for (let i = 0; i < 3; i++) await call('auth:verify2fa', '000000');
    r = await call('auth:verify2fa', '111111');
    check(err(r) === 'BAD_CODE' && r.error.back === true && await state() === 'login', '5 wrong 2FA codes send the user back to the password step');
    await sleep(300);

    // ---- backup codes work once
    await call('auth:unlock', PW);
    r = await call('auth:verifyBackup', codes[0].toLowerCase()); check(r.ok && r.usedBackup && r.left === 9, 'a backup code logs in (9 left)');
    check(popups.some((p) => p.type === 'backup_used'), 'using a backup code raises a popup');
    await call('auth:logout'); await restart(); await call('auth:unlock', PW);
    check(err(await call('auth:verifyBackup', codes[0])) === 'BAD_CODE', 'the same backup code does not work a second time');
    check(!read('mymoney-account.json').includes(codes[1].replace('-', '')), 'backup codes are not stored in clear');

    // ---- lockout (5 wrong passwords), persistence and tamper detection
    await restart(); await sleep(300); popups.length = 0;
    for (let i = 0; i < 4; i++) check(err(await call('auth:unlock', 'nope nope nope ' + i)) === 'BAD_SECRET', 'wrong password #' + (i + 1));
    r = await call('auth:unlock', 'nope nope nope 5'); check(r.ok === false, 'wrong password #5');
    check(popups.some((p) => p.type === 'lockout'), 'lockout raises a security popup');
    r = await call('auth:unlock', PW); check(err(r) === 'LOCKED_OUT' && r.error.waitMs > 0, 'lockout after 5 failures (even the right password is refused)');
    check(JSON.parse(read('mymoney-security.json')).lock.fails >= 5, 'failure counter is persisted on disk (with an HMAC)');
    await restart(); check((await call('auth:status')).attemptsLeft === 0, 'restarting the app does not reset the counter');
    await sleep(300);
    const secFile = JSON.parse(read('mymoney-security.json')); secFile.lock.fails = 0; secFile.lock.until = 0; fs.writeFileSync(F('mymoney-security.json'), JSON.stringify(secFile));
    await restart(); r = await call('auth:status'); check(r.tampered === true && r.waitMs > 0, 'editing the counter file triggers the maximum wait');
    await sleep(1100);
    r = await call('auth:unlock', PW); check(r.ok && r.need2fa, 'login works again after the wait');
    r = await call('auth:verify2fa', nextCode()); check(r.ok, '2FA ok');
    check(r.since.lockouts >= 1, '"since your last visit" reports the lockout');
    r = await call('log:get'); check(r.ok && ['login.ok', 'login.failed', 'tfa.failed', 'backup.used', 'lockout', 'lockout.tamper', 'account.created', 'tfa.on'].every((t) => r.log.some((e) => e.type === t)), 'activity log has login, failures, backup code, lockout, tamper, account events');
    check(!/[A-Z2-9]{8}|\d{6}/.test(JSON.stringify(r.log.map((e) => e.meta))), 'activity log holds no codes or secrets');

    // ---- 3. email alerts
    r = await call('mail:password', 'abcd efgh ijkl mnop', { password: 'bad bad bad bad' }); check(err(r) === 'BAD_SECRET', 'changing email settings needs the password'); await sleep(100);
    r = await call('mail:password', 'abcd efgh ijkl mnop', { password: PW }); check(err(r) === 'INVALID_INPUT' || err(r) === 'BAD_CODE', '... and a 2FA code when 2FA is on');
    sent.length = 0; r = await call('mail:password', 'abcd efgh ijkl mnop', { password: PW, code: nextCode() });
    check(r.ok && sent.length === 1 && sent[0].to === 'user@example.com', 'App Password saved: a test email was sent at once');
    const sc = (await call('sec:get')).sec; check(sc.mail.enabled && sc.mail.hasPass && JSON.stringify(sc).indexOf('abcdefghijklmnop') < 0, 'settings show the password is set but never return it');
    check(!walk(ud).some((f) => fs.readFileSync(f).includes(Buffer.from('abcdefghijklmnop'))), 'the App Password is in no file in clear');
    sent.length = 0; popups.length = 0;
    await call('auth:logout'); await restart(); await sleep(300);
    for (let i = 0; i < 5; i++) await call('auth:unlock', 'wrong wrong wrong ' + i);
    await sleep(300);
    check(sent.length >= 1, 'security email sent after 5 failed logins');
    check(sent.every((m) => !m.text.includes(PW) && !/\b\d{6}\b/.test(m.text) && !m.text.includes(rk0)), 'emails contain no password, code or recovery key');
    await sleep(500); sent.length = 0;
    await call('auth:unlock', PW); r = await call('auth:verifyBackup', codes[2]); check(r.ok, 'login with another backup code');
    await sleep(300); check(sent.length >= 1, 'email when a backup code is used');
    mailDown = true; sent.length = 0; await call('auth:logout'); await restart(); await sleep(100);
    await call('auth:unlock', PW); r = await call('auth:verifyBackup', codes[3]); await sleep(300);
    check(sent.length === 0 && (await call('sec:get')).sec.mail.pending >= 1, 'no internet: the email waits in the retry queue');
    mailDown = false; skew += 10 * 60e3; await sleep(500);
    check(sent.length >= 1, 'the queued email is sent after the retry delay');
    const n1 = sent.length; await sleep(400); check(sent.length === n1, 'it is never sent twice');

    // ---- 4. change password, recovery key regeneration, wrong re-auth
    r = await call('acct:changePassword', { password: PW, code: nextCode() }, 'password123'); check(err(r) === 'WEAK', 'new weak password refused');
    r = await call('acct:changePassword', { password: PW, code: '000000' }, PW2); check(err(r) === 'BAD_CODE', 'password change needs a valid 2FA code');
    r = await call('acct:changePassword', { password: PW, code: nextCode() }, PW2); check(r.ok, 'password changed');
    check(popups.some((p) => p.type === 'pwchanged'), 'password change raises a popup');
    r = await call('rk:regen', { password: PW2, code: nextCode() }); check(r.ok && /^([A-Z2-9]{4}-){7}[A-Z2-9]{4}$/.test(r.recoveryKey) && r.recoveryKey !== rk0, 'a new recovery key can be generated');
    const rk1 = r.recoveryKey;
    await call('auth:logout'); await restart(); await sleep(100);
    check(err(await call('auth:unlock', PW)) === 'BAD_SECRET', 'the old password no longer works'); await sleep(100);

    // ---- 5. forgot password (recovery key), with 2FA on
    r = await call('auth:recover', rk0); check(err(r) === 'BAD_SECRET', 'the OLD recovery key no longer works'); await sleep(100);
    r = await call('auth:recover', rk1.toLowerCase().replace(/-/g, ' ')); check(r.ok && r.mustReset, 'recovery key (typed loosely) unlocks the reset step');
    check(await state() === 'reset' && err(await call('data:get')) === 'LOCKED', 'data stays locked until a new password is set');
    check(err(await call('auth:resetPassword', 'password123')) === 'WEAK', 'reset: weak password refused');
    r = await call('auth:resetPassword', PW3); check(r.ok && r.need2fa && /^([A-Z2-9]{4}-){7}[A-Z2-9]{4}$/.test(r.recoveryKey) && r.recoveryKey !== rk1, 'new password set; a NEW recovery key is generated; 2FA still required');
    const rk2 = r.recoveryKey; check(err(await call('data:get')) === 'LOCKED', 'still locked until the 2FA code is given');
    r = await call('auth:verify2fa', nextCode()); check(r.ok, 'recovery flow finishes with the 2FA code');
    check(popups.some((p) => p.type === 'recovery'), 'recovery-key use raises a popup');

    // ---- 6. lost phone + lost backup codes
    await call('auth:logout'); await restart(); await sleep(100);
    r = await call('auth:lostPhone', rk2, 'wrong password!!'); check(err(r) === 'BAD_SECRET', 'lost-phone flow refuses a wrong password'); await sleep(100);
    r = await call('auth:lostPhone', rk2, PW3); check(r.ok && r.recoveryKey !== rk2, 'recovery key + password turn 2FA off and give a new recovery key');
    check((await call('sec:get')).sec.twofa === false, '2FA is off now');
    check(popups.some((p) => p.type === 'tfa_off'), 'turning 2FA off raises a popup');
    await call('auth:logout'); await restart(); r = await call('auth:unlock', PW3); check(r.ok && !r.need2fa, 'login now needs only the password');

    // ---- 7. 2FA from Settings: enable, regenerate codes, disable
    r = await call('tfa:begin', { password: 'wrong wrong wrong' }); check(err(r) === 'BAD_SECRET', 'turning 2FA on needs the password'); await sleep(100);
    r = await call('tfa:begin', { password: PW3 }); check(r.ok && r.uri.startsWith('otpauth://'), '2FA setup from Settings'); secret = r.secret.replace(/\s/g, '');
    check(err(await call('tfa:confirm', '000000')) === 'BAD_CODE', 'wrong confirmation code refused');
    r = await call('tfa:confirm', nextCode()); check(r.ok && r.codes.length === 10, '2FA on again with 10 new codes');
    r = await call('tfa:regen', { password: PW3, code: nextCode() }); check(r.ok && r.codes.length === 10, 'backup codes regenerated');
    check(err(await call('tfa:disable', { password: PW3, code: '000000' })) === 'BAD_CODE', 'turning 2FA off needs a valid code');
    r = await call('tfa:disable', { password: PW3, code: nextCode() }); check(r.ok && (await call('sec:get')).sec.twofa === false, '2FA turned off with password + code');

    // ---- 8. trusted computer
    if ((await call('auth:status')).safeAvailable) {
      const x = await call('tfa:begin', { password: PW3 }); secret = x.secret.replace(/\s/g, ''); await call('tfa:confirm', nextCode());
      await call('auth:logout'); await restart(); await call('auth:unlock', PW3);
      r = await call('auth:verify2fa', nextCode(), true); check(r.ok, 'login with "trust this computer"');
      check((await call('sec:get')).sec.trustedCount === 1, 'one trusted computer is registered');
      await call('auth:logout'); await restart(); r = await call('auth:unlock', PW3); check(r.ok && !r.need2fa, 'trusted computer skips the 2FA step');
      check(!/"trustTok":"[0-9a-f]{64}"/.test(read('mymoney-security.json')), 'trust token is protected by the OS (not stored as plain hex)');
      await call('trust:revoke'); await call('auth:logout'); await restart(); r = await call('auth:unlock', PW3); check(r.need2fa === true, 'revoking the trusted computer brings the 2FA step back');
      await call('auth:verify2fa', nextCode());
    } else console.log('  skip - trusted computer (no OS secure storage on this machine)');

    // ---- 9. quick unlock PIN, auto-lock, session length, OS lock
    check(err(await call('quick:set', '12', PW3)) === 'INVALID_INPUT', 'quick PIN must be 4-8 digits');
    check((await call('quick:set', '4821', PW3)).ok, 'quick PIN set');
    check(!walk(ud).some((f) => !f.includes('attachments') && fs.readFileSync(f).includes(Buffer.from('"4821"'))), 'quick PIN is stored nowhere on disk');
    await call('auth:lock'); r = await call('auth:status'); check(r.state === 'login' && r.quick === true, 'lock keeps quick unlock available (memory only)');
    check(err(await call('auth:quickUnlock', '0000')) === 'BAD_SECRET', 'wrong quick PIN refused'); await sleep(100);
    r = await call('auth:quickUnlock', '4821'); check(r.ok, 'quick PIN unlocks after a lock (no 2FA step in the same session)');
    await call('auth:lock'); await restart(); check((await call('auth:status')).quick === false, 'after a restart the quick PIN is gone: full password + 2FA needed');
    r = await call('auth:unlock', PW3); check(r.need2fa, 'full login needs password + 2FA'); await call('auth:verify2fa', nextCode());
    check((await call('sec:set', { autoLockMin: 1, privateNotifications: true, sessionMaxHours: 8 })).ok, 'security settings saved');
    check(err(await call('sec:set', { autoLockMin: 7 })) === 'INVALID_INPUT' && err(await call('sec:set', { evil: 1 })) === 'INVALID_INPUT', 'bad settings rejected');
    await H.get('auth:activity')(ev()); await sleep(400);
    check(await state() === 'login', 'auto-lock after inactivity'); await sleep(100);
    await call('auth:unlock', PW3); await call('auth:verify2fa', nextCode()); await call('sec:set', { autoLockMin: 0 });
    powerMonitor.emit('lock-screen'); await sleep(50); check(await state() === 'login', 'lock when the OS session locks');
    await call('auth:unlock', PW3); await call('auth:verify2fa', nextCode()); powerMonitor.emit('suspend'); await sleep(50); check(await state() === 'login', 'lock on sleep / suspend');
    await call('auth:unlock', PW3); await call('auth:verify2fa', nextCode());
    check((await call('quick:set', '4821', PW3)).ok, 'quick PIN set again'); skew += 9 * 3600e3; await sleep(400);
    check(await state() === 'login' && (await call('auth:status')).quick === false, 'session length (8 h) expired: full login required, quick PIN cleared');
    await call('auth:unlock', PW3); await call('auth:verify2fa', nextCode()); await call('sec:set', { sessionMaxHours: 0, autoLockMin: 0 });

    // ---- 10. tamper detection + restore from .bak (carried over)
    await call('data:save', doc());
    const env = JSON.parse(read('mymoney-data.json')); const bb = Buffer.from(env.enc.ct, 'base64'); bb[10] ^= 1; env.enc.ct = bb.toString('base64');
    fs.writeFileSync(F('mymoney-data.json'), JSON.stringify(env));
    r = await call('data:get'); check(err(r) === 'DAMAGED' && r.error.canRestore === true, 'a modified encrypted file is detected (GCM tag) and offers the backup');
    check((await call('data:restoreBak')).ok && (await call('data:get')).ok, 'restore from the last good backup works');
    check(fs.readdirSync(ud).some((n) => n.includes('.damaged-')), 'the damaged file is kept aside, not deleted');
    const acc = JSON.parse(read('mymoney-account.json')); const ab = Buffer.from(acc.enc.ct, 'base64'); ab[3] ^= 1; acc.enc.ct = ab.toString('base64'); fs.writeFileSync(F('mymoney-account.json'), JSON.stringify(acc));
    await call('auth:logout'); await restart(); r = await call('auth:unlock', PW3); check(r.ok, 'a damaged account file falls back to its .bak copy');
    if (r.need2fa) await call('auth:verify2fa', nextCode());

    // ---- backups (carried over; the backup secret is the account password)
    nextSave = path.join(out, 'b.mymoney'); r = await call('backup:export');
    check(r.ok && r.encrypted && !fs.readFileSync(nextSave, 'utf8').includes('transactions'), 'backup file is encrypted');
    nextOpen = nextSave; r = await call('backup:pick'); check(r.ok && r.encrypted, 'backup picked (needs the password)');
    let r2 = await call('backup:decrypt', r.token, 'wrong secret!'); check(err(r2) === 'BAD_SECRET', 'backup refuses a wrong password'); await sleep(100);
    r2 = await call('backup:decrypt', r.token, PW3); check(r2.ok && r2.preview.transactions > 100, 'backup decrypts and previews');
    check((await call('backup:apply', r2.token)).ok, 'backup applies');
    check(err(await call('backup:apply', r2.token)) !== 'OK', 'a staging token cannot be used twice');
    r = await call('log:get'); check(r.log.some((e) => e.type === 'data.export') && r.log.some((e) => e.type === 'data.restored'), 'export and restore are in the activity log');
    const eb = JSON.parse(fs.readFileSync(nextSave, 'utf8')); const cb = Buffer.from(eb.enc.ct, 'base64'); cb[5] ^= 1; eb.enc.ct = cb.toString('base64');
    const tampered = path.join(out, 't.mymoney'); fs.writeFileSync(tampered, JSON.stringify(eb)); nextOpen = tampered;
    r = await call('backup:pick'); r2 = await call('backup:decrypt', r.token, PW3); check(err(r2) === 'DAMAGED', 'a tampered backup is refused');
    const junk = path.join(out, 'j.mymoney'); fs.writeFileSync(junk, '{"hello":1}'); nextOpen = junk;
    check(err(await call('backup:pick')) === 'INVALID_FILE', 'a random JSON file is not accepted as a backup');

    // ---- attachments (carried over)
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64, 7)]);
    const goodPng = path.join(out, 'r.png'); fs.writeFileSync(goodPng, png); nextOpen = goodPng;
    r = await call('att:add'); check(r.ok && r.att.mime === 'image/png', 'real PNG accepted');
    const f = fs.readFileSync(path.join(ud, 'attachments', r.att.id + '.att'));
    check(f.slice(0, 4).toString() === 'MMA1' && !f.includes(png.slice(8, 20)), 'attachment is encrypted on disk');
    check((await call('att:get', r.att.id)).b64 === png.toString('base64'), 'attachment reads back identical');
    const fake = path.join(out, 'fake.png'); fs.writeFileSync(fake, '<html><script>alert(1)</script></html>'); nextOpen = fake;
    check(err(await call('att:add')) === 'INVALID_FILE', 'fake .png (HTML inside) is rejected by magic bytes');
    const big = path.join(out, 'big.pdf'); fs.writeFileSync(big, Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(21 * 1024 * 1024)])); nextOpen = big;
    check(err(await call('att:add')) === 'TOO_BIG', 'file over 20 MB is rejected');
    check(err(await call('att:get', '../../etc/passwd'.padEnd(32, 'x'))) !== 'OK', 'attachment id cannot traverse paths');
    const pdf = path.join(out, 'r.pdf'); fs.writeFileSync(pdf, '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'); nextOpen = pdf;
    r = await call('att:add'); check(r.ok && r.att.mime === 'application/pdf', 'PDF accepted');
    r2 = await call('att:view', r.att.id); check(r2.ok, 'PDF viewer window opens');
    const vw = BrowserWindow.getAllWindows().find((w) => w !== win);
    for (let i = 0; i < 40 && vw.webContents.isLoading(); i++) await sleep(100);
    check(vw && vw.webContents.getURL().startsWith('mymoney-view://') && !vw.webContents.isLoading(), 'viewer loaded the PDF from the private scheme');
    check(err(await call('att:view', 'x'.repeat(32))) !== 'OK', 'viewer refuses unknown ids');
    nextOpen = goodPng; r = await call('att:add'); check(err(await call('att:view', r.att.id)) === 'INVALID_INPUT', 'images are not sent to the PDF viewer');
    vw.destroy();

    // ---- 10b. gold migration of an OLD document (data version 0): backup first, verify, roll back on failure
    const oldDoc = () => { const x = Core.sampleData(Core.today()); delete x.gold; x.accounts = x.accounts.filter((a) => a.id !== 'a_gold'); x.accounts.push({ id: 'a_oldg', name: 'My gold', type: 'asset', opening: 15000, color: '#d4a017' }); x.transactions[0].note = 'GOLDMIG-MARKER'; return x; };
    check((await call('data:save', oldDoc())).ok, 'an old-style document (gold version 0) is saved');
    fs.rmSync(F('backups'), { recursive: true, force: true }); fs.writeFileSync(F('backups'), 'not a folder');       // makes the safety backup impossible
    const rawBefore = fs.readFileSync(F('mymoney-data.json'));
    r = await call('data:get'); check(r.ok && r.migration === 'failed' && r.data.gold.v === 0 && r.data.accounts.find((a) => a.id === 'a_oldg').type === 'asset', 'gold migration fails safely when the backup cannot be made: data returned unchanged');
    check(fs.readFileSync(F('mymoney-data.json')).equals(rawBefore), 'ROLLBACK: the data file is byte-for-byte what it was');
    fs.rmSync(F('backups'), { force: true });
    r = await call('data:get'); check(r.ok && r.migration === 'migrated' && r.data.gold.v === 1, 'gold migration succeeds once the backup is possible');
    const ga = r.data.accounts.find((a) => a.id === 'a_oldg'); check(ga.type === 'gold' && ga.legacy === true && ga.opening === 15000, 'old asset account is now a Gold account keeping its old amount');
    const pg = fs.readdirSync(F('backups')).filter((n) => n.startsWith('pre-gold-')); check(pg.length === 1, 'a pre-gold backup file was created');
    check(!fs.readFileSync(F('backups/' + pg[0]), 'utf8').includes('GOLDMIG-MARKER'), 'the pre-gold backup is encrypted');
    nextOpen = F('backups/' + pg[0]); r = await call('backup:pick'); r2 = await call('backup:decrypt', r.token, PW3); check(r2.ok && r2.preview.transactions > 100, 'the pre-gold backup opens with the password and holds the old data');
    r = await call('data:get'); check(r.migration === 'none', 'migration runs only once');
    check(!JSON.stringify(Object.values(walk(ud)).map((f) => path.basename(f))).includes('plain'), 'no plain files appear');
    check((await call('data:save', Core.sampleData(Core.today()))).ok, 'a document with the new gold model saves (items, prices, moves)');

    // ---- 11. MIGRATION of existing (old version) data
    const migDoc = () => { const x = Core.sampleData(Core.today()); x.transactions[0].note = 'MIGRATE-MARKER-ZZ'; return x; };
    const legacySetup = (pin) => {
      wipeUd(); const j = migDoc(); fs.writeFileSync(F('mymoney-data.json'), JSON.stringify(j)); fs.writeFileSync(F('mymoney-data.json.bak'), JSON.stringify(j));
      fs.mkdirSync(F('backups'), { recursive: true }); fs.writeFileSync(F('backups/auto-old.json'), JSON.stringify(j));
      fs.mkdirSync(F('attachments'), { recursive: true });
      if (pin) { const salt = crypto.randomBytes(16); fs.writeFileSync(F('mymoney-security.json'), JSON.stringify({ pin: { salt: salt.toString('hex'), hash: crypto.scryptSync(pin, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }).toString('hex'), N: 1 << 15, r: 8, p: 1 } })); }
      return j;
    };
    // A: old plain data, no PIN -> migrate, keep everything
    let orig = legacySetup(null); await restart();
    r = await call('auth:status'); check(r.state === 'migrate' && r.legacy === 'plain' && r.legacyOk === true, 'old plain data is detected: migrate (no PIN needed)');
    check(err(await call('data:get')) === 'LOCKED', 'old data is not readable through the API before the account exists');
    r = await call('reg:create', { name: 'Old User', email: '', password: PW, hint: '', lang: 'fr' }); const g2 = r.recoveryKey.split('-'); await call('reg:verifyKey', g2[6], g2[7]);
    r = await call('reg:commit'); check(r.ok, 'migration committed');
    d = (await call('data:get')).data; check(d.transactions.length === orig.transactions.length && d.transactions[0].note === 'MIGRATE-MARKER-ZZ', 'ALL old data is intact after migration');
    check(!walk(ud).some((f) => fs.readFileSync(f).includes(Buffer.from('MIGRATE-MARKER-ZZ'))), 'no plaintext copy of the old data is left anywhere (data, .bak, backups)');
    check(fs.readdirSync(F('backups')).some((n) => n.startsWith('pre-account-')), 'a safety backup was made before migrating');
    check(!fs.existsSync(F('mymoney-data.json.plain-old')), 'the old plain file was removed after verification');
    // B: old plain data with PIN
    orig = legacySetup('4821'); await restart();
    r = await call('auth:status'); check(r.state === 'migrate' && r.legacyPin === true && r.legacyOk === false, 'old PIN is required before migrating');
    check(err(await call('reg:create', { name: 'Old', email: '', password: PW, hint: '', lang: 'en' })) === 'LOCKED', 'cannot migrate without proving the old PIN');
    check(err(await call('auth:legacyUnlock', '0000')) === 'BAD_SECRET', 'wrong old PIN refused'); await sleep(100);
    check((await call('auth:legacyUnlock', '4821')).ok, 'right old PIN accepted');
    r = await call('reg:create', { name: 'Old', email: '', password: PW, hint: '', lang: 'en' }); const g3 = r.recoveryKey.split('-'); await call('reg:verifyKey', g3[6], g3[7]);
    // C: forced failure -> automatic rollback, data untouched
    const before = fs.readFileSync(F('mymoney-data.json'));
    fs.mkdirSync(F('mymoney-account.json'));                       // makes the last write step fail
    r = await call('reg:commit'); check(err(r) === 'MIGRATION', 'migration failure is reported');
    check(fs.readFileSync(F('mymoney-data.json')).equals(before), 'ROLLBACK: the old data file is exactly as it was');
    check(!fs.existsSync(F('mymoney-data.json.enc-new')) && !fs.existsSync(F('mymoney-data.json.plain-old')), 'ROLLBACK: no half-written files left');
    fs.rmSync(F('mymoney-account.json'), { recursive: true });
    r = await call('reg:commit'); check(r.ok, 'after fixing the problem, the migration succeeds on retry');
    d = (await call('data:get')).data; check(d.transactions.length === orig.transactions.length, 'data complete after the retry');
    // D: a legacy encrypted file (older "encryption" feature): its password is the old password
    wipeUd(); { const hdr = { kdf: { name: 'scrypt', N: K.KDF.N, r: 8, p: 1 } }; const dk = K.newDek(); hdr.wraps = { pw: await K.wrapDek(dk, 'old encryption password', hdr.kdf), rk: await K.wrapDek(dk, K.generateRecoveryKey(), hdr.kdf) };
      fs.writeFileSync(F('mymoney-data.json'), K.encryptDoc(dk, hdr, JSON.stringify(migDoc()))); }
    await restart(); r = await call('auth:status'); check(r.state === 'migrate' && r.legacy === 'enc' && r.legacyOk === false, 'old encrypted file: old password required');
    check(err(await call('auth:legacyUnlock', 'wrong')) === 'BAD_SECRET', 'wrong old password refused'); await sleep(100);
    check((await call('auth:legacyUnlock', 'old encryption password')).ok, 'old password accepted');
    r = await call('reg:create', { name: 'Enc User', email: '', password: PW, hint: '', lang: 'en' }); const g4 = r.recoveryKey.split('-'); await call('reg:verifyKey', g4[6], g4[7]);
    check((await call('reg:commit')).ok && (await call('data:get')).data.transactions[0].note === 'MIGRATE-MARKER-ZZ', 'old encrypted data migrated with its content intact');

    // ---- 12. NOTIFICATIONS: engine in the main process, centre inside the encrypted account file, privacy, e-mail channel
    const notifs = []; app.on('mymoney-test-notif', (p) => notifs.push(p));
    wipeUd(); await restart(); await sleep(100);
    check(err(await call('notif:get')) === 'LOCKED' && err(await call('notif:list')) === 'LOCKED' && err(await call('notif:set', {})) === 'LOCKED', 'notification API is unreachable before login');
    r = await call('reg:create', { name: 'Nina', email: 'nina@example.com', password: PW, hint: '', lang: 'en' }); const g12 = r.recoveryKey.split('-'); await call('reg:verifyKey', g12[6], g12[7]);
    const td = new Date(), at = (h, mi, add = 0) => new Date(td.getFullYear(), td.getMonth(), td.getDate() + add, h, mi).getTime();
    skew = at(8, 31) - realNow();                                                  // the clock of this section: 08:31 today (no midnight surprises, snooze counts from the same clock)
    const rec = (id, note, amount, add) => ({ id, type: 'expense', amount, categoryId: 'c_bills', accountId: 'a_bank', note, method: 'bank', day: new Date(at(9, 0, add)).getDate(), start: '2020-01-01', end: '', lastGenerated: null, isSalary: false });
    const nd = Core.newData(); nd.settings.notifications = false; nd.recurring.push(rec('rb1', 'Secret Landlord', 4321, 0));
    check((await call('reg:commit', nd)).ok, 'registered'); await call('sec:set', { autoLockMin: 0 });
    // an EXISTING user (settings file from before this version: no "notif" block) who had desktop reminders OFF
    await call('auth:logout'); const secF12 = JSON.parse(read('mymoney-security.json')); delete secF12.notif; fs.writeFileSync(F('mymoney-security.json'), JSON.stringify(secF12)); await restart();
    r = await call('auth:unlock', PW); check(r.ok && r.notif && r.notif.whatsNew === require('../package.json').version, 'after an update the page is told to show "What\'s new"');
    await call('data:get');
    let ng = await call('notif:get'); check(ng.ok && ng.settings.master === false, 'old "reminders off" setting becomes the master switch (migration)');
    check(ng.settings.trayKeep === true && ng.settings.startWithOs === false && ng.settings.quiet.from === '22:00' && ng.settings.quiet.to === '08:00' && ng.settings.maxPopups === 5 && ng.settings.privatePopup === true, 'defaults: tray ON, start-with-computer OFF, quiet 22:00-08:00, max 5 popups, private ON');
    check((await call('notif:set', { master: true })).ok, 'notifications switched on');
    check(err(await call('notif:set', 'x')) === 'INVALID_INPUT' && err(await call('notif:delete', 'zz')) === 'INVALID_INPUT' && err(await call('notif:dnd', 'weird')) === 'INVALID_INPUT' && err(await call('notif:list', { cat: 'hack' })) === 'INVALID_INPUT' && err(await call('notif:snooze', 'a'.repeat(16), 'soon')) === 'INVALID_INPUT', 'invalid notification arguments are refused');
    await call('notif:set', { quiet: { from: '99:99' }, maxPopups: 100000, types: { evil: { on: true }, bill_pre: { days: 999, time: 'x' } }, display: 'x' });
    ng = (await call('notif:get')).settings; check(ng.quiet.from === '22:00' && ng.maxPopups === 5 && !ng.types.evil && ng.types.bill_pre.days === 60 && ng.types.bill_pre.time === undefined && ng.display === 'both', 'settings are re-validated in the main process');
    await call('notif:reset');
    notifs.length = 0; let tk = await call('notif:tick', at(9, 5));
    check(tk.res.items.some((i) => i.type === 'bill_due') && notifs.length >= 1, 'a bill due today produces a notification at 09:00');
    check(notifs.every((p) => !p.body.includes('Secret Landlord') && !p.body.includes('4321') && !p.title.includes('Secret')), 'the popup is private (no name, no amount)');
    let lst = await call('notif:list'); const itB = lst.items.find((i) => i.type === 'bill_due');
    check(itB && itB.params.name === 'Secret Landlord' && itB.params.amt === 4321 && lst.unread >= 1, 'the centre keeps the details (unlocked) and counts unread');
    check(!read('mymoney-account.json').includes('Secret Landlord') && !read('mymoney-account.json').includes('bill_due') && !read('mymoney-security.json').includes('Secret Landlord') && !read('mymoney-security.json').includes('rb1') && !read('mymoney-security.json').includes('4321'), 'the centre is encrypted in the account file; the settings file holds no names, amounts or ids');
    { const nx = JSON.parse(read('mymoney-security.json')).notif; check(nx.cache.length >= 1 && nx.cache.every((e) => /^h:[a-f0-9]{12}$/.test(e.key) && Object.keys(e.params).every((k) => ['n', 'days', 'pct', 'ver'].includes(k))), 'the saved calendar (for a locked app) has only types, times and hashed ids'); }
    notifs.length = 0; tk = await call('notif:tick', at(9, 6)); check(tk.res.items.length === 0 && notifs.length === 0, 'the same notification is never sent twice');
    check((await call('notif:read', itB.id)).ok && (await call('notif:list')).items.find((i) => i.id === itB.id).read === true, 'mark as read');
    check((await call('notif:snooze', itB.id, '1h')).ok, 'snooze');
    const snoozeAt = Date.now() + 61 * 60e3;                                       // snooze counts from the real clock; skip the check in the last 2 hours of a day
    tk = await call('notif:tick', at(9, 30)); check(!tk.res.items.some((i) => i.type === 'bill_due'), 'snoozed: not shown for an hour');
    if (new Date(snoozeAt).getDate() === td.getDate()) { tk = await call('notif:tick', snoozeAt); check(tk.res.items.some((i) => i.type === 'bill_due'), 'snoozed: it comes back after the hour'); } else console.log('  ok - (snooze comeback check skipped: too close to midnight)');
    // locked: private text, no actions, merged after login
    const dd = (await call('data:get')).data; dd.recurring.push(rec('rb2', 'Water Co', 99, 0)); check((await call('data:save', dd)).ok, 'second bill saved');
    await call('auth:lock'); await sleep(50); notifs.length = 0;
    tk = await call('notif:tick', at(11, 0)); check(tk.res.items.some((i) => i.type === 'bill_due' && i.priv === true), 'locked app: the reminder still fires (calendar kept in memory)');
    check(notifs.length >= 1 && notifs.every((p) => !/Water|99/.test(p.body + p.title)), 'locked app: private text only');
    r = await call('auth:unlock', PW); check(r.ok && r.notif !== undefined, 'login (the page also learns about What\'s new / a clicked popup)');
    lst = await call('notif:list'); check(lst.items.some((i) => i.priv === true && i.type === 'bill_due' && !i.act), 'notifications made while locked appear in the centre after login (private)');
    check((await call('notif:dnd', '1h')).ok && (await call('notif:get')).quiet === true && (await call('notif:dnd', 'off')).ok, 'Do Not Disturb');
    // e-mail channel (existing Gmail module)
    r = await call('mail:password', 'abcd efgh ijkl mnop', { password: PW }); check(r.ok, 'App Password saved'); sent.length = 0;
    const d3 = (await call('data:get')).data; d3.recurring.push(rec('rb3', 'Gas Corp', 55, 1)); await call('data:save', d3);
    tk = await call('notif:tick', at(12, 0)); await sleep(800);
    const nm = sent.filter((m) => /Bill due tomorrow/.test(m.subject));
    check(nm.length === 1 && !/Gas Corp|55/.test(nm[0].text + nm[0].html) && !/<img|http/i.test(nm[0].html), 'e-mail "bill due tomorrow" is sent, private, no images or links');
    check(!read('mymoney-security.json').includes('Gas Corp'), 'no names in the settings file');
    await call('notif:tick', at(12, 1)); await sleep(200); check(sent.filter((m) => /Bill due tomorrow/.test(m.subject)).length === 1, 'e-mail not sent twice');
    sent.length = 0; check((await call('notif:testEmail')).ok, 'test e-mail queued'); await sleep(300); check(sent.some((m) => /Test notification/.test(m.subject)), 'test e-mail delivered');
    const ar = await call('notif:set', { privateEmail: false }); const d4 = (await call('data:get')).data; d4.recurring.push(rec('rb4', 'Gym Club', 77, 1)); await call('data:save', d4);
    sent.length = 0; await call('notif:tick', at(12, 5)); await sleep(300);
    check(sent.some((m) => /Gym Club/.test(m.text)), 'detailed e-mail mode (optional) includes names'); check(!read('mymoney-security.json').includes('Gym Club'), 'detailed e-mails are never written to disk');
    // security alerts appear in the centre too
    r = await call('acct:changePassword', { password: PW }, PW2); check(r.ok, 'password changed');
    lst = await call('notif:list', { cat: 'security' }); check(lst.items.some((i) => i.type === 'sec' && /Password changed/.test(i.title)), 'security alert is also in the notification centre');
    check((await call('notif:clear')).ok && (await call('notif:list')).items.length === 0, 'clear all');
    check((await call('notif:whatsNewSeen')).ok, 'what\'s new marked as seen');
    // 13. updates (the test app is not an installed build, so the updater is switched off but the IPC must still be strict)
    r = await call('update:get'); check(r.ok && r.state.supported === false && r.state.version && r.state.auto === true, 'update:get works, updater off in tests');
    check(!(await call('update:setAuto', 'yes')).ok && !(await call('update:setAuto', 1)).ok, 'update:setAuto refuses non-boolean values');
    r = await call('update:setAuto', false); check(r.ok && r.state.auto === false && JSON.parse(read('mymoney-security.json')).upd.auto === false, 'auto-update off is saved');
    check((await call('update:setAuto', true)).ok, 'auto-update on again');
    r = await call('update:check'); check(r.ok && r.state.supported === false, 'check does nothing when unsupported');
    r = await call('update:install'); check(!r.ok || r.installing === false || r.started === false, 'install refused while nothing is ready');
    const secTxt = read('mymoney-security.json'); check(!/ghp_|github_pat_|GH_TOKEN/.test(secTxt), 'no token in the settings file');
    await call('auth:lock'); await sleep(50);
    for (const ch of ['update:get', 'update:check', 'update:install']) { r = await call(ch); check(!r.ok, ch + ' is refused while locked'); }
    for (const ch of ['auth:recent', 'auth:reconfirm', 'ui:protect', 'mini:open', 'mini:get', 'mini:set']) { r = await call(ch, ch === 'mini:set' ? { opacity: 50 } : ch === 'auth:reconfirm' ? 'x' : ch === 'ui:protect' ? true : undefined); check(!r.ok, ch + ' is refused while locked'); }
    await call('auth:unlock', PW2);
  } catch (e) { fail(e.stack || e); return; }
  console.log('SECURITY E2E OK');
  app.exit(0);
});
