import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CATEGORIES } from '../www/js/categories.js';
import { DEFAULT_CATEGORY_ICON, categoryIconName } from '../www/js/category-icons.js';
import { SUGGESTED_ICONS } from '../www/js/icons.js';

test('todas las categorías base tienen ícono de la lista', () => {
  for (const c of DEFAULT_CATEGORIES) {
    assert.ok(DEFAULT_CATEGORY_ICON[c], `falta ícono para ${c}`);
    assert.ok(SUGGESTED_ICONS.includes(DEFAULT_CATEGORY_ICON[c]), `ícono fuera de la lista: ${c}`);
  }
});
test('el ícono elegido gana al de la lista base; una categoría propia usa uno genérico', () => {
  assert.equal(categoryIconName({ categoryIcons: {} }, 'Fuel'), 'gas-station');
  assert.equal(categoryIconName({ categoryIcons: { Fuel: 'gift' } }, 'Fuel'), 'gift');
  assert.equal(categoryIconName({}, 'Mi categoría'), 'tag');
});
