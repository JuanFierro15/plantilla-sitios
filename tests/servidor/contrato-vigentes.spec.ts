// Corre scripts/vigentes.mjs con la lista de casos que comparte con
// ContratoVigentesTest.php: una diferencia entre los dos validadores hace
// fallar una de las dos pruebas.
import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = path.join(raiz, 'scripts', 'vigentes.mjs');
const fixtures = path.join(raiz, 'tests', 'servidor', 'fixtures');
const legalFixture = path.join(fixtures, 'legal');

interface Caso {
  caso: string;
  valor: unknown;
}

type Seccion = 'versiones' | 'casillas' | 'servicios' | 'ids' | 'etiquetas';

const contrato = JSON.parse(
  readFileSync(path.join(fixtures, 'contrato-vigentes.json'), 'utf8'),
) as Record<Seccion, { validos: Caso[]; invalidos: Caso[] }>;

const DOCUMENTOS = ['terminos', 'datos-personales'];
const CASILLAS = ['terminos', 'datos', 'publicidad'];
const POSICIONES = [0, 1, 2];

const CASILLAS_BASE: Record<string, unknown> = {
  terminos: 'Acepto los términos',
  datos: 'Autorizo mis datos',
  publicidad: 'Quiero novedades',
};
const SERVICIOS_BASE = { faro: 'Faro' };

// Rechazos que no llevan el mensaje general de su sección.
const CASILLAS_LARGAS = new Set(['301 caracteres', '301 emojis']);
const IDS_RESERVADOS = new Set<unknown>(['pqr', 'datos-personales']);

const temporales: string[] = [];

function temporal(): string {
  const base = path.join(raiz, 'test-results');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(path.join(base, 'contrato-vigentes-'));
  temporales.push(dir);
  return dir;
}

test.afterEach(() => {
  while (temporales.length > 0) {
    const dir = temporales.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function correr(origen: string, casillas: unknown, servicios: unknown) {
  const dir = temporal();
  const formulario = path.join(dir, 'formulario.json');
  const salida = path.join(dir, 'salida.json');
  writeFileSync(formulario, JSON.stringify({ casillas, servicios }), 'utf8');
  writeFileSync(salida, 'contenido previo', 'utf8');
  const resultado = spawnSync(
    process.execPath,
    [
      script,
      '--origen',
      origen,
      '--fecha',
      '2026-03-01',
      '--formulario',
      formulario,
      '--salida',
      salida,
    ],
    { cwd: raiz, encoding: 'utf8' },
  );
  return {
    codigo: resultado.status,
    stdout: resultado.stdout,
    stderr: resultado.stderr,
    formulario,
    salida: readFileSync(salida, 'utf8'),
  };
}

type Corrida = ReturnType<typeof correr>;

function afirmarAceptado(corrida: Corrida, caso: string) {
  expect(corrida.stderr, caso).toBe('');
  expect(corrida.codigo, caso).toBe(0);
  return JSON.parse(corrida.salida) as {
    documentos: Record<string, { version: number }>;
    casillas: Record<string, unknown>;
    servicios: Record<string, unknown>;
  };
}

function afirmarRechazado(corrida: Corrida, mensaje: string, caso: string) {
  expect(corrida.codigo, caso).toBe(1);
  expect(corrida.stdout, caso).toBe('');
  expect(corrida.stderr, caso).toBe(`${mensaje}\n`);
  expect(corrida.salida, caso).toBe('contenido previo');
}

// Copia de los documentos de prueba donde uno solo tiene la versión pedida.
function origenConVersion(documento: string, version: unknown) {
  const origen = path.join(temporal(), 'legal');
  cpSync(legalFixture, origen, { recursive: true });
  const carpeta = path.join(origen, documento);
  const original = readFileSync(path.join(carpeta, 'v1.md'), 'utf8');
  rmSync(carpeta, { recursive: true, force: true });
  mkdirSync(carpeta);
  const archivo = path.join(carpeta, `v${String(version)}.md`);
  writeFileSync(archivo, original.replace(/^version: 1$/m, `version: ${String(version)}`), 'utf8');
  return { origen, archivo };
}

function serviciosConEntrada(posicion: number, id: string, etiqueta: unknown) {
  const entradas: Array<[string, unknown]> = [
    ['uno', 'Uno'],
    ['dos', 'Dos'],
    ['tres', 'Tres'],
  ];
  entradas[posicion] = [id, etiqueta];
  return Object.fromEntries(entradas);
}

test('El contrato tiene exactamente las cinco secciones y ninguna lista vacía', () => {
  expect(Object.keys(contrato).sort()).toEqual([
    'casillas',
    'etiquetas',
    'ids',
    'servicios',
    'versiones',
  ]);
  for (const [seccion, grupos] of Object.entries(contrato)) {
    expect(Object.keys(grupos).sort(), seccion).toEqual(['invalidos', 'validos']);
    expect(grupos.validos.length, seccion).toBeGreaterThan(0);
    expect(grupos.invalidos.length, seccion).toBeGreaterThan(0);
  }
});

test('Versiones del contrato en términos y en datos personales', () => {
  for (const documento of DOCUMENTOS) {
    for (const { caso, valor } of contrato.versiones.validos) {
      const { origen } = origenConVersion(documento, valor);
      const datos = afirmarAceptado(correr(origen, CASILLAS_BASE, SERVICIOS_BASE), caso);
      expect(datos.documentos[documento].version, caso).toBe(valor);
    }
    for (const { caso, valor } of contrato.versiones.invalidos) {
      const { origen, archivo } = origenConVersion(documento, valor);
      const motivo = valor === 0 ? 'debe ser 1 o mayor' : 'es demasiado grande';
      afirmarRechazado(
        correr(origen, CASILLAS_BASE, SERVICIOS_BASE),
        `La versión de ${archivo} ${motivo}`,
        `${documento}: ${caso}`,
      );
    }
  }
});

test('Casillas del contrato en las tres casillas', () => {
  for (const clave of CASILLAS) {
    for (const { caso, valor } of contrato.casillas.validos) {
      const casillas = { ...CASILLAS_BASE, [clave]: valor };
      const datos = afirmarAceptado(correr(legalFixture, casillas, SERVICIOS_BASE), caso);
      expect(datos.casillas[clave], caso).toBe(valor);
    }
    for (const { caso, valor } of contrato.casillas.invalidos) {
      const casillas = { ...CASILLAS_BASE, [clave]: valor };
      const corrida = correr(legalFixture, casillas, SERVICIOS_BASE);
      const mensaje = CASILLAS_LARGAS.has(caso)
        ? `El texto de la casilla ${clave} no puede pasar de 300 caracteres`
        : `En ${corrida.formulario}, casillas debe tener un texto no vacío en ${clave}`;
      afirmarRechazado(corrida, mensaje, `${clave}: ${caso}`);
    }
  }
});

test('Servicios del contrato', () => {
  for (const { caso, valor } of contrato.servicios.validos) {
    const datos = afirmarAceptado(correr(legalFixture, CASILLAS_BASE, valor), caso);
    expect(datos.servicios, caso).toEqual(valor);
  }
  for (const { caso, valor } of contrato.servicios.invalidos) {
    const corrida = correr(legalFixture, CASILLAS_BASE, valor);
    afirmarRechazado(
      corrida,
      `En ${corrida.formulario}, servicios debe ser un objeto JSON con al menos una opción`,
      caso,
    );
  }
});

test('Ids del contrato en la primera, segunda y última entrada', () => {
  for (const posicion of POSICIONES) {
    for (const { caso, valor } of contrato.ids.validos) {
      const id = valor as string;
      const servicios = serviciosConEntrada(posicion, id, 'Etiqueta');
      const datos = afirmarAceptado(correr(legalFixture, CASILLAS_BASE, servicios), caso);
      expect(Object.keys(datos.servicios)[posicion], caso).toBe(id);
    }
    for (const { caso, valor } of contrato.ids.invalidos) {
      const id = valor as string;
      const servicios = serviciosConEntrada(posicion, id, 'Etiqueta');
      const corrida = correr(legalFixture, CASILLAS_BASE, servicios);
      const motivo = IDS_RESERVADOS.has(id)
        ? 'está reservado'
        : 'no es válido: usa minúsculas sin tilde, dígitos y guiones, empieza por letra y mide como máximo 30 caracteres';
      afirmarRechazado(
        corrida,
        `En ${corrida.formulario}, el id de servicio "${id}" ${motivo}`,
        `${posicion}: ${caso}`,
      );
    }
  }
});

test('Etiquetas del contrato en la primera, segunda y última entrada', () => {
  for (const posicion of POSICIONES) {
    for (const { caso, valor } of contrato.etiquetas.validos) {
      const servicios = serviciosConEntrada(posicion, 'objetivo', valor);
      const datos = afirmarAceptado(correr(legalFixture, CASILLAS_BASE, servicios), caso);
      expect(datos.servicios.objetivo, caso).toBe(valor);
    }
    for (const { caso, valor } of contrato.etiquetas.invalidos) {
      const servicios = serviciosConEntrada(posicion, 'objetivo', valor);
      const corrida = correr(legalFixture, CASILLAS_BASE, servicios);
      afirmarRechazado(
        corrida,
        `En ${corrida.formulario}, la etiqueta del servicio objetivo no es válida: debe ser un texto de 1 a 100 caracteres, sin saltos de línea ni caracteres de control y sin espacios al inicio ni al final`,
        `${posicion}: ${caso}`,
      );
    }
  }
});
