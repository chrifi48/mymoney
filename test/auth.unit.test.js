// Unit tests for the auth modules (TOTP, backup codes, passwords, lockout, account file, mailer, retry queue):  npm test
process.env.MYMONEY_TEST = '1';
const assert = require('assert'), crypto = require('crypto');
const T = require('../src/auth/totp.js'), P = require('../src/auth/passwords.js'), A = require('../src/auth/account.js');
const { Lockout } = require('../src/auth/lockout.js'), M = require('../src/auth/mailer.js'), X = require('../src/auth/texts.js'), K = require('../src/main/vault.js');
let n = 0; const ok = (m) => { n++; console.log('  ok -', m); };

(async () => {
  // ---------- TOTP ----------
  const rfc = T.base32Encode(Buffer.from('12345678901234567890'));
  assert.strictEqual(T.hotp(rfc, 1), T.hotp(rfc, 1)); ok('hotp deterministic');
  const s = T.generateSecret(); assert.ok(/^[A-Z2-7]{32}$/.test(s)); assert.strictEqual(T.base32Decode(s).length, 20); ok('secret is 160 bits, base32');
  const now = 1_700_000_000_000, cur = T.stepOf(now), code = T.codeAt(s, now);
  assert.ok(/^\d{6}$/.test(code)); assert.strictEqual(T.verify(s, code, now), cur); ok('correct code accepted (6 digits, 30 s step)');
  assert.strictEqual(T.verify(s, T.codeAt(s, now - 30e3), now), cur - 1); assert.strictEqual(T.verify(s, T.codeAt(s, now + 30e3), now), cur + 1); ok('±1 step (30 s drift) accepted');
  assert.strictEqual(T.verify(s, T.codeAt(s, now - 90e3), now), null); assert.strictEqual(T.verify(s, T.codeAt(s, now + 90e3), now), null); ok('±3 steps rejected');
  assert.strictEqual(T.verify(s, code, now, cur), null); assert.strictEqual(T.verify(s, code, now, cur - 1), cur); ok('replay of an already used step refused');
  assert.strictEqual(T.verify(s, '12345', now), null); assert.strictEqual(T.verify(s, 'abcdef', now), null); assert.strictEqual(T.verify(s, '', now), null); ok('malformed codes rejected');
  assert.strictEqual(T.verify(s, code.slice(0, 3) + ' ' + code.slice(3), now), cur); ok('spaces in a typed code are tolerated');
  const uri = T.otpauthUri(s, 'A B&c=d'); assert.ok(uri.startsWith('otpauth://totp/MyMoney:A%20B%26c%3Dd?secret=' + s + '&issuer=MyMoney')); ok('otpauth URI is well formed and the name is escaped');
  assert.ok(/^[A-Z2-7]{4}( [A-Z2-7]{4})+$/.test(T.groupSecret(s))); ok('secret grouped for typing');

  // ---------- backup codes ----------
  const codes = T.generateBackupCodes(10); assert.strictEqual(new Set(codes).size, 10); assert.ok(codes.every((c) => /^[A-HJKMNP-Z2-9]{8}$/.test(c))); ok('10 unique backup codes, unambiguous alphabet');
  const hashes = codes.map(T.hashBackupCode); assert.ok(!JSON.stringify(hashes).includes(codes[0])); ok('only hashes are stored');
  assert.strictEqual(T.findBackupCode(T.formatBackupCode(codes[3]).toLowerCase(), hashes), 3); ok('code matches with dash / lowercase');
  hashes.splice(3, 1); assert.strictEqual(T.findBackupCode(codes[3], hashes), -1); assert.strictEqual(T.findBackupCode('AAAAAAAA', hashes), -1); ok('a used code is gone (works once only); wrong code -> -1');

  // ---------- passwords ----------
  assert.strictEqual(P.check('short1', []), 'short'); assert.strictEqual(P.check('password123', []), 'common'); assert.strictEqual(P.check('Password1234', []), 'common');
  assert.strictEqual(P.check('x'.repeat(129), []), 'long'); assert.strictEqual(P.check('blue-Tiger-42-lamp-cloud', []), null); ok('length / common / long / strong passwords');
  assert.ok(P.strength('abc', []).score < 2 && P.strength('correct horse battery staple 9', []).score >= 2); ok('strength meter orders weak < strong');
  assert.strictEqual(P.check('chrifibadr2026!x', ['badr', 'chrifi']), 'personal'); ok('personal info in the password is flagged');
  assert.ok(require('fs').readFileSync(require('path').join(__dirname, '../src/auth/common-passwords.txt'), 'utf8').split('\n').filter(Boolean).length >= 9000); ok('common-password list vendored (>= 9000 entries)');

  // ---------- KDF constants ----------
  const ex = require('child_process').spawnSync(process.execPath, ['-e', "console.log(require('./src/main/vault.js').KDF.N)"], { env: { ...process.env, MYMONEY_TEST: '' } });
  assert.strictEqual(Number(String(ex.stdout).trim()), 131072); ok('production scrypt cost is N = 2^17');

  // ---------- lockout ----------
  let t = 1000, mem; const store = { get: () => mem, set: (o) => { mem = o; } }, key = crypto.randomBytes(32);
  let L = new Lockout({ store, key, now: () => t });
  for (let i = 0; i < 4; i++) assert.strictEqual(L.fail(), false); assert.strictEqual(L.wait(), 0); ok('4 failures: no lockout');
  assert.strictEqual(L.fail(), true); assert.strictEqual(L.wait(), 30e3); ok('5th failure -> 30 s');
  t += 30e3; L.fail(); assert.strictEqual(L.wait(), 60e3); t += 60e3; L.fail(); assert.strictEqual(L.wait(), 120e3); ok('wait doubles');
  for (let i = 0; i < 12; i++) { t += 1e9; L.fail(); } assert.strictEqual(L.wait(), 900e3); ok('capped at 15 minutes');
  const keep = { ...mem }; L = new Lockout({ store, key, now: () => t }); assert.ok(L.fails >= 5 && !L.tampered); ok('counter survives a restart');
  mem = { ...keep, fails: 0, until: 0 }; L = new Lockout({ store, key, now: () => t }); assert.ok(L.tampered && L.wait() === 900e3); ok('editing the counter -> maximum wait');
  mem = undefined; L = new Lockout({ store, key, now: () => t }); assert.ok(!L.tampered && L.fails === 0); L.fail(); mem = { ...mem, mac: 'x' }; L = new Lockout({ store, key, now: () => t }); assert.ok(L.tampered); ok('bad MAC detected');
  L.ok(); assert.strictEqual(L.fails, 0); assert.strictEqual(L.wait(), 0); ok('success resets the counter');

  // ---------- account file ----------
  const dek = crypto.randomBytes(32), a = A.defaults(); a.totp.secret = s; a.totp.enabled = true; A.logEvent(a, 'login.ok', { x: 1 });
  const txt = A.encode(dek, a); assert.ok(!txt.includes(s)); const b = A.decode(dek, txt); assert.strictEqual(b.totp.secret, s); assert.strictEqual(b.log.length, 1); ok('account file is encrypted and round-trips');
  assert.throws(() => A.decode(crypto.randomBytes(32), txt), (e) => e.code === 'AUTH'); const j = JSON.parse(txt); j.enc.ct = Buffer.from(j.enc.ct, 'base64').map((x, i) => i ? x : x ^ 1).toString('base64'); assert.throws(() => A.decode(dek, JSON.stringify(j))); ok('wrong key / tampering rejected');
  const old = A.defaults(); A.logEvent(old, 'login.ok', {}, 1000); A.logEvent(old, 'login.ok', {}, A.YEAR + 5000); assert.strictEqual(old.log.length, 1); ok('log keeps one year only');
  const sn = A.defaults(); A.logEvent(sn, 'login.ok', {}, 100); A.logEvent(sn, 'login.failed', {}, 200); A.logEvent(sn, 'tfa.failed', {}, 300); A.logEvent(sn, 'lockout', {}, 400);
  assert.deepStrictEqual(A.since(sn, 150), { failed: 2, last: 300, lockouts: 1 }); ok('"since your last visit" counts failures and lockouts');

  // ---------- mailer ----------
  const FORBIDDEN = /password\s*[:=]|recovery key\s*[:=]|https?:\/\/|<img|<a\s|<script|<link/i;
  for (const lang of ['en', 'fr', 'ar']) for (const type of ['lockout', 'recovery', 'pwchanged', 'tfa_off', 'tfa_reset', 'backup_used', 'trusted_added', 'test']) {
    const m = M.buildEmail(type, lang, { n: 5, left: 4 }); assert.ok(m.subject && m.text && m.html); assert.ok(!FORBIDDEN.test(m.html + m.text), lang + type);
    if (lang === 'ar') assert.ok(m.html.includes('dir="rtl"') && /[\u0600-\u06FF]/.test(m.text));
  }
  ok('24 emails (8 types x EN/FR/AR): HTML + text, no links/images, Arabic is RTL');
  assert.ok(M.buildEmail('backup_used', 'en', { left: 4 }).text.includes('4')); ok('backup-code email says how many are left');
  assert.strictEqual(M.HOST, 'smtp.gmail.com'); assert.strictEqual(M.PORT, 465); ok('SMTP target is smtp.gmail.com:465');
  const cls = (o) => M.classifyError(o);
  assert.strictEqual(cls({ code: 'EAUTH', responseCode: 535 }), 'auth'); assert.strictEqual(cls({ responseCode: 534 }), 'twosv'); assert.strictEqual(cls({ code: 'ENOTFOUND' }), 'nonet');
  assert.strictEqual(cls({ code: 'ETIMEDOUT' }), 'blocked'); assert.strictEqual(cls({ code: 'ERR_TLS_CERT_ALTNAME_INVALID' }), 'tls'); assert.strictEqual(cls({}), 'other'); ok('error classification');
  const sent = []; M.setTransportFactory((cfg) => ({ sendMail: async (m) => { sent.push({ cfg, m }); }, close() {} }));
  await M.send({ from: 'a@b.co', to: 'c@d.co', pass: 'abcdabcdabcdabcd' }, 'test', 'fr', {}); assert.strictEqual(sent.length, 1); assert.ok(sent[0].m.subject.length > 5 && sent[0].m.to === 'c@d.co' && sent[0].m.text && sent[0].m.html); ok('send() builds and hands over the message');
  await assert.rejects(M.send({ from: 'a@b.co', to: 'c@d.co', pass: '' }, 'test', 'en', {}), (e) => e.mailCode === 'config'); ok('no App Password -> config error');
  M.setTransportFactory((cfg) => ({ sendMail: async () => { const e = new Error('x'); e.code = 'EAUTH'; throw e; }, close() {} }));
  await assert.rejects(M.send({ from: 'a@b.co', to: 'c@d.co', pass: 'abcdabcdabcdabcd' }, 'test', 'en', {}), (e) => e.mailCode === 'auth' && !/abcdabcd/.test(e.message)); ok('failure is classified and never contains the password');

  // ---------- retry queue ----------
  let clock = 0, fail = true; const calls = []; const state = { items: [], sent: [] }; let saved = 0;
  const Q = new M.MailQueue({ state, save: () => saved++, now: () => clock, sendFn: async (it) => { calls.push(it.type); if (fail) { const e = new Error('x'); e.mailCode = 'nonet'; throw e; } } });
  const it = Q.add({ type: 'lockout', lang: 'en', key: 'k1', n: 5 }); assert.ok(it); assert.strictEqual(Q.add({ type: 'lockout', lang: 'en', key: 'k1' }), null); ok('same email (same key) is never queued twice');
  await Q.tick(); assert.strictEqual(calls.length, 1); assert.strictEqual(it.next, 5 * 60e3); ok('first retry after 5 min');
  clock = 4 * 60e3; await Q.tick(); assert.strictEqual(calls.length, 1); clock = 5 * 60e3; await Q.tick(); assert.strictEqual(it.next, 5 * 60e3 + 30 * 60e3); ok('not before due; then 30 min');
  clock = it.next; await Q.tick(); assert.strictEqual(it.next - clock, 2 * 3600e3); clock = it.next; await Q.tick(); assert.strictEqual(it.next - clock, 6 * 3600e3); ok('then 2 h, then 6 h');
  clock = it.next; await Q.tick(); clock = it.next; await Q.tick(); clock = it.next; await Q.tick(); assert.strictEqual(it.status, 'failed'); ok('gives up after 24 h and is marked failed');
  const n0 = calls.length; clock += 1e6; await Q.tick(); assert.strictEqual(calls.length, n0); ok('failed items are not retried automatically');
  fail = false; assert.ok(Q.retry(it.id)); await Q.tick(); assert.strictEqual(calls.length, n0 + 1); assert.strictEqual(state.items.length, 0); assert.ok(state.sent.includes('k1')); ok('manual Retry sends it once, then it is remembered as sent');
  assert.strictEqual(Q.add({ type: 'lockout', lang: 'en', key: 'k1' }), null); ok('a sent email is never sent again');
  assert.strictEqual(Q.add({ type: 'nope', lang: 'en' }), null); ok('unknown type rejected');

  // ---------- texts ----------
  for (const l of X.LANGS) for (const ty of ['lockout', 'recovery', 'pwchanged', 'tfa_off', 'tfa_reset', 'backup_used', 'trusted_added', 'backup_low', 'twofa_remind', 'pw_old']) { const p = X.popup(ty, l, { n: 2, left: 2 }); assert.ok(p && p.title && p.body, l + ty); assert.ok(!/\d{6}/.test(p.body)); }
  ok('OS popups exist in EN/FR/AR and carry no codes');
  console.log(`\nauth unit tests: ${n} checks passed`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
