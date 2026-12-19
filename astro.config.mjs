import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

const SITIO_POR_DEFECTO = 'https://ejemplo.com';
const esDemo = process.env.SITIO_DEMO === '1';
const esPruebas = process.env.SITIO_PRUEBAS === '1';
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
      filter: (page) => {
        const { pathname } = new URL(page);
        return !/^\/(?:404|prueba-jsonld)\/?$/.test(pathname);
      },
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
          }
        },
      },
    },
  ],
});
