// Gold logic tests (pure Node):  npm test
const assert = require('assert'), C = require('../src/renderer/js/core.js'), V = require('../src/main/validate.js');
let n = 0; const ok = (m) => { n++; console.log('  ok -', m); };
const TODAY = C.today();   // the code under test uses the real local date for undated items
const fresh = () => { const d = C.newData(); d.accounts.push({ id: 'a_save', name: null, type: 'savings', opening: 0, color: '#9333ea' }); C.setGoldPrice(d, { date: '2026-12-01', p24: 950 }); return d; };

// ---- karat calculations
const d0 = fresh(), e0 = C.priceAt(d0, TODAY);
assert.strictEqual(C.perGram(e0, 24), 949.05); assert.strictEqual(C.perGram(e0, 22), 870.2); assert.strictEqual(C.perGram(e0, 21), 831.25);
assert.strictEqual(C.perGram(e0, 18), 712.5); assert.strictEqual(C.perGram(e0, 14), 555.75); assert.strictEqual(C.perGram(e0, 9), 356.25); ok('price per karat from the 24k price (950 -> 18k = 712.50, purity 24k 99.9%)');
C.setGoldPrice(d0, { date: '2026-12-02', p24: 950, over: { 18: 700, 24: 1 } }); assert.strictEqual(C.perGram(C.priceAt(d0, TODAY), 18), 700); assert.strictEqual(C.perGram(C.priceAt(d0, TODAY), 24), 949.05); ok('manual override per karat (24k cannot be overridden)');
assert.strictEqual(C.priceAt(d0, '2026-12-01').date, '2026-12-01'); assert.strictEqual(C.priceAt(d0, '2026-11-01').date, '2026-12-01'); assert.strictEqual(C.priceAt(d0, '2026-12-10').date, '2026-12-02'); ok('the price valid on a date is used (before the first price: the first)');
C.setGoldPrice(d0, { date: '2026-12-02', p24: 960 }); assert.strictEqual(C.goldOf(d0).prices.length, 2); assert.strictEqual(C.priceAt(d0, TODAY).p24, 960); ok('same-day price is replaced, list stays sorted');
assert.throws(() => C.setGoldPrice(d0, { date: '2026-12-03', p24: 0 })); ok('price must be positive');

// ---- value, pure grams, profit / loss
const d1 = fresh(); const it = C.addGold(d1, { name: 'Bracelet', karat: 18, grams: 12.5, date: '2026-12-02', paid: 9000, making: 500 });
let v = C.itemValue(d1, it, TODAY); assert.strictEqual(v.value, 8906.25); assert.strictEqual(v.pure, 9.375); ok('value = grams x karat price (12.5 g 18k = 8,906.25), pure grams = grams x purity');
let T = C.goldTotals(d1, TODAY); assert.strictEqual(T.rows[0].cost, 8500); assert.strictEqual(T.pl, 406.25); assert.strictEqual(T.rows[0].plPct, 4.78); ok('profit/loss vs price paid minus making cost (8,500): +406.25 / 4.78%');
const g2 = C.addGold(d1, { name: 'Gift ring', karat: 21, grams: 4, how: 'gift' }); T = C.goldTotals(d1, TODAY);
assert.strictEqual(T.plItems, 1); assert.strictEqual(T.pl, 406.25); assert.strictEqual(T.grams, 16.5); assert.deepStrictEqual(Object.keys(T.byKarat).sort(), ['18', '21']); assert.strictEqual(T.byKarat[21].grams, 4); ok('totals per karat; items without a price paid are left out of profit/loss');
assert.strictEqual(d1.transactions.length, 0); ok('"owned" and "gift" create no money transaction');
assert.throws(() => C.addGold(d1, { name: 'x', karat: 18, grams: 0 })); assert.throws(() => C.addGold(d1, { name: 'x', karat: 18, grams: 10001 })); assert.throws(() => C.addGold(d1, { name: 'x', karat: 19, grams: 5 })); ok('grams > 0 and <= 10,000, karat must be in the list');

// ---- net worth, history uses the price of each date
const d2 = fresh(); C.setGoldPrice(d2, { date: '2026-11-01', p24: 900 }); C.setGoldPrice(d2, { date: '2026-12-10', p24: 1000 });
d2.accounts.push({ id: 'a_b2', name: null, type: 'bank', opening: 1000, color: '#2563eb' });
C.addGold(d2, { name: 'Bar', kind: 'bar', karat: 24, grams: 10, date: '2026-11-15' });
const goldAcct = d2.accounts.find((a) => a.type === 'gold'); assert.ok(goldAcct);
assert.strictEqual(C.accountBalance(d2, goldAcct.id, '2026-12-01'), 9490.5); assert.strictEqual(C.accountBalance(d2, goldAcct.id, '2026-12-17'), 9990); assert.strictEqual(C.accountBalance(d2, goldAcct.id, '2026-11-10'), 0); ok('gold account balance = calculated value; each date uses the price valid then; before purchase = 0');
assert.strictEqual(C.netWorth(d2, '2026-12-17'), 1000 + 9990); assert.ok(!C.spendableBalance(d2, '2026-12-17') || C.spendableBalance(d2, '2026-12-17') === 1000); ok('net worth includes gold at the latest price; spendable balance does not');

// ---- buy from an account: a transfer (not spending), sell part, realized profit/loss
const d3 = fresh(); d3.accounts.push({ id: 'a_b3', name: null, type: 'bank', opening: 20000, color: '#2563eb' });
const b = C.addGold(d3, { name: 'Necklace', karat: 18, grams: 10, date: '2026-12-02', paid: 8500, making: 500, how: 'buy', payFrom: 'a_b3' });
assert.strictEqual(d3.transactions.length, 1); assert.strictEqual(d3.transactions[0].type, 'transfer'); assert.ok(d3.transactions[0].gold);
assert.strictEqual(C.accountBalance(d3, 'a_b3', TODAY), 11500); assert.strictEqual(C.monthStats(d3, '2026-12').expense, 0); ok('buying gold moves money bank -> gold as a transfer: bank 11,500 and NOT counted as expense / budget');
const mv = C.sellGold(d3, { itemId: b.id, grams: 4, price: 3400, date: '2026-12-15', toAccountId: 'a_b3' });
assert.strictEqual(b.grams, 6); assert.strictEqual(mv.realized, 3400 - 3200); assert.strictEqual(b.paid, 5100); assert.strictEqual(b.making, 300); assert.strictEqual(b.sold, false); ok('sell part: 6 g left, realized = 3,400 - cost 3,200 = +200, remaining cost scaled');
assert.strictEqual(C.accountBalance(d3, 'a_b3', TODAY), 14900); assert.strictEqual(d3.transactions.length, 2); ok('sale proceeds go to the chosen account (transfer, not income)');
assert.strictEqual(C.itemValue(d3, b, '2026-12-10').grams, 10); assert.strictEqual(C.itemValue(d3, b, TODAY).grams, 6); ok('history keeps the grams that existed on earlier dates');
assert.throws(() => C.sellGold(d3, { itemId: b.id, grams: 7, price: 100 })); assert.throws(() => C.sellGold(d3, { itemId: b.id, grams: 1, price: 0 })); ok('cannot sell more than owned / for no price');
C.sellGold(d3, { itemId: b.id, grams: 6, price: 5000, date: '2026-12-16' }); assert.strictEqual(b.sold, true); assert.strictEqual(C.goldTotals(d3, TODAY).rows.length, 0); assert.strictEqual(C.goldReport(d3, TODAY, 3).years[0].sold, 10); ok('selling everything hides the item but keeps the history');
const rep = C.goldReport(d3, TODAY, 3); assert.strictEqual(rep.realized, 400); ok('realized profit/loss is summed for reports');
C.adjustGold(d3, b, { grams: 5.5, karat: 21, date: TODAY }); assert.strictEqual(b.grams, 5.5); assert.strictEqual(b.karat, 21); ok('weighing again corrects grams/karat and records an adjustment');
C.deleteGold(d3, b.id); assert.strictEqual(C.goldOf(d3).items.length, 0); assert.strictEqual(C.goldOf(d3).moves.length, 0); ok('delete removes the item and its movements');

// ---- zakat on PURE grams
const d4 = fresh(); C.addGold(d4, { name: 'A', karat: 24, grams: 40 }); C.addGold(d4, { name: 'B', karat: 18, grams: 60 }); C.addGold(d4, { name: 'Worn', karat: 21, grams: 100, zakat: false });
let z = C.goldZakat(d4, TODAY);
assert.strictEqual(z.pure, 84.96); assert.strictEqual(z.excluded, 1); assert.strictEqual(z.reached, false); assert.strictEqual(z.due, 0); ok('zakat uses PURE grams of included items: 40 g 24k + 60 g 18k = 84.96 g < 85 g nisab -> not reached (worn item excluded)');
C.addGold(d4, { name: 'C', karat: 24, grams: 1 }); z = C.goldZakat(d4, TODAY);
assert.strictEqual(z.pure, 85.959); assert.ok(z.reached); assert.strictEqual(z.due, C.round2((41 * 949.05 + 60 * 712.5) * 0.025)); ok('nisab reached: zakat = 2.5% of the current value of the included items');
d4.settings.goldNisab = 100; assert.strictEqual(C.goldZakat(d4, TODAY).reached, false); d4.settings.goldNisab = 85; ok('nisab is editable (setting)');
const wornItem = C.goldOf(d4).items.find((x) => x.name === 'Worn'); wornItem.zakat = true; assert.ok(C.goldZakat(d4, TODAY).pure > 150); ok('per-item include / exclude');

// ---- another currency
const d5 = fresh(); d5.settings.currency = 'EUR'; d5.settings.goldFx = 0.1; C.addGold(d5, { name: 'A', karat: 24, grams: 10 });
assert.strictEqual(C.goldTotals(d5, TODAY).value, 949.05); ok('prices are stored in MAD and converted with the rate for another currency');

// ---- stale price
const d6 = fresh(); assert.strictEqual(C.goldPriceStale(d6, TODAY), null); C.addGold(d6, { name: 'A', karat: 18, grams: 5 });
assert.strictEqual(C.goldPriceStale(d6, '2026-12-31'), null); assert.strictEqual(C.goldPriceStale(d6, '2027-01-05').days, 35); assert.strictEqual(C.goldPriceStale(C.newData(), TODAY), null); ok('"price not updated" appears after 30 days, only when there is gold');

// ---- sample data, validation (what the main process enforces)
const sd = C.sampleData(TODAY); const T2 = C.goldTotals(sd, TODAY);
assert.deepStrictEqual(T2.rows.map((r) => [r.item.name, r.item.karat, r.item.grams]), [['Bracelet', 18, 20], ['Ring', 18, 5], ['Gold bar', 24, 10]]); assert.ok(C.goldOf(sd).prices.length >= 1); ok('sample data: 18k bracelet 20 g, 18k ring 5 g, 24k bar 10 g and a price');
const clean = V.sanitize(JSON.parse(JSON.stringify(sd))); assert.strictEqual(clean.gold.items.length, 3); ok('gold data passes the secure validation');
const bad = (mut, re) => { const x = JSON.parse(JSON.stringify(sd)); mut(x); assert.throws(() => V.sanitize(x), re); };
bad((x) => { x.gold.items[0].grams = 10001; }, /grams/); bad((x) => { x.gold.items[0].grams = 1.2345; }, /decimals/); bad((x) => { x.gold.items[0].grams = -1; }, /grams/);
bad((x) => { x.gold.items[0].karat = 19; }, /karat/); bad((x) => { x.gold.items[0].accountId = 'nope'; }, /account/); bad((x) => { x.gold.prices[0].p24 = 0; }, /p24/);
bad((x) => { x.gold.prices[0].over = { 24: 5 }; }, /over/); bad((x) => { x.gold.items[0].paid = 100; x.gold.items[0].making = 200; }, /making/); bad((x) => { x.gold.moves[0].type = 'steal'; }, /type/); bad((x) => { x.gold.items[1].id = x.gold.items[0].id; }, /duplicate/); ok('invalid grams / karat / price / references are rejected');
const evil = JSON.parse(JSON.stringify(sd)); evil.gold.items[0].name = '<img src=x onerror=alert(1)>'; evil.gold.items[0].extra = 1; const ev = V.sanitize(evil); assert.ok(ev.gold.items[0].name.includes('<img') && !('extra' in ev.gold.items[0])); ok('names are stored verbatim (escaped at display), unknown fields dropped');
assert.deepStrictEqual(V.attachmentIds({ transactions: [{ attachments: [{ id: 'a' }] }], gold: { items: [{ attachments: [{ id: 'b' }] }] } }).map((x) => x.id), ['a', 'b']); ok('receipts of gold items are included in attachment handling');

// ---- migration of old gold accounts
const old = C.sampleData(TODAY); delete old.gold; old.accounts = old.accounts.filter((a) => a.id !== 'a_gold');
old.accounts.push({ id: 'a_old', name: 'My gold', type: 'asset', opening: 15000, color: '#d4a017' }); old.transactions.push({ id: 'tx_old', ts: 1, type: 'income', amount: 500, date: '2026-11-01', accountId: 'a_old', categoryId: 'c_gift', note: 'x', method: 'bank' });
const oldClean = V.sanitize(old); assert.strictEqual(oldClean.gold.v, 0); const netBefore = C.netWorth(oldClean, TODAY);
const mig = C.migrateGold(oldClean); assert.deepStrictEqual(mig, { changed: true, converted: 1 }); const a = oldClean.accounts.find((x) => x.id === 'a_old');
assert.strictEqual(a.type, 'gold'); assert.strictEqual(a.legacy, true); assert.strictEqual(C.netWorth(oldClean, TODAY), netBefore); assert.strictEqual(C.accountBalance(oldClean, 'a_old', TODAY), 15500); ok('migration: old asset account becomes Gold, keeps its old amount, net worth does not jump');
assert.strictEqual(C.legacyGoldAccounts(oldClean).length, 1); assert.deepStrictEqual(C.migrateGold(oldClean), { changed: false, converted: 0 }); ok('legacy accounts are listed for the banner; migrating twice changes nothing');
const first = C.addGold(oldClean, { accountId: 'a_old', name: 'Chain', karat: 18, grams: 10, date: TODAY }); assert.strictEqual(a.legacy, false); assert.strictEqual(a.oldValue, 15500); assert.strictEqual(C.legacyGoldAccounts(oldClean).length, 0);
assert.strictEqual(C.accountBalance(oldClean, 'a_old', TODAY), C.itemValue(oldClean, first, TODAY).value); ok('entering karat + grams replaces the old amount by the calculated value (old value remembered)');
V.sanitize(oldClean); ok('migrated data validates');

console.log('\ngold tests: ' + n + ' checks passed');
