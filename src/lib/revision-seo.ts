import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { configuracionSeo } from './configuracion-seo.ts';
import type { ConfiguracionSeo } from './configuracion-seo.ts';

export type ReglaSeo = 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7';

export interface PaginaHtml {
  ruta: string;
  html: string;
}

export interface PaginaAstro {
  pathname: string;
}

export interface OpcionesRevision {
  configuracion?: ConfiguracionSeo;
  esDemo?: boolean;
}

export type DetalleTitulo =
  | { motivo: 'falta' }
  | { motivo: 'vacio' }
  | { motivo: 'largo'; largo: number }
  | { motivo: 'repetido'; otras: string[] };

export type ProblemaSeo =
  | { ruta: string; regla: 'R5'; mensaje: string; detalle: DetalleTitulo }
  | { ruta: string; regla: Exclude<ReglaSeo, 'R5'>; mensaje: string };

export interface ResultadoRevision {
  revisadas: number;
  problemas: ProblemaSeo[];
}

const ARCHIVO_CONFIGURACION = 'src/lib/configuracion-seo.ts';

const NOMBRES_REGLA: Record<ReglaSeo, string> = {
  R1: 'un solo h1',
  R2: 'jerarquía de encabezados',
  R3: 'h1 de la página de inicio',
  R4: 'título de la página de inicio',
  R5: 'título único y de máximo 60 caracteres',
  R6: 'meta description de 120 a 160 caracteres',
  R7: 'alt en todas las imágenes',
};

const ENTIDADES_HTML: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: '\u00a0',
  iexcl: '¡',
  iquest: '¿',
  ordf: 'ª',
  ordm: 'º',
  laquo: '«',
  raquo: '»',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  deg: '°',
  middot: '·',
  bull: '•',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  aacute: 'á',
  eacute: 'é',
  iacute: 'í',
  oacute: 'ó',
  uacute: 'ú',
  Aacute: 'Á',
  Eacute: 'É',
  Iacute: 'Í',
  Oacute: 'Ó',
  Uacute: 'Ú',
  agrave: 'à',
  egrave: 'è',
  igrave: 'ì',
  ograve: 'ò',
  ugrave: 'ù',
  Agrave: 'À',
  Egrave: 'È',
  Igrave: 'Ì',
  Ograve: 'Ò',
  Ugrave: 'Ù',
  acirc: 'â',
  ecirc: 'ê',
  icirc: 'î',
  ocirc: 'ô',
  ucirc: 'û',
  Acirc: 'Â',
  Ecirc: 'Ê',
  Icirc: 'Î',
  Ocirc: 'Ô',
  Ucirc: 'Û',
  auml: 'ä',
  euml: 'ë',
  iuml: 'ï',
  ouml: 'ö',
  uuml: 'ü',
  Auml: 'Ä',
  Euml: 'Ë',
  Iuml: 'Ï',
  Ouml: 'Ö',
  Uuml: 'Ü',
  atilde: 'ã',
  otilde: 'õ',
  ntilde: 'ñ',
  Atilde: 'Ã',
  Otilde: 'Õ',
  Ntilde: 'Ñ',
  ccedil: 'ç',
  Ccedil: 'Ç',
  szlig: 'ß',
};

function buscarEtiquetas(html: string, nombre: string): string[] {
  const regex = new RegExp(`<${nombre}\\b(?:"[^"]*"|'[^']*'|[^'">])*>`, 'gi');
  return html.match(regex) ?? [];
}

function leerAtributos(etiqueta: string): Map<string, string> {
  const mapa = new Map<string, string>();
  const cuerpo = etiqueta.replace(/^<[a-zA-Z0-9-]+/, '').replace(/\/?>$/, '');
  const regex =
    /([a-zA-Z_:][-a-zA-Z0-9_:.]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let coincidencia: RegExpExecArray | null;
  while ((coincidencia = regex.exec(cuerpo)) !== null) {
    const nombre = coincidencia[1].toLowerCase();
    if (!mapa.has(nombre)) {
      mapa.set(nombre, coincidencia[2] ?? coincidencia[3] ?? coincidencia[4] ?? '');
    }
  }
  return mapa;
}

function decodificarEntidades(texto: string): string {
  return texto.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, (completo, codigo: string) => {
    if (codigo.startsWith('#')) {
      const esHexadecimal = codigo[1] === 'x' || codigo[1] === 'X';
      const numero = Number.parseInt(codigo.slice(esHexadecimal ? 2 : 1), esHexadecimal ? 16 : 10);
      if (Number.isFinite(numero) && numero > 0 && numero <= 0x10ffff) {
        try {
          return String.fromCodePoint(numero);
        } catch {
          return completo;
        }
      }
      return completo;
    }
    return Object.prototype.hasOwnProperty.call(ENTIDADES_HTML, codigo)
      ? ENTIDADES_HTML[codigo]
      : completo;
  });
}

function juntarEspacios(texto: string): string {
  return texto.replace(/\s+/g, ' ').trim();
}

const ETIQUETAS_EN_LINEA =
  'a|abbr|b|bdi|bdo|cite|code|data|del|dfn|em|i|ins|kbd|mark|q|s|samp|small|span|strong|sub|sup|time|u|var|wbr';

const REGEX_ETIQUETA_EN_LINEA = new RegExp(
  `</?(?:${ETIQUETAS_EN_LINEA})(?=[\\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>`,
  'gi',
);

function quitarNoContenido(html: string): string {
  return html.replace(
    /<!--[\s\S]*?-->|<(script|style|template|svg)\b(?:"[^"]*"|'[^']*'|[^'">])*>[\s\S]*?<\/\1\s*>/gi,
    ' ',
  );
}

function textoDeElemento(contenido: string): string {
  const sinEnLinea = contenido.replace(REGEX_ETIQUETA_EN_LINEA, '');
  return juntarEspacios(
    decodificarEntidades(sinEnLinea.replace(/<(?:"[^"]*"|'[^']*'|[^'">])*>/g, ' ')),
  );
}

function textoDeAtributo(valor: string): string {
  return juntarEspacios(decodificarEntidades(valor));
}

function normalizarComparacion(texto: string): string {
  return texto
    .normalize('NFD')
    .toLowerCase()
    .replace(/n\u0303/g, 'ñ')
    .replace(/[\u0300-\u036f]/g, '');
}

function palabras(texto: string): string[] {
  return normalizarComparacion(texto).match(/[\p{L}\p{N}]+/gu) ?? [];
}

function contienePalabras(texto: string, frase: string): boolean {
  const palabrasTexto = palabras(texto);
  const palabrasFrase = palabras(frase);
  if (palabrasFrase.length === 0) {
    return false;
  }
  for (let inicio = 0; inicio <= palabrasTexto.length - palabrasFrase.length; inicio++) {
    let coincide = true;
    for (let desplazamiento = 0; desplazamiento < palabrasFrase.length; desplazamiento++) {
      if (palabrasTexto[inicio + desplazamiento] !== palabrasFrase[desplazamiento]) {
        coincide = false;
        break;
      }
    }
    if (coincide) {
      return true;
    }
  }
  return false;
}

function contieneServicio(texto: string, configuracion: ConfiguracionSeo): boolean {
  return [configuracion.servicio, ...configuracion.variantes].some((termino) =>
    contienePalabras(texto, termino),
  );
}

function contieneCiudad(texto: string, configuracion: ConfiguracionSeo): boolean {
  return configuracion.ciudad === null || contienePalabras(texto, configuracion.ciudad);
}

function tieneNoindex(html: string): boolean {
  for (const etiqueta of buscarEtiquetas(html, 'meta')) {
    const atributos = leerAtributos(etiqueta);
    if ((atributos.get('name') ?? '').trim().toLowerCase() === 'robots') {
      if (/\bnoindex\b/i.test(atributos.get('content') ?? '')) {
        return true;
      }
    }
  }
  return false;
}

function tieneRedireccion(html: string): boolean {
  for (const etiqueta of buscarEtiquetas(html, 'meta')) {
    const atributos = leerAtributos(etiqueta);
    if ((atributos.get('http-equiv') ?? '').trim().toLowerCase() === 'refresh') {
      return true;
    }
  }
  return false;
}

export function normalizarRuta(ruta: string): string {
  const valor = ruta.trim();
  let pathname = valor;
  if (/^https?:\/\//i.test(valor)) {
    try {
      pathname = new URL(valor).pathname || '/';
    } catch {
      pathname = valor;
    }
  }
  if (!pathname.startsWith('/')) {
    pathname = `/${pathname}`;
  }
  return pathname === '/index.html' ? '/' : pathname;
}

export function esPaginaRevisable(
  ruta: string,
  html: string | null = null,
  esDemo = false,
): boolean {
  const pathname = normalizarRuta(ruta);
  if (/^\/(?:404|prueba-jsonld)(?:\.html)?\/?$/.test(pathname)) {
    return false;
  }
  if (html !== null) {
    const limpio = quitarNoContenido(html);
    if (tieneRedireccion(limpio)) {
      return false;
    }
    if (!esDemo && tieneNoindex(limpio)) {
      return false;
    }
  }
  return true;
}

interface Encabezado {
  nivel: number;
  texto: string;
}

function extraerEncabezados(html: string): Encabezado[] {
  const regex = /<h([1-6])\b(?:"[^"]*"|'[^']*'|[^'">])*>([\s\S]*?)<\/h\1\s*>/gi;
  const encabezados: Encabezado[] = [];
  let coincidencia: RegExpExecArray | null;
  while ((coincidencia = regex.exec(html)) !== null) {
    encabezados.push({
      nivel: Number(coincidencia[1]),
      texto: textoDeElemento(coincidencia[2]),
    });
  }
  return encabezados;
}

function contenidoCabecera(html: string): string {
  const head = /<head\b(?:"[^"]*"|'[^']*'|[^'">])*>([\s\S]*?)<\/head\s*>/i.exec(html);
  if (head) {
    return head[1];
  }
  const body = /<body\b/i.exec(html);
  return body ? html.slice(0, body.index) : html;
}

function extraerTitulo(html: string): string | null {
  const cabecera = contenidoCabecera(html);
  const coincidencia = /<title\b(?:"[^"]*"|'[^']*'|[^'">])*>([\s\S]*?)<\/title\s*>/i.exec(
    cabecera,
  );
  return coincidencia ? textoDeElemento(coincidencia[1]) : null;
}

function extraerDescripcion(html: string): string | null {
  for (const etiqueta of buscarEtiquetas(contenidoCabecera(html), 'meta')) {
    const atributos = leerAtributos(etiqueta);
    if ((atributos.get('name') ?? '').trim().toLowerCase() === 'description') {
      return textoDeAtributo(atributos.get('content') ?? '');
    }
  }
  return null;
}

function textoDeCabecera(encabezados: Encabezado[], nivel: number): string | null {
  const encontrado = encabezados.find((encabezado) => encabezado.nivel === nivel);
  return encontrado ? encontrado.texto : null;
}

export function rutaDesdeArchivoHtml(relativo: string): string {
  const ruta = relativo.split(path.sep).join('/');
  if (ruta === 'index.html') {
    return '/';
  }
  if (ruta.endsWith('/index.html')) {
    return `/${ruta.slice(0, -'/index.html'.length)}/`;
  }
  return `/${ruta.replace(/\.html$/, '')}`;
}

function archivoHtmlDePagina(dir: string, pathname: string): string | null {
  const base = pathname.replace(/^\/+/, '').replace(/\/+$/, '');
  const candidatos =
    base === '' ? ['index.html'] : [`${base}/index.html`, `${base}.html`];
  for (const candidato of candidatos) {
    if (existsSync(path.join(dir, ...candidato.split('/')))) {
      return candidato;
    }
  }
  return null;
}

export function leerPaginasHtml(dir: string, paginas: readonly PaginaAstro[]): PaginaHtml[] {
  const resultado: PaginaHtml[] = [];
  for (const pagina of paginas) {
    const relativo = archivoHtmlDePagina(dir, pagina.pathname);
    if (relativo === null) {
      continue;
    }
    resultado.push({
      ruta: rutaDesdeArchivoHtml(relativo),
      html: readFileSync(path.join(dir, ...relativo.split('/')), 'utf8'),
    });
  }
  return resultado;
}

export function revisarSeo(
  paginas: PaginaHtml[],
  opciones: OpcionesRevision = {},
): ResultadoRevision {
  const configuracion = opciones.configuracion ?? configuracionSeo;
  const esDemo = opciones.esDemo ?? false;

  const revisables = paginas
    .map((pagina) => ({ ruta: normalizarRuta(pagina.ruta), html: pagina.html }))
    .filter((pagina) => esPaginaRevisable(pagina.ruta, pagina.html, esDemo));

  const datos = revisables.map((pagina) => {
    const html = quitarNoContenido(pagina.html);
    const encabezados = extraerEncabezados(html);
    return {
      ruta: pagina.ruta,
      html,
      encabezados,
      titulo: extraerTitulo(html),
      descripcion: extraerDescripcion(html),
    };
  });

  const rutasPorTitulo = new Map<string, string[]>();
  for (const dato of datos) {
    if (dato.titulo) {
      const clave = normalizarComparacion(dato.titulo);
      const rutas = rutasPorTitulo.get(clave) ?? [];
      rutas.push(dato.ruta);
      rutasPorTitulo.set(clave, rutas);
    }
  }

  const problemas: ProblemaSeo[] = [];
  const agregar = (ruta: string, regla: Exclude<ReglaSeo, 'R5'>, mensaje: string): void => {
    problemas.push({ ruta, regla, mensaje });
  };
  const agregarTitulo = (ruta: string, mensaje: string, detalle: DetalleTitulo): void => {
    problemas.push({ ruta, regla: 'R5', mensaje, detalle });
  };

  for (const dato of datos) {
    const esInicio = dato.ruta === '/';
    const h1s = dato.encabezados.filter((encabezado) => encabezado.nivel === 1);

    // R1: exactamente un h1.
    if (h1s.length !== 1) {
      agregar(dato.ruta, 'R1', `debe haber exactamente un h1 y hay ${h1s.length}`);
    }

    // R2: jerarquía de encabezados.
    const problemasJerarquia: string[] = [];
    if (dato.encabezados.length > 0) {
      const primero = dato.encabezados[0];
      if (primero.nivel !== 1) {
        problemasJerarquia.push(
          `el primer encabezado es un h${primero.nivel} y debe ser el h1`,
        );
      }
      for (let indice = 1; indice < dato.encabezados.length; indice++) {
        const anterior = dato.encabezados[indice - 1];
        const actual = dato.encabezados[indice];
        if (actual.nivel - anterior.nivel > 1) {
          problemasJerarquia.push(
            `un h${actual.nivel} aparece después de un h${anterior.nivel} (salto de nivel)`,
          );
        }
      }
    }
    if (problemasJerarquia.length > 0) {
      agregar(dato.ruta, 'R2', problemasJerarquia.join('; '));
    }

    // R3: h1 de la página de inicio.
    if (esInicio) {
      const textoH1 = textoDeCabecera(dato.encabezados, 1);
      if (textoH1 !== null) {
        const problemasH1: string[] = [];
        const cantidadPalabras = palabras(textoH1).length;
        if (cantidadPalabras > 10) {
          problemasH1.push(`el h1 tiene ${cantidadPalabras} palabras (máximo 10)`);
        }
        if (!contieneServicio(textoH1, configuracion)) {
          problemasH1.push(
            `el h1 no contiene "${configuracion.servicio}" ni una variante aceptada`,
          );
        }
        if (!contieneCiudad(textoH1, configuracion)) {
          problemasH1.push(`el h1 no contiene la ciudad "${configuracion.ciudad}"`);
        }
        if (problemasH1.length > 0) {
          agregar(
            dato.ruta,
            'R3',
            `${problemasH1.join('; ')}. El servicio y la ciudad se configuran en ${ARCHIVO_CONFIGURACION}.`,
          );
        }
      }
    }

    // R4: título de la página de inicio.
    if (esInicio) {
      const problemasTituloInicio: string[] = [];
      if (dato.titulo === null || dato.titulo === '') {
        problemasTituloInicio.push('falta el <title> de la página de inicio');
      } else {
        if (!contieneServicio(dato.titulo, configuracion)) {
          problemasTituloInicio.push(
            `el título no contiene "${configuracion.servicio}" ni una variante aceptada`,
          );
        }
        if (!contieneCiudad(dato.titulo, configuracion)) {
          problemasTituloInicio.push(`el título no contiene la ciudad "${configuracion.ciudad}"`);
        }
      }
      if (problemasTituloInicio.length > 0) {
        agregar(
          dato.ruta,
          'R4',
          `${problemasTituloInicio.join('; ')}. El servicio y la ciudad se configuran en ${ARCHIVO_CONFIGURACION}.`,
        );
      }
    }

    // R5: título presente, no vacío, de 60 caracteres o menos y único.
    if (dato.titulo === null) {
      agregarTitulo(dato.ruta, 'falta el elemento <title>', { motivo: 'falta' });
    } else if (dato.titulo === '') {
      agregarTitulo(dato.ruta, 'el <title> está vacío', { motivo: 'vacio' });
    } else if (dato.titulo.length > 60) {
      agregarTitulo(
        dato.ruta,
        `el <title> mide ${dato.titulo.length} caracteres (máximo 60)`,
        { motivo: 'largo', largo: dato.titulo.length },
      );
    }
    if (dato.titulo) {
      const clave = normalizarComparacion(dato.titulo);
      const rutas = rutasPorTitulo.get(clave) ?? [];
      if (rutas.length > 1) {
        const otras = rutas.filter((ruta) => ruta !== dato.ruta);
        agregarTitulo(
          dato.ruta,
          `el título "${dato.titulo}" está repetido en ${otras.join(', ')}`,
          { motivo: 'repetido', otras },
        );
      }
    }

    // R6: meta description entre 120 y 160 caracteres.
    if (dato.descripcion === null) {
      agregar(dato.ruta, 'R6', 'falta la <meta name="description">');
    } else if (dato.descripcion.length < 120 || dato.descripcion.length > 160) {
      agregar(
        dato.ruta,
        'R6',
        `la meta description mide ${dato.descripcion.length} caracteres (debe tener entre 120 y 160)`,
      );
    }

    // R7: toda imagen tiene el atributo alt.
    const imagenesSinAlt: number[] = [];
    const imagenes = dato.html.match(/<img(?=[\s/>])(?:"[^"]*"|'[^']*'|[^'">])*>/gi) ?? [];
    imagenes.forEach((etiqueta, indice) => {
      if (!leerAtributos(etiqueta).has('alt')) {
        imagenesSinAlt.push(indice + 1);
      }
    });
    if (imagenesSinAlt.length > 0) {
      agregar(
        dato.ruta,
        'R7',
        `imágenes sin atributo alt: ${imagenesSinAlt.join(', ')}`,
      );
    }
  }

  return { revisadas: datos.length, problemas };
}

export function formatearProblema(problema: ProblemaSeo): string {
  return `${problema.ruta}: ${problema.regla} (${NOMBRES_REGLA[problema.regla]}): ${problema.mensaje}`;
}
