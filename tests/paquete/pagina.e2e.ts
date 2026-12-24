import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  CARPETA_PRIVADA,
  RAIZ_WEB,
  SITIO,
  compose,
  comprobarHtaccess,
  comprobarRaizWeb,
  comprobarRedireccion,
  cuenta,
  pedirCruda,
  sha256,
} from './ayudas.ts';

// El paquete de un sitio sin formulario, ya extraído en el hosting de prueba.

test(`1. En ${RAIZ_WEB} queda lo compilado, sin la API, y nada más`, () => {
  comprobarRaizWeb([]);
});

test('2. El paquete solo trae la raíz web y no deja una carpeta privada', () => {
  const nombres = cuenta('tar -tzf paquete.tar.gz').split('\n');
  expect(nombres).toContain(`${RAIZ_WEB}/index.html`);
  expect(nombres.filter((n) => !n.startsWith(`${RAIZ_WEB}/`))).toEqual([]);
  expect(nombres.filter((n) => n.split('/').includes('..') || n.endsWith('/'))).toEqual([]);
  expect(cuenta('ls -A').split('\n').sort()).toEqual(['paquete.tar.gz', RAIZ_WEB].sort());
  expect(cuenta(`stat -c '%a %U' ${RAIZ_WEB}`)).toBe('750 sitio');
  expect(cuenta(`find ${RAIZ_WEB} -perm /022`)).toBe('');
});

test('3. No se levantó la base de datos ni el correo', () => {
  const { estado, salida, error } = compose('ps', '--all', '--format', '{{.Service}}');
  expect(estado, error).toBe(0);
  expect(salida.trim()).toBe('php');
});

test('4. La portada abre sin errores, y ni la API ni lo privado existen', async ({ page }) => {
  const errores: string[] = [];
  page.on('pageerror', (error) => errores.push(error.message));
  page.on('console', (mensaje) => {
    if (mensaje.type() === 'error') errores.push(mensaje.text());
  });
  const respuesta = await page.goto('/');
  expect(respuesta?.status()).toBe(200);
  await expect(page.locator('h1')).toBeVisible();
  await expect(page.locator('form')).toHaveCount(0);
  expect(errores).toEqual([]);

  for (const ruta of [
    '/api/solicitud.php',
    `/${CARPETA_PRIVADA}/config.php`,
    `/${CARPETA_PRIVADA}/vigentes.json`,
    '/_headers',
    '/paquete.tar.gz',
  ]) {
    expect((await pedirCruda(ruta)).estado, ruta).toBe(404);
  }
});

test('5. Cada documento legal llega en UTF-8 y con la huella de vigentes.json', async ({
  request,
}) => {
  const { documentos } = JSON.parse(
    readFileSync(path.join(SITIO, 'servidor', 'privado', 'vigentes.json'), 'utf8'),
  ) as { documentos: Record<string, { version: number; huella: string }> };
  // El aviso de privacidad va dentro de la página y no tiene su propio .md.
  const publicados = Object.entries(documentos).filter(([nombre]) => nombre !== 'aviso-privacidad');
  expect(publicados.map(([nombre]) => nombre)).toEqual(
    expect.arrayContaining(['terminos', 'datos-personales', 'cookies']),
  );
  for (const [nombre, { version, huella }] of publicados) {
    const respuesta = await request.get(`/legal/${nombre}/v${version}.md`);
    expect(respuesta.status(), nombre).toBe(200);
    expect(respuesta.headers()['content-type'], nombre).toBe('text/markdown; charset=utf-8');
    expect(sha256(await respuesta.body()), nombre).toBe(huella);
  }
});

test('6. Con http redirige a https', () => {
  comprobarRedireccion();
});

test('7. El .htaccess pone la página 404 y los encabezados, y no deja listar carpetas', async () => {
  await comprobarHtaccess();
});
