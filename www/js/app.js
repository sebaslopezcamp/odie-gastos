import * as S from './store.js';
import * as B from './billing.js';
import * as L from './ledger.js';
import * as W from './wallet-import.js';
import * as R from './recurring.js';
import { PICKER_ICONS, SUGGESTED_ICONS, itemIcon, registerIcons } from './icons.js';
import { nowTime as nowTimeStr } from './ledger.js';
import * as N from './native.js';
import { icon } from './icons.js';
import { nameError } from './categories.js';
import { categoryIconName } from './category-icons.js';
import * as K from './lock.js';
import * as U from './spending.js';
import * as BL from './balance.js';
import { initSwipe } from './swipe.js';

const APP_VERSION = '0.1.0';
const COLORS = ['#0B4EA2', '#C8102E', '#1E7B4B', '#5B2A86', '#E06A00', '#59636E', '#A8862A', '#00807F', '#D6336C', '#5D6D7E'];
const MONTH_OPTIONS = [3, 6, 9, 12, 18, 24];

const app = document.getElementById('app');

// ---------- Utilidades ----------

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => B.todayISO();
const data = () => S.state;

// Pila de pantallas visitadas, para que "Atrás" nunca saque al usuario de la app.
let navStack = [];
const isHome = (h) => !h || h === '#/' || h === '#';
function trackNav() {
  const h = location.hash;
  if (isHome(h)) navStack = ['#/'];
  else if (navStack.length >= 2 && navStack[navStack.length - 2] === h) navStack.pop();
  else if (navStack[navStack.length - 1] !== h) navStack.push(h);
}
function go(hash) { location.hash = hash; }
function back(n = 1) {
  if (navStack.length > n) history.go(-n);
  else location.replace('#/');
}

let toastTimer;
function toast(msg, ok = false, undo = null) {
  const t = document.getElementById('toast');
  t.innerHTML = `${ok ? `${icon('check')} ` : ''}<span>${esc(msg)}</span>${undo ? '<button type="button" class="toast-undo">Deshacer</button>' : ''}`;
  t.classList.toggle('has-undo', Boolean(undo));
  t.classList.add('show');
  if (undo) {
    t.querySelector('.toast-undo').addEventListener('click', async () => {
      t.classList.remove('show', 'has-undo');
      await undo();
      toast('Restaurado', true);
    });
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.classList.remove('show'); t.classList.remove('has-undo'); }, undo ? 7000 : 2200);
}

// Borra algo y deja unos segundos para deshacerlo. kind: txs, expenses, msi, payments o recurring.
async function deleteWithUndo(kind, id, del, msg = 'Borrado') {
  const item = S.state[kind].find((x) => x.id === id);
  await del(id);
  toast(msg, false, item ? async () => { await S.restoreItem(kind, item); render(); } : null);
}

// Aviso al guardar un gasto si ya vas cerca o te pasaste del presupuesto de su categoría.
function budgetNote(category, date) {
  const r = L.budgetStatus(data(), (date || today()).slice(0, 7)).find((x) => x.category === category);
  if (!r) return null;
  if (r.left < 0) return `Te pasaste $${(Math.abs(r.left) / 100).toLocaleString('en-US', { minimumFractionDigits: 2 })} del presupuesto de ${category}`;
  if (r.pct >= 80) return `Llevas ${Math.round(r.pct)}% del presupuesto de ${category}`;
  return null;
}

function confirmModal({ title, text = '', ok = 'Sí', cancel = 'Cancelar', danger = false }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true">
          <h3>${esc(title)}</h3>
          ${text ? `<p>${esc(text)}</p>` : ''}
          <button class="btn ${danger ? 'danger' : ''}" data-r="1">${esc(ok)}</button>
          <button class="btn ghost" data-r="0">${esc(cancel)}</button>
        </div>
      </div>`;
    root.querySelectorAll('[data-r]').forEach((b) =>
      b.addEventListener('click', () => { root.innerHTML = ''; resolve(b.dataset.r === '1'); }));
    root.querySelector('.modal-backdrop').addEventListener('click', (e) => {
      if (e.target.classList.contains('modal-backdrop')) { root.innerHTML = ''; resolve(false); }
    });
  });
}

// ---------- Selector de fecha propio (calendario con el estilo de Odie) ----------
// El calendario nativo de Android no se puede cambiar de estilo y trae un botón de "borrar" que dejaba
// el campo vacío. Este siempre deja una fecha elegida.

const WEEKDAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];

/** Pone comas de miles mientras se escribe: 1234567.5 -> 1,234,567.5 (máx. 2 decimales). */
function fmtTyping(raw) {
  const s = String(raw).replace(/[^\d.]/g, '');
  const i = s.indexOf('.');
  let int = i < 0 ? s : s.slice(0, i);
  const dec = i < 0 ? null : s.slice(i + 1).replace(/\./g, '').slice(0, 2);
  int = int.replace(/^0+(?=\d)/, '');
  if (!int && dec !== null) int = '0';
  const g = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return dec === null ? g : `${g}.${dec}`;
}
function formatMoneyInput(el) {
  const before = el.value;
  const pos = el.selectionStart ?? before.length;
  const keep = before.slice(0, pos).replace(/[^\d.]/g, '').length; // dígitos y punto a la izquierda del cursor
  const out = fmtTyping(before);
  if (out === before) return;
  el.value = out;
  let n = 0, np = out.length;
  if (pos >= before.length) np = out.length; // escribiendo al final: el cursor se queda al final
  else if (keep === 0) np = 0;
  else for (let k = 0; k < out.length; k++) { if (/[\d.]/.test(out[k]) && ++n === keep) { np = k + 1; break; } }
  try { el.setSelectionRange(np, np); } catch { /* algunos tipos de campo no lo permiten */ }
}
document.addEventListener('input', (e) => {
  if (e.target.matches?.('input[inputmode=decimal]')) formatMoneyInput(e.target);
});
const formatAllMoney = (scope = document) => scope.querySelectorAll('input[inputmode=decimal]').forEach((el) => { if (el.value) el.value = fmtTyping(el.value); });

function timeFieldHtml(value) {
  return `<div class="field"><span class="label">Hora <span class="muted small">(opcional)</span></span>
    <div class="datebox timebox"><span class="datebox-text ${value ? '' : 'empty'}" data-tt>${esc(value || 'Sin hora')}</span>
      <input type="time" name="time" value="${esc(value || '')}" aria-label="Hora"></div></div>`;
}
function bindTimeField(scope) {
  const i = scope.querySelector('input[name=time]');
  if (!i) return;
  const t = scope.querySelector('[data-tt]');
  i.addEventListener('change', () => { t.textContent = i.value || 'Sin hora'; t.classList.toggle('empty', !i.value); });
}

const whenText = (d) => {
  const [y, m, dd] = d.split('-').map(Number);
  const wd = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'][new Date(y, m - 1, dd).getDay()];
  return `${wd} ${dayHead(d)}`;
};

/** Fecha y hora en un solo campo: al tocarlo abre el calendario del teléfono con la hora abajo. */
function whenFieldHtml(date, time) {
  return `<div class="datebox when" data-when>${icon('calendar')}
    <span class="datebox-text" data-wt>${esc(whenText(date))}</span><span class="when-time" data-wh>${esc(time || 'Sin hora')}</span>
    <input type="hidden" name="date" value="${esc(date)}"><input type="hidden" name="time" value="${esc(time || '')}">
    <input type="datetime-local" class="when-input" lang="es-MX" value="${esc(`${date}T${time || '00:00'}`)}" aria-label="Fecha y hora">
  </div>`;
}
function bindWhenField(scope) {
  const w = scope.querySelector('[data-when]');
  if (!w) return;
  const inp = w.querySelector('.when-input'), hd = w.querySelector('input[name=date]'), ht = w.querySelector('input[name=time]');
  inp.addEventListener('change', () => {
    const [d, t] = inp.value.split('T');
    if (!d) return;
    hd.value = d; ht.value = t || '';
    w.querySelector('[data-wt]').textContent = whenText(d); w.querySelector('[data-wh]').textContent = t || 'Sin hora';
    w.closest('#f-date')?.classList.remove('error');
    hd.dispatchEvent(new Event('change', { bubbles: true }));
  });
}


// ---------- Categorías con ícono ----------

const catBadge = (name) => `<span class="cbadge">${icon('ti:' + categoryIconName(S.state, name))}</span>`;

/** Campo de categoría: desplegable con el ícono de cada una. El valor se guarda en un input oculto name="category". */
function catFieldHtml(cats, selected) {
  return `<input type="hidden" name="category" value="${esc(selected || '')}"><div class="choices cat-choices">${cats.map((c) =>
    `<button type="button" class="choice" data-catpick="${esc(c)}" aria-pressed="${c === selected}">${catBadge(c)}${esc(c)}</button>`).join('')}</div>`;
}
function bindCatField(scope) {
  const hidden = scope.querySelector('input[name=category]');
  const list = scope.querySelector('.cat-choices');
  if (!hidden || !list) return;
  list.addEventListener('click', (e) => {
    const b = e.target.closest('[data-catpick]');
    if (!b) return;
    hidden.value = b.dataset.catpick;
    list.querySelectorAll('[data-catpick]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    hidden.dispatchEvent(new Event('change', { bubbles: true }));
  });
  dropdownize(list, 'Elige una categoría');
}

/** Ventana para crear o editar una categoría: nombre e ícono. Devuelve { name, icon } o null si se cancela. */
const sortedCats = (list) => [...list].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));

function categoryModal({ title, name = '', iconName = 'tag', ok = 'Guardar', validate = () => '' }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    let chosen = iconName;
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal tall" role="dialog" aria-modal="true">
          <h3>${esc(title)}</h3>
          <label class="field" style="margin-bottom:1rem">
            <input type="text" id="cm-input" maxlength="24" value="${esc(name)}" placeholder="Nombre" autocomplete="off">
            <div class="err" id="cm-err"></div>
          </label>
          ${iconPickerHtml(chosen, SUGGESTED_ICONS)}
          <button class="btn" data-r="1">${esc(ok)}</button>
          <button class="btn ghost" data-r="0">Cancelar</button>
        </div>
      </div>`;
    const input = root.querySelector('#cm-input');
    const field = input.closest('.field');
    bindIconPicker(root, (n) => { chosen = n; });
    const submit = () => {
      const err = validate(input.value);
      if (err) { root.querySelector('#cm-err').textContent = err; field.classList.add('error'); input.focus(); return; }
      root.innerHTML = '';
      resolve({ name: input.value, icon: chosen });
    };
    root.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.r === '1') submit(); else { root.innerHTML = ''; resolve(null); }
    }));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    input.addEventListener('input', () => field.classList.remove('error'));
    root.querySelector('.modal-backdrop').addEventListener('click', (e) => {
      if (e.target.classList.contains('modal-backdrop')) { root.innerHTML = ''; resolve(null); }
    });
    setTimeout(() => { if (!name) input.focus(); root.querySelector('#icon-grid [aria-pressed=true]')?.scrollIntoView({ block: 'nearest' }); }, 100);
  });
}

/** Convierte un grupo de pills (.choices) en un desplegable que muestra la opción elegida con su icono. */
function dropdownize(choices, placeholder, { multi = false, names = false } = {}) {
  if (!choices || choices.dataset.dd) return;
  choices.dataset.dd = '1';
  const wrap = document.createElement('div');
  wrap.className = 'dd';
  choices.parentNode.insertBefore(wrap, choices);
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'dd-trigger';
  trigger.setAttribute('aria-haspopup', 'listbox');
  choices.classList.add('dd-list');
  wrap.append(trigger, choices);
  if (multi) choices.classList.add('multi');
  const refresh = () => {
    if (multi || names) {
      const picked = [...choices.querySelectorAll('.choice[aria-pressed=true]:not(.add):not(.none)')].map((b) => b.textContent.trim());
      trigger.innerHTML = `<span class="dd-value ${picked.length ? '' : 'ph'}">${esc(picked.length ? picked.join(', ') : placeholder)}</span>${icon('chevron-down')}`;
      return;
    }
    const sel = choices.querySelector('.choice[aria-pressed=true]');
    trigger.innerHTML = `<span class="dd-value ${sel ? '' : 'ph'}">${sel ? sel.innerHTML : esc(placeholder)}</span>${icon('chevron-down')}`;
  };
  const close = () => { wrap.classList.remove('open'); trigger.setAttribute('aria-expanded', 'false'); };
  trigger.addEventListener('click', () => {
    const open = !wrap.classList.contains('open');
    document.querySelectorAll('.dd.open').forEach((d) => d.classList.remove('open'));
    wrap.classList.toggle('open', open);
    trigger.setAttribute('aria-expanded', String(open));
  });
  // Corre después de los manejadores de cada opción, que ya actualizaron aria-pressed
  choices.addEventListener('click', (e) => {
    const b = e.target.closest('.choice');
    if (!b) return;
    refresh();
    if (!multi || b.classList.contains('add')) close();
  });
  document.addEventListener('click', (e) => { if (!wrap.isConnected) return; if (!wrap.contains(e.target)) close(); });
  refresh();
}
const dropdowns = (scope, pairs) => pairs.forEach(([sel, ph, opts]) => dropdownize(scope.querySelector(sel), ph, opts));
const sortedLabels = (list) => [...list].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));

function dateFieldHtml(value) {
  const text = value ? B.fmtDate(value, { weekday: true, year: true }) : 'Elige una fecha';
  return `<div data-datefield>
    <input type="hidden" name="date" value="${esc(value)}">
    <button type="button" class="date-btn" aria-label="Elegir fecha">${icon('calendar')}<span class="date-text">${esc(text)}</span></button>
  </div>`;
}

function setDateField(scope, iso) {
  const inp = scope.querySelector('input[name=date]');
  inp.value = iso;
  scope.querySelector('.date-text').textContent = B.fmtDate(iso, { weekday: true, year: true });
  scope.querySelector('#f-date')?.classList.remove('error');
  inp.dispatchEvent(new Event('change', { bubbles: true }));
}

function bindDateField(scope) {
  scope.querySelector('.date-btn').addEventListener('click', () => {
    const inp = scope.querySelector('input[name=date]');
    openDatePicker(inp.value || today(), (iso) => setDateField(scope, iso));
  });
}

function openDatePicker(current, onPick) {
  const root = document.getElementById('modal-root');
  const t = today();
  let { y, m } = B.parseDate(current);
  const close = () => { root.innerHTML = ''; };
  const move = (delta) => {
    const dt = new Date(Date.UTC(y, m - 1 + delta, 1));
    y = dt.getUTCFullYear();
    m = dt.getUTCMonth() + 1;
  };

  const draw = () => {
    const cells = B.monthMatrix(y, m);
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal datepicker" role="dialog" aria-modal="true" aria-label="Elegir fecha">
          <div class="dp-head">
            <button type="button" class="icon-btn" data-dp="prev" aria-label="Mes anterior">${icon('chevL')}</button>
            <div class="dp-title">${esc(B.fmtMonth(B.fmtISO(y, m, 1)))}</div>
            <button type="button" class="icon-btn" data-dp="next" aria-label="Mes siguiente">${icon('chevR')}</button>
          </div>
          <div class="dp-week" aria-hidden="true">${WEEKDAYS.map((w) => `<span>${w}</span>`).join('')}</div>
          <div class="dp-grid">${cells.map((c) => c
            ? `<button type="button" class="dp-day${c === t ? ' today' : ''}" data-date="${c}" aria-pressed="${c === current}" aria-label="${esc(B.fmtDate(c, { weekday: true }))}">${Number(c.slice(8))}</button>`
            : '<span></span>').join('')}</div>
          <div class="btn-row">
            <button type="button" class="btn secondary" data-dp="today">Hoy</button>
            <button type="button" class="btn ghost" data-dp="cancel" data-r="0">Cancelar</button>
          </div>
        </div>
      </div>`;

    root.querySelector('.modal-backdrop').addEventListener('click', (e) => {
      if (e.target.classList.contains('modal-backdrop')) { close(); return; }
      const b = e.target.closest('[data-date], [data-dp]');
      if (!b) return;
      if (b.dataset.date) { close(); onPick(b.dataset.date); return; }
      switch (b.dataset.dp) {
        case 'prev': move(-1); draw(); break;
        case 'next': move(1); draw(); break;
        case 'today': close(); onPick(t); break;
        default: close();
      }
    });
  };
  draw();
}

function promptModal({ title, value = '', ok = 'Guardar', max = 24, placeholder = '', mode = '', money = false, validate = () => '' }) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true">
          <h3>${esc(title)}</h3>
          <label class="field" style="margin-bottom:1rem">
            ${money ? '<div class="money-input"><span>$</span>' : ''}<input type="text" id="pm-input" maxlength="${max}" value="${esc(value)}" placeholder="${esc(placeholder)}" ${mode ? `inputmode="${mode}"` : ''} autocomplete="off">${money ? '</div>' : ''}
            <div class="err" id="pm-err"></div>
          </label>
          <button class="btn" data-r="1">${esc(ok)}</button>
          <button class="btn ghost" data-r="0">Cancelar</button>
        </div>
      </div>`;
    const input = root.querySelector('#pm-input');
    if (mode === 'decimal' && input.value) input.value = fmtTyping(input.value);
    const field = input.closest('.field');
    const submit = () => {
      const err = validate(input.value);
      if (err) { root.querySelector('#pm-err').textContent = err; field.classList.add('error'); input.focus(); return; }
      root.innerHTML = '';
      resolve(input.value);
    };
    root.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => {
      if (b.dataset.r === '1') submit(); else { root.innerHTML = ''; resolve(null); }
    }));
    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } });
    input.addEventListener('input', () => field.classList.remove('error'));
    root.querySelector('.modal-backdrop').addEventListener('click', (e) => {
      if (e.target.classList.contains('modal-backdrop')) { root.innerHTML = ''; resolve(null); }
    });
    setTimeout(() => {
      input.focus();
      if (money) { const n = input.value.length; try { input.setSelectionRange(n, n); } catch { /* sin soporte */ } } else input.select();
    }, 100);
  });
}

// Selector propio para elegir un día del mes (1 al 31), en lugar de la lista de Android.
function openDayPicker({ title, current, onPick }) {
  const root = document.getElementById('modal-root');
  root.innerHTML = `
    <div class="modal-backdrop">
      <div class="modal datepicker" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <h3>${esc(title)}</h3>
        <div class="dp-grid dayp-grid">${Array.from({ length: 31 }, (_, i) => i + 1)
          .map((n) => `<button type="button" class="dp-day" data-day-pick="${n}" aria-pressed="${n === current}">${n}</button>`).join('')}</div>
        <p class="small muted" style="margin:.7rem 0 .9rem">Si el mes es más corto (por ejemplo febrero), se usa el último día del mes.</p>
        <button type="button" class="btn ghost" data-r="0">Cancelar</button>
      </div>
    </div>`;
  root.querySelector('.modal-backdrop').addEventListener('click', (e) => {
    const b = e.target.closest('[data-day-pick]');
    if (b) { root.innerHTML = ''; onPick(+b.dataset.dayPick); return; }
    if (e.target.classList.contains('modal-backdrop') || e.target.closest('[data-r]')) root.innerHTML = '';
  });
}

function topbar(title, { backBtn = true, right = '' } = {}) {
  return `<header class="topbar">
    ${backBtn ? `<button class="back" data-back aria-label="Atrás">${icon('chevL')}</button>` : '<span></span>'}
    <h1>${esc(title)}</h1>${right || '<span></span>'}
  </header>`;
}

const DEF_ICON = { cash: 'cash', debit: 'building-bank', vouchers: 'basket', yield: 'pig-money' };
const acctIcon = (a) => itemIcon(a.icon, DEF_ICON[a.type] || 'wallet');
const cardIcon = (c) => itemIcon(c.icon, 'credit-card');
/** Cuadrito de color con el ícono de la cuenta o tarjeta. */
function badgeFor(item, isCard = false, sm = false) {
  return `<span class="ibadge ${sm ? 'sm' : ''}" style="background:${esc(item.color)}">${icon(isCard ? cardIcon(item) : acctIcon(item))}</span>`;
}
/** Selector de ícono (cuadrícula). */
const customSwatch = (color) => {
  const custom = !COLORS.includes(color);
  return `${custom ? `<button type="button" class="swatch" data-color="${esc(color)}" data-picked style="background:${esc(color)}" aria-pressed="true" aria-label="Color elegido"></button>` : ''}<button type="button" class="swatch custom" data-custom aria-pressed="false" aria-label="Elegir otro color">${icon('plus')}</button>`;
};

const hslHex = (h, sat, l) => {
  const a = (sat / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n) => { const k = (n + h / 30) % 12; const c = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)); return Math.round(255 * c).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`.toUpperCase();
};
/** Espectro como el de iOS: 12 columnas (la primera de grises, las otras 11 de tonos) por 10 niveles de claridad, de claro a oscuro. */
const PALETTE = (() => {
  const light = [92, 82, 72, 62, 52, 44, 36, 28, 20, 12];
  const rows = light.map((l, i) => [hslHex(0, 0, 100 - (i * 100) / 9 * 0.96 - 2), ...Array.from({ length: 11 }, (_, k) => hslHex(Math.round((k * 330) / 10), 88, l))]);
  return rows.flat();
})();

/** Ventana con la paleta: tocas un color y se aplica al instante. Devuelve el color o null si se cierra. */
function colorModal(current) {
  return new Promise((resolve) => {
    const root = document.getElementById('modal-root');
    root.innerHTML = `
      <div class="modal-backdrop">
        <div class="modal" role="dialog" aria-modal="true">
          <h3>Elige un color</h3>
          <div class="color-grid" role="group" aria-label="Espectro de colores">${PALETTE.map((c) => `<button type="button" class="color-cell" data-c="${c}" style="background:${c}" aria-pressed="${c.toUpperCase() === String(current).toUpperCase()}" aria-label="${c}"></button>`).join('')}</div>
          <button class="btn ghost" data-r="0">Cancelar</button>
        </div>
      </div>`;
    root.querySelectorAll('[data-c]').forEach((b) => b.addEventListener('click', () => { root.innerHTML = ''; resolve(b.dataset.c); }));
    root.querySelector('[data-r]').addEventListener('click', () => { root.innerHTML = ''; resolve(null); });
    root.querySelector('.modal-backdrop').addEventListener('click', (e) => { if (e.target.classList.contains('modal-backdrop')) { root.innerHTML = ''; resolve(null); } });
  });
}
/** Conecta los colores de la paleta y el color libre. */
function bindColors(root, st) {
  const all = () => root.querySelectorAll('[data-color],[data-custom]');
  root.querySelectorAll('[data-color]').forEach((b) => b.addEventListener('click', () => {
    st.color = b.dataset.color;
    all().forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  }));
  const custom = root.querySelector('[data-custom]');
  const pick = (b) => {
    st.color = b.dataset.color;
    all().forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  };
  root.querySelector('[data-picked]')?.addEventListener('click', (e) => pick(e.currentTarget));
  custom.addEventListener('click', async () => {
    const c = await colorModal(st.color);
    if (!c) return;
    let sw = root.querySelector('[data-picked]');
    if (!sw) {
      sw = document.createElement('button');
      sw.type = 'button'; sw.className = 'swatch'; sw.setAttribute('data-picked', ''); sw.setAttribute('aria-label', 'Color elegido');
      sw.addEventListener('click', () => pick(sw));
      custom.before(sw);
    }
    sw.dataset.color = c; sw.style.background = c;
    pick(sw);
  });
}

// ---------- Selector de íconos con buscador (Tabler Icons) ----------

// Palabras comunes en español → términos de búsqueda en inglés (el catálogo está en inglés)
const ES_EN = {
  perro: 'dog', gato: 'cat', mascota: 'paw pet', mascotas: 'paw pet', casa: 'home house', hogar: 'home', coche: 'car', carro: 'car', auto: 'car', camion: 'truck', moto: 'motorbike',
  comida: 'food', comer: 'food', restaurante: 'restaurant', cafe: 'coffee', cerveza: 'beer', vino: 'wine', pan: 'bread', carne: 'meat', fruta: 'apple fruit', pizza: 'pizza', hamburguesa: 'burger',
  super: 'shopping cart basket', mercado: 'basket market', compras: 'shopping bag', tienda: 'store shop', ropa: 'shirt hanger', zapato: 'shoe', zapatos: 'shoe',
  gasolina: 'gas station fuel', gasolinera: 'gas station', transporte: 'bus train', autobus: 'bus', tren: 'train', avion: 'plane', viaje: 'plane luggage travel', hotel: 'bed hotel', playa: 'beach',
  salud: 'heart health', medico: 'stethoscope doctor', doctor: 'stethoscope', farmacia: 'pill pharmacy', medicina: 'pill', dentista: 'dental', gimnasio: 'barbell gym', deporte: 'ball sport', ejercicio: 'run barbell',
  telefono: 'phone', celular: 'device-mobile phone', internet: 'wifi', luz: 'bolt electricity', electricidad: 'bolt', agua: 'droplet water', gas: 'flame gas', renta: 'home rent', alquiler: 'home rent',
  banco: 'bank', tarjeta: 'credit card', dinero: 'cash money', efectivo: 'cash', ahorro: 'pig piggy savings', ahorros: 'pig savings', inversion: 'trending chart', impuestos: 'tax receipt', factura: 'invoice receipt',
  regalo: 'gift', fiesta: 'confetti party', cumpleanos: 'cake birthday', boda: 'ring heart', escuela: 'school', libro: 'book', libros: 'book', musica: 'music', cine: 'movie', juego: 'gamepad', juegos: 'gamepad dice',
  trabajo: 'briefcase', oficina: 'building briefcase', sueldo: 'cash wage', nomina: 'cash wage', bebe: 'baby', ninos: 'kid baby', herramientas: 'tools tool', reparacion: 'tools repair', limpieza: 'wash clean',
  seguro: 'shield insurance', suscripcion: 'repeat subscription', tele: 'device-tv', television: 'device-tv', computadora: 'device-desktop laptop', foto: 'camera', belleza: 'scissors beauty', peluqueria: 'scissors',
  planta: 'plant', jardin: 'flower plant', mueble: 'sofa', muebles: 'sofa', donacion: 'heart donation charity', caridad: 'heart charity', estacionamiento: 'parking', taxi: 'car taxi', uber: 'car taxi',
};
const norm = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
let catalogP = null;
const loadCatalog = () => (catalogP ||= import('./icons-catalog.js').then((m) => m.default));

/** Busca en el catálogo por nombre o etiquetas, en español o inglés. Devuelve hasta `max` nombres. */
function searchIcons(cat, query, max = 90) {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const groups = words.map((w) => [w, ...(ES_EN[w] ? ES_EN[w].split(' ') : [])]);
  const scored = [];
  for (const [name, [tags]] of Object.entries(cat)) {
    let total = 0;
    for (const variants of groups) {
      let best = 0;
      for (const v of variants) {
        if (name === v) best = Math.max(best, 5);
        else if (name.startsWith(v)) best = Math.max(best, 4);
        else if (name.includes(v)) best = Math.max(best, 3);
        else if ((' ' + tags + ' ').includes(' ' + v)) best = Math.max(best, 2);
      }
      if (!best) { total = 0; break; }
      total += best;
    }
    if (total) scored.push([total, name]);
  }
  return scored.sort((a, b) => b[0] - a[0] || a[1].length - b[1].length).slice(0, max).map((x) => x[1]);
}

const iconCell = (n, on) => `<button type="button" class="icon-pick" data-icon="${n}" aria-pressed="${on}" aria-label="${n}">${icon('ti:' + n)}</button>`;

/** Selector de íconos: sugeridos a la vista y buscador sobre más de 5,000. */
function iconPickerHtml(selected, list = PICKER_ICONS) {
  const shown = selected && !list.includes(selected) ? [selected, ...list] : list;
  return `<div class="field icon-picker" data-iconlist="${esc(list.join(','))}"><span class="label">Ícono</span>
    <div class="search-wrap" style="margin-bottom:.6rem"><input type="search" class="icon-search" placeholder="Buscar: perro, farmacia, coffee…" autocomplete="off" autocapitalize="off" spellcheck="false"></div>
    <div class="icon-grid scroll" id="icon-grid">${shown.map((n) => iconCell(n, n === selected)).join('')}</div><div class="hint icon-msg" hidden></div></div>`;
}
function bindIconPicker(root, onPick) {
  const box = root.querySelector('.icon-picker');
  const grid = box.querySelector('.icon-grid');
  const msg = box.querySelector('.icon-msg');
  const search = box.querySelector('.icon-search');
  const base = box.dataset.iconlist.split(',');
  let current = grid.querySelector('[aria-pressed=true]')?.dataset.icon || null;
  let cat = null;
  const draw = (names) => { grid.innerHTML = names.map((n) => iconCell(n, n === current)).join(''); };
  grid.addEventListener('click', (e) => {
    const b = e.target.closest('[data-icon]');
    if (!b) return;
    current = b.dataset.icon;
    grid.querySelectorAll('[data-icon]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    if (cat && cat[current] && !SUGGESTED_ICONS.includes(current)) S.rememberIcon(current, cat[current][1]);
    onPick(current);
  });
  let timer = null;
  search.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const q = search.value;
      if (!q.trim()) { msg.hidden = true; draw(current && !base.includes(current) ? [current, ...base] : base); return; }
      msg.hidden = false; msg.textContent = cat ? '' : 'Buscando…';
      try { cat = cat || await loadCatalog(); } catch { msg.textContent = 'No se pudo cargar el catálogo. Revisa tu conexión.'; return; }
      if (search.value !== q) return;
      const names = searchIcons(cat, q);
      registerIcons(Object.fromEntries(names.filter((n) => !SUGGESTED_ICONS.includes(n)).map((n) => [n, cat[n][1]])));
      draw(names);
      msg.textContent = names.length ? '' : 'No encontré íconos con ese nombre. Prueba otra palabra o en inglés.';
      msg.hidden = !msg.textContent;
    }, 180);
  });
}

function cardDot(card) {
  return `<span class="card-chip">${badgeFor(card, true, true)}${esc(card.name)}</span>`;
}

function statusBadge(st) {
  switch (st.status) {
    case 'pagado': return `<span class="badge ok">${icon('check')} Pagado</span>`;
    case 'vencido': return '<span class="badge danger">Vencido</span>';
    case 'abierto': return '<span class="badge neutral">En curso</span>';
    case 'sin-cargos': return '<span class="badge neutral">Sin cargos</span>';
    case 'previo': return '<span class="badge neutral">Antes de la app</span>';
    default:
      if (st.daysToDue <= 0) return '<span class="badge danger">Vence hoy</span>';
      if (st.daysToDue <= 3) return `<span class="badge warn">Vence ${B.fmtRelative(st.daysToDue)}</span>`;
      return '<span class="badge info">Por pagar</span>';
  }
}

function urgencyClass(st) {
  if (st.status === 'vencido' || (st.status === 'por-pagar' && st.daysToDue <= 0)) return 'danger';
  if (st.status === 'por-pagar' && st.daysToDue <= 3) return 'warn';
  return '';
}

function dueLine(st) {
  if (st.status === 'vencido') return `La fecha límite fue el <b>${B.fmtDate(st.due, { weekday: true })}</b>`;
  return `Fecha límite: <b>${B.fmtDate(st.due, { weekday: true })}</b> (${B.fmtRelative(st.daysToDue)})`;
}

function payCard(card, st) {
  return `<a class="panel pay-card ${urgencyClass(st)}" href="#/tarjeta/${card.id}/corte/${st.cutoff}">
    <div class="row between">${cardDot(card)}${statusBadge(st)}</div>
    <div class="big-num" style="margin-top:.35rem">${B.fmtMoney(st.remaining)}</div>
    <p class="muted">${dueLine(st)}</p>
    ${st.paid > 0 ? `<p class="small muted">Ya abonaste ${B.fmtMoney(st.paid)} de ${B.fmtMoney(st.total)}</p>` : ''}
  </a>`;
}

function itemRow(card, it) {
  const href = it.kind === 'msi' ? `#/msi/${it.id}/editar` : `#/gasto/${it.id}/editar`;
  const cat = it.desc && it.category && it.desc !== it.category ? `${esc(it.category)} · ` : '';
  const sub = it.kind === 'msi'
    ? `${cat}Meses sin intereses · pago ${it.n} de ${it.of}`
    : `${cat}${B.fmtDate(it.date, { weekday: true })}`;
  return `<a class="list-item" href="${href}">
    <div class="grow"><div><b>${esc(it.desc || it.category || 'Sin descripción')}</b></div><div class="small muted">${sub}</div></div>
    <div class="amount">${B.fmtMoney(it.amount)}</div><span class="chev">${icon('chevR')}</span>
  </a>`;
}

function needsBackup() {
  const d = data();
  const hasData = d.expenses.length + d.msi.length + d.txs.length + d.accounts.length + d.recurring.length > 0;
  if (!hasData) return false;
  const last = d.settings.lastBackup;
  return !last || B.daysBetween(last, today()) > 30;
}

// ---------- Vistas ----------

// ---------- Inicio, movimientos y cuentas ----------

const centsToText = (c) => (c / 100).toFixed(2).replace(/\.00$/, '');

/** Rojo si es gasto, verde si es ingreso o rendimiento, blanco si es transferencia o pago de tarjeta. */
function amountTone(m, signed) {
  if (m.type === 'expense') return 'neg';
  if (m.type === 'income' || m.type === 'yield') return 'pos';
  if (m.type === 'adjust') return signed > 0 ? 'pos' : 'neg';
  return '';
}

/** Ícono de un movimiento: el de su categoría, o uno propio para transferencias, rendimientos, ajustes y pagos. */
function movIcon(m) {
  const special = { transfer: icon('swap'), yield: icon('yield'), adjust: icon('adjust'), cardpay: icon('card') }[m.type];
  if (special) return `<span class="cbadge mov neutral">${special}</span>`;
  return `<span class="cbadge mov">${icon('ti:' + categoryIconName(S.state, m.category))}</span>`;
}

function movRow(m, accountId = null) {
  const signed = accountId ? L.signedFor(m, accountId) : m.signed;
  const sign = signed > 0 ? '+' : signed < 0 ? '−' : '';
  const shown = signed !== 0 ? Math.abs(signed) : m.amount;
  const tags = (m.labels || []).map((l) => `<span class="tag">${esc(l)}</span>`).join('');
  const canEdit = m.kind !== 'cardpay';
  return `<div class="swipe" data-w="${canEdit ? 152 : 76}">
  <div class="swipe-actions">${canEdit ? `<a class="sw-btn sw-edit" href="${m.href}">${icon('pencil')}<span>Editar</span></a>` : ''}<button type="button" class="sw-btn sw-del" data-del-mov="${m.kind}:${m.id}">${icon('trash')}<span>${canEdit ? 'Borrar' : 'Quitar'}</span></button></div>
  <a class="list-item mov-row swipe-fg" href="${m.href}">
    ${movIcon(m)}
    <div class="grow"><div><b>${esc(m.heading || m.title)}</b></div><div class="small muted">${esc(m.sub)}</div>${m.detail ? `<div class="small muted mov-detail">${esc(m.detail)}</div>` : ''}${tags ? `<div style="margin-top:.2rem">${tags}</div>` : ''}</div>
    <div class="amt-col"><div class="amount ${amountTone(m, signed)}">${sign}${B.fmtMoney(shown)}</div>${m.time ? `<div class="small muted">${esc(m.time)}</div>` : ''}</div>
  </a></div>`;
}

const MES3 = ['ENE', 'FEB', 'MAR', 'ABR', 'MAY', 'JUN', 'JUL', 'AGO', 'SEP', 'OCT', 'NOV', 'DIC'];
/** "2026-08-27" → "27-AGO-2026" */
const dayHead = (iso) => `${iso.slice(8, 10)}-${MES3[Number(iso.slice(5, 7)) - 1]}-${iso.slice(0, 4)}`;

/** Movimientos agrupados por día. */
function movGroups(list, accountId = null) {
  let html = '';
  let last = '';
  for (const m of list) {
    if (m.date !== last) {
      if (last) html += '</div>';
      html += `<div class="date-head">${dayHead(m.date)}</div><div class="panel tight">`;
      last = m.date;
    }
    html += movRow(m, accountId);
  }
  return html + (last ? '</div>' : '');
}

// Cuentas en tarjetas que se deslizan; cada página lleva dos tarjetas, una arriba y otra abajo
function accountCarousel(d) {
  const cards = d.accounts.filter((a) => !a.archived).map((a) => {
    const bal = L.accountBalance(a, d);
    return `<a class="panel acc-card" href="#/cuenta/${a.id}">
      <div class="row">${badgeFor(a, false, true)}<div class="grow" style="min-width:0"><b class="acc-name">${esc(a.name)}</b><div class="small muted">${L.ACCOUNT_TYPES[a.type] || ''}</div></div></div>
      <div class="acc-bal ${bal < 0 ? 'neg-text' : ''}">${B.fmtMoney(bal)}</div>
    </a>`;
  });
  const pages = [];
  for (let i = 0; i < cards.length; i += 2) pages.push(cards.slice(i, i + 2).join(''));
  return `<div class="carousel acc-car" data-car="acc">${pages.map((h) => `<div class="slide col">${h}</div>`).join('')}</div>
    ${pages.length > 1 ? `<div class="dots" data-dots="acc" aria-hidden="true">${pages.map((_, i) => `<span class="${i === 0 ? 'on' : ''}"></span>`).join('')}</div>` : ''}`;
}

function accountRows(d) {
  return d.accounts.filter((a) => !a.archived).map((a) => {
    const bal = L.accountBalance(a, d);
    return `<a class="list-item" href="#/cuenta/${a.id}">
      ${badgeFor(a, false, true)}
      <div class="grow"><b>${esc(a.name)}</b><div class="small muted">${L.ACCOUNT_TYPES[a.type] || ''}</div></div>
      <div class="amount ${bal < 0 ? 'neg-text' : ''}">${B.fmtMoney(bal)}</div>
    </a>`;
  }).join('');
}

function viewHome() {
  const d = data();
  const t = today();
  const head = topbar('Odie', { backBtn: false });
  const backup = needsBackup() ? `<a class="banner warn compact" href="#/ajustes">${icon('save')}<span>Guarda un respaldo</span>${icon('chevR')}</a>` : '';

  if (!d.accounts.length && !d.cards.length) {
    return {
      tab: 'inicio',
      html: `${head}${backup}<div class="panel empty"><div class="ic-big">${icon('wallet')}</div>
        <p><b>Empieza creando tu primera cuenta</b></p>
        <p class="small">Puede ser tu efectivo, una tarjeta de débito, vales de despensa o una cuenta con rendimiento.</p>
        <a class="btn" href="#/cuenta-nueva" style="margin-top:1rem">${icon('plus')} Crear una cuenta</a>
        <a class="btn secondary" href="#/tarjeta-nueva" style="margin-top:.7rem">${icon('card')} Agregar tarjeta de crédito</a></div>`,
    };
  }

  const fixedPending = pendingFixedHtml(d, t);

  // Saldos
  const total = L.totalBalance(d);
  const balances = d.accounts.length ? `<div class="panel">
      <div class="small muted">Saldo en tus cuentas</div>
      <div class="balance-total ${total < 0 ? 'neg-text' : ''}">${B.fmtMoney(total)}</div>
    </div>
    ${accountCarousel(d)}` : '';

  // Pagos de tarjetas de crédito
  let credit = '';
  if (d.cards.length) {
    const pend = B.pendingPayments(d.cards, d, t);
    const slides = pend.map(({ card, st }) => payCard(card, st));
    const withPending = new Set(pend.map((x) => x.card.id));
    for (const card of d.cards) {
      if (withPending.has(card.id)) continue;
      const { open } = B.cardSummary(card, d, t);
      slides.push(`<a class="panel pay-card calm" href="#/tarjeta/${card.id}">
        <div class="row between">${cardDot(card)}<span class="badge ok">${icon('check')} Al corriente</span></div>
        <div class="big-num" style="margin-top:.35rem">${B.fmtMoney(open.total)}</div>
        <p class="muted">Llevas esto en el periodo actual</p>
        <p class="small muted">Corta ${B.fmtRelative(open.daysToCutoff)}</p>
      </a>`);
    }
    credit = `<h2>Pagos de tarjetas</h2>
      <div class="carousel" data-car="pay">${slides.map((h) => `<div class="slide">${h}</div>`).join('')}</div>
      ${slides.length > 1 ? `<div class="dots" data-dots="pay" aria-hidden="true">${slides.map((_, i) => `<span class="${i === 0 ? 'on' : ''}"></span>`).join('')}</div>` : ''}`;
  }

  // Gasto del mes
  const ms = L.monthSummary(d, L.monthOf(t));
  const max = ms.categories[0]?.total || 1;
  const catRows = ms.categories.slice(0, 6).map((c) => `<div>
      <div class="row between"><span>${esc(c.category)}</span><b>${B.fmtMoney(c.total)}</b></div>
      <div class="bar"><div style="width:${Math.max(3, Math.round((c.total / max) * 100))}%"></div></div>
    </div>`).join('');
  const month = `<div class="row between"><h2>${B.fmtMonth(t).replace(/^./, (c) => c.toUpperCase())}</h2><a href="#/reportes" class="link-btn">Ver reportes ${icon('chevR')}</a></div>
    <div class="panel">
      <div class="row between">
        <div><div class="small muted">Gastado</div><div class="big-num">${B.fmtMoney(ms.expense)}</div></div>
        <div style="text-align:right"><div class="small muted">Ingresos</div><b>${B.fmtMoney(ms.income)}</b></div>
      </div>
      ${catRows ? `<div class="stack" style="margin-top:.9rem">${catRows}</div>` : '<p class="muted">Todavía no hay gastos este mes.</p>'}
    </div>`;
  const buds = L.budgetStatus(d, L.monthOf(t));
  const budPanel = buds.length ? `<div class="row between"><h2>Presupuestos</h2><a href="#/presupuestos" class="link-btn">Ver todos ${icon('chevR')}</a></div>
    <div class="panel tight bud-list">${buds.slice(0, 4).map((r) => budgetRow(r)).join('')}</div>` : '';

  // Últimos movimientos
  const recent = L.movements(d).slice(0, 8);
  const last = recent.length ? `<h2>Últimos movimientos</h2><div class="panel tight">${recent.map((m) => movRow(m)).join('')}</div>
    <a class="btn ghost" href="#/movimientos">Ver todos</a>` : '';

  return {
    tab: 'inicio',
    html: `${head}${backup}${fixedPending}${balances}${credit}${month}${budPanel}${last}`,
    mount(root) {
      mountPendingFixed(root);
      root.querySelectorAll('[data-car]').forEach((car) => {
        const dots = root.querySelectorAll(`[data-dots="${car.dataset.car}"] span`);
        if (!dots.length) return;
        car.addEventListener('scroll', () => {
          const i = Math.round(car.scrollLeft / car.clientWidth);
          dots.forEach((x, k) => x.classList.toggle('on', k === i));
        }, { passive: true });
      });
    },
  };
}

let movLimit = 60;

let mf = { q: '', type: '', acc: '', cat: '', label: '', from: '', to: '' };
let mfOpen = false;
let mfSeen = '';
const mfActive = () => ['type', 'acc', 'cat', 'label', 'from', 'to'].filter((k) => mf[k]).length;

function viewMovements(q) {
  const d = data();
  // Al llegar desde un reporte (con filtros en la dirección) se aplican una sola vez
  if (q && [...q.keys()].length && location.hash !== mfSeen) {
    mf = { q: '', type: '', acc: '', cat: '', label: '', from: '', to: '', ...Object.fromEntries(q) };
    mfOpen = mfActive() > 0;
    movLimit = 60;
  }
  // Si venías de un reporte (filtros en la dirección) y tocas la pestaña Movimientos, se empieza limpio
  else if (mfSeen.includes('?') && !location.hash.includes('?')) { mf = { q: '', type: '', acc: '', cat: '', label: '', from: '', to: '' }; mfOpen = false; movLimit = 60; }
  mfSeen = location.hash;
  const all = L.movements(d);
  const cats = [...new Set([...d.categories, ...all.map((m) => m.category).filter(Boolean)])].sort((a, b) => a.localeCompare(b, 'es'));
  const sel = (name, value, items, first) => `<select data-f="${name}"><option value="">${first}</option>${items.map(([v, l]) => `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;

  const panel = () => `<div class="panel stack" id="fpanel" ${mfOpen ? '' : 'hidden'}>
      ${sel('type', mf.type, [['expense', 'Gastos'], ['income', 'Ingresos'], ['transfer', 'Transferencias'], ['yield', 'Rendimientos'], ['cardpay', 'Pagos de tarjeta'], ['adjust', 'Ajustes']], 'Todos los tipos')}
      ${sel('acc', mf.acc, d.accounts.map((a) => [a.id, a.archived ? `${a.name} (archivada)` : a.name]), 'Todas las cuentas')}
      ${sel('cat', mf.cat, cats.map((c) => [c, c]), 'Todas las categorías')}
      ${sel('label', mf.label, d.labels.map((l) => [l, l]), 'Todas las etiquetas')}
      <div class="datepair">
        ${['from', 'to'].map((k) => `<div class="datecell"><span class="label small">${k === 'from' ? 'Desde' : 'Hasta'}</span>
          <div class="datebox"><span class="datebox-text ${mf[k] ? '' : 'empty'}" data-dt="${k}">${mf[k] ? dayHead(mf[k]) : 'Sin límite'}</span>
            <input type="date" data-f="${k}" value="${esc(mf[k])}" aria-label="${k === 'from' ? 'Desde' : 'Hasta'}">
            <button type="button" class="clear-btn" data-dclear="${k}" aria-label="Quitar fecha" ${mf[k] ? '' : 'hidden'}>${icon('x')}</button></div></div>`).join('')}
      </div>
      <button class="btn ghost" id="fclear">Limpiar filtros</button>
    </div>`;

  const listHtml = () => {
    const f = { q: mf.q, type: mf.type, accountId: mf.acc, category: mf.cat, label: mf.label, from: mf.from, to: mf.to };
    const res = L.filterMovements(all, f);
    const filtering = mf.q || mfActive();
    const shown = res.slice(0, movLimit);
    let info = '';
    if (filtering) {
      const e = res.filter((m) => m.type === 'expense').reduce((s, m) => s + m.amount, 0);
      const i = res.filter((m) => m.type === 'income').reduce((s, m) => s + m.amount, 0);
      info = `<div class="small muted" style="margin:.6rem .2rem 0">${res.length} movimiento(s)${e ? ` · gastos ${B.fmtMoney(e)}` : ''}${i ? ` · ingresos ${B.fmtMoney(i)}` : ''}</div>`;
    }
    if (!all.length) return `<div class="panel empty"><div class="ic-big">${icon('list')}</div><p>Todavía no hay movimientos.</p>
        <a class="btn" href="#/mov-nuevo" style="margin-top:1rem">${icon('plus')} Anotar el primero</a></div>`;
    if (!res.length) return `${info}<div class="panel empty"><p>No hay movimientos con esa búsqueda.</p></div>`;
    return `${info}${movGroups(shown)}${res.length > movLimit ? `<button class="btn secondary" id="more" style="margin-top:1rem">Ver más (${res.length - movLimit} restantes)</button>` : ''}`;
  };

  return {
    tab: 'mov',
    html: `${topbar('Movimientos', { backBtn: false, right: `<a class="icon-btn" href="#/reportes" aria-label="Reportes">${icon('chart')}</a>` })}
      <div class="row" style="gap:.5rem;margin-bottom:.6rem;align-items:stretch">
        <div class="search-wrap grow"><input type="text" id="q" placeholder="Buscar movimientos…" value="${esc(mf.q)}" autocomplete="off" enterkeyhint="search">
          <button type="button" class="clear-btn" id="qclear" aria-label="Borrar búsqueda" ${mf.q ? '' : 'hidden'}>${icon('x')}</button></div>
        <button class="choice square" id="ftoggle" aria-label="Filtros" aria-pressed="${mfActive() > 0}" style="flex:none">${icon('filter')}${mfActive() ? `<span class="count">${mfActive()}</span>` : ''}</button>
      </div>
      <div id="panel-wrap">${panel()}</div>
      <div id="mlist">${listHtml()}</div>`,
    mount(root) {
      const redraw = () => {
        root.querySelector('#mlist').innerHTML = listHtml();
        const t = root.querySelector('#ftoggle');
        t.innerHTML = `${icon('filter')}${mfActive() ? `<span class="count">${mfActive()}</span>` : ''}`;
        t.setAttribute('aria-pressed', String(mfActive() > 0));
        wireList();
      };
      const wireList = () => root.querySelector('#more')?.addEventListener('click', () => { movLimit += 100; redraw(); });
      wireList();
      const qi = root.querySelector('#q'), qc = root.querySelector('#qclear');
      qi.addEventListener('input', (e) => { mf.q = e.target.value; qc.hidden = !mf.q; movLimit = 60; redraw(); });
      qc.addEventListener('click', () => { mf.q = ''; qi.value = ''; qc.hidden = true; movLimit = 60; redraw(); qi.focus(); });
      root.querySelector('#ftoggle').addEventListener('click', () => {
        mfOpen = !mfOpen;
        root.querySelector('#fpanel').hidden = !mfOpen;
      });
      const showDate = (k) => {
        const t = root.querySelector(`[data-dt="${k}"]`);
        t.textContent = mf[k] ? dayHead(mf[k]) : 'Sin límite';
        t.classList.toggle('empty', !mf[k]);
        root.querySelector(`[data-dclear="${k}"]`).hidden = !mf[k];
        root.querySelector(`input[data-f="${k}"]`).value = mf[k];
      };
      root.querySelectorAll('[data-f]').forEach((el) => el.addEventListener('change', () => {
        mf[el.dataset.f] = el.value; movLimit = 60;
        if (el.type === 'date') showDate(el.dataset.f);
        redraw();
      }));
      root.querySelectorAll('[data-dclear]').forEach((b) => b.addEventListener('click', () => { mf[b.dataset.dclear] = ''; showDate(b.dataset.dclear); movLimit = 60; redraw(); }));
      root.querySelector('#fclear').addEventListener('click', () => {
        mf = { ...mf, type: '', acc: '', cat: '', label: '', from: '', to: '' };
        root.querySelectorAll('[data-f]').forEach((el) => { el.value = ''; });
        showDate('from'); showDate('to');
        redraw();
      });
    },
  };
}

// ---------- Reportes ----------

let rp = { kind: 'mes', anchor: null };

function viewReports() {
  const d = data();
  const t = today();
  const nowAnchor = (k) => (k === 'anio' ? t.slice(0, 4) : t.slice(0, 7));
  if (!rp.anchor && rp.kind !== 'todo') rp.anchor = nowAnchor(rp.kind);
  const { kind, anchor } = rp;
  const r = L.periodRange(kind, anchor);
  const cur = L.rangeSummary(d, r.from, r.to);
  const prev = r.prev ? L.rangeSummary(d, r.prev.from, r.prev.to) : null;
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const label = kind === 'todo' ? 'Todo el historial' : kind === 'anio' ? anchor : cap(B.fmtMonth(`${anchor}-01`));
  const step = (n) => (kind === 'anio' ? String(Number(anchor) + n) : L.shiftMonth(anchor, n));
  const atNow = kind !== 'todo' && anchor >= nowAnchor(kind);
  // No se puede ir más atrás del primer movimiento registrado
  const firstDate = L.movements(d).reduce((m, x) => (!m || x.date < m ? x.date : m), '');
  const firstAnchor = firstDate ? (kind === 'anio' ? firstDate.slice(0, 4) : firstDate.slice(0, 7)) : '';
  const atStart = !firstDate || anchor <= firstAnchor;

  const delta = (now, before) => {
    if (!prev || !before) return '';
    const diff = now - before;
    if (diff === 0) return '<span class="muted small">igual que el periodo anterior</span>';
    return `<span class="small ${diff > 0 ? 'neg-text' : 'pos-text'}">${diff > 0 ? '▲' : '▼'} ${B.fmtMoney(Math.abs(diff))} vs. periodo anterior</span>`;
  };
  const total = cur.expense || 1;
  const lastDay = kind === 'mes' ? `${anchor}-${String(new Date(Number(anchor.slice(0, 4)), Number(anchor.slice(5)), 0).getDate()).padStart(2, '0')}` : kind === 'anio' ? `${anchor}-12-31` : '';
  const drill = (extra) => `#/movimientos?${new URLSearchParams({ from: kind === 'todo' ? '' : r.from, to: lastDay, ...extra })}`;
  const catRows = cur.categories.map((c) => `<a class="rep-row" href="${drill({ type: 'expense', cat: c.category })}">
      <div class="row between"><span>${esc(c.category)}</span><span><b>${B.fmtMoney(c.total)}</b> <span class="muted small">${Math.round((c.total / total) * 100)}%</span></span></div>
      <div class="bar"><div style="width:${Math.max(2, Math.round((c.total / (cur.categories[0].total || 1)) * 100))}%"></div></div></a>`).join('');
  const payRows = cur.payees.slice(0, 5).map((p) => `<div class="row between"><span>${esc(p.payee)}</span><b>${B.fmtMoney(p.total)}</b></div>`).join('');

  // Gráfica: 12 meses (el del periodo, o el año completo)
  const endYm = kind === 'anio' ? `${anchor}-12` : kind === 'mes' ? anchor : t.slice(0, 7);
  const series = L.monthlySeries(d, endYm, 12);
  const chart = `<div class="panel"><b>Últimos 12 meses</b>${monthBars(series.map((x) => ({ ym: x.ym, vals: [x.expense, x.income] })), [['Gastos', 'var(--s2)'], ['Ingresos', 'var(--s1)']], kind === 'mes' ? anchor : null)}</div>`;

  // Rendimientos
  const yAccs = d.accounts.filter((a) => a.type === 'yield');
  const yieldBlock = yAccs.length ? `<h2>Rendimientos</h2>${yAccs.map((a) => {
    const inPeriod = L.yieldTotal(a, d, { from: r.from, to: r.to });
    const all = L.yieldTotal(a, d);
    if (!all) return '';
    const ys = L.yieldMonthly(d, a.id, endYm, 12);
    return `<div class="panel"><div class="row between"><b>${esc(a.name)}</b><span class="muted small">${kind === 'todo' ? 'En total' : 'En el periodo'}: <b>${B.fmtMoney(inPeriod)}</b></span></div>
      ${monthBars(ys.map((x) => ({ ym: x.ym, vals: [x.total] })), [['Rendimiento', 'var(--s3)']], null, 90)}
      <div class="small muted">Acumulado histórico: ${B.fmtMoney(all)}</div></div>`;
  }).join('')}` : '';

  return {
    html: `${topbar('Reportes')}
      <a class="panel gf-link" href="#/grafica"><div class="row between"><span class="row" style="gap:.7rem">${icon('chart')}<span><b>Gráfica de gastos</b><br><span class="small muted">Por categoría o etiqueta, con dona y barras</span></span></span>${icon('chevR')}</div></a>
      ${d.cards.some((c) => c.limit) ? `<a class="panel gf-link" href="#/uso"><div class="row between"><span class="row" style="gap:.7rem">${icon('card')}<span><b>Uso del crédito</b><br><span class="small muted">Cuánto de tu límite llevas usado</span></span></span>${icon('chevR')}</div></a>\n      ` : ''}      <a class="panel gf-link" href="#/saldo"><div class="row between"><span class="row" style="gap:.7rem">${icon('chart')}<span><b>Evolución del saldo</b><br><span class="small muted">Cómo ha crecido o bajado tu dinero</span></span></span>${icon('chevR')}</div></a>
      <div class="segmented3">${[['mes', 'Mes'], ['anio', 'Año'], ['todo', 'Todo']].map(([k, v]) => `<button class="choice" data-kind="${k}" aria-pressed="${k === kind}">${v}</button>`).join('')}</div>
      ${kind === 'todo' ? `<h2 style="text-align:center">${label}</h2>` : `<div class="row between" style="margin:.8rem 0">
        <button class="icon-btn" data-step="-1" aria-label="Anterior" ${atStart ? 'disabled' : ''}>${icon('chevL')}</button><b style="font-size:1.2rem">${label}</b>
        <button class="icon-btn" data-step="1" aria-label="Siguiente" ${atNow ? 'disabled' : ''}>${icon('chevR')}</button></div>`}
      <div class="panel">
        <div class="small muted">Gastado</div><div class="big-num">${B.fmtMoney(cur.expense)}</div>${delta(cur.expense, prev?.expense)}
        <div class="row between" style="margin-top:.8rem"><span class="muted">Ingresos</span><b class="pos-text">${B.fmtMoney(cur.income)}</b></div>
        <div class="row between"><span class="muted">Diferencia</span><b class="${cur.net < 0 ? 'neg-text' : 'pos-text'}">${cur.net < 0 ? '−' : ''}${B.fmtMoney(Math.abs(cur.net))}</b></div>
      </div>
      <h2>Gasto por categoría</h2>
      ${catRows ? `<div class="panel stack">${catRows}</div>` : '<div class="panel empty"><p>No hay gastos en este periodo.</p></div>'}
      ${payRows ? `<h2>Donde más gastas</h2><div class="panel stack">${payRows}</div>` : ''}
      ${chart}
      ${yieldBlock}
      <p class="small muted center" style="margin-top:1rem">Las compras a meses sin intereses cuentan completas el día de la compra. Los pagos de tarjeta no cuentan como gasto.</p>`,
    mount(root) {
      root.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => {
        rp = { kind: b.dataset.kind, anchor: b.dataset.kind === 'todo' ? null : nowAnchor(b.dataset.kind) };
        render();
      }));
      root.querySelectorAll('[data-step]').forEach((b) => b.addEventListener('click', () => { rp.anchor = step(Number(b.dataset.step)); render(); }));
      wireMonthBars(root);
    },
  };
}

// Barras por mes con eje, valores y tooltip (Reportes)
function monthBars(items, defs, hotYm, H = 130) {
  const W = 340, L0 = 34, top = 6, ch = H - top - 20;
  const axis = U.niceAxis(Math.max(0, ...items.flatMap((x) => x.vals)), 3);
  const yOf = (v) => top + ch - (v / axis.top) * ch;
  const bw = (W - L0) / items.length, n = defs.length, gap = 2;
  const barW = Math.min(14, (bw - 4) / n - gap);
  const grid = axis.marks.map((v) => `<line x1="${L0}" x2="${W}" y1="${yOf(v)}" y2="${yOf(v)}" class="gf-grid${v === 0 ? ' base' : ''}"/><text x="${L0 - 5}" y="${yOf(v) + 3}" text-anchor="end" class="gf-ax">${U.shortMoney(v / 100)}</text>`).join('');
  const last = items.length - 1;
  const els = items.map((x, i) => {
    const gx = L0 + i * bw + (bw - (n * barW + (n - 1) * gap)) / 2;
    const dim = hotYm && x.ym !== hotYm ? ' dim' : '';
    const rects = x.vals.map((v, k) => {
      const h = v > 0 ? Math.max(2, ch - (yOf(v) - top)) : 0;
      const bx = gx + k * (barW + gap), rr = Math.min(3, barW / 2, h);
      return h ? `<path class="gf-bar${dim}" data-i="${i}" fill="${defs[k][1]}" d="M${bx} ${top + ch}V${top + ch - h + rr}Q${bx} ${top + ch - h} ${bx + rr} ${top + ch - h}H${bx + barW - rr}Q${bx + barW} ${top + ch - h} ${bx + barW} ${top + ch - h + rr}V${top + ch}Z"/>` : '';
    }).join('');
    const tip = `${B.fmtMonth(`${x.ym}-01`)} · ${defs.map(([nm], k) => `${nm} ${B.fmtMoney(x.vals[k])}`).join(' · ')}`;
    return `${rects}<text x="${L0 + i * bw + bw / 2}" y="${H - 5}" text-anchor="middle" class="gf-ax">${B.fmtMonth(`${x.ym}-01`).slice(0, 3).toLowerCase()}</text>
      <rect class="gf-hit mb-hit" data-i="${i}" data-tip="${esc(tip)}" x="${L0 + i * bw}" y="${top}" width="${bw}" height="${ch + 14}" fill="transparent" tabindex="0" role="button" aria-label="${esc(tip)}"/>`;
  }).join('');
  const legend = defs.length > 1 ? `<div class="small muted mb-leg">${defs.map(([nm, c]) => `<span><span class="gf-key" style="background:${c}"></span>${nm}</span>`).join('')}</div>` : '';
  const first = `${B.fmtMonth(`${items[last].ym}-01`)} · ${defs.map(([nm], k) => `${nm} ${B.fmtMoney(items[last].vals[k])}`).join(' · ')}`;
  return `<div class="gf-tip mb-tip small">${esc(first)}</div>${legend}<svg viewBox="0 0 ${W} ${H}" width="100%" role="group">${grid}${els}</svg>`;
}
function wireMonthBars(root) {
  root.querySelectorAll('.mb-hit').forEach((h) => {
    const go = () => { const tip = h.closest('.panel').querySelector('.mb-tip'); if (tip) tip.textContent = h.dataset.tip; };
    h.addEventListener('pointerenter', go); h.addEventListener('click', go); h.addEventListener('focus', go);
  });
}

// ---------- Presupuestos mensuales por categoría ----------
function budgetLevel(pct) { return pct > 100 ? 'danger' : pct >= 80 ? 'warn' : 'ok'; }
function budgetRow(r, tag = 'div') {
  const lvl = budgetLevel(r.pct);
  const over = r.left < 0;
  return `<${tag} class="bud-row"${tag === 'button' ? ` type="button" data-bud="${esc(r.category)}"` : ''}>
    <div class="row between"><b>${esc(r.category)}</b><span>${B.fmtMoney(r.spent)} <span class="muted small">de ${B.fmtMoney(r.budget)}</span></span></div>
    <div class="bar bud-${lvl}" role="img" aria-label="Llevas el ${Math.round(r.pct)}% del presupuesto"><div style="width:${Math.min(100, Math.max(r.spent ? 2 : 0, r.pct))}%"></div></div>
    <div class="small muted">${over ? `Te pasaste por <b>${B.fmtMoney(-r.left)}</b>` : `Te quedan <b>${B.fmtMoney(r.left)}</b>`} · ${Math.round(r.pct)}%</div>
  </${tag}>`;
}

function viewBudgets() {
  const d = data();
  const ym = L.monthOf(today());
  const rows = L.budgetStatus(d, ym);
  const free = sortedCats(d.categories).filter((c) => !d.budgets?.[c]);
  const totalB = rows.reduce((s, r) => s + r.budget, 0), totalS = rows.reduce((s, r) => s + r.spent, 0);
  return {
    html: `${topbar('Presupuestos')}
      <p class="muted">Ponle un tope mensual a una categoría. Se reinicia cada mes y se cuenta lo que gastas en ${esc(B.fmtMonth(`${ym}-01`))}.</p>
      ${rows.length ? `<div class="panel"><div class="small muted">Presupuestado este mes</div><div class="big-num">${B.fmtMoney(totalB)}</div>
        <div class="small muted">Llevas ${B.fmtMoney(totalS)} en esas categorías${totalS > totalB ? '' : ` · te quedan ${B.fmtMoney(totalB - totalS)}`}</div></div>
        <div class="panel tight bud-list">${rows.map((r) => budgetRow(r, 'button')).join('')}</div>` : ''}
      ${free.length ? `<h2>${rows.length ? 'Agregar otro' : 'Elige una categoría'}</h2>
        <div class="panel tight">${free.map((c) => `<button type="button" class="list-item bud-add" data-bud="${esc(c)}"><span class="grow">${esc(c)}</span><span class="muted small">Sin tope</span><span class="chev">${icon('chevR')}</span></button>`).join('')}</div>` : ''}`,
    mount(root) {
      root.querySelectorAll('[data-bud]').forEach((b) => b.addEventListener('click', async () => {
        const cat = b.dataset.bud;
        const cur = S.state.budgets?.[cat] || 0;
        const v = await promptModal({
          title: `Presupuesto mensual de ${cat}`, value: cur ? centsToText(cur) : '', placeholder: cur ? '0 para quitarlo' : 'Ej. 5000', ok: 'Guardar', mode: 'decimal', max: 12, money: true,
          validate: (x) => (Number.isNaN(B.parseMoney(x)) ? 'Escribe una cantidad válida, por ejemplo 5000 (0 para quitarlo)' : ''),
        });
        if (v === null) return;
        await S.setBudget(cat, B.parseMoney(v));
        toast(B.parseMoney(v) > 0 ? 'Presupuesto guardado' : 'Presupuesto quitado', true);
        render();
      }));
    },
  };
}

// ---------- Crédito disponible y su evolución ----------
function creditBlock(card, d, link = false) {
  const c = B.creditStatus(card, d);
  if (!c) return '';
  const lvl = B.creditLevel(c.pct);
  const over = c.available < 0;
  return `<div class="credit">
    <div class="row between"><span class="small muted">${over ? 'Te pasaste del límite por' : 'Crédito disponible'}</span><b class="credit-av">${B.fmtMoney(Math.abs(c.available))}</b></div>
    <div class="bar credit-${lvl}" role="img" aria-label="Usas el ${Math.round(c.pct)}% de tu límite"><div style="width:${Math.min(100, Math.max(c.used ? 2 : 0, c.pct))}%"></div></div>
    <div class="row between small muted"><span>Usas el <b class="credit-pct">${Math.round(c.pct)}%</b></span><span>Límite ${B.fmtMoney(c.limit)}</span></div>
    ${link ? `<a class="small credit-link" href="#/uso/${card.id}">Ver evolución del uso ${icon('chevR')}</a>` : ''}
  </div>`;
}

let uk = { card: 'all', kind: '6m' };
function viewCreditUsage(cardId) {
  const d = data();
  const t = today();
  const cards = d.cards.filter((c) => c.limit);
  if (cardId && cards.some((c) => c.id === cardId)) uk.card = cardId;
  if (uk.card !== 'all' && !cards.some((c) => c.id === uk.card)) uk.card = 'all';
  if (!cards.length) {
    return { html: `${topbar('Uso del crédito')}<div class="panel empty"><div class="ic-big">${icon('card')}</div><p>Ponle el límite de crédito a una de tus tarjetas (en Editar tarjeta) para ver cuánto lo usas.</p></div>` };
  }
  const sel = uk.card === 'all' ? cards : cards.filter((c) => c.id === uk.card);
  const firstDate = d.expenses.concat(d.msi).filter((x) => sel.some((c) => c.id === x.cardId)).reduce((m, x) => (!m || x.date < m ? x.date : m), '');
  const full = B.creditSeries(sel, d, BL.balanceFrom(uk.kind, t, firstDate), t);
  const step = Math.ceil(full.length / 140);
  const pts = full.filter((_, i) => i % step === (full.length - 1) % step);
  const maxPct = Math.max(...pts.map((x) => x.pct));
  const ax = BL.niceRange(0, Math.max(maxPct, 10) * 100, 4);
  const W = 340, H = 210, L0 = 44, R0 = 8, top = 8, ch = H - top - 24, cw = W - L0 - R0;
  const xOf = (i) => L0 + (pts.length === 1 ? cw : (i / (pts.length - 1)) * cw);
  const yOf = (v) => top + ch - ((v - ax.lo) / (ax.hi - ax.lo)) * ch;
  const line = pts.map((x, i) => `${i ? 'L' : 'M'}${xOf(i).toFixed(1)} ${yOf(x.pct * 100).toFixed(1)}`).join('');
  const area = `${line}L${xOf(pts.length - 1).toFixed(1)} ${top + ch}L${L0} ${top + ch}Z`;
  const grid = ax.marks.map((v) => `<line x1="${L0}" x2="${W - R0}" y1="${yOf(v).toFixed(1)}" y2="${yOf(v).toFixed(1)}" class="gf-grid${v === ax.lo ? ' base' : ''}"/><text x="${L0 - 5}" y="${(yOf(v) + 3).toFixed(1)}" text-anchor="end" class="gf-ax">${Math.round(v / 100)}%</text>`).join('');
  const ref = ax.hi >= 3000 ? `<line x1="${L0}" x2="${W - R0}" y1="${yOf(3000).toFixed(1)}" y2="${yOf(3000).toFixed(1)}" class="cu-ref"/><text x="${W - R0}" y="${(yOf(3000) - 4).toFixed(1)}" text-anchor="end" class="gf-ax">30% recomendado</text>` : '';
  const nx = 4;
  const xl = Array.from({ length: nx + 1 }, (_, k) => {
    const i = Math.round((k / nx) * (pts.length - 1));
    const [y, m, dd] = pts[i].date.split('-');
    const txt = uk.kind === '1y' || uk.kind === 'todo' ? `${MES3[Number(m) - 1].toLowerCase()} ${y.slice(2)}` : `${Number(dd)} ${MES3[Number(m) - 1].toLowerCase()}`;
    return `<text x="${xOf(i).toFixed(1)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === nx ? 'end' : 'middle'}" class="gf-ax">${txt}</text>`;
  }).join('');
  return {
    html: `${topbar('Uso del crédito')}
      <div class="gf-periods" role="group" aria-label="Tarjeta">${cards.length > 1 ? `<button type="button" class="choice" data-uc="all" aria-pressed="${uk.card === 'all'}">Todas</button>` : ''}${cards.map((c) => `<button type="button" class="choice" data-uc="${c.id}" aria-pressed="${uk.card === c.id}">${esc(c.name)}</button>`).join('')}</div>
      <div class="gf-periods" role="group" aria-label="Periodo">${BL.BAL_PERIODS.map(([k, v]) => `<button type="button" class="choice" data-uk="${k}" aria-pressed="${uk.kind === k}">${v}</button>`).join('')}</div>
      <div class="panel bt-panel">
        <div class="small muted bt-when">HOY</div>
        <div class="big-num bt-amt"></div>
        <div class="bt-head"><span class="small muted bt-vs cu-sub"></span></div>
        <svg class="bt-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Porcentaje del límite de crédito usado en el tiempo">
          <defs><linearGradient id="cug" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--s2)" stop-opacity=".35"/><stop offset="1" stop-color="var(--s2)" stop-opacity="0"/></linearGradient></defs>
          ${grid}${ref}${xl}
          <path d="${area}" fill="url(#cug)"/>
          <path d="${line}" fill="none" stroke="var(--s2)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
          <line class="bt-cross" y1="${top}" y2="${top + ch}" x1="0" x2="0" style="display:none"/>
          <circle class="bt-dot" r="5" fill="var(--s2)" stroke="var(--surface)" stroke-width="2" cx="0" cy="0" style="display:none"/>
        </svg>
        <p class="small muted" style="margin:.4rem 0 0">Toca la gráfica y desliza el dedo para ver el uso de cada día. Se calcula con el límite actual de la tarjeta. Cada compra a meses ocupa el límite completo hasta que la vas pagando.</p>
      </div>`,
    mount(root) {
      root.querySelectorAll('[data-uc]').forEach((b) => b.addEventListener('click', () => { uk.card = b.dataset.uc; render(); }));
      root.querySelectorAll('[data-uk]').forEach((b) => b.addEventListener('click', () => { uk.kind = b.dataset.uk; render(); }));
      const amt = root.querySelector('.bt-amt'), when = root.querySelector('.bt-when'), sub = root.querySelector('.cu-sub');
      const svg = root.querySelector('.bt-svg'), cross = root.querySelector('.bt-cross'), dot = root.querySelector('.bt-dot');
      const show = (i, live) => {
        const p = pts[i];
        amt.textContent = `${Math.round(p.pct)}%`;
        when.textContent = live ? dayHead(p.date) : 'HOY';
        sub.textContent = `Usado ${B.fmtMoney(p.used)} de ${B.fmtMoney(p.limit)}`;
        if (live) {
          const x = xOf(i);
          cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.style.display = '';
          dot.setAttribute('cx', x); dot.setAttribute('cy', yOf(p.pct * 100)); dot.style.display = '';
        } else { cross.style.display = 'none'; dot.style.display = 'none'; }
      };
      show(pts.length - 1, false);
      const at = (e) => {
        const r = svg.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * W;
        const i = Math.round(((x - L0) / cw) * (pts.length - 1));
        show(Math.max(0, Math.min(pts.length - 1, i)), true);
      };
      svg.addEventListener('pointerdown', (e) => { svg.setPointerCapture?.(e.pointerId); at(e); });
      svg.addEventListener('pointermove', at);
      const end = () => show(pts.length - 1, false);
      svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end); svg.addEventListener('pointerleave', end);
    },
  };
}

// ---------- Evolución del saldo total ----------
let bk = '90d';
function viewBalanceTrend() {
  const d = data();
  const t = today();
  const firstDate = L.movements(d).reduce((m, x) => (!m || x.date < m ? x.date : m), '');
  const full = BL.balanceSeries(d, BL.balanceFrom(bk, t, firstDate), t);
  const step = Math.ceil(full.length / 140);
  const pts = full.filter((_, i) => i % step === (full.length - 1) % step);
  const vals = pts.map((x) => x.balance);
  const ax = BL.niceRange(Math.min(...vals), Math.max(...vals));
  const W = 340, H = 210, L0 = 44, R0 = 8, top = 8, ch = H - top - 24, cw = W - L0 - R0;
  const xOf = (i) => L0 + (pts.length === 1 ? cw : (i / (pts.length - 1)) * cw);
  const yOf = (v) => top + ch - ((v - ax.lo) / (ax.hi - ax.lo)) * ch;
  const line = pts.map((x, i) => `${i ? 'L' : 'M'}${xOf(i).toFixed(1)} ${yOf(x.balance).toFixed(1)}`).join('');
  const area = `${line}L${xOf(pts.length - 1).toFixed(1)} ${top + ch}L${L0} ${top + ch}Z`;
  const grid = ax.marks.map((v) => `<line x1="${L0}" x2="${W - R0}" y1="${yOf(v).toFixed(1)}" y2="${yOf(v).toFixed(1)}" class="gf-grid${v === ax.lo ? ' base' : ''}"/><text x="${L0 - 5}" y="${(yOf(v) + 3).toFixed(1)}" text-anchor="end" class="gf-ax">${U.shortMoney(v / 100)}</text>`).join('');
  const nx = 4;
  const xl = Array.from({ length: nx + 1 }, (_, k) => {
    const i = Math.round((k / nx) * (pts.length - 1));
    const [y, m, dd] = pts[i].date.split('-');
    const txt = bk === '1y' || bk === 'todo' ? `${MES3[Number(m) - 1].toLowerCase()} ${y.slice(2)}` : `${Number(dd)} ${MES3[Number(m) - 1].toLowerCase()}`;
    return `<text x="${xOf(i).toFixed(1)}" y="${H - 6}" text-anchor="${k === 0 ? 'start' : k === nx ? 'end' : 'middle'}" class="gf-ax">${txt}</text>`;
  }).join('');
  const first = pts[0].balance, lastP = pts[pts.length - 1];
  return {
    html: `${topbar('Evolución del saldo')}
      <div class="gf-periods" role="group" aria-label="Periodo">${BL.BAL_PERIODS.map(([k, v]) => `<button type="button" class="choice" data-bk="${k}" aria-pressed="${bk === k}">${v}</button>`).join('')}</div>
      <div class="panel bt-panel">
        <div class="small muted bt-when">HOY</div>
        <div class="big-num bt-amt"></div>
        <div class="bt-head"><span class="bt-chip"></span><span class="small muted bt-vs">vs. inicio</span></div>
        <svg class="bt-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Saldo total en el tiempo">
          <defs><linearGradient id="btg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="var(--s1)" stop-opacity=".35"/><stop offset="1" stop-color="var(--s1)" stop-opacity="0"/></linearGradient></defs>
          ${grid}${xl}
          <path d="${area}" fill="url(#btg)"/>
          <path d="${line}" fill="none" stroke="var(--s1)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
          <line class="bt-cross" y1="${top}" y2="${top + ch}" x1="0" x2="0" style="display:none"/>
          <circle class="bt-dot" r="5" fill="var(--s1)" stroke="var(--surface)" stroke-width="2" cx="0" cy="0" style="display:none"/>
        </svg>
        <p class="small muted" style="margin:.4rem 0 0">Toca la gráfica y desliza el dedo para ver el saldo de cada día. Suma tus cuentas activas; las compras con tarjeta de crédito bajan el saldo hasta que las pagas.</p>
      </div>`,
    mount(root) {
      root.querySelectorAll('[data-bk]').forEach((b) => b.addEventListener('click', () => { bk = b.dataset.bk; render(); }));
      const amt = root.querySelector('.bt-amt'), when = root.querySelector('.bt-when'), chip = root.querySelector('.bt-chip');
      const svg = root.querySelector('.bt-svg'), cross = root.querySelector('.bt-cross'), dot = root.querySelector('.bt-dot');
      const show = (i, live) => {
        const p = pts[i];
        amt.textContent = B.fmtMoney(p.balance);
        when.textContent = live ? dayHead(p.date) : 'HOY';
        const diff = p.balance - first;
        const pc = first !== 0 ? ` (${diff >= 0 ? '+' : '−'}${Math.abs(Math.round((diff / Math.abs(first)) * 100))}%)` : '';
        chip.className = `bt-chip ${diff >= 0 ? 'up' : 'down'}`;
        chip.textContent = `${diff >= 0 ? '▲' : '▼'} ${B.fmtMoney(Math.abs(diff))}${pc}`;
        if (live) {
          const x = xOf(i);
          cross.setAttribute('x1', x); cross.setAttribute('x2', x); cross.style.display = '';
          dot.setAttribute('cx', x); dot.setAttribute('cy', yOf(p.balance)); dot.style.display = '';
        } else { cross.style.display = 'none'; dot.style.display = 'none'; }
      };
      show(pts.length - 1, false);
      const at = (e) => {
        const r = svg.getBoundingClientRect();
        const x = ((e.clientX - r.left) / r.width) * W;
        const i = Math.round(((x - L0) / cw) * (pts.length - 1));
        show(Math.max(0, Math.min(pts.length - 1, i)), true);
      };
      svg.addEventListener('pointerdown', (e) => { svg.setPointerCapture?.(e.pointerId); at(e); });
      svg.addEventListener('pointermove', (e) => { at(e); });
      const end = () => show(pts.length - 1, false);
      svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end); svg.addEventListener('pointerleave', end);
    },
  };
}

// ---------- Gráfica de gastos por categoría o etiqueta ----------
let gf = { by: 'category', kind: '12w', sel: null, bar: null };

const slotColor = (it) => (it.other ? 'var(--s-o)' : `var(--s${it.slot + 1})`);
function arcPath(cx, cy, R, r, a0, a1) {
  const pt = (rad, a) => [cx + rad * Math.sin(a), cy - rad * Math.cos(a)];
  const big = a1 - a0 > Math.PI ? 1 : 0;
  const [x0, y0] = pt(R, a0), [x1, y1] = pt(R, a1), [x2, y2] = pt(r, a1), [x3, y3] = pt(r, a0);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${R} ${R} 0 ${big} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}L${x2.toFixed(2)} ${y2.toFixed(2)}A${r} ${r} 0 ${big} 0 ${x3.toFixed(2)} ${y3.toFixed(2)}Z`;
}

function viewSpendingChart() {
  const d = data();
  const t = today();
  const movs = L.movements(d);
  const first = movs.reduce((m, x) => (!m || x.date < m ? x.date : m), '') || t;
  const win = U.periodWindow(gf.kind, t, first);
  const order = U.colorOrder(movs, gf.by);
  const bd = U.breakdown(movs, { from: win.from, to: win.to, by: gf.by }, order);
  if (gf.sel && !bd.items.some((i) => i.key === gf.sel && !i.other)) gf.sel = null;
  const selItem = bd.items.find((i) => i.key === gf.sel);
  const bars = U.fillBars(movs, win, { by: gf.by, key: gf.sel });
  if (gf.bar === null || gf.bar >= bars.length) gf.bar = bars.length - 1;
  const pct = (v) => `${Math.round((v / (bd.total || 1)) * 100)}%`;
  const kindName = U.PERIODS.find(([k]) => k === gf.kind)[1];
  const periodTitle = { '7d': 'Últimos 7 días', '30d': 'Últimos 30 días', mes: 'Este mes', '12w': 'Últimas 12 semanas', '6m': 'Últimos 6 meses', '1y': 'Último año', todo: 'Todo el historial' }[gf.kind];

  // Dona
  const CX = 120, R = 112, r = 72;
  let slices = '';
  if (bd.total > 0) {
    if (bd.items.length === 1) {
      const it = bd.items[0];
      slices = `<circle class="gf-seg" data-key="${esc(it.key)}" cx="${CX}" cy="${CX}" r="${(R + r) / 2}" fill="none" stroke="${slotColor(it)}" stroke-width="${R - r}" ${it.other ? '' : 'tabindex="0" role="button"'} aria-label="${esc(it.key)}: ${B.fmtMoney(it.total)}"/>`;
    } else {
      let a = 0;
      slices = bd.items.map((it) => {
        const a1 = a + (it.total / bd.total) * Math.PI * 2;
        const dim = gf.sel && gf.sel !== it.key ? ' dim' : '';
        const path = `<path class="gf-seg${dim}" data-key="${esc(it.key)}" d="${arcPath(CX, CX, R, r, a, a1)}" fill="${slotColor(it)}" stroke="var(--surface)" stroke-width="2" ${it.other ? '' : 'tabindex="0" role="button"'} aria-label="${esc(it.key)}: ${B.fmtMoney(it.total)}, ${pct(it.total)}"/>`;
        a = a1;
        return path;
      }).join('');
    }
  }
  const cTitle = selItem ? selItem.key : 'Todo';
  const cAmt = selItem ? selItem.total : bd.total;
  const donut = bd.total > 0 ? `<svg class="gf-donut" viewBox="0 0 240 240" role="img" aria-label="Gasto por ${gf.by === 'label' ? 'etiqueta' : 'categoría'}">${slices}
      <text x="${CX}" y="${CX - 8}" text-anchor="middle" class="gf-ct">${esc(cTitle.length > 18 ? `${cTitle.slice(0, 17)}…` : cTitle)}</text>
      <text x="${CX}" y="${CX + 18}" text-anchor="middle" class="gf-cv">${B.fmtMoney(cAmt)}</text>
      ${selItem ? `<text x="${CX}" y="${CX + 38}" text-anchor="middle" class="gf-ct">${pct(selItem.total)}</text>` : ''}</svg>` : '';

  const legend = bd.items.map((it) => `<${it.other ? 'div' : 'button type="button"'} class="gf-row${gf.sel === it.key ? ' on' : ''}" ${it.other ? '' : `data-key="${esc(it.key)}" aria-pressed="${gf.sel === it.key}"`}>
      <i style="background:${slotColor(it)}"></i><span class="gf-name">${esc(it.key)}</span><span class="gf-val"><b>${B.fmtMoney(it.total)}</b><span class="muted small"> ${pct(it.total)}</span></span></${it.other ? 'div' : 'button'}>`).join('');

  // Barras en el tiempo
  const axis = U.niceAxis(Math.max(0, ...bars.map((b) => b.total)));
  const W = 340, H = 150, L0 = 34, top = 6, ch = H - top - 26;
  const bw = (W - L0) / bars.length;
  const barW = Math.min(22, Math.max(3, bw * 0.62));
  const barColor = selItem ? slotColor(selItem) : 'var(--primary)';
  const yOf = (v) => top + ch - (v / axis.top) * ch;
  const grid = axis.marks.map((v) => `<line x1="${L0}" x2="${W}" y1="${yOf(v)}" y2="${yOf(v)}" class="gf-grid${v === 0 ? ' base' : ''}"/><text x="${L0 - 5}" y="${yOf(v) + 3}" text-anchor="end" class="gf-ax">${U.shortMoney(v / 100)}</text>`).join('');
  const step = Math.ceil(bars.length / 6);
  const label = (b) => (win.bucket === 'month' ? MES3[Number(b.from.slice(5, 7)) - 1].toLowerCase() : `${Number(b.from.slice(8))}/${Number(b.from.slice(5, 7))}`);
  const barEls = bars.map((b, i) => {
    const h = Math.max(b.total > 0 ? 2 : 0, ch - (yOf(b.total) - top));
    const x = L0 + i * bw + (bw - barW) / 2;
    const rr = Math.min(4, barW / 2, h);
    const path = h > 0 ? `<path class="gf-bar${i === gf.bar ? ' on' : ''}" data-i="${i}" d="M${x} ${top + ch}V${top + ch - h + rr}Q${x} ${top + ch - h} ${x + rr} ${top + ch - h}H${x + barW - rr}Q${x + barW} ${top + ch - h} ${x + barW} ${top + ch - h + rr}V${top + ch}Z" fill="${barColor}"/>` : '';
    const lab = i % step === 0 ? `<text x="${L0 + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle" class="gf-ax">${label(b)}</text>` : '';
    return `${path}${lab}<rect class="gf-hit" data-i="${i}" x="${L0 + i * bw}" y="${top}" width="${bw}" height="${ch}" fill="transparent" tabindex="0" role="button" aria-label="${esc(rangeText(b))}: ${B.fmtMoney(b.total)}"/>`;
  }).join('');
  function rangeText(b) { return b.from === b.to ? dayHead(b.from) : `${dayHead(b.from)} – ${dayHead(b.to)}`; }
  const chart = `<div class="panel gf-chart"><div class="gf-tip" id="gf-tip"></div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" role="group" aria-label="Gasto en el tiempo">${grid}${barEls}</svg>
      <div class="small muted"><span class="gf-key" style="background:${barColor}"></span>${selItem ? esc(selItem.key) : 'Gastos'}</div></div>`;

  const noKey = !selItem || selItem.key === U.NONE_CAT || selItem.key === U.NONE_LABEL;
  const recCount = selItem ? selItem.count : bd.count;
  const q = { type: 'expense', from: win.from, to: win.to, ...(selItem && !noKey ? { [gf.by === 'label' ? 'label' : 'cat']: selItem.key } : {}) };
  const recBtn = recCount && (!selItem || !noKey) ? `<a class="btn secondary" href="#/movimientos?${new URLSearchParams(q)}">Ver ${recCount} movimiento${recCount === 1 ? '' : 's'}</a>` : '';

  return {
    html: `${topbar('Gráfica de gastos')}
      <div class="segmented3 two">${[['category', 'Categorías'], ['label', 'Etiquetas']].map(([k, v]) => `<button class="choice" data-by="${k}" aria-pressed="${gf.by === k}">${v}</button>`).join('')}</div>
      <div class="gf-periods" role="group" aria-label="Periodo">${U.PERIODS.map(([k, v]) => `<button type="button" class="choice" data-kind="${k}" aria-pressed="${gf.kind === k}">${v}</button>`).join('')}</div>
      <div class="gf-title"><b>${periodTitle.toUpperCase()}</b><span class="muted small">${dayHead(win.from)} – ${dayHead(win.to)}</span></div>
      ${bd.total > 0 ? `<div class="panel gf-donut-wrap">${donut}</div>
        <div class="panel tight gf-legend">${legend}</div>
        ${chart}
        ${recBtn}
        <p class="small muted center" style="margin-top:1rem">Solo gastos. Las compras a meses sin intereses cuentan completas el día de la compra. Los pagos de tarjeta y las transferencias no cuentan.</p>`
        : `<div class="panel empty"><div class="ic-big">${icon('chart')}</div><p>No hay gastos en este periodo (${esc(kindName.toLowerCase())}).</p></div>`}`,
    mount(root) {
      root.querySelectorAll('[data-by]').forEach((b) => b.addEventListener('click', () => { gf.by = b.dataset.by; gf.sel = null; gf.bar = null; render(); }));
      root.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { gf.kind = b.dataset.kind; gf.bar = null; render(); }));
      root.querySelectorAll('[data-key]').forEach((el) => {
        const pick = () => { gf.sel = gf.sel === el.dataset.key ? null : el.dataset.key; render(); };
        el.addEventListener('click', pick);
        el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      });
      const tip = root.querySelector('#gf-tip');
      const show = (i) => {
        gf.bar = i;
        root.querySelectorAll('.gf-bar').forEach((p) => p.classList.toggle('on', Number(p.dataset.i) === i));
        if (!tip) return;
        tip.innerHTML = '';
        const v = document.createElement('b'); v.textContent = B.fmtMoney(bars[i].total);
        const r2 = document.createElement('span'); r2.className = 'muted small'; r2.textContent = ` · ${rangeText(bars[i])}`;
        tip.append(v, r2);
      };
      if (tip) show(gf.bar);
      root.querySelectorAll('.gf-hit').forEach((h) => {
        const go = () => show(Number(h.dataset.i));
        h.addEventListener('pointerenter', go); h.addEventListener('click', go); h.addEventListener('focus', go);
      });
    },
  };
}

let reorderMode = false;
function viewAccounts() {
  const d = data();
  const t = today();
  const active = d.accounts.filter((a) => !a.archived);
  if (active.length < 2) reorderMode = false;
  const accs = active.map((a, idx) => {
    const bal = L.accountBalance(a, d);
    const extra = a.type === 'yield' ? ` · rendimientos ${B.fmtMoney(L.yieldTotal(a, d))}` : '';
    if (reorderMode) {
      return `<div class="panel"><div class="row">
        ${badgeFor(a)}
        <div class="grow"><b style="font-size:1.1rem">${esc(a.name)}</b><div class="small muted">${L.ACCOUNT_TYPES[a.type] || ''}</div></div>
        <button type="button" class="icon-btn mv up" data-mv="-1" data-id="${a.id}" ${idx === 0 ? 'disabled' : ''} aria-label="Subir ${esc(a.name)}">${icon('chevD')}</button>
        <button type="button" class="icon-btn mv" data-mv="1" data-id="${a.id}" ${idx === active.length - 1 ? 'disabled' : ''} aria-label="Bajar ${esc(a.name)}">${icon('chevD')}</button>
      </div></div>`;
    }
    return `<a class="panel" href="#/cuenta/${a.id}"><div class="row">
      ${badgeFor(a)}
      <div class="grow">
        <div class="row between"><b style="font-size:1.15rem">${esc(a.name)}</b><b class="nowrap ${bal < 0 ? 'neg-text' : ''}">${B.fmtMoney(bal)}</b></div>
        <div class="small muted">${L.ACCOUNT_TYPES[a.type] || ''}${extra}</div>
      </div></div></a>`;
  }).join('');

  const archivedAccs = d.accounts.filter((a) => a.archived).map((a) =>
    `<a class="list-item" href="#/cuenta/${a.id}">${badgeFor(a, false, true)}
      <div class="grow"><b>${esc(a.name)}</b><div class="small muted">${L.ACCOUNT_TYPES[a.type] || ''}</div></div>
      <span class="chev">${icon('chevR')}</span></a>`).join('');

  const cards = d.cards.map((card) => {
    const { last, open, overdue } = B.cardSummary(card, d, t);
    let lastLine = '';
    if (last.status === 'por-pagar' || last.status === 'vencido') {
      lastLine = `<div class="row between" style="margin-top:.5rem"><span>Pagar <b>${B.fmtMoney(last.remaining)}</b> antes del ${B.fmtDate(last.due)}</span>${statusBadge(last)}</div>`;
    } else if (last.status === 'pagado') {
      lastLine = `<div class="row between" style="margin-top:.5rem"><span class="muted">Corte del ${B.fmtDate(last.cutoff)}</span>${statusBadge(last)}</div>`;
    }
    return `<a class="panel" href="#/tarjeta/${card.id}">
      <div class="row">
        ${badgeFor(card, true)}
        <div class="grow">
          <div class="row between"><b style="font-size:1.15rem">${esc(card.name)}</b>${card.last4 ? `<span class="muted">•••• ${esc(card.last4)}</span>` : ''}</div>
          <div class="small muted">Tarjeta de crédito</div>
          ${creditBlock(card, d)}
          ${overdue.length ? `<div class="badge danger" style="margin-top:.4rem">Tienes ${overdue.length} pago(s) vencido(s)</div>` : ''}
          ${lastLine}
          <div class="small muted" style="margin-top:.35rem">Periodo actual: llevas ${B.fmtMoney(open.total)} · corta ${B.fmtRelative(open.daysToCutoff)}</div>
        </div>
      </div>
    </a>`;
  }).join('');

  return {
    tab: 'cuentas',
    html: `${topbar('Cuentas', { backBtn: false })}
      ${accs || cards ? '' : `<div class="panel empty"><div class="ic-big">${icon('wallet')}</div><p>Todavía no tienes cuentas.</p></div>`}
      ${accs ? `<div class="panel" style="background:transparent;box-shadow:none;padding:0 .2rem"><span class="small muted">${reorderMode ? 'Usa las flechas para cambiar el orden' : 'Saldo total'}</span>${reorderMode ? '' : `<div class="balance-total">${B.fmtMoney(L.totalBalance(d))}</div>`}</div>${accs}` : ''}
      ${active.length > 1 ? `<button type="button" class="btn ${reorderMode ? '' : 'ghost'}" id="reorder">${reorderMode ? 'Listo' : 'Ordenar cuentas'}</button>` : ''}
      ${cards ? `<h2>Tarjetas de crédito</h2>${cards}` : ''}
      ${archivedAccs ? `<h2>Archivadas</h2><div class="panel tight">${archivedAccs}</div>` : ''}
      <div class="section-actions">
        <a class="btn secondary" href="#/cuenta-nueva">${icon('plus')} Nueva cuenta</a>
        <a class="btn secondary" href="#/tarjeta-nueva">${icon('card')} Nueva tarjeta de crédito</a>
        ${d.cards.length ? `<a class="btn ghost" href="#/msi">${icon('calendar')} Compras a meses sin intereses</a>` : ''}
      </div>`,
    mount(root) {
      root.querySelector('#reorder')?.addEventListener('click', () => { reorderMode = !reorderMode; render(); });
      root.querySelectorAll('[data-mv]').forEach((b) => b.addEventListener('click', async () => {
        await S.moveAccount(b.dataset.id, Number(b.dataset.mv));
        render();
      }));
    },
  };
}

function viewAccountForm(id) {
  const existing = id ? S.getAccount(id) : null;
  if (id && !existing) return notFound();
  const st = {
    type: existing?.type || 'debit',
    color: existing?.color || COLORS[(S.state.accounts.length + S.state.cards.length) % COLORS.length],
    archived: !!existing?.archived,
    icon: existing?.icon || '',
  };
  const typeChips = Object.entries(L.ACCOUNT_TYPES).map(([k, v]) =>
    `<button type="button" class="choice" data-type="${k}" aria-pressed="${k === st.type}">${v}</button>`).join('');
  return {
    html: `${topbar(existing ? 'Editar cuenta' : 'Nueva cuenta')}
      <form id="f" novalidate>
        <label class="field" id="f-name"><span class="label">Nombre</span>
          <input type="text" name="name" maxlength="24" value="${esc(existing?.name || '')}" placeholder="Ej. Efectivo, Nómina, Vales" autocomplete="off">
          <div class="err">Escribe un nombre</div>
        </label>
        <div class="field"><span class="label">Tipo de cuenta</span><div class="choices">${typeChips}</div>
          <div class="hint" id="type-hint"></div></div>
        ${iconPickerHtml(st.icon || DEF_ICON[st.type])}
        <div class="field"><span class="label">Color</span>
          <div class="swatches">${COLORS.map((c) => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" aria-pressed="${c === st.color}" aria-label="Color"></button>`).join('')}${customSwatch(st.color)}</div>
        </div>
        <label class="field" id="f-open"><span class="label">Saldo con el que empieza</span>
          <div class="money-input"><span>$</span><input type="text" inputmode="decimal" name="opening" placeholder="0.00" value="${esc(existing ? centsToText(existing.opening || 0) : '')}" autocomplete="off"></div>
          <div class="hint">Si no lo sabes, déjalo en 0. Después puedes usar “Ajustar saldo” para que coincida con tu banco.</div>
          <div class="err">Escribe una cantidad válida, por ejemplo 1500 o 1500.50</div>
        </label>
        ${existing ? `<div class="field switch-row"><span class="label">Archivar cuenta</span>
          <button type="button" class="switch" id="arch" role="switch" aria-checked="${st.archived}" aria-label="Archivar cuenta"></button></div>` : ''}
        <div class="section-actions">
          <button class="btn" type="submit">Guardar cuenta</button>
          ${existing ? '<button class="btn danger" type="button" id="del">Borrar cuenta</button>' : ''}
        </div>
      </form>`,
    mount(root) {
      const f = root.querySelector('#f');
      const hints = {
        cash: 'Billetes y monedas que traes contigo.',
        debit: 'Cuenta de banco con tarjeta de débito o transferencias.',
        vouchers: 'Tarjeta de vales de despensa.',
        yield: 'Cuenta que va generando rendimientos (por ejemplo cajitas). Sus rendimientos se anotan desde “Ajustar saldo”.',
      };
      const showHint = () => { root.querySelector('#type-hint').textContent = hints[st.type] || ''; };
      showHint();
      bindIconPicker(root, (n) => { st.icon = n; });
      root.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
        st.type = b.dataset.type;
        if (!st.icon) root.querySelectorAll('[data-icon]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.icon === DEF_ICON[st.type])));
        root.querySelectorAll('[data-type]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        showHint();
      }));
      bindColors(root, st);
      root.querySelector('#arch')?.addEventListener('click', (e) => {
        st.archived = !st.archived;
        e.currentTarget.setAttribute('aria-checked', String(st.archived));
      });
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = f.name.value.trim();
        const raw = f.opening.value.trim();
        const opening = raw === '' ? 0 : B.parseMoney(raw);
        let ok = true;
        if (!name) { root.querySelector('#f-name').classList.add('error'); ok = false; }
        if (Number.isNaN(opening)) { root.querySelector('#f-open').classList.add('error'); ok = false; }
        if (!ok) return;
        await S.saveAccount({ ...(existing ? { id: existing.id } : {}), name, type: st.type, color: st.color, opening, archived: st.archived, icon: st.icon || undefined });
        toast('Cuenta guardada', true);
        back();
      });
      root.querySelector('#del')?.addEventListener('click', async () => {
        const n = S.state.txs.filter((t) => t.accountId === existing.id || t.toAccountId === existing.id).length;
        if (await confirmModal({ title: `¿Borrar ${existing.name}?`, text: `También se borran sus ${n} movimiento(s), incluidas las transferencias que la tocan. No se puede deshacer.`, ok: 'Sí, borrar todo', danger: true })) {
          await S.deleteAccount(existing.id);
          toast('Cuenta borrada');
          if (navStack.length >= 3 && navStack[navStack.length - 3] === '#/cuentas') back(2);
          else location.replace('#/cuentas');
        }
      });
    },
  };
}

let accLimit = 80;

function viewAccount(id) {
  const acc = S.getAccount(id);
  if (!acc) return notFound();
  const d = data();
  const bal = L.accountBalance(acc, d);
  const list = L.accountMovements(d, id);
  const shown = list.slice(0, accLimit);
  const gained = acc.type === 'yield' ? L.yieldTotal(acc, d) : null;
  return {
    html: `${topbar(acc.name, { right: `<a class="icon-btn" href="#/cuenta/${id}/editar" aria-label="Editar cuenta">${icon('pencil')}</a>` })}
      <div class="acc-sticky"><div class="panel" style="margin:0">
        <div class="row">${badgeFor(acc, false, true)}<span class="muted grow">${L.ACCOUNT_TYPES[acc.type] || ''}</span>${acc.archived ? '<span class="badge">Archivada</span>' : ''}<button type="button" class="icon-btn sm" id="adjust" aria-label="Ajustar saldo">${icon('adjust')}</button></div>
        <div class="balance-total ${bal < 0 ? 'neg-text' : ''}">${B.fmtMoney(bal)}</div>
        ${gained !== null ? `<p class="small muted" style="margin:0">Rendimientos ganados: <b>${B.fmtMoney(gained)}</b></p>` : ''}
      </div></div>
      ${acc.archived ? '' : `<a class="fab-add" href="#/mov-nuevo?acc=${id}" aria-label="Nuevo movimiento">${icon('plus')}</a>`}
      <h2>Movimientos</h2>
      ${list.length ? movGroups(shown, id) : '<div class="panel empty"><p>Esta cuenta todavía no tiene movimientos.</p></div>'}
      ${list.length > accLimit ? `<button class="btn secondary" id="more" style="margin-top:1rem">Ver más (${list.length - accLimit} restantes)</button>` : ''}`,
    mount(root) {
      const tb = root.querySelector('.topbar'), card = root.querySelector('.acc-sticky');
      if (tb && card) card.style.top = `${parseFloat(getComputedStyle(tb).top) + tb.offsetHeight}px`;
      root.querySelector('#more')?.addEventListener('click', () => { accLimit += 100; render(); });
      root.querySelector('#adjust').addEventListener('click', async () => {
        const v = await promptModal({
          title: '¿Cuánto dice tu banco que tienes?', value: centsToText(bal), ok: 'Continuar', max: 14, mode: 'decimal', money: true, placeholder: '0.00',
          validate: (x) => (Number.isNaN(B.parseMoney(x)) ? 'Escribe una cantidad válida, por ejemplo 1500.50' : ''),
        });
        if (v === null) return;
        const real = B.parseMoney(v);
        const diff = real - bal;
        if (diff === 0) { toast('El saldo ya coincide', true); return; }
        const ok = await confirmModal({
          title: '¿Ajustar el saldo?',
          text: `La app dice ${B.fmtMoney(bal)} y tú dices ${B.fmtMoney(real)}. Se guardará un ajuste de ${diff > 0 ? '+' : '−'}${B.fmtMoney(Math.abs(diff))}.`,
          ok: 'Sí, ajustar',
        });
        if (!ok) return;
        let asYield = false;
        if (acc.type === 'yield' && diff > 0) {
          asYield = await confirmModal({
            title: '¿Es rendimiento ganado?',
            text: `Si la diferencia de +${B.fmtMoney(diff)} son intereses que te pagó la cuenta, se anotará como rendimiento y contará en tus reportes. Si solo es una corrección de saldo, anótalo como ajuste.`,
            ok: 'Sí, es rendimiento', cancel: 'No, solo ajuste',
          });
        }
        await S.adjustBalance(id, real, today(), asYield);
        toast(asYield ? 'Rendimiento anotado' : 'Saldo ajustado', true);
        render();
      });
    },
  };
}

// ---------- Formulario de movimiento ----------

function viewMovForm({ id, q }) {
  const d = data();
  const ex = id ? S.getTx(id) : null;
  const dupSrc = !id && q?.get('dup') ? S.getTx(q.get('dup')) : null; // “Duplicar”: formulario nuevo con los datos de otro movimiento
  if (id && !ex) return notFound();
  if (!d.accounts.length) {
    return {
      html: `${topbar('Nuevo movimiento')}<div class="panel empty"><div class="ic-big">${icon('wallet')}</div>
        <p>Primero crea una cuenta.</p><a class="btn" href="#/cuenta-nueva">${icon('plus')} Crear una cuenta</a>
        ${d.cards.length ? `<a class="btn secondary" href="#/gasto-nuevo" style="margin-top:.7rem">Anotar gasto de tarjeta de crédito</a>` : ''}</div>`,
    };
  }
  if (ex?.type === 'adjust') {
    const acc = S.getAccount(ex.accountId);
    return {
      html: `${topbar('Ajuste de saldo')}
        <div class="panel"><p><b>${ex.amount > 0 ? '+' : '−'}${B.fmtMoney(Math.abs(ex.amount))}</b> en ${esc(acc?.name || 'cuenta borrada')}</p>
          <p class="muted">${B.fmtDate(ex.date, { weekday: true, year: true })}</p>
          <p class="small muted">Lo creó “Ajustar saldo” para que el saldo coincidiera con tu banco.</p></div>
        <div class="section-actions"><button class="btn danger" id="del">Quitar este ajuste</button></div>`,
      mount(root) {
        root.querySelector('#del').addEventListener('click', async () => {
          if (await confirmModal({ title: '¿Quitar este ajuste?', text: 'El saldo de la cuenta volverá a cambiar.', ok: 'Sí, quitarlo', danger: true })) {
            back(); await deleteWithUndo('txs', id, S.deleteTx, 'Ajuste quitado');
          }
        });
      },
    };
  }

  const ALL_TYPES = [['expense', 'Gasto'], ['income', 'Ingreso'], ['transfer', 'Transferencia'], ['yield', 'Rendimiento']];
  // “Rendimiento” ya no se ofrece al crear: se registra desde “Ajustar saldo” de la cuenta. Solo aparece al editar uno que ya existe.
  const TYPES = ALL_TYPES.filter(([k]) => k !== 'yield' || (ex || dupSrc)?.type === 'yield');
  const qType = q?.get('type');
  const src = ex || (dupSrc && dupSrc.type !== 'adjust' ? dupSrc : null);
  const st = {
    type: src?.type || (TYPES.some(([k]) => k === qType) ? qType : 'expense'),
    accountId: src?.accountId || q?.get('acc') || (d.accounts.length === 1 ? d.accounts[0].id : ''),
    toAccountId: src?.toAccountId || '',
    amount: src ? centsToText(src.amount) : '',
    category: src?.category || '',
    labels: [...(src?.labels || [])],
    payee: src?.payee || '',
    note: src?.note || '',
    date: src?.date || today(),
    time: src ? src.time || '' : nowTimeStr(),
  };
  const editing = !!ex;

  return {
    html: `${topbar(editing ? 'Editar movimiento' : dupSrc ? 'Duplicar movimiento' : 'Nuevo movimiento')}<div id="mf"></div>`,
    mount(root) {
      const box = root.querySelector('#mf');
      const accChips = (attr, selected, withCards) => `<div class="choices">${d.accounts.filter((a) => !a.archived || a.id === selected).map((a) =>
        `<button type="button" class="choice" data-${attr}="${a.id}" aria-pressed="${a.id === selected}">${badgeFor(a, false, true)}${esc(a.name)}</button>`).join('')}
        ${withCards ? d.cards.map((c) => `<button type="button" class="choice" data-card="${c.id}" aria-pressed="false">${badgeFor(c, true, true)}${esc(c.name)} <span class="small muted">(crédito)</span></button>`).join('') : ''}</div>`;

      const sync = () => {
        const f = box.querySelector('#f');
        if (!f) return;
        st.amount = f.amount.value;
        st.note = f.note.value;
        st.date = f.date.value;
        if (f.time) st.time = f.time.value;
        if (f.payee) st.payee = f.payee.value;
        if (f.category) st.category = f.category.value;
      };

      const draw = () => {
        const t = st.type;
        const spends = t === 'expense' || t === 'income';
        const cats = sortedCats(st.category && !d.categories.includes(st.category) ? [...d.categories, st.category] : d.categories);
        const dateBlock = `<div class="field" id="f-date"><span class="label">¿Cuándo?</span>
            ${whenFieldHtml(st.date, st.time)}
            <div class="err">Elige una fecha</div>
          </div>`;
        const accLabel = t === 'transfer' ? '¿De qué cuenta sale?' : t === 'income' ? '¿A qué cuenta entró?' : t === 'yield' ? '¿En qué cuenta se generó?' : '¿De qué cuenta salió?';
        box.innerHTML = `<form id="f" novalidate>
          <div class="field"><div class="choices">${TYPES.map(([k, v]) => `<button type="button" class="choice" data-mtype="${k}" aria-pressed="${k === t}">${v}</button>`).join('')}</div></div>

          <label class="field" id="f-amount"><span class="label">Monto</span>
            <div class="money-input"><span>$</span><input type="text" inputmode="decimal" name="amount" placeholder="0.00" value="${esc(st.amount)}" autocomplete="off"></div>
            <div class="err">Escribe una cantidad válida, por ejemplo 350 o 350.50</div>
          </label>

          <div class="field" id="f-acc"><span class="label">${accLabel}</span>${accChips('acc', st.accountId, t === 'expense' && !editing)}<div class="err">Elige una cuenta</div></div>
          ${t === 'transfer' ? `<div class="field" id="f-to"><span class="label">¿A qué cuenta entra?</span>${accChips('to', st.toAccountId, false)}
            <div class="hint">Para pagar una tarjeta de crédito, usa el botón “Pagar” en la pantalla de esa tarjeta.</div><div class="err">Elige una cuenta distinta a la de origen</div></div>` : ''}

          ${spends ? `<div class="field" id="f-cat"><span class="label">Categoría</span>${catFieldHtml(cats, st.category)}<div class="err">Elige una categoría</div></div>` : ''}

          ${dateBlock}

          ${spends ? `<label class="field"><span class="label">${t === 'income' ? '¿De quién? ' : '¿Dónde? '}<span class="muted small">(opcional)</span></span>
            <input type="text" name="payee" value="${esc(st.payee)}" placeholder="${t === 'income' ? 'Ej. Empresa, cliente' : 'Ej. Costco, gasolinera'}" autocomplete="off"></label>` : ''}

          <label class="field"><span class="label">Nota <span class="muted small">(opcional)</span></span>
            <input type="text" name="note" value="${esc(st.note)}" placeholder="Ej. Cuencos, regalo" autocomplete="off"></label>

          ${spends ? `<div class="field" id="f-labels"><span class="label">Etiquetas <span class="muted small">(opcional)</span></span>
            <div class="choices"><button type="button" class="choice none" data-label="" aria-pressed="${!st.labels.length}">Sin etiqueta</button>${sortedLabels(d.labels).map((l) => `<button type="button" class="choice" data-label="${esc(l)}" aria-pressed="${st.labels.includes(l)}">${esc(l)}</button>`).join('')}<button type="button" class="choice add" id="label-new">${icon('plus')} Nueva</button></div></div> ` : ''}

          <div class="section-actions">
            <button class="btn" type="submit">Guardar</button>
            ${editing ? '<button class="btn secondary" type="button" id="dup">Duplicar</button><button class="btn danger" type="button" id="del">Borrar</button>' : ''}
          </div>
        </form>`;
        bind();
      };

      const bind = () => {
        const f = box.querySelector('#f');
        const press = (sel, el) => box.querySelectorAll(sel).forEach((b) => b.setAttribute('aria-pressed', String(b === el)));

        box.querySelectorAll('[data-mtype]').forEach((b) => b.addEventListener('click', () => { sync(); st.type = b.dataset.mtype; draw(); }));
        box.querySelectorAll('[data-acc]').forEach((b) => b.addEventListener('click', () => {
          st.accountId = b.dataset.acc; press('[data-acc]', b); box.querySelector('#f-acc').classList.remove('error');
        }));
        box.querySelectorAll('[data-to]').forEach((b) => b.addEventListener('click', () => {
          st.toAccountId = b.dataset.to; press('[data-to]', b); box.querySelector('#f-to').classList.remove('error');
        }));
        // Los gastos con tarjeta de crédito se anotan en su propio formulario (cortes y meses sin intereses)
        box.querySelectorAll('[data-card]').forEach((b) => b.addEventListener('click', () => {
          location.replace(`#/gasto-nuevo?card=${b.dataset.card}`);
        }));
        box.querySelectorAll('[data-label]').forEach((b) => b.addEventListener('click', () => {
          st.labels = b.dataset.label ? [b.dataset.label] : [];
          box.querySelectorAll('[data-label]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.label ? st.labels.includes(x.dataset.label) : !st.labels.length)));
        }));
        box.querySelector('#label-new')?.addEventListener('click', async () => {
          sync();
          const name = await promptModal({ title: 'Nueva etiqueta', ok: 'Crear', validate: (v) => nameError(S.state.labels, v, null, 'etiqueta') });
          if (name === null) return;
          const r = await S.addLabel(name);
          if (r.error) { toast(r.error); return; }
          st.labels = [...st.labels, r.name];
          draw();
        });
        f.category?.addEventListener('change', () => box.querySelector('#f-cat').classList.remove('error'));
        bindWhenField(box);
        bindCatField(box);
        dropdowns(box, [['#f-acc .choices', 'Elige una cuenta'], ['#f-to .choices', 'Elige una cuenta'], ['#f-labels .choices', 'Sin etiqueta', { names: true }]]);
        formatAllMoney(box);
        f.amount.addEventListener('input', () => box.querySelector('#f-amount').classList.remove('error'));
        if (!editing && !st.amount) setTimeout(() => f.amount.focus(), 150);

        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          sync();
          const t = st.type;
          const amount = B.parseMoney(st.amount);
          const err = (sel) => { box.querySelector(sel)?.classList.add('error'); return false; };
          let ok = true;
          if (!(amount > 0)) ok = err('#f-amount');
          if (!st.accountId) ok = err('#f-acc');
          if (t === 'transfer' && (!st.toAccountId || st.toAccountId === st.accountId)) ok = err('#f-to');
          if ((t === 'expense' || t === 'income') && !st.category) ok = err('#f-cat');
          if (!st.date) ok = err('#f-date');
          if (!ok) { box.querySelector('.error')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }

          const tx = { ...(editing ? { id: ex.id, ts: ex.ts } : {}), type: t, accountId: st.accountId, amount, date: st.date };
          if (st.time) tx.time = st.time;
          if (st.note.trim()) tx.note = st.note.trim();
          if (t === 'transfer') tx.toAccountId = st.toAccountId;
          if (t === 'expense' || t === 'income') {
            tx.category = st.category;
            if (st.labels.length) tx.labels = st.labels;
            if (st.payee.trim()) tx.payee = st.payee.trim();
          }
          await S.saveTx(tx);
          const note = t === 'expense' ? budgetNote(tx.category, tx.date) : null;
          toast(note || (editing ? 'Cambios guardados' : 'Movimiento guardado'), !note);
          // Un duplicado vuelve a la lista de donde se abrió el original (se salta la pantalla de edición)
          if (dupSrc && navStack.length >= 3) back(2); else back();
        });

        box.querySelector('#dup')?.addEventListener('click', () => { location.hash = `#/mov-nuevo?dup=${ex.id}`; });
        box.querySelector('#del')?.addEventListener('click', async () => {
          if (await confirmModal({ title: '¿Borrar este movimiento?', text: 'Tendrás unos segundos para deshacerlo.', ok: 'Sí, borrar', danger: true })) {
            back(); await deleteWithUndo('txs', id, S.deleteTx);
          }
        });
      };

      draw();
    },
  };
}

function viewCard(id) {
  const card = S.getCard(id);
  if (!card) return notFound();
  const d = data();
  const t = today();
  const { last, open, overdue } = B.cardSummary(card, d, t);

  let lastBlock;
  if (last.status === 'previo') {
    lastBlock = `<div class="panel"><p class="muted">El corte del ${B.fmtDate(last.cutoff)} es de antes de que empezaras a usar la app.</p></div>`;
  } else if (last.status === 'sin-cargos') {
    lastBlock = `<div class="panel"><p class="muted">En el corte del ${B.fmtDate(last.cutoff)} no hubo cargos. No tienes que pagar nada.</p></div>`;
  } else {
    lastBlock = `<div class="panel pay-card ${urgencyClass(last)}">
      <div class="row between"><b>Corte del ${B.fmtDate(last.cutoff)}</b>${statusBadge(last)}</div>
      <div class="big-num" style="margin-top:.3rem">${B.fmtMoney(last.status === 'pagado' ? last.total : last.remaining)}</div>
      <p class="muted">${last.status === 'pagado' ? 'Ya quedó pagado. ¡Bien!' : dueLine(last)}</p>
      <div class="btn-row" style="margin-top:.8rem">
        ${last.status !== 'pagado' ? `<a class="btn ok" href="#/pagar/${card.id}/${last.cutoff}">${icon('check')} Ya lo pagué</a>` : ''}
        <a class="btn secondary" href="#/tarjeta/${card.id}/corte/${last.cutoff}">Ver detalle</a>
      </div>
    </div>`;
  }

  const overdueBlock = overdue.map((s) => `
    <a class="banner danger" href="#/tarjeta/${card.id}/corte/${s.cutoff}" style="text-decoration:none;margin-bottom:.6rem">
      ${icon('warn')}<span>El corte del ${B.fmtDate(s.cutoff)} quedó sin pagar: ${B.fmtMoney(s.remaining)}</span>
    </a>`).join('');

  const activeMsi = d.msi.filter((m) => m.cardId === card.id)
    .map((m) => ({ m, p: B.msiProgress(card, m, t) }))
    .filter(({ p }) => !p.finished);

  const history = [];
  for (let i = 2; i <= 7; i++) {
    const s = B.statement(card, B.shiftCutoff(card, open.cutoff, -i), d, t);
    if (s.total > 0 || s.paid > 0) history.push(s);
  }

  return {
    html: `${topbar(card.name, { right: `<a class="icon-btn" href="#/tarjeta/${card.id}/editar" aria-label="Editar tarjeta">${icon('pencil')}</a>` })}
      <div class="cc" style="background:${esc(card.color)}">
        <div class="cc-name">${esc(card.name)}</div>
        ${card.last4 ? `<div class="cc-num">•••• ${esc(card.last4)}</div>` : ''}
        <div class="cc-dates"><div>Corte<b>Día ${card.cutoffDay}</b></div><div>Pago límite<b>Día ${card.dueDay}</b></div></div>
      </div>

      ${card.limit ? `<div class="panel" style="margin-top:.8rem">${creditBlock(card, d, true)}</div>` : ''}
      <h2>Lo que toca pagar</h2>
      ${overdueBlock}
      ${lastBlock}

      <h2>Periodo actual</h2>
      <div class="panel">
        <div class="row between"><span>Llevas</span><span class="big-num">${B.fmtMoney(open.total)}</span></div>
        <p class="muted small">Del ${B.fmtDate(open.start)} al ${B.fmtDate(open.cutoff)} (corta ${B.fmtRelative(open.daysToCutoff)}).<br>
        Se pagará antes del <b>${B.fmtDate(open.due, { weekday: true })}</b>.</p>
      </div>
      ${open.items.length ? `<div class="panel tight" style="margin-top:.8rem">${open.items.slice().reverse().map((it) => itemRow(card, it)).join('')}</div>` : '<p class="muted center">Aún no hay gastos en este periodo.</p>'}

      ${activeMsi.length ? `<h2>Meses sin intereses en esta tarjeta</h2>
        <div class="panel tight">${activeMsi.map(({ m, p }) => `
          <a class="list-item" href="#/msi/${m.id}/editar">
            <div class="grow"><b>${esc(m.desc || m.category || 'Compra')}</b>
              <div class="small muted">${B.fmtMoney(p.monthly)} al mes · van ${p.billedCount} de ${m.months}</div></div>
            <span class="chev">${icon('chevR')}</span></a>`).join('')}</div>` : ''}

      ${history.length ? `<h2>Estados de cuenta anteriores</h2>
        <div class="panel tight">${history.map((s) => `
          <a class="list-item" href="#/tarjeta/${card.id}/corte/${s.cutoff}">
            <div class="grow"><b>Corte del ${B.fmtDate(s.cutoff)}</b><div class="small muted">${B.fmtMoney(s.total)}</div></div>
            ${statusBadge(s)}<span class="chev">${icon('chevR')}</span></a>`).join('')}</div>` : ''}

      <a class="btn fab" href="#/gasto-nuevo?card=${card.id}">${icon('plus')} Anotar gasto en ${esc(card.name)}</a>`,
  };
}

function viewStatement(cardId, cutoff) {
  const card = S.getCard(cardId);
  if (!card) return notFound();
  const st = B.statement(card, cutoff, data(), today());
  return {
    html: `${topbar(`Corte del ${B.fmtDate(cutoff)}`)}
      <div class="panel pay-card ${urgencyClass(st)}">
        <div class="row between">${cardDot(card)}${statusBadge(st)}</div>
        <p class="muted small" style="margin-top:.5rem">Compras del ${B.fmtDate(st.start)} al ${B.fmtDate(st.cutoff, { year: true })}</p>
        <div class="row between" style="margin-top:.6rem;flex-wrap:wrap"><span class="nowrap">Total a pagar</span><span class="big-num">${B.fmtMoney(st.total)}</span></div>
        ${st.paid > 0 ? `<div class="row between"><span>Ya pagaste</span><b>${B.fmtMoney(st.paid)}</b></div>
          <div class="row between"><span>Te falta</span><b>${B.fmtMoney(st.remaining)}</b></div>` : ''}
        <p class="muted">${st.status === 'abierto' ? `Este periodo todavía no cierra. Se pagará antes del <b>${B.fmtDate(st.due, { weekday: true })}</b>.` : dueLine(st)}</p>
        ${st.closed && st.remaining > 0 ? `<a class="btn ok" style="margin-top:.6rem" href="#/pagar/${card.id}/${cutoff}">${icon('check')} Registrar pago</a>` : ''}
      </div>
      <h2>Cargos (${st.items.length})</h2>
      ${st.items.length ? `<div class="panel tight">${st.items.map((it) => itemRow(card, it)).join('')}</div>` : '<p class="muted center">No hay cargos.</p>'}
      ${st.payments.length ? `<h2>Pagos que hiciste</h2>
        <div class="panel tight">${st.payments.map((p) => `
          <div class="list-item"><div class="grow"><b>${B.fmtMoney(p.amount)}</b><div class="small muted">${B.fmtDate(p.date, { weekday: true })}</div></div>
          <button class="btn ghost" style="width:auto;min-height:auto" data-del-pay="${p.id}">Quitar</button></div>`).join('')}</div>` : ''}`,
    mount(root) {
      root.querySelectorAll('[data-del-pay]').forEach((b) => b.addEventListener('click', async () => {
        if (await confirmModal({ title: '¿Quitar este pago?', text: 'Úsalo solo si lo anotaste por error.', ok: 'Sí, quitarlo', danger: true })) {
          await deleteWithUndo('payments', b.dataset.delPay, S.deletePayment, 'Pago quitado');
          render();
        }
      }));
    },
  };
}

function viewPay(cardId, cutoff) {
  const card = S.getCard(cardId);
  if (!card) return notFound();
  const st = B.statement(card, cutoff, data(), today());
  return {
    html: `${topbar('Registrar pago')}
      <div class="panel">
        <div class="row between">${cardDot(card)}<span class="muted">Corte del ${B.fmtDate(cutoff)}</span></div>
        <p style="margin-top:.6rem">Te falta pagar <b>${B.fmtMoney(st.remaining)}</b></p>
      </div>
      <form id="f" style="margin-top:1.2rem">
        <button type="button" class="btn ok" id="all">${icon('check')} Pagué todo (${B.fmtMoney(st.remaining)})</button>
        <p class="center muted" style="margin:1.2rem 0 .8rem">— o anota otra cantidad —</p>
        <label class="field" id="f-amount"><span class="label">¿Cuánto pagaste?</span>
          <div class="money-input"><span>$</span><input type="text" inputmode="decimal" name="amount" placeholder="0.00" autocomplete="off"></div>
          <div class="err">Escribe una cantidad válida, por ejemplo 1500 o 1500.50</div>
        </label>
        ${data().accounts.length ? `<div class="field"><span class="label">¿De qué cuenta salió el dinero? <span class="muted small">(opcional)</span></span>
          <div class="choices"><button type="button" class="choice" data-from="" aria-pressed="true">No descontarlo de una cuenta</button>${data().accounts.map((a) => `<button type="button" class="choice" data-from="${a.id}" aria-pressed="false">${badgeFor(a, false, true)}${esc(a.name)}</button>`).join('')}</div></div>` : ''}
        <div class="field" id="f-date"><span class="label">¿Cuándo pagaste?</span>
          ${whenFieldHtml(today(), nowTimeStr())}
          <div class="err">Elige una fecha</div>
        </div>
        <button class="btn secondary" type="submit">Guardar pago</button>
      </form>`,
    mount(root) {
      const f = root.querySelector('#f');
      bindWhenField(root);
      dropdownize(root.querySelector('[data-from]')?.parentElement, 'Elige una cuenta');
      let from = '';
      root.querySelectorAll('[data-from]').forEach((b) => b.addEventListener('click', () => {
        from = b.dataset.from;
        root.querySelectorAll('[data-from]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      }));
      const save = async (amount) => {
        if (!f.date.value) { root.querySelector('#f-date').classList.add('error'); return; }
        await S.savePayment({ cardId, cutoff, amount, date: f.date.value, ...(f.time.value ? { time: f.time.value } : {}), ...(from ? { fromAccountId: from } : {}) });
        toast('Pago registrado', true);
        back();
      };
      root.querySelector('#all').addEventListener('click', () => save(st.remaining));
      f.addEventListener('submit', (e) => {
        e.preventDefault();
        const amount = B.parseMoney(f.amount.value);
        const field = root.querySelector('#f-amount');
        if (!(amount > 0)) { field.classList.add('error'); f.amount.focus(); return; }
        save(amount);
      });
    },
  };
}

/** Formulario de gasto. Sirve para gasto normal y para compra a meses sin intereses. */
function viewExpenseForm({ expenseId, msiId, cardId }) {
  const d = data();
  if (!d.cards.length) {
    return {
      html: `${topbar('Anotar gasto')}<div class="panel empty"><div class="ic-big">${icon('card')}</div>
        <p>Primero agrega una tarjeta.</p><a class="btn" href="#/tarjeta-nueva">${icon('plus')} Agregar tarjeta</a></div>`,
    };
  }
  const existing = expenseId ? S.getExpense(expenseId) : msiId ? S.getMsi(msiId) : null;
  if ((expenseId || msiId) && !existing) return notFound();

  const st = {
    amount: existing ? (existing.amount / 100).toFixed(2).replace(/\.00$/, '') : '',
    cardId: existing?.cardId || cardId || (d.cards.length === 1 ? d.cards[0].id : ''),
    isMsi: !!msiId,
    months: existing?.months || 12,
    customMonths: existing?.months && !MONTH_OPTIONS.includes(existing.months),
    desc: existing?.desc || '',
    category: existing?.category || '',
    date: existing?.date || today(),
    time: existing ? existing.time || '' : nowTimeStr(),
  };
  const editing = !!existing;
  const title = editing ? (st.isMsi ? 'Compra a meses' : 'Editar gasto') : 'Anotar gasto';

  const catList = sortedCats(existing?.category && !d.categories.includes(existing.category) ? [...d.categories, existing.category] : d.categories);
  const catChip = (c, on) => `<button type="button" class="choice" data-cat="${esc(c)}" aria-pressed="${on}">${catBadge(c)}${esc(c)}</button>`;
  const cardsHtml = d.cards.map((c) => `<button type="button" class="choice" data-card="${c.id}" aria-pressed="${c.id === st.cardId}">
      ${badgeFor(c, true, true)}${esc(c.name)}</button>`).join('');

  return {
    html: `${topbar(title)}
      <form id="f" novalidate>
        <label class="field" id="f-amount"><span class="label">${st.isMsi ? '¿Cuánto costó en total?' : '¿Cuánto gastaste?'}</span>
          <div class="money-input"><span>$</span><input type="text" inputmode="decimal" name="amount" placeholder="0.00" value="${esc(st.amount)}" autocomplete="off"></div>
          <div class="err">Escribe una cantidad válida, por ejemplo 350 o 350.50</div>
        </label>

        <div class="field" id="f-card"><span class="label">¿Con qué tarjeta?</span>
          <div class="choices">${cardsHtml}</div>
          <div class="err">Elige una tarjeta</div>
        </div>

        <div class="field"><span class="label">¿Cómo lo vas a pagar?</span>
          <div class="segmented">
            <button type="button" class="choice" data-type="normal" aria-pressed="${!st.isMsi}">De contado</button>
            <button type="button" class="choice" data-type="msi" aria-pressed="${st.isMsi}">Meses sin intereses</button>
          </div>
        </div>

        <div class="field" id="months-field" ${st.isMsi ? '' : 'hidden'}><span class="label">¿A cuántos meses?</span>
          <div class="choices">
            ${MONTH_OPTIONS.map((m) => `<button type="button" class="choice square" data-months="${m}" aria-pressed="${!st.customMonths && st.months === m}">${m}</button>`).join('')}
            <button type="button" class="choice square" data-months="otro" aria-pressed="${st.customMonths}">Otro</button>
          </div>
          <div id="custom-months" ${st.customMonths ? '' : 'hidden'} style="margin-top:.6rem">
            <input type="number" inputmode="numeric" min="2" max="60" name="customMonths" placeholder="Número de meses" value="${st.customMonths ? st.months : ''}">
          </div>
        </div>

        <div class="field" id="f-cat"><span class="label">Categoría</span>
          <div class="choices" id="cats">${catList.map((c) => catChip(c, c === st.category)).join('')}<button type="button" class="choice add" id="cat-new">${icon('plus')} Nueva</button></div>
          <div class="err">Elige una categoría</div>
        </div>

        <label class="field"><span class="label">¿Qué compraste? <span class="muted small">(opcional)</span></span>
          <input type="text" name="desc" value="${esc(st.desc)}" placeholder="Ej. Despensa de la semana" autocomplete="off">
        </label>

        <div class="field" id="f-date"><span class="label">¿Cuándo?</span>
          ${whenFieldHtml(st.date, st.time)}
          <div class="err">Elige una fecha</div>
        </div>

        <div class="preview" id="preview" hidden></div>

        <div class="section-actions">
          <button class="btn" type="submit">Guardar</button>
          ${editing ? '<button class="btn danger" type="button" id="del">Borrar</button>' : ''}
        </div>
      </form>`,
    mount(root) {
      const f = root.querySelector('#f');
      const preview = root.querySelector('#preview');
      const press = (sel, el) => root.querySelectorAll(sel).forEach((b) => b.setAttribute('aria-pressed', String(b === el)));

      const update = () => {
        const card = S.getCard(st.cardId);
        const amount = B.parseMoney(f.amount.value);
        root.querySelector('#f-amount .label').textContent = st.isMsi ? '¿Cuánto costó en total?' : '¿Cuánto gastaste?';
        if (!card || !f.date.value) { preview.hidden = true; return; }
        const cutoff = B.statementCutoffFor(card, f.date.value);
        if (st.isMsi) {
          const months = st.months;
          if (!(months >= 2)) { preview.hidden = true; return; }
          const sched = amount > 0 ? B.msiSchedule(card, { date: f.date.value, amount, months }) : null;
          preview.innerHTML = sched
            ? `${months} pagos de <b>${B.fmtMoney(sched[0].amount)}</b>.<br>El primero sale en el corte del ${B.fmtDate(sched[0].cutoff)} y el último en ${B.fmtMonth(sched[months - 1].cutoff)}.`
            : `El primer pago sale en el corte del ${B.fmtDate(cutoff)}.`;
        } else {
          preview.innerHTML = `Entra en el corte del <b>${B.fmtDate(cutoff)}</b> y se paga antes del <b>${B.fmtDate(B.dueDateFor(card, cutoff))}</b>.`;
        }
        preview.hidden = false;
      };

      root.querySelectorAll('[data-card]').forEach((b) => b.addEventListener('click', () => {
        st.cardId = b.dataset.card; press('[data-card]', b);
        root.querySelector('#f-card').classList.remove('error'); update();
      }));
      root.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => {
        st.isMsi = b.dataset.type === 'msi'; press('[data-type]', b);
        root.querySelector('#months-field').hidden = !st.isMsi; update();
      }));
      root.querySelectorAll('[data-months]').forEach((b) => b.addEventListener('click', () => {
        press('[data-months]', b);
        const custom = b.dataset.months === 'otro';
        root.querySelector('#custom-months').hidden = !custom;
        if (custom) { f.customMonths.focus(); st.months = parseInt(f.customMonths.value, 10) || 0; }
        else st.months = +b.dataset.months;
        update();
      }));
      f.customMonths.addEventListener('input', () => { st.months = parseInt(f.customMonths.value, 10) || 0; update(); });
      const bindCat = (b) => b.addEventListener('click', () => {
        st.category = b.dataset.cat; press('[data-cat]', b);
        root.querySelector('#f-cat').classList.remove('error');
      });
      root.querySelectorAll('[data-cat]').forEach(bindCat);
      root.querySelector('#cat-new').addEventListener('click', async () => {
        const res = await categoryModal({ title: 'Nueva categoría', ok: 'Crear', validate: (v) => nameError(S.state.categories, v) });
        if (res === null) return;
        const r = await S.saveCategory(null, res.name, res.icon);
        if (r.error) { toast(r.error); return; }
        const tmp = document.createElement('div');
        tmp.innerHTML = catChip(r.name, true);
        const chip = tmp.firstElementChild;
        root.querySelector('#cat-new').before(chip);
        bindCat(chip);
        st.category = r.name; press('[data-cat]', chip);
        root.querySelector('#f-cat').classList.remove('error');
      });
      bindWhenField(root);
      dropdowns(root, [['#f-card .choices', 'Elige una tarjeta'], ['#cats', 'Elige una categoría']]);
      f.amount.addEventListener('input', () => { root.querySelector('#f-amount').classList.remove('error'); update(); });
      f.date.addEventListener('change', update);
      update();
      if (!editing) setTimeout(() => f.amount.focus(), 150);

      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const amount = B.parseMoney(f.amount.value);
        let ok = true;
        if (!(amount > 0)) { root.querySelector('#f-amount').classList.add('error'); ok = false; }
        if (!st.cardId) { root.querySelector('#f-card').classList.add('error'); ok = false; }
        if (!st.category) { root.querySelector('#f-cat').classList.add('error'); ok = false; }
        if (!f.date.value) { root.querySelector('#f-date').classList.add('error'); ok = false; }
        if (st.isMsi && !(st.months >= 2 && st.months <= 60)) { toast('Elige a cuántos meses'); ok = false; }
        if (!ok) { root.querySelector('.error')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }

        const item = { cardId: st.cardId, amount, category: st.category, desc: f.desc.value.trim(), date: f.date.value, ...(f.time.value ? { time: f.time.value } : {}) };
        // Si cambió de tipo (contado <-> MSI), se borra de la lista anterior
        if (expenseId && st.isMsi) await S.deleteExpense(expenseId);
        if (msiId && !st.isMsi) await S.deleteMsi(msiId);
        if (st.isMsi) await S.saveMsi({ ...item, months: st.months, ...(msiId ? { id: msiId } : {}) });
        else await S.saveExpense({ ...item, ...(expenseId ? { id: expenseId } : {}) });
        const note = budgetNote(item.category, item.date);
        toast(note || (editing ? 'Cambios guardados' : 'Gasto anotado'), !note);
        back();
      });

      root.querySelector('#del')?.addEventListener('click', async () => {
        if (await confirmModal({ title: st.isMsi ? '¿Borrar esta compra a meses?' : '¿Borrar este gasto?', text: 'Tendrás unos segundos para deshacerlo.', ok: 'Sí, borrar', danger: true })) {
          back();
          if (msiId) await deleteWithUndo('msi', msiId, S.deleteMsi); else await deleteWithUndo('expenses', expenseId, S.deleteExpense);
        }
      });
    },
  };
}

function viewCardForm(id) {
  const existing = id ? S.getCard(id) : null;
  if (id && !existing) return notFound();
  const st = {
    color: existing?.color || COLORS[S.state.cards.length % COLORS.length],
    icon: existing?.icon || '',
  };
  const dayField = (name, label, val, hint = '') => `<div class="field"><span class="label">${label}</span>
      <input type="hidden" name="${name}" value="${val}">
      <button type="button" class="date-btn" data-dayfield="${name}" data-title="${esc(label)}"><span class="date-text">Día ${val}</span>${icon('calendar')}</button>
      ${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;

  return {
    html: `${topbar(existing ? 'Editar tarjeta' : 'Nueva tarjeta')}
      <form id="f" novalidate>
        <label class="field" id="f-name"><span class="label">Nombre de la tarjeta</span>
          <input type="text" name="name" value="${esc(existing?.name || '')}" placeholder="Nombre" autocomplete="off">
          <div class="err">Ponle un nombre a la tarjeta</div>
        </label>

        <label class="field"><span class="label">Límite de crédito <span class="muted small">(opcional)</span></span>
          <div class="money-input"><span>$</span><input type="text" inputmode="decimal" name="limit" placeholder="0.00" value="${esc(existing?.limit ? centsToText(existing.limit) : '')}" autocomplete="off"></div>
          <div class="hint">Lo que te prestó el banco. Está en tu contrato o en la app del banco.</div>
          <div class="err" id="limit-err">Escribe una cantidad válida, por ejemplo 30000</div>
        </label>

        <label class="field"><span class="label">Últimos 4 números <span class="muted small">(opcional)</span></span>
          <input type="text" name="last4" inputmode="numeric" value="${esc(existing?.last4 || '')}" placeholder="1234" autocomplete="off">
          <div class="hint">Solo para reconocerla. Nunca escribas el número completo.</div>
        </label>

        ${iconPickerHtml(st.icon || 'credit-card')}
        <div class="field"><span class="label">Color</span>
          <div class="swatches">${COLORS.map((c) => `<button type="button" class="swatch" data-color="${c}" style="background:${c}" aria-pressed="${c === st.color}" aria-label="Color"></button>`).join('')}${customSwatch(st.color)}</div>
        </div>

        ${dayField('cutoffDay', 'Día de corte', existing?.cutoffDay || 1)}
        ${dayField('dueDay', 'Día límite de pago', existing?.dueDay || 20, 'Los dos vienen en tu estado de cuenta.')}

        <div class="preview" id="preview"></div>

        <div class="section-actions">
          <button class="btn" type="submit">Guardar tarjeta</button>
          ${existing ? '<button class="btn danger" type="button" id="del">Borrar tarjeta</button>' : ''}
        </div>
      </form>`,
    mount(root) {
      const f = root.querySelector('#f');
      const preview = root.querySelector('#preview');
      const update = () => {
        const card = { cutoffDay: +f.cutoffDay.value, dueDay: +f.dueDay.value };
        const cutoff = B.statementCutoffFor(card, today());
        preview.innerHTML = `Por ejemplo: lo que compres del ${B.fmtDate(B.periodStart(card, cutoff))} al ${B.fmtDate(cutoff)} se paga antes del <b>${B.fmtDate(B.dueDateFor(card, cutoff))}</b>.`;
      };
      bindIconPicker(root, (n) => { st.icon = n; });
      bindColors(root, st);
      root.querySelectorAll('[data-dayfield]').forEach((btn) => btn.addEventListener('click', () => {
        const input = f[btn.dataset.dayfield];
        openDayPicker({
          title: btn.dataset.title, current: +input.value,
          onPick: (n) => { input.value = n; btn.querySelector('.date-text').textContent = `Día ${n}`; update(); },
        });
      }));
      f.limit.addEventListener('input', () => f.limit.closest('.field').classList.remove('error'));
      f.last4.addEventListener('input', () => { f.last4.value = f.last4.value.replace(/\D/g, '').slice(0, 4); });
      update();

      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const name = f.name.value.trim();
        if (!name) { root.querySelector('#f-name').classList.add('error'); f.name.focus(); return; }
        const rawLimit = f.limit.value.trim();
        const limit = rawLimit === '' ? 0 : B.parseMoney(rawLimit);
        if (Number.isNaN(limit) || limit < 0) { f.limit.closest('.field').classList.add('error'); f.limit.focus(); return; }
        await S.saveCard({
          ...(existing ? { id: existing.id } : { since: today() }),
          name, last4: f.last4.value, limit: limit || undefined, color: st.color, icon: st.icon || undefined,
          cutoffDay: +f.cutoffDay.value, dueDay: +f.dueDay.value,
        });
        toast('Tarjeta guardada', true);
        back();
      });

      root.querySelector('#del')?.addEventListener('click', async () => {
        if (await confirmModal({ title: `¿Borrar ${existing.name}?`, text: 'También se borran todos sus gastos, compras a meses y pagos. No se puede deshacer.', ok: 'Sí, borrar todo', danger: true })) {
          await S.deleteCard(existing.id);
          toast('Tarjeta borrada');
          // Salta la pantalla de la tarjeta borrada (editar -> detalle -> lista)
          if (navStack.length >= 3 && navStack[navStack.length - 3] === '#/cuentas') back(2);
          else location.replace('#/cuentas');
        }
      });
    },
  };
}

let msiMode = 'tarjetas';

function viewMsiList() {
  const d = data();
  const t = today();
  const all = d.msi.map((m) => {
    const card = S.getCard(m.cardId);
    return card ? { m, card, p: B.msiProgress(card, m, t) } : null;
  }).filter(Boolean);
  const active = all.filter((x) => !x.p.finished).sort((a, b) => (a.p.lastCutoff < b.p.lastCutoff ? -1 : 1));
  const done = all.filter((x) => x.p.finished);
  const monthly = active.reduce((s, x) => s + (x.p.current ? x.p.current.amount : 0), 0);
  const remaining = active.reduce((s, x) => s + x.p.remainingAmount, 0);

  const row = ({ m, card, p }) => `
    <a class="panel" href="#/msi/${m.id}/editar">
      <div class="row between"><b style="font-size:1.1rem">${esc(m.desc || m.category || 'Compra')}</b>${cardDot(card)}</div>
      <div style="margin-top:.4rem"><b>${B.fmtMoney(p.monthly)}</b> al mes · ${p.finished ? `${icon('check')} terminada` : `van <b>${p.billedCount} de ${m.months}</b>`}</div>
      <div class="progress"><div style="width:${Math.round((p.billedCount / m.months) * 100)}%"></div></div>
      ${p.finished
        ? `<div class="small muted">Total ${B.fmtMoney(m.amount)} · compra del ${B.fmtDate(m.date, { year: true })}</div>`
        : `<div class="small muted">Te faltan ${B.fmtMoney(p.remainingAmount)} (${p.remainingCount} pagos) · último pago en ${B.fmtMonth(p.lastDue)}</div>`}
    </a>`;

  const tableRows = all.map(({ m, card }) => B.msiTableRow(card, m, t))
    .sort((a, b) => (a.purchase < b.purchase ? 1 : -1));
  const table = `<div class="table-wrap"><table class="tbl">
      <thead><tr><th>Concepto</th><th>Fecha de compra</th><th>MSI</th><th>Primer pago</th><th>Último pago</th><th class="num">Cargo total</th><th class="num">Pago del mes</th><th>Tarjeta</th></tr></thead>
      <tbody>${tableRows.map((r) => `<tr class="${r.finished ? 'done' : ''}">
        <td>${esc(r.concept)}</td><td>${B.fmtDateShort(r.purchase)}</td><td>${r.months} meses</td>
        <td>${B.fmtDateShort(r.firstDue)}</td><td>${B.fmtDateShort(r.lastDue)}</td>
        <td class="num">${B.fmtMoney(r.total)}</td><td class="num">${B.fmtMoney(r.monthly)}</td><td>${esc(r.card)}</td></tr>`).join('')}</tbody>
    </table></div><p class="small muted" style="margin-top:.5rem">Desliza la tabla hacia los lados para ver todas las columnas.</p>`;
  const toggle = `<div class="segmented" style="margin:.2rem 0 1rem">
      <button class="choice" data-mode="tarjetas" aria-pressed="${msiMode === 'tarjetas'}">Tarjetas</button>
      <button class="choice" data-mode="tabla" aria-pressed="${msiMode === 'tabla'}">Tabla</button></div>`;

  return {
    mount(root) {
      root.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { msiMode = b.dataset.mode; render(); }));
    },
    html: `${topbar('Meses sin intereses')}
      ${all.length ? toggle : ''}
      ${all.length && msiMode === 'tabla' ? table : ''}
      ${msiMode === 'tabla' && all.length ? '' : `
      ${active.length ? `<div class="panel hero">
          <div>Este mes se te cargan en total</div>
          <div class="big-num">${B.fmtMoney(monthly)}</div>
          <div class="small" style="opacity:.85">de ${active.length} compra(s) a meses. Te falta pagar ${B.fmtMoney(remaining)} en total.</div>
        </div>
        <h2>Activas</h2>${active.map(row).join('')}`
        : `<div class="panel empty"><div class="ic-big">${icon('calendar')}</div><p>No tienes compras a meses activas.</p><p class="small">Cuando anotes un gasto, elige “Meses sin intereses”.</p></div>`}
      ${done.length ? `<h2>Terminadas</h2>${done.map(row).join('')}` : ''}`}
      ${d.cards.length ? `<a class="btn fab" href="#/gasto-nuevo?msi=1">${icon('plus')} Anotar compra a meses</a>` : ''}`,
  };
}

function viewCategories(kind = 'gastos') {
  const d = data();
  const labels = kind === 'etiquetas';
  const cfg = labels
    ? { title: 'Etiquetas', noun: 'etiqueta', list: d.labels, state: () => S.state.labels, usage: S.labelCount, add: S.addLabel, rename: S.renameLabelTo, remove: S.deleteLabel,
        intro: 'Sirven para agrupar movimientos de un mismo tema, como un viaje o un proyecto.', one: 'movimiento', none: 'Sin movimientos', empty: 'No hay etiquetas. Crea la primera.',
        keep: (n) => `Se quitará de los ${n} movimiento(s) que la usan; los movimientos no se borran.`, plain: 'No la usa ningún movimiento.' }
    : { title: 'Categorías de gastos', noun: 'categoría', list: d.categories, state: () => S.state.categories, usage: S.categoryUsage, add: S.addCategory, rename: S.renameCategory, remove: S.deleteCategory,
    intro: 'Son las opciones que ves al anotar un gasto.', one: 'movimiento', none: 'Sin movimientos',
    keep: (n) => `Los ${n} movimiento(s) que la usan no se borran; conservan su categoría pero ya no saldrá como opción.`, plain: 'Ya no saldrá como opción al anotar un gasto.', empty: 'No hay categorías. Crea la primera.' };
  const rows = (labels ? cfg.list : sortedCats(cfg.list)).map((c) => {
    const n = cfg.usage(c);
    return `<div class="list-item">
      ${labels ? '' : catBadge(c)}
      <div class="grow"><b>${esc(c)}</b><div class="small muted">${n ? `${n} ${cfg.one}${n === 1 ? '' : 's'}` : cfg.none}</div></div>
      <button type="button" class="icon-btn" data-rename="${esc(c)}" aria-label="Cambiar nombre de ${esc(c)}">${icon('pencil')}</button>
      <button type="button" class="icon-btn" data-remove="${esc(c)}" aria-label="Quitar ${esc(c)}">${icon('trash')}</button>
    </div>`;
  }).join('');
  return {
    html: `${topbar(cfg.title)}
      <p class="muted" style="margin-bottom:.8rem">${cfg.intro}</p>
      <div class="panel tight">${rows || `<p class="muted" style="padding:.8rem 1rem">${cfg.empty}</p>`}</div>
      <button class="btn" id="cat-add" style="margin-top:1rem">${icon('plus')} Nueva ${cfg.noun}</button>`,
    mount(root) {
      root.querySelector('#cat-add').addEventListener('click', async () => {
        if (!labels) {
          const res = await categoryModal({ title: 'Nueva categoría', ok: 'Crear', validate: (v) => nameError(cfg.state(), v, null, cfg.noun) });
          if (res === null) return;
          const r = await S.saveCategory(null, res.name, res.icon);
          if (r.error) toast(r.error); else { toast('Categoría creada', true); render(); }
          return;
        }
        const name = await promptModal({ title: `Nueva ${cfg.noun}`, ok: 'Crear', validate: (v) => nameError(cfg.state(), v, null, cfg.noun) });
        if (name === null) return;
        const r = await cfg.add(name);
        if (r.error) toast(r.error); else { toast(labels ? 'Etiqueta creada' : 'Categoría creada', true); render(); }
      });
      root.querySelectorAll('[data-rename]').forEach((b) => b.addEventListener('click', async () => {
        const old = b.dataset.rename;
        if (!labels) {
          const res = await categoryModal({ title: 'Editar categoría', name: old, iconName: categoryIconName(S.state, old), validate: (v) => nameError(cfg.state(), v, old, cfg.noun) });
          if (res === null) return;
          const r = await S.saveCategory(old, res.name, res.icon);
          if (r.error) toast(r.error); else { toast('Categoría guardada', true); render(); }
          return;
        }
        const name = await promptModal({ title: 'Cambiar nombre', value: old, validate: (v) => nameError(cfg.state(), v, old, cfg.noun) });
        if (name === null) return;
        const r = await cfg.rename(old, name);
        if (r.error) toast(r.error); else { toast('Nombre cambiado', true); render(); }
      }));
      root.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', async () => {
        const name = b.dataset.remove;
        const n = cfg.usage(name);
        if (await confirmModal({ title: `¿Quitar “${name}”?`, text: n ? cfg.keep(n) : cfg.plain, ok: 'Sí, quitar', danger: true })) {
          await cfg.remove(name); toast(labels ? 'Etiqueta quitada' : 'Categoría quitada'); render();
        }
      }));
    },
  };
}

// ---------- Importar historial de Wallet ----------

let imp = null; // { rows, skipped, accounts:[{name,count,first,last}], choice:{}, done:null }

function viewImport() {
  const d = data();
  const fmt = (ts) => B.fmtDate(new Date(ts).toISOString().slice(0, 10), { year: true });
  let body;

  if (imp?.done) {
    const { counts, accountIds } = imp.done;
    const lines = Object.entries(counts).map(([k, v]) => `<div class="row between"><span>${esc(k.charAt(0).toUpperCase() + k.slice(1))}</span><b>${v}</b></div>`).join('');
    const accs = accountIds.map((id) => S.getAccount(id)).filter(Boolean);
    body = `<div class="panel stack"><b>Listo, ya quedó importado</b>${lines || '<span class="muted">No había nada nuevo que importar.</span>'}</div>
      ${accs.length ? `<h2>Saldos reales</h2>
      <p class="muted">Escribe lo que dice tu banco hoy en cada cuenta y se ajusta el saldo inicial para que coincida. Lo que dejes vacío no se toca.</p>
      <form id="bal" novalidate>
        ${accs.map((a) => `<label class="field"><span class="label">${esc(a.name)} <span class="muted small">(ahora ${B.fmtMoney(S.balanceOf(a.id))})</span></span>
          <div class="money-input"><span>$</span><input type="text" inputmode="decimal" data-acc="${a.id}" placeholder="Saldo real" autocomplete="off"></div></label>`).join('')}
        <div class="err-line small" id="bal-err" style="color:var(--danger,#f66)"></div>
        <div class="section-actions"><button class="btn" type="submit">Guardar saldos</button>
        <a class="btn ghost" href="#/cuentas">Hacerlo después</a></div>
      </form>` : `<a class="btn" href="#/cuentas">Ver mis cuentas</a>`}`;
  } else if (!imp) {
    body = `<div class="panel stack">
        <p>Importa el historial exportado desde Wallet (archivo CSV). El archivo se lee aquí, en tu teléfono; no se sube a ningún lado.</p>
        <p class="small muted">Todo se importa en pesos. Si lo importas otra vez, solo se agrega lo nuevo.</p>
        <button class="btn" id="pick">${icon('folder')} Elegir archivo CSV</button>
        <input type="file" id="file" accept=".csv,text/csv,text/plain" hidden>
        <div id="msg" class="small" style="color:var(--danger,#f66)"></div>
      </div>`;
  } else {
    const opts = (name) => {
      const cur = imp.choice[name];
      const o = (v, label) => `<option value="${esc(v)}" ${cur === v ? 'selected' : ''}>${esc(label)}</option>`;
      return `<optgroup label="Crear cuenta nueva">${Object.entries(L.ACCOUNT_TYPES).map(([k, v]) => o(`new:${k}`, v)).join('')}</optgroup>
        ${d.accounts.length ? `<optgroup label="Usar una cuenta que ya tengo">${d.accounts.map((a) => o(`acc:${a.id}`, a.name)).join('')}</optgroup>` : ''}
        ${d.cards.length ? `<optgroup label="Tarjeta de crédito (solo gastos)">${d.cards.map((c) => o(`card:${c.id}`, c.name)).join('')}</optgroup>` : ''}
        ${o('skip', 'No importar')}`;
    };
    body = `<div class="panel"><b>${imp.rows.length} movimientos</b><div class="small muted">${fmt(imp.accounts.reduce((m, a) => Math.min(m, a.first), Infinity))} – ${fmt(imp.accounts.reduce((m, a) => Math.max(m, a.last), 0))}${imp.skipped ? ` · ${imp.skipped} omitidos (otra moneda o con error)` : ''}</div></div>
      <h2>¿Qué es cada cuenta?</h2>
      ${imp.accounts.map((a) => `<label class="field"><span class="label">${esc(a.name)} <span class="muted small">· ${a.count} movimientos</span></span>
        <select data-wname="${esc(a.name)}">${opts(a.name)}</select></label>`).join('')}
      <p class="small muted">Las transferencias entre tus cuentas se unen solas. Las entradas sueltas en cuentas con rendimiento se guardan como rendimientos.</p>
      <div class="section-actions"><button class="btn" id="go">Importar</button><button class="btn ghost" id="cancel">Cancelar</button></div>`;
  }

  return {
    html: `${topbar('Importar de Wallet')}${body}`,
    mount(root) {
      root.querySelector('#pick')?.addEventListener('click', () => root.querySelector('#file').click());
      root.querySelector('#file')?.addEventListener('change', async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const { rows, skipped } = W.parseWallet(await f.text());
          if (!rows.length) throw new Error('No encontré movimientos en pesos en el archivo.');
          const accounts = W.summarize(rows);
          const choice = {};
          for (const a of accounts) {
            const same = S.state.accounts.find((x) => x.name.toLowerCase() === a.name.toLowerCase());
            const card = S.state.cards.find((x) => x.name.toLowerCase() === a.name.toLowerCase());
            choice[a.name] = same ? `acc:${same.id}` : card ? `card:${card.id}` : `new:${W.guessType(a.name)}`;
          }
          imp = { rows, skipped, accounts, choice, done: null };
          render();
        } catch (err) {
          root.querySelector('#msg').textContent = err.message || 'No pude leer el archivo.';
        }
      });
      root.querySelectorAll('[data-wname]').forEach((s) => s.addEventListener('change', () => { imp.choice[s.dataset.wname] = s.value; }));
      root.querySelector('#cancel')?.addEventListener('click', () => { imp = null; back(); });
      root.querySelector('#go')?.addEventListener('click', async (e) => {
        e.target.disabled = true;
        const mapping = {};
        const touched = [];
        for (const a of imp.accounts) {
          const v = imp.choice[a.name] || 'skip';
          const [k, id] = [v.split(':')[0], v.split(':').slice(1).join(':')];
          if (k === 'skip') mapping[a.name] = { kind: 'skip' };
          else if (k === 'card') mapping[a.name] = { kind: 'card', cardId: id };
          else if (k === 'acc') { const acc = S.getAccount(id); mapping[a.name] = { kind: 'account', accountId: id, isYield: acc?.type === 'yield' }; touched.push(id); }
          else {
            const acc = await S.saveAccount({ name: a.name.slice(0, 24), type: id, color: COLORS[(S.state.accounts.length + S.state.cards.length) % COLORS.length], opening: 0, fromWallet: true });
            mapping[a.name] = { kind: 'account', accountId: acc.id, isYield: id === 'yield' };
            touched.push(acc.id);
          }
        }
        const r = W.build(imp.rows, mapping, W.importedKeys(S.state));
        await S.importBatch(r);
        imp.done = { counts: r.counts, accountIds: [...new Set(touched)] };
        render();
      });
      root.querySelector('#bal')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const inputs = [...root.querySelectorAll('[data-acc]')].filter((i) => i.value.trim() !== '');
        const vals = inputs.map((i) => [i.dataset.acc, B.parseMoney(i.value)]);
        if (vals.some(([, v]) => Number.isNaN(v))) { root.querySelector('#bal-err').textContent = 'Revisa las cantidades, por ejemplo 1500 o 1500.50'; return; }
        for (const [id, real] of vals) {
          const acc = S.getAccount(id);
          await S.setOpening(id, (acc.opening || 0) + (real - S.balanceOf(id)));
        }
        imp = null;
        toast('Saldos guardados', true);
        location.replace('#/cuentas');
      });
    },
  };
}

// ---------- Gastos e ingresos fijos ----------

const freqText = (r) => (r.freq === 'twice' ? `Dos veces al mes (días ${r.day || 15} y ${r.day2 || 30})`
  : r.freq === 'monthly' ? `Cada mes (día ${r.day || Number(r.start.slice(8, 10))})` : R.FREQS[r.freq]);

/** Nombre de la cuenta o tarjeta de una regla; ok=false si ya no existe o está archivada. */
function recurTarget(r) {
  if (r.cardId) { const c = S.getCard(r.cardId); return { name: c?.name || 'Tarjeta borrada', ok: !!c }; }
  const a = S.getAccount(r.accountId);
  return { name: a?.name || 'Cuenta borrada', ok: !!a && !a.archived };
}

function pendingFixedHtml(d, t) {
  const items = R.pending(d, t).filter(({ rule }) => recurTarget(rule).ok);
  if (!items.length) return '';
  return `<h2>Por confirmar</h2>${items.map(({ rule, date }) => `<div class="panel stack">
      <div class="row between"><div><b>${esc(rule.name)}</b><div class="small muted">${dayHead(date)} · ${esc(recurTarget(rule).name)}</div></div>
        <b class="nowrap ${rule.type === 'income' ? 'pos-text' : 'neg-text'}">${rule.type === 'income' ? '+' : '−'}${B.fmtMoney(rule.amount)}</b></div>
      <div class="btn-row">
        <button class="btn" data-fx="ok" data-rid="${rule.id}" data-date="${date}">Confirmar</button>
        <button class="btn secondary" data-fx="amt" data-rid="${rule.id}" data-date="${date}">Editar</button>
      </div>
      <button class="btn ghost" data-fx="skip" data-rid="${rule.id}" data-date="${date}">Omitir esta vez</button>
    </div>`).join('')}`;
}

/** Para confirmar un fijo con otro monto y/o en otra cuenta (solo esta vez; el movimiento fijo no cambia). */
function fixedEditModal(rule) {
  return new Promise((resolve) => {
    const d = data();
    const income = rule.type === 'income';
    const curCard = rule.cardId || '';
    const curAcc = rule.accountId || '';
    let target = curCard ? { cardId: curCard } : { accountId: curAcc };
    const accs = d.accounts.filter((a) => !a.archived || a.id === curAcc);
    const chips = accs.map((a) => `<button type="button" class="choice" data-acc="${a.id}" aria-pressed="${!curCard && a.id === curAcc}">${badgeFor(a, false, true)}${esc(a.name)}</button>`).join('')
      + (income ? '' : d.cards.map((c) => `<button type="button" class="choice" data-card="${c.id}" aria-pressed="${c.id === curCard}">${badgeFor(c, true, true)}${esc(c.name)} <span class="small muted">(crédito)</span></button>`).join(''));
    const root = document.getElementById('modal-root');
    root.innerHTML = `<div class="modal-backdrop"><div class="modal" role="dialog" aria-modal="true">
        <h3>${esc(rule.name)}</h3>
        <label class="field" id="m-amount"><span class="label">Monto</span>
          <div class="money-input"><span>$</span><input type="text" inputmode="decimal" name="amount" value="${esc((rule.amount / 100).toFixed(2).replace(/\.00$/, ''))}" autocomplete="off"></div>
          <div class="err">Escribe una cantidad válida, por ejemplo 350.50</div></label>
        <div class="field" id="m-acc"><span class="label">${income ? '¿A qué cuenta entró?' : '¿De qué cuenta salió?'}</span><div class="choices">${chips}</div></div>
        <button class="btn" type="button" data-ok>Registrar</button>
        <button class="btn ghost" type="button" data-no>Cancelar</button>
      </div></div>`;
    const close = (v) => { root.innerHTML = ''; resolve(v); };
    const input = root.querySelector('input[name=amount]');
    root.querySelectorAll('[data-acc]').forEach((b) => b.addEventListener('click', () => {
      target = { accountId: b.dataset.acc };
      root.querySelectorAll('[data-acc],[data-card]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }));
    root.querySelectorAll('[data-card]').forEach((b) => b.addEventListener('click', () => {
      target = { cardId: b.dataset.card };
      root.querySelectorAll('[data-acc],[data-card]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }));
    dropdownize(root.querySelector('#m-acc .choices'), 'Elige una cuenta');
    formatAllMoney(root);
    input.addEventListener('input', () => root.querySelector('#m-amount').classList.remove('error'));
    root.querySelector('[data-ok]').addEventListener('click', () => {
      const amount = B.parseMoney(input.value);
      if (!(amount > 0)) { root.querySelector('#m-amount').classList.add('error'); return; }
      close({ amount, target });
    });
    root.querySelector('[data-no]').addEventListener('click', () => close(null));
    root.querySelector('.modal-backdrop').addEventListener('click', (e) => { if (e.target.classList.contains('modal-backdrop')) close(null); });
  });
}

function mountPendingFixed(root) {
  root.querySelectorAll('[data-fx]').forEach((b) => b.addEventListener('click', async () => {
    const { rid, date } = b.dataset;
    const rule = S.getRecurring(rid);
    if (!rule) return;
    if (b.dataset.fx === 'ok') { await S.confirmRecurring(rid, date); toast('Registrado', true); }
    else if (b.dataset.fx === 'skip') { await S.skipRecurring(rid, date); toast('Omitido'); }
    else {
      const r = await fixedEditModal(rule);
      if (!r) return;
      await S.confirmRecurring(rid, date, r.amount, r.target);
      toast('Registrado', true);
    }
    render();
  }));
}

const fixedView = { period: 'month' };
function viewFixed() {
  const d = data();
  const t = today();
  const tot = R.fixedTotals(d, t, fixedView.period);
  const per = fixedView.period === 'week' ? 'a la semana' : 'al mes';
  const summary = d.recurring.length ? `<div class="segmented3 two" style="margin-bottom:.8rem">${[['month', 'Mensual'], ['week', 'Semanal']].map(([k, v]) => `<button class="choice" data-per="${k}" aria-pressed="${fixedView.period === k}">${v}</button>`).join('')}</div>
      <div class="panel">
        <div class="row between"><span class="muted">Ingresos fijos</span><b class="pos-text">+${B.fmtMoney(tot.income)}</b></div>
        <div class="row between" style="margin-top:.4rem"><span class="muted">Gastos fijos</span><b class="neg-text">−${B.fmtMoney(tot.expense)}</b></div>
        <div class="row between" style="margin-top:.6rem;padding-top:.6rem;border-top:1px solid var(--line)"><b>Te queda ${per}</b><b class="${tot.net < 0 ? 'neg-text' : 'pos-text'}">${tot.net < 0 ? '−' : ''}${B.fmtMoney(Math.abs(tot.net))}</b></div>
        <div class="small muted" style="margin-top:.5rem">Es un promedio: un mes tiene entre 4 y 5 semanas.</div>
      </div>` : '';
  const rows = [...d.recurring].sort((a, b) => a.name.localeCompare(b.name, 'es')).map((r) => {
    const tg = recurTarget(r);
    const next = R.nextDate(r, t);
    return `<div class="list-item fx-row"><a class="grow fx-main" href="#/fijo/${r.id}/editar">
      <b>${esc(r.name)}</b><div class="small muted">${esc(freqText(r))} · ${esc(tg.name)}${tg.ok ? '' : ' (no disponible)'}</div>
        <div class="small muted">${next ? `Próximo: ${dayHead(next)}` : 'Terminado'}</div></a>
      <div class="fx-side"><div class="amount ${r.type === 'income' ? 'pos' : 'neg'}">${r.type === 'income' ? '+' : '−'}${B.fmtMoney(r.amount)}</div>
        ${next && tg.ok ? `<a class="fx-now" href="#/fijo/${r.id}/registrar">Registrar ya</a>` : ''}</div></div>`;
  }).join('');
  return {
    html: `${topbar('Movimientos fijos')}
      <p class="muted">Lo que se repite (renta, suscripciones, nómina). Cuando llega la fecha, aparece en Inicio como pendiente y tú lo confirmas. Si se adelantó, toca “Registrar ya”.</p>
      ${summary}
      ${rows ? `<div class="panel tight">${rows}</div>` : '<div class="panel empty"><p>Todavía no tienes movimientos fijos.</p></div>'}
      <div class="section-actions"><a class="btn" href="#/fijo-nuevo">${icon('plus')} Nuevo movimiento fijo</a></div>`,
    mount(root) {
      root.querySelectorAll('[data-per]').forEach((b) => b.addEventListener('click', () => { fixedView.period = b.dataset.per; render(); }));
    },
  };
}

// Registrar un movimiento fijo antes de su fecha (por ejemplo, si te pagaron un día antes)
function viewFixedNow(id) {
  const d = data();
  const rule = S.getRecurring(id);
  if (!rule) return notFound();
  const t = today();
  const pend = R.pending(d, t).filter((x) => x.rule.id === id)[0];
  const occ = pend ? pend.date : R.nextDate(rule, t);
  if (!occ) return { html: `${topbar('Registrar ya')}<div class="panel empty"><p>Este movimiento fijo ya terminó.</p></div>` };
  const income = rule.type === 'income';
  const curCard = rule.cardId || '', curAcc = rule.accountId || '';
  let target = curCard ? { cardId: curCard } : { accountId: curAcc };
  const chips = d.accounts.filter((a) => !a.archived || a.id === curAcc).map((a) => `<button type="button" class="choice" data-acc="${a.id}" aria-pressed="${!curCard && a.id === curAcc}">${badgeFor(a, false, true)}${esc(a.name)}</button>`).join('')
    + (income ? '' : d.cards.map((c) => `<button type="button" class="choice" data-card="${c.id}" aria-pressed="${c.id === curCard}">${badgeFor(c, true, true)}${esc(c.name)} <span class="small muted">(crédito)</span></button>`).join(''));
  return {
    html: `${topbar('Registrar ya')}
      <p class="muted"><b>${esc(rule.name)}</b>: se anota hoy y cuenta como el del ${esc(dayHead(occ))}, así que ese día ya no te lo pedirá en Inicio.</p>
      <form id="f" novalidate>
        <label class="field" id="f-amount"><span class="label">Monto</span>
          <div class="money-input"><span>$</span><input type="text" inputmode="decimal" name="amount" placeholder="0.00" value="${esc((rule.amount / 100).toFixed(2).replace(/\.00$/, ''))}" autocomplete="off"></div>
          <div class="err">Escribe una cantidad válida, por ejemplo 350.50</div></label>
        <div class="field" id="f-acc"><span class="label">${income ? '¿A qué cuenta entró?' : '¿De qué cuenta salió?'}</span><div class="choices">${chips}</div></div>
        <div class="field" id="f-date"><span class="label">Fecha y hora</span>${whenFieldHtml(t, nowTimeStr())}</div>
        <button class="btn" type="submit">Registrar</button>
      </form>`,
    mount(root) {
      const f = root.querySelector('#f');
      root.querySelectorAll('[data-acc]').forEach((b) => b.addEventListener('click', () => {
        target = { accountId: b.dataset.acc };
        root.querySelectorAll('[data-acc],[data-card]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      }));
      root.querySelectorAll('[data-card]').forEach((b) => b.addEventListener('click', () => {
        target = { cardId: b.dataset.card };
        root.querySelectorAll('[data-acc],[data-card]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      }));
      dropdownize(root.querySelector('#f-acc .choices'), 'Elige una cuenta');
      bindWhenField(root);
      formatAllMoney(root);
      f.amount.addEventListener('input', () => root.querySelector('#f-amount').classList.remove('error'));
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const amount = B.parseMoney(f.amount.value);
        if (!(amount > 0)) { root.querySelector('#f-amount').classList.add('error'); f.amount.focus(); return; }
        await S.confirmRecurring(id, occ, amount, target, f.date.value || t, f.time.value || undefined);
        toast('Registrado', true);
        location.hash = '#/';
      });
    },
  };
}

function viewFixedForm(id) {
  const d = data();
  const ex = id ? S.getRecurring(id) : null;
  if (id && !ex) return notFound();
  if (!d.accounts.length && !d.cards.length) {
    return { html: `${topbar('Nuevo movimiento fijo')}<div class="panel empty"><p>Primero crea una cuenta.</p><a class="btn" href="#/cuenta-nueva">${icon('plus')} Crear una cuenta</a></div>` };
  }
  const st = {
    type: ex?.type || 'expense', freq: ex?.freq || 'monthly',
    accountId: ex?.accountId || (!ex && d.accounts.length === 1 && !d.cards.length ? d.accounts[0].id : ''),
    cardId: ex?.cardId || '', category: ex?.category || '', labels: [...(ex?.labels || [])],
  };
  return {
    html: `${topbar(ex ? 'Editar movimiento fijo' : 'Nuevo movimiento fijo')}<div id="ff"></div>`,
    mount(root) {
      const box = root.querySelector('#ff');
      const draw = (keep) => {
        const v = keep || { name: ex?.name || '', amount: ex ? (ex.amount / 100).toFixed(2).replace(/\.00$/, '') : '', start: ex?.start || today(), day: ex?.day || '', day2: ex?.day2 || '' };
        const income = st.type === 'income';
        const cats = sortedCats(st.category && !d.categories.includes(st.category) ? [...d.categories, st.category] : d.categories);
        const chips = d.accounts.filter((a) => !a.archived || a.id === st.accountId).map((a) => `<button type="button" class="choice" data-acc="${a.id}" aria-pressed="${a.id === st.accountId && !st.cardId}">${badgeFor(a, false, true)}${esc(a.name)}</button>`).join('')
          + (income ? '' : d.cards.map((c) => `<button type="button" class="choice" data-card="${c.id}" aria-pressed="${c.id === st.cardId}">${badgeFor(c, true, true)}${esc(c.name)} <span class="small muted">(crédito)</span></button>`).join(''));
        box.innerHTML = `<form id="f" novalidate>
          <div class="field"><div class="choices"><button type="button" class="choice" data-t="expense" aria-pressed="${!income}">Gasto</button><button type="button" class="choice" data-t="income" aria-pressed="${income}">Ingreso</button></div></div>
          <label class="field" id="f-name"><span class="label">Nombre</span><input type="text" name="name" maxlength="30" value="${esc(v.name)}" placeholder="${income ? 'Ej. Nómina' : 'Ej. Renta, Netflix'}" autocomplete="off"><div class="err">Escribe un nombre</div></label>
          <label class="field" id="f-amount"><span class="label">Monto</span><div class="money-input"><span>$</span><input type="text" inputmode="decimal" name="amount" placeholder="0.00" value="${esc(v.amount)}" autocomplete="off"></div><div class="hint">Si cambia de un mes a otro, lo ajustas al confirmar.</div><div class="err">Escribe una cantidad válida</div></label>
          <div class="field" id="f-acc"><span class="label">${income ? '¿A qué cuenta llega?' : '¿De qué cuenta sale?'}</span><div class="choices">${chips}</div><div class="err">Elige una cuenta</div></div>
          <div class="field" id="f-cat"><span class="label">Categoría</span>${catFieldHtml(cats, st.category)}<div class="err">Elige una categoría</div></div>
          <div class="field" id="f-labels"><span class="label">Etiquetas <span class="muted small">(opcional)</span></span><div class="choices"><button type="button" class="choice none" data-label="" aria-pressed="${!st.labels.length}">Sin etiqueta</button>${sortedLabels(d.labels).map((l) => `<button type="button" class="choice" data-label="${esc(l)}" aria-pressed="${st.labels.includes(l)}">${esc(l)}</button>`).join('') || '<span class="muted small">No tienes etiquetas todavía.</span>'}</div></div>
          <label class="field"><span class="label">¿Cada cuándo?</span><select name="freq">${Object.entries(R.FREQS).map(([k, l]) => `<option value="${k}" ${k === st.freq ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
          ${st.freq === 'twice' ? `<div class="row" style="gap:.5rem"><label class="field grow"><span class="label">Primer día</span><input type="text" inputmode="numeric" name="day" maxlength="2" value="${esc(v.day || 15)}"></label>
            <label class="field grow"><span class="label">Segundo día</span><input type="text" inputmode="numeric" name="day2" maxlength="2" value="${esc(v.day2 || 30)}"></label></div>
            <div class="hint" style="margin-top:-.4rem">Si el mes es más corto, se usa su último día.</div>` : ''}
          <div class="field" id="f-date"><span class="label">${st.freq === 'twice' ? 'Empezar a partir de' : 'Primera fecha'}</span>${dateFieldHtml(v.start)}
            ${st.freq === 'monthly' ? '<div class="hint">El día de esta fecha será el día de cada mes.</div>' : ''}<div class="err">Elige una fecha</div></div>
          <div class="section-actions"><button class="btn" type="submit">Guardar</button>${ex ? '<button class="btn danger" type="button" id="del">Borrar</button>' : ''}</div>
        </form>`;
        bind();
      };
      const snap = () => { const f = box.querySelector('#f'); st.category = f.category.value; return { name: f.name.value, amount: f.amount.value, start: f.date.value, day: f.day?.value || '', day2: f.day2?.value || '' }; };
      const bind = () => {
        const f = box.querySelector('#f');
        box.querySelectorAll('[data-t]').forEach((b) => b.addEventListener('click', () => { const k = snap(); st.type = b.dataset.t; if (st.type === 'income') st.cardId = ''; draw(k); }));
        f.freq.addEventListener('change', () => { const k = snap(); st.freq = f.freq.value; draw(k); });
        box.querySelectorAll('[data-acc]').forEach((b) => b.addEventListener('click', () => {
          st.accountId = b.dataset.acc; st.cardId = '';
          box.querySelectorAll('[data-acc],[data-card]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        }));
        box.querySelectorAll('[data-card]').forEach((b) => b.addEventListener('click', () => {
          st.cardId = b.dataset.card; st.accountId = '';
          box.querySelectorAll('[data-acc],[data-card]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
        }));
        box.querySelectorAll('[data-label]').forEach((b) => b.addEventListener('click', () => {
          st.labels = b.dataset.label ? [b.dataset.label] : [];
          box.querySelectorAll('[data-label]').forEach((x) => x.setAttribute('aria-pressed', String(x.dataset.label ? st.labels.includes(x.dataset.label) : !st.labels.length)));
        }));
        bindDateField(box);
        bindCatField(box);
        dropdowns(box, [['#f-acc .choices', 'Elige una cuenta'], ['#f-labels .choices', 'Sin etiqueta', { names: true }]]);
        f.addEventListener('submit', async (e) => {
          e.preventDefault();
          const k = snap();
          const amount = B.parseMoney(k.amount);
          const bad = (sel) => { box.querySelector(sel).classList.add('error'); return false; };
          let ok = true;
          if (!k.name.trim()) ok = bad('#f-name');
          if (!(amount > 0)) ok = bad('#f-amount');
          if (!st.accountId && !st.cardId) ok = bad('#f-acc');
          if (!st.category) ok = bad('#f-cat');
          if (!k.start) ok = bad('#f-date');
          const day = k.day ? Number(k.day) : 0, day2 = k.day2 ? Number(k.day2) : 0;
          if (st.freq === 'twice' && !(day >= 1 && day <= 31 && day2 >= 1 && day2 <= 31)) { toast('Los días deben ser del 1 al 31'); ok = false; }
          if (!ok) { box.querySelector('.error')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
          const rule = {
            ...(ex ? { id: ex.id, done: ex.done || [], ts: ex.ts } : {}),
            name: k.name.trim(), type: st.type, amount, category: st.category, freq: st.freq, start: k.start,
            ...(st.cardId ? { cardId: st.cardId } : { accountId: st.accountId }),
            ...(st.labels.length ? { labels: st.labels } : {}),
            ...(st.freq === 'twice' ? { day, day2 } : st.freq === 'monthly' ? { day: Number(k.start.slice(8, 10)) } : {}),
          };
          await S.saveRecurring(rule);
          toast('Movimiento fijo guardado', true);
          back();
        });
        box.querySelector('#del')?.addEventListener('click', async () => {
          if (await confirmModal({ title: `¿Borrar ${ex.name}?`, text: 'Deja de avisarte (tendrás unos segundos para deshacerlo). Los movimientos que ya registraste no se borran.', ok: 'Sí, borrar', danger: true })) {
            back(); await deleteWithUndo('recurring', ex.id, S.deleteRecurring);
          }
        });
      };
      draw();
    },
  };
}

function viewSettings() {
  const s = data().settings;
  imp = null;
  return {
    tab: 'mas',
    html: `${topbar('Ajustes', { backBtn: false })}
      <h2>Categorías</h2>
      <a class="panel" href="#/categorias"><div class="row between"><span>Categorías de gastos</span><span class="chev">${icon('chevR')}</span></div></a>
      <a class="panel" href="#/presupuestos"><div class="row between"><span>Presupuestos mensuales</span><span class="chev">${icon('chevR')}</span></div></a>
      <a class="panel" href="#/etiquetas"><div class="row between"><span>Etiquetas</span><span class="chev">${icon('chevR')}</span></div></a>

      <h2>Fijos</h2>
      <a class="panel" href="#/fijos"><div class="row between"><span>Movimientos fijos (renta, suscripciones, nómina)</span><span class="chev">${icon('chevR')}</span></div></a>

      <h2>Importar</h2>
      <a class="panel" href="#/importar"><div class="row between"><span>Importar historial de Wallet</span><span class="chev">${icon('chevR')}</span></div></a>

      <h2>Seguridad</h2>
      <div class="panel stack" id="sec"></div>

      <h2>Respaldo</h2>
      <div class="panel stack">
        <p>Guarda una copia de todos tus datos. Si cambias de celular, la recuperas aquí.</p>
        <p class="small muted">Último respaldo: <b>${s.lastBackup ? B.fmtDate(s.lastBackup, { year: true }) : 'nunca'}</b></p>
        <button class="btn" id="backup">${icon('save')} Guardar respaldo</button>
        <button class="btn secondary" id="restore">${icon('folder')} Recuperar un respaldo</button>
        <input type="file" id="restore-file" accept="application/json,.json" hidden>
        <p class="small muted">Tip: al guardar, elige “Guardar en Archivos” para que quede en tu iCloud Drive.</p>
      </div>

      <p class="center small muted" style="margin-top:2rem">Odie Gastos · versión ${APP_VERSION}</p>`,
    mount(root) {
      const drawSec = async () => {
        const box = root.querySelector('#sec');
        if (!box) return;
        const on = K.isEnabled();
        const faceOk = on && await K.faceIdAvailable();
        box.innerHTML = `<div class="switch-row"><span>Bloquear la app con PIN</span><button type="button" class="switch" id="lk-on" role="switch" aria-checked="${on}" aria-label="Bloquear la app"></button></div>
          ${on ? `${faceOk ? `<div class="switch-row"><span>Entrar con Face ID</span><button type="button" class="switch" id="lk-face" role="switch" aria-checked="${K.hasFaceId()}" aria-label="Face ID"></button></div>` : ''}
          <div><span class="small muted">Bloquear al salir de la app</span>
            <div class="choices" style="margin-top:.4rem">${K.DELAYS.map(([sec, t]) => `<button type="button" class="choice" data-delay="${sec}" aria-pressed="${K.getDelay() === sec}">${t}</button>`).join('')}</div></div>
          <button type="button" class="btn secondary" id="lk-pin">Cambiar PIN</button>
          <p class="small muted">Si olvidas el PIN y no puedes usar Face ID, tendrías que borrar la app y se perderían tus datos. Guarda respaldos seguido.</p>` : '<p class="small muted">Pide un PIN de 6 dígitos (y Face ID, si quieres) cada vez que abres la app.</p>'}`;
        box.querySelector('#lk-on').addEventListener('click', async () => {
          if (on) {
            if (await confirmModal({ title: '¿Quitar el bloqueo?', text: 'La app volverá a abrir sin pedir PIN ni Face ID.', ok: 'Sí, quitar' })) { K.disable(); toast('Bloqueo desactivado', true); }
          } else if (await K.enable()) {
            toast('Bloqueo activado', true);
            if (await K.faceIdAvailable() && await confirmModal({ title: '¿Activar Face ID?', text: 'Podrás entrar con Face ID. El PIN siempre queda como respaldo.', ok: 'Activar Face ID', cancel: 'Ahora no' })) {
              try { await K.registerFaceId(); toast('Face ID activado', true); } catch { toast('No se pudo activar Face ID. Quedó solo el PIN.'); }
            }
          }
          drawSec();
        });
        box.querySelector('#lk-face')?.addEventListener('click', async () => {
          if (K.hasFaceId()) { K.removeFaceId(); toast('Face ID desactivado', true); }
          else { try { await K.registerFaceId(); toast('Face ID activado', true); } catch { toast('No se pudo activar Face ID'); } }
          drawSec();
        });
        box.querySelectorAll('[data-delay]').forEach((b) => b.addEventListener('click', () => { K.setDelay(Number(b.dataset.delay)); drawSec(); }));
        box.querySelector('#lk-pin')?.addEventListener('click', async () => { if (await K.changePin()) toast('PIN cambiado', true); });
      };
      drawSec();
      root.querySelector('#backup').addEventListener('click', async () => {
        const json = JSON.stringify({ app: 'odie-gastos', exportedAt: new Date().toISOString(), ...S.state }, null, 2);
        try {
          await N.shareFile(`odie-gastos-respaldo-${today()}.json`, json, 'application/json');
          await S.saveSettings({ lastBackup: today() });
          render();
          toast('Respaldo listo', true);
        } catch (err) {
          if (!/cancel|abort/i.test(String(err))) toast('No se pudo guardar el respaldo');
        }
      });
      const fileInput = root.querySelector('#restore-file');
      root.querySelector('#restore').addEventListener('click', () => fileInput.click());
      fileInput.addEventListener('change', async () => {
        const file = fileInput.files[0];
        if (!file) return;
        try {
          const parsed = JSON.parse(await file.text());
          if (!S.validateBackup(parsed)) throw new Error('formato');
          const n = parsed.cards.length;
          const ok = await confirmModal({
            title: '¿Recuperar este respaldo?',
            text: `Tiene ${n} tarjeta(s) y ${parsed.expenses.length + (parsed.msi || []).length} gasto(s). Lo que tienes ahora en la app se reemplaza.`,
            ok: 'Sí, recuperar',
          });
          if (!ok) return;
          delete parsed.app; delete parsed.exportedAt;
          await S.replaceAll(parsed);
          toast('Respaldo recuperado', true);
          location.replace('#/');
        } catch {
          toast('Ese archivo no es un respaldo válido');
        } finally {
          fileInput.value = '';
        }
      });
    },
  };
}

function notFound() {
  return { html: `${topbar('No encontrado')}<div class="panel empty"><p>Esto ya no existe.</p><a class="btn" href="#/">Ir al inicio</a></div>` };
}

// ---------- Router ----------

function route() {
  const hash = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = hash.split('?');
  const q = new URLSearchParams(qs || '');
  const p = path.split('/').filter(Boolean);

  // Los filtros de Movimientos solo se conservan mientras estás ahí o editando uno de sus movimientos
  if (p[0] !== 'movimientos' && p[0] !== 'mov') { mf = { q: '', type: '', acc: '', cat: '', label: '', from: '', to: '' }; mfOpen = false; mfSeen = ''; movLimit = 60; }
  if (p.length === 0 || p[0] === 'gastos') return viewHome();
  if (p[0] === 'movimientos') return viewMovements(q);
  if (p[0] === 'reportes') return viewReports();
  if (p[0] === 'cuentas' || p[0] === 'tarjetas') return viewAccounts();
  if (p[0] === 'cuenta-nueva') return viewAccountForm();
  if (p[0] === 'cuenta' && p[2] === 'editar') return viewAccountForm(p[1]);
  if (p[0] === 'cuenta') return viewAccount(p[1]);
  if (p[0] === 'mov-nuevo') return viewMovForm({ q });
  if (p[0] === 'mov' && p[2] === 'editar') return viewMovForm({ id: p[1], q });
  if (p[0] === 'etiquetas') return viewCategories('etiquetas');
  if (p[0] === 'importar') return viewImport();
  if (p[0] === 'fijos') return viewFixed();
  if (p[0] === 'fijo-nuevo') return viewFixedForm();
  if (p[0] === 'fijo' && p[2] === 'editar') return viewFixedForm(p[1]);
  if (p[0] === 'fijo' && p[2] === 'registrar') return viewFixedNow(p[1]);
  if (p[0] === 'tarjeta-nueva') return viewCardForm();
  if (p[0] === 'tarjeta' && p[2] === 'editar') return viewCardForm(p[1]);
  if (p[0] === 'tarjeta' && p[2] === 'corte') return viewStatement(p[1], p[3]);
  if (p[0] === 'tarjeta') return viewCard(p[1]);
  if (p[0] === 'pagar') return viewPay(p[1], p[2]);
  if (p[0] === 'gasto-nuevo') {
    const v = viewExpenseForm({ cardId: q.get('card') });
    if (q.get('msi')) { const m = v.mount; v.mount = (root) => { m?.(root); root.querySelector('[data-type="msi"]')?.click(); }; }
    return v;
  }
  if (p[0] === 'gasto' && p[2] === 'editar') return viewExpenseForm({ expenseId: p[1] });
  if (p[0] === 'msi' && p[2] === 'editar') return viewExpenseForm({ msiId: p[1] });
  if (p[0] === 'msi') return viewMsiList();
  if (p[0] === 'grafica') return viewSpendingChart();
  if (p[0] === 'saldo') return viewBalanceTrend();
  if (p[0] === 'uso') return viewCreditUsage(p[1]);
  if (p[0] === 'presupuestos') return viewBudgets();
  if (p[0] === 'categorias') return viewCategories();
  if (p[0] === 'ajustes') return viewSettings();
  return notFound();
}

function tabbarHtml(tab) {
  const item = (key, href, ic, label) => `<a href="${href}" ${tab === key ? 'aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`;
  return `<div class="tabs">
    ${item('inicio', '#/', 'house', 'Inicio')}
    ${item('mov', '#/movimientos', 'list', 'Movimientos')}
    <a class="plus" href="#/mov-nuevo" aria-label="Nuevo movimiento"><span class="circle">${icon('plus')}</span></a>
    ${item('cuentas', '#/cuentas', 'wallet', 'Cuentas')}
    ${item('mas', '#/ajustes', 'gear', 'Ajustes')}
  </div>`;
}

function render() {
  const view = route();
  app.innerHTML = view.html;
  const bar = document.getElementById('tabbar');
  bar.hidden = !view.tab;
  document.body.classList.toggle('has-tabbar', !!view.tab);
  if (view.tab) bar.innerHTML = tabbarHtml(view.tab);
  setTimeout(() => formatAllMoney(app), 0);
  app.querySelectorAll('[data-back]').forEach((b) => b.addEventListener('click', () => back()));
  view.mount?.(app);
}

window.addEventListener('hashchange', () => {
  trackNav();
  document.getElementById('modal-root').innerHTML = '';
  render();
  window.scrollTo(0, 0);
});

// ---------- Arranque ----------

(async function start() {
  document.documentElement.style.fontSize = '17px'; // letra pequeña fija (antes era ajustable)
  K.init();
  initSwipe();
  // Botón "Borrar" de las filas deslizables (con aviso para deshacer)
  document.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-del-mov]');
    if (!b) return;
    const [kind, id] = b.dataset.delMov.split(':');
    const map = { tx: ['txs', S.deleteTx], cc: ['expenses', S.deleteExpense], msi: ['msi', S.deleteMsi], cardpay: ['payments', S.deletePayment] }[kind];
    if (!map) return;
    await deleteWithUndo(map[0], id, map[1], kind === 'cardpay' ? 'Pago quitado' : 'Borrado');
    render();
  });
  await S.load();
  if (!location.hash) location.replace('#/');
  trackNav();
  render();
  // Al volver a la app se refresca la pantalla, pero no si estás llenando un formulario o hay una ventana abierta (se borraría lo escrito)
  N.onResume(() => {
    if (app.querySelector('form') || document.getElementById('modal-root')?.children.length) return;
    render();
  });
  N.requestPersistentStorage();
  N.registerServiceWorker();
})();

// Para pruebas desde la consola del navegador
window.__miAyudante = { S, B };

// Deslizar desde el borde izquierdo hacia la derecha = regresar (igual que el botón de la flecha).
(() => {
  let t = null;
  const EDGE = 32, DIST = 70;
  document.addEventListener('touchstart', (e) => {
    const p = e.touches[0];
    const open = document.getElementById('modal-root')?.children.length;
    t = e.touches.length === 1 && p.clientX <= EDGE && !open && document.querySelector('[data-back]')
      ? { x: p.clientX, y: p.clientY } : null;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!t) return;
    const p = e.changedTouches[0], dx = p.clientX - t.x, dy = Math.abs(p.clientY - t.y);
    t = null;
    if (dx >= DIST && dy < dx * 0.6) back();
  }, { passive: true });
  document.addEventListener('touchcancel', () => { t = null; }, { passive: true });
})();
