import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { SITIO_DE_MUESTRA } from '../../src/lib/negocio.ts';

const RAIZ = process.cwd();
const SCRIPT = path.join(RAIZ, 'scripts', 'build-final.mjs');
const FAKE = pathToFileURL(path.join(RAIZ, 'tests', 'formulario', 'fake-child-process.mjs')).href;
const RELOJ = pathToFileURL(path.join(RAIZ, 'tests', 'formulario', 'reloj-simulado.mjs')).href;
const BASE = path.join(RAIZ, 'test-results', 'build-final');

interface Evento {
  tipo: string;
  args: string[];
  kind: string;
  env: Record<string, string | undefined>;
}

const temporales: string[] = [];
test.afterEach(() => {
  while (temporales.length > 0) {
    const dir = temporales.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function correr(
  fechas: string[],
  config: Record<string, unknown> = {},
  argumentos: string[] = [],
  envExtra: Record<string, string> = {},
): { status: number | null; eventos: Evento[]; salida: string } {
  mkdirSync(BASE, { recursive: true });
  const dir = mkdtempSync(path.join(BASE, 'caso-'));
  temporales.push(dir);
  const log = path.join(dir, 'eventos.jsonl');
  const resultado = spawnSync(
    process.execPath,
    ['--import', RELOJ, '--import', FAKE, SCRIPT, ...(SITIO_DE_MUESTRA ? ['--muestra'] : []), ...argumentos],
    {
      cwd: RAIZ,
      env: {
        ...process.env,
        FAKE_CHILD_LOG: log,
        FAKE_CHILD_CONFIG: JSON.stringify(config),
        FAKE_FECHAS: JSON.stringify(fechas),
        ...envExtra,
      },
      encoding: 'utf8',
      timeout: 15_000,
    },
  );
  const eventos: Evento[] = existsSync(log)
    ? readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .filter((linea) => linea !== '')
        .map((linea) => JSON.parse(linea) as Evento)
    : [];
  return {
    status: resultado.status,
    eventos,
    salida: `${resultado.stdout ?? ''}\n${resultado.stderr ?? ''}`,
  };
}

test('BF1. build-final genera vigentes.json con la misma fecha del build y solo pasa --outDir a astro', () => {
  // 15:00 UTC del 20 de diciembre son las 10:00 del 20 en Bogotá.
  const { status, eventos, salida } = correr(['2026-12-20T15:00:00Z'], {}, ['--outDir', 'dist-x']);
  expect(status, salida).toBe(0);
  expect(eventos.map((evento) => evento.kind)).toEqual(['build', 'vigentes']);
  expect(eventos[0].args.slice(-3)).toEqual(['build', '--outDir', 'dist-x']);
  expect(eventos[0].env.SITIO_FINAL).toBe('1');
  expect(eventos[1].args.slice(1)).toEqual(['--fecha', '2026-12-20']);
  expect(path.basename(eventos[1].args[0])).toBe('vigentes.mjs');
});

test('BF2. Un build que falla no genera vigentes.json y devuelve su código', () => {
  const { status, eventos, salida } = correr(['2026-12-20T15:00:00Z'], { buildStatus: 3 });
  expect(status, salida).toBe(3);
  expect(eventos.map((evento) => evento.kind)).toEqual(['build']);
});

test('BF3. Un build que cruza la medianoche de Bogotá falla sin generar vigentes.json', () => {
  // 04:59:59 UTC del 21 es el 20 en Bogotá; 05:00:00 UTC ya es el 21.
  const { status, eventos, salida } = correr(['2026-12-21T04:59:59Z', '2026-12-21T05:00:00Z']);
  expect(status, salida).toBe(1);
  expect(eventos.map((evento) => evento.kind)).toEqual(['build']);
  expect(salida).toContain('empezó el 2026-12-20 y terminó el 2026-12-21');
});

test('BF4. Si vigentes.mjs falla, build-final termina con su código', () => {
  const { status, eventos, salida } = correr(['2026-12-20T15:00:00Z'], { vigentesStatus: 4 });
  expect(status, salida).toBe(4);
  expect(eventos.map((evento) => evento.kind)).toEqual(['build', 'vigentes']);
});

test('BF5. build-final no pasa FORMULARIO_ORIGEN_PRUEBAS al build aunque cambie de mayúsculas', () => {
  for (const variable of [
    'FORMULARIO_ORIGEN_PRUEBAS',
    'formulario_origen_pruebas',
    'Formulario_Origen_Pruebas',
  ]) {
    const { status, eventos, salida } = correr(
      ['2026-12-20T15:00:00Z'],
      {},
      [],
      { [variable]: 'otro-formulario.json' },
    );
    expect(status, salida).toBe(0);
    expect(eventos.map((evento) => evento.kind)).toEqual(['build', 'vigentes']);
    for (const evento of eventos) {
      const filtradas = Object.keys(evento.env).filter(
        (clave) => clave.toUpperCase() === 'FORMULARIO_ORIGEN_PRUEBAS',
      );
      expect(filtradas, `${variable} en ${evento.kind}`).toEqual([]);
    }
  }
});

test('BF6. build-final no pasa LEGAL_ORIGEN_PRUEBAS al build aunque cambie de mayúsculas', () => {
  for (const variable of [
    'LEGAL_ORIGEN_PRUEBAS',
    'legal_origen_pruebas',
    'Legal_Origen_Pruebas',
  ]) {
    const { status, eventos, salida } = correr(
      ['2026-12-20T15:00:00Z'],
      {},
      [],
      { [variable]: 'tests/fixtures/legal' },
    );
    expect(status, salida).toBe(0);
    expect(eventos.map((evento) => evento.kind)).toEqual(['build', 'vigentes']);
    for (const evento of eventos) {
      const filtradas = Object.keys(evento.env).filter(
        (clave) => clave.toUpperCase() === 'LEGAL_ORIGEN_PRUEBAS',
      );
      expect(filtradas, `${variable} en ${evento.kind}`).toEqual([]);
    }
  }
});
