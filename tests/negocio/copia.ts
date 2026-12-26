// Copias del repositorio con los datos de otro negocio: solo cambian
// src/lib/negocio.ts y src/lib/precios.json, como en el sitio de un cliente.
import type { Page } from '@playwright/test';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Negocio } from '../../src/lib/datos-negocio.ts';
import type { Precio } from '../../src/lib/precios.ts';
import { borrarSitioTemporal, copiarSitio } from '../ayudas/sitio-temporal.ts';

const BASE = path.join(process.cwd(), 'test-results', 'negocio');
const VARIABLES = [
  'SITIO_DEMO',
  'SITIO_PRUEBAS',
  'SITIO_PRUEBA_SEO',
  'SITIO_FINAL',
  'LEGAL_ORIGEN_PRUEBAS',
  'FORMULARIO_ORIGEN_PRUEBAS',
];
export const ORIGEN = 'http://copia.test';

export interface Resultado {
  estado: number | null;
  salida: string;
}

export interface Copia {
  dist: string;
  /** Cambia los datos y compila de nuevo. */
  compilar(negocio: Negocio, precios: readonly Precio[]): Promise<Resultado>;
  borrar(): void;
}

export function crearCopia(): Copia {
  mkdirSync(BASE, { recursive: true });
  const copia = mkdtempSync(path.join(BASE, 'caso-'));
  copiarSitio(copia);
  const dist = path.join(copia, 'dist');

  return {
    dist,
    compilar(negocio, precios) {
      const lib = path.join(copia, 'src', 'lib');
      writeFileSync(
        path.join(lib, 'negocio.ts'),
        [
          "import type { Negocio } from './datos-negocio.ts';",
          `export const negocio: Negocio = ${JSON.stringify(negocio, null, 2)};`,
          'export const SITIO_DE_MUESTRA: boolean = false;',
          '',
        ].join('\n'),
      );
      writeFileSync(path.join(lib, 'precios.json'), JSON.stringify(precios, null, 2));

      rmSync(dist, { recursive: true, force: true });
      const env: Record<string, string | undefined> = { ...process.env };
      for (const clave of VARIABLES) delete env[clave];
      // Sin bloquear: así se compilan varias copias a la vez.
      const hijo = spawn(
        process.execPath,
        [path.join('node_modules', 'astro', 'bin', 'astro.mjs'), 'build'],
        {
          cwd: copia,
          env: { ...env, SITIO_URL: 'https://ejemplo.com' },
          timeout: 120_000,
        },
      );
      let salida = '';
      hijo.stdout.setEncoding('utf8').on('data', (texto) => (salida += texto));
      hijo.stderr.setEncoding('utf8').on('data', (texto) => (salida += texto));
      return new Promise((resolve, reject) => {
        hijo.on('error', reject);
        hijo.on('close', (estado) => resolve({ estado, salida }));
      });
    },
    borrar() {
      borrarSitioTemporal(copia);
    },
  };
}

/** Los encabezados que el hosting manda, leídos de public/_headers ya copiado a dist. */
function encabezados(dist: string): Record<string, string> {
  const lineas = readFileSync(path.join(dist, '_headers'), 'utf8').matchAll(/^ +([\w-]+): (.+?)\r?$/gm);
  return Object.fromEntries([...lineas].map(([, nombre, valor]) => [nombre, valor]));
}

/** Responde ORIGEN con los archivos compilados y sus encabezados, sin levantar un servidor. */
export async function servir(page: Page, dist: string): Promise<void> {
  const headers = encabezados(dist);
  await page.route(`${ORIGEN}/**`, (pedido) => {
    const ruta = decodeURIComponent(new URL(pedido.request().url()).pathname);
    const archivo = path.join(dist, ruta.endsWith('/') ? `${ruta}index.html` : ruta);
    return existsSync(archivo) && statSync(archivo).isFile()
      ? pedido.fulfill({ path: archivo, headers })
      : pedido.fulfill({ status: 404, body: '' });
  });
}
