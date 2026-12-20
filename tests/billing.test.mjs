import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../www/js/billing.js';

const bbva = { id: 'c1', name: 'BBVA', cutoffDay: 5, dueDay: 25 };     // límite el mismo mes del corte
const banamex = { id: 'c2', name: 'Banamex', cutoffDay: 20, dueDay: 10 }; // límite el mes siguiente
const fin31 = { id: 'c3', name: 'Fin de mes', cutoffDay: 31, dueDay: 20 };

test('el corte se recorta en meses cortos', () => {
  assert.equal(B.cutoffInMonth(fin31, 2026, 2), '2026-02-28');
  assert.equal(B.cutoffInMonth(fin31, 2028, 2), '2028-02-29');
  assert.equal(B.cutoffInMonth(fin31, 2026, 4), '2026-04-30');
});

test('a qué corte pertenece un cargo', () => {
  assert.equal(B.statementCutoffFor(bbva, '2026-11-05'), '2026-11-05'); // el día del corte entra
  assert.equal(B.statementCutoffFor(bbva, '2026-11-06'), '2026-12-05');
  assert.equal(B.statementCutoffFor(bbva, '2026-12-20'), '2027-01-05'); // cambio de año
  assert.equal(B.statementCutoffFor(fin31, '2026-02-15'), '2026-02-28');
});

test('fecha límite de pago', () => {
  assert.equal(B.dueDateFor(bbva, '2026-11-05'), '2026-11-25');
  assert.equal(B.dueDateFor(banamex, '2026-11-20'), '2026-12-10');
  assert.equal(B.dueDateFor(banamex, '2026-12-20'), '2027-01-10');
  assert.equal(B.dueDateFor(fin31, '2026-01-31'), '2026-02-20');
});

test('inicio del periodo', () => {
  assert.equal(B.periodStart(bbva, '2026-11-05'), '2026-10-06');
  assert.equal(B.periodStart(fin31, '2026-03-31'), '2026-03-01');
});

test('mensualidades MSI suman el total exacto', () => {
  const arr = B.msiInstallments(1000000, 3); // $10,000 a 3 meses
  assert.deepEqual(arr, [333333, 333333, 333334]);
  assert.equal(arr.reduce((a, b) => a + b), 1000000);
});

test('calendario MSI: la primera mensualidad sale en el primer corte después de la compra', () => {
  const tele = { id: 'm1', cardId: 'c1', date: '2026-11-10', amount: 1200000, months: 12, desc: 'Tele' };
  const s = B.msiSchedule(bbva, tele);
  assert.equal(s.length, 12);
  assert.equal(s[0].cutoff, '2026-12-05');
  assert.equal(s[1].cutoff, '2027-01-05');
  assert.equal(s[11].cutoff, '2027-11-05');
  assert.equal(s[0].amount, 100000);
});

test('estado de cuenta: gastos + MSI + pagos', () => {
  const data = {
    expenses: [
      { id: 'e1', cardId: 'c1', date: '2026-10-10', amount: 50000, desc: 'Súper' },
      { id: 'e2', cardId: 'c1', date: '2026-11-05', amount: 25050, desc: 'Gasolina' }, // día de corte, entra
      { id: 'e3', cardId: 'c1', date: '2026-11-06', amount: 99900, desc: 'Siguiente periodo' },
      { id: 'e4', cardId: 'c2', date: '2026-10-10', amount: 77700, desc: 'Otra tarjeta' },
    ],
    msi: [{ id: 'm1', cardId: 'c1', date: '2026-09-15', amount: 600000, months: 6, desc: 'Refri' }],
    payments: [],
  };
  // Corte 5 nov: gastos e1, e2 + mensualidad 2 de 6 del refri (la 1 salió el 5 oct)
  const st = B.statement(bbva, '2026-11-05', data, '2026-11-08');
  assert.equal(st.items.length, 3);
  const msiItem = st.items.find((i) => i.kind === 'msi');
  assert.equal(msiItem.n, 2);
  assert.equal(st.total, 50000 + 25050 + 100000);
  assert.equal(st.status, 'por-pagar');
  assert.equal(st.due, '2026-11-25');
  assert.equal(st.daysToDue, 17);

  data.payments.push({ id: 'p1', cardId: 'c1', cutoff: '2026-11-05', amount: st.total, date: '2026-11-08' });
  assert.equal(B.statement(bbva, '2026-11-05', data, '2026-11-08').status, 'pagado');

  // Abierto mientras no pase el corte
  assert.equal(B.statement(bbva, '2026-12-05', data, '2026-11-08').status, 'abierto');
});

test('vencido si pasa la fecha límite sin pagar', () => {
  const data = { expenses: [{ id: 'e1', cardId: 'c1', date: '2026-10-10', amount: 1000, desc: 'x' }], msi: [], payments: [] };
  assert.equal(B.statement(bbva, '2026-11-05', data, '2026-11-26').status, 'vencido');
  const pend = B.pendingPayments([bbva], data, '2026-11-26');
  assert.equal(pend.length, 1);
  assert.equal(pend[0].st.status, 'vencido');
});

test('resumen de tarjeta y progreso MSI', () => {
  const data = {
    expenses: [{ id: 'e1', cardId: 'c2', date: '2026-11-01', amount: 30000, desc: 'Farmacia' }],
    msi: [{ id: 'm1', cardId: 'c2', date: '2026-09-01', amount: 300000, months: 3, desc: 'Lavadora' }],
    payments: [],
  };
  // Banamex corte 20. Hoy 8 nov: periodo abierto cierra 20 nov; último cerrado 20 oct (límite 10 nov)
  const sum = B.cardSummary(banamex, data, '2026-11-08');
  assert.equal(sum.open.cutoff, '2026-11-20');
  assert.equal(sum.last.cutoff, '2026-10-20');
  assert.equal(sum.last.status, 'por-pagar');
  assert.equal(sum.open.total, 30000 + 100000); // farmacia + mensualidad 3 de 3

  const prog = B.msiProgress(banamex, data.msi[0], '2026-11-08');
  assert.equal(prog.billedCount, 2);
  assert.equal(prog.remainingAmount, 100000);
  assert.equal(prog.current.n, 3);
  assert.equal(prog.finished, false);
  assert.equal(B.msiProgress(banamex, data.msi[0], '2026-11-21').finished, true);
});

test('dinero: parseo y formato', () => {
  assert.equal(B.parseMoney('1,234.5'), 123450);
  assert.equal(B.parseMoney('$ 99'), 9900);
  assert.ok(Number.isNaN(B.parseMoney('abc')));
  assert.ok(Number.isNaN(B.parseMoney('1.234')));
  assert.equal(B.fmtMoney(123450), '$1,234.50');
});

test('fechas en español', () => {
  assert.equal(B.fmtDate('2026-11-25', { weekday: true }), 'miércoles 25 de noviembre');
  assert.equal(B.fmtRelative(1), 'mañana');
});

test('cortes anteriores a dar de alta la tarjeta no salen como vencidos', () => {
  const card = { ...bbva, since: '2026-11-08' };
  const data = { expenses: [], msi: [{ id: 'm1', cardId: 'c1', date: '2026-09-15', amount: 1200000, months: 12, desc: 'Tele' }], payments: [] };
  assert.equal(B.statement(card, '2026-10-05', data, '2026-11-08').status, 'previo');
  // El corte del 5 nov vence el 25 nov (después del alta): sí se cobra
  assert.equal(B.statement(card, '2026-11-05', data, '2026-11-08').status, 'por-pagar');
  assert.equal(B.pendingPayments([card], data, '2026-11-08').length, 1);
});

test('calendario: casillas de cada mes (semana empieza en domingo)', () => {
  const nov = B.monthMatrix(2026, 11); // 1 nov 2026 es domingo
  assert.equal(nov.length, 30);
  assert.equal(nov[0], '2026-11-01');
  const feb = B.monthMatrix(2028, 2); // 1 feb 2028 es martes, año bisiesto
  assert.deepEqual(feb.slice(0, 3), [null, null, '2028-02-01']);
  assert.equal(feb.filter(Boolean).length, 29);
  assert.equal(B.monthMatrix(2026, 8).findIndex(Boolean), 6); // 1 ago 2026 es sábado
});

test('la categoría llega al estado de cuenta (gastos y MSI)', () => {
  const data = {
    expenses: [{ id: 'e1', cardId: 'c1', date: '2026-10-10', amount: 100, desc: '', category: 'Súper' }],
    msi: [{ id: 'm1', cardId: 'c1', date: '2026-10-12', amount: 600, months: 3, desc: 'Tele', category: 'Casa' }],
    payments: [],
  };
  const st = B.statement(bbva, '2026-11-05', data, '2026-11-08');
  assert.deepEqual(st.items.map((i) => i.category), ['Súper', 'Casa']);
});

test('fila de tabla de MSI: fechas de primer y último pago, cargo total y pago del mes', () => {
  const card = { id: 'c', cutoffDay: 5, dueDay: 25, since: '2026-01-01' };
  const msi = { id: 'm', date: '2026-10-20', amount: 1200000, months: 6, desc: 'Celular' };
  const r = B.msiTableRow(card, msi, '2026-11-09');
  assert.equal(r.concept, 'Celular');
  assert.equal(r.firstDue, '2026-11-25');   // primer corte: 5 nov -> límite 25 nov
  assert.equal(r.lastDue, '2027-04-25');    // sexto corte: 5 abr -> límite 25 abr
  assert.equal(r.total, 1200000);
  assert.equal(r.monthly, 200000);
  assert.equal(r.months, 6);
});

test('fecha del saludo: Lunes - 9/NOV/2026', () => {
  assert.equal(B.fmtDateGreeting('2026-11-09'), 'Lunes - 9/NOV/2026');
  assert.equal(B.fmtDateGreeting('2027-03-14'), 'Domingo - 14/MAR/2027');
});
