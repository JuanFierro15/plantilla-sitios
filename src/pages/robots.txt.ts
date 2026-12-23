import type { APIRoute } from 'astro';
import { SITIO_DE_MUESTRA } from '../lib/negocio';
import { esDemo } from '../lib/sitio';

export const prerender = true;

export const GET: APIRoute = ({ site }) => {
  const urlSitemap = new URL('sitemap-index.xml', site).href;
  const cuerpo = esDemo || SITIO_DE_MUESTRA
    ? 'User-agent: *\nAllow: /\n'
    : `User-agent: *\nAllow: /\nSitemap: ${urlSitemap}\n`;

  return new Response(cuerpo, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
};
