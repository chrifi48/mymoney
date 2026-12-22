/** Tests for the 1.9 pure modules: scrubber, retirement, "can I afford it?", children, templates, data check, importer (CSV + Excel). */
'use strict';
const assert = require('assert'), zlib = require('zlib');
const Scrub = require('../src/main/scrub.js'), More = require('../src/modules/more.js'), Check = require('../src/modules/check.js'), Imp = require('../src/modules/importer.js');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };

(async () => {
  // ---- scrubber: nothing personal or financial survives
  const dirty = 'Failed for "Salary from Ahmed" amount 1 234,56 MAD to ahmed.b@gmail.com tel +212 6 61 23 45 67 or 0661234567 IBAN MA64011519000001205000534921 CIN AB123456 rib 011519000001205000534921 at C:\\Users\\Badr\\AppData\\x 4500 DH and 12.50 € plus $99 and 150 درهم';
  const s = Scrub.scrubText(dirty);
  ['Ahmed', '1 234', 'gmail', '661234567', '0661234567', 'MA64011519', 'AB123456', '011519000001205000534921', 'Badr', '4500', '12.50', '$99', '150'].forEach((x) => ok(!s.includes(x), 'scrubbed: ' + x + ' -> ' + s));
  const stack = Scrub.scrubStack('TypeError: x\n    at fn (C:\\Users\\Badr\\app\\file.js:123:45)\n    at other (file:///C:/Users/Badr/x.js:9:1)');
  ok(/file\.js:123:45/.test(stack) && !/Badr/.test(stack), 'stack keeps line numbers, drops user name');
  const rep = Scrub.buildReport({ version: '1.9.0', os: 'Windows_NT 10 x64', electron: '45', chrome: '1', node: '2' }, { name: 'Error', message: 'bad "note about Ali" 500 MAD', stack: 'Error\n at a (x.js:1:2)' }, ['2026-12-22T10:00:00.000Z INFO start', '2026-12-22T10:00:01.000Z WARN amount 20 MAD user@x.com']);
  ok(rep.includes('1.9.0') && !/Ali|500 MAD|user@x/.test(rep), 'report is clean');

  // ---- retirement
  const r = More.retire({ age: 35, retireAge: 60, savings: 10000, monthly: 1000, inc: 0, ret: 5, infl: 2, years: 25, pension: 2000 });
  eq(r.years, 25); eq(r.rows.length, 26); ok(r.nominal > 500000 && r.nominal < 700000, 'nominal ' + r.nominal); ok(r.real < r.nominal && r.incomeReal < r.income, 'real < nominal');
  const z = More.retire({ age: 30, retireAge: 31, savings: 0, monthly: 100, ret: 0, infl: 0, years: 1 }); eq(z.nominal, 1200); eq(z.income, 100, 'zero return: 1200 over 12 months');
  const sc = More.retireScenarios({ age: 35, retireAge: 60, savings: 0, monthly: 1000, ret: 5, infl: 2, years: 25 }, { careful: 3, medium: 5, optimistic: 7 });
  ok(sc[0].res.nominal < sc[1].res.nominal && sc[1].res.nominal < sc[2].res.nominal, 'scenarios ordered');
  const gi = More.retire({ age: 30, retireAge: 40, savings: 0, monthly: 100, inc: 10, ret: 0, infl: 0, years: 5 }); ok(gi.nominal > 12000, 'yearly increase of saving counts');

  // ---- can I afford it?
  const base = { today: '2026-12-22', minBalance: 500, net: 1500, flows: [], budget: null, goals: [], emergency: null };
  eq(More.afford(Object.assign({}, base, { price: 200, months: 1, balance: 9000 })).level, 'green');
  const red = More.afford(Object.assign({}, base, { price: 20000, months: 1, balance: 5000, net: 1000 })); eq(red.level, 'red'); ok(red.waitMonths > 1 && red.saveMore > 0, 'red gives a way out');
  const orange = More.afford(Object.assign({}, base, { price: 3000, months: 1, balance: 10000, budget: { limit: 1000, spent: 200 }, goals: [{ id: 'g', name: 'Trip', remaining: 5000, monthly: 500 }] }));
  eq(orange.level, 'orange'); ok(orange.reasons.some((x) => x.k === 'budget') && orange.reasons.some((x) => x.k === 'goals' && x.list[0].delay === 6), 'orange reasons');
  const inst = More.afford(Object.assign({}, base, { price: 12000, months: 12, balance: 3000, net: 1500 })); ok(['green', 'orange'].includes(inst.level) && inst.payment === 1000, 'installments: 1000/month');
  const bills = More.afford(Object.assign({}, base, { price: 1000, months: 1, balance: 1500, net: 0, flows: [{ date: '2027-01-05', amount: -3000 }] })); eq(bills.level, 'red', 'known bills push it below zero');
  const em = More.afford(Object.assign({}, base, { price: 3000, months: 1, balance: 20000, emergency: { liquid: 10000, monthlySpend: 3000, target: 3 } })); ok(em.reasons.some((x) => x.k === 'emergency'), 'emergency fund warning');

  // ---- children + templates
  const txs = [{ type: 'expense', child: 'c1', amount: 100, date: '2026-08-10', categoryId: 'a' }, { type: 'expense', child: 'c1', amount: 50, date: '2026-09-01', categoryId: 'b' }, { type: 'expense', child: 'c2', amount: 70, date: '2026-09-02', categoryId: 'a' }, { type: 'income', child: 'c1', amount: 9, date: '2026-09-02', categoryId: 'a' }];
  const cs = More.childStats(txs, 'c1', 2026, '2026-09'); eq(cs.yearTotal, 150); eq(cs.monthTotal, 50); eq(cs.byCat, { a: 100, b: 50 }); eq(cs.byMonth[7], 100);
  eq(More.childGoalNeed({ target: 12000, saved: 0, deadline: '2027-12-22' }, '2026-12-22').monthly, 1000); eq(More.nextBirthday('2015-03-02', '2026-12-22'), '2027-03-02'); eq(More.nextRentree('2026-12-22'), '2027-08-15'); eq(More.nextRentree('2026-07-01'), '2026-08-15');
  const t1 = { type: 'expense', amount: 30, categoryId: 'tr', accountId: 'cash', note: 'Taxi', date: '2026-01-01' };
  eq(More.suggestTemplates([t1, t1, t1, Object.assign({}, t1, { amount: 31 })], [], []).length, 1, '3 identical -> suggested');
  eq(More.suggestTemplates([t1, t1], [], []).length, 0); eq(More.suggestTemplates([t1, t1, t1], [{ type: 'expense', amount: 30, categoryId: 'tr', accountId: 'cash', note: 'taxi' }], []).length, 0, 'already a template');
  eq(More.suggestTemplates([t1, t1, t1], [], [More.tkey(t1)]).length, 0, 'dismissed');

  // ---- data check
  const d = { categories: [{ id: 'c_other' }, { id: 'c_food' }, { id: 'c_other_income' }], accounts: [{ id: 'a1', type: 'cash' }, { id: 'a2', type: 'bank' }], budgets: { c_food: 100, c_gone: 50 }, goals: [{ id: 'g1' }], gold: { items: [{ id: 'x', name: 'Ring', karat: 0, grams: 0 }] },
    transactions: [
      { id: 't1', type: 'expense', amount: 20, date: '2026-01-02', accountId: 'a1', categoryId: 'c_food', note: 'Bread' }, { id: 't2', type: 'expense', amount: 20, date: '2026-01-02', accountId: 'a1', categoryId: 'c_food', note: 'bread' },
      { id: 't3', type: 'expense', amount: 500, date: '2026-01-03', accountId: 'a1', categoryId: 'c_other' }, { id: 't4', type: 'income', amount: 500, date: '2026-01-03', accountId: 'a2', categoryId: 'c_other_income' },
      { id: 't5', type: 'expense', amount: 9, date: '2026-01-04', accountId: 'a1', categoryId: 'c_other', note: 'Bread' }, { id: 't6', type: 'expense', amount: 15, date: '2099-01-01', accountId: 'a2', categoryId: 'c_food', attachments: ['f'.repeat(32)] },
      { id: 't7', type: 'expense', amount: 5, date: '2026-01-05', accountId: 'a2', categoryId: 'c_food', child: 'nokid', proj: 'nop:1' }],
    mods: { projects: [{ id: 'p1', goalId: 'nogoal', lines: [] }], chal: [], health: { claims: [{ id: 'h1', txId: 'zzz' }] }, car: { fuel: [], maint: [], extra: [] }, templates: { list: [{ id: 'm1', categoryId: 'c_food', accountId: 'gone' }] }, children: { list: [] }, check: { ignored: [] } } };
  const sc2 = Check.scan(d, { today: '2026-06-01', missingAtts: ['f'.repeat(32)], balanceOf: (id) => (id === 'a1' ? -50 : 100) });
  const gids = sc2.groups.map((g) => g.id);
  Check.GROUPS.forEach((g) => ok(gids.includes(g), 'problem type found: ' + g));
  const grp = (id) => sc2.groups.find((g) => g.id === id).items;
  const copy = () => JSON.parse(JSON.stringify(d));
  let c = copy(); Check.fix(c, grp('dup')[0].fix); ok(!c.transactions.some((t) => t.id === 't2') && c.transactions.some((t) => t.id === 't1'), 'dup fix keeps one');
  c = copy(); Check.fix(c, grp('transfer')[0].fix); const tr = c.transactions.find((t) => t.type === 'transfer'); ok(tr && tr.accountId === 'a1' && tr.toAccountId === 'a2' && !c.transactions.some((t) => t.id === 't4'), 'transfer merged');
  c = copy(); Check.fix(c, grp('nocat').find((i) => i.fix).fix); eq(c.transactions.find((t) => t.id === 't5').categoryId, 'c_food');
  c = copy(); Check.fix(c, grp('future')[0].fix); eq(c.transactions.find((t) => t.id === 't6').date, '2026-06-01');
  c = copy(); Check.fix(c, grp('budget')[0].fix); ok(!('c_gone' in c.budgets) && 'c_food' in c.budgets);
  c = copy(); grp('att').forEach((i) => Check.fix(c, i.fix)); eq(c.transactions.find((t) => t.id === 't6').attachments, []);
  c = copy(); grp('link').forEach((i) => Check.fix(c, i.fix)); ok(c.mods.projects[0].goalId === '' && c.mods.health.claims[0].txId === '' && !c.transactions.find((t) => t.id === 't7').child && !c.transactions.find((t) => t.id === 't7').proj && c.mods.templates.list.length === 0, 'links cleared');
  c = copy(); c.mods.check.ignored = ['bu:c_gone']; ok(!Check.scan(c, { today: '2026-06-01' }).groups.some((g) => g.id === 'budget'), 'ignore works');
  eq(Check.scan({ categories: [], accounts: [], transactions: [], budgets: {}, goals: [], mods: {} }, { today: '2026-01-01' }).total, 0, 'clean data: no problems');

  // ---- importer: generic CSV (semicolon, comma decimals, dd/mm/yyyy), profiles, mapping, duplicates, transfers, template
  const csv = 'Date;Libellé;Débit;Crédit;Catégorie\n05/01/2026;Courses Marjane;1 234,50;;Alimentation\n28/01/2026;Salaire;;12 000,00;Salaire\n31/01/2026;Frais;abc;;\n';
  const tb = Imp.parseTable(csv); eq(tb.delim, ';'); ok(Imp.looksHeader(tb.rows[0]));
  eq(Imp.detectProfile(tb.rows[0]), 'generic'); const m = Imp.autoMap(tb.rows[0], 'generic'); ok(m.date === 0 && m.note === 1 && m.debit === 2 && m.credit === 3 && m.category === 4, 'auto mapping ' + JSON.stringify(m));
  const cv = Imp.convert(tb.rows, m, { dateFmt: 'dmy', decimal: 'comma', typeMode: 'split' });
  eq(cv.items.length, 2); eq(cv.errors.length, 1); eq(cv.items[0], { date: '2026-01-05', amount: 1234.5, type: 'expense', category: 'Alimentation', account: '', note: 'Courses Marjane', row: 2 }); eq(cv.items[1].type, 'income'); eq(cv.items[1].amount, 12000);
  const prof = (head) => Imp.detectProfile(head.split(','));
  eq(prof('Date,Account,Category,Subcategory,Note,MAD,Income/Expense,Description'), 'moneymanager'); eq(prof('account,category,currency,amount,ref_currency_amount,type,payment_type,note,date'), 'wallet');
  eq(prof('Date,Wallet,Category name,Amount,Currency,Note,Labels,Author'), 'spendee'); eq(prof('date,account,category,amount,currency,converted amount,currency,description'), 'monefy'); eq(prof('(Type),Date,Item or Payee,Amount,Parent Category,Category,Account Type,Account,Notes'), 'bluecoins'); eq(prof('Date,Type,Amount,Category,Account,Note'), 'mymoney');
  const mm = Imp.parseTable('Date,Account,Category,Subcategory,Note,MAD,Income/Expense,Description\n2026-02-03,Cash,Food,,Lunch,45.5,Expense,\n2026-02-04,Bank,Salary,,Feb,9000,Income,\n2026-02-05,Bank,Transfer,,x,100,Transfer-Out,\n');
  const mmMap = Imp.autoMap(mm.rows[0], 'moneymanager'); const mmv = Imp.convert(mm.rows, mmMap, { dateFmt: 'auto', typeMode: 'column' }); eq(mmv.items.length, 2); eq(mmv.transfers, 1); eq(mmv.items.map((x) => x.type), ['expense', 'income']);
  const wl = Imp.parseTable('account,category,currency,amount,type,note,date\nCash,Food,MAD,-30.00,Expenses,Snack,2026-03-01 10:00:00\nBank,Pay,MAD,500,Income,Gift,2026-03-02\n');
  const wv = Imp.convert(wl.rows, Imp.autoMap(wl.rows[0], 'wallet'), { dateFmt: 'ymd', typeMode: 'sign' }); eq(wv.items.map((x) => [x.type, x.amount, x.date]), [['expense', 30, '2026-03-01'], ['income', 500, '2026-03-02']]);
  const names = Imp.nameMap(cv.items, 'category', [{ id: 'c1', name: 'Alimentation' }, { id: 'c2', name: 'Transport' }]); eq(names.find((x) => x.name === 'Alimentation').match, 'c1'); eq(names.find((x) => x.name === 'Salaire').match, null);
  eq(Imp.duplicates(cv.items, [{ date: '2026-01-05', amount: 1234.5, accountId: 'A', note: 'courses marjane' }], () => 'A'), [0], 'duplicate found'); eq(Imp.duplicates(cv.items, [], () => 'A'), []);
  eq(Imp.parseAmount('(12.50)'), -12.5); eq(Imp.parseAmount('1.234,56'), 1234.56); eq(Imp.parseAmount('1,234.56'), 1234.56); eq(Imp.parseAmount('12 DH'), 12); ok(Number.isNaN(Imp.parseAmount('abc')));
  eq(Imp.parseDate('44927'), '2023-01-01', 'Excel serial'); eq(Imp.parseDate('31/02/2026'), ''); eq(Imp.parseDate('03/04/2026', 'mdy'), '2026-03-04'); eq(Imp.parseDate('13/04/2026', 'auto'), '2026-04-13');
  ['en', 'fr', 'ar'].forEach((l) => { const t = Imp.parseTable(Imp.template(l)); eq(t.rows.length, 3, 'template ' + l + ' parses (comments ignored)'); eq(Imp.convert(t.rows, Imp.autoMap(t.rows[0], Imp.detectProfile(t.rows[0])), { dateFmt: 'ymd', typeMode: 'column' }).items.length, 2); });

  // ---- Excel: build a tiny .xlsx (zip with deflate) and read it back with the pure reader
  const crc = (b) => { let c, t = [], v = 0xffffffff; for (let i = 0; i < 256; i++) { c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[i] = c; } for (const x of b) v = t[(v ^ x) & 255] ^ (v >>> 8); return (v ^ 0xffffffff) >>> 0; };
  const files = { 'xl/workbook.xml': '<workbook/>', 'xl/sharedStrings.xml': '<sst><si><t>Date</t></si><si><t>Amount</t></si><si><t>Note</t></si><si><r><t>Caf&amp;</t></r><r><t>é</t></r></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c></row><row r="2"><c r="A2"><v>45000</v></c><c r="B2"><v>-12.5</v></c><c r="C2" t="s"><v>3</v></c></row><row r="3"><c r="A3"><v>45001</v></c><c r="C3" t="inlineStr"><is><t>inline</t></is></c></row></sheetData></worksheet>' };
  const parts = [], cen = []; let off = 0;
  Object.keys(files).forEach((name) => {
    const raw = Buffer.from(files[name]), def = zlib.deflateRawSync(raw), nm = Buffer.from(name), h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(crc(raw), 14); h.writeUInt32LE(def.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26);
    const ce = Buffer.alloc(46); ce.writeUInt32LE(0x02014b50, 0); ce.writeUInt16LE(8, 10); ce.writeUInt32LE(crc(raw), 16); ce.writeUInt32LE(def.length, 20); ce.writeUInt32LE(raw.length, 24); ce.writeUInt16LE(nm.length, 28); ce.writeUInt32LE(off, 42);
    parts.push(h, nm, def); cen.push(ce, nm); off += 30 + nm.length + def.length;
  });
  const cd = Buffer.concat(cen), eo = Buffer.alloc(22); eo.writeUInt32LE(0x06054b50, 0); eo.writeUInt16LE(3, 10); eo.writeUInt32LE(cd.length, 12); eo.writeUInt32LE(off, 16);
  const xl = Buffer.concat(parts.concat([cd, eo])), ab = xl.buffer.slice(xl.byteOffset, xl.byteOffset + xl.length);
  const rows = await Imp.readXlsx(ab); eq(rows[0], ['Date', 'Amount', 'Note']); eq(rows[1], ['45000', '-12.5', 'Caf&é']); eq(rows[2], ['45001', '', 'inline']);
  let bad = false; try { await Imp.readXlsx(new ArrayBuffer(50)); } catch (e) { bad = true; } ok(bad, 'not a zip -> error');
  // ---- notification rules: cloud backup old, data check, rentree, birthday (private text has no names)
  {
    const Rules = require('../src/notifications/rules.js'), Cat = require('../src/notifications/catalog.js'), Core = require('../src/renderer/js/core.js');
    global.ModsLogic = global.ModsLogic || require('../src/modules/logic.js');
    const cfg = (t) => ({ on: true, time: '09:00', days: t === 'cloud_old' ? 7 : 14 });
    const d = Core.newData(); d.mods = ModsLogic.emptyMods(); d.mods.children.list = [{ id: 'k1', name: 'Yassine', birth: '2016-08-12', back: true, bday: true, goals: [] }]; d.mods.check.found = 3; d.mods.check.last = '2026-08-05';
    const run = (today, ext) => Rules.run({ d, today, now: Date.parse(today + 'T12:00:00'), cfg, ext }, 'dateBased').concat(Rules.run({ d, today, now: Date.parse(today + 'T12:00:00'), cfg, ext }, 'other'));
    const all = (today, ext) => { const c = { d, today, now: Date.parse(today + 'T12:00:00'), cfg, ext }; return Rules.RULES.flatMap((r) => { try { return r.run(c); } catch (e) { return []; } }); };
    const ev = all('2026-08-10', { cloudOn: true, cloudAgeDays: 9, cloudOk: true }), types = new Set(ev.map((e) => e.type));
    ['child_back', 'child_bday', 'check_found', 'cloud_old'].forEach((t) => ok(types.has(t), 'rule ' + t));
    ok(!all('2026-08-10', { cloudOn: true, cloudAgeDays: 2, cloudOk: true }).some((e) => e.type === 'cloud_old'), 'recent cloud copy: no alert');
    ok(all('2026-08-10', { cloudOn: true, cloudAgeDays: 2, cloudOk: false }).some((e) => e.type === 'cloud_old'), 'folder missing: alert');
    ok(!all('2026-08-10', { cloudOn: false }).some((e) => e.type === 'cloud_old'), 'cloud off: no alert');
    ['cloud_old', 'check_found', 'child_back', 'child_bday'].forEach((t) => ['en', 'fr', 'ar'].forEach((l) => { const r = Cat.render(t, { name: 'Yassine', date: '2026-08-15', n: 3, days: 9 }, l, 'p'); ok(r && r.title && !/Yassine/.test(r.body), 'private text ' + t + ' ' + l); }));
  }
  console.log('1.9 pure-logic tests: ' + n + ' checks passed');
})().catch((e) => { console.error(e); process.exit(1); });
