import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: process.env.SITIO_URL || 'https://ejemplo.com',
  output: 'static',
  integrations: [
    sitemap({
      filter: (page) => !page.includes('/prueba-jsonld') && !/\/404\/?$/.test(page),
    }),
  ],
});
