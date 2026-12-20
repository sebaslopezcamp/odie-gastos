// Datos de la app. Todo se guarda como un solo JSON (son pocos datos y así el respaldo es trivial).
import { storageGet, storageSet } from './native.js';
import { DEFAULT_CATEGORIES, nameError, cleanName, insertCategory, applyRename, migrateLegacy, usage } from './categories.js';

const KEY = 'odie-gastos-data';
export const DATA_VERSION = 1;

function emptyState() {
  return {
    version: DATA_VERSION,
    cards: [],     // { id, name, last4, color, cutoffDay, dueDay }
    categories: [...DEFAULT_CATEGORIES], // nombres de categorías de gastos (editables)
    expenses: [],  // { id, cardId, date, amount (centavos), category, desc }
    msi: [],       // { id, cardId, date, amount (centavos, total), months, category, desc }
    payments: [],  // { id, cardId, cutoff, amount (centavos), date }
    settings: { textScale: 1.15, notify: true, reminderDays: 3, lastBackup: null },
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

/** Reemplaza todo (al cargar o al recuperar un respaldo). */
export function replaceAll(data, { silent = false } = {}) {
  const base = emptyState();
  // Solo se toman los campos de esta app (así también sirve un respaldo de Odie para Android: se traen tarjetas y gastos).
  const pick = {};
  for (const k of ['cards', 'categories', 'expenses', 'msi', 'payments']) if (k in data) pick[k] = data[k];
  Object.assign(state, base, pick, { settings: { ...base.settings, ...(data.settings || {}) } });
  for (const k of ['cards', 'expenses', 'msi', 'payments']) if (!Array.isArray(state[k])) state[k] = [];
  if (!Array.isArray(state.categories)) state.categories = [...DEFAULT_CATEGORIES];
  migrateLegacy(state);
  if (!silent) return persist();
}

export function validateBackup(data) {
  return data && typeof data === 'object' && Array.isArray(data.cards) && Array.isArray(data.expenses);
}

// ---------- Operaciones ----------

function upsert(list, item) {
  const i = list.findIndex((x) => x.id === item.id);
  if (i >= 0) list[i] = { ...list[i], ...item };
  else list.push({ id: uid(), ...item });
}

export function saveCard(card) { upsert(state.cards, card); return persist(); }
export function saveExpense(e) { upsert(state.expenses, e); return persist(); }
export function saveMsi(m) { upsert(state.msi, m); return persist(); }
export function savePayment(p) { upsert(state.payments, p); return persist(); }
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
  await persist();
  return { name: cleanName(newName) };
}

export function deleteCategory(name) {
  state.categories = state.categories.filter((c) => c !== name);
  return persist();
}

export const categoryUsage = (name) => usage(state, name);

export function deleteCard(id) {
  state.cards = state.cards.filter((c) => c.id !== id);
  state.expenses = state.expenses.filter((e) => e.cardId !== id);
  state.msi = state.msi.filter((m) => m.cardId !== id);
  state.payments = state.payments.filter((p) => p.cardId !== id);
  return persist();
}
export function deleteExpense(id) { state.expenses = state.expenses.filter((e) => e.id !== id); return persist(); }
export function deleteMsi(id) { state.msi = state.msi.filter((m) => m.id !== id); return persist(); }
export function deletePayment(id) { state.payments = state.payments.filter((p) => p.id !== id); return persist(); }

export const getCard = (id) => state.cards.find((c) => c.id === id);
export const getExpense = (id) => state.expenses.find((e) => e.id === id);
export const getMsi = (id) => state.msi.find((m) => m.id === id);
