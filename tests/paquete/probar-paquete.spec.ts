import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  borrarSitioTemporal,
  crearSitioTemporal,
  quitarFormulario,
} from '../ayudas/sitio-temporal.ts';

// `npm run test:paquete` sin Docker: qué corre, en qué orden y qué deja al
// terminar. Se prueba en una copia del sitio con un paquete.mjs que solo anota
// lo que recibió, y con docker y Playwright cambiados por procesos que terminan
// enseguida.
const RAIZ = process.cwd();
const BASE = path.join(RAIZ, 'test-results', `probar-paquete-${process.pid}`);
const REPO = path.join(BASE, 'repo');
const COPIA = path.join(REPO, 'test-results', 'paquete-sitio');
const LOG = path.join(BASE, 'eventos.jsonl');
const SIMULADOR = path.join(BASE, 'simulador.mjs');
const COMPONENTE = path.join(REPO, 'src', 'components', 'formulario');

const CODIGO_SIMULADOR = `
import childProcess from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { EventEmitter } from 'node:events';
import { syncBuiltinESMExports } from 'node:module';

const { spawn, spawnSync } = childProcess;
const { SIM_LOG, SIM_FALLA, SIM_SENAL, SIM_SENAL_EN, SIM_SENAL_AL_MORIR, SIM_SIN_DOCKER, SIM_KILL } =
  process.env;

function nombreDe(comando, argumentos) {
  if (comando === 'docker') return argumentos[0] === 'compose' ? argumentos[5] : argumentos[0];
  if (argumentos.some((a) => a.endsWith('cli.js'))) return 'playwright';
  return argumentos.some((a) => a.endsWith('paquete.mjs')) ? 'paquete' : null;
}

function anotar(nombre, argumentos, env = {}) {
  const variables = Object.fromEntries(
    Object.entries(env).filter(([clave]) => /^(sitio_|legal_|formulario_|paquete_|base_)/i.test(clave)),
  );
  appendFileSync(SIM_LOG, JSON.stringify({ nombre, argumentos, env: variables }) + '\\n');
}

// Como paquete.mjs mientras compila: el que hace el trabajo es un hijo suyo.
const COLGADO = \`
  const hijo = require('node:child_process').spawn(
    process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const evento = { nombre: 'nieto', argumentos: [String(hijo.pid)], env: {} };
  require('node:fs').appendFileSync(process.env.SIM_LOG, JSON.stringify(evento) + '\\\\n');
  setInterval(() => {}, 1000);
\`;

// Un hijo cuyo grupo ya no existe: el pid pasa del máximo de Linux. Se cierra
// como fuera de Windows, y con SIM_KILL=EPERM el sistema no deja.
function hijoSinGrupo() {
  const hijo = Object.assign(new EventEmitter(), { pid: 2 ** 30 });
  const { kill } = process;
  process.kill = (pid, senal) => {
    anotar('kill', [String(pid), senal]);
    if (SIM_KILL === 'EPERM') throw Object.assign(new Error('kill EPERM'), { code: 'EPERM' });
    return kill.call(process, pid, senal);
  };
  Object.defineProperty(process, 'platform', { value: 'linux' });
  setImmediate(() => process.emit(SIM_SENAL));
  return hijo;
}

childProcess.spawn = (comando, argumentos, opciones) => {
  const nombre = nombreDe(comando, argumentos);
  if (nombre !== 'paquete') anotar(nombre, argumentos, opciones.env);
  if (nombre === SIM_SENAL_EN && SIM_KILL) return hijoSinGrupo();
  let hijo;
  if (nombre === SIM_SENAL_EN) {
    hijo = spawn(process.execPath, ['-e', COLGADO], opciones);
    anotar('colgado', [String(hijo.pid)]);
    const espera = setInterval(() => {
      if (!readFileSync(SIM_LOG, 'utf8').includes('"nieto"')) return;
      clearInterval(espera);
      process.emit(SIM_SENAL);
    }, 50);
  } else if (comando === 'docker' && SIM_SIN_DOCKER) {
    hijo = spawn('docker-que-no-existe', argumentos, opciones);
  } else if (nombre === 'paquete') {
    hijo = spawn(comando, argumentos, opciones);
    // El script ya sabe que murió, pero todavía no ha hecho nada.
    if (SIM_SENAL_AL_MORIR) {
      hijo.on('exit', () => process.nextTick(() => process.emit(SIM_SENAL_AL_MORIR)));
    }
  } else {
    hijo = spawn(process.execPath, ['-e', nombre === SIM_FALLA ? 'process.exit(7)' : ''], opciones);
  }
  return hijo;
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
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
const env = Object.fromEntries(
  Object.entries(process.env).filter(([clave]) => /^(mi_sitio_|sitio_|legal_|formulario_)/i.test(clave)),
);
appendFileSync(process.env.SIM_LOG, JSON.stringify({
  nombre: 'paquete',
  pid: process.pid,
  argumentos: process.argv.slice(2),
  env,
  formulario: existsSync('src/components/formulario'),
  terminos: readFileSync('src/content/legal/terminos/v1.md', 'utf8'),
  delEquipo: ['config.php', 'vendor/phpunit/viejo.php'].filter((a) => existsSync('servidor/privado/' + a)),
}) + '\\n');
if (process.env.SIM_FALLA === 'paquete') process.exit(7);
if (process.env.SIM_FALLA === 'paquete-muere') process.kill(process.pid, 'SIGKILL');
mkdirSync('paquete');
writeFileSync('paquete/notas.txt', '');
writeFileSync('paquete/sitio-2026-01-01-0000.tar.gz', '');
`;

interface Evento {
  nombre: string;
  argumentos: string[];
  env: Record<string, string>;
  pid?: number;
  formulario?: boolean;
  terminos?: string;
  delEquipo?: string[];
}

test.beforeAll(() => {
  crearSitioTemporal(REPO, { borrador: true, vigencia: '2030-01-01' });
  cpSync(path.join(RAIZ, 'tests', 'ayudas'), path.join(REPO, 'tests', 'ayudas'), {
    recursive: true,
  });
  writeFileSync(path.join(REPO, 'scripts', 'paquete.mjs'), PAQUETE_SIMULADO);
  writeFileSync(SIMULADOR, CODIGO_SIMULADOR);
});
test.beforeEach(() => {
  rmSync(LOG, { force: true });
  ponerNombre('Ñandú & Compañía');
  // Con formulario aunque el sitio real ya no lo tenga.
  mkdirSync(COMPONENTE, { recursive: true });
});
test.afterAll(() => {
  borrarSitioTemporal(COPIA);
  borrarSitioTemporal(REPO);
  rmSync(BASE, { recursive: true, force: true });
});

function ponerNombre(nombre: string): void {
  writeFileSync(
    path.join(REPO, 'src', 'lib', 'negocio.ts'),
    `export const negocio = { nombre: '${nombre}' } as const;\nexport const SITIO_DE_MUESTRA: boolean = false;\n`,
  );
}

function correr(
  argumentos: string[],
  variables: Record<string, string> = {},
): { estado: number | null; salida: string; eventos: Evento[] } {
  const env: Record<string, string | undefined> = { ...process.env, SIM_LOG: LOG };
  delete env.PAQUETE_PUERTO;
  delete env.BASE_DATOS_REGISTRO;
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      '--import',
      pathToFileURL(SIMULADOR).href,
      path.join('scripts', 'probar-paquete.mjs'),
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

function estaVivo(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ESRCH') return false;
    throw error;
  }
}

const nombres = (eventos: Evento[]): string[] => eventos.map((evento) => evento.nombre);
const CON_MOTOR = ['down', 'up', 'cp', 'cp', 'exec', 'playwright', 'down'];
const SOLO_PAGINA = ['down', 'up', 'cp', 'exec', 'playwright', 'down'];

test('PP0. npm run test:paquete corre el script', () => {
  const { scripts } = JSON.parse(readFileSync(path.join(RAIZ, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  expect(scripts['test:paquete']).toBe('node scripts/probar-paquete.mjs');
});

test('PP0. Importar el script, como hacen las pruebas del paquete, no corre nada', () => {
  const codigo = `const { PUERTO } = await import(${JSON.stringify(
    pathToFileURL(path.join(REPO, 'scripts', 'probar-paquete.mjs')).href,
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
        env: { ...process.env, SIM_LOG: LOG, PAQUETE_PUERTO: '9443' },
        encoding: 'utf8',
        timeout: 60_000,
      },
    );
    expect(status, stderr).toBe(0);
    expect(stdout).toBe('importado 9443\n');
    expect(existsSync(LOG)).toBe(false);
  }
});

test('PP1. Sin argumentos corre los dos motores con un paquete y sin-formulario con otro', () => {
  const { estado, salida, eventos } = correr([]);
  expect(estado, salida).toBe(0);
  expect(nombres(eventos)).toEqual([
    'paquete',
    ...CON_MOTOR,
    ...CON_MOTOR,
    'paquete',
    ...SOLO_PAGINA,
  ]);
  const de = (nombre: string) => eventos.filter((evento) => evento.nombre === nombre);
  expect(de('paquete').map((evento) => evento.formulario)).toEqual([true, false]);
  expect(de('up').map(({ argumentos }) => argumentos.slice(5))).toEqual([
    ['up', '--build', '--wait'],
    ['up', '--build', '--wait'],
    ['up', '--build', '--wait', '--no-deps', 'php'],
  ]);
  expect(de('up').slice(0, 2).map((evento) => evento.env.BASE_DATOS_IMAGEN)).toEqual([
    'mysql:8.0',
    'mariadb:10.6',
  ]);
  expect(
    de('playwright').map(({ argumentos, env }) => [argumentos.at(-1), env.PAQUETE_MOTOR]),
  ).toEqual([
    ['tests/paquete/formulario.e2e.ts', 'mysql'],
    ['tests/paquete/formulario.e2e.ts', 'mariadb'],
    ['tests/paquete/pagina.e2e.ts', 'sin-formulario'],
  ]);
  for (const { argumentos } of de('down')) {
    expect(argumentos.slice(5)).toEqual(['down', '-v', '--remove-orphans']);
  }
  expect(existsSync(COPIA)).toBe(false);
});

test('PP2. Con argumentos corre solo lo pedido', () => {
  const { estado, salida, eventos } = correr(['mariadb']);
  expect(estado, salida).toBe(0);
  expect(nombres(eventos)).toEqual(['paquete', ...CON_MOTOR]);
  expect(eventos[2].env.BASE_DATOS_IMAGEN).toBe('mariadb:10.6');
  // En paquete/ hay también un notas.txt: se copia el .tar.gz.
  expect(eventos[3].argumentos.slice(5)).toEqual([
    'cp',
    path.join(COPIA, 'paquete', 'sitio-2026-01-01-0000.tar.gz'),
    'php:/home/sitio/paquete.tar.gz',
  ]);
});

test('PP3. Un sitio sin formulario corre solo sin-formulario', () => {
  quitarFormulario(REPO);
  const { estado, salida, eventos } = correr([]);
  expect(estado, salida).toBe(0);
  expect(nombres(eventos)).toEqual(['paquete', ...SOLO_PAGINA]);
  expect(eventos[0].formulario).toBe(false);
});

for (const [pedidas, conFormulario, motivo] of [
  [['postgres'], true, 'Variante desconocida: "postgres".'],
  [['mysql', 'postgres'], true, 'Variante desconocida: "postgres".'],
  [['toString'], true, 'Variante desconocida: "toString".'],
  [[''], true, 'Variante desconocida: "".'],
  [['mysql'], false, 'Este sitio no tiene formulario: mysql no aplica.'],
  [['sin-formulario', 'mariadb'], false, 'Este sitio no tiene formulario: mariadb no aplica.'],
] as Array<[string[], boolean, string]>) {
  const sitio = conFormulario ? 'con' : 'sin';
  test(`PP4. En un sitio ${sitio} formulario, "${pedidas.join(' ')}" se rechaza sin tocar nada`, () => {
    if (!conFormulario) quitarFormulario(REPO);
    // La copia de otra corrida en curso.
    mkdirSync(COPIA, { recursive: true });
    const { estado, salida, eventos } = correr(pedidas);
    expect(estado, salida).toBe(2);
    expect(salida).toContain(motivo);
    expect(eventos).toEqual([]);
    expect(existsSync(COPIA)).toBe(true);
    borrarSitioTemporal(COPIA);
  });
}

test('PP5. El proyecto de Docker lleva el nombre del cliente en todos los comandos', () => {
  for (const [nombre, proyecto] of [
    ['Ñandú & Compañía', 'nandu-compania-paquete'],
    ['Panadería La Espiga', 'panaderia-la-espiga-paquete'],
  ]) {
    rmSync(LOG, { force: true });
    ponerNombre(nombre);
    const { estado, salida, eventos } = correr(['sin-formulario']);
    expect(estado, salida).toBe(0);
    const compose = eventos.filter((evento) => evento.argumentos[0] === 'compose');
    expect(nombres(compose)).toEqual(['down', 'up', 'cp', 'exec', 'down']);
    for (const { argumentos } of compose) {
      expect(argumentos.slice(0, 5)).toEqual([
        'compose',
        '-p',
        proyecto,
        '-f',
        path.join(REPO, 'servidor', 'docker', 'compose.paquete.yaml'),
      ]);
    }
  }
  // Un nombre fijo en el archivo valdría para cualquier sitio.
  expect(
    readFileSync(path.join(RAIZ, 'servidor', 'docker', 'compose.paquete.yaml'), 'utf8'),
  ).not.toMatch(/^\s*(?:name|image|container_name):/m);
});

test('PP6. El paquete se arma con textos aprobados, sin las variables del equipo y con sus archivos privados a la vista', () => {
  const { estado, salida, eventos } = correr(['mysql'], {
    SITIO_DEMO: '1',
    sitio_pruebas: '1',
    LEGAL_ORIGEN_PRUEBAS: 'otra',
    FORMULARIO_ORIGEN_PRUEBAS: 'otro.json',
    // Solo contiene el prefijo: no es de las que cambian el build.
    MI_SITIO_X: 'se queda',
    BASE_DATOS_IMAGEN: 'mariadb:11',
    PAQUETE_PUERTO: '9443',
  });
  expect(estado, salida).toBe(0);
  const [paquete, , up, , , exec] = eventos;
  expect(paquete.env).toEqual({ MI_SITIO_X: 'se queda', SITIO_URL: 'https://localhost:9443' });
  expect(paquete.argumentos).toEqual([]);
  expect(paquete.terminos).toMatch(/^borrador: false$/m);
  expect(paquete.terminos).toMatch(/^vigencia: 2025-01-01$/m);
  expect(paquete.delEquipo).toEqual(['config.php', 'vendor/phpunit/viejo.php']);
  expect(up.env).toEqual({
    BASE_DATOS_IMAGEN: 'mysql:8.0',
    PAQUETE_PUERTO: '9443',
    BASE_DATOS_REGISTRO: '--log-bin',
  });
  // Un paso que falla detiene los que siguen.
  expect(exec.argumentos.at(-1)).toMatch(/^set -e\numask 0077\ntar -xpzf paquete\.tar\.gz\n/);
  expect(exec.argumentos.at(-1)).toContain("sed 's/__PUERTO__/9443/'");
});

test('PP6. Sin PAQUETE_PUERTO usa el 8453', () => {
  const { estado, salida, eventos } = correr(['sin-formulario']);
  expect(estado, salida).toBe(0);
  expect(eventos[0].env).toEqual({ SITIO_URL: 'https://localhost:8453' });
  expect(eventos[2].env.PAQUETE_PUERTO).toBe('8453');
});

for (const [falla, esperados] of [
  ['paquete', ['paquete', 'rm']],
  ['up', ['paquete', 'down', 'up', 'down']],
  ['exec', ['paquete', 'down', 'up', 'cp', 'cp', 'exec', 'down']],
  ['playwright', ['paquete', ...CON_MOTOR]],
] as Array<[string, string[]]>) {
  test(`PP7. Si falla ${falla}, baja todo, borra la copia y no sigue con el otro motor`, () => {
    const { estado, salida, eventos } = correr([], { SIM_FALLA: falla });
    expect(estado, salida).toBe(1);
    expect(salida).toContain('terminó con 7');
    expect(nombres(eventos)).toEqual(esperados);
    expect(existsSync(COPIA)).toBe(false);
  });
}

test('PP7. Si no se puede bajar el proyecto, termina con error aunque las pruebas pasen', () => {
  const { estado, salida, eventos } = correr(['mysql'], { SIM_FALLA: 'down' });
  expect(estado, salida).toBe(1);
  expect(salida).toContain('No se pudo bajar el proyecto nandu-compania-paquete.');
  expect(nombres(eventos)).toEqual(['paquete', ...CON_MOTOR]);
});

test('PP7. Sin Docker instalado termina con error y borra la copia', () => {
  const { estado, salida } = correr(['mysql'], { SIM_SIN_DOCKER: '1' });
  expect(estado, salida).toBe(1);
  expect(salida).toContain('ENOENT');
  expect(existsSync(COPIA)).toBe(false);
});

const borrarContenedor = (pid: string | number | undefined): string[] => [
  'rm',
  '--force',
  '--volumes',
  `nandu-compania-empaquetar-${pid}`,
];

for (const [senal, esperado] of [
  ['', { estado: 1, eventos: ['paquete', 'rm'] }],
  // Ctrl+C les llega a los dos, y paquete.mjs puede morir primero.
  ['SIGINT', { estado: 130, eventos: ['paquete', 'rm', 'down'] }],
] as Array<[string, { estado: number; eventos: string[] }]>) {
  test(`PP9. Si paquete.mjs muere de golpe${senal && ` justo antes de llegar ${senal}`}, se borra su contenedor`, () => {
    const { estado, salida, eventos } = correr(['mysql'], {
      SIM_FALLA: 'paquete-muere',
      SIM_SENAL_AL_MORIR: senal,
    });
    expect(estado, salida).toBe(esperado.estado);
    expect(nombres(eventos)).toEqual(esperado.eventos);
    expect(eventos[1].argumentos).toEqual(borrarContenedor(eventos[0].pid));
    expect(existsSync(COPIA)).toBe(false);
  });
}

for (const [senal, codigo, momento] of [
  ['SIGINT', 130, 'playwright'],
  ['SIGTERM', 143, 'paquete'],
  ['SIGHUP', 129, 'paquete'],
] as Array<[string, number, string]>) {
  test(`PP8. Con ${senal} mientras corre ${momento}, cierra el proceso y sus hijos, baja todo y borra la copia`, async () => {
    const { estado, salida, eventos } = correr(['mysql'], {
      SIM_SENAL: senal,
      SIM_SENAL_EN: momento,
    });
    expect(estado, salida).toBe(codigo);
    const desde = eventos.findIndex((evento) => evento.nombre === 'colgado');
    expect(desde).toBeGreaterThanOrEqual(0);
    const [pid] = eventos[desde].argumentos;
    const [nieto, ...limpieza] = eventos.slice(desde + 1);
    expect(nieto.nombre).toBe('nieto');
    // El contenedor de paquete.mjs solo queda si se cortó mientras corría.
    expect(nombres(limpieza)).toEqual(momento === 'paquete' ? ['rm', 'down'] : ['down']);
    if (momento === 'paquete') expect(limpieza[0].argumentos).toEqual(borrarContenedor(pid));
    expect(limpieza.at(-1)?.argumentos.slice(5)).toEqual(['down', '-v', '--remove-orphans']);
    for (const cerrado of [pid, nieto.argumentos[0]]) {
      await expect.poll(() => estaVivo(Number(cerrado)), { message: cerrado }).toBe(false);
    }
    expect(existsSync(COPIA)).toBe(false);
  });
}

test('PP8. Fuera de Windows, si el proceso que corría ya terminó, limpia igual; si el sistema no deja cerrarlo, lo dice y también limpia', () => {
  const aviso = 'No se pudo cerrar lo que estaba corriendo: kill EPERM';
  for (const falla of ['ESRCH', 'EPERM']) {
    rmSync(LOG, { force: true });
    const { estado, salida, eventos } = correr(['mysql'], {
      SIM_SENAL: 'SIGINT',
      SIM_SENAL_EN: 'paquete',
      SIM_KILL: falla,
    });
    expect(estado, salida).toBe(130);
    expect(eventos[0].argumentos).toEqual(['-1073741824', 'SIGKILL']);
    expect(nombres(eventos)).toEqual(['kill', 'rm', 'down']);
    expect(salida.includes(aviso), salida).toBe(falla === 'EPERM');
    expect(existsSync(COPIA)).toBe(false);
  }
});

for (const delEquipo of [undefined, '--log-bin', '--skip-log-bin']) {
  test(`PP10. Solo mysql arranca con el registro binario y deja migrar para la prueba, con ${delEquipo ?? 'nada'} en el equipo`, () => {
    const { estado, salida, eventos } = correr(
      [],
      delEquipo ? { BASE_DATOS_REGISTRO: delEquipo } : {},
    );
    expect(estado, salida).toBe(0);
    const de = (nombre: string) => eventos.filter((evento) => evento.nombre === nombre);
    expect(
      de('up')
        .slice(0, 2)
        .map(({ env }) => [env.BASE_DATOS_IMAGEN, env.BASE_DATOS_REGISTRO]),
    ).toEqual([
      ['mysql:8.0', '--log-bin'],
      ['mariadb:10.6', '--skip-log-bin'],
    ]);
    const [mysql, mariadb] = de('exec').map(({ argumentos }) => argumentos.at(-1) ?? '');
    // Extrae y deja config.php como la otra: solo le falta migrar.
    expect(mysql).toMatch(/chmod 600 servidor-formulario\/config\.php$/);
    expect(mariadb).toBe(`${mysql}\nphp servidor-formulario/migrar.php`);
  });
}

test('PP10. El entorno que usa test:cuenta deja el registro binario apagado, diga lo que diga el equipo', () => {
  const script = pathToFileURL(path.join(REPO, 'scripts', 'probar-paquete.mjs')).href;
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const { env } = await import(${JSON.stringify(script)});\nconsole.log(env.BASE_DATOS_REGISTRO);`,
    ],
    {
      cwd: REPO,
      env: { ...process.env, BASE_DATOS_REGISTRO: '--log-bin' },
      encoding: 'utf8',
      timeout: 60_000,
    },
  );
  expect(status, stderr).toBe(0);
  expect(stdout).toBe('--skip-log-bin\n');
});

test('PP10. El compose del paquete toma el registro binario del entorno, y sin él lo apaga', () => {
  expect(
    readFileSync(path.join(RAIZ, 'servidor', 'docker', 'compose.paquete.yaml'), 'utf8'),
  ).toMatch(/^ {4}command: \["\$\{BASE_DATOS_REGISTRO:---skip-log-bin\}"\]\r?$/m);
});
