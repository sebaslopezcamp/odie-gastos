// Puente con el navegador del iPhone (PWA). Sin Capacitor: todo es web estándar.

// ---------- Almacenamiento ----------
// Los datos se guardan en IndexedDB y se duplican en localStorage. Al leer se usa el más reciente.
// Además se pide "almacenamiento persistente" para que iOS no lo limpie por falta de espacio.

const DB = 'odie-gastos';
const STORE = 'kv';
const memory = {}; // último recurso si el navegador no deja guardar nada

function openDb() {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) return reject(new Error('sin indexedDB'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const r = db.transaction(STORE).objectStore(STORE).get(key);
    r.onsuccess = () => resolve(r.result ?? null);
    r.onerror = () => reject(r.error);
  });
}

async function idbSet(key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function storageGet(key) {
  let fromDb = null, fromLs = null;
  try { fromDb = await idbGet(key); } catch { /* sin IndexedDB */ }
  try { fromLs = localStorage.getItem(key); } catch { /* sin localStorage */ }
  return fromDb ?? fromLs ?? memory[key] ?? null;
}

export async function storageSet(key, value) {
  memory[key] = value;
  let saved = false;
  try { await idbSet(key, value); saved = true; } catch { /* se intenta el otro */ }
  try { localStorage.setItem(key, value); saved = true; } catch { /* lleno o bloqueado */ }
  if (!saved) throw new Error('No se pudo guardar en el teléfono');
}

export async function requestPersistentStorage() {
  try { await navigator.storage?.persist?.(); } catch { /* no pasa nada */ }
}

// ---------- Archivos (respaldo y calendario) ----------
// Abre la hoja de compartir del iPhone (ahí aparece "Guardar en Archivos" o "Calendario").
// Si el navegador no lo permite, descarga el archivo.

export async function shareFile(filename, content, type) {
  const file = new File([content], filename, { type });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: filename });
    return;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/**
 * Abre el archivo directo en el navegador del iPhone. Con un .ics, iOS muestra su hoja de
 * "Agregar al calendario" sin pasar por Archivos. mode 'blob' usa un enlace temporal; 'data' lo incrusta en la dirección.
 * Devuelve false si el navegador no dejó abrirlo (para usar otra forma).
 */
export function openFileDirect(content, type, mode = 'blob') {
  let url;
  if (mode === 'data') url = `data:${type};charset=utf-8,${encodeURIComponent(content)}`;
  else {
    url = URL.createObjectURL(new Blob([content], { type }));
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  }
  const w = window.open(url, '_blank');
  return !!w;
}

// ---------- App instalable ----------

export function registerServiceWorker() {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('Sin modo sin conexión', err));
  }
}

export function onResume(handler) {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') handler();
  });
}
