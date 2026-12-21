#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const astroBin = path.join(raiz, 'node_modules', 'astro', 'bin', 'astro.mjs');

// La fecha legal se mira antes y después del build: si son iguales, el build
// usó esa misma fecha, y vigentes.json se genera con ella. Si el build cruzó
// la medianoche de Bogotá, dist/ y vigentes.json podrían no coincidir.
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

const fechaAntes = fechaHoyBogota();
const env = { ...process.env, SITIO_FINAL: '1' };
for (const clave of Object.keys(env)) {
  const mayusculas = clave.toUpperCase();
  if (mayusculas === 'LEGAL_ORIGEN_PRUEBAS' || mayusculas === 'FORMULARIO_ORIGEN_PRUEBAS') {
    delete env[clave];
  }
}

const resultado = spawnSync(
  process.execPath,
  [astroBin, 'build', ...process.argv.slice(2)],
  {
    cwd: raiz,
    env,
    stdio: 'inherit',
  },
);

if (resultado.status !== 0) {
  process.exit(resultado.status ?? 1);
}

const fechaDespues = fechaHoyBogota();
if (fechaDespues !== fechaAntes) {
  process.stderr.write(
    `El build final empezó el ${fechaAntes} y terminó el ${fechaDespues} (hora de Colombia): vuelve a correr npm run build:final para que dist/ y vigentes.json usen la misma fecha.\n`,
  );
  process.exit(1);
}

const vigentes = spawnSync(
  process.execPath,
  [path.join(raiz, 'scripts', 'vigentes.mjs'), '--fecha', fechaAntes],
  { cwd: raiz, env, stdio: 'inherit' },
);
process.exit(vigentes.status ?? 1);
