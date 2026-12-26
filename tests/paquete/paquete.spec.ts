import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  BORRADOR,
  borrarSitioTemporal,
  crearSitioTemporal,
  fijarEstadoLegal,
  fijarMuestra,
  quitarFormulario,
  type EstadoLegal,
} from '../ayudas/sitio-temporal.ts';

// `npm run paquete` hasta el paso de Docker. Solo compilan de verdad las
// pruebas de lo que decide el build; las demás parten de un sitio ya compilado
// y cambian su dist/ y su servidor/.
const RAIZ = process.cwd();
// Una carpeta por proceso: dos corridas a la vez no se pisan las copias.
const BASE = path.join(RAIZ, 'test-results', `paquete-${process.pid}`);
const SITIO = path.join(BASE, 'sitio');
const CASO = path.join(BASE, 'caso');
const SIN_PROGRAMAS = path.join(BASE, 'sin-programas');
const FAKE = pathToFileURL(path.join(RAIZ, 'tests', 'formulario', 'fake-child-process.mjs')).href;
const RELOJ = pathToFileURL(path.join(RAIZ, 'tests', 'formulario', 'reloj-simulado.mjs')).href;

const LEGALES_APROBADOS = path.join(RAIZ, 'tests', 'servidor', 'fixtures', 'legal');
const APROBADOS: EstadoLegal = { borrador: false, vigencia: '2025-01-01' };
const CON_FORMULARIO = existsSync(path.join(RAIZ, 'src', 'components', 'formulario'));
const SIN_COMPONENTE = 'Este sitio no tiene formulario.';
const LLAMADA = 'api/solicitud.php';

const SIMULADO = ['--import', RELOJ, '--import', FAKE];
// Lo mismo, con la salida cerrada desde el comienzo, como al cerrar la terminal.
const SIN_TERMINAL = [
  '-e',
  `const hijo = require('node:child_process').spawn(
    process.execPath, [...${JSON.stringify(SIMULADO)}, ...process.argv.slice(1)]);
  hijo.stdout.destroy();
  hijo.stderr.destroy();
  hijo.on('exit', (codigo) => process.exit(codigo ?? 9));`,
  '--',
];

interface Resultado {
  estado: number | null;
  salida: string;
  errores: string;
}

test.describe.configure({ timeout: 150_000 });
test.afterEach(() => {
  borrarSitioTemporal(SITIO);
  borrarSitioTemporal(CASO);
});
test.afterAll(() => {
  for (const carpeta of compilados.values()) borrarSitioTemporal(carpeta);
  compilados.clear();
  rmSync(BASE, { recursive: true, force: true });
});

/** Deja un paquete de una corrida anterior ya armado. */
function dejarPaqueteViejo(sitio: string): void {
  mkdirSync(path.join(sitio, 'paquete'), { recursive: true });
  writeFileSync(path.join(sitio, 'paquete', 'viejo.tar.gz'), 'viejo');
}

function preparar(
  estado: EstadoLegal,
  { conFormulario = CON_FORMULARIO, muestra = false } = {},
): void {
  crearSitioTemporal(SITIO, estado, muestra);
  if (!conFormulario) quitarFormulario(SITIO);
  dejarPaqueteViejo(SITIO);
}

function correr(
  sitio: string,
  argumentos: string[],
  variables: Record<string, string>,
  opcionesNode: string[] = [],
): Resultado {
  mkdirSync(SIN_PROGRAMAS, { recursive: true });
  const env: Record<string, string | undefined> = { ...process.env };
  for (const clave of Object.keys(env)) {
    // En Windows se llama Path, y con dos variables no se sabe cuál manda.
    if (/^(?:PATH$|SITIO_|LEGAL_ORIGEN_|FORMULARIO_ORIGEN_)/i.test(clave)) delete env[clave];
  }
  const resultado = spawnSync(
    process.execPath,
    [...opcionesNode, path.join('scripts', 'paquete.mjs'), ...argumentos],
    {
      cwd: sitio,
      // Con PATH en una carpeta vacía no hay docker. Sin definirla, Linux lo
      // buscaría en /usr/bin.
      env: { ...env, PATH: SIN_PROGRAMAS, SITIO_URL: 'https://ejemplo.com', ...variables },
      encoding: 'utf8',
      timeout: 120_000,
    },
  );
  return {
    estado: resultado.status,
    salida: `${resultado.stdout}\n${resultado.stderr}`,
    errores: resultado.stderr,
  };
}

function empaquetar(
  sitio: string,
  variables: Record<string, string> = {},
  argumentos: string[] = [],
): Resultado {
  return correr(sitio, argumentos, variables);
}

function esperarRechazo(sitio: string, resultado: Resultado, motivo: string | RegExp): void {
  expect(resultado.estado, resultado.salida).toBe(1);
  expect(resultado.salida).toMatch(motivo);
  expect(resultado.salida).toContain('No se armó el paquete.');
  expect(existsSync(path.join(sitio, 'paquete')), 'no queda ni el paquete anterior').toBe(false);
}

/** El sitio pasó todos los frenos: lo único que faltó fue Docker. */
function esperarSoloFaltaDocker(sitio: string, resultado: Resultado): void {
  esperarRechazo(sitio, resultado, 'No se armó el paquete. No se pudo correr docker: ');
}

const compilados = new Map<boolean, string>();

/** Un sitio aprobado y compilado de verdad. Se compila una vez por variante. */
function compilado(conFormulario: boolean): string {
  const listo = compilados.get(conFormulario);
  if (listo !== undefined) return listo;
  const sitio = path.join(BASE, conFormulario ? 'con-formulario' : 'sin-formulario');
  crearSitioTemporal(sitio, APROBADOS);
  compilados.set(conFormulario, sitio);
  if (!conFormulario) quitarFormulario(sitio);
  dejarPaqueteViejo(sitio);
  esperarSoloFaltaDocker(sitio, empaquetar(sitio));
  return sitio;
}

/** Copia del sitio compilado para cambiarla, con un build:final que solo termina bien. */
function crearCaso(conFormulario: boolean): string {
  const origen = compilado(conFormulario);
  borrarSitioTemporal(CASO);
  cpSync(origen, CASO, {
    recursive: true,
    filter: (ruta) => ruta !== path.join(origen, 'node_modules'),
  });
  writeFileSync(path.join(CASO, 'scripts', 'build-final.mjs'), 'process.exit(0);\n');
  dejarPaqueteViejo(CASO);
  return CASO;
}

/** Da lo primero que tuvo que crear: el archivo o la carpeta más alta. */
function escribir(archivo: string, contenido = 'contenido'): string {
  const ruta = path.join(CASO, archivo);
  const creada = mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, contenido);
  return creada ?? ruta;
}

function borrar(archivo: string): void {
  const ruta = path.join(CASO, archivo);
  expect(existsSync(ruta), `${archivo} existe antes de borrarlo`).toBe(true);
  rmSync(ruta, { recursive: true });
}

/** Quita algo mientras corre `prueba` y después lo repone. */
function sin(archivo: string, prueba: () => void): void {
  const aparte = path.join(CASO, 'aparte');
  renameSync(path.join(CASO, archivo), aparte);
  prueba();
  renameSync(aparte, path.join(CASO, archivo));
}

function listar(carpeta: string): string[] {
  return readdirSync(carpeta, { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile())
    .map((entrada) =>
      path.relative(carpeta, path.join(entrada.parentPath, entrada.name)).split(path.sep).join('/'),
    )
    .sort();
}

/** Quita de dist/ toda llamada a la API. */
function quitarLlamadas(): void {
  const dist = path.join(CASO, 'dist');
  let cambiados = 0;
  for (const archivo of listar(dist).filter((nombre) => /\.(?:html|js)$/.test(nombre))) {
    const texto = readFileSync(path.join(dist, archivo), 'utf8');
    if (!texto.includes(LLAMADA)) continue;
    writeFileSync(path.join(dist, archivo), texto.replaceAll(LLAMADA, 'api/otra.php'));
    cambiados += 1;
  }
  expect(cambiados, 'el sitio con formulario llama a la API').toBeGreaterThan(0);
}

interface Vigentes {
  documentos: Record<string, { version: number; huella: string }>;
}

function cambiarVigentes(cambio: (vigentes: Vigentes) => void): void {
  const ruta = path.join(CASO, 'servidor', 'privado', 'vigentes.json');
  const vigentes = JSON.parse(readFileSync(ruta, 'utf8')) as Vigentes;
  cambio(vigentes);
  writeFileSync(ruta, JSON.stringify(vigentes));
}

/** Corre el comando con Docker simulado: paquete/ queda armado, sin el .tar.gz. */
function empaquetarSimulado(
  estados: number[] = [0],
  simulacion: Record<string, unknown> = {},
  opcionesNode = SIMULADO,
): Resultado & { docker: string[][]; cortados: number; enOtroGrupo: string[]; salidas: unknown[] } {
  const log = path.join(CASO, 'eventos.jsonl');
  const resultado = correr(
    CASO,
    [],
    {
      FAKE_CHILD_LOG: log,
      FAKE_CHILD_CONFIG: JSON.stringify({ status: { otro: estados }, ...simulacion }),
      // En Bogotá todavía es 19 de diciembre, 22:05.
      FAKE_FECHAS: JSON.stringify(['2026-12-20T03:05:00Z']),
    },
    opcionesNode,
  );
  const eventos = readFileSync(log, 'utf8')
    .trim()
    .split('\n')
    .map((linea) => JSON.parse(linea) as {
      tipo: string;
      comando?: string;
      args: string[];
      detached?: boolean;
      stdio?: string | string[];
    });
  return {
    ...resultado,
    docker: eventos.filter((evento) => evento.comando === 'docker').map((evento) => evento.args),
    cortados: eventos.filter((evento) => evento.tipo === 'kill').length,
    enOtroGrupo: eventos.filter((evento) => evento.detached).map((evento) => evento.args[0]),
    salidas: eventos
      .filter((evento) => evento.tipo === 'spawn')
      .map((evento) => [path.basename(evento.args[0]), evento.stdio]),
  };
}

const VARIANTES = [
  { conFormulario: true, nombre: 'con formulario' },
  { conFormulario: false, nombre: 'sin formulario' },
];

test('PQ0. npm run paquete corre el script, y la copia de prueba no comparte la caché de Astro', () => {
  const { scripts } = JSON.parse(readFileSync(path.join(RAIZ, 'package.json'), 'utf8')) as {
    scripts: Record<string, string>;
  };
  expect(scripts.paquete).toBe('node scripts/paquete.mjs');

  preparar(APROBADOS);
  const modulos = path.join(SITIO, 'node_modules');
  expect(lstatSync(modulos).isSymbolicLink()).toBe(false);
  expect(existsSync(path.join(modulos, '.astro'))).toBe(false);
  expect(existsSync(path.join(modulos, 'astro', 'package.json'))).toBe(true);
  borrarSitioTemporal(SITIO);
  expect(existsSync(SITIO)).toBe(false);
  expect(existsSync(path.join(RAIZ, 'node_modules', 'astro', 'package.json'))).toBe(true);
});

test('PQ0. quitarFormulario no toca un sitio que ya no tiene el formulario', () => {
  const portada = path.join(SITIO, 'src', 'pages', 'index.astro');
  mkdirSync(path.dirname(portada), { recursive: true });
  writeFileSync(portada, 'portada del cliente');
  quitarFormulario(SITIO);
  expect(readFileSync(portada, 'utf8')).toBe('portada del cliente');
});

test('PQ0. fijarMuestra exige una sola línea de SITIO_DE_MUESTRA', () => {
  const ruta = path.join(SITIO, 'src', 'lib', 'negocio.ts');
  mkdirSync(path.dirname(ruta), { recursive: true });
  const linea = 'export const SITIO_DE_MUESTRA: boolean = false;\n';
  for (const texto of ['export const otra = 1;\n', `${linea}${linea}`]) {
    writeFileSync(ruta, texto);
    expect(() => fijarMuestra(SITIO, true)).toThrow(
      'src/lib/negocio.ts debe tener una sola línea de SITIO_DE_MUESTRA.',
    );
    expect(readFileSync(ruta, 'utf8')).toBe(texto);
  }
  writeFileSync(ruta, linea);
  fijarMuestra(SITIO, true);
  expect(readFileSync(ruta, 'utf8')).toBe('export const SITIO_DE_MUESTRA: boolean = true;\n');
});

test('PQ1. Con los textos legales en borrador no hay paquete, tampoco con LEGAL_ORIGEN_PRUEBAS', () => {
  test.skip(!CON_FORMULARIO, SIN_COMPONENTE);
  preparar(BORRADOR);
  const freno = /src\/content\/legal\/terminos\/v1\.md: es borrador y tiene 6 marcas PENDIENTE/;
  esperarRechazo(SITIO, empaquetar(SITIO), freno);
  dejarPaqueteViejo(SITIO);
  esperarRechazo(SITIO, empaquetar(SITIO, { LEGAL_ORIGEN_PRUEBAS: LEGALES_APROBADOS }), freno);
});

test('PQ1. En un sitio sin formulario basta el borrador sin marcas, o una sola marca en el último documento', () => {
  const variables = { LEGAL_ORIGEN_PRUEBAS: LEGALES_APROBADOS };
  preparar({ borrador: true, vigencia: '2025-01-01' }, { conFormulario: false });
  esperarRechazo(
    SITIO,
    empaquetar(SITIO, variables),
    /src\/content\/legal\/aviso-privacidad\/v1\.md: es borrador$/m,
  );
  fijarEstadoLegal(path.join(SITIO, 'src', 'content', 'legal'), {
    ...APROBADOS,
    marcas: { 'aviso-privacidad': 1 },
  });
  dejarPaqueteViejo(SITIO);
  esperarRechazo(
    SITIO,
    empaquetar(SITIO, variables),
    /src\/content\/legal\/aviso-privacidad\/v1\.md: tiene 1 marca PENDIENTE$/m,
  );
});

test('PQ2. Sin SITIO_URL, con http, en modo demo o con otras opciones no hay paquete', () => {
  preparar(APROBADOS, { muestra: true });
  const casos: Array<[Record<string, string>, string[], string]> = [
    [{ SITIO_URL: '' }, ['--muestra'], 'Define SITIO_URL'],
    [{ SITIO_URL: 'http://ejemplo.com' }, ['--muestra'], 'Define SITIO_URL'],
    [{ SITIO_URL: 'http://ejemplo.com/?a=https://' }, ['--muestra'], 'Define SITIO_URL'],
    [{ SITIO_URL: 'xhttps://ejemplo.com' }, ['--muestra'], 'Define SITIO_URL'],
    [{ SITIO_DEMO: '1' }, ['--muestra'], 'no puede ser demo ni de pruebas'],
  ];
  for (const argumentos of [
    ['--outDir', 'otra'],
    ['--outDir'],
    ['--muestra=1'],
    ['--muestra', '--outDir', 'otra'],
    ['--outDir', '--muestra'],
    ['--muestra', '--muestra'],
    [''],
  ]) {
    casos.push([{}, argumentos, 'Este comando solo recibe la opción --muestra']);
  }
  for (const [variables, argumentos, motivo] of casos) {
    dejarPaqueteViejo(SITIO);
    esperarRechazo(SITIO, empaquetar(SITIO, variables, argumentos), motivo);
  }
});

test('PQ3. --muestra llega a build:final, que exige que coincida con SITIO_DE_MUESTRA', () => {
  preparar(APROBADOS, { muestra: true });
  esperarRechazo(SITIO, empaquetar(SITIO), 'SITIO_DE_MUESTRA está en true');
  dejarPaqueteViejo(SITIO);
  esperarSoloFaltaDocker(SITIO, empaquetar(SITIO, {}, ['--muestra']));
  preparar(APROBADOS, { muestra: false });
  esperarRechazo(
    SITIO,
    empaquetar(SITIO, {}, ['--muestra']),
    '--muestra es solo para sitios de muestra',
  );
});

/** Agrega cada archivo por separado y espera que el paquete se detenga y lo nombre. */
function esperarQueLosNombre(casos: Array<[archivo: string, motivo: string]>): void {
  for (const [archivo, motivo] of casos) {
    const creado = escribir(archivo);
    dejarPaqueteViejo(CASO);
    esperarRechazo(CASO, empaquetar(CASO), motivo);
    // La carpeta también: Windows escribiría Correo/ dentro de correo/.
    rmSync(creado, { recursive: true });
  }
  // Sin ninguno de ellos, el mismo sitio pasa.
  esperarSoloFaltaDocker(CASO, empaquetar(CASO));
}

for (const { conFormulario, nombre } of VARIANTES) {
  test(`PQ4. En un sitio ${nombre}, un archivo de dist/ fuera de la lista detiene el paquete`, () => {
    test.skip(conFormulario && !CON_FORMULARIO, SIN_COMPONENTE);
    crearCaso(conFormulario);
    esperarQueLosNombre(
      [
        'dist/respaldo.sql',
        'dist/info.php',
        'dist/INFO.PHP',
        'dist/sin-extension',
        'dist/notas.md',
        'dist/legal/terminos/v0.md',
        'dist/legal/terminos/v01.md',
        'dist/legal/terminos/v1.md.php',
        'dist/legal/terminos/anterior/v1.md',
        'dist/legal/a_1/v1.md',
        'dist/otra/legal/terminos/v1.md',
        'dist/.env.txt',
        'dist/.oculta/nota.txt',
        'dist/api/nota.txt',
        'dist/sub/_headers',
        'dist/sub/.htaccess',
      ].map((archivo) => [archivo, `${archivo} no está en la lista de lo que se publica`]),
    );
  });
}

test('PQ4. Un archivo del servidor fuera de la lista detiene el paquete', () => {
  test.skip(!CON_FORMULARIO, SIN_COMPONENTE);
  crearCaso(true);
  esperarQueLosNombre([
    ['servidor/publico/otro.php', 'servidor/publico/otro.php no está en la lista'],
    ['servidor/privado/config.php.bak', 'servidor/privado/config.php.bak no está en la lista'],
    ...[
      'src/notas.txt',
      'src/.borrador.php',
      'src/.oculta/Clase.php',
      'src/config.php',
      'src/config.PHP',
      'src/Clase.PHP',
      'src/Titular-php',
      'src/PuntoEntrada.php.bak',
      'src/PuntoEntrada - copia.php',
      'src/Correo/config.php',
      'src/correo/Aviso.php',
    ].map((archivo): [string, string] => [
      `servidor/privado/${archivo}`,
      `${archivo} no se llama como una clase`,
    ]),
    ...[
      '._001_tablas.sql',
      '003_notas.txt',
      'respaldo.sql',
      '3_respaldo.sql',
      '03_respaldo.sql',
      '0003_respaldo.sql',
      '003-respaldo.sql',
      '003_.sql',
      '003_respaldo-sql',
      '003_respaldo.sql.bak',
      '003_respaldo.sql.php',
      '003 respaldo.sql',
      'inicial/003_otra.sql',
    ].map((archivo): [string, string] => [
      `servidor/migraciones/${archivo}`,
      `migraciones/${archivo} no se llama como una migración`,
    ]),
  ]);
  escribir('servidor/privado/src/Correo/Aviso.php');
  escribir('servidor/migraciones/003_otra_tabla.sql');
  dejarPaqueteViejo(CASO);
  esperarSoloFaltaDocker(CASO, empaquetar(CASO));
});

test('PQ4. Una carpeta api/ de dist/ detiene el paquete, con cualquier mayúscula', () => {
  crearCaso(CON_FORMULARIO);
  for (const carpeta of ['API', 'Api', 'apI']) {
    escribir(`dist/${carpeta}/nota.txt`);
    dejarPaqueteViejo(CASO);
    esperarRechazo(CASO, empaquetar(CASO), `dist/${carpeta}/nota.txt no está en la lista`);
    // La carpeta también: Windows escribiría la siguiente dentro de esta.
    borrar(`dist/${carpeta}`);
  }
  escribir('dist/apicultura/nota.txt');
  escribir('dist/otra/api/nota.txt');
  esperarSoloFaltaDocker(CASO, empaquetar(CASO));
});

/** Los que comprueba el paquete cuando el sitio usa el formulario. */
const NECESARIOS = [
  'servidor/publico/solicitud.php',
  'servidor/privado/arranque.php',
  'servidor/privado/config.ejemplo.php',
  'servidor/privado/migrar.php',
  'servidor/privado/titular.php',
  'servidor/privado/vigentes.json',
  'servidor/privado/composer.json',
  'servidor/privado/composer.lock',
  'servidor/privado/src/PuntoEntrada.php',
];

test('PQ4. Un enlace o una carpeta con el nombre de un archivo del servidor detiene el paquete', () => {
  test.skip(!CON_FORMULARIO, SIN_COMPONENTE);
  crearCaso(true);
  escribir('servidor/privado/config.php', 'clave');
  const rechaza = (archivo: string): void => {
    dejarPaqueteViejo(CASO);
    esperarRechazo(CASO, empaquetar(CASO), `${archivo} no es un archivo normal.`);
    rmSync(path.join(CASO, archivo), { recursive: true });
  };
  for (const archivo of NECESARIOS) {
    const ruta = path.join(CASO, archivo);
    sin(archivo, () => {
      // 'junction' no pide permisos en Windows; en Linux es un enlace normal.
      for (const destino of ['config.php', 'src']) {
        symlinkSync(path.join(CASO, 'servidor', 'privado', destino), ruta, 'junction');
        rechaza(archivo);
      }
      mkdirSync(ruta);
      rechaza(archivo);
    });
  }
  // Los enlaces se borraron sin tocar lo que señalaban.
  expect(existsSync(path.join(CASO, 'servidor', 'privado', 'src', 'PuntoEntrada.php'))).toBe(true);
  dejarPaqueteViejo(CASO);
  esperarSoloFaltaDocker(CASO, empaquetar(CASO));
});

test('PQ4. Una carpeta con el nombre de la página o del texto de un documento legal detiene el paquete', () => {
  crearCaso(CON_FORMULARIO);
  // El primero y el último de vigentes.json.
  for (const documento of ['cookies', 'terminos']) {
    for (const nombre of ['index.html', 'v1.md']) {
      const archivo = `dist/legal/${documento}/${nombre}`;
      sin(archivo, () => {
        escribir(`${archivo}/nota.txt`);
        dejarPaqueteViejo(CASO);
        esperarRechazo(CASO, empaquetar(CASO), `${archivo} no es un archivo normal.`);
        borrar(archivo);
      });
    }
  }
  dejarPaqueteViejo(CASO);
  esperarSoloFaltaDocker(CASO, empaquetar(CASO));
});

test('PQ4. Un enlace que se llama como una clase o una migración más detiene el paquete', () => {
  test.skip(!CON_FORMULARIO, SIN_COMPONENTE);
  crearCaso(true);
  escribir('servidor/privado/config.php', 'clave');
  for (const archivo of ['servidor/privado/src/Clave.php', 'servidor/migraciones/003_clave.sql']) {
    const ruta = path.join(CASO, archivo);
    symlinkSync(path.join(CASO, 'servidor', 'privado', 'config.php'), ruta, 'junction');
    dejarPaqueteViejo(CASO);
    esperarRechazo(CASO, empaquetar(CASO), `${path.basename(archivo)} no es un archivo normal.`);
    rmSync(ruta, { recursive: true });
  }
  dejarPaqueteViejo(CASO);
  esperarSoloFaltaDocker(CASO, empaquetar(CASO));
});

test('PQ4. Un enlace dentro de dist/ detiene el paquete', () => {
  crearCaso(CON_FORMULARIO);
  symlinkSync(path.join(CASO, 'servidor'), path.join(CASO, 'dist', 'enlace'), 'junction');
  esperarRechazo(CASO, empaquetar(CASO), /enlace no es un archivo normal\./);
});

test('PQ4. Todas las extensiones de la lista pasan, también en mayúsculas, y la versión 10 de un documento', () => {
  crearCaso(CON_FORMULARIO);
  for (const extension of [
    'avif',
    'css',
    'html',
    'ico',
    'jpg',
    'JPG',
    'js',
    'png',
    'svg',
    'txt',
    'webp',
    'woff',
    'woff2',
    'xml',
  ]) {
    escribir(`dist/extras/${extension}/archivo.${extension}`);
  }
  escribir('dist/legal/terminos/v10.md');
  esperarSoloFaltaDocker(CASO, empaquetar(CASO));
});

test('PQ5. Sin .htaccess, index.html, 404.html o robots.txt en dist/ no hay paquete', () => {
  crearCaso(CON_FORMULARIO);
  for (const archivo of ['.htaccess', 'index.html', '404.html', 'robots.txt']) {
    const texto = readFileSync(path.join(CASO, 'dist', archivo), 'utf8');
    borrar(`dist/${archivo}`);
    dejarPaqueteViejo(CASO);
    esperarRechazo(CASO, empaquetar(CASO), `Falta ${archivo} en dist/.`);
    escribir(`dist/${archivo}`, texto);
  }
});

test('PQ6. Si nadie llama a la API, el paquete es solo public_html/ y no corre Composer', () => {
  crearCaso(false);
  // Solo cuentan las páginas y los scripts.
  escribir('dist/nota.txt', LLAMADA);
  // Las listas del servidor no se miran.
  escribir('servidor/publico/otro.php');
  escribir('servidor/privado/config.php.bak');
  const { estado, salida, docker } = empaquetarSimulado();
  expect(estado, salida).toBe(0);
  expect(salida).toContain('(sin formulario: trae solo public_html/).');

  const armados = listar(path.join(CASO, 'paquete'));
  const esperados = listar(path.join(CASO, 'dist'))
    .filter((archivo) => archivo !== '_headers')
    .map((archivo) => `public_html/${archivo}`);
  expect(armados).toEqual(esperados);
  expect(armados).toEqual(
    expect.arrayContaining([
      'public_html/.htaccess',
      'public_html/404.html',
      'public_html/index.html',
      'public_html/legal/terminos/v1.md',
    ]),
  );
  expect(armados.filter((archivo) => /^public_html\/api\/|\.php$|vigentes/.test(archivo))).toEqual(
    [],
  );
  expect(salida).not.toContain('Aviso: quedó un contenedor');
  expect(docker.map((argumentos) => argumentos[0])).toEqual([
    'build',
    'create',
    'cp',
    'start',
    'cp',
    'rm',
  ]);
  const orden = docker[1].at(-1);
  expect(orden).not.toContain('composer');
  expect(orden).toContain('find public_html ! -path public_html -print0');
  expect(orden).not.toContain('servidor-formulario');
});

test('PQ7. Si nadie llama a la API pero queda algo del formulario, lo nombra y remite a la receta del README', () => {
  crearCaso(false);
  const receta = 'termina la receta "Quitar el formulario" del README';
  const readme = readFileSync(path.join(RAIZ, 'README.md'), 'utf8');
  const borrados = readme
    .match(/^2\. Borra (`src\/components\/formulario\/`.*?), y quita el script/m)?.[1]
    .match(/`[^`]+`/g)
    ?.map((ruta) => ruta.replace(/^`|\/?`$/g, ''));
  // El sitio de un cliente tiene su propio README, sin la receta.
  if (CON_FORMULARIO && readme.startsWith('# plantilla-sitios')) expect(borrados).toHaveLength(14);
  for (const resto of borrados ?? ['src/components/formulario']) {
    escribir(`${resto}/queda`);
    dejarPaqueteViejo(CASO);
    esperarRechazo(CASO, empaquetar(CASO), `pero queda ${resto}: ${receta}`);
    borrar(resto);
  }
  escribir('src/lib/opciones-formulario.ts');
  escribir('playwright.formulario.config.ts');
  dejarPaqueteViejo(CASO);
  esperarRechazo(
    CASO,
    empaquetar(CASO),
    `queda src/lib/opciones-formulario.ts, playwright.formulario.config.ts: ${receta}`,
  );
});

test('PQ7. Un texto que nombra la API no publica el servidor de un sitio sin formulario', () => {
  crearCaso(false);
  const cookies = readFileSync(path.join(CASO, 'dist', 'legal', 'cookies', 'index.html'), 'utf8');
  escribir('dist/legal/cookies/index.html', `${cookies}<!-- /${LLAMADA} -->`);
  const motivo =
    'dist/legal/cookies/index.html nombra api/solicitud.php, pero el sitio no tiene src/components/formulario/Formulario.astro';
  esperarRechazo(CASO, empaquetar(CASO), motivo);
  // La carpeta vacía que queda al borrar el componente no cuenta como formulario.
  mkdirSync(path.join(CASO, 'src', 'components', 'formulario'));
  dejarPaqueteViejo(CASO);
  esperarRechazo(CASO, empaquetar(CASO), motivo);
});

for (const [falta, motivo] of [
  ...NECESARIOS.map((archivo) => [archivo, `falta ${archivo}.`]),
  ['servidor/publico', 'falta servidor/publico/solicitud.php'],
  ['servidor/privado', 'falta servidor/privado/arranque.php'],
  ['servidor/privado/src', 'falta servidor/privado/src/PuntoEntrada.php'],
  ['servidor/migraciones', 'falta servidor/migraciones/'],
]) {
  test(`PQ8. Si dist/ llama a la API y falta ${falta}, no hay paquete`, () => {
    test.skip(!CON_FORMULARIO, SIN_COMPONENTE);
    crearCaso(true);
    const vigentes = readFileSync(path.join(CASO, 'servidor', 'privado', 'vigentes.json'), 'utf8');
    borrar(falta);
    // vigentes.mjs crea la carpeta privada aunque el sitio no tenga servidor.
    if (falta === 'servidor/privado') escribir('servidor/privado/vigentes.json', vigentes);
    esperarRechazo(CASO, empaquetar(CASO), motivo);
  });
}

test('PQ8. Un nombre con otras mayúsculas detiene el paquete: Windows lo acepta y el hosting no', () => {
  test.skip(!CON_FORMULARIO, SIN_COMPONENTE);
  crearCaso(true);
  for (const [archivo, cambiado, motivo] of [
    ['servidor/privado/arranque.php', 'Arranque.php', 'falta servidor/privado/arranque.php.'],
    ['servidor/publico/solicitud.php', 'Solicitud.php', 'falta servidor/publico/solicitud.php.'],
    [
      'servidor/privado/src/PuntoEntrada.php',
      'Puntoentrada.php',
      'falta servidor/privado/src/PuntoEntrada.php.',
    ],
    ['servidor/privado/src', 'Src', 'falta servidor/privado/src/PuntoEntrada.php.'],
    ['servidor/privado/migrar.php', 'Migrar.php', 'falta servidor/privado/migrar.php.'],
    ['servidor/privado/vigentes.json', 'Vigentes.json', 'falta servidor/privado/vigentes.json.'],
    ['dist/legal/terminos/index.html', 'Index.html', 'Falta la página de terminos en dist/.'],
  ]) {
    const ruta = path.join(CASO, archivo);
    const otra = path.join(path.dirname(ruta), cambiado);
    renameSync(ruta, otra);
    dejarPaqueteViejo(CASO);
    esperarRechazo(CASO, empaquetar(CASO), motivo);
    renameSync(otra, ruta);
  }
  dejarPaqueteViejo(CASO);
  esperarSoloFaltaDocker(CASO, empaquetar(CASO));
});

test('PQ8. Una carpeta de migraciones sin la primera, o con todas en una subcarpeta, cuenta como que falta', () => {
  test.skip(!CON_FORMULARIO, SIN_COMPONENTE);
  crearCaso(true);
  borrar('servidor/migraciones/001_tablas.sql');
  esperarRechazo(CASO, empaquetar(CASO), 'falta servidor/migraciones/ con su primer archivo');
  borrar('servidor/migraciones');
  escribir('servidor/migraciones/inicial/001_tablas.sql');
  dejarPaqueteViejo(CASO);
  esperarRechazo(CASO, empaquetar(CASO), 'falta servidor/migraciones/ con su primer archivo');
});

test('PQ8. La llamada cuenta si está solo en un .js, en la segunda página o en la última', () => {
  test.skip(!CON_FORMULARIO, SIN_COMPONENTE);
  crearCaso(true);
  quitarLlamadas();
  borrar('servidor/publico/solicitud.php');
  const paginas = listar(path.join(CASO, 'dist')).filter((archivo) => archivo.endsWith('.html'));
  expect(paginas.length).toBeGreaterThan(2);
  for (const archivo of ['_astro/zz-llamada.js', paginas[1], paginas.at(-1)!, 'sub/PAGINA.HTML']) {
    const ruta = path.join(CASO, 'dist', archivo);
    const antes = existsSync(ruta) ? readFileSync(ruta, 'utf8') : null;
    escribir(`dist/${archivo}`, `${antes ?? ''}<!-- /${LLAMADA} -->`);
    dejarPaqueteViejo(CASO);
    esperarRechazo(CASO, empaquetar(CASO), 'falta servidor/publico/solicitud.php');
    if (antes === null) rmSync(ruta);
    else writeFileSync(ruta, antes);
  }
  // Sin ninguna, el mismo sitio ya no pide el servidor.
  dejarPaqueteViejo(CASO);
  esperarRechazo(CASO, empaquetar(CASO), 'Quitar el formulario');
});

test('PQ9. Si vigentes.mjs no huella lo que se publica, no hay paquete', () => {
  preparar(APROBADOS);
  const script = path.join(SITIO, 'scripts', 'vigentes.mjs');
  const original = readFileSync(script, 'utf8');
  const cambiado = original.replace(
    "update(normalizado, 'utf8')",
    "update(`${normalizado} `, 'utf8')",
  );
  expect(cambiado).not.toBe(original);
  writeFileSync(script, cambiado);
  esperarRechazo(SITIO, empaquetar(SITIO), /La huella de \S+ v1 no coincide con vigentes\.json/);
});

for (const { conFormulario, nombre } of VARIANTES) {
  // El primero y el último de vigentes.json.
  for (const documento of ['cookies', 'terminos']) {
    test(`PQ9. En un sitio ${nombre}, ${documento} debe estar en dist/ con la huella de vigentes.json`, () => {
      test.skip(conFormulario && !CON_FORMULARIO, SIN_COMPONENTE);
      const publicado = `dist/legal/${documento}/v1.md`;
      const noCoincide = `La huella de ${documento} v1 no coincide con vigentes.json.`;

      crearCaso(conFormulario);
      const texto = readFileSync(path.join(CASO, publicado), 'utf8');
      escribir(publicado, `${texto} `);
      esperarRechazo(CASO, empaquetar(CASO), noCoincide);

      escribir(publicado, texto);
      dejarPaqueteViejo(CASO);
      cambiarVigentes(({ documentos }) => {
        documentos[documento].huella = '0'.repeat(64);
      });
      esperarRechazo(CASO, empaquetar(CASO), noCoincide);

      dejarPaqueteViejo(CASO);
      cambiarVigentes(({ documentos }) => {
        documentos[documento].version = 2;
      });
      esperarRechazo(CASO, empaquetar(CASO), `Falta ${documento} v2 en dist/.`);

      crearCaso(conFormulario);
      borrar(publicado);
      esperarRechazo(CASO, empaquetar(CASO), `Falta ${documento} v1 en dist/.`);

      escribir(publicado, texto);
      borrar(`dist/legal/${documento}/index.html`);
      dejarPaqueteViejo(CASO);
      esperarRechazo(CASO, empaquetar(CASO), `Falta la página de ${documento} en dist/.`);
    });
  }
}

test('PQ10. Un sitio sin política de reembolso arma el paquete igual', () => {
  crearCaso(CON_FORMULARIO);
  rmSync(path.join(CASO, 'dist', 'legal', 'reembolso'), { recursive: true, force: true });
  cambiarVigentes(({ documentos }) => {
    delete documentos.reembolso;
  });
  esperarSoloFaltaDocker(CASO, empaquetar(CASO));
});

test('PQ11. Con formulario, el paquete trae la API y la carpeta privada, sin config.php ni las librerías del equipo', () => {
  test.skip(!CON_FORMULARIO, SIN_COMPONENTE);
  crearCaso(true);
  escribir('servidor/privado/config.php', 'clave');
  escribir('servidor/privado/vendor/phpunit/phpunit.php');
  writeFileSync(
    path.join(CASO, 'src', 'lib', 'negocio.ts'),
    "export const negocio = { nombre: 'Ñandú & Compañía' } as const;\n",
  );
  const { estado, salida, docker, salidas } = empaquetarSimulado();
  expect(estado, salida).toBe(0);
  // Solo `create` usa tuberías: los demás escriben en la terminal, para que se vea su avance.
  expect(salidas).toEqual([
    ...['build-final.mjs', 'build', 'create', 'cp', 'cp', 'cp', 'start', 'cp', 'cp'].map((paso) => [
      paso,
      paso === 'create' ? ['inherit', 'pipe', 'pipe'] : 'inherit',
    ]),
    ['rm', 'ignore'],
  ]);
  expect(salida).toContain(
    'Paquete listo: paquete/nandu-compania-2026-12-19-2205.tar.gz (con formulario: trae public_html/ y servidor-formulario/).',
  );

  const armados = listar(path.join(CASO, 'paquete'));
  const publicos = listar(path.join(CASO, 'dist')).filter((archivo) => archivo !== '_headers');
  const clases = readdirSync(path.join(RAIZ, 'servidor', 'privado', 'src'));
  const migraciones = readdirSync(path.join(RAIZ, 'servidor', 'migraciones'));
  expect(clases).toContain('PuntoEntrada.php');
  expect(migraciones).toContain('001_tablas.sql');
  expect(armados).toEqual(
    [
      ...publicos.map((archivo) => `public_html/${archivo}`),
      'public_html/api/solicitud.php',
      'servidor-formulario/arranque.php',
      'servidor-formulario/config.ejemplo.php',
      'servidor-formulario/migrar.php',
      'servidor-formulario/titular.php',
      'servidor-formulario/vigentes.json',
      ...clases.map((archivo) => `servidor-formulario/src/${archivo}`),
      ...migraciones.map((archivo) => `servidor-formulario/migraciones/${archivo}`),
    ].sort(),
  );

  expect(docker[0].slice(0, 4)).toEqual(['build', '--quiet', '--tag', 'nandu-compania-empaquetar']);
  const contenedor = docker[1][2];
  expect(contenedor).toMatch(/^nandu-compania-empaquetar-\d+$/);
  const orden = docker[1].at(-1);
  // Sin pipefail, un find que falla a medias dejaría un .tar.gz incompleto.
  expect(orden).toMatch(/^set -eo pipefail\n/);
  expect(orden).toContain(
    [
      'cd /paquete/servidor-formulario',
      'composer install --no-dev --no-interaction --no-progress --no-scripts --no-plugins --optimize-autoloader --strict-psr-autoloader',
      'rm composer.json composer.lock',
      '',
    ].join('\n'),
  );
  expect(orden).toContain(
    [
      '',
      'find public_html servidor-formulario -type d -exec chmod 00755 {} +',
      'find public_html servidor-formulario -type f -exec chmod 644 {} +',
      'chmod 00700 servidor-formulario',
      '',
    ].join('\n'),
  );
  expect(orden).toContain('find public_html servidor-formulario ! -path public_html -print0');
  // La lista trae las carpetas: sin --no-recursion, cada archivo iría repetido.
  expect(orden).toContain('--no-recursion -T /tmp/lista --owner=0 --group=0');
  const paquete = path.join(CASO, 'paquete');
  const privado = path.join(CASO, 'servidor', 'privado');
  const enContenedor = `${contenedor}:/paquete/servidor-formulario`;
  expect(docker.slice(2)).toEqual([
    ['cp', paquete, `${contenedor}:/paquete`],
    ['cp', path.join(privado, 'composer.json'), `${enContenedor}/composer.json`],
    ['cp', path.join(privado, 'composer.lock'), `${enContenedor}/composer.lock`],
    ['start', '--attach', contenedor],
    ['cp', `${enContenedor}/vendor`, path.join(paquete, 'servidor-formulario')],
    [
      'cp',
      `${contenedor}:/tmp/paquete.tar.gz`,
      path.join(paquete, 'nandu-compania-2026-12-19-2205.tar.gz'),
    ],
    ['rm', '--force', '--volumes', contenedor],
  ]);
});

const PASOS = ['build', 'create', 'cp', 'start', 'cp'];
const PASOS_FORMULARIO = ['build', 'create', 'cp', 'cp', 'cp', 'start', 'cp', 'cp'];
const aviso = (contenedor: string): string =>
  `Aviso: quedó un contenedor sin borrar. Bórralo con: docker rm --force ${contenedor}`;

for (const { conFormulario, nombre } of VARIANTES) {
  const pasos = conFormulario ? PASOS_FORMULARIO : PASOS;
  for (const [indice, motivo] of [
    /Falló: docker build --quiet/,
    /Falló: docker create --name/,
    /Falló: docker cp .*[\\/]caso[\\/]paquete$/m,
    ...(conFormulario
      ? [/Falló: docker cp .*composer\.json$/m, /Falló: docker cp .*composer\.lock$/m]
      : []),
    /Falló: docker start --attach/,
    ...(conFormulario ? [/Falló: docker cp \S+:\/paquete\/servidor-formulario\/vendor$/m] : []),
    /Falló: docker cp \S+:\/tmp\/paquete\.tar\.gz$/m,
  ].entries()) {
    const paso = indice + 1;
    test(`PQ12. En un sitio ${nombre}, si Docker falla en el paso ${paso} (${pasos[indice]}), lo dice, no sigue y no queda el paquete ni el contenedor`, () => {
      test.skip(conFormulario && !CON_FORMULARIO, SIN_COMPONENTE);
      crearCaso(conFormulario);
      for (const limpieza of [0, 1]) {
        dejarPaqueteViejo(CASO);
        const resultado = empaquetarSimulado([...Array<number>(indice).fill(0), 1, limpieza]);
        esperarRechazo(CASO, resultado, motivo);
        // Antes de crear el contenedor no hay nada que borrar.
        expect(resultado.docker.map(([orden]) => orden)).toEqual([
          ...pasos.slice(0, paso),
          ...(paso > 1 ? ['rm'] : []),
        ]);
        const contenedor = resultado.docker[1]?.[2];
        if (contenedor) {
          expect(resultado.docker.at(-1)).toEqual(['rm', '--force', '--volumes', contenedor]);
        }
        const avisa = limpieza === 1 && paso > 2;
        expect(resultado.salida.includes('Aviso:'), resultado.salida).toBe(avisa);
        if (avisa) expect(resultado.salida).toContain(aviso(contenedor));
        rmSync(path.join(CASO, 'eventos.jsonl'));
      }
    });
  }
}

for (const [senal, paso, pasos, cortados] of [
  ['SIGINT', 'build-final', [], 1],
  ['SIGINT', 'build', ['build'], 1],
  // Cortarlo dejaría el contenedor: Docker lo termina de crear igual.
  ['SIGINT', 'create', ['build', 'create', 'rm'], 0],
  ['SIGTERM', 'create', ['build', 'create', 'rm'], 0],
  ['SIGINT', 'start', [...PASOS.slice(0, 4), 'rm'], 1],
  ['SIGTERM', 'start', [...PASOS.slice(0, 4), 'rm'], 1],
  ['SIGHUP', 'start', [...PASOS.slice(0, 4), 'rm'], 1],
  // El .tar.gz ya está, pero quien interrumpe no espera un paquete.
  ['SIGINT', 'rm', [...PASOS, 'rm'], 0],
] as Array<[string, string, string[], number]>) {
  test(`PQ12. Con ${senal} durante ${paso}, borra el contenedor y no queda el paquete`, () => {
    crearCaso(false);
    const signalOnArg =
      paso === 'build-final' ? path.join(CASO, 'scripts', 'build-final.mjs') : paso;
    // Lo que termina antes de la limpieza sale bien; la limpieza, según el caso.
    const previos = pasos
      .filter((orden) => orden !== 'rm' && (orden !== paso || cortados === 0))
      .map(() => 0);
    for (const limpieza of [0, 1]) {
      dejarPaqueteViejo(CASO);
      const resultado = empaquetarSimulado([...previos, limpieza], {
        signalOnArg,
        signalName: senal,
      });
      esperarRechazo(CASO, resultado, `Lo interrumpió ${senal}.`);
      expect(resultado.docker.map(([orden]) => orden)).toEqual(pasos);
      expect(resultado.cortados).toBe(cortados);
      // Ctrl+C en la terminal cierra todo su grupo: `docker create` y la
      // limpieza van en otro.
      expect(resultado.enOtroGrupo).toEqual(
        pasos.filter((orden) => orden === 'create' || orden === 'rm'),
      );
      const contenedor = resultado.docker[1]?.[2];
      if (contenedor) {
        expect(resultado.docker.at(-1)).toEqual(['rm', '--force', '--volumes', contenedor]);
      }
      const avisa = limpieza === 1 && contenedor !== undefined;
      expect(resultado.salida.includes('Aviso:'), resultado.salida).toBe(avisa);
      if (avisa) expect(resultado.salida).toContain(aviso(contenedor));
      rmSync(path.join(CASO, 'eventos.jsonl'));
    }
  });
}

test('PQ12. Si se cierra la terminal durante create, borra igual el contenedor y no queda el paquete', () => {
  crearCaso(false);
  const { estado, docker } = empaquetarSimulado(
    [0],
    {
      signalOnArg: 'create',
      signalName: 'SIGHUP',
      escribeEn: 'create',
      stdout: 'identificador del contenedor\n',
      stderr: 'aviso de Docker\n',
    },
    SIN_TERMINAL,
  );
  expect(estado).toBe(1);
  expect(docker.map(([orden]) => orden)).toEqual(['build', 'create', 'rm']);
  expect(existsSync(path.join(CASO, 'paquete'))).toBe(false);
});

test('PQ12. Si docker create falla, lo que escribe Docker sale completo, con el motivo en la salida de error', () => {
  crearCaso(false);
  // Más de lo que cabe en una tubería (64 KiB) y menos de lo que Linux admite en una variable (128 KiB).
  const motivo = `Error response from daemon: ${'x'.repeat(100_000)} fin del motivo\n`;
  const resultado = empaquetarSimulado([0, 1, 0], {
    escribeEn: 'create',
    stdout: 'lo que va a la salida normal\n',
    stderr: motivo,
  });
  esperarRechazo(CASO, resultado, 'Falló: docker create --name');
  expect(resultado.salida).toContain('lo que va a la salida normal\n');
  expect(resultado.errores).toBe(`${motivo}No se armó el paquete. Falló: docker create --name\n`);
});

test('PQ12. Si el paquete sale bien y solo falla la limpieza de Docker, queda listo y avisa', () => {
  crearCaso(false);
  const { estado, salida, docker } = empaquetarSimulado([0, 0, 0, 0, 0, 1]);
  expect(estado, salida).toBe(0);
  expect(salida).toContain('Paquete listo: paquete/');
  expect(salida).toContain(
    `Aviso: quedó un contenedor sin borrar. Bórralo con: docker rm --force ${docker[1][2]}`,
  );
});

test('PQ13. Un nombre de negocio sin letras ni números detiene el paquete antes de compilar', () => {
  crearCaso(CON_FORMULARIO);
  writeFileSync(
    path.join(CASO, 'src', 'lib', 'negocio.ts'),
    "export const negocio = { nombre: '¡¡!!' } as const;\n",
  );
  writeFileSync(path.join(CASO, 'scripts', 'build-final.mjs'), "console.log('compiló');\n");
  const resultado = empaquetar(CASO);
  esperarRechazo(CASO, resultado, 'corrígelo en src/lib/negocio.ts');
  expect(resultado.salida).not.toContain('compiló');
});

test('PQ14. Si build:final falla, no se empaqueta el dist/ de una corrida anterior', () => {
  crearCaso(CON_FORMULARIO);
  writeFileSync(path.join(CASO, 'scripts', 'build-final.mjs'), 'process.exit(1);\n');
  esperarRechazo(CASO, empaquetar(CASO), 'No se armó el paquete. build:final no pasó.');
});

test('PQ15. Si negocio.ts no carga, tampoco queda el paquete de la corrida anterior', () => {
  crearCaso(CON_FORMULARIO);
  writeFileSync(
    path.join(CASO, 'src', 'lib', 'negocio.ts'),
    "throw new Error('negocio.ts no cargó');\n",
  );
  esperarRechazo(CASO, empaquetar(CASO), 'No se armó el paquete. negocio.ts no cargó');
});
