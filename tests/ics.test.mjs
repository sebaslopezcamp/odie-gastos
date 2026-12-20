import test from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs } from '../www/js/ics.js';

const data = {
  cards: [{ id: 'c1', name: 'BBVA', cutoffDay: 5, dueDay: 25 }, { id: 'c2', name: 'Banamex, Oro', cutoffDay: 20, dueDay: 10 }],
  settings: { reminderDays: 3 },
};
const now = new Date('2026-12-20T12:00:00Z');

test('genera un calendario válido con eventos de todo el día', () => {
  const ics = buildIcs(data, '2026-12-20', { now });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
  const begins = (ics.match(/BEGIN:VEVENT/g) || []).length;
  assert.equal(begins, (ics.match(/END:VEVENT/g) || []).length);
  assert.ok(begins > 20);
  assert.match(ics, /DTSTART;VALUE=DATE:20270125\r\n/); // límite BBVA tras el corte del 5 de enero
});

test('no incluye fechas ya pasadas y los UID son estables', () => {
  const a = buildIcs(data, '2026-12-20', { now });
  const b = buildIcs(data, '2026-12-20', { now: new Date('2026-12-21T00:00:00Z') });
  const uids = (s) => s.match(/UID:.*/g);
  assert.deepEqual(uids(a), uids(b));
  assert.ok(!/DTSTART;VALUE=DATE:20261[01]/.test(a));
  assert.equal(new Set(uids(a)).size, uids(a).length);
});

test('aviso 3 días antes a las 9:00 y el mismo día a las 9:00', () => {
  const ics = buildIcs(data, '2026-12-20', { now, months: 1 });
  assert.match(ics, /TRIGGER:-P2DT15H/);
  assert.match(ics, /TRIGGER:PT9H/);
});

test('escapa comas y respeta el límite de 75 caracteres por línea', () => {
  const ics = buildIcs(data, '2026-12-20', { now, months: 2 });
  assert.match(ics, /SUMMARY:Pagar Banamex\\, Oro/);
  for (const l of ics.split('\r\n')) assert.ok(l.length <= 75, l);
});
