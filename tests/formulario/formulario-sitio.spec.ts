// Pruebas del sitio real: compilan con el src/lib/formulario.json del
// repositorio, que cada cliente cambia, y no con el archivo de prueba que usa
// el webServer de playwright.config.ts.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';

const RAIZ = process.cwd();
const SALIDA = path.join(RAIZ, 'test-results', 'formulario-sitio');
const ORIGEN = 'http://sitio-real.test';
const RADICADO = 'SW-20261220-0042';
const CASILLAS = ['terminos', 'datos', 'publicidad'] as const;

const TIPOS: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const VARIABLES_QUITADAS = new Set([
  'FORMULARIO_ORIGEN_PRUEBAS',
  'LEGAL_ORIGEN_PRUEBAS',
  'SITIO_DEMO',
  'SITIO_FINAL',
  'SITIO_PRUEBAS',
  'SITIO_PRUEBA_SEO',
]);

const real = JSON.parse(
  readFileSync(path.join(RAIZ, 'src', 'lib', 'formulario.json'), 'utf8'),
) as {
  casillas: { terminos: string; datos: string; publicidad: string };
  servicios: Record<string, string>;
};
const idsReales = Object.keys(real.servicios);

interface Visita {
  /** Cuerpos recibidos en /api/solicitud.php. */
  envios: Array<Record<string, unknown>>;
  /** Rutas pedidas que el build no publicó: sin su CSS o su JS, la página no es la real. */
  faltantes: string[];
}

async function abrirSitioReal(page: Page): Promise<Visita> {
  const visita: Visita = { envios: [], faltantes: [] };
  await page.route(`${ORIGEN}/**`, async (route) => {
    const ruta = decodeURIComponent(new URL(route.request().url()).pathname);
    if (ruta === '/api/solicitud.php') {
      visita.envios.push(route.request().postDataJSON() as Record<string, unknown>);
      await route.fulfill({
        status: 201,
        contentType: 'application/json; charset=utf-8',
        body: JSON.stringify({ radicado: RADICADO, fecha: '2026-12-20T10:05:00-05:00' }),
      });
      return;
    }
    const archivo = path.join(SALIDA, ruta.endsWith('/') ? `${ruta}index.html` : ruta);
    if (!existsSync(archivo) || !statSync(archivo).isFile()) {
      visita.faltantes.push(ruta);
      await route.fulfill({ status: 404, body: '' });
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: TIPOS[path.extname(archivo)] ?? 'application/octet-stream',
      body: readFileSync(archivo),
    });
  });
  await page.goto(`${ORIGEN}/`);
  await expect(page.locator('#contacto form')).toHaveCount(1);
  return visita;
}

test.beforeAll(() => {
  test.setTimeout(180_000);
  rmSync(SALIDA, { recursive: true, force: true });
  const env: Record<string, string | undefined> = { ...process.env };
  for (const clave of Object.keys(env)) {
    if (VARIABLES_QUITADAS.has(clave.toUpperCase())) delete env[clave];
  }
  env.SITIO_URL = 'https://ejemplo.com';
  const build = spawnSync('npx astro build --outDir test-results/formulario-sitio', {
    cwd: RAIZ,
    env,
    encoding: 'utf8',
    timeout: 120_000,
    shell: true,
  });
  expect(build.status, `${build.stdout ?? ''}\n${build.stderr ?? ''}`).toBe(0);
  expect(idsReales.length, 'servicios en src/lib/formulario.json').toBeGreaterThan(0);
});

test.afterAll(() => {
  rmSync(SALIDA, { recursive: true, force: true });
});

test('S1. El sitio real publica los servicios y los textos de las casillas de src/lib/formulario.json, sin marcar', async ({
  page,
}) => {
  const { faltantes } = await abrirSitioReal(page);
  const form = page.locator('#contacto form');

  const grupo = form.locator('select[name="servicio"] optgroup[label="Servicios"]');
  await expect(grupo).toHaveCount(1);
  const opciones = await grupo
    .locator('option')
    .evaluateAll((elementos) =>
      elementos.map((opcion) => [(opcion as HTMLOptionElement).value, opcion.textContent]),
    );
  expect(opciones).toEqual(Object.entries(real.servicios));

  const nombres = await form
    .locator('input[type="checkbox"]')
    .evaluateAll((elementos) => elementos.map((elemento) => elemento.getAttribute('name')));
  expect(nombres).toEqual(['terminos', 'datos', 'publicidad']);
  for (const casilla of CASILLAS) {
    const control = form.locator(`input[name="${casilla}"]`);
    await expect(control, casilla).not.toBeChecked();
    const etiqueta = form.locator(`label[for="${await control.getAttribute('id')}"]`);
    expect(await etiqueta.textContent(), `etiqueta de ${casilla}`).toBe(real.casillas[casilla]);
    expect(await form.getAttribute(`data-texto-${casilla}`), `data-texto-${casilla}`).toBe(
      real.casillas[casilla],
    );
  }
  expect(faltantes).toEqual([]);
});

test('S2. Un envío con el primer servicio y otro con el último mandan su id y los tres textos del archivo', async ({
  page,
}) => {
  const { envios, faltantes } = await abrirSitioReal(page);
  const form = page.locator('#contacto form');
  const elegidos = [idsReales[0], idsReales[idsReales.length - 1]];

  for (const [indice, id] of elegidos.entries()) {
    await form.locator('[name="nombre"]').fill('Ana María Pérez');
    await form.locator('[name="telefono"]').fill('310 774 0572');
    await form.locator('[name="servicio"]').selectOption({ value: id });
    await form.locator('[name="terminos"]').check();
    await form.locator('[name="datos"]').check();
    await form.locator('[data-enviar]').click();
    await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();

    expect(envios).toHaveLength(indice + 1);
    expect(envios[indice].servicio).toBe(id);
    expect(envios[indice].textos).toEqual({
      terminos: real.casillas.terminos,
      datos: real.casillas.datos,
      publicidad: real.casillas.publicidad,
    });
    await page.getByRole('button', { name: 'Enviar otra solicitud' }).click();
    await expect(form).toBeVisible();
  }
  expect(faltantes).toEqual([]);
});

test('S3. A 360, 768 y 1440 px el sitio real no desborda en horizontal y axe no reporta violaciones en #contacto', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const { faltantes } = await abrirSitioReal(page);
  for (const ancho of [360, 768, 1440]) {
    await page.setViewportSize({ width: ancho, height: 900 });
    await page.evaluate(() => document.fonts.ready);
    const contenido = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(contenido, `ancho del contenido a ${ancho}px`).toBeLessThanOrEqual(ancho);
    const revision = await new AxeBuilder({ page }).include('#contacto').analyze();
    expect(revision.violations, `axe a ${ancho}px`).toEqual([]);
  }
  expect(faltantes).toEqual([]);
});
