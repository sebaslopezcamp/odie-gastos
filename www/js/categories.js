// Categorías de gastos: lista editable por el usuario. Lógica pura (sin pantalla) para poder probarla.

// Categorías iguales a las de Wallet (BudgetBakers), con sus nombres en inglés. Las propias se agregan al importar o a mano.
export const DEFAULT_CATEGORIES = [
  'Food & Drinks', 'Groceries', 'Restaurant, fast-food', 'Shopping', 'Clothes & Footwear', 'Home, garden', 'Housing',
  'Fuel', 'Public transport', 'Taxi', 'Parking', 'Vehicle', 'Vehicle maintenance', 'Long distance', 'Transportation',
  'Subscriptions', 'Telephony, mobile phone', 'Communication, PC', 'Software, apps, games', 'TV, Streaming', 'Electronics, accessories',
  'Health care, doctor', 'Health and beauty', 'Active sport, fitness', 'Hobbies', 'Culture, sport events', 'Life & Entertainment',
  'Life events', 'Leisure time', 'Holiday, trips, hotels', 'Gifts, joy', 'Gifts', 'Charity, gifts', 'Jewels, accessories',
  'Stationary, Arts & Crafts', 'School', 'Education, development', 'Pets, animals', 'Maintenance, repairs',
  'Financial expenses', 'Credit cards', 'Charges, Fees', 'Taxes',
  'Wage, invoices', 'Refunds (tax, purchase)', 'Sale', 'Income',
];

// Lista que traía la app antes (versión solo de tarjetas). Si alguien la tiene sin tocar, se cambia por la de Wallet.
const OLD_DEFAULT = ['Súper', 'Gasolina', 'Farmacia', 'Restaurante', 'Ropa', 'Servicios', 'Regalo', 'Casa', 'Otro'];
export const MAX_LEN = 24;

export function cleanName(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

/** Texto del error si el nombre no sirve; '' si está bien. `except` es el nombre actual al renombrar. */
export function nameError(list, name, except = null, noun = 'categoría') {
  const n = cleanName(name);
  if (!n) return 'Escribe un nombre';
  if (n.length > MAX_LEN) return `Máximo ${MAX_LEN} letras`;
  const key = (x) => x.toLocaleLowerCase('es');
  if (list.some((c) => c !== except && key(c) === key(n))) return `Ya existe ${noun === 'etiqueta' ? 'una etiqueta' : 'una categoría'} con ese nombre`;
  return '';
}

/** Agrega la categoría nueva antes de "Otro" (si existe), para que "Otro" quede siempre al final. */
export function insertCategory(list, name) {
  const n = cleanName(name);
  const out = [...list];
  const i = out.indexOf('Otro');
  if (i >= 0) out.splice(i, 0, n);
  else out.push(n);
  return out;
}

/** Cambia el nombre en la lista y en todos los gastos y compras a meses que la usaban. Modifica `state`. */
export function applyRename(state, oldName, newName) {
  const n = cleanName(newName);
  state.categories = state.categories.map((c) => (c === oldName ? n : c));
  for (const item of [...state.expenses, ...state.msi, ...(state.txs || [])]) {
    if (item.category === oldName) item.category = n;
  }
}

/** Cuántos gastos y compras a meses usan la categoría. */
export function usage(state, name) {
  return [...state.expenses, ...state.msi, ...(state.txs || [])].filter((e) => e.category === name).length;
}

/** Datos guardados con versiones anteriores: "Luz / agua / gas" ahora se llama "Servicios". Modifica `state`. */
export function migrateLegacy(state) {
  const OLD = 'Luz / agua / gas';
  const NEW = 'Servicios';
  if (state.categories.includes(OLD)) {
    state.categories = state.categories.includes(NEW)
      ? state.categories.filter((c) => c !== OLD)
      : state.categories.map((c) => (c === OLD ? NEW : c));
  }
  for (const item of [...state.expenses, ...state.msi]) {
    if (item.category === OLD) item.category = NEW;
  }
}

/** Si la lista de categorías es la vieja sin tocar, la cambia por la de Wallet. Modifica `state`. */
export function upgradeDefaultCategories(state) {
  const same = state.categories.length === OLD_DEFAULT.length && state.categories.every((c, i) => c === OLD_DEFAULT[i]);
  if (same) state.categories = [...DEFAULT_CATEGORIES];
}

// ---------- Etiquetas ----------

/** Cuántos movimientos usan una etiqueta. */
export function labelUsage(state, name) {
  return [...state.expenses, ...state.msi, ...(state.txs || [])].filter((x) => (x.labels || []).includes(name)).length;
}

/** Cambia el nombre de una etiqueta en la lista y en todos los movimientos. Modifica `state`. */
export function renameLabel(state, oldName, newName) {
  const n = cleanName(newName);
  state.labels = state.labels.map((l) => (l === oldName ? n : l));
  for (const x of [...state.expenses, ...state.msi, ...(state.txs || [])]) {
    if (x.labels?.includes(oldName)) x.labels = x.labels.map((l) => (l === oldName ? n : l));
  }
}

/** Quita una etiqueta de la lista y de todos los movimientos. Modifica `state`. */
export function removeLabel(state, name) {
  state.labels = state.labels.filter((l) => l !== name);
  for (const x of [...state.expenses, ...state.msi, ...(state.txs || [])]) {
    if (x.labels?.includes(name)) x.labels = x.labels.filter((l) => l !== name);
  }
}
