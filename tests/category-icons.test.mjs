import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CATEGORIES } from '../www/js/categories.js';
import { DEFAULT_CATEGORY_ICON, CATEGORY_PICKER, categoryIconName } from '../www/js/category-icons.js';

test('todas las categorías base tienen ícono de la lista', () => {
  for (const c of DEFAULT_CATEGORIES) {
    assert.ok(DEFAULT_CATEGORY_ICON[c], `falta ícono para ${c}`);
    assert.ok(CATEGORY_PICKER.includes(DEFAULT_CATEGORY_ICON[c]), `ícono fuera de la lista: ${c}`);
  }
});
test('el ícono elegido gana al de la lista base; una categoría propia usa uno genérico', () => {
  assert.equal(categoryIconName({ categoryIcons: {} }, 'Fuel'), 'fuel-pump');
  assert.equal(categoryIconName({ categoryIcons: { Fuel: 'gift' } }, 'Fuel'), 'gift');
  assert.equal(categoryIconName({}, 'Mi categoría'), 'tag');
  assert.equal(categoryIconName({ categoryIcons: { X: 'no-existe' } }, 'X'), 'tag');
});
