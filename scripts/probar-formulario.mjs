#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, statSync, unlinkSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const puerto = process.env.FORMULARIO_PUERTO ?? '8088';
const compose = path.join(raiz, 'servidor', 'docker', 'compose.yaml');
const composeFormulario = path.join(raiz, 'servidor', 'docker', 'compose.formulario.yaml');
const baseCompose = [
  'compose',
  '-p',
  'sitio-formulario',
  '-f',
  compose,
  '-f',
  composeFormulario,
];

let procesoActual = null;
let limpiezaFallida = false;

function entornoDocker() {
  return { ...process.env, FORMULARIO_PUERTO: puerto };
}

function correrDocker(argumentos) {
  return new Promise((resolver) => {
    const hijo = spawn('docker', [...baseCompose, ...argumentos], {
      cwd: raiz,
      stdio: 'inherit',
      env: entornoDocker(),
    });
    procesoActual = hijo;
    const terminar = (codigo) => {
      if (procesoActual === hijo) procesoActual = null;
      resolver(codigo);
    };
    hijo.on('error', () => terminar(1));
    hijo.on('exit', (codigo) => terminar(codigo ?? 1));
  });
}

function fechaHoyBogota() {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const valor = (tipo) => partes.find((parte) => parte.type === tipo)?.value ?? '';
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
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
    } catch (error) {
      limpiezaFallida = true;
      process.stderr.write(`No se pudo quitar un marcador vacío: ${String(error)}\n`);
    }
  }
}

function bajarTodo() {
  const resultado = spawnSync('docker', [...baseCompose, 'down', '-v', '--remove-orphans'], {
    cwd: raiz,
    stdio: 'inherit',
    env: entornoDocker(),
  });
  if (resultado.status !== 0) {
    limpiezaFallida = true;
    process.stderr.write('No se pudo bajar el proyecto sitio-formulario.\n');
  }
  quitarMarcadoresVacios();
}

function detenerProcesoActual() {
  const hijo = procesoActual;
  if (hijo === null) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(hijo.pid), '/T', '/F'], {
        stdio: 'ignore',
      });
    } else {
      hijo.kill();
    }
  } catch {
    // El proceso ya habia terminado.
  }
}

function interrumpir(codigo) {
  return () => {
    detenerProcesoActual();
    bajarTodo();
    process.exit(codigo);
  };
}

process.on('SIGINT', interrumpir(130));
process.on('SIGTERM', interrumpir(143));

function correrComando(comando, argumentos, env) {
  return new Promise((resolver) => {
    const hijo = spawn(comando, argumentos, {
      cwd: raiz,
      stdio: 'inherit',
      env,
    });
    procesoActual = hijo;
    const terminar = (codigo) => {
      if (procesoActual === hijo) procesoActual = null;
      resolver(codigo);
    };
    hijo.on('error', () => terminar(1));
    hijo.on('exit', (codigo) => terminar(codigo ?? 1));
  });
}

async function ejecutar() {
  try {
    // Limpia cualquier resto de una corrida anterior.
    const limpiezaPrevia = await correrDocker(['down', '-v', '--remove-orphans']);
    if (limpiezaPrevia !== 0) return fallo(limpiezaPrevia);
    quitarMarcadoresVacios();

    const env = { ...process.env, FORMULARIO_PUERTO: puerto };
    delete env.SITIO_DEMO;
    delete env.SITIO_PRUEBAS;
    delete env.SITIO_FINAL;
    delete env.SITIO_PRUEBA_SEO;
    for (const clave of Object.keys(env)) {
      const mayusculas = clave.toUpperCase();
      if (mayusculas === 'LEGAL_ORIGEN_PRUEBAS' || mayusculas === 'FORMULARIO_ORIGEN_PRUEBAS') {
        delete env[clave];
      }
    }
    env.SITIO_URL = `http://localhost:${puerto}`;

    const astro = path.join(raiz, 'node_modules', 'astro', 'bin', 'astro.mjs');
    // Como en build-final: vigentes.json usa la fecha del build, y si el
    // build cruza la medianoche de Bogotá se para en vez de desfasarlos.
    const fechaAntes = fechaHoyBogota();
    const build = spawnSync(
      process.execPath,
      [astro, 'build', '--outDir', 'dist-formulario'],
      { cwd: raiz, env, stdio: 'inherit' },
    );
    if (build.status !== 0) return fallo(build.status ?? 1);
    const fechaDespues = fechaHoyBogota();
    if (fechaDespues !== fechaAntes) {
      process.stderr.write(
        `El build empezó el ${fechaAntes} y terminó el ${fechaDespues} (hora de Colombia): vuelve a correr npm run test:formulario.\n`,
      );
      return 1;
    }

    const vigentes = spawnSync(
      process.execPath,
      [
        path.join(raiz, 'scripts', 'vigentes.mjs'),
        '--salida',
        'tests/formulario/.generado/vigentes.json',
        '--fecha',
        fechaAntes,
      ],
      { cwd: raiz, env, stdio: 'inherit' },
    );
    if (vigentes.status !== 0) return fallo(vigentes.status ?? 1);

    const arriba = await correrDocker(['up', '--build', '--wait']);
    if (arriba !== 0) return fallo(arriba);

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

    const argumentosPlaywright = [
      'playwright',
      'test',
      '--config',
      'playwright.formulario.config.ts',
    ];
    const playwright =
      process.platform === 'win32'
        ? await correrComando(
            process.env.ComSpec ?? 'cmd.exe',
            ['/d', '/s', '/c', ['npx', ...argumentosPlaywright].join(' ')],
            env,
          )
        : await correrComando('npx', argumentosPlaywright, env);
    return playwright === 0 ? 0 : fallo(playwright);
  } catch (error) {
    console.error(error);
    return 1;
  } finally {
    bajarTodo();
  }
}

ejecutar().then((codigo) => {
  process.exit(codigo === 0 && limpiezaFallida ? 1 : codigo);
});
