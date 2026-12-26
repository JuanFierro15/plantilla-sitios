import childProcess from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

const { appendFileSync } = fs;
const logPath = process.env.FAKE_CHILD_LOG;
const config = JSON.parse(process.env.FAKE_CHILD_CONFIG ?? '{}');
if (config.platform) {
  Object.defineProperty(process, 'platform', { value: config.platform });
}
const contadores = {};
const clavesEnv = [
  'SITIO_DEMO',
  'SITIO_PRUEBAS',
  'SITIO_FINAL',
  'SITIO_PRUEBA_SEO',
  'LEGAL_ORIGEN_PRUEBAS',
  'legal_origen_pruebas',
  'Legal_Origen_Pruebas',
  'FORMULARIO_ORIGEN_PRUEBAS',
  'formulario_origen_pruebas',
  'Formulario_Origen_Pruebas',
  'SITIO_URL',
  'FORMULARIO_PUERTO',
];

function registrar(evento) {
  if (logPath) {
    appendFileSync(logPath, `${JSON.stringify(evento)}\n`);
  }
}

function envResumen(env) {
  const resumen = {};
  if (!env) return resumen;
  for (const clave of clavesEnv) {
    if (Object.prototype.hasOwnProperty.call(env, clave)) {
      resumen[clave] = env[clave];
    }
  }
  return resumen;
}

function accionDocker(argumentos) {
  if (argumentos.includes('down')) return 'down';
  if (argumentos.includes('up')) return 'up';
  if (argumentos.includes('composer')) return 'composer';
  if (argumentos.some((argumento) => argumento.includes('migrar.php'))) return 'migrar';
  return 'otro';
}

function siguienteStatus(nombre) {
  const valor = config.status?.[nombre];
  if (Array.isArray(valor)) {
    contadores[nombre] = (contadores[nombre] ?? 0) + 1;
    return valor[Math.min(contadores[nombre] - 1, valor.length - 1)] ?? 0;
  }
  return valor ?? 0;
}

function clasificar(comando, argumentos) {
  const texto = [String(comando), ...argumentos].join(' ');
  if (String(comando).toLowerCase().includes('taskkill')) return 'taskkill';
  if (texto.includes('playwright')) return 'playwright';
  if (argumentos.includes('compose') || String(comando) === 'docker') {
    return `docker-${accionDocker(argumentos)}`;
  }
  if (argumentos.some((argumento) => argumento.includes('astro.mjs'))) return 'build';
  if (argumentos.some((argumento) => argumento.includes('vigentes.mjs'))) return 'vigentes';
  return 'otro';
}

function statusDe(kind) {
  if (kind === 'build') return config.buildStatus ?? 0;
  if (kind === 'vigentes') return config.vigentesStatus ?? 0;
  if (kind === 'playwright') return config.playwrightStatus ?? 0;
  if (kind.startsWith('docker-')) return siguienteStatus(kind.slice('docker-'.length));
  return 0;
}

/** Termina el hijo. Con `escribeEn`, ese paso escribe antes `stdout` y `stderr`. */
function terminar(hijo, opciones, status, signal) {
  hijo.emit('exit', status, signal);
  const cerrar = () => hijo.emit('close', status, signal);
  if (!config.escribeEn || config.escribeEn !== hijo.spawnargs[1]) return cerrar();
  // Como en un proceso real, lo último puede llegar después de 'exit'.
  setTimeout(() => {
    let abiertas = 0;
    for (const canal of ['stdout', 'stderr']) {
      if (hijo[canal]) {
        abiertas += 1;
        hijo[canal].on('close', () => --abiertas || cerrar()).end(config[canal]);
      } else if (!opciones.detached) {
        // En una consola de Windows, lo que hereda un proceso aparte no se ve.
        process[canal].write(config[canal]);
      }
    }
    if (!abiertas) cerrar();
  }, 20);
}

childProcess.spawnSync = function spawnSyncSimulado(comando, args = [], opciones = {}) {
  const lista = Array.isArray(args) ? args.map(String) : [];
  const kind = clasificar(comando, lista);
  registrar({
    tipo: 'sync',
    comando: String(comando),
    args: lista,
    kind,
    env: envResumen(opciones.env),
  });
  return { status: statusDe(kind), stdout: '', stderr: '', pid: 0 };
};

childProcess.spawn = function spawnSimulado(comando, args = [], opciones = {}) {
  const lista = Array.isArray(args) ? args.map(String) : [];
  const kind = clasificar(comando, lista);
  registrar({
    tipo: 'spawn',
    comando: String(comando),
    args: lista,
    kind,
    env: envResumen(opciones.env),
    ...(opciones.detached ? { detached: true } : {}),
    // Sin la opción, Node usa tuberías.
    stdio: opciones.stdio ?? 'pipe',
  });
  if (config.throwOn === kind) {
    throw new Error(`spawn simulado falló en ${kind}`);
  }
  const hijo = new EventEmitter();
  let cortado = false;
  hijo.pid = 4242;
  hijo.spawnargs = [String(comando), ...lista];
  if (opciones.stdio?.[1] === 'pipe') hijo.stdout = new PassThrough();
  if (opciones.stdio?.[2] === 'pipe') hijo.stderr = new PassThrough();
  hijo.kill = () => {
    cortado = true;
    registrar({ tipo: 'kill', kind });
    if (config.signalOnArg) terminar(hijo, opciones, null, 'SIGKILL');
  };
  if (config.errorOn === kind) {
    setImmediate(() => hijo.emit('error', new Error(`fallo simulado en ${kind}`)));
    return hijo;
  }
  if (config.signalOn === kind || lista.includes(config.signalOnArg)) {
    const intervalo = setInterval(() => {}, 1000);
    setTimeout(() => {
      clearInterval(intervalo);
      process.emit(config.signalName ?? 'SIGINT');
      // Si no lo cortaron, termina como diga `status`.
      if (config.signalOnArg && !cortado) terminar(hijo, opciones, statusDe(kind), null);
    }, 20);
    return hijo;
  }
  const status = config.exitNullOn === kind ? null : statusDe(kind);
  setImmediate(() => terminar(hijo, opciones, status, null));
  return hijo;
};

const unlinkOriginal = fs.unlinkSync;
fs.unlinkSync = (...args) => {
  if (config.failUnlink) {
    registrar({ tipo: 'unlink-falla', path: String(args[0]) });
    throw new Error('fallo simulado de unlink');
  }
  return unlinkOriginal(...args);
};

syncBuiltinESMExports();
