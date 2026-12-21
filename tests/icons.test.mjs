import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OLD_ICON_MAP, SUGGESTED_ICONS, PICKER_ICONS, icon } from '../www/js/icons.js';
import catalog from '../www/js/icons-catalog.js';

test('todos los íconos sugeridos y los del mapa de migración existen en el catálogo de Tabler', () => {
  for (const n of [...SUGGESTED_ICONS, ...PICKER_ICONS, ...Object.values(OLD_ICON_MAP)]) assert.ok(catalog[n], `falta ${n}`);
  assert.ok(Object.keys(catalog).length > 5000);
});
test('icon() dibuja Tabler (contorno) y usa uno genérico si el nombre no existe', () => {
  assert.match(icon('ti:dog'), /stroke="currentColor"/);
  assert.equal(icon('ti:no-existe-xyz'), icon('ti:tag'));
  assert.throws(() => icon('no-existe-ui'));
});
