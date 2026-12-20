#!/usr/bin/env node
import { createHash } from 'node:crypto';
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

function fallar(mensaje) {
  process.stderr.write(`${mensaje}\n`);
  process.exit(1);
}

function opciones(argv) {
  const resultado = {
    origen: 'src/content/legal',
    fecha: null,
    casillas: 'src/lib/casillas.json',
    salida: 'servidor/privado/vigentes.json',
  };
  const conocidas = new Set(['--origen', '--fecha', '--casillas', '--salida']);
  for (let i = 0; i < argv.length; i += 1) {
    const argumento = argv[i];
    if (conocidas.has(argumento)) {
      const valor = argv[i + 1];
      if (valor === undefined) {
        fallar(`Falta el valor de ${argumento}`);
      }
      resultado[argumento.slice(2)] = valor;
      i += 1;
    } else {
      fallar(`Argumento no reconocido: ${argumento}`);
    }
  }
  return resultado;
}

function fechaValida(texto) {
  if (typeof texto !== 'string') return false;
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto);
  if (!coincidencia) return false;
  const anio = Number(coincidencia[1]);
  const mes = Number(coincidencia[2]);
  const dia = Number(coincidencia[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;
  const fecha = new Date(Date.UTC(2000, mes - 1, dia));
  fecha.setUTCFullYear(anio);
  return (
    fecha.getUTCFullYear() === anio &&
    fecha.getUTCMonth() === mes - 1 &&
    fecha.getUTCDate() === dia
  );
}

function fechaBogotaHoy() {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const valor = (tipo) => partes.find((p) => p.type === tipo)?.value ?? '';
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

function leerFrontMatter(contenido) {
  const lineas = contenido.replace(/\r\n/g, '\n').split('\n');
  if (lineas[0] !== '---') return null;
  const cierre = lineas.indexOf('---', 1);
  if (cierre === -1) return null;
  const mapa = new Map();
  for (let i = 1; i < cierre; i += 1) {
    const linea = lineas[i];
    if (linea.trim() === '') continue;
    const posicion = linea.indexOf(':');
    if (posicion === -1) return null;
    const clave = linea.slice(0, posicion).trim();
    const valor = linea.slice(posicion + 1).trim();
    mapa.set(clave, valor);
  }
  return mapa;
}

function leerCasillas(ruta) {
  let texto;
  try {
    texto = readFileSync(ruta, 'utf8');
  } catch {
    fallar(`No se pudo leer el archivo de casillas ${ruta}`);
  }
  let casillas;
  try {
    casillas = JSON.parse(texto);
  } catch {
    fallar(`El archivo de casillas ${ruta} no es JSON válido`);
  }
  if (casillas === null || typeof casillas !== 'object' || Array.isArray(casillas)) {
    fallar(`El archivo de casillas ${ruta} debe ser un objeto JSON`);
  }
  const claves = Object.keys(casillas);
  const esperadas = ['terminos', 'datos', 'publicidad'];
  if (
    claves.length !== esperadas.length ||
    !esperadas.every((clave) => Object.prototype.hasOwnProperty.call(casillas, clave))
  ) {
    fallar(
      `El archivo de casillas ${ruta} debe tener exactamente las claves terminos, datos y publicidad`,
    );
  }
  for (const clave of esperadas) {
    if (typeof casillas[clave] !== 'string' || casillas[clave].trim() === '') {
      fallar(`El archivo de casillas ${ruta} debe tener un texto no vacío en ${clave}`);
    }
    if ([...casillas[clave]].length > 300) {
      fallar(`El texto de la casilla ${clave} no puede pasar de 300 caracteres`);
    }
  }
  return {
    terminos: casillas.terminos,
    datos: casillas.datos,
    publicidad: casillas.publicidad,
  };
}

const op = opciones(process.argv.slice(2));
const fecha = op.fecha ?? fechaBogotaHoy();
if (!fechaValida(fecha)) {
  fallar(`La opción --fecha no es una fecha AAAA-MM-DD válida: ${fecha}`);
}
const casillas = leerCasillas(op.casillas);

let entradas;
try {
  entradas = readdirSync(op.origen).sort();
} catch {
  fallar(`No se pudo leer la carpeta de documentos legales ${op.origen}`);
}

const documentos = {};
for (const nombreCarpeta of entradas) {
  const rutaCarpeta = path.join(op.origen, nombreCarpeta);
  let infoCarpeta;
  try {
    infoCarpeta = statSync(rutaCarpeta);
  } catch {
    continue;
  }
  if (!infoCarpeta.isDirectory()) continue;

  const archivos = readdirSync(rutaCarpeta)
    .filter((archivo) => /^v\d+\.md$/.test(archivo))
    .sort();
  const porNumero = new Map();
  const versiones = [];

  for (const archivo of archivos) {
    const rutaArchivo = path.join(rutaCarpeta, archivo);
    let infoArchivo;
    try {
      infoArchivo = statSync(rutaArchivo);
    } catch {
      continue;
    }
    if (!infoArchivo.isFile()) continue;

    const numero = Number.parseInt(archivo.slice(1, -3), 10);
    if (porNumero.has(numero)) {
      fallar(
        `Hay dos archivos con el número ${numero} en ${nombreCarpeta}: ${porNumero.get(numero)} y ${archivo} (${rutaArchivo})`,
      );
    }
    porNumero.set(numero, archivo);

    let contenido;
    try {
      contenido = readFileSync(rutaArchivo, 'utf8');
    } catch {
      fallar(`No se pudo leer el archivo ${rutaArchivo}`);
    }
    const front = leerFrontMatter(contenido);
    if (!front) {
      fallar(`El archivo ${rutaArchivo} no tiene un front matter válido`);
    }
    for (const campo of ['titulo', 'documento', 'version', 'vigencia', 'borrador']) {
      if (!front.has(campo) || front.get(campo) === '') {
        fallar(`Falta el campo ${campo} en el archivo ${rutaArchivo}`);
      }
    }
    const documento = front.get('documento');
    if (documento !== nombreCarpeta) {
      fallar(
        `El campo documento de ${rutaArchivo} es "${documento}" y no coincide con la carpeta "${nombreCarpeta}"`,
      );
    }
    const versionTexto = front.get('version');
    if (!/^\d+$/.test(versionTexto)) {
      fallar(`La versión de ${rutaArchivo} no es un número entero`);
    }
    const version = Number(versionTexto);
    if (version !== numero) {
      fallar(
        `La versión ${version} de ${rutaArchivo} no coincide con el número del archivo ${archivo}`,
      );
    }
    const vigencia = front.get('vigencia');
    if (!fechaValida(vigencia)) {
      fallar(
        `La vigencia "${vigencia}" de ${rutaArchivo} no es una fecha AAAA-MM-DD válida`,
      );
    }
    const borradorTexto = front.get('borrador');
    if (borradorTexto !== 'true' && borradorTexto !== 'false') {
      fallar(`El campo borrador de ${rutaArchivo} debe ser true o false`);
    }
    const normalizado = contenido.replace(/\r\n/g, '\n');
    const huella = createHash('sha256').update(normalizado, 'utf8').digest('hex');
    versiones.push({
      numero: version,
      vigencia,
      borrador: borradorTexto === 'true',
      huella,
    });
  }

  const vigentesFecha = versiones.filter((version) => version.vigencia <= fecha);
  if (vigentesFecha.length === 0) {
    const nombres = archivos.length
      ? archivos.map((archivo) => path.join(rutaCarpeta, archivo)).join(', ')
      : rutaCarpeta;
    fallar(
      `El documento ${nombreCarpeta} no tiene versión vigente el ${fecha}: ${nombres}`,
    );
  }
  vigentesFecha.sort((a, b) => b.numero - a.numero);
  const elegida = vigentesFecha[0];
  documentos[nombreCarpeta] = {
    version: elegida.numero,
    vigencia: elegida.vigencia,
    borrador: elegida.borrador,
    huella: elegida.huella,
  };
}

const salida = {
  fecha,
  documentos,
  casillas,
};

try {
  mkdirSync(path.dirname(op.salida), { recursive: true });
  writeFileSync(op.salida, `${JSON.stringify(salida, null, 2)}\n`, 'utf8');
} catch {
  fallar(`No se pudo escribir el archivo de salida ${op.salida}`);
}
