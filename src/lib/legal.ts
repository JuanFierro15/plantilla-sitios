import { readFileSync, readdirSync, statSync, type Stats } from 'node:fs';
import path from 'node:path';
import { negocio } from './negocio.ts';

export const DOCUMENTOS = [
  'terminos',
  'datos-personales',
  'cookies',
  'reembolso',
  'aviso-privacidad',
] as const;

export type DocumentoLegal = (typeof DOCUMENTOS)[number];

export const DOCUMENTOS_CON_PAGINA: readonly DocumentoLegal[] = [
  'terminos',
  'datos-personales',
  'cookies',
  'reembolso',
];

export const DOCUMENTOS_OBLIGATORIOS: readonly DocumentoLegal[] = [
  'terminos',
  'datos-personales',
  'cookies',
  'aviso-privacidad',
];

export const DESCRIPCIONES_LEGALES: Record<DocumentoLegal, string> = {
  terminos:
    'Cómo funciona este sitio, qué pasa cuando nos escribes por el formulario de contacto y qué derechos tienes como consumidor en Colombia.',
  'datos-personales':
    'Descubre qué datos tuyos recogemos, para qué los usamos, cuánto tiempo los guardamos y cómo ejercer tus derechos sobre ellos.',
  cookies:
    'Conoce cómo trata este sitio las cookies y tecnologías similares, qué datos se guardan en tu navegador y cómo puedes cuidar tu privacidad.',
  reembolso:
    'Te explicamos cuándo puedes ejercer el derecho de retracto, cómo pedir un reembolso y qué pasa si cancelas una compra o un servicio.',
  'aviso-privacidad':
    'Aviso breve que resume quién trata tus datos personales cuando envías el formulario de contacto, para qué los usa y cómo puedes ejercer tus derechos.',
};

export function descripcionLegal(documento: DocumentoLegal): string {
  return DESCRIPCIONES_LEGALES[documento];
}

export const MAX_LARGO_TITULO_LEGAL = 70;

export function tituloPaginaLegal(
  tituloDocumento: string,
  nombreNegocio: string = negocio.nombre,
): string {
  const conSufijo = `${tituloDocumento} | ${nombreNegocio}`;
  return conSufijo.length <= MAX_LARGO_TITULO_LEGAL ? conSufijo : tituloDocumento;
}

function documentoDePaginaLegal(ruta: string): DocumentoLegal | null {
  for (const documento of DOCUMENTOS_CON_PAGINA) {
    const base = `/legal/${documento}/`;
    if (ruta === base || new RegExp(`^${base}\\d{4}-\\d{2}-\\d{2}/$`).test(ruta)) {
      return documento;
    }
  }
  return null;
}

// Los títulos legales son los del documento y pueden superar los 60
// caracteres del límite general de SEO; la misma versión vigente y su página
// fechada comparten título. El resto de las reglas de título sigue aplicando.
export function esProblemaTituloLegalPermitido(problema: {
  regla: string;
  ruta: string;
  mensaje: string;
}): boolean {
  if (problema.regla !== 'R5') return false;
  const documento = documentoDePaginaLegal(problema.ruta);
  if (documento === null) return false;
  const largo = /^el <title> mide (\d+) caracteres \(máximo 60\)$/.exec(problema.mensaje);
  if (largo !== null) {
    return Number(largo[1]) <= MAX_LARGO_TITULO_LEGAL;
  }
  const repetido = /^el título ".+" está repetido en (.+)$/.exec(problema.mensaje);
  if (repetido === null) return false;
  const otras = repetido[1].split(', ');
  return otras.length > 0 && otras.every((ruta) => documentoDePaginaLegal(ruta) === documento);
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;

export function fechaValida(fecha: string): boolean {
  if (typeof fecha !== 'string') return false;
  const coincidencia = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  if (!coincidencia) return false;
  const anio = Number(coincidencia[1]);
  const mes = Number(coincidencia[2]);
  const dia = Number(coincidencia[3]);
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return false;
  const comprobacion = new Date(Date.UTC(2000, mes - 1, dia));
  comprobacion.setUTCFullYear(anio);
  return (
    comprobacion.getUTCFullYear() === anio &&
    comprobacion.getUTCMonth() === mes - 1 &&
    comprobacion.getUTCDate() === dia
  );
}

export function fechaHoyBogota(ahora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(ahora);
  const mapa: Record<string, string> = {};
  for (const parte of partes) {
    mapa[parte.type] = parte.value;
  }
  return `${mapa.year}-${mapa.month}-${mapa.day}`;
}

const CLAVE_FECHA_LEGAL_BUILD = Symbol.for('sitio.legal.fechaBuild');

export function fechaLegalDelBuild(): string {
  const almacen = globalThis as unknown as Record<symbol, string | undefined>;
  const guardada = almacen[CLAVE_FECHA_LEGAL_BUILD];
  if (guardada !== undefined) {
    return guardada;
  }
  const fecha = fechaHoyBogota();
  almacen[CLAVE_FECHA_LEGAL_BUILD] = fecha;
  return fecha;
}

export function formatearFechaLarga(fecha: string): string {
  if (!fechaValida(fecha)) {
    throw new Error(`La fecha "${fecha}" no es una fecha AAAA-MM-DD válida.`);
  }
  const [anio, mes, dia] = fecha.split('-');
  return `${Number(dia)} de ${MESES[Number(mes) - 1]} de ${anio}`;
}

export interface VersionConFecha {
  version: number;
  vigencia: string;
}

export function versionVigente<T extends VersionConFecha>(
  versiones: readonly T[],
  fecha: string,
): T | null {
  if (!fechaValida(fecha)) {
    throw new Error(`La fecha "${fecha}" no es una fecha AAAA-MM-DD válida.`);
  }
  let vigente: T | null = null;
  for (const version of versiones) {
    if (version.vigencia <= fecha && (vigente === null || version.version > vigente.version)) {
      vigente = version;
    }
  }
  return vigente;
}

export function elegirVigente<T extends VersionConFecha>(
  documento: DocumentoLegal | string,
  versiones: readonly T[],
  fecha: string = fechaLegalDelBuild(),
): T {
  const vigente = versionVigente(versiones, fecha);
  if (vigente === null) {
    throw new Error(
      `El documento ${documento} no tiene versión vigente para la fecha ${fecha}.`,
    );
  }
  return vigente;
}

export function ordenarVersiones<T extends { version: number }>(
  versiones: readonly T[],
): T[] {
  return [...versiones].sort((a, b) => b.version - a.version);
}

export function versionesAnteriores<T extends VersionConFecha>(
  versiones: readonly T[],
  vigente: VersionConFecha,
  fecha: string = fechaLegalDelBuild(),
): T[] {
  return ordenarVersiones(versiones).filter(
    (version) => version.version < vigente.version && version.vigencia <= fecha,
  );
}

/**
 * Las versiones de un documento que el sitio publica en la fecha dada, de la
 * más vieja a la más nueva. Es la única fuente de esa decisión: la usan las
 * rutas de src/pages/legal/** y el freno del build final, así que el freno
 * revisa exactamente lo que se publica. Los documentos con página publican la
 * vigente y las anteriores ya en vigor; los demás (el aviso de privacidad,
 * que va debajo del formulario), solo la vigente.
 */
export function versionesPublicadas<T extends VersionConFecha>(
  documento: DocumentoLegal | string,
  versiones: readonly T[],
  fecha: string = fechaLegalDelBuild(),
): T[] {
  const vigente = elegirVigente(documento, versiones, fecha);
  if (!(DOCUMENTOS_CON_PAGINA as readonly string[]).includes(documento)) {
    return [vigente];
  }
  return ordenarVersiones(versiones)
    .reverse()
    .filter((version) => version.vigencia <= fecha);
}

export function resaltarMarcas(html: string): string {
  return html.replace(
    /\[\[(PENDIENTE|EJEMPLO):([\s\S]*?)\]\]/gi,
    (_completo, tipo: string, contenido: string) => {
      const etiqueta = tipo.toUpperCase() === 'PENDIENTE' ? 'Pendiente' : 'Ejemplo';
      return `<mark class="legal-marca">${etiqueta}: ${contenido.trim()}</mark>`;
    },
  );
}

export function normalizarSaltos(texto: string): string {
  return texto.replace(/\r\n/g, '\n');
}

export interface VersionParaValidar {
  documento: string;
  version: number;
  vigencia: string;
  archivo: string;
}

export function validarVersionesUnicas(versiones: readonly VersionParaValidar[]): void {
  const porVersion = new Map<string, VersionParaValidar>();
  const porVigencia = new Map<string, VersionParaValidar>();
  for (const version of versiones) {
    const claveVersion = `${version.documento}\u0000${version.version}`;
    const repetidaVersion = porVersion.get(claveVersion);
    if (repetidaVersion) {
      throw new Error(
        `El documento ${version.documento} tiene dos versiones con el mismo número (${version.version}): ${repetidaVersion.archivo} y ${version.archivo}.`,
      );
    }
    porVersion.set(claveVersion, version);

    const claveVigencia = `${version.documento}\u0000${version.vigencia}`;
    const repetidaVigencia = porVigencia.get(claveVigencia);
    if (repetidaVigencia) {
      throw new Error(
        `El documento ${version.documento} tiene dos versiones con la misma vigencia (${version.vigencia}): ${repetidaVigencia.archivo} y ${version.archivo}.`,
      );
    }
    porVigencia.set(claveVigencia, version);
  }
}

/**
 * Carpeta de origen de los documentos legales. Solo las pruebas definen
 * LEGAL_ORIGEN_PRUEBAS para compilar sobre una copia temporal sin tocar los
 * documentos reales del repositorio.
 */
export function origenLegal(): string {
  const origenPruebas = process.env.LEGAL_ORIGEN_PRUEBAS;
  if (origenPruebas !== undefined && origenPruebas.trim() !== '') {
    return path.resolve(process.cwd(), origenPruebas);
  }
  return path.resolve(process.cwd(), 'src', 'content', 'legal');
}

/**
 * Solo "no existe" (ENOENT, también un enlace roto, o ENOTDIR) cuenta como
 * ausencia. Cualquier otro error de lectura (permisos, E/S) se relanza: un
 * documento que no se puede leer nunca se trata como quitado.
 */
export function esArchivoInexistente(error: unknown): boolean {
  const codigo = (error as { code?: unknown } | null)?.code;
  return codigo === 'ENOENT' || codigo === 'ENOTDIR';
}

function statSiExiste(ruta: string): Stats | null {
  try {
    return statSync(ruta);
  } catch (error) {
    if (esArchivoInexistente(error)) return null;
    throw error;
  }
}

function documentoLegalPresente(
  documento: DocumentoLegal,
  origen: string = origenLegal(),
): boolean {
  const carpeta = path.join(origen, documento);
  let nombres: string[];
  try {
    nombres = readdirSync(carpeta);
  } catch (error) {
    if (esArchivoInexistente(error)) return false;
    throw error;
  }
  return nombres.some(
    (nombre) =>
      /^v\d+\.md$/.test(nombre) && statSiExiste(path.join(carpeta, nombre))?.isFile() === true,
  );
}

/**
 * Documentos que el sitio publica según el origen legal: todos los obligatorios
 * y el opcional si su carpeta tiene alguna versión. Es la única fuente de esa
 * decisión: la usan las páginas, el pie, el freno y la revisión de enlaces.
 */
export function documentosPublicados(origen: string = origenLegal()): DocumentoLegal[] {
  const publicados: DocumentoLegal[] = [];
  for (const documento of DOCUMENTOS) {
    if (!documentoLegalPresente(documento, origen)) {
      if (DOCUMENTOS_OBLIGATORIOS.includes(documento)) {
        throw new Error(`Falta el documento obligatorio ${documento}`);
      }
      continue;
    }
    publicados.push(documento);
  }
  return publicados;
}

/**
 * Enlaces en versiones publicadas a documentos con página que no se publican.
 * Devuelve una línea por archivo y documento enlazado.
 */
export function problemasEnlacesLegales(
  origen: string = origenLegal(),
  fecha: string = fechaLegalDelBuild(),
): string[] {
  const publicados = documentosPublicados(origen);
  const archivos = leerArchivosLegales(origen);
  validarVersionesUnicas(archivos);
  const noPublicados = DOCUMENTOS_CON_PAGINA.filter(
    (documento) => !publicados.includes(documento),
  );
  const problemas: string[] = [];
  for (const documento of publicados) {
    const versiones = archivos.filter((archivo) => archivo.documento === documento);
    for (const version of versionesPublicadas(documento, versiones, fecha)) {
      for (const noPublicado of noPublicados) {
        const patron = new RegExp(`/legal/${noPublicado}(?![a-z0-9-])`);
        if (patron.test(version.contenido)) {
          problemas.push(
            `${version.archivo}: enlaza /legal/${noPublicado}, que el sitio no publica.`,
          );
        }
      }
    }
  }
  return problemas;
}

export interface ArchivoLegalLeido {
  documento: DocumentoLegal;
  titulo: string;
  version: number;
  vigencia: string;
  borrador: boolean;
  archivo: string;
  rutaAbsoluta: string;
  contenido: string;
}

function rutaVisible(rutaAbsoluta: string): string {
  const relativa = path.relative(process.cwd(), rutaAbsoluta);
  if (relativa !== '' && !relativa.startsWith('..') && !path.isAbsolute(relativa)) {
    return relativa.split(path.sep).join('/');
  }
  return rutaAbsoluta.split(path.sep).join('/');
}

function leerMapaFrontMatter(contenido: string, archivo: string): Map<string, string> {
  const lineas = normalizarSaltos(contenido).split('\n');
  if (lineas[0] !== '---') {
    throw new Error(`${archivo} no tiene un front matter válido.`);
  }
  const cierre = lineas.indexOf('---', 1);
  if (cierre === -1) {
    throw new Error(`${archivo} no tiene un front matter válido.`);
  }
  const mapa = new Map<string, string>();
  for (let indice = 1; indice < cierre; indice += 1) {
    const linea = lineas[indice];
    if (linea.trim() === '') continue;
    const posicion = linea.indexOf(':');
    if (posicion === -1) {
      throw new Error(`${archivo} no tiene un front matter válido.`);
    }
    mapa.set(linea.slice(0, posicion).trim(), linea.slice(posicion + 1).trim());
  }
  return mapa;
}

/**
 * El parser YAML convierte las fechas sin comillas en objetos Date y normaliza
 * fechas imposibles (2026-02-30 pasa a ser 2026-03-02) antes de que las vea el
 * esquema. Esta revisión sobre el texto crudo evita que un error así se cuele.
 */
interface ArchivoVersionCruda {
  documento: DocumentoLegal;
  numeroArchivo: number;
  archivo: string;
  vigencia: string;
  documentoCrudo: string | null;
  version: number;
}

function recorrerArchivosMd(
  carpeta: string,
  prefijo: string,
  salida: Array<{ relativa: string; absoluta: string }>,
): void {
  for (const nombre of readdirSync(carpeta).sort()) {
    const absoluta = path.join(carpeta, nombre);
    const info = statSiExiste(absoluta);
    if (info === null) continue;
    const relativa = prefijo === '' ? nombre : `${prefijo}/${nombre}`;
    if (info.isDirectory()) {
      recorrerArchivosMd(absoluta, relativa, salida);
    } else if (info.isFile() && nombre.endsWith('.md')) {
      salida.push({ relativa, absoluta });
    }
  }
}

export function validarFechasCrudas(origen: string = origenLegal()): void {
  if (statSiExiste(origen) === null) return;
  const archivosMd: Array<{ relativa: string; absoluta: string }> = [];
  recorrerArchivosMd(origen, '', archivosMd);

  const versiones: ArchivoVersionCruda[] = [];
  for (const { relativa, absoluta } of archivosMd) {
    const vista = rutaVisible(absoluta);
    if (relativa === 'README.md') continue;
    const partes = relativa.split('/');
    const coincidencia = partes.length === 2 ? /^v([1-9]\d*)\.md$/.exec(partes[1]) : null;
    if (
      coincidencia === null ||
      !(DOCUMENTOS as readonly string[]).includes(partes[0])
    ) {
      throw new Error(
        `${vista}: el nombre de archivo no está permitido. Los documentos legales deben llamarse <documento>/v<n>.md, con <n> un entero desde 1 sin ceros a la izquierda; en la raíz solo se permite README.md.`,
      );
    }
    const documento = partes[0] as DocumentoLegal;
    const numeroArchivo = Number(coincidencia[1]);
    const lineas = normalizarSaltos(readFileSync(absoluta, 'utf8')).split('\n');
    if (lineas[0] !== '---') {
      throw new Error(`${vista} no tiene un front matter válido.`);
    }
    const cierre = lineas.indexOf('---', 1);
    if (cierre === -1) {
      throw new Error(`${vista} no tiene un front matter válido.`);
    }
    let vigenciaCruda: string | null = null;
    let documentoCrudo: string | null = null;
    let versionCruda: string | null = null;
    for (let indice = 1; indice < cierre; indice += 1) {
      const linea = lineas[indice];
      if (linea.trim() === '') continue;
      const posicion = linea.indexOf(':');
      // Un comentario, una línea con sangría o un valor de varias líneas los
      // acepta YAML, pero no los dos lectores de texto (el del freno y
      // scripts/vigentes.mjs): se rechazan aquí para que los tres vean lo mismo.
      if (posicion === -1 || /^[\s#]/.test(linea) || /^[>|]/.test(linea.slice(posicion + 1).trim())) {
        throw new Error(
          `${vista}: la línea ${indice + 1} del front matter no es "campo: valor" en una sola línea. Escribe cada campo en su línea, sin sangría ni comentarios.`,
        );
      }
      const campoCrudo = linea.slice(0, posicion).trim();
      const campo = campoCrudo.replace(/["']/g, '');
      if (
        campo !== 'vigencia' &&
        campo !== 'version' &&
        campo !== 'documento' &&
        campo !== 'borrador'
      ) {
        continue;
      }
      if (campo !== campoCrudo) {
        throw new Error(
          `${vista}: el campo ${campo} no puede llevar comillas ni comentarios. Escríbelo sin comillas ni comentarios.`,
        );
      }
      const valor = linea.slice(posicion + 1).trim();
      if (/["'#]/.test(valor)) {
        throw new Error(
          `${vista}: el valor de ${campo} no puede llevar comillas ni comentarios. Escríbelo sin comillas ni comentarios (# elimina el resto de la línea).`,
        );
      }
      if (campo === 'borrador' && valor !== 'true' && valor !== 'false') {
        throw new Error(`${vista}: el campo borrador debe ser true o false, en minúsculas.`);
      }
      if (campo === 'vigencia') vigenciaCruda = valor;
      if (campo === 'documento') documentoCrudo = valor;
      if (campo === 'version') versionCruda = valor;
    }
    const vigencia = vigenciaCruda ?? '';
    if (!fechaValida(vigencia)) {
      const mostrado = vigenciaCruda === null ? '(falta)' : `"${vigencia}"`;
      throw new Error(
        `${vista}: la vigencia ${mostrado} no es una fecha AAAA-MM-DD válida.`,
      );
    }
    const versionTexto = versionCruda ?? '';
    if (!/^(?:0|[1-9]\d*)$/.test(versionTexto)) {
      const mostrado = versionCruda === null ? '(falta)' : `"${versionTexto}"`;
      throw new Error(
        `${vista}: el campo version ${mostrado} no es un entero sin ceros a la izquierda.`,
      );
    }
    versiones.push({
      documento,
      numeroArchivo,
      archivo: vista,
      vigencia,
      documentoCrudo,
      version: Number(versionTexto),
    });
  }

  for (const version of versiones) {
    if (version.documentoCrudo !== null && version.documentoCrudo !== version.documento) {
      throw new Error(
        `${version.archivo}: el campo documento ("${version.documentoCrudo}") no coincide con la carpeta "${version.documento}".`,
      );
    }
  }

  validarVersionesUnicas(versiones);

  for (const version of versiones) {
    if (version.version > 0 && version.version !== version.numeroArchivo) {
      throw new Error(
        `${version.archivo}: el campo version (${version.version}) no coincide con el número del archivo (${version.numeroArchivo}).`,
      );
    }
  }

  for (const documento of DOCUMENTOS) {
    const delDocumento = versiones
      .filter((version) => version.documento === documento)
      .sort((a, b) => a.version - b.version);
    for (let indice = 1; indice < delDocumento.length; indice += 1) {
      const anterior = delDocumento[indice - 1];
      const actual = delDocumento[indice];
      if (actual.vigencia < anterior.vigencia) {
        throw new Error(
          `El documento ${documento} tiene la versión ${actual.version} (${actual.archivo}) con vigencia ${actual.vigencia}, anterior a la versión ${anterior.version} (${anterior.archivo}) con vigencia ${anterior.vigencia}; la vigencia debe crecer con la versión.`,
        );
      }
    }
  }
}

export function leerArchivosLegales(origen: string = origenLegal()): ArchivoLegalLeido[] {
  if (statSiExiste(origen) === null) return [];
  const nombres = readdirSync(origen).sort();
  const archivos: ArchivoLegalLeido[] = [];
  for (const nombre of nombres) {
    if (!(DOCUMENTOS as readonly string[]).includes(nombre)) continue;
    const rutaCarpeta = path.join(origen, nombre);
    const infoCarpeta = statSiExiste(rutaCarpeta);
    if (infoCarpeta === null || !infoCarpeta.isDirectory()) continue;
    const archivosVersion = readdirSync(rutaCarpeta)
      .filter((archivo) => /^v\d+\.md$/.test(archivo))
      .sort((a, b) => Number(a.slice(1, -3)) - Number(b.slice(1, -3)));
    for (const archivoVersion of archivosVersion) {
      const rutaAbsoluta = path.join(rutaCarpeta, archivoVersion);
      const infoArchivo = statSiExiste(rutaAbsoluta);
      if (infoArchivo === null || !infoArchivo.isFile()) continue;
      const contenido = normalizarSaltos(readFileSync(rutaAbsoluta, 'utf8'));
      const vista = rutaVisible(rutaAbsoluta);
      const front = leerMapaFrontMatter(contenido, vista);
      const version = Number(front.get('version'));
      const documento = front.get('documento') as DocumentoLegal;
      if (
        !Number.isInteger(version) ||
        version <= 0 ||
        !(DOCUMENTOS as readonly string[]).includes(documento) ||
        !fechaValida(front.get('vigencia') ?? '') ||
        (front.get('borrador') !== 'true' && front.get('borrador') !== 'false')
      ) {
        throw new Error(`${vista} tiene campos de front matter inválidos.`);
      }
      archivos.push({
        documento,
        titulo: front.get('titulo') ?? '',
        version,
        vigencia: front.get('vigencia') ?? '',
        borrador: front.get('borrador') === 'true',
        archivo: vista,
        rutaAbsoluta,
        contenido,
      });
    }
  }
  return archivos;
}

function contarMarcas(contenido: string, marca: 'PENDIENTE' | 'EJEMPLO'): number {
  const coincidencias = contenido.match(new RegExp(`\\[\\[${marca}:`, 'gi'));
  return coincidencias ? coincidencias.length : 0;
}

export function problemasFrenoFinal(
  origen: string = origenLegal(),
  fecha: string = fechaLegalDelBuild(),
): string[] {
  // Primero la forma de los archivos, con los mensajes que dicen qué corregir.
  validarFechasCrudas(origen);
  const publicados = documentosPublicados(origen);
  const archivos = leerArchivosLegales(origen);
  validarVersionesUnicas(archivos);
  const problemas: string[] = [];

  for (const documento of publicados) {
    const versiones = archivos.filter((archivo) => archivo.documento === documento);
    // Todo lo que se publica, también las versiones anteriores: una que de
    // verdad estuvo vigente en el sitio final pasó este freno, así que nunca
    // es borrador ni tiene marcas.
    for (const version of versionesPublicadas(documento, versiones, fecha)) {
      const motivo = motivosFreno(version);
      if (motivo !== null) {
        problemas.push(`${version.archivo}: ${motivo}`);
      }
    }
  }

  return problemas;
}

function motivosFreno(version: ArchivoLegalLeido): string | null {
  const pendientes = contarMarcas(version.contenido, 'PENDIENTE');
  const ejemplos = contarMarcas(version.contenido, 'EJEMPLO');
  const motivos: string[] = [];
  if (version.borrador) {
    motivos.push('es borrador');
  }
  if (pendientes > 0 || ejemplos > 0) {
    const partes: string[] = [];
    if (pendientes > 0) {
      partes.push(`${pendientes} ${pendientes === 1 ? 'marca' : 'marcas'} PENDIENTE`);
    }
    if (ejemplos > 0) {
      partes.push(`${ejemplos} ${ejemplos === 1 ? 'marca' : 'marcas'} EJEMPLO`);
    }
    motivos.push(`tiene ${partes.join(' y ')}`);
  }
  return motivos.length > 0 ? motivos.join(' y ') : null;
}
