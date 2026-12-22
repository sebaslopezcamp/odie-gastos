// Lógica pura de la gráfica de gastos por categoría o etiqueta (sin pantalla; se prueba con node).
// Fechas "YYYY-MM-DD" siempre; se calculan en UTC para que no dependan de la zona horaria.

export const NONE_CAT = 'Sin categoría';
export const NONE_LABEL = 'Sin etiqueta';
export const OTHER = 'Otros';
export const MAX_SLICES = 8;

const MS = 86400000;
const toD = (iso) => new Date(`${iso}T00:00:00Z`);
const toISO = (d) => d.toISOString().slice(0, 10);
export const addDays = (iso, n) => toISO(new Date(toD(iso).getTime() + n * MS));
/** Lunes de la semana de esa fecha. */
export const mondayOf = (iso) => addDays(iso, -((toD(iso).getUTCDay() + 6) % 7));
const firstOfMonth = (iso) => `${iso.slice(0, 7)}-01`;
export function addMonths(iso, n) {
  const d = toD(firstOfMonth(iso));
  d.setUTCMonth(d.getUTCMonth() + n);
  return toISO(d);
}
const endOfMonth = (iso) => addDays(addMonths(iso, 1), -1);

export const PERIODS = [
  ['7d', '7 días'], ['30d', '30 días'], ['mes', 'Este mes'], ['12w', '12 semanas'], ['6m', '6 meses'], ['1y', '1 año'], ['todo', 'Todo'],
];

/** Rango, tamaño de barras ('day' | 'week' | 'month') y lista de barras vacías del periodo. `first` = primer movimiento (para "Todo"). */
export function periodWindow(kind, today, first = today) {
  let from; let bucket;
  if (kind === '7d') { from = addDays(today, -6); bucket = 'day'; }
  else if (kind === '30d') { from = addDays(today, -29); bucket = 'day'; }
  else if (kind === 'mes') { from = firstOfMonth(today); bucket = 'day'; }
  else if (kind === '12w') { from = addDays(mondayOf(today), -77); bucket = 'week'; }
  else if (kind === '6m') { from = addMonths(today, -5); bucket = 'month'; }
  else if (kind === '1y') { from = addMonths(today, -11); bucket = 'month'; }
  else { from = firstOfMonth(first > today ? today : first); bucket = 'month'; }
  const bars = [];
  if (bucket === 'day') {
    for (let d = from; d <= today; d = addDays(d, 1)) bars.push({ from: d, to: d, total: 0, count: 0 });
  } else if (bucket === 'week') {
    for (let d = from; d <= today; d = addDays(d, 7)) bars.push({ from: d, to: addDays(d, 6) > today ? today : addDays(d, 6), total: 0, count: 0 });
  } else {
    for (let d = from; d <= today; d = addMonths(d, 1)) bars.push({ from: d, to: endOfMonth(d) > today ? today : endOfMonth(d), total: 0, count: 0 });
  }
  return { from, to: today, bucket, bars };
}

/** Gastos (solo gastos; los pagos de tarjeta y las transferencias no cuentan). */
export const expensesOf = (movs) => movs.filter((m) => m.type === 'expense');

/** Las llaves de un movimiento según se agrupe por categoría o por etiqueta. */
export function keysOf(m, by) {
  if (by === 'label') return m.labels && m.labels.length ? m.labels : [NONE_LABEL];
  return [m.category || NONE_CAT];
}

/** Orden fijo de colores: por lo gastado en todo el historial, para que cada categoría conserve su color al cambiar de periodo. */
export function colorOrder(movs, by) {
  const tot = new Map();
  for (const m of expensesOf(movs)) for (const k of keysOf(m, by)) tot.set(k, (tot.get(k) || 0) + m.amount);
  return [...tot].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es')).map(([k]) => k);
}

/** Gasto del periodo por categoría/etiqueta; lo que pasa de MAX_SLICES se junta en "Otros". */
export function breakdown(movs, { from, to, by }, order = colorOrder(movs, by)) {
  const tot = new Map();
  const cnt = new Map();
  let total = 0;
  let count = 0;
  for (const m of expensesOf(movs)) {
    if (m.date < from || m.date > to) continue;
    total += m.amount; count += 1;
    for (const k of keysOf(m, by)) { tot.set(k, (tot.get(k) || 0) + m.amount); cnt.set(k, (cnt.get(k) || 0) + 1); }
  }
  const rank = (k) => { const i = order.indexOf(k); return i < 0 ? 999 : i; };
  const all = [...tot].map(([key, t]) => ({ key, total: t, count: cnt.get(key), slot: rank(key) })).sort((a, b) => b.total - a.total);
  const shown = all.filter((x) => x.slot < MAX_SLICES);
  const rest = all.filter((x) => x.slot >= MAX_SLICES);
  const items = shown.slice();
  if (rest.length) items.push({ key: OTHER, total: rest.reduce((s, x) => s + x.total, 0), count: rest.reduce((s, x) => s + x.count, 0), slot: -1, other: true });
  return { total, count, items };
}

/** Llena las barras del periodo con el gasto (de todo, o solo de la categoría/etiqueta elegida). */
export function fillBars(movs, win, { by, key = null } = {}) {
  const bars = win.bars.map((b) => ({ ...b, total: 0, count: 0 }));
  for (const m of expensesOf(movs)) {
    if (m.date < win.from || m.date > win.to) continue;
    if (key && !keysOf(m, by).includes(key)) continue;
    // las barras van en orden, buscamos la última que empieza antes o en esa fecha
    let lo = 0; let hi = bars.length - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (bars[mid].from <= m.date) lo = mid; else hi = mid - 1; }
    bars[lo].total += m.amount; bars[lo].count += 1;
  }
  return bars;
}

/** Máximo "redondo" para el eje vertical y sus marcas (en centavos). */
export function niceAxis(maxCents, ticks = 4) {
  const max = Math.max(maxCents, 100) / 100;
  const raw = max / ticks;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const f = raw / pow;
  const step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * pow;
  const top = Math.ceil(max / step) * step;
  const marks = [];
  for (let v = 0; v <= top + 1e-9; v += step) marks.push(Math.round(v * 100));
  return { top: Math.round(top * 100), marks };
}

/** 1500 -> "1.5K", 25000 -> "25K", 1200000 -> "1.2M" (recibe pesos enteros). */
export function shortMoney(pesos) {
  const a = Math.abs(pesos);
  const f = (n, s) => `${(Math.round(n * 10) / 10).toString().replace(/\.0$/, '')}${s}`;
  if (a >= 1e6) return f(pesos / 1e6, 'M');
  if (a >= 1e3) return f(pesos / 1e3, 'K');
  return String(Math.round(pesos));
}
