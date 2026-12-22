// Cuentas, movimientos y saldos. Lógica pura (sin pantalla) para poder probarla con node.
// Montos: siempre en centavos (enteros). Fechas: texto "YYYY-MM-DD" en hora local.
//
// Modelo:
// - Cuentas que NO son de crédito: state.accounts  { id, name, type, color, opening }
//     type: cash | debit | vouchers | yield (cuenta con rendimiento)
// - Movimientos de esas cuentas: state.txs  { id, type, accountId, toAccountId?, amount, date, ts, category?, labels?, payee?, note? }
//     type: expense | income | transfer | yield | adjust
//     amount siempre positivo, salvo "adjust", que lleva signo (sube o baja el saldo).
// - Tarjetas de crédito: se quedan como en billing.js (state.cards, state.expenses, state.msi, state.payments).
//   Un pago de tarjeta puede salir de una cuenta (payment.fromAccountId) y entonces baja su saldo.

export const ACCOUNT_TYPES = {
  cash: 'Efectivo',
  debit: 'Débito',
  vouchers: 'Vales de despensa',
  yield: 'Cuenta con rendimiento',
};

export const TX_LABELS = {
  expense: 'Gasto',
  income: 'Ingreso',
  transfer: 'Transferencia',
  yield: 'Rendimiento',
  adjust: 'Ajuste de saldo',
};

const sum = (arr) => arr.reduce((a, b) => a + b, 0);

/** Cuánto sube (+) o baja (−) un movimiento el saldo de una cuenta. */
export function txEffect(tx, accountId) {
  switch (tx.type) {
    case 'expense': return tx.accountId === accountId ? -tx.amount : 0;
    case 'income':
    case 'yield':
    case 'adjust': return tx.accountId === accountId ? tx.amount : 0;
    case 'transfer':
      return (tx.accountId === accountId ? -tx.amount : 0) + (tx.toAccountId === accountId ? tx.amount : 0);
    default: return 0;
  }
}

export function accountBalance(account, data) {
  const fromTxs = sum((data.txs || []).map((t) => txEffect(t, account.id)));
  const fromCardPayments = sum((data.payments || []).filter((p) => p.fromAccountId === account.id).map((p) => -p.amount));
  return (account.opening || 0) + fromTxs + fromCardPayments;
}

export function totalBalance(data) {
  return sum((data.accounts || []).filter((a) => !a.archived).map((a) => accountBalance(a, data)));
}

/** Movimiento que corrige la diferencia entre el saldo de la app y el saldo real. null si ya cuadra. */
export function adjustmentFor(account, data, realCents, date, ts = Date.now()) {
  const diff = realCents - accountBalance(account, data);
  if (diff === 0) return null;
  return { type: 'adjust', accountId: account.id, amount: diff, date, ts, note: 'Ajuste de saldo' };
}

/** Suma de los rendimientos de una cuenta (para ver cuánto ha ganado). */
export function yieldTotal(account, data, { from = '0000-00-00', to = '9999-99-99' } = {}) {
  return sum((data.txs || []).filter((t) => t.type === 'yield' && t.accountId === account.id && t.date >= from && t.date <= to).map((t) => t.amount));
}

// ---------- Lista unificada de movimientos ----------

const pad2 = (n) => String(n).padStart(2, '0');
/** Hora local "HH:MM" de un instante (ms). */
export const timeOf = (ms) => { const d = new Date(ms); return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; };
export const nowTime = () => timeOf(Date.now());

// Del más nuevo al más viejo: por fecha, luego por hora (si ambos la tienen) y al final por orden de captura
const byNewest = (a, b) => {
  if (a.date !== b.date) return a.date < b.date ? 1 : -1;
  if (a.time && b.time && a.time !== b.time) return a.time < b.time ? 1 : -1;
  return (b.ts || 0) - (a.ts || 0);
};

/**
 * Todos los movimientos juntos, del más nuevo al más viejo.
 * Cada uno: { key, kind, id, type, date, ts, title, sub, signed, category, labels, accountId, toAccountId, cardId, href }
 * `signed`: lo que sube (+) o baja (−) el dinero de la cuenta; las transferencias son 0 porque solo cambian de lugar.
 */
export function movements(data) {
  const accName = new Map((data.accounts || []).map((a) => [a.id, a.name]));
  const cardName = new Map((data.cards || []).map((c) => [c.id, c.name]));
  const out = [];

  for (const t of data.txs || []) {
    const from = accName.get(t.accountId) || 'Cuenta borrada';
    const to = t.toAccountId ? accName.get(t.toAccountId) || 'Cuenta borrada' : '';
    const title = t.type === 'transfer' ? 'Transferencia'
      : t.type === 'yield' ? 'Rendimiento'
        : t.type === 'adjust' ? 'Ajuste de saldo'
          : t.payee || t.note || t.category || TX_LABELS[t.type];
    out.push({
      key: `t:${t.id}`, kind: 'tx', id: t.id, type: t.type, date: t.date, time: t.time || '', ts: t.ts,
      title, sub: t.type === 'transfer' ? `${from} → ${to}` : from,
      signed: t.type === 'transfer' ? 0 : t.type === 'expense' ? -t.amount : t.amount,
      amount: t.amount, category: t.category || '', labels: t.labels || [], note: t.note || '', payee: t.payee || '',
      heading: t.type === 'expense' || t.type === 'income' ? t.category || title : title, detail: [t.note, t.payee].filter(Boolean).join(' - '),
      accountId: t.accountId, toAccountId: t.toAccountId || null, href: `#/mov/${t.id}/editar`,
    });
  }
  for (const e of data.expenses || []) {
    out.push({
      key: `e:${e.id}`, kind: 'cc', id: e.id, type: 'expense', date: e.date, time: e.time || '', ts: e.ts,
      title: e.desc || e.category || 'Gasto', sub: cardName.get(e.cardId) || 'Tarjeta borrada',
      signed: -e.amount, amount: e.amount, category: e.category || '', labels: e.labels || [], note: '', payee: '',
      heading: e.category || e.desc || 'Gasto', detail: e.desc || '',
      accountId: null, toAccountId: null, cardId: e.cardId, href: `#/gasto/${e.id}/editar`,
    });
  }
  for (const m of data.msi || []) {
    out.push({
      key: `m:${m.id}`, kind: 'msi', id: m.id, type: 'expense', date: m.date, time: m.time || '', ts: m.ts,
      title: `${m.desc || m.category || 'Compra'} (${m.months} meses)`, sub: cardName.get(m.cardId) || 'Tarjeta borrada',
      signed: -m.amount, amount: m.amount, category: m.category || '', labels: m.labels || [], note: '', payee: '',
      heading: m.category || m.desc || 'Compra', detail: `${m.desc || ''} (${m.months} meses)`.trim(),
      accountId: null, toAccountId: null, cardId: m.cardId, href: `#/msi/${m.id}/editar`,
    });
  }
  for (const p of data.payments || []) {
    const from = p.fromAccountId ? accName.get(p.fromAccountId) || 'Cuenta borrada' : '';
    out.push({
      key: `p:${p.id}`, kind: 'cardpay', id: p.id, type: 'cardpay', date: p.date, time: p.time || '', ts: p.ts,
      title: `Pago de ${cardName.get(p.cardId) || 'tarjeta'}`, sub: from ? `${from} → tarjeta` : 'Tarjeta de crédito',
      signed: p.fromAccountId ? -p.amount : 0, amount: p.amount, category: '', labels: [], note: '', payee: '',
      heading: `Pago de ${cardName.get(p.cardId) || 'tarjeta'}`, detail: '',
      accountId: p.fromAccountId || null, toAccountId: null, cardId: p.cardId, href: `#/tarjeta/${p.cardId}/corte/${p.cutoff}`,
    });
  }
  return out.sort(byNewest);
}

/** Movimientos que tocan una cuenta (la ven como origen o destino). */
export function accountMovements(data, accountId) {
  return movements(data).filter((m) => m.accountId === accountId || m.toAccountId === accountId);
}

/** Lo que una cuenta sube o baja con un movimiento ya normalizado (para mostrarlo en su pantalla). */
export function signedFor(m, accountId) {
  if (m.type === 'transfer') return m.toAccountId === accountId ? m.amount : -m.amount;
  return m.signed;
}

// ---------- Resúmenes ----------

/** Gastado e ingresado en un mes ("YYYY-MM") y gasto por categoría, del mayor al menor. Tarjetas: cuenta la compra el día que se hace. */
export function monthSummary(data, ym) {
  let expense = 0;
  let income = 0;
  const byCat = new Map();
  for (const m of movements(data)) {
    if (!m.date.startsWith(ym)) continue;
    if (m.type === 'expense') {
      expense += m.amount;
      const c = m.category || 'Sin categoría';
      byCat.set(c, (byCat.get(c) || 0) + m.amount);
    } else if (m.type === 'income') {
      income += m.amount;
    }
  }
  const categories = [...byCat].map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total);
  return { expense, income, categories };
}

/** Presupuestos del mes: [{ category, budget, spent, left, pct }], los más gastados (en %) primero. */
export function budgetStatus(data, ym) {
  const ms = monthSummary(data, ym);
  const spentBy = new Map(ms.categories.map((c) => [c.category, c.total]));
  return Object.entries(data.budgets || {}).filter(([, b]) => b > 0).map(([category, budget]) => {
    const spent = spentBy.get(category) || 0;
    return { category, budget, spent, left: budget - spent, pct: (spent / budget) * 100 };
  }).sort((a, b) => b.pct - a.pct || a.category.localeCompare(b.category, 'es'));
}

export const monthOf = (dateISO) => dateISO.slice(0, 7);

// ---------- Reportes y búsqueda ----------

/** Suma `n` meses (puede ser negativo) a "YYYY-MM". */
export function shiftMonth(ym, n) {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
}

/**
 * Rango de fechas de un periodo. kind: 'mes' (anchor "YYYY-MM"), 'anio' (anchor "YYYY") o 'todo'.
 * Devuelve { from, to, prev } donde prev es el periodo anterior (o null en 'todo').
 */
export function periodRange(kind, anchor) {
  if (kind === 'anio') {
    const y = Number(anchor);
    const r = (yy) => ({ from: `${yy}-01-01`, to: `${yy}-12-31` });
    return { ...r(y), prev: r(y - 1) };
  }
  if (kind === 'todo') return { from: '0000-00-00', to: '9999-99-99', prev: null };
  const r = (ym) => ({ from: `${ym}-01`, to: `${ym}-31` });
  return { ...r(anchor), prev: r(shiftMonth(anchor, -1)) };
}

/** Gastado, ingresado, gasto por categoría y por comercio entre dos fechas (incluidas). */
export function rangeSummary(data, from, to) {
  let expense = 0, income = 0, count = 0;
  const byCat = new Map(), byPayee = new Map();
  for (const m of movements(data)) {
    if (m.date < from || m.date > to) continue;
    if (m.type === 'expense') {
      expense += m.amount; count++;
      const c = m.category || 'Sin categoría';
      byCat.set(c, (byCat.get(c) || 0) + m.amount);
      const p = m.payee || (m.kind !== 'tx' ? m.title : '');
      if (p) byPayee.set(p, (byPayee.get(p) || 0) + m.amount);
    } else if (m.type === 'income') income += m.amount;
  }
  const rank = (map, k) => [...map].map(([name, total]) => ({ [k]: name, total })).sort((a, b) => b.total - a.total);
  return { expense, income, net: income - expense, count, categories: rank(byCat, 'category'), payees: rank(byPayee, 'payee') };
}

/** Gasto e ingreso por mes, de `n` meses terminando en `endYm`. */
export function monthlySeries(data, endYm, n = 12) {
  const first = shiftMonth(endYm, -(n - 1));
  const rows = Array.from({ length: n }, (_, i) => ({ ym: shiftMonth(first, i), expense: 0, income: 0 }));
  const idx = new Map(rows.map((r, i) => [r.ym, i]));
  for (const m of movements(data)) {
    const i = idx.get(m.date.slice(0, 7));
    if (i === undefined) continue;
    if (m.type === 'expense') rows[i].expense += m.amount;
    else if (m.type === 'income') rows[i].income += m.amount;
  }
  return rows;
}

/** Rendimientos por mes (de una cuenta, o de todas si accountId es null). */
export function yieldMonthly(data, accountId, endYm, n = 12) {
  const first = shiftMonth(endYm, -(n - 1));
  const rows = Array.from({ length: n }, (_, i) => ({ ym: shiftMonth(first, i), total: 0 }));
  const idx = new Map(rows.map((r, i) => [r.ym, i]));
  for (const t of data.txs || []) {
    if (t.type !== 'yield' || (accountId && t.accountId !== accountId)) continue;
    const i = idx.get(t.date.slice(0, 7));
    if (i !== undefined) rows[i].total += t.amount;
  }
  return rows;
}

const fold = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Filtra la lista unificada. f: { q, type, accountId, category, label, from, to } (lo vacío no filtra). */
export function filterMovements(list, f = {}) {
  const q = fold(f.q).trim();
  return list.filter((m) => {
    if (f.type && m.type !== f.type) return false;
    if (f.accountId && m.accountId !== f.accountId && m.toAccountId !== f.accountId) return false;
    if (f.category && m.category !== f.category) return false;
    if (f.label && !(m.labels || []).includes(f.label)) return false;
    if (f.from && m.date < f.from) return false;
    if (f.to && m.date > f.to) return false;
    if (q) {
      const hay = fold([m.title, m.sub, m.category, m.note, m.payee, ...(m.labels || [])].join(' '));
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}
