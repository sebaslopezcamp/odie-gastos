import test from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseWallet, pairTransfers, build, importedKeys, guessType } from '../www/js/wallet-import.js';

const H = 'account;category;currency;amount;ref_currency_amount;type;payment_type;note;date;transfer;payee;labels';
const csv = [H,
  'Cash;Groceries;MXN;250.50;250.50;Expense;CASH;"leche; pan";2026-03-10T18:00:00.000Z;false;Costco;Casa',
  'Banorte;Transfer, withdraw;MXN;1000;1000;Expense;TRANSFER;;2026-03-11T18:00:00.000Z;true;;',
  'Cash;Transfer, withdraw;MXN;1000;1000;Income;TRANSFER;;2026-03-11T18:00:05.000Z;true;;',
  'Nu;Transfer, withdraw;MXN;86;86;Income;TRANSFER;;2026-03-12T18:00:00.000Z;true;;',
  'Banorte;Wage, invoices;MXN;5000;5000;Income;TRANSFER;;2026-03-13T18:00:00.000Z;false;Empresa;',
  'Cash;Food;USD;5;5;Expense;CASH;;2026-03-14T18:00:00.000Z;false;;',
  'LikeU;Shopping;MXN;300;300;Expense;CREDIT_CARD;;2026-03-15T18:00:00.000Z;false;;',
].join('\n');

const map = {
  Cash: { kind: 'account', accountId: 'a1' }, Banorte: { kind: 'account', accountId: 'a2' },
  Nu: { kind: 'account', accountId: 'a3', isYield: true }, LikeU: { kind: 'card', cardId: 'c1' },
};

test('csv: comillas y separador dentro de una nota', () => {
  assert.deepEqual(parseCsv('a;"b;c";d\n1;2;3\n'), [['a', 'b;c', 'd'], ['1', '2', '3']]);
});

test('parseWallet: normaliza y omite filas en otra moneda', () => {
  const { rows, skipped } = parseWallet(csv);
  assert.equal(rows.length, 6);
  assert.equal(skipped, 1);
  assert.equal(rows[0].amount, 25050);
  assert.equal(rows[0].note, 'leche; pan');
  assert.throws(() => parseWallet('hola;mundo\n1;2'), /Wallet/);
});

test('transferencias: une salida y entrada; deja suelta la que no tiene par', () => {
  const { rows } = parseWallet(csv);
  const { pairs, loose } = pairTransfers(rows);
  assert.equal(pairs.length, 1);
  assert.equal(pairs[0].from.account, 'Banorte');
  assert.equal(loose.length, 1);
  assert.equal(loose[0].account, 'Nu');
});

test('build: gastos, transferencia, rendimiento, ingreso y tarjeta', () => {
  const { rows } = parseWallet(csv);
  const r = build(rows, map);
  const by = (t) => r.txs.filter((x) => x.type === t);
  assert.equal(by('transfer').length, 1);
  assert.equal(by('transfer')[0].toAccountId, 'a1');
  assert.equal(by('yield').length, 1);
  assert.equal(by('yield')[0].amount, 8600);
  assert.equal(by('income').length, 1);
  assert.equal(by('expense')[0].payee, 'Costco');
  assert.deepEqual(by('expense')[0].labels, ['Casa']);
  assert.equal(r.expenses.length, 1);
  assert.equal(r.expenses[0].cardId, 'c1');
  assert.ok(r.categories.includes('Groceries'));
  assert.deepEqual(r.labels, ['Casa']);
});

test('build: al importar otra vez no duplica', () => {
  const { rows } = parseWallet(csv);
  const first = build(rows, map);
  const seen = importedKeys({ txs: first.txs, expenses: first.expenses });
  const again = build(rows, map, seen);
  assert.equal(again.txs.length + again.expenses.length, 0);
  assert.ok(again.counts.duplicados > 0);
});

test('build: cuentas omitidas y adivinar tipo', () => {
  const { rows } = parseWallet(csv);
  const r = build(rows, { ...map, Cash: { kind: 'skip' } });
  assert.ok(!r.txs.some((x) => x.accountId === 'a1' && x.type === 'expense'));
  assert.equal(guessType('EdenRed'), 'vouchers');
  assert.equal(guessType('Cash'), 'cash');
  assert.equal(guessType('Nu'), 'yield');
  assert.equal(guessType('BBVA Nómina'), 'debit');
});
