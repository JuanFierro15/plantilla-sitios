import { test, expect, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const PUERTO = process.env.FORMULARIO_PUERTO ?? '8088';
const RAIZ = process.cwd();

// Esta prueba corre siempre con el archivo real del sitio, que cada cliente
// cambia: los textos y los ids se leen de él.
const FORMULARIO = JSON.parse(
  readFileSync(path.join(RAIZ, 'src', 'lib', 'formulario.json'), 'utf8'),
) as {
  casillas: { terminos: string; datos: string; publicidad: string };
  servicios: Record<string, string>;
};
const TEXTOS = FORMULARIO.casillas;
const IDS_SERVICIO = Object.keys(FORMULARIO.servicios);
if (IDS_SERVICIO.length === 0) {
  throw new Error('src/lib/formulario.json no tiene servicios: la prueba necesita al menos uno.');
}
const PRIMER_SERVICIO = IDS_SERVICIO[0];
const ULTIMO_SERVICIO = IDS_SERVICIO[IDS_SERVICIO.length - 1];

function correrDocker(argumentos: string[]): string {
  const resultado = spawnSync(
    'docker',
    [
      'compose',
      '-p',
      'sitio-formulario',
      '-f',
      path.join('servidor', 'docker', 'compose.yaml'),
      '-f',
      path.join('servidor', 'docker', 'compose.formulario.yaml'),
      ...argumentos,
    ],
    {
      cwd: RAIZ,
      env: { ...process.env, FORMULARIO_PUERTO: PUERTO },
      encoding: 'utf8',
    },
  );
  if (resultado.status !== 0) {
    throw new Error(
      `docker compose falló (${resultado.status}): ${resultado.stderr ?? ''}\n${resultado.stdout ?? ''}`,
    );
  }
  return resultado.stdout ?? '';
}

function sql(consulta: string): string {
  return correrDocker([
    'exec',
    '-T',
    'db',
    'mysql',
    '-uroot',
    '-proot_pruebas',
    '--default-character-set=utf8mb4',
    '--batch',
    '--raw',
    '-N',
    'sitio',
    '-e',
    consulta,
  ]).trim();
}

function escaparSql(valor: string): string {
  return valor.replace(/\\/g, '\\\\').replace(/'/g, "''");
}

function contar(tabla: 'solicitudes' | 'consentimientos'): number {
  return Number(sql(`SELECT COUNT(*) FROM ${tabla}`));
}

interface DatosEnvio {
  nombre: string;
  telefono: string;
  servicio: string;
  mensaje: string;
  publicidad?: boolean;
  terminos?: boolean;
  datos?: boolean;
}

async function versionLegalEnPagina(
  page: Page,
  documento: 'terminos' | 'datos-personales',
): Promise<number> {
  await page.goto(`/legal/${documento}/`);
  const texto = ((await page.locator('.legal-version').textContent()) ?? '').trim();
  const coincidencia = /^Versión (\d+) · Vigente desde el /.exec(texto);
  expect(coincidencia, `${documento}: ${texto}`).not.toBeNull();
  return Number(coincidencia![1]);
}

async function enviarFormulario(page: Page, datos: DatosEnvio): Promise<string> {
  const form = page.locator('#contacto form');
  await form.locator('[name="nombre"]').fill(datos.nombre);
  await form.locator('[name="telefono"]').fill(datos.telefono);
  await form.locator('[name="servicio"]').selectOption({ value: datos.servicio });
  await form.locator('[name="mensaje"]').fill(datos.mensaje);
  if (datos.terminos !== false) {
    await form.locator('[name="terminos"]').check();
  }
  if (datos.datos !== false) {
    await form.locator('[name="datos"]').check();
  }
  if (datos.publicidad === true) {
    await form.locator('[name="publicidad"]').check();
  }
  await form.locator('[data-enviar]').click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  const radicado = (await page.locator('[data-radicado]').textContent())?.trim() ?? '';
  expect(radicado).toMatch(/^SW-\d{8}-\d{4}$/);
  return radicado;
}

function solicitudEnBase(radicado: string): Record<string, unknown> {
  const seguro = escaparSql(radicado);
  const resultado = sql(
    `SELECT JSON_OBJECT(
      'radicado', radicado,
      'tipo', tipo,
      'servicio', servicio,
      'nombre', nombre,
      'telefono', telefono,
      'mensaje', mensaje
    ) FROM solicitudes WHERE radicado = '${seguro}'`,
  );
  expect(resultado, `solicitud ${radicado} en la base`).not.toBe('');
  return JSON.parse(resultado) as Record<string, unknown>;
}

function consentimientoEnBase(radicado: string): Record<string, unknown> {
  const seguro = escaparSql(radicado);
  const resultado = sql(
    `SELECT JSON_OBJECT(
      'radicado', radicado,
      'pagina_url', pagina_url,
      'terminos_version', terminos_version,
      'terminos_huella', terminos_huella,
      'terminos_texto', terminos_texto,
      'datos_version', datos_version,
      'datos_huella', datos_huella,
      'datos_texto', datos_texto,
      'obligatorias_marcadas', obligatorias_marcadas,
      'publicidad', publicidad,
      'publicidad_texto', publicidad_texto
    ) FROM consentimientos WHERE radicado = '${seguro}'`,
  );
  expect(resultado, `consentimiento ${radicado} en la base`).not.toBe('');
  return JSON.parse(resultado) as Record<string, unknown>;
}

test('E1. Un envío correcto sin publicidad guarda la solicitud y el consentimiento con versiones, textos y pagina_url', async ({
  page,
}) => {
  const versionTerminos = await versionLegalEnPagina(page, 'terminos');
  const versionDatos = await versionLegalEnPagina(page, 'datos-personales');
  await page.goto('/');
  const datos: DatosEnvio = {
    nombre: 'Cliente Sin Publicidad',
    telefono: '+57 (310) 774-0572',
    servicio: PRIMER_SERVICIO,
    mensaje: 'Quiero una página para mi negocio.',
  };
  const radicado = await enviarFormulario(page, datos);

  expect(solicitudEnBase(radicado)).toEqual({
    radicado,
    tipo: 'cotizacion',
    servicio: PRIMER_SERVICIO,
    nombre: 'Cliente Sin Publicidad',
    telefono: '+573107740572',
    mensaje: 'Quiero una página para mi negocio.',
  });
  const consentimiento = consentimientoEnBase(radicado);
  expect(consentimiento).toMatchObject({
    radicado,
    pagina_url: `http://localhost:${PUERTO}/`,
    terminos_version: versionTerminos,
    terminos_texto: TEXTOS.terminos,
    datos_version: versionDatos,
    datos_texto: TEXTOS.datos,
    obligatorias_marcadas: 1,
    publicidad: 0,
    publicidad_texto: TEXTOS.publicidad,
  });
  expect(consentimiento.terminos_huella).toMatch(/^[0-9a-f]{64}$/);
  expect(consentimiento.datos_huella).toMatch(/^[0-9a-f]{64}$/);
});

test('E2. Un envío con publicidad deja publicidad = 1 en consentimientos', async ({ page }) => {
  await page.goto('/');
  const datos: DatosEnvio = {
    nombre: 'Cliente Con Publicidad',
    telefono: '320 364 8491',
    servicio: 'pqr',
    mensaje: 'Quiero recibir novedades del negocio.',
    publicidad: true,
  };
  const radicado = await enviarFormulario(page, datos);
  const consentimiento = consentimientoEnBase(radicado);
  expect(consentimiento.publicidad).toBe(1);
  expect(consentimiento.publicidad_texto).toBe(TEXTOS.publicidad);
  expect(consentimiento.obligatorias_marcadas).toBe(1);
  expect(solicitudEnBase(radicado).tipo).toBe('pqr');
  expect(solicitudEnBase(radicado).telefono).toBe('3203648491');
});

test('E3. Las huellas de terminos y datos-personales coinciden con el SHA-256 del .md publicado', async ({
  page,
  request,
}) => {
  await page.goto('/');
  const radicado = await enviarFormulario(page, {
    nombre: 'Cliente De Huellas',
    telefono: '310 774 0572',
    servicio: ULTIMO_SERVICIO,
    mensaje: 'Quiero revisar las huellas legales.',
  });
  expect(solicitudEnBase(radicado).servicio).toBe(ULTIMO_SERVICIO);
  const consentimiento = consentimientoEnBase(radicado);

  for (const documento of ['terminos', 'datos-personales'] as const) {
    const version = consentimiento[
      documento === 'terminos' ? 'terminos_version' : 'datos_version'
    ];
    const huellaBase = consentimiento[
      documento === 'terminos' ? 'terminos_huella' : 'datos_huella'
    ];
    expect(Number.isInteger(version)).toBe(true);
    const url = `/legal/${documento}/v${String(version)}.md`;
    const respuesta = await request.get(url);
    expect(respuesta.status(), url).toBe(200);
    const cuerpo = await respuesta.body();
    const texto = cuerpo.toString('utf8').replace(/\r\n/g, '\n');
    const huella = createHash('sha256').update(texto, 'utf8').digest('hex');
    expect(huella, `${url} frente a ${documento}_huella`).toBe(huellaBase);
  }
});

test('E4. Dos envíos seguidos dan radicados consecutivos', async ({ page }) => {
  await page.goto('/');
  const primero = await enviarFormulario(page, {
    nombre: 'Cliente Consecutivo Uno',
    telefono: '310 774 0572',
    servicio: PRIMER_SERVICIO,
    mensaje: 'Primer envío consecutivo.',
  });
  await page.getByRole('button', { name: 'Enviar otra solicitud' }).click();
  const segundo = await enviarFormulario(page, {
    nombre: 'Cliente Consecutivo Dos',
    telefono: '310 774 0572',
    servicio: PRIMER_SERVICIO,
    mensaje: 'Segundo envío consecutivo.',
  });

  const primeroPartes = /^SW-(\d{8})-(\d{4})$/.exec(primero);
  const segundoPartes = /^SW-(\d{8})-(\d{4})$/.exec(segundo);
  expect(primeroPartes).not.toBeNull();
  expect(segundoPartes).not.toBeNull();
  expect(segundoPartes![1]).toBe(primeroPartes![1]);
  expect(Number(segundoPartes![2])).toBe(Number(primeroPartes![2]) + 1);
});

test('E5. Un doble clic deja una sola fila nueva en solicitudes', async ({ page }) => {
  await page.goto('/');
  const solicitudesAntes = contar('solicitudes');
  const consentimientosAntes = contar('consentimientos');
  const form = page.locator('#contacto form');
  await form.locator('[name="nombre"]').fill('Cliente Doble Clic');
  await form.locator('[name="telefono"]').fill('310 774 0572');
  await form.locator('[name="servicio"]').selectOption({ value: ULTIMO_SERVICIO });
  await form.locator('[name="mensaje"]').fill('Un solo clic vale.');
  await form.locator('[name="terminos"]').check();
  await form.locator('[name="datos"]').check();
  await form.locator('[data-enviar]').dblclick();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  expect(contar('solicitudes')).toBe(solicitudesAntes + 1);
  expect(contar('consentimientos')).toBe(consentimientosAntes + 1);
});

test('E6. Un envío sin una casilla obligatoria no deja filas nuevas y muestra el error', async ({
  page,
}) => {
  for (const faltante of ['terminos', 'datos'] as const) {
    await page.goto('/');
    const solicitudesAntes = contar('solicitudes');
    const consentimientosAntes = contar('consentimientos');
    const form = page.locator('#contacto form');
    await form.locator('[name="nombre"]').fill('Cliente Sin Casilla');
    await form.locator('[name="telefono"]').fill('310 774 0572');
    await form.locator('[name="servicio"]').selectOption({ value: ULTIMO_SERVICIO });
    await form.locator('[name="mensaje"]').fill('Mensaje sin la casilla obligatoria.');
    await form.locator(`[name="${faltante}"]`).uncheck();
    for (const otra of ['terminos', 'datos'] as const) {
      if (otra !== faltante) {
        await form.locator(`[name="${otra}"]`).check();
      }
    }
    await form.locator('[data-enviar]').click();
    const mensaje =
      faltante === 'terminos'
        ? 'Marca la casilla de Términos y condiciones para continuar.'
        : 'Marca la casilla de tratamiento de datos para continuar.';
    await expect(form.locator(`[data-error="${faltante}"]`)).toHaveText(mensaje);
    await expect(form.locator(`[data-error="${faltante}"]`)).toBeVisible();
    expect(contar('solicitudes')).toBe(solicitudesAntes);
    expect(contar('consentimientos')).toBe(consentimientosAntes);
  }
});

test('E7. La página servida por Apache no da errores de consola, incluidas violaciones de CSP', async ({
  page,
}) => {
  const erroresConsola: string[] = [];
  const erroresPagina: string[] = [];
  page.on('console', (mensaje) => {
    if (mensaje.type() === 'error') {
      erroresConsola.push(mensaje.text());
    }
  });
  page.on('pageerror', (error) => {
    erroresPagina.push(error.message);
  });

  const respuesta = await page.goto('/');
  expect(respuesta?.status()).toBe(200);
  const csp = respuesta?.headers()['content-security-policy'] ?? '';
  expect(csp).toContain("default-src 'self'");
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  expect(erroresConsola).toEqual([]);
  expect(erroresPagina).toEqual([]);

  const radicado = await enviarFormulario(page, {
    nombre: 'Cliente Sin Errores',
    telefono: '310 774 0572',
    servicio: ULTIMO_SERVICIO,
    mensaje: 'Comprobando consola y CSP.',
  });
  expect(radicado).toMatch(/^SW-\d{8}-\d{4}$/);
  await page.waitForTimeout(300);
  expect(erroresConsola).toEqual([]);
  expect(erroresPagina).toEqual([]);
});
