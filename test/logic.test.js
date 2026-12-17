// Run with: npm test   (plain Node, no dependencies)
const assert = require('assert');
const C = require('../src/renderer/js/core.js');

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ok -', name); };

test('date helpers', () => {
  assert.strictEqual(C.addMonths('2026-12', 1), '2027-01');
  assert.strictEqual(C.addMonths('2026-01', -1), '2025-12');
  assert.strictEqual(C.dateInMonth('2026-02', 31), '2026-02-28');
  assert.strictEqual(C.dateInMonth('2028-02', 31), '2028-02-29');
  assert.strictEqual(C.daysBetween('2026-12-17', '2026-12-28'), 11);
});

test('recurring is generated once and is idempotent', () => {
  const d = C.newData();
  d.recurring.push({ id: 'r1', type: 'expense', amount: 100, categoryId: 'c_rent', accountId: 'a_bank', day: 31, start: '2026-01-15', end: '', lastGenerated: null });
  assert.strictEqual(C.generateRecurring(d, '2026-04-10'), 3);   // Jan 31, Feb 28, Mar 31
  assert.strictEqual(C.generateRecurring(d, '2026-04-10'), 0);   // nothing new
  assert.strictEqual(C.generateRecurring(d, '2026-04-30'), 1);   // Apr 30 (clamped)
  assert.deepStrictEqual(d.transactions.map((t) => t.date), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
});

test('recurring respects end date', () => {
  const d = C.newData();
  d.recurring.push({ id: 'r1', type: 'expense', amount: 10, categoryId: 'c_bills', accountId: 'a_bank', day: 5, start: '2026-01-01', end: '2026-03-10', lastGenerated: null });
  assert.strictEqual(C.generateRecurring(d, '2026-08-01'), 3);
});

test('balances, transfers and net worth', () => {
  const d = C.newData();
  d.accounts[0].opening = 100; d.accounts[1].opening = 500;
  d.transactions.push(
    { id: '1', type: 'income', amount: 1000, date: '2026-12-01', accountId: 'a_bank', categoryId: 'c_salary' },
    { id: '2', type: 'expense', amount: 250.55, date: '2026-12-02', accountId: 'a_bank', categoryId: 'c_food' },
    { id: '3', type: 'transfer', amount: 200, date: '2026-12-03', accountId: 'a_bank', toAccountId: 'a_cash' });
  assert.strictEqual(C.accountBalance(d, 'a_bank'), 1049.45);
  assert.strictEqual(C.accountBalance(d, 'a_cash'), 300);
  assert.strictEqual(C.netWorth(d), 1349.45);               // transfers do not change net worth
  const s = C.monthStats(d, '2026-12');
  assert.strictEqual(s.income, 1000); assert.strictEqual(s.expense, 250.55); assert.strictEqual(s.saved, 749.45);
});

test('budget levels', () => {
  const d = C.newData();
  d.budgets = { c_food: 100 };
  d.transactions.push({ id: '1', type: 'expense', amount: 85, date: '2026-12-02', accountId: 'a_bank', categoryId: 'c_food' });
  assert.strictEqual(C.budgetStatus(d, '2026-12')[0].level, 'warn');
  d.transactions.push({ id: '2', type: 'expense', amount: 15, date: '2026-12-03', accountId: 'a_bank', categoryId: 'c_food' });
  assert.strictEqual(C.budgetStatus(d, '2026-12')[0].level, 'over');
  assert.strictEqual(C.budgetStatus(d, '2026-11')[0].level, 'ok');
});

test('goal plan', () => {
  const p = C.goalPlan({ target: 50000, saved: 14000, deadline: '2027-12-28' }, '2026-12-17');
  assert.strictEqual(p.months, 12); assert.strictEqual(p.monthly, 3000); assert.strictEqual(p.overdue, false);
  assert.strictEqual(C.goalPlan({ target: 100, saved: 100, deadline: '2020-01-01' }, '2026-12-17').done, true);
  assert.strictEqual(C.goalPlan({ target: 100, saved: 10, deadline: '2020-01-01' }, '2026-12-17').overdue, true);
});

test('payday and safe-to-spend', () => {
  const d = C.newData();
  d.recurring.push({ id: 's', type: 'income', isSalary: true, amount: 1, categoryId: 'c_salary', accountId: 'a_bank', day: 28, start: '2026-12-28', lastGenerated: null });
  assert.strictEqual(C.nextPayday(d, '2026-12-17'), '2026-12-28');
  assert.strictEqual(C.nextPayday(d, '2026-12-28'), '2027-01-28');
  d.accounts[1].opening = 1100;
  const s = C.safeToSpend(d, '2026-12-17');
  assert.strictEqual(s.days, 11); assert.strictEqual(s.perDay, 100);
  d.recurring.push({ id: 'b', type: 'expense', amount: 110, categoryId: 'c_bills', accountId: 'a_bank', day: 20, start: '2026-01-01', lastGenerated: '2026-11' });
  assert.strictEqual(C.safeToSpend(d, '2026-12-17').perDay, 90);   // 110 reserved for the bill on the 20th
});

test('CSV round trip and formula-injection guard', () => {
  const csv = C.toCSV([['a', 'b,c', 'say "hi"'], ['=1+1', 5, '']]);
  const rows = C.parseCSV(csv);
  assert.deepStrictEqual(rows[0], ['a', 'b,c', 'say "hi"']);
  assert.strictEqual(rows[1][0], "'=1+1");
});

test('amount and date parsing', () => {
  assert.strictEqual(C.parseAmount('1 234,56'), 1234.56);
  assert.strictEqual(C.parseAmount('1,234.56'), 1234.56);
  assert.strictEqual(C.parseAmount('-45,5'), -45.5);
  assert.strictEqual(C.parseAmount('1,234'), 1234);
  assert.strictEqual(C.parseAmount('(20.00)'), -20);
  assert.strictEqual(C.parseAnyDate('05/03/2026'), '2026-03-05');
  assert.strictEqual(C.parseAnyDate('31/02/2026'), '');
});

test('CSV import mapping (semicolon, header, negative = expense)', () => {
  const rows = C.parseCSV('Date;Libellé;Montant\n05/03/2026;Courses;-250,40\n06/03/2026;Salaire;12000\nbad;x;y');
  const { items, skipped } = C.mapCSVRows(rows);
  assert.strictEqual(items.length, 2); assert.strictEqual(skipped, 1);
  assert.deepStrictEqual([items[0].type, items[0].amount, items[1].type], ['expense', 250.4, 'income']);
});

test('filters', () => {
  const d = C.sampleData('2026-12-17');
  const all = C.filterTransactions(d, {});
  assert.ok(all.length > 100);
  const food = C.filterTransactions(d, { cat: 'c_food', from: '2026-12-01', to: '2026-12-31' });
  assert.ok(food.length > 0 && food.every((t) => t.categoryId === 'c_food' && t.date.startsWith('2026-12')));
  assert.ok(C.filterTransactions(d, { q: 'netflix' }).length >= 10);
  assert.ok(C.filterTransactions(d, { min: 5000 }).every((t) => t.amount >= 5000));
});

test('sample data is sane', () => {
  const d = C.sampleData('2026-12-17');
  d.accounts.forEach((a) => assert.ok(C.accountBalance(d, a.id) > 0, 'balance positive: ' + a.id));
  assert.ok(d.transactions.every((t) => t.date <= '2026-12-17'));
  assert.ok(C.getSalary(d));
  assert.strictEqual(C.lastMonths(d, '2026-12', 12).length, 12);
  assert.strictEqual(C.normalize(JSON.parse(JSON.stringify(d))).transactions.length, d.transactions.length);
  assert.ok(C.safeToSpend(d, '2026-12-17').perDay > 0);
});

console.log(`\n${passed} test groups passed`);
