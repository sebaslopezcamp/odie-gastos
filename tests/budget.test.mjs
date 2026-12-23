import test from 'node:test';
import assert from 'node:assert/strict';
// Falso localStorage para que el store pueda "guardar" dentro de node
const mem = {};
globalThis.localStorage = { getItem: (k) => mem[k] ?? null, setItem: (k, v) => { mem[k] = v; } };
globalThis.window = {};
const { budgetStatus } = await import('../www/js/ledger.js');
const S = await import('../www/js/store.js');

const base = { accounts: [{ id: 'a', opening: 0 }], cards: [], expenses: [], msi: [], payments: [], recurring: [],
  txs: [
    { id: '1', type: 'expense', accountId: 'a', amount: 40000, date: '2026-12-03', category: 'Comida' },
    { id: '2', type: 'expense', accountId: 'a', amount: 30000, date: '2026-12-10', category: 'Comida' },
    { id: '3', type: 'expense', accountId: 'a', amount: 9000, date: '2026-12-11', category: 'Gasolina' },
    { id: '4', type: 'expense', accountId: 'a', amount: 70000, date: '2026-11-11', category: 'Comida' },
  ] };

test('presupuesto del mes: gastado, restante y porcentaje', () => {
  const r = budgetStatus({ ...base, budgets: { Comida: 60000, Gasolina: 20000, Viajes: 50000 } }, '2026-12');
  assert.deepEqual(r.map((x) => [x.category, x.spent, x.left, Math.round(x.pct)]), [['Comida', 70000, -10000, 117], ['Gasolina', 9000, 11000, 45], ['Viajes', 0, 50000, 0]]);
  assert.deepEqual(budgetStatus({ ...base }, '2026-12'), []);
});

test('deshacer: restoreItem devuelve lo borrado sin duplicar', async () => {
  S.replaceAll({ ...base, categories: ['Comida'], labels: [], budgets: {} }, { silent: true });
  const item = S.getTx('1');
  S.state.txs = S.state.txs.filter((t) => t.id !== '1');
  await S.restoreItem('txs', item); await S.restoreItem('txs', item);
  assert.equal(S.state.txs.filter((t) => t.id === '1').length, 1);
});

test('presupuesto: se guarda, se quita con 0 y sigue al renombrar y al borrar la categoría', async () => {
  S.replaceAll({ ...base, categories: ['Comida', 'Gasolina'], labels: [], budgets: {} }, { silent: true });
  await S.setBudget('Comida', 50000);
  assert.equal(S.state.budgets.Comida, 50000);
  await S.renameCategory('Comida', 'Súper');
  assert.deepEqual(S.state.budgets, { Súper: 50000 });
  await S.deleteCategory('Súper');
  assert.deepEqual(S.state.budgets, {});
  await S.setBudget('Gasolina', 100); await S.setBudget('Gasolina', 0);
  assert.deepEqual(S.state.budgets, {});
});

test('movimiento fijo registrado antes: el movimiento lleva la fecha real y la ocurrencia queda hecha', async () => {
  S.replaceAll({ ...base, categories: ['Salario'], labels: [], budgets: {}, txs: [], recurring: [
    { id: 'r1', name: 'Nómina', type: 'income', accountId: 'a', amount: 100000, category: 'Salario', freq: 'weekly', start: '2026-12-03' }] }, { silent: true });
  await S.confirmRecurring('r1', '2026-12-24', 120000, undefined, '2026-12-23');
  assert.equal(S.state.txs.length, 1);
  assert.deepEqual([S.state.txs[0].date, S.state.txs[0].amount], ['2026-12-23', 120000]);
  assert.ok(S.state.recurring[0].done.includes('2026-12-24'));
});
