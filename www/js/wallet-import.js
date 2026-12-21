// Importador de historial de Wallet (BudgetBakers). Lógica pura, sin acceso al DOM.
// Los datos nunca salen del teléfono: el archivo se lee y se procesa aquí mismo.

const HM = (ms) => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};
const DAY = (ms) => {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
};

/** CSV con separador `;` y comillas dobles opcionales. */
export function parseCsv(text, sep = ';') {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x !== '')) rows.push(row);
  return rows;
}

const REQUIRED = ['account', 'category', 'amount', 'type', 'date'];

/** Convierte el texto del CSV en filas normalizadas. Lanza Error si no parece un archivo de Wallet. */
export function parseWallet(text) {
  const table = parseCsv(text);
  if (!table.length) throw new Error('El archivo está vacío.');
  const head = table[0].map((h) => h.trim().toLowerCase());
  const miss = REQUIRED.filter((k) => !head.includes(k));
  if (miss.length) throw new Error('No parece un archivo de Wallet (faltan columnas).');
  const col = (r, k) => { const i = head.indexOf(k); return i < 0 ? '' : (r[i] ?? '').trim(); };
  const out = [];
  let skipped = 0;
  table.slice(1).forEach((r, line) => {
    const ts = Date.parse(col(r, 'date'));
    const num = parseFloat(col(r, 'amount').replace(/,/g, ''));
    const type = col(r, 'type').toLowerCase();
    const cur = col(r, 'currency');
    if (!Number.isFinite(ts) || !Number.isFinite(num) || !['expense', 'income'].includes(type) || (cur && cur !== 'MXN')) { skipped++; return; }
    out.push({
      line, account: col(r, 'account'), category: col(r, 'category'), amount: Math.round(Math.abs(num) * 100),
      type, note: col(r, 'note'), ts, transfer: col(r, 'transfer').toLowerCase() === 'true',
      payee: col(r, 'payee'), label: col(r, 'labels'),
    });
  });
  return { rows: out, skipped };
}

/** Une los dos lados de cada transferencia (salida + entrada, mismo monto, casi la misma hora). */
export function pairTransfers(rows, maxGapMs = 120000) {
  const outs = rows.filter((r) => r.transfer && r.type === 'expense');
  const ins = rows.filter((r) => r.transfer && r.type === 'income');
  const cand = [];
  for (const o of outs) for (const i of ins) {
    if (i.account !== o.account && i.amount === o.amount && Math.abs(i.ts - o.ts) <= maxGapMs) cand.push({ o, i, gap: Math.abs(i.ts - o.ts) });
  }
  cand.sort((a, b) => a.gap - b.gap);
  const used = new Set();
  const pairs = [];
  for (const c of cand) {
    if (used.has(c.o) || used.has(c.i)) continue;
    used.add(c.o); used.add(c.i); pairs.push({ from: c.o, to: c.i });
  }
  return { pairs, loose: [...outs, ...ins].filter((r) => !used.has(r)) };
}

/** Resumen por cuenta de Wallet, para elegir qué hacer con cada una. */
export function summarize(rows) {
  const by = new Map();
  for (const r of rows) {
    const a = by.get(r.account) || { name: r.account, count: 0, first: r.ts, last: r.ts };
    a.count++; a.first = Math.min(a.first, r.ts); a.last = Math.max(a.last, r.ts);
    by.set(r.account, a);
  }
  return [...by.values()].sort((a, b) => b.count - a.count);
}

export function guessType(name) {
  const n = name.toLowerCase();
  if (/cash|efectivo/.test(n)) return 'cash';
  if (/eden|vale|sodexo|despensa|pass/.test(n)) return 'vouchers';
  if (/\bnu\b|didi|mercado|rendim|cajita|ahorro/.test(n)) return 'yield';
  return 'debit';
}

const key = (r) => `${r.account}|${r.ts}|${r.type}|${r.amount}|${r.note}|${r.payee}`;

/**
 * Arma lo que se va a guardar. `mapping[nombreWallet]` = { kind: 'account', accountId } | { kind: 'card', cardId } | { kind: 'skip' }.
 * `accountIdOf` ya debe resolver los ids de cuentas (nuevas o existentes); aquí no se crea nada.
 * `seen` = claves ya importadas antes (para no duplicar).
 */
export function build(rows, mapping, seen = new Set()) {
  const { pairs, loose } = pairTransfers(rows);
  const txs = [], expenses = [];
  const cats = new Set(), labels = new Set();
  const counts = {}; const bump = (k) => { counts[k] = (counts[k] || 0) + 1; };
  const dupIndex = new Map();
  const imp = (r) => { const k = key(r); const n = (dupIndex.get(k) || 0) + 1; dupIndex.set(k, n); return `${k}#${n}`; };
  const dest = (name) => mapping[name] || { kind: 'skip' };
  const addMeta = (r, o) => { if (r.note) o.note = r.note; if (r.payee) o.payee = r.payee; if (r.label) { o.labels = [r.label]; labels.add(r.label); } };

  for (const { from, to } of pairs) {
    const a = dest(from.account), b = dest(to.account);
    const id = imp(from); imp(to);
    if (seen.has(id)) { bump('duplicados'); continue; }
    if (a.kind === 'account' && b.kind === 'account') {
      const tx = { type: 'transfer', accountId: a.accountId, toAccountId: b.accountId, amount: from.amount, date: DAY(from.ts), ts: from.ts, time: HM(from.ts), imp: id };
      if (from.note) tx.note = from.note;
      txs.push(tx); bump('transferencias');
    } else if (a.kind === 'account') {
      // El otro lado no se importa (tarjeta u omitido): queda como gasto normal
      const tx = { type: 'expense', accountId: a.accountId, amount: from.amount, date: DAY(from.ts), ts: from.ts, category: 'Other', imp: id };
      addMeta(from, tx); cats.add('Other'); txs.push(tx); bump('transferencias sueltas');
    } else if (b.kind === 'account') {
      const tx = { type: 'income', accountId: b.accountId, amount: to.amount, date: DAY(to.ts), ts: to.ts, category: 'Other', imp: id };
      addMeta(to, tx); cats.add('Other'); txs.push(tx); bump('transferencias sueltas');
    }
  }

  const others = [...rows.filter((r) => !r.transfer), ...loose];
  const looseSet = new Set(loose);
  for (const r of others) {
    const d = dest(r.account);
    if (d.kind === 'skip') { bump('omitidos'); continue; }
    const id = imp(r);
    if (seen.has(id)) { bump('duplicados'); continue; }
    const date = DAY(r.ts);
    if (d.kind === 'card') {
      if (r.type !== 'expense') { bump('omitidos'); continue; }
      const e = { cardId: d.cardId, date, amount: r.amount, category: r.category || 'Other', desc: r.note || r.payee || '', ts: r.ts, time: HM(r.ts), imp: id };
      if (r.label) { e.labels = [r.label]; labels.add(r.label); }
      cats.add(e.category); expenses.push(e); bump('gastos de tarjeta');
      continue;
    }
    const isLoose = looseSet.has(r);
    let tx;
    if (isLoose && r.type === 'income' && d.isYield) {
      tx = { type: 'yield', accountId: d.accountId, amount: r.amount, date, ts: r.ts, time: HM(r.ts), imp: id };
      if (r.note) tx.note = r.note;
      bump('rendimientos');
    } else {
      const category = isLoose ? 'Other' : (r.category || 'Other');
      tx = { type: r.type, accountId: d.accountId, amount: r.amount, date, ts: r.ts, category, imp: id };
      addMeta(r, tx); cats.add(category); bump(r.type === 'expense' ? 'gastos' : 'ingresos');
    }
    txs.push(tx);
  }
  return { txs, expenses, categories: [...cats], labels: [...labels], counts };
}

export const importedKeys = (data) => new Set([...data.txs, ...data.expenses].map((x) => x.imp).filter(Boolean));
