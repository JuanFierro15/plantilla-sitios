import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { pathToFileURL } from 'node:url';
import { esquemaLegal } from './components/legal/esquema.ts';
import { origenLegal, validarFechasCrudas } from './lib/legal.ts';

validarFechasCrudas();

const legal = defineCollection({
  loader: glob({
    pattern: '*/v*.md',
    base: pathToFileURL(origenLegal()).href,
  }),
  schema: esquemaLegal,
});

export const collections = { legal };
