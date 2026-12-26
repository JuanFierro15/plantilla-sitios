#!/usr/bin/env node
// Prueba el paquete de subida como quedará en el hosting: corre el comando
// real sobre una copia del sitio con los textos legales aprobados, extrae el
// .tar.gz en un Apache con la estructura de cPanel y prueba el sitio ahí.
//   npm run test:paquete                    todas las variantes del sitio
//   npm run test:paquete -- mariadb         una sola
//   npm run test:paquete -- sin-formulario  sin la API ni la base de datos
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { negocio } from '../src/lib/negocio.ts';
import {
  borrarSitioTemporal,
  crearSitioTemporal,
  quitarFormulario,
} from '../tests/ayudas/sitio-temporal.ts';
import { identificador } from './identificador.mjs';
import { matarArbol } from './probar-cliente.mjs';

// Lo que comparten el script y las pruebas de tests/paquete/.
export const RAIZ_WEB = 'public_html';
export const CARPETA_PRIVADA = 'servidor-formulario';
export const CUENTA = 'sitio';
export const CASA = `/home/${CUENTA}`;
export const PUERTO = process.env.PAQUETE_PUERTO ?? '8453';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SITIO = path.join(raiz, 'test-results', 'paquete-sitio');

const id = identificador(negocio.nombre);

export const MOTORES = { mysql: 'mysql:8.0', mariadb: 'mariadb:10.6' };
const SIN_FORMULARIO = 'sin-formulario';
/** La variante que prueba un hosting con el registro binario encendido. */
export const conRegistroBinario = (variante) => variante === 'mysql';

/** El entorno de todo lo que se corre. Cada ensayo le agrega lo suyo. */
export const env = {
  ...process.env,
  PAQUETE_PUERTO: PUERTO,
  // test:cuenta usa este entorno: no debe heredar el valor del equipo.
  BASE_DATOS_REGISTRO: '--skip-log-bin',
};
for (const clave of Object.keys(env)) {
  if (/^(?:SITIO_|LEGAL_ORIGEN_|FORMULARIO_ORIGEN_)/i.test(clave)) delete env[clave];
}

let actual = null;
// El último paquete.mjs que no terminó bien o sigue corriendo.
let empaquetador = null;

/** Las variantes que se van a correr. Lanza un error si alguna no se puede. */
function elegirVariantes(pedidas) {
  const conFormulario = existsSync(path.join(raiz, 'src', 'components', 'formulario'));
  const todas = [...Object.keys(MOTORES), SIN_FORMULARIO];
  for (const variante of pedidas) {
    if (!todas.includes(variante)) {
      throw new Error(`Variante desconocida: "${variante}". Usa ${todas.join(', ')}.`);
    }
    if (!conFormulario && variante !== SIN_FORMULARIO) {
      throw new Error(`Este sitio no tiene formulario: ${variante} no aplica. Usa ${SIN_FORMULARIO}.`);
    }
  }
  if (pedidas.length > 0) return pedidas;
  return conFormulario ? todas : [SIN_FORMULARIO];
}

function correr(comando, argumentos, opciones = {}) {
  return new Promise((resolver, rechazar) => {
    const hijo = spawn(comando, argumentos, {
      cwd: raiz,
      stdio: 'inherit',
      env,
      // Fuera de Windows abre un grupo, para poder cerrarlo con todos sus hijos.
      detached: process.platform !== 'win32',
      ...opciones,
    });
    actual = hijo;
    hijo.on('error', rechazar);
    hijo.on('exit', (codigo) => {
      actual = null;
      if (codigo === 0) resolver();
      else rechazar(new Error(`${comando} ${argumentos.slice(0, 6).join(' ')} terminó con ${codigo}`));
    });
  });
}

/** Cierra lo que esté corriendo y sus hijos: si no, seguirían escribiendo en la copia que se borra. */
function cerrarActual() {
  if (process.platform === 'win32' || !actual?.pid) {
    matarArbol(actual);
    return;
  }
  try {
    process.kill(-actual.pid, 'SIGKILL');
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
  }
}

/** Si paquete.mjs murió sin limpiar, su contenedor quedó sin quien lo borre. */
function borrarEmpaquetador() {
  if (!empaquetador) return;
  spawnSync('docker', ['rm', '--force', '--volumes', `${id}-empaquetar-${empaquetador}`], {
    stdio: 'ignore',
  });
  empaquetador = null;
}

/**
 * Un ensayo en su propio proyecto de Docker. `copias` es la carpeta donde arma
 * los sitios: se borra al terminar.
 */
export function crearEnsayo(sufijo, copias) {
  // Con el nombre del cliente: dos sitios en el mismo equipo no se bajan los
  // contenedores.
  const proyecto = `${id}-${sufijo}`;
  const compose = [
    'compose',
    '-p',
    proyecto,
    '-f',
    path.join(raiz, 'servidor', 'docker', 'compose.paquete.yaml'),
  ];
  const docker = (...argumentos) => correr('docker', [...compose, ...argumentos]);
  /** Corre las órdenes con el usuario de la cuenta y se detiene en la primera que falle. */
  const enLaCuenta = (ordenes, carpeta = CASA) =>
    docker(
      'exec',
      '-T',
      '--user',
      CUENTA,
      '--workdir',
      carpeta,
      'php',
      'bash',
      '-c',
      ['set -e', ...ordenes].join('\n'),
    );

  function bajar() {
    const resultado = spawnSync('docker', [...compose, 'down', '-v', '--remove-orphans'], {
      cwd: raiz,
      stdio: 'inherit',
      env,
    });
    if (resultado.status !== 0) {
      process.stderr.write(`No se pudo bajar el proyecto ${proyecto}.\n`);
      process.exitCode = 1;
    }
  }

  function interrumpir(codigo) {
    return () => {
      try {
        cerrarActual();
      } catch (error) {
        process.stderr.write(`No se pudo cerrar lo que estaba corriendo: ${error.message}\n`);
      }
      borrarEmpaquetador();
      bajar();
      borrarSitioTemporal(copias);
      process.exit(codigo);
    };
  }

  /** Corre la tarea. Si falla o la interrumpen, termina con error y borra las copias. */
  async function ejecutar(tarea) {
    process.on('SIGINT', interrumpir(130));
    process.on('SIGTERM', interrumpir(143));
    // Al cerrar la terminal, los hijos van en su propio grupo y no se enteran.
    process.on('SIGHUP', interrumpir(129));
    try {
      await tarea();
    } catch (error) {
      process.stderr.write(`${error.message}\n`);
      process.exitCode = 1;
    } finally {
      borrarSitioTemporal(copias);
    }
  }

  return { compose, docker, enLaCuenta, bajar, ejecutar };
}

const ensayo = crearEnsayo('paquete', SITIO);
export const COMPOSE = ensayo.compose;
const { docker, enLaCuenta, bajar } = ensayo;

export const probarCon = (configuracion, archivo, variables = {}) =>
  correr(
    process.execPath,
    [
      path.join(raiz, 'node_modules', '@playwright', 'test', 'cli.js'),
      'test',
      '--config',
      configuracion,
      archivo,
    ],
    { env: { ...env, ...variables } },
  );

/**
 * Arma el paquete con el comando real, en una copia del sitio, y devuelve la
 * ruta del .tar.gz. `cambiar` recibe la copia antes de compilarla.
 */
export async function armar({ copia, origen, cambiar }) {
  crearSitioTemporal(copia, { borrador: false, vigencia: '2025-01-01' });
  cambiar?.(copia);
  // En Linux, como una carpeta compartida: las que se crean dentro heredan el
  // setgid, y no debe llegar al paquete.
  chmodSync(copia, 0o2775);
  // Lo que puede tener el equipo de quien publica y nunca se sube.
  const privado = path.join(copia, 'servidor', 'privado');
  mkdirSync(path.join(privado, 'vendor', 'phpunit'), { recursive: true });
  writeFileSync(path.join(privado, 'vendor', 'phpunit', 'viejo.php'), '<?php\n');
  writeFileSync(path.join(privado, 'config.php'), '<?php return ["clave_del_equipo"];\n');
  const armado = correr(process.execPath, [path.join('scripts', 'paquete.mjs')], {
    cwd: copia,
    env: { ...env, SITIO_URL: origen },
  });
  empaquetador = actual.pid;
  try {
    await armado;
    empaquetador = null;
  } finally {
    borrarEmpaquetador();
  }
  const carpeta = path.join(copia, 'paquete');
  return path.join(
    carpeta,
    readdirSync(carpeta).find((nombre) => nombre.endsWith('.tar.gz')),
  );
}

/** Con el umask más cerrado: los permisos los pone el paquete, no la cuenta. */
export const extraer = (paquete) => ['umask 0077', `tar -xpzf ${paquete}`];
const EXTRAER = extraer('paquete.tar.gz');

// Los pasos de quien publica, con el usuario de la cuenta.
async function publicarConFormulario(variante) {
  await docker(
    'cp',
    path.join(raiz, 'tests', 'paquete', 'config.paquete.php'),
    `php:${CASA}/config-de-prueba.php`,
  );
  await enLaCuenta([
    ...EXTRAER,
    `sed 's/__PUERTO__/${PUERTO}/' config-de-prueba.php > ${CARPETA_PRIVADA}/config.php`,
    `chmod 600 ${CARPETA_PRIVADA}/config.php`,
    // Con el registro binario migrar falla a medias: lo corre la primera prueba,
    // que necesita ver la falla.
    ...(conRegistroBinario(variante) ? [] : [`php ${CARPETA_PRIVADA}/migrar.php`]),
  ]);
}

async function probar(variante, paquete) {
  const conFormulario = variante !== SIN_FORMULARIO;
  console.log(`\n== Paquete: ${variante} ==`);
  if (conFormulario) {
    env.BASE_DATOS_IMAGEN = MOTORES[variante];
    env.BASE_DATOS_REGISTRO = conRegistroBinario(variante) ? '--log-bin' : '--skip-log-bin';
  }
  bajar();
  try {
    await docker('up', '--build', '--wait', ...(conFormulario ? [] : ['--no-deps', 'php']));
    await docker('cp', paquete, `php:${CASA}/paquete.tar.gz`);
    if (conFormulario) await publicarConFormulario(variante);
    else await enLaCuenta(EXTRAER);
    await probarCon(
      'playwright.paquete.config.ts',
      `tests/paquete/${conFormulario ? 'formulario' : 'pagina'}.e2e.ts`,
      { PAQUETE_MOTOR: variante },
    );
  } finally {
    bajar();
  }
}

async function principal() {
  let variantes;
  try {
    variantes = elegirVariantes(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 2;
    return;
  }
  await ensayo.ejecutar(async () => {
    // Los dos motores prueban el mismo paquete; el otro se arma aparte.
    for (const conFormulario of [true, false]) {
      const grupo = variantes.filter((variante) => (variante !== SIN_FORMULARIO) === conFormulario);
      if (grupo.length === 0) continue;
      const paquete = await armar({
        copia: SITIO,
        origen: `https://localhost:${PUERTO}`,
        cambiar: conFormulario ? undefined : quitarFormulario,
      });
      for (const variante of grupo) await probar(variante, paquete);
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await principal();
}
