// Evolución del saldo total (lógica pura, se prueba con node). Dinero en centavos, fechas "YYYY-MM-DD".
import { txEffect } from './ledger.js';
import { addDays, addMonths } from './spending.js';

export const BAL_PERIODS = [['7d', '1 semana'], ['30d', '30 días'], ['90d', '3 meses'], ['6m', '6 meses'], ['1y', '1 año'], ['todo', 'Todo']];

/** Saldo de las cuentas activas al cierre de cada día de `from` a `to`. */
export function balanceSeries(data, from, to) {
  const accs = (data.accounts || []).filter((a) => !a.archived);
  const ids = new Set(accs.map((a) => a.id));
  const delta = new Map();
  const add = (date, v) => { if (v) delta.set(date, (delta.get(date) || 0) + v); };
  let start = accs.reduce((s, a) => s + (a.opening || 0), 0);
  for (const t of data.txs || []) {
    let v = 0;
    for (const id of ids) v += txEffect(t, id);
    if (t.date < from) start += v; else add(t.date, v);
  }
  for (const p of data.payments || []) {
    if (!ids.has(p.fromAccountId)) continue;
    if (p.date < from) start -= p.amount; else add(p.date, -p.amount);
  }
  const out = [];
  let bal = start;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    bal += delta.get(d) || 0;
    out.push({ date: d, balance: bal });
  }
  return out;
}

/** Fecha de inicio según el periodo; "todo" arranca en el primer movimiento. */
export function balanceFrom(kind, today, firstDate) {
  switch (kind) {
    case '7d': return addDays(today, -6);
    case '30d': return addDays(today, -29);
    case '90d': return addDays(today, -89);
    case '6m': return addMonths(today, -6).slice(0, 8) + today.slice(8);
    case '1y': return addDays(today, -364);
    default: return firstDate && firstDate < today ? firstDate : addDays(today, -29);
  }
}

/** Eje con mínimo y máximo "redondos" (en centavos) y hasta `ticks`+1 marcas. */
export function niceRange(min, max, ticks = 4) {
  if (min === max) { const pad = Math.max(100, Math.abs(max) * 0.05); min -= pad; max += pad; }
  const raw = (max - min) / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const marks = [];
  for (let v = lo; v <= hi + step / 2; v += step) marks.push(Math.round(v));
  return { lo, hi: marks[marks.length - 1], marks };
}
