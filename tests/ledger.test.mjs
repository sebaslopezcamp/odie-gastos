import test from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../www/js/ledger.js';

const base = () => ({
  accounts: [
    { id: 'cash', name: 'Efectivo', type: 'cash', opening: 50000 },
    { id: 'deb', name: 'Débito', type: 'debit', opening: 100000 },
    { id: 'nu', name: 'Nu', type: 'yield', opening: 0 },
  ],
  cards: [{ id: 'c1', name: 'BBVA', cutoffDay: 5, dueDay: 25 }],
  txs: [
    { id: 't1', type: 'expense', accountId: 'deb', amount: 25000, date: '2026-12-10', ts: 1, category: 'Groceries' },
    { id: 't2', type: 'income', accountId: 'deb', amount: 500000, date: '2026-12-01', ts: 2, category: 'Wage, invoices' },
    { id: 't3', type: 'transfer', accountId: 'deb', toAccountId: 'nu', amount: 200000, date: '2026-12-02', ts: 3 },
    { id: 't4', type: 'yield', accountId: 'nu', amount: 8642, date: '2026-12-03', ts: 4 },
    { id: 't5', type: 'transfer', accountId: 'deb', toAccountId: 'cash', amount: 30000, date: '2026-12-04', ts: 5 },
  ],
  expenses: [{ id: 'e1', cardId: 'c1', amount: 150000, date: '2026-12-10', ts: 6, category: 'Shopping', desc: 'Tenis' }],
  msi: [{ id: 'm1', cardId: 'c1', amount: 600000, months: 6, date: '2026-12-12', ts: 7, category: 'Home, garden' }],
  payments: [{ id: 'p1', cardId: 'c1', cutoff: '2026-12-05', amount: 100000, date: '2026-12-15', ts: 8, fromAccountId: 'deb' }],
});

test('saldo: inicial + ingresos − gastos ± transferencias − pagos de tarjeta', () => {
  const d = base();
  // débito: 100000 − 25000 + 500000 − 200000 − 30000 − 100000(pago de tarjeta) = 245000
  assert.equal(L.accountBalance(d.accounts[1], d), 245000);
  assert.equal(L.accountBalance(d.accounts[0], d), 80000);  // 50000 + 30000
  assert.equal(L.accountBalance(d.accounts[2], d), 208642); // 200000 + rendimiento
});

test('el saldo total suma las cuentas (las tarjetas no cuentan)', () => {
  const d = base();
  assert.equal(L.totalBalance(d), 245000 + 80000 + 208642);
});

test('una transferencia no cambia el total, solo mueve el dinero', () => {
  const d = base();
  const before = L.totalBalance(d);
  d.txs.push({ id: 'x', type: 'transfer', accountId: 'cash', toAccountId: 'nu', amount: 10000, date: '2026-12-16', ts: 9 });
  assert.equal(L.totalBalance(d), before);
});

test('ajustar saldo crea un movimiento con la diferencia y deja el saldo en lo real', () => {
  const d = base();
  const adj = L.adjustmentFor(d.accounts[1], d, 240000, '2026-12-20', 99);
  assert.equal(adj.amount, -5000);
  d.txs.push({ id: 'a', ...adj });
  assert.equal(L.accountBalance(d.accounts[1], d), 240000);
  assert.equal(L.adjustmentFor(d.accounts[1], d, 240000, '2026-12-20'), null); // ya cuadra
  const up = L.adjustmentFor(d.accounts[0], d, 90000, '2026-12-20');
  assert.equal(up.amount, 10000);
});

test('rendimientos acumulados de una cuenta, con rango de fechas', () => {
  const d = base();
  d.txs.push({ id: 'y2', type: 'yield', accountId: 'nu', amount: 1000, date: '2026-11-30', ts: 10 });
  assert.equal(L.yieldTotal(d.accounts[2], d), 9642);
  assert.equal(L.yieldTotal(d.accounts[2], d, { from: '2026-12-01' }), 8642);
});

test('lista unificada: del más nuevo al más viejo e incluye tarjetas, MSI y pagos', () => {
  const d = base();
  const list = L.movements(d);
  assert.equal(list.length, 5 + 1 + 1 + 1);
  assert.deepEqual(list.map((m) => m.date), [...list.map((m) => m.date)].sort().reverse());
  assert.equal(list[0].key, 'p:p1');
  const msi = list.find((m) => m.kind === 'msi');
  assert.equal(msi.signed, -600000); // la compra a meses cuenta completa el día de la compra
  const tr = list.find((m) => m.id === 't3');
  assert.equal(tr.signed, 0);
  assert.equal(tr.sub, 'Débito → Nu');
});

test('en el mismo día, el último registrado sale primero', () => {
  const d = base();
  d.txs.push({ id: 'z', type: 'expense', accountId: 'cash', amount: 100, date: '2026-12-10', ts: 500, category: 'Taxi' });
  const same = L.movements(d).filter((m) => m.date === '2026-12-10');
  assert.equal(same[0].id, 'z');
});

test('movimientos de una cuenta incluyen transferencias de entrada y de salida con su signo', () => {
  const d = base();
  const nu = L.accountMovements(d, 'nu');
  assert.deepEqual(nu.map((m) => m.id).sort(), ['t3', 't4']);
  const t3 = nu.find((m) => m.id === 't3');
  assert.equal(L.signedFor(t3, 'nu'), 200000);
  assert.equal(L.signedFor(t3, 'deb'), -200000);
  assert.equal(L.accountMovements(d, 'deb').find((m) => m.kind === 'cardpay').signed, -100000);
});

test('resumen del mes: gastos (con tarjeta y MSI), ingresos y categorías', () => {
  const d = base();
  const s = L.monthSummary(d, '2026-12');
  assert.equal(s.expense, 25000 + 150000 + 600000);
  assert.equal(s.income, 500000);
  assert.deepEqual(s.categories.map((c) => c.category), ['Home, garden', 'Shopping', 'Groceries']);
  assert.equal(L.monthSummary(d, '2026-11').expense, 0);
});

test('un pago de tarjeta sin cuenta de origen no mueve ningún saldo', () => {
  const d = base();
  d.payments[0].fromAccountId = null;
  assert.equal(L.accountBalance(d.accounts[1], d), 345000);
});

import { shiftMonth, periodRange, rangeSummary, monthlySeries, yieldMonthly, filterMovements, movements } from '../www/js/ledger.js';

const rep = {
  accounts: [{ id: 'a', name: 'Nómina', type: 'debit', opening: 0 }, { id: 'n', name: 'Nu', type: 'yield', opening: 0 }],
  cards: [{ id: 'c', name: 'LikeU' }], msi: [], payments: [],
  expenses: [{ id: 'e1', cardId: 'c', date: '2026-02-03', amount: 30000, category: 'Shopping', desc: 'Zapatos' }],
  txs: [
    { id: '1', type: 'expense', accountId: 'a', amount: 10000, date: '2026-02-10', ts: 1, category: 'Groceries', payee: 'Costco', labels: ['Casa'] },
    { id: '2', type: 'expense', accountId: 'a', amount: 5000, date: '2026-01-10', ts: 2, category: 'Groceries' },
    { id: '3', type: 'income', accountId: 'a', amount: 90000, date: '2026-02-01', ts: 3, category: 'Wage, invoices' },
    { id: '4', type: 'yield', accountId: 'n', amount: 800, date: '2026-02-15', ts: 4 },
    { id: '5', type: 'yield', accountId: 'n', amount: 700, date: '2026-01-15', ts: 5 },
    { id: '6', type: 'transfer', accountId: 'a', toAccountId: 'n', amount: 20000, date: '2026-02-05', ts: 6 },
  ],
};

test('periodos: meses y años', () => {
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-11', 3), '2027-02');
  const m = periodRange('mes', '2026-02');
  assert.deepEqual([m.from, m.prev.from], ['2026-02-01', '2026-01-01']);
  assert.equal(periodRange('anio', '2026').prev.to, '2025-12-31');
  assert.equal(periodRange('todo').prev, null);
});

test('rangeSummary: separa categorías y comercios, ignora transferencias y rendimientos', () => {
  const r = rangeSummary(rep, '2026-02-01', '2026-02-31');
  assert.equal(r.expense, 40000);
  assert.equal(r.income, 90000);
  assert.equal(r.net, 50000);
  assert.equal(r.categories[0].category, 'Shopping');
  assert.deepEqual(r.payees.map((p) => p.payee).sort(), ['Costco', 'Zapatos']);
});

test('series mensuales de gasto y de rendimientos', () => {
  const s = monthlySeries(rep, '2026-02', 3);
  assert.deepEqual(s.map((x) => x.ym), ['2025-12', '2026-01', '2026-02']);
  assert.deepEqual(s.map((x) => x.expense), [0, 5000, 40000]);
  assert.deepEqual(yieldMonthly(rep, 'n', '2026-02', 2).map((x) => x.total), [700, 800]);
  assert.equal(yieldMonthly(rep, 'a', '2026-02', 2).reduce((s2, x) => s2 + x.total, 0), 0);
});

test('filtros y búsqueda (sin importar acentos ni mayúsculas)', () => {
  const all = movements(rep);
  assert.equal(filterMovements(all, { q: 'costco' }).length, 1);
  assert.equal(filterMovements(all, { q: 'nomina' }).length, 4);
  assert.equal(filterMovements(all, { type: 'yield' }).length, 2);
  assert.equal(filterMovements(all, { accountId: 'n' }).length, 3);
  assert.equal(filterMovements(all, { label: 'Casa' }).length, 1);
  assert.equal(filterMovements(all, { category: 'Groceries', from: '2026-02-01' }).length, 1);
  assert.equal(filterMovements(all, {}).length, all.length);
});
