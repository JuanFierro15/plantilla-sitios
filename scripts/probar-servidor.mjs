#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, statSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const compose = path.join(raiz, 'servidor', 'docker', 'compose.yaml');
const baseCompose = ['compose', '-p', 'sitio-pruebas', '-f', compose];

let procesoActual = null;

function correrDocker(argumentos) {
  return new Promise((resolver) => {
    const hijo = spawn('docker', [...baseCompose, ...argumentos], {
      cwd: raiz,
      stdio: 'inherit',
    });
    procesoActual = hijo;
    let resuelto = false;
    const terminar = (codigo) => {
      if (resuelto) return;
      resuelto = true;
      if (procesoActual === hijo) procesoActual = null;
      resolver(codigo);
    };
    hijo.on('error', () => terminar(1));
    hijo.on('exit', (codigo) => terminar(codigo ?? 1));
  });
}

function fallo(codigo) {
  return typeof codigo === 'number' && codigo !== 0 ? codigo : 1;
}

function quitarMarcadoresVacios() {
  // En Windows, Docker crea archivos vacios en el origen cuando se monta un
  // archivo encima de una carpeta montada. La configuracion de pruebas solo
  // debe existir dentro del contenedor.
  for (const relativo of ['servidor/privado/config.php', 'servidor/privado/vigentes.json']) {
    const ruta = path.join(raiz, relativo);
    try {
      if (existsSync(ruta) && statSync(ruta).isFile() && statSync(ruta).size === 0) {
        unlinkSync(ruta);
      }
    } catch {
      // Si no se puede borrar, el siguiente paso reporta el problema.
    }
  }
}

let limpiando = false;
function bajarTodo() {
  if (limpiando) return;
  limpiando = true;
  spawnSync('docker', [...baseCompose, 'down', '-v', '--remove-orphans'], {
    cwd: raiz,
    stdio: 'inherit',
  });
  quitarMarcadoresVacios();
}

function interrumpir(codigo) {
  return () => {
    if (procesoActual !== null) {
      try {
        procesoActual.kill();
      } catch {
        // El proceso ya habia terminado.
      }
    }
    bajarTodo();
    process.exit(codigo);
  };
}

process.on('SIGINT', interrumpir(130));
process.on('SIGTERM', interrumpir(143));

function prepararObjetivos(argumentos) {
  if (argumentos.length === 0) {
    return { objetivos: ['tests/servidor'], copias: [] };
  }
  const objetivos = [];
  const copias = [];
  for (let i = 0; i < argumentos.length; i += 1) {
    const argumento = argumentos[i];
    if (path.isAbsolute(argumento)) {
      const resuelto = path.resolve(argumento);
      const relativo = path.relative(raiz, resuelto);
      if (relativo !== '' && !relativo.startsWith('..') && !path.isAbsolute(relativo)) {
        objetivos.push(relativo.replaceAll('\\', '/'));
      } else {
        const destino = `/extra/${i}/${path.basename(resuelto)}`;
        copias.push({ origen: resuelto, destino });
        objetivos.push(destino);
      }
    } else {
      objetivos.push(argumento.replaceAll('\\', '/'));
    }
  }
  return { objetivos, copias };
}

// Sin esto, si la variable dejara de llegar a Docker, las pruebas pasarían con
// el motor por defecto sin avisar.
function esElMotorPedido() {
  const [motor, version] = (process.env.BASE_DATOS_IMAGEN || 'mysql:8.0').split(':');
  const { stdout, stderr } = spawnSync(
    'docker',
    [...baseCompose, 'exec', '-T', 'db', 'mysql', '-uroot', '-proot_pruebas', '-N', '-e', 'SELECT VERSION()'],
    { cwd: raiz, encoding: 'utf8' },
  );
  const real = (stdout ?? '').trim();
  console.log(`Motor de la base de datos: ${real}`);
  // `8.0` acepta 8.0.41 y `8.0.4` no: la versión pedida puede traer el parche.
  const mismaVersion = Boolean(version) && real.startsWith(version) && !/^\d/.test(real.slice(version.length));
  if (mismaVersion && real.includes('MariaDB') === (motor === 'mariadb')) return true;
  console.error(`Se pidió ${motor}:${version} y responde "${real}".`);
  if (real === '') console.error(stderr);
  return false;
}

const { objetivos, copias } = prepararObjetivos(process.argv.slice(2));

async function ejecutar() {
  try {
    // Limpia cualquier resto de una corrida anterior; si no hay nada, no importa.
    await correrDocker(['down', '-v', '--remove-orphans']);
    quitarMarcadoresVacios();

    const arriba = await correrDocker(['up', '--build', '--wait']);
    if (arriba !== 0) return fallo(arriba);
    if (!esElMotorPedido()) return 1;

    const composer = await correrDocker([
      'exec',
      '-T',
      'php',
      'composer',
      'install',
      '--working-dir=/home/sitio/servidor-formulario',
      '--no-interaction',
      '--no-progress',
    ]);
    if (composer !== 0) return fallo(composer);

    const migrar = await correrDocker([
      'exec',
      '-T',
      'php',
      'php',
      '/home/sitio/servidor-formulario/migrar.php',
    ]);
    if (migrar !== 0) return fallo(migrar);

    for (const copia of copias) {
      const carpeta = path.posix.dirname(copia.destino);
      const crear = await correrDocker(['exec', '-T', 'php', 'mkdir', '-p', carpeta]);
      if (crear !== 0) return fallo(crear);
      const copiar = await correrDocker(['cp', copia.origen, `php:${copia.destino}`]);
      if (copiar !== 0) return fallo(copiar);
    }

    const phpunit = await correrDocker([
      'exec',
      '-T',
      'php',
      'php',
      '/home/sitio/servidor-formulario/vendor/bin/phpunit',
      '--configuration',
      'tests/servidor/phpunit.xml',
      ...objetivos,
    ]);
    return phpunit === 0 ? 0 : fallo(phpunit);
  } finally {
    bajarTodo();
  }
}

ejecutar().then((codigo) => {
  process.exit(codigo);
});
