import test from 'node:test';
import assert from 'node:assert/strict';
import { creditUsed, creditStatus, creditLevel, creditSeries } from '../www/js/billing.js';

const card = { id: 'c', cutoffDay: 10, dueDay: 30, limit: 100000, since: '2026-01-01' };
const data = {
  expenses: [{ cardId: 'c', date: '2026-03-05', amount: 20000 }, { cardId: 'x', date: '2026-03-05', amount: 99999 }],
  msi: [{ cardId: 'c', date: '2026-03-06', amount: 60000, months: 6 }],
  payments: [{ cardId: 'c', cutoff: '2026-03-10', amount: 10000, date: '2026-03-25' }],
};

test('el MSI ocupa el límite completo y los pagos lo liberan', () => {
  assert.equal(creditUsed(card, data, '2026-03-20'), 80000);
  assert.equal(creditUsed(card, data, '2026-03-30'), 70000);
  assert.equal(creditUsed(card, data, '2026-03-01'), 0);
});

test('estado, nivel y tarjeta sin límite', () => {
  const s = creditStatus(card, data, '2026-03-30');
  assert.deepEqual([s.used, s.available, Math.round(s.pct)], [70000, 30000, 70]);
  assert.equal(creditStatus({ ...card, limit: undefined }, data), null);
  assert.deepEqual([creditLevel(20), creditLevel(50), creditLevel(90)], ['ok', 'warn', 'danger']);
});

test('MSI que empezó antes de usar la app no cuenta las mensualidades ya vencidas', () => {
  const c2 = { ...card, since: '2026-03-15' };
  const d2 = { expenses: [], payments: [], msi: [{ cardId: 'c', date: '2026-01-06', amount: 60000, months: 6 }] };
  // cortes 10-ene, 10-feb (vencen el 30-ene y 28/30-feb) ya vencidos al alta: 2 de 6 no cuentan
  assert.equal(creditUsed(c2, d2, '2026-03-20'), 40000);
});

test('serie diaria', () => {
  const s = creditSeries([card], data, '2026-03-04', '2026-03-06');
  assert.deepEqual(s.map((x) => x.used), [0, 20000, 80000]);
  assert.equal(s[2].pct, 80);
});
