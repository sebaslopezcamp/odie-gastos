// Categorías de gastos: lista editable por el usuario. Lógica pura (sin pantalla) para poder probarla.

export const DEFAULT_CATEGORIES = ['Súper', 'Gasolina', 'Farmacia', 'Restaurante', 'Ropa', 'Servicios', 'Regalo', 'Casa', 'Otro'];
export const MAX_LEN = 24;

export function cleanName(s) {
  return String(s ?? '').replace(/\s+/g, ' ').trim();
}

/** Texto del error si el nombre no sirve; '' si está bien. `except` es el nombre actual al renombrar. */
export function nameError(list, name, except = null) {
  const n = cleanName(name);
  if (!n) return 'Escribe un nombre';
  if (n.length > MAX_LEN) return `Máximo ${MAX_LEN} letras`;
  const key = (x) => x.toLocaleLowerCase('es');
  if (list.some((c) => c !== except && key(c) === key(n))) return 'Ya existe una categoría con ese nombre';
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
  for (const item of [...state.expenses, ...state.msi]) {
    if (item.category === oldName) item.category = n;
  }
}

/** Cuántos gastos y compras a meses usan la categoría. */
export function usage(state, name) {
  return state.expenses.filter((e) => e.category === name).length + state.msi.filter((m) => m.category === name).length;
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
