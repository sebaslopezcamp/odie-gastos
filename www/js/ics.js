// Genera un archivo de calendario (.ics) con el corte y la fecha límite de pago de cada tarjeta.
// Lógica pura (sin pantalla) para poder probarla con node. Cada evento tiene un UID fijo, así que
// si el archivo se vuelve a abrir, el calendario actualiza los eventos en vez de duplicarlos.
import * as B from './billing.js';

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const compact = (iso) => iso.replace(/-/g, '');

/** Partes de una línea larga a 75 caracteres, como pide el estándar. */
function fold(line) {
  const out = [];
  let rest = line;
  while (rest.length > 74) { out.push(rest.slice(0, 74)); rest = ' ' + rest.slice(74); }
  out.push(rest);
  return out.join('\r\n');
}

/** Aviso a las 9:00 del día (fecha - daysBefore). Los eventos de todo el día empiezan a las 00:00. */
function alarm(daysBefore, text) {
  const trigger = daysBefore === 0 ? 'PT9H' : `-P${daysBefore - 1}DT15H`;
  return ['BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${esc(text)}`, `TRIGGER:${trigger}`, 'END:VALARM'];
}

export function buildIcs(data, today, { months = 12, now = new Date() } = {}) {
  const rd = Math.max(0, data.settings?.reminderDays ?? 3);
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Odie Gastos//ES', 'CALSCALE:GREGORIAN', 'X-WR-CALNAME:Odie Gastos'];

  const event = (uid, day, title, desc, alarms) => {
    lines.push('BEGIN:VEVENT', `UID:${uid}@odie-gastos`, `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compact(day)}`, `DTEND;VALUE=DATE:${compact(B.addDays(day, 1))}`,
      `SUMMARY:${esc(title)}`, `DESCRIPTION:${esc(desc)}`, 'TRANSP:TRANSPARENT', ...alarms, 'END:VEVENT');
  };

  const { y, m } = B.parseDate(today);
  for (const card of data.cards) {
    for (let i = 0; i < months; i++) {
      const cutoff = B.cutoffInMonth(card, y, m + i);
      const due = B.dueDateFor(card, cutoff);
      if (due < today) continue;
      if (cutoff >= today) {
        event(`${card.id}-${cutoff}-corte`, cutoff, `Corte de ${card.name}`,
          'Hoy corta la tarjeta. Abre Odie para ver cuánto te toca pagar.', []);
      }
      const warn = `Fecha límite de ${card.name}: ${B.fmtDate(due, { weekday: true })}. Abre Odie para ver el monto.`;
      const alarms = [...(rd > 0 ? alarm(rd, `Faltan ${rd} día${rd === 1 ? '' : 's'} para pagar ${card.name}`) : []), ...alarm(0, `Hoy es el último día para pagar ${card.name}`)];
      event(`${card.id}-${cutoff}-pago`, due, `Pagar ${card.name}`, warn, alarms);
    }
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
