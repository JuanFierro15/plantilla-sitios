#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VARIANTES = ['nombre', 'textos', 'sin-reembolso', 'completo'];
export const NOMBRE_CLIENTE = 'Panadería & Café La Espiga';
export const VIGENCIA_CLIENTE = '2026-12-21';

const RUTA_SCRIPT = fileURLToPath(import.meta.url);
const RAIZ = path.resolve(path.dirname(RUTA_SCRIPT), '..');
const NOMBRE_COPIA = '.cliente-simulado';

function rutaVisible(raiz, ruta) {
  return path.relative(raiz, ruta).split(path.sep).join('/');
}

function mensajeNoEncontrado(raiz, ruta, descripcion) {
  return new Error(`No se encontró ${descripcion} en ${rutaVisible(raiz, ruta)}`);
}

export function parsearArgumentos(argv) {
  let variante = 'completo';
  const argumentosPlaywright = [];
  const validas = VARIANTES.join(', ');
  for (let i = 0; i < argv.length; i += 1) {
    const argumento = argv[i];
    if (argumento === '--variante') {
      const valor = argv[i + 1];
      if (valor === undefined || valor.startsWith('--')) {
        throw new Error(`Falta el valor de --variante. Variantes válidas: ${validas}.`);
      }
      i += 1;
      if (!VARIANTES.includes(valor)) {
        throw new Error(`Variante desconocida: "${valor}". Variantes válidas: ${validas}.`);
      }
      variante = valor;
    } else {
      argumentosPlaywright.push(argumento);
    }
  }
  return { variante, argumentosPlaywright };
}

function quitarEnlaces(carpeta) {
  for (const entrada of readdirSync(carpeta, { withFileTypes: true })) {
    const ruta = path.join(carpeta, entrada.name);
    const info = lstatSync(ruta);
    if (info.isSymbolicLink()) {
      unlinkSync(ruta);
    } else if (info.isDirectory()) {
      quitarEnlaces(ruta);
    }
  }
}

export function borrarCopia(raiz = RAIZ) {
  const copia = path.join(raiz, NOMBRE_COPIA);
  let info;
  try {
    info = lstatSync(copia);
  } catch (error) {
    if (error?.code === 'ENOENT') return;
    throw error;
  }
  if (info.isSymbolicLink()) {
    unlinkSync(copia);
    return;
  }
  quitarEnlaces(copia);
  rmSync(copia, { recursive: true, force: true });
}

function listarArchivosRepositorio(raiz) {
  const resultado = spawnSync('git', ['ls-files', '-co', '--exclude-standard', '-z'], {
    cwd: raiz,
    encoding: 'utf8',
    maxBuffer: 20 * 1024 * 1024,
  });
  if (resultado.error || resultado.status !== 0) {
    const detalle = `${resultado.stderr ?? ''}${resultado.stdout ?? ''}`.trim();
    throw new Error(`No se pudieron listar los archivos del repositorio con git ls-files: ${detalle}`);
  }
  return resultado.stdout
    .split('\0')
    .filter((archivo) => archivo !== '')
    .filter((archivo) => existsSync(path.join(raiz, archivo)));
}

export function copiarArchivos(raiz, destino) {
  const archivos = listarArchivosRepositorio(raiz);
  for (const archivo of archivos) {
    const origen = path.join(raiz, archivo);
    const copia = path.join(destino, archivo);
    mkdirSync(path.dirname(copia), { recursive: true });
    cpSync(origen, copia);
  }
  return archivos;
}

export function enlazarNodeModules(raizModulos, destinoModulos) {
  mkdirSync(destinoModulos, { recursive: true });
  for (const nombre of readdirSync(raizModulos)) {
    if (nombre === '.astro' || nombre === '.vite') continue;
    const origen = path.join(raizModulos, nombre);
    const info = lstatSync(origen);
    if (!info.isDirectory() && !info.isSymbolicLink()) continue;
    if (nombre.startsWith('@') && info.isDirectory()) {
      const destinoScope = path.join(destinoModulos, nombre);
      mkdirSync(destinoScope, { recursive: true });
      for (const paquete of readdirSync(origen)) {
        const origenPaquete = path.join(origen, paquete);
        const infoPaquete = lstatSync(origenPaquete);
        if (!infoPaquete.isDirectory() && !infoPaquete.isSymbolicLink()) continue;
        symlinkSync(origenPaquete, path.join(destinoScope, paquete), 'junction');
      }
    } else {
      symlinkSync(origen, path.join(destinoModulos, nombre), 'junction');
    }
  }
}

function archivosLegales(raiz) {
  const base = path.join(raiz, 'src', 'content', 'legal');
  if (!existsSync(base)) {
    throw mensajeNoEncontrado(raiz, base, 'la carpeta de documentos legales');
  }
  const archivos = [];
  for (const entrada of readdirSync(base, { withFileTypes: true })) {
    if (!entrada.isDirectory()) continue;
    const carpeta = path.join(base, entrada.name);
    for (const archivo of readdirSync(carpeta)
      .filter((nombre) => /^v\d+\.md$/.test(nombre))
      .sort()) {
      archivos.push(path.join(carpeta, archivo));
    }
  }
  if (archivos.length === 0) {
    throw new Error(`No se encontraron archivos v<n>.md en ${rutaVisible(raiz, base)}`);
  }
  return archivos;
}

function aplicarNombre(raiz) {
  const ruta = path.join(raiz, 'src', 'lib', 'negocio.ts');
  if (!existsSync(ruta)) {
    throw mensajeNoEncontrado(raiz, ruta, 'el archivo del nombre del negocio');
  }
  const contenido = readFileSync(ruta, 'utf8');
  const buscado = "'Nombre del negocio'";
  if (!contenido.includes(buscado)) {
    throw mensajeNoEncontrado(raiz, ruta, buscado);
  }
  writeFileSync(ruta, contenido.replace(buscado, `'${NOMBRE_CLIENTE}'`), 'utf8');
}

function aplicarTextos(raiz) {
  for (const ruta of archivosLegales(raiz)) {
    const vista = rutaVisible(raiz, ruta);
    let contenido = readFileSync(ruta, 'utf8');
    const marcas = contenido.match(/\[\[(?:PENDIENTE|EJEMPLO):[\s\S]*?\]\]/gi);
    if (!marcas || marcas.length === 0) {
      throw new Error(`No se encontraron marcas PENDIENTE o EJEMPLO en ${vista}`);
    }
    contenido = contenido.replace(
      /\[\[(?:PENDIENTE|EJEMPLO):\s*([\s\S]*?)\]\]/gi,
      '$1',
    );
    if (/\[\[(?:PENDIENTE|EJEMPLO):/i.test(contenido)) {
      throw new Error(`Quedaron marcas sin reemplazar en ${vista}`);
    }
    if (!/^borrador:\s*(?:true|false)\s*$/m.test(contenido)) {
      throw new Error(`No se encontró el campo borrador en ${vista}`);
    }
    contenido = contenido.replace(/^borrador:\s*(?:true|false)\s*$/m, 'borrador: false');
    if (!/^vigencia:\s*\d{4}-\d{2}-\d{2}\s*$/m.test(contenido)) {
      throw new Error(`No se encontró el campo vigencia en ${vista}`);
    }
    contenido = contenido.replace(
      /^vigencia:\s*\d{4}-\d{2}-\d{2}\s*$/m,
      `vigencia: ${VIGENCIA_CLIENTE}`,
    );
    writeFileSync(ruta, contenido, 'utf8');
  }
}

function aplicarSinReembolso(raiz) {
  const carpetaReembolso = path.join(raiz, 'src', 'content', 'legal', 'reembolso');
  if (!existsSync(carpetaReembolso)) {
    throw mensajeNoEncontrado(raiz, carpetaReembolso, 'la carpeta de reembolso');
  }
  if (!readdirSync(carpetaReembolso).some((archivo) => /^v\d+\.md$/.test(archivo))) {
    throw new Error(
      `No se encontró ningún archivo v<n>.md en ${rutaVisible(raiz, carpetaReembolso)}`,
    );
  }
  rmSync(carpetaReembolso, { recursive: true, force: true });

  const carpetaTerminos = path.join(raiz, 'src', 'content', 'legal', 'terminos');
  if (!existsSync(carpetaTerminos)) {
    throw mensajeNoEncontrado(raiz, carpetaTerminos, 'la carpeta de términos');
  }
  const archivos = readdirSync(carpetaTerminos)
    .filter((archivo) => /^v\d+\.md$/.test(archivo))
    .sort();
  if (archivos.length === 0) {
    throw new Error(
      `No se encontraron archivos v<n>.md en ${rutaVisible(raiz, carpetaTerminos)}`,
    );
  }
  for (const archivo of archivos) {
    const ruta = path.join(carpetaTerminos, archivo);
    const contenido = readFileSync(ruta, 'utf8');
    const lineas = contenido.split('\n');
    const inicio = lineas.findIndex((linea) =>
      /^##\s+\d+\.\s+Retracto y reembolso\s*$/.test(linea),
    );
    if (inicio === -1) {
      throw new Error(`No se encontró la sección "Retracto y reembolso" en ${rutaVisible(raiz, ruta)}`);
    }
    let fin = lineas.findIndex((linea, indice) => indice > inicio && /^##\s+/.test(linea));
    if (fin === -1) fin = lineas.length;
    const resultado = [...lineas.slice(0, inicio), ...lineas.slice(fin)].join('\n');
    writeFileSync(ruta, resultado, 'utf8');
  }
}

function reemplazarReadme(raiz) {
  const ruta = path.join(raiz, 'README.md');
  if (!existsSync(ruta)) {
    throw mensajeNoEncontrado(raiz, ruta, 'el README de la raíz');
  }
  const contenido = readFileSync(ruta, 'utf8');
  if (!contenido.includes('# plantilla-sitios')) {
    throw mensajeNoEncontrado(raiz, ruta, '# plantilla-sitios');
  }
  writeFileSync(
    ruta,
    `# ${NOMBRE_CLIENTE}\n\nSitio web del cliente simulado.\n\nEste README es del cliente y no describe la plantilla.\n`,
    'utf8',
  );
}

export function agregarVersionesTerminos(raiz) {
  const rutaV1 = path.join(raiz, 'src', 'content', 'legal', 'terminos', 'v1.md');
  if (!existsSync(rutaV1)) {
    throw mensajeNoEncontrado(raiz, rutaV1, 'términos v1.md');
  }
  const base = readFileSync(rutaV1, 'utf8');
  for (const [patron, descripcion] of [
    [/^version:\s*1\s*$/m, 'version: 1'],
    [/^vigencia:\s*2026-12-21\s*$/m, 'vigencia: 2026-12-21'],
    [/^borrador:\s*false\s*$/m, 'borrador: false'],
  ]) {
    if (!patron.test(base)) {
      throw new Error(`No se encontró "${descripcion}" en ${rutaVisible(raiz, rutaV1)}`);
    }
  }
  const v2 = base
    .replace(/^version:\s*1\s*$/m, 'version: 2')
    .replace(/^vigencia:\s*2026-12-21\s*$/m, 'vigencia: 2026-12-22');
  writeFileSync(path.join(path.dirname(rutaV1), 'v2.md'), v2, 'utf8');

  let v3 = base
    .replace(/^version:\s*1\s*$/m, 'version: 3')
    .replace(/^vigencia:\s*2026-12-21\s*$/m, 'vigencia: 2099-01-01')
    .replace(/^borrador:\s*false\s*$/m, 'borrador: true');
  v3 = `${v3.replace(/\s*$/, '')}\n\n[[PENDIENTE: Marca de prueba del cliente simulado.]]\n`;
  writeFileSync(path.join(path.dirname(rutaV1), 'v3.md'), v3, 'utf8');
}

export function aplicarVariante(variante, raiz = RAIZ) {
  if (!VARIANTES.includes(variante)) {
    throw new Error(
      `Variante desconocida: "${variante}". Variantes válidas: ${VARIANTES.join(', ')}.`,
    );
  }
  if (variante === 'nombre') {
    aplicarNombre(raiz);
  } else if (variante === 'textos') {
    aplicarTextos(raiz);
  } else if (variante === 'sin-reembolso') {
    aplicarSinReembolso(raiz);
  } else {
    aplicarNombre(raiz);
    aplicarTextos(raiz);
    aplicarSinReembolso(raiz);
    reemplazarReadme(raiz);
    agregarVersionesTerminos(raiz);
  }
}

export function prepararCopia(raiz = RAIZ, variante = 'completo') {
  borrarCopia(raiz);
  const copia = path.join(raiz, NOMBRE_COPIA);
  mkdirSync(copia, { recursive: true });
  copiarArchivos(raiz, copia);
  enlazarNodeModules(path.join(raiz, 'node_modules'), path.join(copia, 'node_modules'));
  aplicarVariante(variante, copia);
  return copia;
}

export function copiarResultadosDeFallo(copia, raiz = RAIZ) {
  const origen = path.join(copia, 'test-results');
  const destino = path.join(raiz, 'test-results', 'cliente');
  rmSync(destino, { recursive: true, force: true });
  if (!existsSync(origen)) return false;
  mkdirSync(path.dirname(destino), { recursive: true });
  cpSync(origen, destino, { recursive: true });
  return true;
}

export function matarArbol(hijo) {
  if (!hijo || hijo.exitCode !== null) return;
  if (process.platform === 'win32' && hijo.pid) {
    spawnSync('taskkill', ['/pid', String(hijo.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    hijo.kill('SIGTERM');
  }
}

export function codigoDePlaywright(resultado) {
  return resultado === null ? 1 : resultado;
}

export async function ejecutarCli(argv = process.argv.slice(2), raiz = RAIZ) {
  // Antes de tocar nada: un argumento mal escrito no borra la copia de otra
  // corrida que esté en curso.
  let argumentos;
  try {
    argumentos = parsearArgumentos(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 1;
  }
  const { variante, argumentosPlaywright } = argumentos;

  let codigo = 1;
  let hijoActual = null;
  const alSenal = (codigoSalida) => () => {
    matarArbol(hijoActual);
    try {
      borrarCopia(raiz);
    } catch {
      // La copia pudo quedar a medio crear; se intenta cerrar el proceso igual.
    }
    process.exit(codigoSalida);
  };
  const onInt = alSenal(130);
  const onTerm = alSenal(143);
  process.on('SIGINT', onInt);
  process.on('SIGTERM', onTerm);
  try {
    const copia = prepararCopia(raiz, variante);

    const cli = path.join(copia, 'node_modules', '@playwright', 'test', 'cli.js');
    const resultado = await new Promise((resolve, reject) => {
      const hijo = spawn(process.execPath, [cli, 'test', ...argumentosPlaywright], {
        cwd: copia,
        stdio: 'inherit',
      });
      hijoActual = hijo;
      hijo.on('error', (error) => {
        hijoActual = null;
        reject(error);
      });
      hijo.on('exit', (codigoHijo) => {
        hijoActual = null;
        resolve(codigoHijo);
      });
    });
    codigo = codigoDePlaywright(resultado);
    if (codigo !== 0) {
      copiarResultadosDeFallo(copia, raiz);
    }
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    codigo = 1;
  } finally {
    try {
      borrarCopia(raiz);
    } finally {
      process.off('SIGINT', onInt);
      process.off('SIGTERM', onTerm);
    }
  }
  return codigo;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(RUTA_SCRIPT)) {
  const codigo = await ejecutarCli();
  process.exit(codigo);
}
