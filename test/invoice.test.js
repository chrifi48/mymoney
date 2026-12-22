'use strict';
// Invoice understanding: extraction, confidence, duplicates, learning, anomalies (pure functions, FAKE documents only).
const assert = require('assert'); const P = require('../src/invoice/parse'); const S = require('./invoice.samples');
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; }; const eq = (a, b, m) => { assert.deepStrictEqual(a, b, m); n++; };
const near = (a, b, m) => { assert.ok(Math.abs(a - b) < 0.006, `${m}: ${a} vs ${b}`); n++; };
const TODAY = '2026-12-23', A = (t, o) => P.analyze(t, Object.assign({ today: TODAY }, o || {}));

// ---- amounts and dates
eq(P.parseAmount('1 234,50'), 1234.5); eq(P.parseAmount('1.234,50'), 1234.5); eq(P.parseAmount('1,234.50'), 1234.5); eq(P.parseAmount('120,5'), 120.5); eq(P.parseAmount('٣٥٠٫٥٠'), 350.5); eq(P.parseAmount('abc'), null);
eq(P.datesIn('Date : 22/12/2026 18:42')[0].date, '2026-12-22'); eq(P.datesIn('22-12-26')[0].date, '2026-12-22'); eq(P.datesIn('le 02 déc. 2026')[0].date, '2026-12-02');
eq(P.datesIn('5 مارس 2026')[0].date, '2026-03-05'); eq(P.datesIn('٢٢/١٢/٢٠٢٦')[0].date, '2026-12-22'); eq(P.datesIn('2026-12-02')[0].date, '2026-12-02'); eq(P.datesIn('31/02/2026').length, 0);
eq(P.datesIn('12/25/2026')[0].date, '2026-12-25', 'month/day swapped when the day cannot be the first number'); ok(!P.datesIn('12/25/2026')[0].sure);

// ---- French supermarket receipt
let r = A(S.marjane_fr);
eq(r.type, 'receipt'); eq(r.fields.merchant, 'Marjane'); ok(r.conf.merchant >= 0.9); eq(r.fields.date, '2026-12-22'); near(r.fields.total, 112.9, 'total');
ok(r.conf.total >= 0.85, 'total confidence high'); eq(r.fields.vatRate, 20); near(r.fields.vatAmount, 18.82, 'vat'); eq(r.fields.payment, 'cash'); eq(r.fields.ice, '001234567000089'); eq(r.fields.number, '004512');
eq(r.fields.catKey, 'food'); ok(r.items.length >= 3 && r.items[0].n.startsWith('LAIT'), 'line items read'); eq(r.src.total.line, r.text.split('\n').findIndex((l) => /TOTAL TTC/.test(l)));
// ---- Lydec bill (French)
r = A(S.lydec_bill);
eq(r.type, 'bill'); eq(r.fields.merchant, 'Lydec'); near(r.fields.total, 401.39, 'net a payer'); eq(r.fields.due, '2026-12-31'); eq(r.fields.date, '2026-12-05'); eq(r.fields.vatRate, 14); near(r.fields.vatAmount, 49.29, 'vat 14');
eq(r.fields.number, 'F2026-120456'); eq(r.fields.contract, '12345678'); ok(/2026-11-01/.test(r.fields.period), 'period'); eq(r.fields.catKey, 'bills'); ok(r.conf.due >= 0.8 && r.conf.total >= 0.9);
// ---- Inwi bill: due date BEFORE today is still read; month name date
r = A(S.inwi_bill);
eq(r.type, 'bill'); eq(r.fields.merchant, 'Inwi'); near(r.fields.total, 299, 'inwi'); eq(r.fields.due, '2026-12-20'); eq(r.fields.date, '2026-12-02'); eq(r.fields.vatRate, 20); eq(r.fields.contract, '987654321');
// ---- Arabic receipt (Arabic-Indic digits, Arabic words)
r = A(S.ar_receipt);
eq(r.lang, 'ar'); near(r.fields.total, 21, 'arabic total'); eq(r.fields.date, '2026-12-22'); eq(r.fields.payment, 'cash'); ok(r.type === 'receipt', 'arabic receipt type');
// ---- Arabic electricity bill
r = A(S.month_names_ar);
eq(r.type, 'bill'); near(r.fields.total, 345.6, 'arabic bill total'); eq(r.fields.due, '2027-01-15'); eq(r.fields.contract, '55512345');
// ---- English invoice with thousands separators and TVA
r = A(S.en_invoice);
eq(r.type, 'invoice'); eq(r.fields.merchant, 'ACME TRADING SARL'); near(r.fields.total, 1200, 'invoice total'); eq(r.fields.number, 'INV-2026-0087'); eq(r.fields.date, '2026-11-15'); near(r.fields.vatAmount, 200, 'vat'); eq(r.fields.payment, 'bank');
ok(r.conf.merchant < 0.7, 'unknown merchant is marked "please check"');
// ---- pharmacy: 2-digit year, DH, card
r = A(S.pharmacie);
eq(r.fields.merchant, 'Pharmacie'); eq(r.fields.date, '2026-12-22'); near(r.fields.total, 50.5, 'pharmacy'); eq(r.fields.payment, 'card'); eq(r.fields.catKey, 'health');
// ---- fuel
r = A(S.afriquia_fuel);
eq(r.fields.merchant, 'Afriquia'); near(r.fields.total, 400, 'fuel'); eq(r.fields.date, '2026-12-18'); eq(r.fields.catKey, 'transport');
// ---- junk: nothing invented, everything low confidence
r = A(S.junk);
eq(r.fields.total, null); eq(r.fields.date, ''); ok(r.warnings.includes('no-total') && r.warnings.includes('no-date') && r.type === 'other', 'junk gives warnings, not guesses');
ok(Math.max(r.conf.total, r.conf.date) < 0.4, 'low confidence on junk');
// ---- amount without keyword: low confidence fallback
r = A('SUPERETTE X\n22/12/2026\nPAIN 3,00\nLAIT 7,50\n 10,50');
near(r.fields.total, 10.5, 'fallback total'); ok(r.conf.total <= 0.35, 'fallback is flagged');
// ---- SOUS-TOTAL / RENDU are never the total
r = A('SHOP\nSOUS-TOTAL 500,00\nREMISE 50,00\nTOTAL 450,00\nESPECES 500,00\nRENDU 50,00');
near(r.fields.total, 450, 'not sous-total'); 

// ---- learning: a merchant remembered with its own total label
let learn = P.learnUpdate({}, { merchant: 'Chez Ali', catId: 'c_food', acctId: 'a1', totalLabel: 'a regler' });
r = A('CHEZ ALI\n22/12/2026\nA REGLER 88,00\nTOTAL 12,00', { learn }); eq(r.fields.merchant, 'Chez Ali'); near(r.fields.total, 88, 'learned label wins');
eq(P.suggestCategory('Chez Ali', 'receipt', learn), { catId: 'c_food', from: 'learned' }); eq(P.suggestCategory('Marjane', 'receipt', {}).catKey, 'food'); eq(P.suggestCategory('Lydec', 'bill', {}).catKey, 'bills');
eq(P.labelOf(['TOTAL TTC  5,00'], 0), 'total ttc'); eq(learn[P.merchantKey('Chez Ali')].n, 1); learn = P.learnUpdate(learn, { merchant: 'Chez Ali' }); eq(learn[P.merchantKey('Chez Ali')].n, 2); eq(learn[P.merchantKey('Chez Ali')].cat, 'c_food', 'keeps what it knew');
r = A('RESTO LA PERLE\n22/12/2026\nTOTAL 77,00', { known: ['Resto La Perle'] }); eq(r.fields.merchant, 'Resto La Perle'); ok(r.conf.merchant >= 0.9, 'a merchant the user already used');
// ---- duplicates
const items = [{ id: 'i1', merchant: 'Marjane', total: 112.9, date: '2026-12-22', number: '004512', hash: 'h1', type: 'receipt' }];
eq(P.findDuplicate(items, { merchant: 'MARJANE', total: 112.9, date: '2026-12-23' }).why, 'same'); eq(P.findDuplicate(items, { merchant: 'Marjane', total: 112.9, date: '2026-12-25' }), null);
eq(P.findDuplicate(items, { merchant: 'X', number: '004512' }).why, 'number'); eq(P.findDuplicate(items, { hash: 'h1' }).why, 'file'); eq(P.findDuplicate(items, { merchant: 'Marjane', total: 113, date: '2026-12-22' }), null);
// ---- bill anomaly
const bills = [{ id: 'b1', type: 'bill', merchant: 'Lydec', total: 200 }, { id: 'b2', type: 'bill', merchant: 'Lydec', total: 220 }, { id: 'b3', type: 'bill', merchant: 'Redal', total: 999 }];
eq(P.billAnomaly(bills, { merchant: 'Lydec', total: 304 }).pct, 45); eq(P.billAnomaly(bills, { merchant: 'Lydec', total: 230 }), null); eq(P.billAnomaly(bills, { merchant: 'Redal', total: 5000 }), null, 'needs 2 earlier bills');
console.log(`invoice parser tests: ${n} checks passed`);

// ---- data migration: an old data file (no "invoices") is repaired, and bad invoice data is cleaned
{
  const V = require('../src/main/validate.js');
  const core = (() => { try { return require('../src/renderer/js/core.js'); } catch (_) { return null; } })();
  const assert = require('assert');
  const fresh = core && core.newData ? core.newData() : null;
  if (fresh) {
    const old = JSON.parse(JSON.stringify(fresh)); delete old.invoices;
    const norm = core.normalize(old); assert.ok(norm.invoices && Array.isArray(norm.invoices.items), 'normalize adds invoices');
    const clean = V.sanitize(norm); assert.ok(clean.invoices && clean.invoices.items.length === 0, 'sanitize keeps an empty invoices section');
    const mk = (patch) => { const b = JSON.parse(JSON.stringify(norm)); b.invoices.items = [Object.assign({ id: 'x1', type: 'receipt', merchant: 'Shop', date: '2026-03-14', total: 10 }, patch)]; return b; };
    assert.ok(V.sanitize(mk({})).invoices.items.length === 1, 'a normal invoice item is accepted');
    [{ type: 'evil' }, { att: '../../x' }, { merchant: 'A'.repeat(500) }, { date: '14/03/2026' }, { text: 'z'.repeat(50000) }].forEach((p) => assert.throws(() => V.sanitize(mk(p)), 'bad invoice item refused: ' + Object.keys(p)[0]));
    console.log('invoice migration + sanitize checks passed');
  }
}
