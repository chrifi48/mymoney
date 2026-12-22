// Checks that EN / FR / AR have exactly the same keys and that every t('key') used in the code exists.
const fs = require('fs'), path = require('path'), assert = require('assert');
const { DICT, add } = require('../src/renderer/js/i18n.js');
fs.readdirSync(path.join(__dirname, '..', 'src', 'renderer', 'js')).filter((f) => /^t-.*\.js$/.test(f)).forEach((f) => add(require('../src/renderer/js/' + f)));
const keys = (o) => Object.keys(o).sort();
['fr', 'ar'].forEach((l) => {
  const miss = keys(DICT.en).filter((k) => !(k in DICT[l])), extra = keys(DICT[l]).filter((k) => !(k in DICT.en));
  assert.deepStrictEqual([miss, extra], [[], []], `${l}: missing ${miss} extra ${extra}`);
});
const dir = path.join(__dirname, '..', 'src', 'renderer', 'js');
const used = new Set();
fs.readdirSync(dir).filter((f) => f !== 'i18n.js' && !/^t-/.test(f)).forEach((f) => {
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
// life modules: dynamic key families
const fam = (p, list, suf) => list.forEach((k) => used.add(p + k + (suf || '')));
['health','car','docs','ramadan','split','projects','loans','invest','chal','review','prices','year','salary','ach','invoices'].forEach((k) => { used.add('m.' + k + '.name'); used.add('m.' + k + '.desc'); });
fam('h.st.', ['to_send','sent','partly','refunded','rejected']); fam('h.kind.', ['doctor','pharmacy','lab','dentist','optician','hospital']); fam('c.fuel.', ['diesel','petrol','hybrid','electric','lpg']); fam('c.mk.', ['oil','tires','brakes','repair','other']); fam('c.xk.', ['insurance','vignette','parking','toll','other']); fam('c.rk.', ['vignette','insurance','visite','oil','tires']);
fam('d.t.', ['cin','passport','license','carte_grise','insurance','contract','warranty','diploma','other']); fam('r.k.', ['ftour','sweets','invites','zakat','clothes','gifts','charity']); fam('s.sp.', ['equal','shares','exact','percent']); fam('s.mode.', ['share','full']);
fam('p.t.', ['wedding','renovation','trip','birth','move','event','other']); fam('l.k.', ['mortgage','car','consumer','other']); fam('i.t.', ['stock','fund','property','other']); fam('ch.k.', ['weeks52','nocafe','roundup','custom']); fam('ch.d.', ['weeks52','nocafe','roundup','custom']);
fam('pr.w.', ['milk','bread','oil','sugar','flour','eggs','tea','butane']); fam('rp.s.', ['summary','categories','budgets','goals','networth','top','accounts']); fam('rp.t.', ['standard','loan']);
['first_tx','streak7','streak30','budget1','budget3','fund1','fund3','fund6','goal1','debtfree','scan10','challenge1','review3'].forEach((k) => { used.add('ach.' + k); used.add('ach.' + k + '.d'); });
['milk','bread','oil','sugar','flour','eggs','tea','butane'].forEach(() => {});
['venue','caterer','negafa','photographer','clothes','gold','music','decoration','invitations','honeymoon','materials','labor','furniture','paint','plumbing','electricity','kitchen','bathroom','transport','hotel','food','activities','shopping','insurance','hospital','care','celebration','movers','deposit','cleaning','fees','gifts'].forEach((k) => used.add('p.l.' + k));

['idle','checking','uptodate'].forEach((k) => used.add('u.st.' + k));
['offline','checksum','nofeed','other'].forEach((k) => used.add('u.err.' + k));
['receipt','bill','invoice','other'].forEach((k) => used.add('inv.type.' + k));
['lib','bills','war','set'].forEach((k) => used.add('inv.tab.' + k));
['shop','bill'].forEach((k) => used.add('inv.kind.' + k));
['bills','salary','budget','balance','goals','debts','gold','habits','data','updates','security'].forEach((k) => used.add('n.cat.' + k));
['1h','evening','tomorrow','3d'].forEach((k) => used.add('n.snooze.' + k));
['today','week','older'].forEach((k) => used.add('n.' + k));
['budget.warn','budget.over','rem.bill','rem.debtOwe','rem.debtOwed','confirm.sample','confirm.reset'].forEach((k) => used.add(k));
// 1.9 dynamic families
['kd.c','im.st'].forEach((k) => used.delete(k));
fam('kd.c', [1,2,3,4,5,6,7,8]); fam('im.st', [1,2,3,4]); fam('a11y.c.', ['normal','high']); fam('a11y.m.', ['auto','reduce','full']); fam('af.', ['green','orange','red']); fam('rt.s.', ['careful','medium','optimistic']);
fam('hp.cat.', ['start','daily','plan','sec','trouble','faq']);
fam('dc.g.', ['dup','transfer','nocat','balance','future','budget','att','link','gold']); fam('dc.h.', ['dup','transfer','nocat','balance','future','budget','att','link','gold']); fam('dc.i.', ['dup','transfer','nocat','balance','future','budget','att','gold']);
fam('dc.i.link.', ['project','projectLine','projectTx','challenge','claim','car','child','template']); fam('dc.pv.', ['delete','mergeTransfer','setCat','setDate','dropBudget','dropAtt','dropVoice','clear','clearTx','clearLineTx','dropTemplate']);
fam('em.add.', ['health','car','docs','split','projects','loans','invest','chal','children']);
['help','children','retire','afford'].forEach((k) => { used.add('m.' + k + '.name'); used.add('m.' + k + '.desc'); });
{ const N = { dashboard: 5, transactions: 3, accounts: 3, budget: 3, goals: 3, debts: 2, invoices: 3, reports: 3, settings: 4, gen: 3 }; Object.keys(N).forEach((p) => { for (let i = 1; i <= N[p]; i++) { used.add('tour.' + p + '.' + i + '.t'); used.add('tour.' + p + '.' + i + '.d'); } }); }
const missing = [...used].filter((k) => !(k in DICT.en));
assert.deepStrictEqual(missing, [], 'keys used in code but not defined: ' + missing.join(', '));
console.log(`i18n ok: ${keys(DICT.en).length} keys x 3 languages, ${used.size} used keys verified`);
