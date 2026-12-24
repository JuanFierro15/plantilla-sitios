import { test, expect } from '@playwright/test';
import { identificador } from '../../scripts/identificador.mjs';

for (const [caso, nombre, esperado] of [
  ['tildes y símbolos', 'Panadería & Café La Espiga', 'panaderia-cafe-la-espiga'],
  ['eñe, espacios seguidos y punto', 'Ñandú  2.0', 'nandu-2-0'],
  ['tildes ya separadas de la letra', 'Cafe\u0301 Uno', 'cafe-uno'],
  ['símbolos en los extremos', '¡Hola, Neiva!', 'hola-neiva'],
  ['un solo carácter', 'Ñ', 'n'],
  [
    '40 caracteres exactos',
    'abcdefghij abcdefghij abcdefghij abcdefg',
    'abcdefghij-abcdefghij-abcdefghij-abcdefg',
  ],
  [
    '41 caracteres',
    'abcdefghij abcdefghij abcdefghij abcdefgh',
    'abcdefghij-abcdefghij-abcdefghij-abcdefg',
  ],
  [
    'el corte a 40 cae justo después de un guion',
    'abcdefghij abcdefghij abcdefghij abcdef ghi',
    'abcdefghij-abcdefghij-abcdefghij-abcdef',
  ],
]) {
  test(`ID1. Nombre del paquete con ${caso}`, () => {
    expect(identificador(nombre)).toBe(esperado);
  });
}

for (const nombre of ['¡¡!!', '🥐', '']) {
  test(`ID2. Un nombre sin letras ni números se rechaza: "${nombre}"`, () => {
    expect(() => identificador(nombre)).toThrow(
      /no tiene letras ni números para nombrar el paquete: corrígelo en src\/lib\/negocio\.ts\./,
    );
  });
}
