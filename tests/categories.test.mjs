import test from 'node:test';
import assert from 'node:assert/strict';
import * as C from '../www/js/categories.js';

const fresh = () => ({
  categories: ['Súper', 'Luz / agua / gas', 'Otro'],
  expenses: [{ id: 'e1', category: 'Luz / agua / gas' }, { id: 'e2', category: 'Súper' }],
  msi: [{ id: 'm1', category: 'Súper' }],
});

test('"Servicios" es la categoría por defecto en lugar de "Luz / agua / gas"', () => {
  assert.ok(C.DEFAULT_CATEGORIES.includes('Servicios'));
  assert.ok(!C.DEFAULT_CATEGORIES.includes('Luz / agua / gas'));
});

test('migración de datos viejos: Luz / agua / gas -> Servicios (lista y gastos)', () => {
  const s = fresh();
  C.migrateLegacy(s);
  assert.deepEqual(s.categories, ['Súper', 'Servicios', 'Otro']);
  assert.equal(s.expenses[0].category, 'Servicios');
  // Si ya existía "Servicios", no se duplica
  const s2 = { ...fresh(), categories: ['Servicios', 'Luz / agua / gas', 'Otro'] };
  C.migrateLegacy(s2);
  assert.deepEqual(s2.categories, ['Servicios', 'Otro']);
});

test('validación de nombres', () => {
  const list = ['Súper', 'Casa'];
  assert.equal(C.nameError(list, '   '), 'Escribe un nombre');
  assert.match(C.nameError(list, 'x'.repeat(25)), /Máximo/);
  assert.match(C.nameError(list, 'casa'), /Ya existe/);       // sin importar mayúsculas
  assert.match(C.nameError(list, '  SÚPER '), /Ya existe/);
  assert.equal(C.nameError(list, 'Mascotas'), '');
  assert.equal(C.nameError(list, 'casa', 'Casa'), '');          // renombrar solo mayúsculas está bien
});

test('las categorías nuevas se agregan antes de "Otro"', () => {
  assert.deepEqual(C.insertCategory(['Súper', 'Otro'], '  Mascotas '), ['Súper', 'Mascotas', 'Otro']);
  assert.deepEqual(C.insertCategory(['Súper'], 'Salud'), ['Súper', 'Salud']);
});

test('renombrar cambia la lista y los gastos que la usaban', () => {
  const s = fresh();
  C.applyRename(s, 'Súper', 'Despensa');
  assert.deepEqual(s.categories, ['Despensa', 'Luz / agua / gas', 'Otro']);
  assert.equal(s.expenses[1].category, 'Despensa');
  assert.equal(s.msi[0].category, 'Despensa');
});

test('cuántos gastos usan una categoría', () => {
  assert.equal(C.usage(fresh(), 'Súper'), 2);
  assert.equal(C.usage(fresh(), 'Casa'), 0);
});
