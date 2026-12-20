import test from 'node:test';
import assert from 'node:assert/strict';
import { occurrences, pending, upcoming, nextDate } from '../www/js/recurring.js';

test('mensual: respeta el día y recorta en meses cortos', () => {
  const r = { freq: 'monthly', start: '2026-01-31', day: 31 };
  assert.deepEqual(occurrences(r, '2026-01-01', '2026-04-30'), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
});

test('no hay fechas antes del inicio ni después del fin', () => {
  const r = { freq: 'monthly', start: '2026-03-10', day: 10, end: '2026-05-10' };
  assert.deepEqual(occurrences(r, '2026-01-01', '2026-12-31'), ['2026-03-10', '2026-04-10', '2026-05-10']);
});

test('dos veces al mes y cambio de año', () => {
  const r = { freq: 'twice', start: '2026-12-01', day: 15, day2: 30 };
  assert.deepEqual(occurrences(r, '2026-12-01', '2027-01-31'), ['2026-12-15', '2026-12-30', '2027-01-15', '2027-01-30']);
});

test('semanal y cada 2 semanas desde la fecha de inicio', () => {
  assert.deepEqual(occurrences({ freq: 'weekly', start: '2026-12-01' }, '2026-12-10', '2026-12-25'), ['2026-12-15', '2026-12-22']);
  assert.deepEqual(occurrences({ freq: 'biweekly', start: '2026-12-04' }, '2026-12-05', '2027-01-10'), ['2026-12-18', '2027-01-01']);
});

test('anual', () => {
  const r = { freq: 'yearly', start: '2024-02-29' };
  assert.deepEqual(occurrences(r, '2025-01-01', '2026-12-31'), ['2025-02-28', '2026-02-28']);
});

test('pendientes: solo lo que ya llegó, no confirmado y dentro de la ventana', () => {
  const data = { recurring: [
    { id: 'r1', name: 'Renta', freq: 'monthly', start: '2026-01-01', day: 1, done: ['2026-12-01'] },
    { id: 'r2', name: 'Netflix', freq: 'monthly', start: '2026-12-10', day: 10 },
    { id: 'r3', name: 'Gym', freq: 'monthly', start: '2026-12-25', day: 25 },
  ] };
  const p = pending(data, '2026-12-20');
  assert.deepEqual(p.map((x) => `${x.rule.name}@${x.date}`), ['Netflix@2026-12-10']);
});

test('pendientes: una fecha antigua sin confirmar sigue apareciendo (y no más de 45 días atrás)', () => {
  const data = { recurring: [{ id: 'r1', name: 'Renta', freq: 'monthly', start: '2026-01-01', day: 1 }] };
  assert.deepEqual(pending(data, '2026-12-20').map((x) => x.date), ['2026-12-01']);
  assert.deepEqual(pending(data, '2026-12-20').length, 1);
});

test('próximas fechas y siguiente fecha', () => {
  const data = { recurring: [{ id: 'r1', name: 'Gym', freq: 'monthly', start: '2026-12-25', day: 25 }] };
  assert.deepEqual(upcoming(data, '2026-12-20', 14).map((x) => x.date), ['2026-12-25']);
  assert.equal(nextDate(data.recurring[0], '2026-12-26'), '2027-01-25');
  assert.equal(nextDate({ freq: 'monthly', start: '2026-01-01', day: 1, end: '2026-02-01' }, '2026-12-20'), null);
});
