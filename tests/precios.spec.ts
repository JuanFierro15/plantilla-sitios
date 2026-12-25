import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { precios, validarPrecios } from '../src/lib/precios.ts';

const RESTAURANTE = [
  { id: 'asado', nombre: 'Asado huilense', detalle: 'con insulso, arepa y yuca', precio: 34000 },
  { id: 'compartir', nombre: 'Asado para compartir', detalle: 'para 3 personas', precio: 95000 },
  { id: 'costilla', nombre: 'Costilla al horno de leña', detalle: null, precio: 36000 },
  { id: 'sancocho', nombre: 'Sancocho de gallina', detalle: 'solo los domingos', precio: 32000 },
  { id: 'infantil', nombre: 'Plato infantil', detalle: null, precio: 18000 },
  { id: 'envueltos', nombre: 'Envueltos de maíz', detalle: '2 unidades', precio: 8000 },
  { id: 'cholupa', nombre: 'Jugo de cholupa', detalle: null, precio: 9000 },
  { id: 'limonada', nombre: 'Limonada de panela', detalle: 'la jarra', precio: 16000 },
];
const BARBERIA = [
  { id: 'corte', nombre: 'Corte', precio: 20000, minutos: 40, detalle: null },
  { id: 'corte-y-barba', nombre: 'Corte y barba', precio: 32000, minutos: 60, detalle: null },
  { id: 'barba', nombre: 'Barba', precio: 15000, minutos: 25, detalle: null },
  { id: 'corte-de-nino', nombre: 'Corte de niño', precio: 18000, minutos: 40, detalle: 'hasta 10 años' },
  { id: 'cejas', nombre: 'Cejas', precio: 8000, minutos: 10, detalle: null },
];

const BUENO = { id: 'uno', nombre: 'Uno', detalle: null, precio: 1000 };
const OTRO = { id: 'dos-2', nombre: 'Dos', detalle: 'con todo', precio: 2000, minutos: 30 };

function rechaza(datos: unknown, mensaje: string, caso: string): void {
  expect(() => validarPrecios(datos), caso).toThrow(new Error(mensaje));
}

const SEGUNDO = 'src/lib/precios.json: el elemento "dos-2" (posición 2), campo';
const MALO_PRECIO = 'debe ser un número entero desde 1000, sin comillas, puntos ni signo de pesos.';
const MALO_MINUTOS =
  'debe ser un número entero desde 1, sin comillas; si no aplica, quita el campo.';
const NO_EXISTE =
  'ese campo no existe; los campos son id, nombre, detalle, precio y, si aplica, minutos.';

test('P1. validarPrecios acepta una lista vacía y las de los dos pilotos, sin cambiarlas', () => {
  for (const lista of [[], RESTAURANTE, BARBERIA]) {
    expect(validarPrecios(structuredClone(lista))).toStrictEqual(lista);
  }
});

test('P2. validarPrecios acepta los valores límite', () => {
  const lista = [
    { ...BUENO, id: 'az-09', precio: 1000, minutos: 1 },
    { ...BUENO, id: '2-por-1', precio: 9007199254740991 },
  ];
  expect(validarPrecios(structuredClone(lista))).toStrictEqual(lista);
});

test('P3. validarPrecios rechaza un precio que no sea un entero desde 1000', () => {
  // 25.000 y 999.000 son lo que JSON lee cuando se escribe el punto de miles.
  for (const texto of [
    '0',
    '1',
    '25.000',
    '999',
    '999.000',
    '-1',
    '-34000',
    '1000.5',
    '"34000"',
    '"$34.000"',
    'null',
    '9007199254740992',
    '1e999',
  ]) {
    const precio = JSON.parse(texto) as unknown;
    rechaza([BUENO, { ...OTRO, precio }], `${SEGUNDO} "precio": ${MALO_PRECIO}`, texto);
  }
});

test('P4. validarPrecios rechaza unos minutos que no sean un entero desde 1', () => {
  for (const minutos of [0, -1, 1.5, '30', null, 2 ** 53]) {
    rechaza(
      [BUENO, { ...OTRO, minutos }],
      `${SEGUNDO} "minutos": ${MALO_MINUTOS}`,
      String(minutos),
    );
  }
});

test('P5. validarPrecios rechaza un nombre o un detalle vacío, con espacios o que no sea texto', () => {
  for (const valor of ['', '   ', ' Dos', 'Dos ', 'Dos\n', 5]) {
    rechaza(
      [BUENO, { ...OTRO, nombre: valor }],
      `${SEGUNDO} "nombre": debe ser un texto, sin espacios al inicio ni al final.`,
      `nombre ${valor}`,
    );
    rechaza(
      [BUENO, { ...OTRO, detalle: valor }],
      `${SEGUNDO} "detalle": debe ser un texto sin espacios al inicio ni al final, o null.`,
      `detalle ${valor}`,
    );
  }
  rechaza(
    [BUENO, { ...OTRO, nombre: null }],
    `${SEGUNDO} "nombre": debe ser un texto, sin espacios al inicio ni al final.`,
    'nombre null',
  );
});

test('P6. validarPrecios nombra por su posición el elemento con un id mal escrito', () => {
  for (const id of ['', 'Dos', 'doS', 'dós', 'dos tres', ' dos', 'dos ', 'dos\n', 'dos_tres', 5, null]) {
    rechaza(
      [BUENO, { ...OTRO, id }],
      'src/lib/precios.json: el elemento en la posición 2, campo "id": debe ir en minúsculas sin tilde, solo con letras, dígitos y guiones.',
      JSON.stringify(id),
    );
  }
});

test('P7. validarPrecios rechaza un id repetido, también si es el último', () => {
  rechaza(
    [BUENO, OTRO, { ...OTRO, id: 'tres' }, OTRO],
    'src/lib/precios.json: el elemento "dos-2" (posición 4), campo "id": está repetido; ya lo usa el elemento en la posición 2.',
    'repetido',
  );
});

test('P8. validarPrecios rechaza un campo que no existe y cada uno que falta', () => {
  const { precio, ...sinPrecio } = OTRO;
  rechaza([BUENO, { ...sinPrecio, precioo: precio }], `${SEGUNDO} "precioo": ${NO_EXISTE}`, 'precioo');
  rechaza([BUENO, { ...OTRO, foto: 'a.jpg' }], `${SEGUNDO} "foto": ${NO_EXISTE}`, 'foto');
  for (const campo of ['nombre', 'detalle', 'precio']) {
    const sinCampo = Object.fromEntries(Object.entries(OTRO).filter(([clave]) => clave !== campo));
    rechaza([BUENO, sinCampo], `${SEGUNDO} "${campo}": falta este campo.`, campo);
  }
  rechaza(
    [BUENO, { nombre: 'Dos', detalle: null, precio: 2000 }],
    'src/lib/precios.json: el elemento en la posición 2, campo "id": falta este campo.',
    'id',
  );
});

test('P9. validarPrecios rechaza lo que no es una lista y un elemento que no es un objeto', () => {
  for (const datos of [{}, { precios: [BUENO] }, null, 'precios', 5]) {
    rechaza(
      datos,
      'src/lib/precios.json: los precios deben ser una lista; si no hay, va vacía: [].',
      JSON.stringify(datos),
    );
  }
  for (const elemento of [null, [], 'corte', 5]) {
    rechaza(
      [BUENO, elemento],
      'src/lib/precios.json: el elemento en la posición 2 debe tener los campos id, nombre, detalle, precio y, si aplica, minutos.',
      JSON.stringify(elemento),
    );
  }
});

test('P10. precios trae lo que dice precios.json', () => {
  expect(precios).toEqual(JSON.parse(readFileSync('src/lib/precios.json', 'utf8')));
});

test('P11. Al cargar precios.ts con Node se revisa el archivo: uno mal escrito lo detiene', () => {
  const carpeta = mkdtempSync(path.join(tmpdir(), 'precios-'));
  try {
    copyFileSync('src/lib/precios.ts', path.join(carpeta, 'precios.ts'));
    const cargar = (contenido: string) => {
      writeFileSync(path.join(carpeta, 'precios.json'), contenido);
      return spawnSync(
        process.execPath,
        [
          '--input-type=module',
          '-e',
          'const { precios } = await import(process.argv[1]);' +
            'process.stdout.write(JSON.stringify(precios));',
          pathToFileURL(path.join(carpeta, 'precios.ts')).href,
        ],
        { encoding: 'utf8', timeout: 30_000 },
      );
    };

    const bueno = cargar(JSON.stringify([OTRO]));
    expect(bueno.status, bueno.stderr).toBe(0);
    expect(JSON.parse(bueno.stdout)).toEqual([OTRO]);

    const malo = cargar('[{ "id": "corte", "nombre": "Corte", "detalle": null, "precio": 25.000 }]');
    expect(malo.status).not.toBe(0);
    expect(malo.stderr).toContain(
      `src/lib/precios.json: el elemento "corte" (posición 1), campo "precio": ${MALO_PRECIO}`,
    );
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});
