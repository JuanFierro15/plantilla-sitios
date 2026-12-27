#!/usr/bin/env node
// Decide qué trabajos caros del CI corren en un PR: solo los que ese PR puede
// afectar. En main corren siempre todos. Ante cualquier duda (no es un PR, git
// falla, no hay archivos) también corren todos.
import { spawnSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BASES = ['mysql:8.0', 'mariadb:10.6'];
// Las de scripts/probar-paquete.mjs. Un sitio sin formulario deja solo la última.
export const PAQUETE = ['mysql', 'mariadb', 'sin-formulario'];

// Una ruta terminada en / es una carpeta completa.
const AFECTAN_LA_BASE = [
  '.gitattributes',
  '.github/workflows/',
  // Una prueba corre la consulta de esta guía.
  'docs/operacion.md',
  'scripts/cambios-ci.mjs',
  'scripts/probar-servidor.mjs',
  'servidor/',
  'tests/servidor/',
];
// Al revés: el paquete lleva todo lo compilado, así que cualquier archivo lo
// afecta salvo estos. Uno nuevo que nadie agregue aquí corre su prueba. También
// deciden si corre el trabajo `cuenta`, que publica varios paquetes.
const NO_AFECTAN_EL_PAQUETE = [
  /^(?:servidor\/)?README\.md$/,
  // El ensayo de varios sitios corre un bloque de publicar.md.
  /^docs\/(?!publicar\.md$)/,
  /^playwright\.(?:formulario\.)?config\.ts$/,
  // Solo se compila con SITIO_PRUEBAS, que el paquete ignora.
  /^pruebas\//,
  /^tests\/(?:fixtures|formulario|servidor)\//,
  /^tests\/[^/]+\.spec\.ts$/,
];

function toca(archivos, rutas) {
  return archivos.some((archivo) =>
    rutas.some((ruta) => (ruta.endsWith('/') ? archivo.startsWith(ruta) : archivo === ruta)),
  );
}

/** `archivos` es null cuando no se sabe qué cambió. */
export function decidir(archivos) {
  const todo = archivos === null || archivos.length === 0;
  const ajenos =
    !todo && archivos.every((archivo) => NO_AFECTAN_EL_PAQUETE.some((ruta) => ruta.test(archivo)));
  return {
    bases: todo || toca(archivos, AFECTAN_LA_BASE) ? BASES : BASES.slice(0, 1),
    paquete: ajenos ? [] : PAQUETE,
  };
}

/**
 * Lo que cambia el PR completo, no solo su último push: así un trabajo que
 * falló no se omite en el push siguiente. En un PR, GitHub deja en HEAD la
 * fusión del PR con su base, y HEAD^1 es la base.
 */
export function archivosDelPr(evento, carpeta) {
  if (evento !== 'pull_request') return null;
  const git = (...argumentos) =>
    spawnSync('git', argumentos, { cwd: carpeta, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (git('rev-parse', '--verify', '--quiet', 'HEAD^2').status !== 0) return null;
  const cambios = git('diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD');
  if (cambios.status !== 0) return null;
  return cambios.stdout.split('\0').filter((archivo) => archivo !== '');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const archivos = archivosDelPr(process.env.GITHUB_EVENT_NAME, process.cwd());
  const lineas = Object.entries(decidir(archivos)).map(
    ([salida, lista]) => `${salida}=${JSON.stringify(lista)}`,
  );
  console.log(archivos === null ? 'Corre todo.' : `Archivos que cambia el PR: ${archivos.length}.`);
  console.log(lineas.join('\n'));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${lineas.join('\n')}\n`);
}
