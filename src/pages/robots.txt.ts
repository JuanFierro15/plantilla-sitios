import type { APIRoute } from 'astro';
import { esDemo } from '../lib/sitio';

export const prerender = true;

export const GET: APIRoute = ({ site }) => {
  const urlSitemap = new URL('sitemap-index.xml', site).href;
  const cuerpo = esDemo
    ? 'User-agent: *\nDisallow: /\n'
    : `User-agent: *\nAllow: /\nSitemap: ${urlSitemap}\n`;

  return new Response(cuerpo, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
    },
  });
};
