// Datos de la app. Todo se guarda como un solo JSON (son pocos datos y así el respaldo es trivial).
import { storageGet, storageSet } from './native.js';
import { categoryIconName } from './category-icons.js';
import { OLD_ICON_MAP, registerIcons } from './icons.js';
import { DEFAULT_CATEGORIES, nameError, cleanName, insertCategory, applyRename, migrateLegacy, upgradeDefaultCategories, usage, labelUsage, renameLabel, removeLabel } from './categories.js';
import { adjustmentFor, accountBalance, nowTime, timeOf } from './ledger.js';

const KEY = 'odie-gastos-data';
export const DATA_VERSION = 2;

function emptyState() {
  return {
    version: DATA_VERSION,
    cards: [],     // tarjetas de crédito: { id, name, last4, limit (centavos, opcional), color, cutoffDay, dueDay }
    accounts: [],  // cuentas que no son de crédito: { id, name, type, color, opening (centavos) }
    txs: [],       // movimientos de esas cuentas: ver ledger.js
    labels: [],    // etiquetas (nombres)
    budgets: {},   // presupuesto mensual por categoría: { 'Comida': centavos }
    categories: [...DEFAULT_CATEGORIES], // nombres de categorías de gastos (editables)
    iconLib: 'tabler', // librería de íconos de los datos guardados (los respaldos viejos traían Bootstrap)
    iconPaths: {}, // trazos de íconos elegidos del catálogo completo (nombre → svg), para que se vean sin descargarlo
    categoryIcons: {}, // ícono elegido por categoría (nombre → ícono de Bootstrap); las demás usan el de la lista base
    expenses: [],  // { id, cardId, date, amount (centavos), category, desc }
    msi: [],       // { id, cardId, date, amount (centavos, total), months, category, desc }
    payments: [],  // { id, cardId, cutoff, amount (centavos), date }
    recurring: [], // gastos/ingresos fijos: ver recurring.js
    settings: { lastBackup: null },
  };
}

export const state = emptyState();
const listeners = new Set();

export function onChange(fn) {
  listeners.add(fn);
}

export async function load() {
  try {
    const raw = await storageGet(KEY);
    if (raw) replaceAll(JSON.parse(raw), { silent: true });
  } catch (err) {
    console.error('No se pudieron leer los datos', err);
  }
}

async function persist() {
  await storageSet(KEY, JSON.stringify(state));
  listeners.forEach((fn) => fn());
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

/** Lo importado de Wallet traía la hora completa en `ts`: se guarda como hora local. */
function backfillTimes(st) {
  for (const list of [st.txs, st.expenses]) {
    for (const x of list) if (x.imp && !x.time && Number.isFinite(x.ts)) x.time = timeOf(x.ts);
  }
}

/** Reemplaza todo (al cargar o al recuperar un respaldo). */
/** Datos guardados con Bootstrap Icons: cambia cada ícono elegido por su equivalente en Tabler (una sola vez). */
export function migrateIcons(st) {
  if (st.iconLib === 'tabler') return;
  const conv = (n) => OLD_ICON_MAP[n] || null;
  for (const item of [...(st.accounts || []), ...(st.cards || [])]) {
    if (item.icon) { const m = conv(item.icon); if (m) item.icon = m; else delete item.icon; }
  }
  for (const [k, v] of Object.entries(st.categoryIcons || {})) {
    const m = conv(v);
    if (m) st.categoryIcons[k] = m; else delete st.categoryIcons[k];
  }
  st.iconLib = 'tabler';
}

/** Guarda los trazos de un ícono elegido del catálogo completo para poder dibujarlo sin descargarlo otra vez. */
export function rememberIcon(name, markup) {
  if (!name || !markup) return;
  state.iconPaths[name] = markup;
  registerIcons({ [name]: markup });
  return persist();
}

export function replaceAll(data, { silent = false } = {}) {
  const base = emptyState();
  // Solo se toman los campos de esta app (así también sirve un respaldo de Odie para Android: se traen tarjetas y gastos).
  const pick = {};
  for (const k of ['cards', 'accounts', 'txs', 'labels', 'categories', 'categoryIcons', 'budgets', 'iconLib', 'iconPaths', 'expenses', 'msi', 'payments', 'recurring']) if (k in data) pick[k] = data[k];
  pick.iconLib = data.iconLib || 'bootstrap'; // sin marca = datos con la librería anterior
  Object.assign(state, base, pick, { settings: { ...base.settings, ...(data.settings || {}) } });
  for (const k of ['cards', 'accounts', 'txs', 'labels', 'expenses', 'msi', 'payments', 'recurring']) if (!Array.isArray(state[k])) state[k] = [];
  if (!Array.isArray(state.categories)) state.categories = [...DEFAULT_CATEGORIES];
  if (!state.categoryIcons || typeof state.categoryIcons !== 'object' || Array.isArray(state.categoryIcons)) state.categoryIcons = {};
  if (!state.budgets || typeof state.budgets !== 'object' || Array.isArray(state.budgets)) state.budgets = {};
  if (!state.iconPaths || typeof state.iconPaths !== 'object' || Array.isArray(state.iconPaths)) state.iconPaths = {};
  migrateIcons(state);
  registerIcons(state.iconPaths);
  migrateLegacy(state);
  upgradeDefaultCategories(state);
  backfillTimes(state);
  if (!silent) return persist();
}

export function validateBackup(data) {
  return data && typeof data === 'object' && Array.isArray(data.cards) && Array.isArray(data.expenses);
}

// ---------- Operaciones ----------

function upsert(list, item, withTime = false) {
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list[i] = { ...list[i], ...item };
  else list.push({ id: uid(), ts: Date.now(), ...(withTime ? { time: nowTime() } : {}), ...item });
}

export function saveCard(card) { upsert(state.cards, card); return persist(); }
export function saveExpense(e) { upsert(state.expenses, e, true); return persist(); }
export function saveMsi(m) { upsert(state.msi, m, true); return persist(); }
export function savePayment(p) { upsert(state.payments, p, true); return persist(); }
/** Pone (o quita, con 0) el presupuesto mensual de una categoría. */
export function setBudget(category, cents) {
  if (!cents || cents <= 0) delete state.budgets[category]; else state.budgets[category] = Math.round(cents);
  return persist();
}

/** Vuelve a meter un elemento borrado (para "Deshacer"). kind: txs, expenses, msi, payments o recurring. */
export function restoreItem(kind, item) {
  if (!['txs', 'expenses', 'msi', 'payments', 'recurring'].includes(kind)) return Promise.resolve();
  if (!state[kind].some((x) => x.id === item.id)) state[kind].push(item);
  return persist();
}

export function saveSettings(s) { Object.assign(state.settings, s); return persist(); }

// ---------- Categorías ----------

export async function addCategory(name) {
  const error = nameError(state.categories, name);
  if (error) return { error };
  const n = cleanName(name);
  state.categories = insertCategory(state.categories, n);
  await persist();
  return { name: n };
}

export async function renameCategory(oldName, newName) {
  const error = nameError(state.categories, newName, oldName);
  if (error) return { error };
  applyRename(state, oldName, newName);
  if (state.budgets[oldName] !== undefined) { state.budgets[cleanName(newName)] = state.budgets[oldName]; delete state.budgets[oldName]; }
  await persist();
  return { name: cleanName(newName) };
}

/** Crea (oldName = null) o edita una categoría: nombre e ícono. Devuelve { name } o { error }. */
export async function saveCategory(oldName, name, iconName) {
  let finalName = oldName;
  const keep = oldName ? categoryIconName(state, oldName) : null;
  if (oldName === null) {
    const r = await addCategory(name);
    if (r.error) return r;
    finalName = r.name;
  } else if (cleanName(name) !== oldName) {
    const r = await renameCategory(oldName, name);
    if (r.error) return r;
    finalName = r.name;
    delete state.categoryIcons[oldName];
  }
  const chosen = iconName || keep;
  if (chosen) state.categoryIcons[finalName] = chosen;
  await persist();
  return { name: finalName };
}

export function deleteCategory(name) {
  state.categories = state.categories.filter((c) => c !== name);
  delete state.categoryIcons[name];
  delete state.budgets[name];
  return persist();
}

export const categoryUsage = (name) => usage(state, name);

// ---------- Cuentas y movimientos ----------

export const getAccount = (id) => state.accounts.find((a) => a.id === id);
export const getTx = (id) => state.txs.find((t) => t.id === id);

export async function saveAccount(acc) {
  const item = { ...acc, id: acc.id || uid() };
  upsert(state.accounts, item);
  await persist();
  return item;
}

/** Sube (-1) o baja (+1) una cuenta en el orden en que se muestran (entre las que no están archivadas). */
export function moveAccount(id, dir) {
  const act = state.accounts.filter((a) => !a.archived);
  const i = act.findIndex((a) => a.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= act.length) return Promise.resolve();
  const x = state.accounts.indexOf(act[i]), y = state.accounts.indexOf(act[j]);
  [state.accounts[x], state.accounts[y]] = [state.accounts[y], state.accounts[x]];
  return persist();
}

/** Borra la cuenta y los movimientos que la tocan; los pagos de tarjeta hechos desde ella se quedan sin cuenta de origen. */
export function deleteAccount(id) {
  state.accounts = state.accounts.filter((a) => a.id !== id);
  state.txs = state.txs.filter((t) => t.accountId !== id && t.toAccountId !== id);
  for (const p of state.payments) if (p.fromAccountId === id) delete p.fromAccountId;
  state.recurring = state.recurring.filter((r) => r.accountId !== id);
  return persist();
}

/** Guarda un movimiento. Si ya existía, lo reemplaza completo (así no quedan campos viejos al cambiar de tipo). */
export function saveTx(tx) {
  const item = { ...tx, id: tx.id || uid(), ts: tx.ts || Date.now() };
  const i = state.txs.findIndex((x) => x.id === item.id);
  if (i < 0 && !item.time) item.time = nowTime();
  if (i >= 0) state.txs[i] = item; else state.txs.push(item);
  return persist().then(() => item);
}
export function deleteTx(id) { state.txs = state.txs.filter((t) => t.id !== id); return persist(); }

/** Ajusta el saldo de una cuenta a lo que dice el banco. Devuelve el movimiento creado, o null si ya cuadraba. */
export async function adjustBalance(accountId, realCents, dateISO, asYield = false) {
  const acc = getAccount(accountId);
  const adj = adjustmentFor(acc, state, realCents, dateISO);
  if (!adj) return null;
  // En una cuenta con rendimiento, un aumento puede ser interés ganado: se guarda como rendimiento
  if (asYield && adj.amount > 0) { adj.type = 'yield'; adj.note = 'Rendimiento'; }
  return saveTx(adj);
}

export const balanceOf = (id) => accountBalance(getAccount(id), state);

// ---------- Etiquetas ----------

export async function addLabel(name) {
  const error = nameError(state.labels, name, null, 'etiqueta');
  if (error) return { error };
  const n = cleanName(name);
  state.labels = [...state.labels, n].sort((a, b) => a.localeCompare(b, 'es'));
  await persist();
  return { name: n };
}

export async function renameLabelTo(oldName, newName) {
  const error = nameError(state.labels, newName, oldName, 'etiqueta');
  if (error) return { error };
  renameLabel(state, oldName, newName);
  await persist();
  return { name: cleanName(newName) };
}

export function deleteLabel(name) { removeLabel(state, name); return persist(); }
export const labelCount = (name) => labelUsage(state, name);

export function deleteCard(id) {
  state.cards = state.cards.filter((c) => c.id !== id);
  state.expenses = state.expenses.filter((e) => e.cardId !== id);
  state.msi = state.msi.filter((m) => m.cardId !== id);
  state.payments = state.payments.filter((p) => p.cardId !== id);
  state.recurring = state.recurring.filter((r) => r.cardId !== id);
  return persist();
}
export function deleteExpense(id) { state.expenses = state.expenses.filter((e) => e.id !== id); return persist(); }
export function deleteMsi(id) { state.msi = state.msi.filter((m) => m.id !== id); return persist(); }
export function deletePayment(id) { state.payments = state.payments.filter((p) => p.id !== id); return persist(); }

export const getCard = (id) => state.cards.find((c) => c.id === id);
export const getExpense = (id) => state.expenses.find((e) => e.id === id);
export const getMsi = (id) => state.msi.find((m) => m.id === id);

// ---------- Importación (una sola escritura) ----------

/** Agrega de golpe lo que armó el importador. Crea las categorías y etiquetas que falten. */
export async function importBatch({ txs = [], expenses = [], categories = [], labels = [] }) {
  const missing = (list, names) => {
    const have = new Set(list.map((x) => x.toLocaleLowerCase('es')));
    return [...new Set(names)].filter((n) => n && !have.has(n.toLocaleLowerCase('es')));
  };
  for (const c of missing(state.categories, categories)) state.categories = insertCategory(state.categories, c);
  state.labels = [...state.labels, ...missing(state.labels, labels)].sort((a, b) => a.localeCompare(b, 'es'));
  const now = Date.now();
  for (const t of txs) state.txs.push({ ...t, id: uid(), ts: t.ts || now, time: t.time || timeOf(t.ts || now) });
  for (const e of expenses) state.expenses.push({ ...e, id: uid(), ts: e.ts || now, time: e.time || timeOf(e.ts || now) });
  await persist();
}

export function setOpening(accountId, opening) {
  const a = getAccount(accountId);
  if (a) a.opening = opening;
  return persist();
}

// ---------- Gastos e ingresos fijos ----------

export const getRecurring = (id) => state.recurring.find((r) => r.id === id);

export async function saveRecurring(rule) {
  const item = { ...rule, id: rule.id || uid() };
  const i = state.recurring.findIndex((r) => r.id === item.id);
  if (i >= 0) state.recurring[i] = { done: [], ...item };
  else state.recurring.push({ done: [], ts: Date.now(), ...item });
  await persist();
  return item;
}

export function deleteRecurring(id) { state.recurring = state.recurring.filter((r) => r.id !== id); return persist(); }

/** Registra la fecha como hecha (confirmada u omitida) para que ya no salga pendiente. */
function markDone(rule, date) {
  rule.done = [...new Set([...(rule.done || []), date])].sort().slice(-60);
}

/** Convierte una fecha pendiente en movimiento real. `amount` es opcional (si el monto cambió ese mes).
 *  `onDate` (opcional) es la fecha real del movimiento cuando se registra antes o después de la fecha programada;
 *  `date` sigue siendo la ocurrencia que queda marcada como hecha. `onTime` (opcional) es la hora (HH:MM). */
export async function confirmRecurring(id, date, amount, target, onDate, onTime) {
  const rule = getRecurring(id);
  if (!rule) return null;
  const cents = amount ?? rule.amount;
  const when = onDate || date;
  const at = onTime || nowTime();
  const now = Date.now();
  // `target` (opcional) cambia la cuenta o tarjeta solo para esta vez
  const cardId = target ? target.cardId : rule.cardId;
  const accountId = target ? target.accountId : rule.accountId;
  if (cardId) {
    state.expenses.push({ id: uid(), ts: now, time: at, cardId, date: when, amount: cents, category: rule.category, desc: rule.name, ...(rule.labels?.length ? { labels: rule.labels } : {}) });
  } else {
    state.txs.push({ id: uid(), ts: now, time: at, type: rule.type, accountId, amount: cents, date: when, category: rule.category, payee: rule.payee || rule.name, ...(rule.labels?.length ? { labels: rule.labels } : {}), ...(rule.note ? { note: rule.note } : {}) });
  }
  markDone(rule, date);
  await persist();
  return true;
}

export async function skipRecurring(id, date) {
  const rule = getRecurring(id);
  if (!rule) return;
  markDone(rule, date);
  await persist();
}
