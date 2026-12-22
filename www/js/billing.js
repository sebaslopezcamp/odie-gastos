// Lógica de tarjetas de crédito: cortes, fechas límite, estados de cuenta y MSI.
// Todo es puro (sin DOM) para poder probarlo con node.
// Fechas: siempre texto "YYYY-MM-DD" en hora local. Montos: siempre en centavos (enteros).

// ---------- Fechas ----------

export function parseDate(s) {
  const [y, m, d] = s.split('-').map(Number);
  return { y, m, d }; // m: 1-12
}

export function fmtISO(y, m, d) {
  // Normaliza meses fuera de rango (ej. m=13 -> enero del año siguiente)
  const dt = new Date(Date.UTC(y, m - 1, 1));
  const yy = dt.getUTCFullYear();
  const mm = dt.getUTCMonth() + 1;
  return `${yy}-${String(mm).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Fecha de un día del mes, recortando al último día si el mes es más corto (ej. 31 -> 30 o 28). */
export function dayOfMonth(y, m, day) {
  const dt = new Date(Date.UTC(y, m - 1, 1));
  const yy = dt.getUTCFullYear();
  const mm = dt.getUTCMonth() + 1;
  return fmtISO(yy, mm, Math.min(day, daysInMonth(yy, mm)));
}

export function addDays(s, n) {
  const { y, m, d } = parseDate(s);
  const dt = new Date(Date.UTC(y, m - 1, d + n));
  return fmtISO(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function daysBetween(a, b) {
  const pa = parseDate(a), pb = parseDate(b);
  return Math.round((Date.UTC(pb.y, pb.m - 1, pb.d) - Date.UTC(pa.y, pa.m - 1, pa.d)) / 86400000);
}

export function todayISO(now = new Date()) {
  return fmtISO(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

/** Casillas de un mes para el calendario: huecos (null) antes del día 1 y luego cada fecha. La semana empieza en domingo. */
export function monthMatrix(y, m) {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const cells = Array(first).fill(null);
  for (let d = 1; d <= daysInMonth(y, m); d++) cells.push(fmtISO(y, m, d));
  return cells;
}

// ---------- Cortes y fechas límite ----------

/** Corte del mes (y, m) para una tarjeta. */
export function cutoffInMonth(card, y, m) {
  return dayOfMonth(y, m, card.cutoffDay);
}

/** Corte del estado de cuenta en el que cae un cargo hecho en `date` (el primer corte >= date). */
export function statementCutoffFor(card, date) {
  const { y, m } = parseDate(date);
  const thisMonth = cutoffInMonth(card, y, m);
  return date <= thisMonth ? thisMonth : cutoffInMonth(card, y, m + 1);
}

/** Corte desplazado n meses a partir de un corte. */
export function shiftCutoff(card, cutoff, n) {
  const { y, m } = parseDate(cutoff);
  return cutoffInMonth(card, y, m + n);
}

/** Fecha límite de pago: el primer día `dueDay` después del corte. */
export function dueDateFor(card, cutoff) {
  const { y, m } = parseDate(cutoff);
  const same = dayOfMonth(y, m, card.dueDay);
  return same > cutoff ? same : dayOfMonth(y, m + 1, card.dueDay);
}

/** Primer día del periodo que cierra en `cutoff`. */
export function periodStart(card, cutoff) {
  return addDays(shiftCutoff(card, cutoff, -1), 1);
}

// ---------- Meses sin intereses ----------

/** Montos de cada mensualidad en centavos. La última absorbe el residuo del redondeo. */
export function msiInstallments(totalCents, months) {
  const base = Math.floor(totalCents / months);
  const arr = Array(months).fill(base);
  arr[months - 1] = totalCents - base * (months - 1);
  return arr;
}

/** Lista de mensualidades de una compra a MSI con el corte en que se cobra cada una. */
export function msiSchedule(card, msi) {
  const first = statementCutoffFor(card, msi.date);
  return msiInstallments(msi.amount, msi.months).map((amount, i) => ({
    n: i + 1,
    of: msi.months,
    amount,
    cutoff: shiftCutoff(card, first, i),
  }));
}

// ---------- Estados de cuenta ----------

/**
 * Estado de cuenta de una tarjeta para el corte dado.
 * data: { expenses, msi, payments } (ya pueden venir de todas las tarjetas; se filtran aquí)
 */
export function statement(card, cutoff, data, today = todayISO()) {
  const items = [];
  for (const e of data.expenses) {
    if (e.cardId !== card.id) continue;
    if (statementCutoffFor(card, e.date) === cutoff) {
      items.push({ kind: 'gasto', id: e.id, date: e.date, desc: e.desc, category: e.category, amount: e.amount });
    }
  }
  for (const p of data.msi) {
    if (p.cardId !== card.id) continue;
    for (const inst of msiSchedule(card, p)) {
      if (inst.cutoff === cutoff) {
        items.push({ kind: 'msi', id: p.id, date: p.date, desc: p.desc, category: p.category, amount: inst.amount, n: inst.n, of: inst.of, total: p.amount });
      }
    }
  }
  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const total = items.reduce((s, i) => s + i.amount, 0);
  const payments = data.payments.filter((p) => p.cardId === card.id && p.cutoff === cutoff);
  const paid = payments.reduce((s, p) => s + p.amount, 0);
  const due = dueDateFor(card, cutoff);
  const closed = today > cutoff;

  let status;
  if (!closed) status = 'abierto';
  // Cortes cuyo límite ya había pasado cuando se dio de alta la tarjeta: no sabemos si se pagaron,
  // así que no se cuentan como deuda (pasa al registrar compras a MSI que empezaron antes).
  else if (card.since && due < card.since) status = 'previo';
  else if (total <= 0) status = 'sin-cargos';
  else if (paid >= total) status = 'pagado';
  else if (today > due) status = 'vencido';
  else status = 'por-pagar';

  return {
    cardId: card.id,
    cutoff,
    start: periodStart(card, cutoff),
    due,
    items,
    total,
    paid,
    remaining: Math.max(0, total - paid),
    payments,
    closed,
    status,
    daysToDue: daysBetween(today, due),
    daysToCutoff: daysBetween(today, cutoff),
  };
}

/** Resumen de una tarjeta para hoy: el último estado cerrado y el periodo abierto. */
export function cardSummary(card, data, today = todayISO()) {
  const openCutoff = statementCutoffFor(card, today);
  const lastCutoff = shiftCutoff(card, openCutoff, -1);
  const open = statement(card, openCutoff, data, today);
  const last = statement(card, lastCutoff, data, today);
  // Cortes anteriores que quedaron vencidos sin pagar (revisamos 6 meses atrás)
  const overdue = [];
  for (let i = 2; i <= 7; i++) {
    const s = statement(card, shiftCutoff(card, openCutoff, -i), data, today);
    if (s.status === 'vencido') overdue.push(s);
  }
  return { card, open, last, overdue };
}

/** Cosas por pagar (o vencidas) de todas las tarjetas, ordenadas por fecha límite. */
export function pendingPayments(cards, data, today = todayISO()) {
  const out = [];
  for (const card of cards) {
    const { last, overdue } = cardSummary(card, data, today);
    for (const s of overdue) out.push({ card, st: s });
    if (last.status === 'por-pagar' || last.status === 'vencido') out.push({ card, st: last });
  }
  out.sort((a, b) => (a.st.due < b.st.due ? -1 : 1));
  return out;
}

/** Progreso de una compra a MSI hoy. */
export function msiProgress(card, msi, today = todayISO()) {
  const sched = msiSchedule(card, msi);
  const billed = sched.filter((i) => i.cutoff < today); // ya salieron en un estado de cuenta cerrado
  const billedAmount = billed.reduce((s, i) => s + i.amount, 0);
  const current = sched.find((i) => i.cutoff >= today) || null; // la que viene en el periodo abierto
  const last = sched[sched.length - 1];
  return {
    schedule: sched,
    billedCount: billed.length,
    remainingCount: sched.length - billed.length,
    remainingAmount: msi.amount - billedAmount,
    monthly: sched[0].amount,
    current,
    lastCutoff: last.cutoff,
    lastDue: dueDateFor(card, last.cutoff),
    finished: billed.length === sched.length,
  };
}

/** Datos de una compra a meses para la vista de tabla. */
export function msiTableRow(card, msi, today = todayISO()) {
  const p = msiProgress(card, msi, today);
  const sched = p.schedule;
  return {
    concept: msi.desc || msi.category || 'Compra',
    purchase: msi.date,
    months: msi.months,
    firstDue: dueDateFor(card, sched[0].cutoff),
    lastDue: p.lastDue,
    total: msi.amount,
    monthly: p.monthly,
    card: card.name,
    finished: p.finished,
  };
}

// ---------- Formato ----------

const money = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
export function fmtMoney(cents) {
  return money.format((cents || 0) / 100);
}

/** "$1,234.50" o "1234.5" -> centavos. Devuelve NaN si no es válido. */
export function parseMoney(text) {
  const clean = String(text).replace(/[$,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(clean)) return NaN;
  return Math.round(parseFloat(clean) * 100);
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const DIAS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

export function fmtDate(s, { weekday = false, year = false } = {}) {
  const { y, m, d } = parseDate(s);
  const wd = DIAS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${weekday ? wd + ' ' : ''}${d} de ${MESES[m - 1]}${year ? ' de ' + y : ''}`;
}

/** Fecha del saludo: "Lunes - 9/NOV/2026". */
export function fmtDateGreeting(s) {
  const { y, m, d } = parseDate(s);
  const wd = DIAS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
  return `${wd[0].toUpperCase()}${wd.slice(1)} - ${d}/${MESES[m - 1].slice(0, 3).toUpperCase()}/${y}`;
}

/** Fecha corta para tablas: "28 oct 2026". */
export function fmtDateShort(s) {
  const { y, m, d } = parseDate(s);
  return `${d} ${MESES[m - 1].slice(0, 3)} ${y}`;
}

export function fmtMonth(s) {
  const { y, m } = parseDate(s);
  return `${MESES[m - 1]} ${y}`;
}

export function fmtRelative(days) {
  if (days === 0) return 'hoy';
  if (days === 1) return 'mañana';
  if (days === -1) return 'ayer';
  if (days > 1) return `en ${days} días`;
  return `hace ${-days} días`;
}

// ---------- Crédito usado y disponible ----------

/** Cargos que ocupan el límite: cada gasto y cada compra a MSI completa en su fecha de compra.
 *  Lo que cae en cortes de antes de usar la app (ya vencidos al dar de alta la tarjeta) no cuenta. */
function creditCharges(card, data) {
  const skip = (cutoff) => Boolean(card.since) && dueDateFor(card, cutoff) < card.since;
  const out = [];
  for (const e of data.expenses || []) {
    if (e.cardId === card.id && !skip(statementCutoffFor(card, e.date))) out.push({ date: e.date, amount: e.amount });
  }
  for (const m of data.msi || []) {
    if (m.cardId !== card.id) continue;
    const skipped = msiSchedule(card, m).filter((i) => skip(i.cutoff)).reduce((s, i) => s + i.amount, 0);
    if (m.amount - skipped > 0) out.push({ date: m.date, amount: m.amount - skipped });
  }
  return out;
}

/** Cuánto del límite usas (a una fecha, por defecto hoy): cargos menos pagos. */
export function creditUsed(card, data, asOf = '9999-99-99') {
  const charged = creditCharges(card, data).filter((c) => c.date <= asOf).reduce((s, c) => s + c.amount, 0);
  const paid = (data.payments || []).filter((p) => p.cardId === card.id && p.date <= asOf).reduce((s, p) => s + p.amount, 0);
  return Math.max(0, charged - paid);
}

/** { used, limit, available, pct } o null si la tarjeta no tiene límite. pct puede pasar de 100. */
export function creditStatus(card, data, asOf) {
  if (!card.limit) return null;
  const used = creditUsed(card, data, asOf);
  return { used, limit: card.limit, available: card.limit - used, pct: (used / card.limit) * 100 };
}

/** Nivel para el color: ok hasta 30 %, warn hasta 70 %, danger arriba de eso. */
export function creditLevel(pct) {
  return pct <= 30 ? 'ok' : pct <= 70 ? 'warn' : 'danger';
}

/** Uso del crédito día por día de `from` a `to`, sumando las tarjetas con límite indicadas. */
export function creditSeries(cards, data, from, to) {
  const list = cards.filter((c) => c.limit);
  const limit = list.reduce((s, c) => s + c.limit, 0);
  const out = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const used = list.reduce((s, c) => s + creditUsed(c, data, d), 0);
    out.push({ date: d, used, limit, pct: limit ? (used / limit) * 100 : 0 });
  }
  return out;
}
