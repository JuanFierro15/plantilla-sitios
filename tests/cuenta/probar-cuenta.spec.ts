import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { borrarSitioTemporal, crearSitioTemporal } from '../ayudas/sitio-temporal.ts';
import { subidas } from '../paquete/ayudas.ts';

// `npm run test:cuenta` sin Docker: qué corre, en qué proyecto y qué deja al
// terminar, sobre una copia del sitio con docker, paquete.mjs y Playwright
// cambiados por procesos que solo anotan lo que recibieron.
const RAIZ = process.cwd();
const BASE = path.join(RAIZ, 'test-results', `probar-cuenta-${process.pid}`);
const REPO = path.join(BASE, 'repo');
const COPIAS = path.join(REPO, 'test-results', 'cuenta');
const COPIA_DEL_PAQUETE = path.join(REPO, 'test-results', 'paquete-sitio');
const LOG = path.join(BASE, 'eventos.jsonl');
const SIMULADOR = path.join(BASE, 'simulador.mjs');

const CODIGO_SIMULADOR = `
import childProcess from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

const { spawn, spawnSync } = childProcess;
const { SIM_LOG, SIM_FALLA, SIM_SENAL, SIM_SENAL_EN } = process.env;

function nombreDe(comando, argumentos) {
  if (comando === 'docker') return argumentos[0] === 'compose' ? argumentos[5] : argumentos[0];
  if (argumentos.some((a) => a.endsWith('cli.js'))) return 'playwright';
  return argumentos.some((a) => a.endsWith('paquete.mjs')) ? 'paquete' : null;
}
// La versión que traía la copia al compilarla.
function versionDe(copia) {
  const base = readFileSync(copia + '/src/layouts/Base.astro', 'utf8');
  return Number(/Versión (\\d+) del ensayo/.exec(base)?.[1]);
}
function anotar(nombre, argumentos, env = {}, version = undefined) {
  const { SITIO_URL, PAQUETE_PUERTO, BASE_DATOS_IMAGEN } = env;
  appendFileSync(SIM_LOG, JSON.stringify({ nombre, argumentos, version, env: { SITIO_URL, PAQUETE_PUERTO, BASE_DATOS_IMAGEN } }) + '\\n');
}
childProcess.spawn = (comando, argumentos, opciones) => {
  const nombre = nombreDe(comando, argumentos);
  anotar(nombre, argumentos, opciones.env, nombre === 'paquete' ? versionDe(opciones.cwd) : undefined);
  if (nombre === SIM_SENAL_EN) {
    const hijo = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], opciones);
    anotar('colgado', [String(hijo.pid)]);
    setTimeout(() => process.emit(SIM_SENAL), 100);
    return hijo;
  }
  if (nombre === SIM_FALLA) return spawn(process.execPath, ['-e', 'process.exit(7)'], opciones);
  return spawn(process.execPath, nombre === 'paquete' ? argumentos : ['-e', ''], opciones);
};
childProcess.spawnSync = (comando, argumentos, opciones) => {
  if (comando !== 'docker') return spawnSync(comando, argumentos, opciones);
  const nombre = nombreDe(comando, argumentos);
  anotar(nombre, argumentos, opciones.env);
  return { status: nombre === SIM_FALLA ? 7 : 0 };
};
syncBuiltinESMExports();
`;

const PAQUETE_SIMULADO = `
import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('paquete');
writeFileSync('paquete/sitio-2026-01-01-0000.tar.gz', '');
`;

interface Evento {
  nombre: string;
  argumentos: string[];
  version?: number;
  env: Record<string, string | undefined>;
}

test.beforeAll(() => {
  crearSitioTemporal(REPO, { borrador: true, vigencia: '2030-01-01' });
  for (const carpeta of ['ayudas', 'cuenta']) {
    cpSync(path.join(RAIZ, 'tests', carpeta), path.join(REPO, 'tests', carpeta), {
      recursive: true,
    });
  }
  writeFileSync(path.join(REPO, 'scripts', 'paquete.mjs'), PAQUETE_SIMULADO);
  writeFileSync(
    path.join(REPO, 'src', 'lib', 'negocio.ts'),
    `export const negocio = { nombre: 'Ñandú & Compañía' } as const;\nexport const SITIO_DE_MUESTRA: boolean = false;\n`,
  );
  writeFileSync(SIMULADOR, CODIGO_SIMULADOR);
});
test.beforeEach(() => rmSync(LOG, { force: true }));
test.afterAll(() => {
  borrarSitioTemporal(REPO);
  rmSync(BASE, { recursive: true, force: true });
});

function correr(
  variables: Record<string, string> = {},
  argumentos: string[] = [],
): { estado: number | null; salida: string; eventos: Evento[] } {
  const env: Record<string, string | undefined> = { ...process.env, SIM_LOG: LOG };
  delete env.CUENTA_PUERTO;
  delete env.PAQUETE_PUERTO;
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      '--import',
      pathToFileURL(SIMULADOR).href,
      path.join('scripts', 'probar-cuenta.mjs'),
      ...argumentos,
    ],
    { cwd: REPO, env: { ...env, ...variables }, encoding: 'utf8', timeout: 60_000 },
  );
  const eventos = existsSync(LOG)
    ? readFileSync(LOG, 'utf8')
        .trim()
        .split('\n')
        .map((linea) => JSON.parse(linea) as Evento)
    : [];
  return { estado: status, salida: `${stdout}\n${stderr}`, eventos };
}

const de = (eventos: Evento[], nombre: string) => eventos.filter((e) => e.nombre === nombre);
const PAQUETES = ['paquete', 'paquete', 'paquete', 'paquete'];

test('PC0. npm run test:cuenta corre el script, que no recibe argumentos', () => {
  const { scripts } = JSON.parse(readFileSync(path.join(RAIZ, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  expect(scripts['test:cuenta']).toBe('node scripts/probar-cuenta.mjs');
  const { estado, salida, eventos } = correr({}, ['mariadb']);
  expect(estado, salida).toBe(2);
  expect(salida).toContain('Este comando no recibe argumentos.');
  expect(eventos).toEqual([]);
});

test('PC0. Importar el script, como hacen las pruebas de la cuenta, no corre nada', () => {
  const codigo = `const { PUERTO } = await import(${JSON.stringify(
    pathToFileURL(path.join(REPO, 'scripts', 'probar-cuenta.mjs')).href,
  )});\nconsole.log('importado', PUERTO);\n`;
  const importador = path.join(BASE, 'importador.mjs');
  writeFileSync(importador, codigo);
  // Desde otro archivo, y con -e, donde no hay ningún archivo principal.
  for (const argumentos of [[importador], ['--input-type=module', '-e', codigo]]) {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      ['--import', pathToFileURL(SIMULADOR).href, ...argumentos],
      {
        cwd: REPO,
        env: { ...process.env, SIM_LOG: LOG, CUENTA_PUERTO: '9454' },
        encoding: 'utf8',
        timeout: 60_000,
      },
    );
    expect(status, stderr).toBe(0);
    expect(stdout).toBe('importado 9454\n');
    expect(existsSync(LOG)).toBe(false);
  }
});

test('PC1. Arma dos versiones por dominio, usa su propio proyecto y su puerto, y no deja nada', () => {
  const { estado, salida, eventos } = correr({ BASE_DATOS_IMAGEN: 'mariadb:11', PAQUETE_PUERTO: '9443' });
  expect(estado, salida).toBe(0);
  expect(de(eventos, 'paquete').map(({ env }) => env.SITIO_URL)).toEqual([
    'https://cliente.test:8454',
    'https://cliente.test:8454',
    'https://cliente.testigo.test:8454',
    'https://cliente.testigo.test:8454',
  ]);
  expect(de(eventos, 'paquete').map(({ version }) => version)).toEqual([1, 2, 1, 2]);
  // Los contenedores se levantan cuando ya no se está compilando.
  expect(eventos.slice(0, 6).map(({ nombre }) => nombre)).toEqual([...PAQUETES, 'down', 'up']);
  const compose = eventos.filter(({ argumentos }) => argumentos[0] === 'compose');
  expect(compose.length).toBeGreaterThan(10);
  for (const { argumentos } of compose) {
    expect(argumentos.slice(0, 3)).toEqual(['compose', '-p', 'nandu-compania-cuenta']);
  }
  expect(de(eventos, 'up')[0].env).toMatchObject({
    PAQUETE_PUERTO: '8454',
    BASE_DATOS_IMAGEN: 'mysql:8.0',
  });
  expect(de(eventos, 'playwright').map(({ argumentos }) => argumentos.slice(1))).toEqual([
    ['test', '--config', 'playwright.cuenta.config.ts', 'tests/cuenta/cuenta.e2e.ts'],
  ]);
  expect(eventos.at(-1)?.argumentos.slice(5)).toEqual(['down', '-v', '--remove-orphans']);
  expect(existsSync(COPIAS)).toBe(false);
});

test('PC2. CUENTA_PUERTO cambia el puerto del contenedor y el de los dominios', () => {
  const { estado, salida, eventos } = correr({ CUENTA_PUERTO: '9454', SIM_FALLA: 'up' });
  expect(estado, salida).toBe(1);
  expect(de(eventos, 'paquete')[3].env.SITIO_URL).toBe('https://cliente.testigo.test:9454');
  expect(de(eventos, 'up')[0].env.PAQUETE_PUERTO).toBe('9454');
});

for (const [falla, hasta] of [
  ['paquete', ['paquete', 'rm']],
  ['up', [...PAQUETES, 'down', 'up', 'down']],
  ['exec', [...PAQUETES, 'down', 'up', 'exec', 'down']],
] as Array<[string, string[]]>) {
  test(`PC3. Si falla ${falla}, no sigue, baja la cuenta y borra las copias`, () => {
    const { estado, salida, eventos } = correr({ SIM_FALLA: falla });
    expect(estado, salida).toBe(1);
    expect(salida).toContain('terminó con 7');
    expect(eventos.map(({ nombre }) => nombre)).toEqual(hasta);
    expect(existsSync(COPIAS)).toBe(false);
  });
}

for (const [caso, cierre] of [
  ['sin </body>', ''],
  ['con dos </body>', '</body></body>'],
]) {
  test(`PC3. Con un Base.astro ${caso} no arma nada: lo dice y borra las copias`, () => {
    const ruta = path.join(REPO, 'src', 'layouts', 'Base.astro');
    const original = readFileSync(ruta, 'utf8');
    expect(original.split('</body>')).toHaveLength(2);
    writeFileSync(ruta, original.replace('</body>', cierre));
    try {
      const { estado, salida, eventos } = correr();
      expect(estado, salida).toBe(1);
      expect(salida.split('\n')).toContain('src/layouts/Base.astro debe tener un solo </body>.');
      expect(eventos).toEqual([]);
      expect(existsSync(COPIAS)).toBe(false);
    } finally {
      writeFileSync(ruta, original);
    }
  });
}

// Un valor que quede igual en los dos sitios deja pasar pruebas que no comprueban nada.
const CONFIG = 'tests/cuenta/config.cuenta.php';
const SQL = 'servidor/docker/inicio/01_base.sql';
for (const [archivo, buscado, puesto, motivo] of [
  [CONFIG, '__SAL_IP__', '_SAL_IP__', 'trae __SAL_IP__ 0 veces y se esperaban 1.'],
  [CONFIG, '__SAL_IP__', '__SAL_IP_', 'trae __SAL_IP__ 0 veces y se esperaban 1.'],
  [CONFIG, '__SAL_IP__', '__SAL-IP__', 'trae __SAL_IP__ 0 veces y se esperaban 1.'],
  [CONFIG, '__SAL_IP__', 'una-sal-fija', 'trae __SAL_IP__ 0 veces y se esperaban 1.'],
  [CONFIG, '__SAL_IP__', 'sal-__BASE__', 'trae __SAL_IP__ 0 veces y se esperaban 1.'],
  [CONFIG, "'__BASE__'", "'_BASE__'", 'trae __BASE__ 1 veces y se esperaban 2.'],
  [CONFIG, "'cambia-esta-clave'", "'__CLAVE_WEB__'", 'trae __CLAVE_WEB__ 2 veces y se esperaban 1.'],
  [CONFIG, 'cambia-esta-clave', '__OTRA__', 'trae __OTRA__ sin cambiar.'],
  [CONFIG, 'cambia-esta-clave', '_OTRA-MARCA__', 'trae _OTRA-MARCA__ sin cambiar.'],
  [SQL, 'ON sitio.*', 'ON *.*', 'trae ON sitio.* 1 veces y se esperaban 2.'],
  [SQL, "TO 'sitio_web'", "TO 'sitio_otro'", "trae 'sitio_web'@'%' 1 veces y se esperaban 2."],
  [SQL, "USER IF NOT EXISTS 'sitio_admin'", "USER IF NOT EXISTS 'admin'", "trae 'sitio_admin'@'%' 1 veces y se esperaban 2."],
  [SQL, 'FLUSH PRIVILEGES;', 'USE sitio;', 'trae otro «sitio» sin cambiar.'],
]) {
  test(`PC3. Con ${puesto} en vez de ${buscado} en ${path.posix.basename(archivo)}, se detiene y lo dice`, () => {
    const ruta = path.join(REPO, archivo);
    const original = readFileSync(ruta, 'utf8');
    expect(original).toContain(buscado);
    writeFileSync(ruta, original.replace(buscado, () => puesto));
    try {
      const { estado, salida, eventos } = correr();
      expect(estado, salida).toBe(1);
      expect(salida.split('\n')).toContain(`${path.posix.basename(archivo)} ${motivo}`);
      expect(de(eventos, 'playwright')).toEqual([]);
      expect(eventos.at(-1)?.nombre).toBe('down');
      expect(existsSync(COPIAS)).toBe(false);
    } finally {
      writeFileSync(ruta, original);
    }
  });
}

test('PC3. Si falla una prueba, baja la cuenta, borra las copias y termina con error', () => {
  const { estado, salida, eventos } = correr({ SIM_FALLA: 'playwright' });
  expect(estado, salida).toBe(1);
  expect(salida).toContain('terminó con 7');
  expect(eventos.slice(-2).map(({ nombre }) => nombre)).toEqual(['playwright', 'down']);
  expect(existsSync(COPIAS)).toBe(false);
});

for (const [senal, codigo, momento] of [
  ['SIGINT', 130, 'playwright'],
  ['SIGTERM', 143, 'paquete'],
] as Array<[string, number, string]>) {
  test(`PC4. Con ${senal} mientras corre ${momento}, cierra el proceso, baja solo su cuenta y borra solo sus copias`, async () => {
    // Un test:paquete en curso tiene la suya en la misma carpeta.
    cpSync(path.join(REPO, 'tests'), COPIA_DEL_PAQUETE, { recursive: true });
    const { estado, salida, eventos } = correr({ SIM_SENAL: senal, SIM_SENAL_EN: momento });
    expect(estado, salida).toBe(codigo);
    const desde = eventos.findIndex(({ nombre }) => nombre === 'colgado');
    const [pid] = eventos[desde].argumentos;
    expect(eventos.slice(desde + 1).map(({ argumentos }) => argumentos)).toEqual([
      // El contenedor de paquete.mjs solo queda si se cortó mientras corría.
      ...(momento === 'paquete'
        ? [['rm', '--force', '--volumes', `nandu-compania-empaquetar-${pid}`]]
        : []),
      [
        'compose',
        '-p',
        'nandu-compania-cuenta',
        '-f',
        path.join(REPO, 'servidor', 'docker', 'compose.paquete.yaml'),
        'down',
        '-v',
        '--remove-orphans',
      ],
    ]);
    // Fuera de Windows, un proceso cerrado puede tardar un momento en desaparecer.
    await expect(async () => {
      expect(() => process.kill(Number(pid), 0)).toThrow(
        expect.objectContaining({ code: 'ESRCH' }),
      );
    }).toPass({ timeout: 5_000 });
    expect(existsSync(COPIAS)).toBe(false);
    expect(existsSync(COPIA_DEL_PAQUETE)).toBe(true);
    rmSync(COPIA_DEL_PAQUETE, { recursive: true, force: true });
  });
}

// Con una ruta mal armada todo da 404, y la prueba de lo privado (C3) pasaría
// sin haber pedido nada.
test('PC5. Las formas de subir carpetas suben tantas como se piden', () => {
  expect(subidas()).toEqual([
    '/',
    '/../',
    '/api/../../',
    '/%2e%2e/',
    '/api/%2e%2e/%2e%2e/',
    '/..%2f',
    '/.%2e/',
    '//',
  ]);
  expect(subidas(3)).toEqual([
    '/',
    '/../../../',
    '/api/../../../../',
    '/%2e%2e/%2e%2e/%2e%2e/',
    '/api/%2e%2e/%2e%2e/%2e%2e/%2e%2e/',
    '/..%2f..%2f..%2f',
    '/.%2e/.%2e/.%2e/',
    '//',
  ]);
});
