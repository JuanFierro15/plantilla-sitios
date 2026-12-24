#!/usr/bin/env node
// Arma en paquete/ lo que se sube al hosting, con su misma estructura, y un
// .tar.gz para extraerlo en cPanel. Si el sitio no usa el formulario, el
// paquete es solo public_html/.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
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

function copiar(origen, final) {
  mkdirSync(path.dirname(final), { recursive: true });
  copyFileSync(origen, final);
}

function correr(comando, argumentos) {
  const resultado = spawnSync(comando, argumentos, { cwd: raiz, stdio: 'inherit' });
  if (resultado.error) throw new Error(`No se pudo correr ${comando}: ${resultado.error.message}`);
  if (resultado.status !== 0) {
    throw new Error(`Falló: ${comando} ${argumentos.slice(0, 2).join(' ')}`);
  }
}

// Lo decide lo compilado, que es lo que se publica: si alguna página o script
// llama a la API, sin el servidor cada envío fallaría.
function usaFormulario() {
  return listar(dist).some(
    (archivo) =>
      ['.html', '.js'].includes(path.posix.extname(archivo).toLowerCase()) &&
      readFileSync(path.join(dist, archivo), 'utf8').includes(LLAMADA_API),
  );
}

// No basta con mirar si existe servidor/privado/: vigentes.mjs la crea.
function comprobarServidor() {
  for (const necesario of ['servidor/publico/solicitud.php', 'servidor/privado/arranque.php']) {
    if (!existsSync(path.join(raiz, necesario))) {
      throw new Error(`El sitio llama a ${LLAMADA_API} y falta ${necesario}.`);
    }
  }
  for (const [carpeta, extension] of [
    ['servidor/privado/src', '.php'],
    ['servidor/migraciones', '.sql'],
  ]) {
    const ruta = path.join(raiz, carpeta);
    if (!existsSync(ruta) || !listar(ruta).some((archivo) => path.extname(archivo) === extension)) {
      throw new Error(
        `El sitio llama a ${LLAMADA_API} y falta ${carpeta}/ con sus archivos ${extension}.`,
      );
    }
  }
}

function comprobarSinFormulario() {
  if (existsSync(path.join(raiz, 'src', 'components', 'formulario'))) {
    throw new Error(
      `Ninguna página llama a ${LLAMADA_API}, pero src/components/formulario/ sigue ahí: termina la receta "Quitar el formulario" del README.`,
    );
  }
}

function copiarPublico() {
  const archivos = listar(dist).filter((archivo) => archivo !== SOLO_CLOUDFLARE);
  for (const necesario of ['.htaccess', 'index.html', '404.html']) {
    if (!archivos.includes(necesario)) throw new Error(`Falta ${necesario} en dist/.`);
  }
  for (const archivo of archivos) {
    const permitido =
      archivo === '.htaccess' ||
      DOCUMENTO_LEGAL.test(archivo) ||
      (!archivo.split('/').some((parte) => parte.startsWith('.')) &&
        !archivo.startsWith('api/') &&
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
  for (const [origen, carpeta, extension] of [
    [path.join(privado, 'src'), 'src', '.php'],
    [migraciones, 'migraciones', '.sql'],
  ]) {
    for (const archivo of listar(origen)) {
      const oculto = archivo.split('/').some((parte) => parte.startsWith('.'));
      if (oculto || path.extname(archivo) !== extension) {
        throw new Error(`${carpeta}/${archivo} no es un archivo ${extension} de los que se suben.`);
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
    const ruta = path.join(publico, 'legal', documento, `v${version}.md`);
    if (!existsSync(ruta)) throw new Error(`Falta ${documento} v${version} en dist/.`);
    if (createHash('sha256').update(readFileSync(ruta)).digest('hex') !== huella) {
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
// .tar.gz lleva solo archivos: al extraerlo no cambia los permisos de las
// carpetas que ya existen, como public_html.
function instalarYComprimir(id, conFormulario) {
  const imagen = `${id}-empaquetar`;
  const nombre = `${id}-${marcaDeTiempo()}.tar.gz`;
  const carpetas = conFormulario ? `public_html ${CARPETA_PRIVADA}` : 'public_html';
  const orden = [
    'set -eo pipefail',
    ...(conFormulario
      ? [
          `cd /paquete/${CARPETA_PRIVADA}`,
          'composer install --no-dev --no-interaction --no-progress --no-scripts --no-plugins',
          'rm composer.json composer.lock',
        ]
      : []),
    'cd /paquete',
    `find ${carpetas} -type f -print0 | LC_ALL=C sort -z > /tmp/lista`,
    'tar --null -T /tmp/lista --mode=u=rw,go=r --owner=0 --group=0 --numeric-owner -czf /tmp/paquete.tar.gz',
  ].join('\n');
  correr('docker', ['build', '--quiet', '--tag', imagen, path.join(raiz, 'servidor', 'docker')]);
  const contenedor = `${imagen}-${process.pid}`;
  let creado = false;
  try {
    correr('docker', [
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
    correr('docker', ['cp', destino, `${contenedor}:/paquete`]);
    if (conFormulario) {
      for (const archivo of ['composer.json', 'composer.lock']) {
        correr('docker', [
          'cp',
          path.join(privado, archivo),
          `${contenedor}:/paquete/${CARPETA_PRIVADA}/${archivo}`,
        ]);
      }
    }
    correr('docker', ['start', '--attach', contenedor]);
    if (conFormulario) {
      correr('docker', ['cp', `${contenedor}:/paquete/${CARPETA_PRIVADA}/vendor`, servidor]);
    }
    correr('docker', ['cp', `${contenedor}:/tmp/paquete.tar.gz`, path.join(destino, nombre)]);
  } finally {
    const limpieza = spawnSync('docker', ['rm', '--force', '--volumes', contenedor], {
      stdio: 'ignore',
    });
    if (creado && limpieza.status !== 0) {
      process.stderr.write(
        `Aviso: quedó un contenedor sin borrar. Bórralo con: docker rm --force ${contenedor}\n`,
      );
    }
  }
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
  const final = spawnSync(
    process.execPath,
    [path.join(raiz, 'scripts', 'build-final.mjs'), ...opciones],
    { cwd: raiz, stdio: 'inherit' },
  );
  if (final.status !== 0) throw new Error('build:final no pasó.');
  const conFormulario = usaFormulario();
  if (conFormulario) comprobarServidor();
  else comprobarSinFormulario();
  copiarPublico();
  if (conFormulario) {
    copiarApi();
    copiarPrivado();
  }
  comprobarHuellas();
  return { nombre: instalarYComprimir(id, conFormulario), conFormulario };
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
