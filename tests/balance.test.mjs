import test from 'node:test';
import assert from 'node:assert/strict';
import { balanceSeries, balanceFrom, niceRange } from '../www/js/balance.js';

const data = {
  accounts: [{ id: 'a', opening: 10000 }, { id: 'b', opening: 5000 }, { id: 'x', opening: 99999, archived: true }],
  txs: [
    { type: 'income', accountId: 'a', amount: 2000, date: '2026-12-01' },
    { type: 'expense', accountId: 'a', amount: 500, date: '2026-12-03' },
    { type: 'transfer', accountId: 'a', toAccountId: 'b', amount: 1000, date: '2026-12-03' },
    { type: 'expense', accountId: 'a', amount: 300, date: '2026-11-20' },
  ],
  payments: [{ fromAccountId: 'b', amount: 400, date: '2026-12-04' }],
};

test('saldo diario: apertura, movimientos previos, transferencias internas y pagos', () => {
  const s = balanceSeries(data, '2026-12-01', '2026-12-05');
  assert.equal(s.length, 5);
  assert.equal(s[0].balance, 15000 - 300 + 2000);
  assert.equal(s[2].balance, 15000 - 300 + 2000 - 500);
  assert.equal(s[3].balance, s[2].balance - 400);
  assert.equal(s[4].balance, s[3].balance);
});

test('inicio por periodo', () => {
  assert.equal(balanceFrom('30d', '2026-12-21'), '2026-11-22');
  assert.equal(balanceFrom('7d', '2026-12-21'), '2026-12-15');
  assert.equal(balanceFrom('todo', '2026-12-21', '2026-01-05'), '2026-01-05');
  assert.equal(balanceFrom('6m', '2026-12-21'), '2026-06-21');
});

test('eje redondo', () => {
  const r = niceRange(212000, 345000);
  assert.ok(r.lo <= 212000 && r.hi >= 345000 && r.marks.length >= 3 && r.marks.length <= 7);
  const flat = niceRange(1000, 1000);
  assert.ok(flat.lo < 1000 && flat.hi > 1000);
});
