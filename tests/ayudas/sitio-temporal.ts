import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { enlazarNodeModules, quitarEnlaces } from '../../scripts/probar-cliente.mjs';

const RAIZ = path.resolve(import.meta.dirname, '..', '..');
const LEGALES = path.join('src', 'content', 'legal');

// La lista va escrita a mano y no sale de src/lib/legal.ts.
export const DOCUMENTOS_LEGALES = [
  'terminos',
  'datos-personales',
  'cookies',
  'reembolso',
  'aviso-privacidad',
] as const;

export interface EstadoLegal {
  borrador: boolean;
  vigencia: string;
  /** Cuántas marcas PENDIENTE se agregan al final de cada documento. */
  marcas?: Partial<Record<(typeof DOCUMENTOS_LEGALES)[number], number>>;
}

/** Documentos sin aprobar, como los trae un sitio recién creado. */
export const BORRADOR: EstadoLegal = {
  borrador: true,
  vigencia: '2025-01-01',
  marcas: { terminos: 6, 'datos-personales': 5, cookies: 1, reembolso: 1 },
};

/**
 * Deja en `origen` una sola versión de cada documento, sin marcas y con el
 * estado pedido, sin importar cómo estén hoy los documentos del repositorio.
 * El reembolso es opcional: si el sitio no lo tiene, tampoco se crea.
 */
export function fijarEstadoLegal(origen: string, estado: EstadoLegal): void {
  for (const documento of DOCUMENTOS_LEGALES) {
    if (documento === 'reembolso' && !existsSync(path.join(RAIZ, LEGALES, documento))) continue;
    const texto = readFileSync(path.join(RAIZ, LEGALES, documento, 'v1.md'), 'utf8')
      .replace(/\r\n/g, '\n')
      .replace(/^vigencia: .*$/m, `vigencia: ${estado.vigencia}`)
      .replace(/^borrador: .*$/m, `borrador: ${String(estado.borrador)}`)
      .replace(/\[\[(?:PENDIENTE|EJEMPLO):\s*([\s\S]*?)\]\]/gi, '$1');
    const extra = '\n- [[PENDIENTE: cédula o NIT]]'.repeat(estado.marcas?.[documento] ?? 0);
    const carpeta = path.join(origen, documento);
    rmSync(carpeta, { recursive: true, force: true });
    mkdirSync(carpeta, { recursive: true });
    writeFileSync(path.join(carpeta, 'v1.md'), extra === '' ? texto : `${texto}${extra}\n`, 'utf8');
  }
}

/** Deja SITIO_DE_MUESTRA en el valor pedido en el negocio.ts de la copia. */
export function fijarMuestra(carpeta: string, muestra: boolean): void {
  const ruta = path.join(carpeta, 'src', 'lib', 'negocio.ts');
  const linea = /^export const SITIO_DE_MUESTRA: boolean = (?:true|false);$/gm;
  const original = readFileSync(ruta, 'utf8').replaceAll('\r\n', '\n');
  if (original.match(linea)?.length !== 1) {
    throw new Error('src/lib/negocio.ts debe tener una sola línea de SITIO_DE_MUESTRA.');
  }
  writeFileSync(
    ruta,
    original.replace(linea, `export const SITIO_DE_MUESTRA: boolean = ${muestra};`),
  );
}

/** Copia a `carpeta` lo que hace falta del repositorio y le enlaza las dependencias. */
export function copiarSitio(carpeta: string): void {
  mkdirSync(carpeta, { recursive: true });
  for (const nombre of [
    'src',
    'pruebas',
    'public',
    'scripts',
    'servidor',
    'astro.config.mjs',
    'package.json',
    'tsconfig.json',
  ]) {
    cpSync(path.join(RAIZ, nombre), path.join(carpeta, nombre), {
      recursive: true,
      // Lo que genera cada equipo no hace parte del repositorio.
      filter: (ruta) =>
        !/[\\/]servidor[\\/]privado[\\/](?:config\.php|vigentes\.json|vendor)$/.test(ruta),
    });
  }
  // No se enlaza la carpeta entera: Astro guarda en node_modules/.astro una
  // caché de los documentos, y dos copias con textos distintos se la pisarían.
  enlazarNodeModules(path.join(RAIZ, 'node_modules'), path.join(carpeta, 'node_modules'));
}

/**
 * Copia el sitio a `carpeta` con los documentos legales y SITIO_DE_MUESTRA en
 * el estado pedido. build:final siempre lee los documentos de su propio
 * repositorio: para probarlo con otros hace falta otra copia, no una puerta en
 * el freno.
 */
export function crearSitioTemporal(carpeta: string, estado: EstadoLegal, muestra = false): void {
  borrarSitioTemporal(carpeta);
  copiarSitio(carpeta);
  fijarEstadoLegal(path.join(carpeta, LEGALES), estado);
  fijarMuestra(carpeta, muestra);
}

const PORTADA_SIN_FORMULARIO = `---
import Pie from '../components/base/Pie.astro';
import Base from '../layouts/Base.astro';
import { configuracionSeo } from '../lib/configuracion-seo.ts';

const { servicio, variantes, ciudad } = configuracionSeo;
// El más corto: la revisión de SEO limita el largo del título y del h1.
const termino = [servicio, ...variantes].sort((a, b) => a.length - b.length)[0];
const titulo = ciudad === null ? termino : \`\${termino} en \${ciudad}\`;
---

<Base
  titulo={titulo}
  descripcion="Portada de prueba de un sitio que no lleva formulario de contacto: solo tiene un título, un párrafo corto y el pie de página del sitio."
>
  <main>
    <h1>{titulo}</h1>
    <p>Este sitio no lleva formulario.</p>
  </main>
  <Pie />
</Base>
`;

/**
 * Aplica a la copia los pasos de la receta "Quitar el formulario" del README
 * que cambian lo compilado y borran lo que trae la copia. Si el sitio ya no lo
 * tiene, no hace nada.
 */
export function quitarFormulario(carpeta: string): void {
  const componente = path.join(carpeta, 'src', 'components', 'formulario');
  if (!existsSync(componente)) return;
  rmSync(componente, { recursive: true, force: true });
  for (const archivo of [
    'src/lib/opciones-formulario.ts',
    'scripts/probar-formulario.mjs',
    'servidor/docker/compose.formulario.yaml',
  ]) {
    rmSync(path.join(carpeta, archivo), { force: true });
  }
  writeFileSync(path.join(carpeta, 'src', 'pages', 'index.astro'), PORTADA_SIN_FORMULARIO, 'utf8');
}

export function borrarSitioTemporal(carpeta: string): void {
  if (!existsSync(carpeta)) return;
  // Primero los enlaces: así nunca se borra a través de ellos.
  quitarEnlaces(carpeta);
  rmSync(carpeta, { recursive: true, force: true });
}
