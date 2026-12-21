// Bloqueo de la app: PIN de 6 dígitos y, si el teléfono lo permite, Face ID (passkey local).
// Es una pantalla que tapa la app; no cifra los datos. Todo se guarda solo en este teléfono,
// aparte de los datos de la app (por eso no entra en los respaldos).
import { icon } from './icons.js';

const KEY = 'odie-lock';
const PIN_LEN = 6;
export const DELAYS = [[0, 'Al instante'], [60, '1 minuto'], [300, '5 minutos']];

const read = () => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch { return {}; } };
const write = (c) => { try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* sin almacenamiento */ } };
let cfg = read();

export const isEnabled = () => !!(cfg.enabled && cfg.pin);
export const hasFaceId = () => !!cfg.cred;
export const getDelay = () => (typeof cfg.delay === 'number' ? cfg.delay : 0);
export function setDelay(sec) { cfg.delay = sec; write(cfg); }

// ---------- utilidades ----------
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

async function hashPin(pin, saltB64) {
  const salt = saltB64 ? unb64(saltB64) : rand(16);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return { salt: b64(salt), hash: b64(bits) };
}
const checkPin = async (pin) => cfg.pin && (await hashPin(pin, cfg.pin.salt)).hash === cfg.pin.hash;

export async function faceIdAvailable() {
  try {
    return !!(window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()));
  } catch { return false; }
}

// ---------- Face ID (passkey local) ----------
export async function registerFaceId() {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: rand(32),
      rp: { name: 'Odie Gastos' },
      user: { id: rand(16), name: 'odie-gastos', displayName: 'Odie Gastos' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000,
    },
  });
  cfg.cred = b64(cred.rawId);
  write(cfg);
}
export function removeFaceId() { delete cfg.cred; write(cfg); }

async function askFaceId() {
  await navigator.credentials.get({
    publicKey: {
      challenge: rand(32),
      allowCredentials: [{ type: 'public-key', id: unb64(cfg.cred), transports: ['internal'] }],
      userVerification: 'required',
      timeout: 60000,
    },
  });
}

// ---------- teclado de PIN ----------
function overlay() {
  let el = document.getElementById('lock');
  if (!el) { el = document.createElement('div'); el.id = 'lock'; document.body.appendChild(el); }
  return el;
}

/** Muestra el teclado. `onDone(pin)` devuelve un texto de error o '' si todo bien. `faceId` agrega el botón de Face ID. */
function pad({ title, hint = '', cancel = false, faceId = null, onDone }) {
  return new Promise((resolve) => {
    const el = overlay();
    let pin = '';
    el.innerHTML = `<div class="lock-box">
        <div class="lock-ic">${icon('ti:lock')}</div>
        <h2>${title}</h2>
        <p class="small muted lock-hint">${hint}</p>
        <div class="lock-dots" aria-label="PIN">${'<i></i>'.repeat(PIN_LEN)}</div>
        <div class="lock-err" id="lock-err" role="alert"></div>
        <div class="lock-pad">
          ${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-n="${n}">${n}</button>`).join('')}
          ${faceId ? '<button type="button" class="alt" data-face>Face ID</button>' : '<span></span>'}
          <button type="button" data-n="0">0</button>
          <button type="button" class="alt" data-del aria-label="Borrar">⌫</button>
        </div>
        ${cancel ? '<button type="button" class="btn ghost" data-cancel>Cancelar</button>' : ''}
      </div>`;
    const dots = [...el.querySelectorAll('.lock-dots i')];
    const err = el.querySelector('#lock-err');
    const paint = () => dots.forEach((d, i) => d.classList.toggle('on', i < pin.length));
    let busy = false;
    const submit = async () => {
      busy = true;
      const msg = await onDone(pin);
      if (!msg) { resolve(pin); return; }
      err.textContent = msg; pin = ''; paint(); busy = false;
      el.querySelector('.lock-dots').classList.remove('shake'); void el.offsetWidth; el.querySelector('.lock-dots').classList.add('shake');
    };
    el.querySelectorAll('[data-n]').forEach((b) => b.addEventListener('click', () => {
      if (busy || pin.length >= PIN_LEN) return;
      err.textContent = ''; pin += b.dataset.n; paint();
      if (pin.length === PIN_LEN) submit();
    }));
    el.querySelector('[data-del]').addEventListener('click', () => { if (!busy) { pin = pin.slice(0, -1); paint(); } });
    el.querySelector('[data-face]')?.addEventListener('click', () => { if (!busy) faceId(err); });
    el.querySelector('[data-cancel]')?.addEventListener('click', () => { el.remove(); resolve(null); });
  });
}

const closeOverlay = () => document.getElementById('lock')?.remove();

// ---------- pantalla de bloqueo ----------
let locked = false;
let fails = 0;
let waitUntil = 0;

export const isLocked = () => locked;

export async function showLock() {
  if (!isEnabled() || locked) return;
  locked = true;
  document.body.classList.add('is-locked');
  const faceId = cfg.cred ? async (err) => {
    try { await askFaceId(); unlock(); } catch { if (err) err.textContent = 'No se pudo con Face ID. Usa tu PIN.'; }
  } : null;
  if (faceId) setTimeout(() => faceId(null), 250); // Safari a veces lo rechaza sin un toque: entonces queda el botón
  await pad({
    title: 'Odie Gastos',
    hint: 'Escribe tu PIN para entrar',
    faceId,
    onDone: async (pin) => {
      const wait = Math.ceil((waitUntil - Date.now()) / 1000);
      if (wait > 0) return `Demasiados intentos. Espera ${wait} s.`;
      if (await checkPin(pin)) { fails = 0; unlock(); return ''; }
      fails += 1;
      if (fails >= 5) { fails = 0; waitUntil = Date.now() + 30000; return 'Demasiados intentos. Espera 30 s.'; }
      return 'PIN incorrecto';
    },
  });
}

function unlock() {
  locked = false;
  document.body.classList.remove('is-locked');
  closeOverlay();
}

// ---------- configuración (desde Ajustes) ----------
async function askNewPin(title) {
  let first = '';
  const a = await pad({ title, hint: `Elige un PIN de ${PIN_LEN} dígitos`, cancel: true, onDone: (p) => { first = p; return ''; } });
  if (!a) return null;
  const b = await pad({ title: 'Repite el PIN', hint: 'Para confirmar', cancel: true, onDone: (p) => (p === first ? '' : 'No coincide, intenta de nuevo') });
  closeOverlay();
  return b;
}

export async function enable() {
  const pin = await askNewPin('Crea tu PIN');
  if (!pin) return false;
  cfg.pin = await hashPin(pin);
  cfg.enabled = true;
  if (typeof cfg.delay !== 'number') cfg.delay = 0;
  write(cfg);
  return true;
}
export async function changePin() {
  const pin = await askNewPin('Nuevo PIN');
  if (!pin) return false;
  cfg.pin = await hashPin(pin);
  write(cfg);
  return true;
}
export function disable() { cfg = { delay: cfg.delay }; write(cfg); }

// ---------- arranque ----------
let hiddenAt = 0;
export function init() {
  if (isEnabled()) showLock();
  // Tapa el contenido lo antes posible al salir de la app (iOS toma la foto del selector de apps en ese momento)
  const cover = () => { if (isEnabled()) document.body.classList.add('privacy'); };
  const uncover = () => document.body.classList.remove('privacy');
  window.addEventListener('blur', cover);
  window.addEventListener('pagehide', cover);
  window.addEventListener('focus', uncover);
  window.addEventListener('pageshow', uncover);
  document.addEventListener('visibilitychange', () => {
    if (!isEnabled()) return;
    if (document.visibilityState === 'hidden') {
      hiddenAt = Date.now();
      cover();
    } else {
      uncover();
      if (!locked && hiddenAt && Date.now() - hiddenAt >= getDelay() * 1000) showLock();
    }
  });
}
