// Gastos e ingresos fijos que se repiten. Lógica pura: calcula qué toca confirmar.
import { parseDate, dayOfMonth, addDays, daysBetween } from './billing.js';

export const FREQS = {
  monthly: 'Cada mes',
  twice: 'Dos veces al mes',
  biweekly: 'Cada 2 semanas',
  weekly: 'Cada semana',
  yearly: 'Cada año',
};

/** Cuántos días atrás se siguen mostrando fechas que no confirmaste. */
export const LOOKBACK_DAYS = 45;

/**
 * Fechas (YYYY-MM-DD) en las que cae la regla entre `from` y `to`, ambas incluidas.
 * rule: { freq, start, day?, day2?, end? }. Nada antes de `start` ni después de `end`.
 */
export function occurrences(rule, from, to) {
  const lo = from > rule.start ? from : rule.start;
  const hi = rule.end && rule.end < to ? rule.end : to;
  if (lo > hi) return [];
  const out = [];
  const { freq } = rule;

  if (freq === 'weekly' || freq === 'biweekly') {
    const step = freq === 'weekly' ? 7 : 14;
    const skip = Math.max(0, Math.ceil(daysBetween(rule.start, lo) / step));
    for (let d = addDays(rule.start, skip * step); d <= hi; d = addDays(d, step)) out.push(d);
    return out;
  }

  const a = parseDate(lo), b = parseDate(hi);
  const startDay = parseDate(rule.start).d;
  for (let y = a.y, m = a.m; y < b.y || (y === b.y && m <= b.m); m++) {
    if (m > 12) { m = 1; y++; }
    let days;
    if (freq === 'monthly') days = [dayOfMonth(y, m, rule.day || startDay)];
    else if (freq === 'twice') days = [dayOfMonth(y, m, rule.day || 15), dayOfMonth(y, m, rule.day2 || 30)];
    else if (freq === 'yearly') days = m === parseDate(rule.start).m ? [dayOfMonth(y, m, startDay)] : [];
    else days = [];
    for (const d of days.sort()) if (d >= lo && d <= hi) out.push(d);
    if (m === 12 && y === b.y) break;
  }
  return [...new Set(out)].sort();
}

/** Lo que toca confirmar hoy: fechas ya llegadas (hasta LOOKBACK_DAYS atrás) que no se han confirmado ni omitido. */
export function pending(data, today) {
  const from = addDays(today, -LOOKBACK_DAYS);
  const out = [];
  for (const rule of data.recurring || []) {
    const done = new Set(rule.done || []);
    for (const date of occurrences(rule, from, today)) if (!done.has(date)) out.push({ rule, date });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.rule.name.localeCompare(b.rule.name)));
}

/** Próximas fechas (desde mañana) en los siguientes `days` días. */
export function upcoming(data, today, days = 14) {
  const out = [];
  for (const rule of data.recurring || []) {
    for (const date of occurrences(rule, addDays(today, 1), addDays(today, days))) out.push({ rule, date });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/** Próxima fecha de una regla a partir de mañana (null si ya terminó). */
export function nextDate(rule, today) {
  const hi = addDays(today, 400);
  return occurrences(rule, addDays(today, 1), hi)[0] || null;
}

/** Veces que ocurre al mes, en promedio (semanal = 52/12, quincenal = 26/12). */
export const PER_MONTH = { monthly: 1, twice: 2, biweekly: 26 / 12, weekly: 52 / 12, yearly: 1 / 12 };

/**
 * Total fijo de ingresos y gastos (en centavos) por periodo: 'month' o 'week'.
 * Los que ya terminaron no cuentan. Es un promedio: un mes puede traer 4 o 5 semanas.
 */
export function fixedTotals(data, today, period = 'month') {
  const k = period === 'week' ? 12 / 52 : 1;
  const out = { income: 0, expense: 0 };
  for (const r of data.recurring || []) {
    if (!nextDate(r, today)) continue;
    const v = r.amount * (PER_MONTH[r.freq] || 0) * k;
    if (r.type === 'income') out.income += v; else out.expense += v;
  }
  out.income = Math.round(out.income); out.expense = Math.round(out.expense);
  out.net = out.income - out.expense;
  return out;
}
