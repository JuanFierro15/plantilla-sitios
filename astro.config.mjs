import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { fileURLToPath } from 'node:url';
import { configuracionSeo } from './src/lib/configuracion-seo.ts';
import {
  esProblemaTituloLegalPermitido,
  fechaLegalDelBuild,
  problemasEnlacesLegales,
  problemasFrenoFinal,
  validarFechasCrudas,
} from './src/lib/legal.ts';
import { SITIO_DE_MUESTRA } from './src/lib/negocio.ts';
import {
  esPaginaRevisable,
  formatearProblema,
  leerPaginasHtml,
  revisarSeo,
} from './src/lib/revision-seo.ts';

const SITIO_POR_DEFECTO = 'https://ejemplo.com';
const esDemo = process.env.SITIO_DEMO === '1';
const esPruebas = process.env.SITIO_PRUEBAS === '1';
const esPruebaSeo = esPruebas && process.env.SITIO_PRUEBA_SEO === '1';
const esBuild = process.argv.includes('build');
const esFinal = process.env.SITIO_FINAL === '1';

function validarEnlacesLegales() {
  const problemas = problemasEnlacesLegales(undefined, fechaLegalDelBuild());
  if (problemas.length > 0) {
    throw new Error(
      `El sitio enlaza documentos legales que no publica.\n${problemas.join('\n')}`,
    );
  }
}

function validarFrenoFinal() {
  if (esDemo || esPruebas) {
    throw new Error(
      'El build final no puede ser demo ni de pruebas: quita SITIO_DEMO=1 y SITIO_PRUEBAS=1 antes de compilar con SITIO_FINAL=1.',
    );
  }
  const problemas = problemasFrenoFinal(undefined, fechaLegalDelBuild());
  if (problemas.length > 0) {
    throw new Error(
      `El build final se detuvo: las versiones de los documentos legales que se van a publicar no están listas.\n${problemas.join('\n')}`,
    );
  }
}

function validarLegalAntesDeSitio() {
  try {
    validarEnlacesLegales();
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : String(error);
    if (
      mensaje.startsWith('Falta el documento obligatorio') ||
      mensaje.startsWith('El sitio enlaza documentos legales que no publica.')
    ) {
      throw error;
    }
    if (mensaje.includes('no tiene versión vigente')) {
      let formaValida = true;
      try {
        validarFechasCrudas();
      } catch {
        formaValida = false;
      }
      if (formaValida) throw error;
    }
  }
}

if (esBuild) {
  validarLegalAntesDeSitio();
}

if (esBuild && esFinal) {
  validarFrenoFinal();
}

export function esRutaLegalFechada(valor) {
  let pathname = String(valor);
  if (/^https?:\/\//i.test(pathname)) {
    try {
      pathname = new URL(pathname).pathname;
    } catch {
      pathname = String(valor);
    }
  }
  return /^\/legal\/(?:terminos|datos-personales|cookies|reembolso)\/\d{4}-\d{2}-\d{2}\/?$/.test(
    pathname,
  );
}

function resolverSitioUrl(valor) {
  if (valor === undefined || valor === '') {
    if (esBuild) {
      if (!esDemo && !esPruebas) {
        throw new Error(
          `Falta SITIO_URL: es la dirección del sitio final, por ejemplo https://tunegocio.com. Defínela antes de compilar.`,
        );
      }
      return SITIO_POR_DEFECTO;
    }
    if (!esDemo) {
      console.warn(`Aviso: SITIO_URL no está definida; se usa ${SITIO_POR_DEFECTO}.`);
    }
    return SITIO_POR_DEFECTO;
  }

  const formaOrigen = /^https?:\/\/[^/?#]+\/?$/i;
  let url = null;
  try {
    url = new URL(valor);
  } catch {
    url = null;
  }

  const valida =
    formaOrigen.test(valor) &&
    url !== null &&
    (url.protocol === 'http:' || url.protocol === 'https:') &&
    url.username === '' &&
    url.password === '' &&
    !valor.includes('?') &&
    !valor.includes('#');

  if (!valida) {
    throw new Error(
      `SITIO_URL inválida: se recibió "${valor}". Se espera un origen http o https sin ruta, sin "?" ni "#", por ejemplo "https://ejemplo.com".`,
    );
  }

  return url.origin;
}

const sitioUrl = resolverSitioUrl(process.env.SITIO_URL);
const incluirPruebas = esPruebas;

export default defineConfig({
  site: sitioUrl,
  output: 'static',
  outDir: incluirPruebas ? 'dist-pruebas' : 'dist',
  // Nada en línea: la CSP de _headers solo permite scripts del propio sitio.
  vite: { build: { assetsInlineLimit: 0 } },
  integrations: [
    sitemap({
      filter: (page) =>
        esPaginaRevisable(page, null, esDemo) && !esRutaLegalFechada(page),
    }),
    {
      name: 'ruta-prueba-jsonld',
      hooks: {
        'astro:config:setup': ({ injectRoute }) => {
          if (incluirPruebas) {
            injectRoute({
              pattern: '/prueba-jsonld',
              entrypoint: './pruebas/prueba-jsonld.astro',
              prerender: true,
            });
            if (esPruebaSeo) {
              injectRoute({
                pattern: '/prueba-seo',
                entrypoint: './pruebas/prueba-seo.astro',
                prerender: true,
              });
            }
          }
        },
      },
    },
    {
      name: 'freno-build-final',
      hooks: {
        'astro:build:start': () => {
          validarEnlacesLegales();
          if (esFinal) {
            validarFrenoFinal();
          }
        },
      },
    },
    {
      name: 'revision-seo',
      hooks: {
        'astro:build:done': ({ dir, pages }) => {
          const paginas = leerPaginasHtml(fileURLToPath(dir), pages);
          // El sitio de muestra lleva noindex en todas sus páginas, como la demo:
          // sin esto la revisión las saltaría todas sin avisar.
          const resultado = revisarSeo(paginas, {
            configuracion: configuracionSeo,
            esDemo: esDemo || SITIO_DE_MUESTRA,
          });
          const problemas = resultado.problemas.filter(
            (problema) => !esProblemaTituloLegalPermitido(problema),
          );
          if (problemas.length > 0) {
            for (const problema of problemas) {
              console.error(formatearProblema(problema));
            }
            throw new Error(
              `Revisión SEO: ${problemas.length} problema(s) en ${resultado.revisadas} página(s). Corrige los problemas antes de publicar. El servicio y la ciudad se configuran en src/lib/configuracion-seo.ts.`,
            );
          }
          console.log(`Revisión SEO: ${resultado.revisadas} páginas sin problemas`);
        },
      },
    },
  ],
});
