// Unit tests for validate.js and vault.js (plain Node):  npm test
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path');
const V = require('../src/main/validate.js'), K = require('../src/main/vault.js'), C = require('../src/renderer/js/core.js');
let n = 0; const ok = (name) => { n++; console.log('  ok -', name); };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-unit-'));
const sample = () => JSON.parse(JSON.stringify(C.sampleData('2026-12-17')));
const rejects = (mut, re) => { const d = sample(); mut(d); assert.throws(() => V.sanitize(d), (e) => e instanceof V.ValidationError && (!re || re.test(e.message))); };

(async () => {
  // ---------- validation ----------
  const d = V.sanitize(sample()); assert.ok(d.transactions.length > 100); ok('sample data passes the schema');
  assert.ok(!('pinHash' in d.settings) && !('x' in d)); ok('unknown / legacy fields are dropped (pinHash never survives)');
  rejects((x) => { x.transactions[0].amount = NaN; }, /amount/); ok('NaN amount rejected');
  rejects((x) => { x.transactions[0].amount = Infinity; }, /amount/); ok('Infinity rejected');
  rejects((x) => { x.transactions[0].amount = 1.234; }, /2 decimals/); ok('3 decimals rejected');
  rejects((x) => { x.transactions[0].amount = 2e9; }, /range/); ok('amount above the maximum rejected');
  rejects((x) => { x.transactions[0].amount = '12'; }, /finite/); ok('string amount rejected');
  rejects((x) => { x.transactions[0].amount = -5; }, /greater than 0/); ok('negative amount rejected');
  rejects((x) => { x.transactions[0].date = '2026-02-31'; }, /real date/); ok('impossible date rejected');
  rejects((x) => { x.transactions[0].categoryId = 'nope'; }, /unknown category/); ok('unknown category id rejected');
  rejects((x) => { x.transactions[0].accountId = '../../etc'; }, /invalid format/); ok('path-like id rejected');
  rejects((x) => { x.transactions[0].note = 'x'.repeat(121); }, /length/); ok('over-long note rejected');
  rejects((x) => { x.transactions[0].method = 'bitcoin'; }, /allowed/); ok('unknown payment method rejected');
  rejects((x) => { x.settings.currency = 'ZZZ'; }, /currency/); ok('unknown currency rejected');
  rejects((x) => { x.settings.lang = 'de'; }, /allowed/); ok('unknown language rejected');
  rejects((x) => { x.categories[0].icon = '<img src=x onerror=alert(1)>'; }, /emoji|length/); ok('icon must be a short emoji (HTML rejected)');
  rejects((x) => { x.categories[0].icon = 'abc'; }, /emoji/); ok('plain text icon rejected');
  rejects((x) => { x.categories[0].color = 'red;background:url(x)'; }, /length|format/); ok('color must be #RRGGBB');
  rejects((x) => { x.accounts[0].name = 'a\u0000b'; }, /control/); ok('control characters rejected');
  rejects((x) => { x.transactions.push(x.transactions[0]); }, /duplicate/); ok('duplicate ids rejected');
  rejects((x) => { x.budgets['ghost'] = 5; }, /unknown category/); ok('budget for unknown category rejected');
  rejects((x) => { x.debts[0].paid = 99999; }, /more than/); ok('paid > total rejected');
  rejects((x) => { x.transactions[0].attachments = [{ id: '../x', mime: 'image/png', size: 5 }]; }, /format|length/); ok('attachment id must be 32 hex chars');
  rejects((x) => { x.transactions[0].type = 'transfer'; x.transactions[0].toAccountId = x.transactions[0].accountId; }, /differ/); ok('transfer to same account rejected');
  assert.throws(() => V.sanitize(null)); assert.throws(() => V.sanitize([])); assert.throws(() => V.sanitize('x')); ok('non-objects rejected without crashing');
  assert.strictEqual(V.safeFileName('../../Windows/system32/x.csv', 'f'), '.._.._Windows_system32_x.csv'.replace(/^\.+/, '')); assert.strictEqual(V.safeFileName('CON', 'f'), 'f'); assert.strictEqual(V.safeFileName('', 'report.pdf'), 'report.pdf'); ok('file names cannot carry paths');

  // ---------- vault ----------
  const dek = K.newDek(), json = JSON.stringify(d);
  const wraps = { pw: await K.wrapDek(dek, 'correct horse battery'), rk: await K.wrapDek(dek, 'AAAA-BBBB') };
  const header = { kdf: K.KDF, wraps };
  const file = K.encryptDoc(dek, header, json);
  assert.ok(!file.includes('Rent') && !file.includes(d.transactions[0].note || 'zzz')); ok('encrypted file contains no readable data');
  const parsed = K.parseFile(file); assert.strictEqual(parsed.kind, 'enc');
  const dek2 = await K.unwrapDek(parsed.env.wraps.pw, 'correct horse battery', parsed.env.kdf);
  assert.strictEqual(K.decryptDoc(dek2, parsed.env), json); ok('round trip with the password');
  assert.strictEqual(K.decryptDoc(await K.unwrapDek(parsed.env.wraps.rk, 'AAAA-BBBB', parsed.env.kdf), parsed.env), json); ok('recovery wrap opens the same data');
  await assert.rejects(K.unwrapDek(parsed.env.wraps.pw, 'wrong', parsed.env.kdf), (e) => e.code === 'BAD_SECRET'); ok('wrong password is detected');
  const f2 = K.encryptDoc(dek, header, json); assert.notStrictEqual(JSON.parse(f2).enc.iv, JSON.parse(file).enc.iv); assert.notStrictEqual(JSON.parse(f2).enc.ct, JSON.parse(file).enc.ct); ok('new random IV on every save');
  // tamper: flip one ciphertext byte -> GCM must refuse
  const t = JSON.parse(file); const ct = Buffer.from(t.enc.ct, 'base64'); ct[10] ^= 1; t.enc.ct = ct.toString('base64');
  assert.throws(() => K.decryptDoc(dek, K.parseFile(JSON.stringify(t)).env), (e) => e.code === 'AUTH'); ok('tampered ciphertext detected (auth tag)');
  const t2 = JSON.parse(file); const tag = Buffer.from(t2.enc.tag, 'base64'); tag[0] ^= 1; t2.enc.tag = tag.toString('base64');
  assert.throws(() => K.decryptDoc(dek, K.parseFile(JSON.stringify(t2)).env), (e) => e.code === 'AUTH'); ok('tampered auth tag detected');
  const t3 = JSON.parse(file); t3.kdf.N = 1 << 30; assert.throws(() => K.parseFile(JSON.stringify(t3)), (e) => e.code === 'FORMAT'); ok('malicious KDF parameters (memory DoS) refused');
  assert.throws(() => K.parseFile('{"alg":"AES-256-GCM"}'), (e) => e.code === 'FORMAT'); assert.throws(() => K.parseFile('not json'), (e) => e.code === 'FORMAT'); ok('malformed files refused');
  const rk = K.generateRecoveryKey(); assert.match(rk, /^([A-Z2-9]{4}-){7}[A-Z2-9]{4}$/); assert.strictEqual(K.normalizeRecoveryKey(rk.toLowerCase().replace(/-/g, ' ')), rk); assert.strictEqual(K.normalizeRecoveryKey('short'), null);
  assert.notStrictEqual(K.generateRecoveryKey(), K.generateRecoveryKey()); ok('recovery key: format, normalisation, randomness');
  const buf = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4, 5, 6, 7, 8]);
  const eb = K.encryptBuffer(dek, buf); assert.ok(K.isEncryptedBuffer(eb)); assert.deepStrictEqual(K.decryptBuffer(dek, eb), buf);
  eb[eb.length - 1] ^= 1; assert.throws(() => K.decryptBuffer(dek, eb), (e) => e.code === 'AUTH'); ok('attachment encryption + tamper detection');
  assert.strictEqual(K.sniffType(buf), 'image/png'); assert.strictEqual(K.sniffType(Buffer.from('%PDF-1.7 aaaaaaaaaaaa')), 'application/pdf');
  assert.strictEqual(K.sniffType(Buffer.from('<html><script>alert(1)</script></html>')), null); assert.strictEqual(K.sniffType(Buffer.from('MZ\x90\x00 exe exe exe exe')), null); ok('file type from magic bytes (not extension)');
  // files
  const f = path.join(tmp, 'a.json'); K.atomicWrite(f, 'one'); K.atomicWrite(f, 'two'); assert.strictEqual(fs.readFileSync(f, 'utf8'), 'two');
  assert.deepStrictEqual(fs.readdirSync(tmp).filter((x) => x.includes('.tmp-')), []); ok('atomic write leaves no temp files');
  fs.writeFileSync(f, 'secret-content-12345'); K.secureDelete(f); assert.ok(!fs.existsSync(f)); K.secureDelete(f); ok('secure delete (and deleting a missing file is harmless)');
  assert.throws(() => K.readLimited(f, 10)); fs.writeFileSync(f, 'x'.repeat(100)); assert.throws(() => K.readLimited(f, 10), (e) => e.code === 'TOO_BIG'); ok('size limit enforced before reading');
  assert.ok(K.isInside(tmp, path.join(tmp, 'x', 'y'))); assert.ok(!K.isInside(tmp, path.join(tmp, '..', 'x'))); assert.ok(!K.isInside(tmp, tmp)); ok('path traversal guard');
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`\n${n} security unit checks passed`);
})().catch((e) => { console.error('FAIL', e); process.exit(1); });
