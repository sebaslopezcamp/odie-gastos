import test from 'node:test';
import assert from 'node:assert/strict';
import { periodWindow, breakdown, fillBars, colorOrder, niceAxis, shortMoney, addDays, mondayOf, OTHER, NONE_LABEL } from '../www/js/spending.js';

const ex = (date, amount, category, labels = []) => ({ type: 'expense', date, amount, category, labels });

test('fechas: lunes y suma de días', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(mondayOf('2026-12-21'), '2026-12-21'); // lunes
  assert.equal(mondayOf('2026-12-20'), '2026-12-14'); // domingo
});

test('periodos: 7 días, 12 semanas y 6 meses', () => {
  const w7 = periodWindow('7d', '2026-12-21');
  assert.equal(w7.from, '2026-12-15'); assert.equal(w7.bars.length, 7);
  const w12 = periodWindow('12w', '2026-12-21');
  assert.equal(w12.bars.length, 12); assert.equal(w12.bars[11].from, '2026-12-21');
  const w6 = periodWindow('6m', '2026-12-21');
  assert.equal(w6.from, '2026-07-01'); assert.equal(w6.bars.length, 6); assert.equal(w6.bars[5].to, '2026-12-21');
});

test('desglose: agrupa por categoría, ignora no gastos y fuera del periodo', () => {
  const movs = [ex('2026-12-10', 1000, 'Comida'), ex('2026-12-11', 500, 'Comida'), ex('2026-12-12', 300, 'Gasolina'),
    { type: 'income', date: '2026-12-12', amount: 9999, category: 'Salario', labels: [] }, ex('2026-01-01', 700, 'Viejo')];
  const b = breakdown(movs, { from: '2026-12-01', to: '2026-12-31', by: 'category' });
  assert.equal(b.total, 1800); assert.equal(b.count, 3);
  assert.deepEqual(b.items.map((i) => [i.key, i.total]), [['Comida', 1500], ['Gasolina', 300]]);
});

test('más de 8 categorías: el resto va en Otros y los colores no cambian con el periodo', () => {
  const movs = [];
  for (let i = 0; i < 10; i++) movs.push(ex('2026-12-10', 1000 - i * 10, `C${i}`));
  const b = breakdown(movs, { from: '2026-12-01', to: '2026-12-31', by: 'category' });
  assert.equal(b.items.length, 9);
  const other = b.items.at(-1);
  assert.equal(other.key, OTHER); assert.equal(other.total, (1000 - 80) + (1000 - 90));
  const order = colorOrder(movs, 'category');
  const slim = breakdown([movs[3]], { from: '2026-12-01', to: '2026-12-31', by: 'category' }, order);
  assert.equal(slim.items[0].slot, 3);
});

test('etiquetas: sin etiqueta y barras por semana', () => {
  const movs = [ex('2026-12-14', 100, 'A', ['Casa']), ex('2026-12-16', 200, 'A'), ex('2026-12-21', 50, 'B', ['Casa'])];
  const b = breakdown(movs, { from: '2026-12-01', to: '2026-12-31', by: 'label' });
  assert.deepEqual(b.items.map((i) => i.key), ['Casa', NONE_LABEL].sort((x, y) => b.items.findIndex((i) => i.key === x) - b.items.findIndex((i) => i.key === y)));
  const win = periodWindow('12w', '2026-12-21');
  const bars = fillBars(movs, win, { by: 'label' });
  assert.equal(bars[10].total, 300); assert.equal(bars[11].total, 50);
  assert.equal(fillBars(movs, win, { by: 'label', key: 'Casa' })[10].total, 100);
});

test('eje y dinero corto', () => {
  const a = niceAxis(3800000);
  assert.ok(a.top >= 3800000 && a.marks[0] === 0);
  assert.equal(shortMoney(40000), '40K'); assert.equal(shortMoney(1500), '1.5K'); assert.equal(shortMoney(250), '250'); assert.equal(shortMoney(1200000), '1.2M');
});
