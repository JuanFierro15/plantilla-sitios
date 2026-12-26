#!/usr/bin/env node
// Arma en paquete/ lo que se sube al hosting, con su misma estructura, y un
// .tar.gz para extraerlo en cPanel. Si el sitio no usa el formulario, el
// paquete es solo public_html/.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { identificador } from './identificador.mjs';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const destino = path.join(raiz, 'paquete');
const dist = path.join(raiz, 'dist');
const privado = path.join(raiz, 'servidor', 'privado');
const publico = path.join(destino, 'public_html');
const CARPETA_PRIVADA = 'servidor-formulario';
const servidor = path.join(destino, CARPETA_PRIVADA);
const migraciones = path.join(raiz, 'servidor', 'migraciones');

// Listas cerradas: un archivo que no esté aquí detiene el paquete, para que
// nada nuevo quede publicado (ni falte) sin que alguien lo decida.
const EXTENSIONES_PUBLICAS = new Set([
  '.avif',
  '.css',
  '.html',
  '.ico',
  '.jpg',
  '.js',
  '.png',
  '.svg',
  '.txt',
  '.webp',
  '.woff',
  '.woff2',
  '.xml',
]);
// Los .md publicados son solo las versiones de los documentos legales.
const DOCUMENTO_LEGAL = /^legal\/[a-z-]+\/v[1-9]\d*\.md$/;
// _headers solo lo lee Cloudflare Pages; en Apache manda .htaccess.
const SOLO_CLOUDFLARE = '_headers';
const API = ['solicitud.php'];
const LLAMADA_API = 'api/solicitud.php';
const PRIVADOS = [
  'arranque.php',
  'config.ejemplo.php',
  'migrar.php',
  'titular.php',
  'vigentes.json',
];
// Están en servidor/privado y no se suben.
const PRIVADOS_FUERA = new Set(['config.php', 'composer.json', 'composer.lock', 'vendor', 'src']);
// Por el nombre, para que no entre una copia de config.php ni un respaldo de
// la base: migrar.php ejecuta todo lo que haya en migraciones/.
const CLASE = /^(?:[A-Z]\w*\/)*[A-Z]\w*\.php$/;
const MIGRACION = /^\d{3}_\w+\.sql$/;
// Con formulario, sin ellos no se arma el paquete, o el servidor no arranca.
const NECESARIOS = [
  ...API.map((archivo) => `servidor/publico/${archivo}`),
  ...[...PRIVADOS, 'composer.json', 'composer.lock', 'src/PuntoEntrada.php'].map(
    (archivo) => `servidor/privado/${archivo}`,
  ),
];
const COMPONENTE = 'src/components/formulario';
// Lo que borra el paso 2 de "Quitar el formulario", en el README.
const RESTOS = [
  COMPONENTE,
  'src/lib/opciones-formulario.ts',
  'tests/formulario/formulario.spec.ts',
  'tests/formulario/formulario.e2e.ts',
  'tests/formulario/formulario-plantilla.spec.ts',
  'tests/formulario/formulario-sitio.spec.ts',
  'tests/formulario/probar-formulario.spec.ts',
  'tests/formulario/mensaje-telefono.spec.ts',
  'tests/formulario/config.formulario.php',
  'scripts/probar-formulario.mjs',
  'playwright.formulario.config.ts',
  'servidor/docker/compose.formulario.yaml',
  'tests/paquete/formulario.e2e.ts',
  'tests/paquete/config.paquete.php',
];

let actual = null;
let senal = null;

function listar(carpeta) {
  return readdirSync(carpeta, { recursive: true, withFileTypes: true })
    .filter((entrada) => !entrada.isDirectory())
    .map((entrada) => {
      const ruta = path.join(entrada.parentPath, entrada.name);
      if (!entrada.isFile()) throw new Error(`${ruta} no es un archivo normal.`);
      return path.relative(carpeta, ruta).split(path.sep).join('/');
    })
    .sort();
}

/**
 * Exige que `ruta` sea un archivo normal, con las mayúsculas exactas: Windows
 * acepta otras, y en el hosting ese archivo no existiría.
 */
function exigirArchivo(ruta, falta) {
  let completa = raiz;
  for (const nombre of ruta.split('/')) {
    const carpeta = statSync(completa, { throwIfNoEntry: false });
    if (!carpeta?.isDirectory() || !readdirSync(completa).includes(nombre)) throw new Error(falta);
    completa = path.join(completa, nombre);
  }
  // Un enlace podría traer el contenido de config.php.
  if (!lstatSync(completa).isFile()) throw new Error(`${ruta} no es un archivo normal.`);
}

function copiar(origen, final) {
  mkdirSync(path.dirname(final), { recursive: true });
  copyFileSync(origen, final);
}

function correr(
  comando,
  argumentos,
  falla = `Falló: ${comando} ${argumentos.slice(0, 2).join(' ')}`,
) {
  return new Promise((resolver, rechazar) => {
    if (senal) throw new Error(`Lo interrumpió ${senal}.`);
    // Ctrl+C le llega a todo el grupo de la terminal, y `docker create` debe
    // terminar para que después se borre su contenedor.
    const aparte = argumentos[0] === 'create';
    actual = spawn(comando, argumentos, {
      cwd: raiz,
      // En Windows, un proceso aparte no puede escribir en esta consola: sin
      // las tuberías se perdería el motivo que da Docker.
      stdio: aparte ? ['inherit', 'pipe', 'pipe'] : 'inherit',
      detached: aparte,
      windowsHide: true,
    });
    // Sin pipe(): si la terminal se cierra, dejaría de leer y nunca llegaría 'close'.
    actual.stdout?.on('data', (texto) => process.stdout.write(texto));
    actual.stderr?.on('data', (texto) => process.stderr.write(texto));
    actual.on('error', (error) =>
      rechazar(new Error(`No se pudo correr ${comando}: ${error.message}`)),
    );
    // 'close' y no 'exit': llega cuando ya se leyó toda la salida.
    actual.on('close', (codigo) => {
      actual = null;
      if (senal) rechazar(new Error(`Lo interrumpió ${senal}.`));
      else if (codigo === 0) resolver();
      else rechazar(new Error(falla));
    });
  });
}

// Lo decide lo compilado, que es lo que se publica: si alguna página o script
// llama a la API, sin el servidor cada envío fallaría. Da el primer archivo
// que la llama.
function buscarLlamada() {
  return listar(dist).find(
    (archivo) =>
      ['.html', '.js'].includes(path.posix.extname(archivo).toLowerCase()) &&
      readFileSync(path.join(dist, archivo), 'utf8').includes(LLAMADA_API),
  );
}

// No basta con mirar si existe servidor/privado/: vigentes.mjs la crea.
function comprobarServidor(llamada) {
  // Un texto que nombra la API no debe publicar el servidor de un sitio sin formulario.
  if (!existsSync(path.join(raiz, COMPONENTE, 'Formulario.astro'))) {
    throw new Error(
      `dist/${llamada} nombra ${LLAMADA_API}, pero el sitio no tiene ${COMPONENTE}/Formulario.astro: quita esa mención o devuelve el formulario.`,
    );
  }
  for (const necesario of NECESARIOS) {
    exigirArchivo(
      necesario,
      `El sitio llama a ${LLAMADA_API} y falta ${necesario}. Las mayúsculas también cuentan.`,
    );
  }
  if (!existsSync(migraciones) || !listar(migraciones).some((archivo) => /^001_/.test(archivo))) {
    throw new Error(
      `El sitio llama a ${LLAMADA_API} y falta servidor/migraciones/ con su primer archivo, 001_….sql.`,
    );
  }
}

function comprobarSinFormulario() {
  const restos = RESTOS.filter((resto) => existsSync(path.join(raiz, resto)));
  if (restos.length > 0) {
    throw new Error(
      `Ninguna página llama a ${LLAMADA_API}, pero queda ${restos.join(', ')}: termina la receta "Quitar el formulario" del README.`,
    );
  }
}

function copiarPublico() {
  const archivos = listar(dist).filter((archivo) => archivo !== SOLO_CLOUDFLARE);
  for (const necesario of ['.htaccess', 'index.html', '404.html', 'robots.txt']) {
    if (!archivos.includes(necesario)) throw new Error(`Falta ${necesario} en dist/.`);
  }
  for (const archivo of archivos) {
    const permitido =
      archivo === '.htaccess' ||
      DOCUMENTO_LEGAL.test(archivo) ||
      (!archivo.split('/').some((parte) => parte.startsWith('.')) &&
        // Windows junta API/ con api/, y en el hosting solicitud.php quedaría en la otra.
        !/^api\//i.test(archivo) &&
        EXTENSIONES_PUBLICAS.has(path.posix.extname(archivo).toLowerCase()));
    if (!permitido) {
      throw new Error(
        `dist/${archivo} no está en la lista de lo que se publica (scripts/paquete.mjs).`,
      );
    }
    copiar(path.join(dist, archivo), path.join(publico, archivo));
  }
}

function copiarApi() {
  const api = path.join(raiz, 'servidor', 'publico');
  for (const archivo of listar(api)) {
    if (!API.includes(archivo)) {
      throw new Error(
        `servidor/publico/${archivo} no está en la lista de lo que se publica (scripts/paquete.mjs).`,
      );
    }
  }
  for (const archivo of API) {
    copiar(path.join(api, archivo), path.join(publico, 'api', archivo));
  }
}

function copiarPrivado() {
  // Que los de PRIVADOS sean archivos normales ya lo miró comprobarServidor.
  for (const entrada of readdirSync(privado)) {
    if (!PRIVADOS.includes(entrada) && !PRIVADOS_FUERA.has(entrada)) {
      throw new Error(
        `servidor/privado/${entrada} no está en la lista de lo que se sube (scripts/paquete.mjs).`,
      );
    }
  }
  for (const archivo of PRIVADOS) {
    copiar(path.join(privado, archivo), path.join(servidor, archivo));
  }
  for (const [origen, carpeta, nombre, descripcion] of [
    [path.join(privado, 'src'), 'src', CLASE, 'una clase, como PuntoEntrada.php'],
    [migraciones, 'migraciones', MIGRACION, 'una migración, como 001_tablas.sql'],
  ]) {
    for (const archivo of listar(origen)) {
      if (!nombre.test(archivo)) {
        throw new Error(`${carpeta}/${archivo} no se llama como ${descripcion}: no se sube.`);
      }
      copiar(path.join(origen, archivo), path.join(servidor, carpeta, archivo));
    }
  }
}

// La página publica los documentos y el servidor compara contra
// vigentes.json: si no son los mismos, rechazaría todos los envíos. Sin
// formulario se compara igual: así dist/ es el que build:final aprobó.
function comprobarHuellas() {
  const { documentos } = JSON.parse(readFileSync(path.join(privado, 'vigentes.json'), 'utf8'));
  for (const [documento, { version, huella }] of Object.entries(documentos)) {
    // El aviso de privacidad va dentro de la página y no tiene su propio .md.
    if (documento === 'aviso-privacidad') continue;
    const carpeta = `dist/legal/${documento}`;
    exigirArchivo(`${carpeta}/index.html`, `Falta la página de ${documento} en dist/.`);
    const texto = `${carpeta}/v${version}.md`;
    exigirArchivo(texto, `Falta ${documento} v${version} en dist/.`);
    if (createHash('sha256').update(readFileSync(path.join(raiz, texto))).digest('hex') !== huella) {
      throw new Error(`La huella de ${documento} v${version} no coincide con vigentes.json.`);
    }
  }
}

function marcaDeTiempo() {
  // sv-SE da AAAA-MM-DD HH:MM.
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Bogota',
    dateStyle: 'short',
    timeStyle: 'short',
  })
    .format(new Date())
    .replace(' ', '-')
    .replace(':', '');
}

// Las librerías se instalan y el .tar.gz se arma dentro de Docker: este
// equipo puede no tener PHP, y así los permisos no dependen de Windows. El
// .tar.gz lleva también las carpetas, con sus permisos: si no, los pondría el
// umask de la cuenta, y con 775 o 700 algunos hostings responden 500 o 403.
// public_html no va: sus permisos los pone el hosting.
async function instalarYComprimir(id, conFormulario) {
  const imagen = `${id}-empaquetar`;
  const nombre = `${id}-${marcaDeTiempo()}.tar.gz`;
  const carpetas = conFormulario ? `public_html ${CARPETA_PRIVADA}` : 'public_html';
  const orden = [
    'set -eo pipefail',
    ...(conFormulario
      ? [
          `cd /paquete/${CARPETA_PRIVADA}`,
          // Se detiene si una clase no está en el archivo con su nombre: en Windows no se nota.
          'composer install --no-dev --no-interaction --no-progress --no-scripts --no-plugins --optimize-autoloader --strict-psr-autoloader',
          'rm composer.json composer.lock',
        ]
      : []),
    'cd /paquete',
    // Con cinco cifras quita también el setgid, que una carpeta compartida en
    // Linux les pasa a las que se crean dentro.
    `find ${carpetas} -type d -exec chmod 00755 {} +`,
    `find ${carpetas} -type f -exec chmod 644 {} +`,
    ...(conFormulario ? [`chmod 00700 ${CARPETA_PRIVADA}`] : []),
    `find ${carpetas} ! -path public_html -print0 | LC_ALL=C sort -z > /tmp/lista`,
    'tar --null --no-recursion -T /tmp/lista --owner=0 --group=0 --numeric-owner -czf /tmp/paquete.tar.gz',
  ].join('\n');
  await correr('docker', ['build', '--quiet', '--tag', imagen, path.join(raiz, 'servidor', 'docker')]);
  const contenedor = `${imagen}-${process.pid}`;
  let creado = false;
  try {
    await correr('docker', [
      'create',
      '--name',
      contenedor,
      '--env',
      'COMPOSER_ALLOW_SUPERUSER=1',
      imagen,
      'bash',
      '-c',
      orden,
    ]);
    creado = true;
    await correr('docker', ['cp', destino, `${contenedor}:/paquete`]);
    if (conFormulario) {
      for (const archivo of ['composer.json', 'composer.lock']) {
        await correr('docker', [
          'cp',
          path.join(privado, archivo),
          `${contenedor}:/paquete/${CARPETA_PRIVADA}/${archivo}`,
        ]);
      }
    }
    await correr('docker', ['start', '--attach', contenedor]);
    if (conFormulario) {
      await correr('docker', ['cp', `${contenedor}:/paquete/${CARPETA_PRIVADA}/vendor`, servidor]);
    }
    await correr('docker', ['cp', `${contenedor}:/tmp/paquete.tar.gz`, path.join(destino, nombre)]);
  } finally {
    // Aparte, para que otro Ctrl+C no lo corte. Y sin bloquear, para enterarse de esa señal.
    const borrado = await new Promise((resolver) => {
      spawn('docker', ['rm', '--force', '--volumes', contenedor], {
        stdio: 'ignore',
        detached: true,
        windowsHide: true,
      })
        .on('error', () => resolver(false))
        .on('close', (codigo) => resolver(codigo === 0));
    });
    // Con una señal, `docker create` alcanza a terminar sin que se marque.
    if ((creado || senal) && !borrado) {
      process.stderr.write(
        `Aviso: quedó un contenedor sin borrar. Bórralo con: docker rm --force ${contenedor}\n`,
      );
    }
  }
  if (senal) throw new Error(`Lo interrumpió ${senal}.`);
  return nombre;
}

async function empaquetar() {
  const opciones = process.argv.slice(2);
  if (opciones.length > 1 || (opciones.length === 1 && opciones[0] !== '--muestra')) {
    throw new Error('Este comando solo recibe la opción --muestra, una vez y sin valor.');
  }
  const sitio = process.env.SITIO_URL ?? '';
  if (!/^https:\/\//i.test(sitio)) {
    throw new Error('Define SITIO_URL con el dominio final y https, por ejemplo https://cliente.com.');
  }
  // Aquí y no arriba: si negocio.ts no carga, el paquete viejo ya se borró.
  const { negocio } = await import('../src/lib/negocio.ts');
  const id = identificador(negocio.nombre);
  // --muestra la decide build:final, que la compara con SITIO_DE_MUESTRA.
  await correr(
    process.execPath,
    [path.join(raiz, 'scripts', 'build-final.mjs'), ...opciones],
    'build:final no pasó.',
  );
  const llamada = buscarLlamada();
  const conFormulario = llamada !== undefined;
  if (conFormulario) comprobarServidor(llamada);
  else comprobarSinFormulario();
  copiarPublico();
  if (conFormulario) {
    copiarApi();
    copiarPrivado();
  }
  comprobarHuellas();
  return { nombre: await instalarYComprimir(id, conFormulario), conFormulario };
}

// Con la terminal cerrada, escribir falla: sin esto, Node termina antes de limpiar.
for (const salida of [process.stdout, process.stderr]) salida.on('error', () => {});
// Sin esto, Ctrl+C o cerrar la terminal terminan el proceso antes de borrar el contenedor.
for (const nombre of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(nombre, () => {
    senal = nombre;
    // `docker create` no se corta: Docker podría crear el contenedor después de
    // que se intentó borrar.
    if (actual?.spawnargs[1] !== 'create') actual?.kill('SIGKILL');
  });
}

// Un paquete viejo no debe quedar como si fuera el de esta corrida.
rmSync(destino, { recursive: true, force: true });
try {
  const { nombre, conFormulario } = await empaquetar();
  const contenido = conFormulario
    ? `con formulario: trae public_html/ y ${CARPETA_PRIVADA}/`
    : 'sin formulario: trae solo public_html/';
  console.log(`Paquete listo: paquete/${nombre} (${contenido}).`);
} catch (error) {
  rmSync(destino, { recursive: true, force: true });
  process.stderr.write(`No se armó el paquete. ${error.message}\n`);
  process.exitCode = 1;
}
