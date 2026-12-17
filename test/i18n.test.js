// Checks that EN / FR / AR have exactly the same keys and that every t('key') used in the code exists.
const fs = require('fs'), path = require('path'), assert = require('assert');
const { DICT } = require('../src/renderer/js/i18n.js');
const keys = (o) => Object.keys(o).sort();
['fr', 'ar'].forEach((l) => {
  const miss = keys(DICT.en).filter((k) => !(k in DICT[l])), extra = keys(DICT[l]).filter((k) => !(k in DICT.en));
  assert.deepStrictEqual([miss, extra], [[], []], `${l}: missing ${miss} extra ${extra}`);
});
const dir = path.join(__dirname, '..', 'src', 'renderer', 'js');
const used = new Set();
fs.readdirSync(dir).filter((f) => f !== 'i18n.js').forEach((f) => {
  const src = fs.readFileSync(path.join(dir, f), 'utf8');
  for (const m of src.matchAll(/\bt\('([\w.]+)'/g)) if (!m[1].endsWith('.') && (m[1].includes('.') || m[1] in DICT.en)) used.add(m[1]);
});
// dynamic families built with string concatenation
['rent','food','transport','bills','health','family','shopping','entertainment','education','debt','other','salary','freelance','bonus','rental','gift','other_income'].forEach((k) => used.add('cat.' + k));
['cash','bank','savings','wallet'].forEach((k) => { used.add('acct.' + k); used.add('acct.' + k + 'T'); });
['cash','card','bank'].forEach((k) => used.add('method.' + k));
['needs','wants','savings'].forEach((k) => used.add('rule.' + k));
['income','expense','transfer'].forEach((k) => used.add('tx.' + k));
['light','dark','setPin','changePin','removePin'].forEach((k) => used.add('set.' + k));
['gold','dashboard','transactions','accounts','budget','goals','debts','reports','settings'].forEach((k) => used.add('nav.' + k));
['pw','tfa','codes','backup','key','mail'].forEach((k) => used.add('a.i.' + k));
['short','long','common','personal','same'].forEach((k) => used.add('a.pw.' + k));
['weak','medium','strong'].forEach((k) => used.add('a.str.' + k));
['twosv','auth','nonet','tls','blocked','other','config'].forEach((k) => used.add('mail.err.' + k));
['login.ok','login.failed','tfa.failed','backup.used','recovery.used','recovery.regen','password.changed','tfa.on','tfa.off','tfa.reset','backup.regen','trusted.added','trusted.removed','trusted.login','lockout','lockout.tamper','data.restored','data.export','email.sent','email.failed','email.test','email.settings','account.created','account.migrated'].forEach((k) => used.add('log.' + k));
['lockout','recovery','pwchanged','tfa_off','tfa_reset','backup_used','trusted_added','test'].forEach((k) => used.add('log.mail.' + k));
['jewelry','bar','coin','other'].forEach((k) => used.add('g.kind.' + k));
['add','buy','gift','sell','adjust'].forEach((k) => used.add('g.mv.' + k));
['owned','buy','gift'].forEach((k) => used.add('g.how.' + k));
['buy','sell'].forEach((k) => used.add('g.mode.' + k));
used.add('log.data.migrated');
['idle','checking','uptodate'].forEach((k) => used.add('u.st.' + k));
['offline','checksum','nofeed','other'].forEach((k) => used.add('u.err.' + k));
['bills','salary','budget','balance','goals','debts','gold','habits','data','updates','security'].forEach((k) => used.add('n.cat.' + k));
['1h','evening','tomorrow','3d'].forEach((k) => used.add('n.snooze.' + k));
['today','week','older'].forEach((k) => used.add('n.' + k));
['budget.warn','budget.over','rem.bill','rem.debtOwe','rem.debtOwed','confirm.sample','confirm.reset'].forEach((k) => used.add(k));
const missing = [...used].filter((k) => !(k in DICT.en));
assert.deepStrictEqual(missing, [], 'keys used in code but not defined: ' + missing.join(', '));
console.log(`i18n ok: ${keys(DICT.en).length} keys x 3 languages, ${used.size} used keys verified`);
