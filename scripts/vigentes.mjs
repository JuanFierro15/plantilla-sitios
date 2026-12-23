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
    formulario: 'src/lib/formulario.json',
    salida: 'servidor/privado/vigentes.json',
  };
  const conocidas = new Set(['--origen', '--fecha', '--formulario', '--salida']);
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

const FORMA_ID_SERVICIO = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const ID_SERVICIO_RESERVADOS = new Set(['pqr', 'datos-personales']);
const CONTROL_ETIQUETA = /[\u0000-\u001F\u007F\u0080-\u009F\u2028\u2029]/u;
const ESPACIO_EXTREMO = /^[\s\u180E]|[\s\u180E]$/u;
// El \s de PHP incluye U+0085 y el de JavaScript no: aquí se nombra aparte.
const CASILLA_EN_BLANCO = /^[\s\u0085\u180E]*$/u;
// Lo que cabe en las columnas INT UNSIGNED de la tabla consentimientos.
const VERSION_MAXIMA = 4294967295;

// Solo "no existe" (ENOENT, también un enlace roto, o ENOTDIR) cuenta como
// ausencia; cualquier otro error de lectura detiene el script.
function esArchivoInexistente(error) {
  return error?.code === 'ENOENT' || error?.code === 'ENOTDIR';
}

function esObjetoJson(valor) {
  return valor !== null && typeof valor === 'object' && !Array.isArray(valor);
}

function idServicioValido(id) {
  return id.length <= 30 && FORMA_ID_SERVICIO.test(id);
}

function etiquetaServicioValida(etiqueta) {
  return (
    typeof etiqueta === 'string' &&
    etiqueta.isWellFormed() &&
    etiqueta.length > 0 &&
    [...etiqueta].length <= 100 &&
    !CONTROL_ETIQUETA.test(etiqueta) &&
    !ESPACIO_EXTREMO.test(etiqueta)
  );
}

function leerFormulario(ruta) {
  let texto;
  try {
    texto = readFileSync(ruta, 'utf8');
  } catch {
    fallar(`No se pudo leer el archivo del formulario ${ruta}`);
  }
  let contenido;
  try {
    contenido = JSON.parse(texto);
  } catch {
    fallar(`El archivo del formulario ${ruta} no es JSON válido`);
  }
  if (!esObjetoJson(contenido)) {
    fallar(`El archivo del formulario ${ruta} debe ser un objeto JSON`);
  }
  const clavesRaiz = Object.keys(contenido);
  const clavesPermitidas = ['casillas', 'servicios'];
  if (
    clavesRaiz.some((clave) => !clavesPermitidas.includes(clave)) ||
    !Object.prototype.hasOwnProperty.call(contenido, 'casillas')
  ) {
    fallar(
      `El archivo del formulario ${ruta} debe tener exactamente las claves casillas y servicios`,
    );
  }
  if (!Object.prototype.hasOwnProperty.call(contenido, 'servicios')) {
    fallar(`En ${ruta}, servicios debe ser un objeto JSON con al menos una opción`);
  }
  if (!esObjetoJson(contenido.casillas)) {
    fallar(`En ${ruta}, casillas debe ser un objeto JSON`);
  }
  const casillas = contenido.casillas;
  const clavesCasillas = Object.keys(casillas);
  const esperadas = ['terminos', 'datos', 'publicidad'];
  if (
    clavesCasillas.length !== esperadas.length ||
    !esperadas.every((clave) => Object.prototype.hasOwnProperty.call(casillas, clave))
  ) {
    fallar(
      `En ${ruta}, casillas debe tener exactamente las claves terminos, datos y publicidad`,
    );
  }
  for (const clave of esperadas) {
    if (typeof casillas[clave] !== 'string' || CASILLA_EN_BLANCO.test(casillas[clave])) {
      fallar(`En ${ruta}, casillas debe tener un texto no vacío en ${clave}`);
    }
    if (!casillas[clave].isWellFormed()) {
      fallar(`En ${ruta}, el texto de la casilla ${clave} tiene caracteres Unicode mal formados`);
    }
    if ([...casillas[clave]].length > 300) {
      fallar(`El texto de la casilla ${clave} no puede pasar de 300 caracteres`);
    }
  }
  const servicios = contenido.servicios;
  if (!esObjetoJson(servicios) || Object.keys(servicios).length === 0) {
    fallar(`En ${ruta}, servicios debe ser un objeto JSON con al menos una opción`);
  }
  const serviciosValidos = {};
  for (const id of Object.keys(servicios)) {
    if (!idServicioValido(id)) {
      fallar(
        `En ${ruta}, el id de servicio "${id}" no es válido: usa minúsculas sin tilde, dígitos y guiones, empieza por letra y mide como máximo 30 caracteres`,
      );
    }
    if (ID_SERVICIO_RESERVADOS.has(id)) {
      fallar(`En ${ruta}, el id de servicio "${id}" está reservado`);
    }
    const etiqueta = servicios[id];
    if (!etiquetaServicioValida(etiqueta)) {
      fallar(
        `En ${ruta}, la etiqueta del servicio ${id} no es válida: debe ser un texto de 1 a 100 caracteres, sin saltos de línea ni caracteres de control y sin espacios al inicio ni al final`,
      );
    }
    serviciosValidos[id] = etiqueta;
  }
  return {
    casillas: {
      terminos: casillas.terminos,
      datos: casillas.datos,
      publicidad: casillas.publicidad,
    },
    servicios: serviciosValidos,
  };
}

const op = opciones(process.argv.slice(2));
const fecha = op.fecha ?? fechaBogotaHoy();
if (!fechaValida(fecha)) {
  fallar(`La opción --fecha no es una fecha AAAA-MM-DD válida: ${fecha}`);
}
const formulario = leerFormulario(op.formulario);

const DOCUMENTOS_OBLIGATORIOS = ['terminos', 'datos-personales', 'cookies', 'aviso-privacidad'];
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
  } catch (error) {
    if (esArchivoInexistente(error)) continue;
    fallar(`No se pudo leer la carpeta ${rutaCarpeta}`);
  }
  if (!infoCarpeta.isDirectory()) continue;

  let nombresCarpeta;
  try {
    nombresCarpeta = readdirSync(rutaCarpeta);
  } catch {
    fallar(`No se pudo leer la carpeta ${rutaCarpeta}`);
  }
  const archivos = nombresCarpeta
    .filter((archivo) => /^v\d+\.md$/.test(archivo))
    .filter((archivo) => {
      const rutaArchivo = path.join(rutaCarpeta, archivo);
      try {
        return statSync(rutaArchivo).isFile();
      } catch (error) {
        if (esArchivoInexistente(error)) return false;
        fallar(`No se pudo leer el archivo ${rutaArchivo}`);
      }
    })
    .sort();
  if (archivos.length === 0) continue;
  const porNumero = new Map();
  const versiones = [];

  for (const archivo of archivos) {
    const rutaArchivo = path.join(rutaCarpeta, archivo);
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
    if (version < 1) {
      fallar(`La versión de ${rutaArchivo} debe ser 1 o mayor`);
    }
    if (version > VERSION_MAXIMA) {
      fallar(`La versión de ${rutaArchivo} es demasiado grande`);
    }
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
    const nombres = archivos.map((archivo) => path.join(rutaCarpeta, archivo)).join(', ');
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

for (const documento of DOCUMENTOS_OBLIGATORIOS) {
  if (!Object.prototype.hasOwnProperty.call(documentos, documento)) {
    fallar(`Falta el documento obligatorio ${documento}`);
  }
}

const salida = {
  fecha,
  documentos,
  casillas: formulario.casillas,
  servicios: formulario.servicios,
};

try {
  mkdirSync(path.dirname(op.salida), { recursive: true });
  writeFileSync(op.salida, `${JSON.stringify(salida, null, 2)}\n`, 'utf8');
} catch {
  fallar(`No se pudo escribir el archivo de salida ${op.salida}`);
}
