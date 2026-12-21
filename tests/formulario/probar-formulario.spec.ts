import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RAIZ = process.cwd();
const SCRIPT = path.join(RAIZ, 'scripts', 'probar-formulario.mjs');
const FAKE = pathToFileURL(
  path.join(RAIZ, 'tests', 'formulario', 'fake-child-process.mjs'),
).href;
const RELOJ = pathToFileURL(path.join(RAIZ, 'tests', 'formulario', 'reloj-simulado.mjs')).href;
const BASE = path.join(RAIZ, 'test-results', 'probar-formulario');

interface Evento {
  tipo: string;
  comando: string;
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

/**
 * Copia el script a una carpeta temporal con su propio `servidor/privado/`:
 * `raiz` sale de la ubicación del script, así que las pruebas de marcadores
 * nunca tocan el `config.php` ni el `vigentes.json` reales del repositorio.
 */
function prepararCopia(): { script: string; raiz: string; marcadores: [string, string] } {
  mkdirSync(BASE, { recursive: true });
  const raiz = mkdtempSync(path.join(BASE, 'copia-'));
  temporales.push(raiz);
  mkdirSync(path.join(raiz, 'scripts'));
  mkdirSync(path.join(raiz, 'servidor', 'privado'), { recursive: true });
  const script = path.join(raiz, 'scripts', 'probar-formulario.mjs');
  copyFileSync(SCRIPT, script);
  return {
    script,
    raiz,
    marcadores: [
      path.join(raiz, 'servidor', 'privado', 'config.php'),
      path.join(raiz, 'servidor', 'privado', 'vigentes.json'),
    ],
  };
}

function ejecutarSimulado(
  config: Record<string, unknown>,
  envExtra: Record<string, string> = {},
  copia?: { script: string; raiz: string },
): { resultado: ReturnType<typeof spawnSync>; eventos: Evento[]; salida: string } {
  mkdirSync(BASE, { recursive: true });
  const dir = mkdtempSync(path.join(BASE, 'caso-'));
  temporales.push(dir);
  const log = path.join(dir, 'eventos.jsonl');
  const env: Record<string, string | undefined> = { ...process.env };
  env.FAKE_CHILD_LOG = log;
  env.FAKE_CHILD_CONFIG = JSON.stringify(config);
  for (const [clave, valor] of Object.entries(envExtra)) {
    env[clave] = valor;
  }
  const resultado = spawnSync(process.execPath, ['--import', RELOJ, '--import', FAKE, copia?.script ?? SCRIPT], {
    cwd: copia?.raiz ?? RAIZ,
    env,
    encoding: 'utf8',
    timeout: 15_000,
  });
  const eventos: Evento[] = existsSync(log)
    ? readFileSync(log, 'utf8')
        .trim()
        .split('\n')
        .filter((linea) => linea !== '')
        .map((linea) => JSON.parse(linea) as Evento)
    : [];
  return { resultado, eventos, salida: `${resultado.stdout ?? ''}\n${resultado.stderr ?? ''}` };
}

test('El script probar-formulario ejecuta build, vigentes, docker y Playwright en orden y limpia el entorno', () => {
  const { resultado, eventos, salida } = ejecutarSimulado(
    {
      status: { down: [0, 0], up: 0, composer: 0, migrar: 0 },
      playwrightStatus: 0,
    },
    {
      SITIO_DEMO: '1',
      SITIO_PRUEBAS: '1',
      SITIO_FINAL: '1',
      SITIO_PRUEBA_SEO: '1',
      LEGAL_ORIGEN_PRUEBAS: 'copia',
      FORMULARIO_PUERTO: '8099',
    },
  );
  expect(resultado.status, salida).toBe(0);
  expect(eventos.map((evento) => evento.kind)).toEqual([
    'docker-down',
    'build',
    'vigentes',
    'docker-up',
    'docker-composer',
    'docker-migrar',
    'playwright',
    'docker-down',
  ]);

  const build = eventos.find((evento) => evento.kind === 'build')!;
  expect(build.args).toContain('build');
  expect(build.args).toContain('--outDir');
  expect(build.args).toContain('dist-formulario');
  expect(build.env).toEqual({
    SITIO_URL: 'http://localhost:8099',
    FORMULARIO_PUERTO: '8099',
  });

  const vigentes = eventos.find((evento) => evento.kind === 'vigentes')!;
  expect(vigentes.args).toContain('--salida');
  expect(vigentes.args).toContain('tests/formulario/.generado/vigentes.json');
  expect(vigentes.env).toEqual({
    SITIO_URL: 'http://localhost:8099',
    FORMULARIO_PUERTO: '8099',
  });

  const playwright = eventos.find((evento) => evento.kind === 'playwright')!;
  expect(playwright.env).toEqual({
    SITIO_URL: 'http://localhost:8099',
    FORMULARIO_PUERTO: '8099',
  });
  const docker = eventos.filter((evento) => evento.kind.startsWith('docker-'));
  expect(docker.length).toBeGreaterThan(0);
  for (const evento of docker) {
    expect(evento.env.FORMULARIO_PUERTO).toBe('8099');
  }
});

for (const caso of [
  {
    nombre: 'falla el build',
    config: { buildStatus: 7 },
    codigo: 7,
    kinds: ['docker-down', 'build', 'docker-down'],
  },
  {
    nombre: 'fallan los vigentes',
    config: { vigentesStatus: 5 },
    codigo: 5,
    kinds: ['docker-down', 'build', 'vigentes', 'docker-down'],
  },
  {
    nombre: 'falla docker compose up',
    config: { status: { down: [0, 0], up: 4 } },
    codigo: 4,
    kinds: ['docker-down', 'build', 'vigentes', 'docker-up', 'docker-down'],
  },
  {
    nombre: 'falla composer install',
    config: { status: { down: [0, 0], up: 0, composer: 3 } },
    codigo: 3,
    kinds: ['docker-down', 'build', 'vigentes', 'docker-up', 'docker-composer', 'docker-down'],
  },
  {
    nombre: 'falla migrar.php',
    config: { status: { down: [0, 0], up: 0, composer: 0, migrar: 2 } },
    codigo: 2,
    kinds: [
      'docker-down',
      'build',
      'vigentes',
      'docker-up',
      'docker-composer',
      'docker-migrar',
      'docker-down',
    ],
  },
  {
    nombre: 'falla docker compose down inicial',
    config: { status: { down: [1, 0] } },
    codigo: 1,
    kinds: ['docker-down', 'docker-down'],
  },
]) {
  test(`El script probar-formulario devuelve el código de salida cuando ${caso.nombre}`, () => {
    const { resultado, eventos, salida } = ejecutarSimulado(caso.config);
    expect(resultado.status, salida).toBe(caso.codigo);
    expect(eventos.map((evento) => evento.kind)).toEqual(caso.kinds);
  });
}

test('El script probar-formulario devuelve el código de Playwright y siempre baja todo', () => {
  const { resultado, eventos, salida } = ejecutarSimulado({ playwrightStatus: 6 });
  expect(resultado.status, salida).toBe(6);
  expect(eventos.map((evento) => evento.kind)).toEqual([
    'docker-down',
    'build',
    'vigentes',
    'docker-up',
    'docker-composer',
    'docker-migrar',
    'playwright',
    'docker-down',
  ]);
});

test('El script probar-formulario conserva el código de Playwright aunque falle la limpieza final', () => {
  const { resultado, salida } = ejecutarSimulado({
    status: { down: [0, 1] },
    playwrightStatus: 6,
  });
  expect(resultado.status, salida).toBe(6);
});

test('El script probar-formulario termina con error si falla la limpieza final, el arranque o hay excepciones', () => {
  const limpieza = ejecutarSimulado({
    status: { down: [0, 1], up: 0, composer: 0, migrar: 0 },
    playwrightStatus: 0,
  });
  expect(limpieza.resultado.status, limpieza.salida).toBe(1);
  expect(limpieza.eventos.filter((evento) => evento.kind === 'docker-down')).toHaveLength(2);
  expect(limpieza.eventos.some((evento) => evento.kind === 'playwright')).toBe(true);

  const error = ejecutarSimulado({ errorOn: 'docker-up' });
  expect(error.resultado.status, error.salida).toBe(1);
  expect(error.eventos.map((evento) => evento.kind)).toEqual([
    'docker-down',
    'build',
    'vigentes',
    'docker-up',
    'docker-down',
  ]);

  const errorPlaywright = ejecutarSimulado({ errorOn: 'playwright' });
  expect(errorPlaywright.resultado.status, errorPlaywright.salida).toBe(1);
  expect(errorPlaywright.eventos.at(-1)?.kind).toBe('docker-down');

  const excepcion = ejecutarSimulado({ throwOn: 'docker-up' });
  expect(excepcion.resultado.status, excepcion.salida).toBe(1);
  expect(excepcion.eventos.at(-1)?.kind).toBe('docker-down');

  const salidaNulaUp = ejecutarSimulado({ exitNullOn: 'docker-up' });
  expect(salidaNulaUp.resultado.status, salidaNulaUp.salida).toBe(1);
  expect(salidaNulaUp.eventos.map((evento) => evento.kind)).toEqual([
    'docker-down',
    'build',
    'vigentes',
    'docker-up',
    'docker-down',
  ]);

  const salidaNulaPlaywright = ejecutarSimulado({ exitNullOn: 'playwright' });
  expect(salidaNulaPlaywright.resultado.status, salidaNulaPlaywright.salida).toBe(1);
  expect(salidaNulaPlaywright.eventos.at(-1)?.kind).toBe('docker-down');
});

test('El script probar-formulario quita marcadores vacíos, conserva los no vacíos y no toca carpetas', () => {
  const copia = prepararCopia();
  const [config, vigentes] = copia.marcadores;
  for (const marcador of copia.marcadores) {
    writeFileSync(marcador, '', 'utf8');
  }
  const vacios = ejecutarSimulado({}, {}, copia);
  expect(vacios.resultado.status, vacios.salida).toBe(0);
  for (const marcador of copia.marcadores) {
    expect(existsSync(marcador), `marcador vacío ${marcador}`).toBe(false);
  }

  writeFileSync(config, 'config real', 'utf8');
  writeFileSync(vigentes, '{"fecha":"real"}', 'utf8');
  const llenos = ejecutarSimulado({}, {}, copia);
  expect(llenos.resultado.status, llenos.salida).toBe(0);
  expect(readFileSync(config, 'utf8')).toBe('config real');
  expect(readFileSync(vigentes, 'utf8')).toBe('{"fecha":"real"}');

  rmSync(config, { force: true });
  mkdirSync(config);
  const carpeta = ejecutarSimulado({}, {}, copia);
  expect(carpeta.resultado.status, carpeta.salida).toBe(0);
  expect(existsSync(config)).toBe(true);
  expect(statSync(config).isDirectory()).toBe(true);
});

test('El script probar-formulario marca error si no puede quitar un marcador vacío', () => {
  const copia = prepararCopia();
  const [config] = copia.marcadores;
  writeFileSync(config, '', 'utf8');
  const { resultado, eventos, salida } = ejecutarSimulado({ failUnlink: true }, {}, copia);
  expect(resultado.status, salida).toBe(1);
  expect(existsSync(config)).toBe(true);
  expect(eventos.some((evento) => evento.tipo === 'unlink-falla')).toBe(true);
});

for (const [senal, codigo] of [
  ['SIGINT', 130],
  ['SIGTERM', 143],
] as const) {
  test(`El script probar-formulario atiende ${senal}, detiene el proceso y baja todo`, () => {
    const { resultado, eventos, salida } = ejecutarSimulado({
      signalOn: 'playwright',
      signalName: senal,
    });
    expect(resultado.status, salida).toBe(codigo);
    const indicePlaywright = eventos.findIndex((evento) => evento.kind === 'playwright');
    expect(indicePlaywright).toBeGreaterThanOrEqual(0);
    const posteriores = eventos.slice(indicePlaywright + 1);
    expect(
      posteriores.some(
        (evento) =>
          evento.tipo === 'kill' || (evento.tipo === 'sync' && evento.kind === 'taskkill'),
      ),
    ).toBe(true);
    expect(posteriores.some((evento) => evento.kind === 'docker-down')).toBe(true);
  });
}

test('El script probar-formulario fuera de Windows usa npx y hijo.kill()', () => {
  const { resultado, eventos, salida } = ejecutarSimulado({
    platform: 'linux',
    signalOn: 'playwright',
    signalName: 'SIGINT',
  });
  expect(resultado.status, salida).toBe(130);
  const indicePlaywright = eventos.findIndex((evento) => evento.kind === 'playwright');
  expect(indicePlaywright).toBeGreaterThanOrEqual(0);
  const playwright = eventos[indicePlaywright];
  expect(playwright.comando).toBe('npx');
  expect(playwright.args).toEqual([
    'playwright',
    'test',
    '--config',
    'playwright.formulario.config.ts',
  ]);
  const posteriores = eventos.slice(indicePlaywright + 1);
  expect(posteriores.some((evento) => evento.tipo === 'kill')).toBe(true);
  expect(posteriores.some((evento) => evento.tipo === 'sync' && evento.kind === 'taskkill')).toBe(
    false,
  );
  expect(posteriores.some((evento) => evento.kind === 'docker-down')).toBe(true);
});

test('El script probar-formulario en Windows cierra el árbol de Playwright con taskkill y sin kill()', () => {
  const { resultado, eventos, salida } = ejecutarSimulado({
    platform: 'win32',
    signalOn: 'playwright',
    signalName: 'SIGINT',
  });
  expect(resultado.status, salida).toBe(130);
  const indicePlaywright = eventos.findIndex((evento) => evento.kind === 'playwright');
  expect(indicePlaywright).toBeGreaterThanOrEqual(0);
  const posteriores = eventos.slice(indicePlaywright + 1);
  const taskkill = posteriores.filter(
    (evento) => evento.tipo === 'sync' && evento.kind === 'taskkill',
  );
  expect(taskkill).toHaveLength(1);
  expect(taskkill[0].args).toEqual(['/pid', '4242', '/T', '/F']);
  expect(posteriores.some((evento) => evento.tipo === 'kill')).toBe(false);
  expect(posteriores.some((evento) => evento.kind === 'docker-down')).toBe(true);
});

test('El script probar-formulario no pasa FORMULARIO_ORIGEN_PRUEBAS al build aunque cambie de mayúsculas', () => {
  for (const variable of [
    'FORMULARIO_ORIGEN_PRUEBAS',
    'formulario_origen_pruebas',
    'Formulario_Origen_Pruebas',
  ]) {
    const { resultado, eventos, salida } = ejecutarSimulado(
      {},
      { [variable]: 'otro-formulario.json' },
    );
    expect(resultado.status, salida).toBe(0);
    for (const kind of ['build', 'vigentes', 'playwright']) {
      const evento = eventos.find((candidato) => candidato.kind === kind)!;
      const filtradas = Object.keys(evento.env).filter(
        (clave) => clave.toUpperCase() === 'FORMULARIO_ORIGEN_PRUEBAS',
      );
      expect(filtradas, `${variable} en ${kind}`).toEqual([]);
    }
  }
});

test('El script probar-formulario genera vigentes.json con la fecha del build y para si el build cruza la medianoche', () => {
  // 15:00 UTC del 20 de diciembre son las 10:00 del 20 en Bogotá.
  const mismoDia = ejecutarSimulado({}, { FAKE_FECHAS: JSON.stringify(['2026-12-20T15:00:00Z']) });
  expect(mismoDia.resultado.status, mismoDia.salida).toBe(0);
  const vigentes = mismoDia.eventos.find((evento) => evento.kind === 'vigentes')!;
  expect(vigentes.args.slice(-2)).toEqual(['--fecha', '2026-12-20']);

  // 04:59:59 UTC del 21 es el 20 en Bogotá; 05:00:00 UTC ya es el 21.
  const cruza = ejecutarSimulado(
    {},
    { FAKE_FECHAS: JSON.stringify(['2026-12-21T04:59:59Z', '2026-12-21T05:00:00Z']) },
  );
  expect(cruza.resultado.status, cruza.salida).toBe(1);
  expect(cruza.eventos.some((evento) => evento.kind === 'vigentes')).toBe(false);
  expect(cruza.eventos.some((evento) => evento.kind === 'docker-up')).toBe(false);
  expect(cruza.eventos.at(-1)?.kind).toBe('docker-down');
  expect(cruza.salida).toContain('empezó el 2026-12-20 y terminó el 2026-12-21');
});
