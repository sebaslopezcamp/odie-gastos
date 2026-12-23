import test from 'node:test';
import assert from 'node:assert/strict';
import * as R from '../www/js/recurring.js';

test('fixedTotals: pasa todo a mes o a semana y omite terminados', () => {
  const data = { recurring: [
    { id: 'a', type: 'income', freq: 'weekly', amount: 1200000, start: '2026-01-01' },
    { id: 'b', type: 'expense', freq: 'monthly', amount: 20000, start: '2026-01-05', day: 5 },
    { id: 'c', type: 'expense', freq: 'yearly', amount: 120000, start: '2026-03-10' },
    { id: 'd', type: 'expense', freq: 'monthly', amount: 99900, start: '2025-01-05', day: 5, end: '2025-06-01' },
  ] };
  const m = R.fixedTotals(data, '2026-12-23', 'month');
  assert.equal(m.income, Math.round(1200000 * 52 / 12));
  assert.equal(m.expense, 20000 + 10000);
  assert.equal(m.net, m.income - m.expense);
  const w = R.fixedTotals(data, '2026-12-23', 'week');
  assert.equal(w.income, 1200000);
});
