import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { fileURLToPath } from 'node:url';
import { configuracionSeo } from './src/lib/configuracion-seo.ts';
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
  integrations: [
    sitemap({
      filter: (page) => esPaginaRevisable(page, null, esDemo),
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
      name: 'revision-seo',
      hooks: {
        'astro:build:done': ({ dir, pages }) => {
          const paginas = leerPaginasHtml(fileURLToPath(dir), pages);
          const resultado = revisarSeo(paginas, { configuracion: configuracionSeo, esDemo });
          if (resultado.problemas.length > 0) {
            for (const problema of resultado.problemas) {
              console.error(formatearProblema(problema));
            }
            throw new Error(
              `Revisión SEO: ${resultado.problemas.length} problema(s) en ${resultado.revisadas} página(s). Corrige los problemas antes de publicar. El servicio y la ciudad se configuran en src/lib/configuracion-seo.ts.`,
            );
          }
          console.log(`Revisión SEO: ${resultado.revisadas} páginas sin problemas`);
        },
      },
    },
  ],
});
