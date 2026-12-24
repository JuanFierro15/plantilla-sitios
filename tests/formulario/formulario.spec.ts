import { test, expect, type Page, type Route } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';

// Escritos a mano: son los de tests/fixtures/formulario.json, el archivo con
// que playwright.config.ts compila el sitio de estas pruebas.
const TEXTOS = {
  terminos: 'Leí y acepto los Términos y condiciones',
  datos:
    'Autorizo el tratamiento de mis datos según la Política de tratamiento de datos personales y privacidad',
  publicidad: 'Quiero recibir novedades y promociones por WhatsApp',
} as const;

const MSG = {
  nombre: 'El nombre debe tener entre 2 y 120 caracteres.',
  telefono: 'Escribe un teléfono válido, por ejemplo 300 000 0000.',
  servicio: 'Elige un servicio.',
  maximo: 'El mensaje no puede pasar de 2000 caracteres.',
  minimo: 'Cuéntanos más: el mensaje debe tener al menos 10 caracteres.',
  terminos: 'Marca la casilla de Términos y condiciones para continuar.',
  datos: 'Marca la casilla de tratamiento de datos para continuar.',
  demo:
    'Esta es una página de demostración: el formulario todavía no envía datos. Escríbenos por WhatsApp.',
  recarga:
    'Actualizamos los documentos legales. Recarga la página para leer la versión vigente y vuelve a enviar.',
  limite:
    'Ya recibimos varias solicitudes desde tu conexión. Intenta de nuevo en una hora o escríbenos por WhatsApp.',
  conexion:
    'No pudimos enviar tu solicitud. Revisa tu conexión e intenta de nuevo; lo que escribiste sigue aquí.',
  general:
    'Tuvimos un problema al recibir tu solicitud. Intenta de nuevo en unos minutos o escríbenos por WhatsApp; lo que escribiste sigue aquí.',
} as const;

const RADICADO = 'SW-20261220-0042';
const FECHA = '2026-12-20T10:05:00-05:00';

interface Peticion {
  metodo: string;
  url: string;
  tipo: string;
  cuerpo: Record<string, unknown> | null;
}

type Atender = (
  route: Route,
  peticion: Peticion,
  numero: number,
) => Promise<void> | void;

function responderJson(status: number, cuerpo: unknown): Atender {
  return (route) =>
    route.fulfill({
      status,
      contentType: 'application/json; charset=utf-8',
      body: JSON.stringify(cuerpo),
    });
}

async function interceptar(page: Page, atender: Atender): Promise<Peticion[]> {
  const peticiones: Peticion[] = [];
  await page.route('**/api/solicitud.php', async (route) => {
    const request = route.request();
    let cuerpo: Record<string, unknown> | null = null;
    try {
      cuerpo = request.postDataJSON() as Record<string, unknown>;
    } catch {
      cuerpo = null;
    }
    const peticion: Peticion = {
      metodo: request.method(),
      url: request.url(),
      tipo: request.headers()['content-type'] ?? '',
      cuerpo,
    };
    peticiones.push(peticion);
    await atender(route, peticion, peticiones.length);
  });
  return peticiones;
}

async function abrir(page: Page, ruta = '/'): Promise<void> {
  await page.goto(ruta);
  await expect(page.locator('#contacto form')).toHaveCount(1);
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

interface DatosFormulario {
  nombre?: string;
  telefono?: string;
  servicio?: string;
  mensaje?: string;
  terminos?: boolean;
  datos?: boolean;
  publicidad?: boolean;
}

async function llenar(page: Page, datos: DatosFormulario = {}): Promise<void> {
  const form = page.locator('#contacto form');
  await form.locator('[name="nombre"]').fill(datos.nombre ?? 'Ana María Pérez');
  await form.locator('[name="telefono"]').fill(datos.telefono ?? '310 774 0572');
  await form.locator('[name="servicio"]').selectOption(datos.servicio ?? 'servicio-principal');
  await form.locator('[name="mensaje"]').fill(
    datos.mensaje ?? 'Quiero una página para mi negocio.',
  );
  if (datos.terminos !== false) {
    await form.locator('[name="terminos"]').check();
  }
  if (datos.datos !== false) {
    await form.locator('[name="datos"]').check();
  }
  if (datos.publicidad === true) {
    await form.locator('[name="publicidad"]').check();
  }
}

function botonEnviar(page: Page) {
  return page.locator('#contacto form [data-enviar]');
}

async function comprobarConservado(page: Page, datos: DatosFormulario): Promise<void> {
  const form = page.locator('#contacto form');
  await expect(form.locator('[name="nombre"]')).toHaveValue(datos.nombre ?? '');
  await expect(form.locator('[name="telefono"]')).toHaveValue(datos.telefono ?? '');
  await expect(form.locator('[name="servicio"]')).toHaveValue(datos.servicio ?? '');
  await expect(form.locator('[name="mensaje"]')).toHaveValue(datos.mensaje ?? '');
  for (const casilla of ['terminos', 'datos', 'publicidad'] as const) {
    const control = form.locator(`[name="${casilla}"]`);
    const esperado =
      casilla === 'publicidad' ? datos.publicidad === true : datos[casilla] !== false;
    if (esperado) {
      await expect(control).toBeChecked();
    } else {
      await expect(control).not.toBeChecked();
    }
  }
}

async function esperarRespuestaApi(page: Page): Promise<void> {
  await page.waitForResponse((respuesta) =>
    respuesta.url().includes('/api/solicitud.php'),
  );
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('F1. El formulario tiene los campos, etiquetas, opciones y las tres casillas en orden y sin marcar', async ({
  page,
}) => {
  await abrir(page);
  const contenedor = page.locator('#contacto div[data-seccion="formulario"]');
  await expect(contenedor.locator('form')).toHaveCount(1);
  const form = contenedor.locator('form');

  await expect(form).toHaveAttribute('data-modo', 'envio');
  await expect(form.locator('label[for="form-nombre"]')).toHaveText('Nombre');
  await expect(form.locator('label[for="form-telefono"]')).toHaveText('WhatsApp o teléfono');
  await expect(form.locator('label[for="form-servicio"]')).toHaveText('¿Qué te interesa?');
  await expect(form.locator('label[for="form-mensaje"]')).toHaveText('Mensaje (opcional)');

  const nombre = form.locator('[name="nombre"]');
  await expect(nombre).toHaveAttribute('autocomplete', 'name');
  await expect(nombre).not.toHaveAttribute('maxlength', /\d+/);
  const telefono = form.locator('[name="telefono"]');
  await expect(telefono).toHaveAttribute('autocomplete', 'tel');
  await expect(telefono).toHaveAttribute('inputmode', 'tel');
  await expect(form.locator('[name="mensaje"]')).not.toHaveAttribute('maxlength', /\d+/);

  const select = form.locator('select[name="servicio"]');
  const primera = select.locator(':scope > option');
  await expect(primera).toHaveCount(1);
  await expect(primera).toHaveAttribute('value', '');
  await expect(primera).toHaveText('Elige una opción');

  const grupos = await select.locator('optgroup').evaluateAll((elementos) =>
    elementos.map((grupo) => ({
      etiqueta: grupo.getAttribute('label'),
      opciones: [...grupo.querySelectorAll('option')].map((opcion) => ({
        valor: opcion.value,
        texto: opcion.textContent?.trim(),
      })),
    })),
  );
  expect(grupos).toEqual([
    {
      etiqueta: 'Servicios',
      opciones: [
        { valor: 'servicio-principal', texto: 'Servicio principal' },
        { valor: 'otro-servicio', texto: 'Otro servicio' },
        { valor: 'asesoria', texto: 'Aún no sé, quiero asesoría' },
      ],
    },
    {
      etiqueta: 'Otras solicitudes',
      opciones: [
        { valor: 'pqr', texto: 'Petición, queja o reclamo' },
        { valor: 'datos-personales', texto: 'Mis datos personales' },
      ],
    },
  ]);

  const casillas = await form
    .locator('input[type="checkbox"]')
    .evaluateAll((elementos) => elementos.map((elemento) => elemento.getAttribute('name')));
  expect(casillas).toEqual(['terminos', 'datos', 'publicidad']);
  for (const nombreCasilla of casillas as Array<'terminos' | 'datos' | 'publicidad'>) {
    const casilla = form.locator(`input[name="${nombreCasilla}"]`);
    await expect(casilla).not.toBeChecked();
    await expect(form.locator(`label[for="${await casilla.getAttribute('id')}"]`)).toHaveText(
      TEXTOS[nombreCasilla],
    );
  }
});

test('F2. Cada casilla tiene su texto exacto, su enlace propio y el aviso de privacidad sale del contenido', async ({
  page,
}) => {
  await abrir(page);
  const form = page.locator('#contacto form');
  for (const casilla of ['terminos', 'datos', 'publicidad'] as const) {
    await expect(
      form.locator(`label[for="form-${casilla}"]`),
    ).toHaveText(TEXTOS[casilla]);
  }

  const enlacesCasillas = form.locator('.formulario__casilla-texto a');
  await expect(enlacesCasillas).toHaveCount(3);
  const hrefs = await enlacesCasillas.evaluateAll((elementos) =>
    elementos.map((elemento) => elemento.getAttribute('href')),
  );
  expect(hrefs).toEqual([
    '/legal/terminos/',
    '/legal/datos-personales/',
    '/legal/datos-personales/',
  ]);
  for (let indice = 0; indice < 3; indice += 1) {
    const enlace = enlacesCasillas.nth(indice);
    await expect(enlace).toHaveAttribute('target', '_blank');
    await expect(enlace).toHaveAttribute('rel', 'noopener');
    await expect(enlace).toContainText('abre en una pestaña nueva');
  }

  const aviso = page.locator('#contacto .formulario__aviso');
  await expect(aviso).toBeVisible();
  await expect(aviso.locator('h3')).toHaveText('Aviso de privacidad');
  await expect(aviso).toContainText('es el responsable de los datos que escribes aquí');
  await expect(aviso).toContainText('Superintendencia de Industria y Comercio');
  const enlacesAviso = aviso.locator('a');
  await expect(enlacesAviso).toHaveCount(1);
  await expect(enlacesAviso).toHaveAttribute('href', '/legal/datos-personales');
  await expect(enlacesAviso).toHaveAttribute('target', '_blank');
  await expect(enlacesAviso).toHaveAttribute('rel', 'noopener');

  const todos = page.locator('#contacto .formulario a');
  await expect(todos).toHaveCount(4);
  for (let indice = 0; indice < 4; indice += 1) {
    await expect(todos.nth(indice)).toHaveAttribute('target', '_blank');
    await expect(todos.nth(indice)).toHaveAttribute('rel', 'noopener');
  }

  const orden = await page.evaluate(() => {
    const formulario = document.querySelector('#contacto form');
    const avisoPrivacidad = document.querySelector('#contacto .formulario__aviso');
    return (
      formulario !== null &&
      avisoPrivacidad !== null &&
      (formulario.compareDocumentPosition(avisoPrivacidad) &
        Node.DOCUMENT_POSITION_FOLLOWING) !==
        0
    );
  });
  expect(orden, 'el aviso de privacidad va debajo del formulario').toBe(true);
});

test('F3. Abrir los enlaces en otra pestaña carga el documento y conserva lo escrito y las casillas', async ({
  page,
  context,
}) => {
  await abrir(page);
  const datos: DatosFormulario = {
    nombre: 'Texto que sigue en la página',
    telefono: '+57 (310) 774-0572',
    servicio: 'otro-servicio',
    mensaje: 'Mensaje que no se debe perder al abrir otra pestaña.',
    publicidad: true,
  };
  await llenar(page, datos);

  const enlaces = [
    {
      locator: page.locator('#contacto form a[href="/legal/terminos/"]'),
      titulo: 'Términos y condiciones',
      ruta: '/legal/terminos/',
    },
    {
      locator: page.locator('#contacto .formulario__casilla-texto a').nth(1),
      titulo: 'Política de tratamiento de datos personales y privacidad',
      ruta: '/legal/datos-personales/',
    },
    {
      locator: page.locator('#contacto .formulario__casilla-texto a').nth(2),
      titulo: 'Política de tratamiento de datos personales y privacidad',
      ruta: '/legal/datos-personales/',
    },
    {
      locator: page.locator('#contacto .formulario__aviso a'),
      titulo: 'Política de tratamiento de datos personales y privacidad',
      ruta: '/legal/datos-personales',
    },
  ];

  for (const enlace of enlaces) {
    const [nueva] = await Promise.all([
      context.waitForEvent('page'),
      enlace.locator.click(),
    ]);
    await nueva.waitForLoadState('load');
    expect(nueva.url()).toContain(enlace.ruta);
    await expect(nueva.locator('h1')).toHaveText(enlace.titulo);
    await nueva.close();
    await comprobarConservado(page, datos);
  }
});

test('F4. El mensaje pasa de opcional a obligatorio con pqr y datos-personales', async ({
  page,
}) => {
  await abrir(page);
  const form = page.locator('#contacto form');
  const etiqueta = form.locator('label[for="form-mensaje"]');
  const opcional = form.locator('[data-opcional]');
  const mensaje = form.locator('[name="mensaje"]');
  await expect(etiqueta).toHaveText('Mensaje (opcional)', { useInnerText: true });
  await expect(opcional).toBeVisible();
  await expect(mensaje).not.toHaveAttribute('aria-required', 'true');

  await form.locator('[name="servicio"]').selectOption('pqr');
  await expect(etiqueta).toHaveText('Mensaje', { useInnerText: true });
  await expect(opcional).toBeHidden();
  await expect(mensaje).toHaveAttribute('aria-required', 'true');

  await form.locator('[name="servicio"]').selectOption('servicio-principal');
  await expect(etiqueta).toHaveText('Mensaje (opcional)', { useInnerText: true });
  await expect(opcional).toBeVisible();
  await expect(mensaje).not.toHaveAttribute('aria-required', 'true');

  await form.locator('[name="servicio"]').selectOption('datos-personales');
  await expect(etiqueta).toHaveText('Mensaje', { useInnerText: true });
  await expect(opcional).toBeHidden();
  await expect(mensaje).toHaveAttribute('aria-required', 'true');

  await form.locator('[name="servicio"]').selectOption('servicio-principal');
  await expect(etiqueta).toHaveText('Mensaje (opcional)', { useInnerText: true });
  await expect(opcional).toBeVisible();
  await expect(mensaje).not.toHaveAttribute('aria-required', 'true');
});

test('F5. El nombre valida los límites exactos de 1, 2, 120 y 121 caracteres y 120 emojis', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const peticiones = await interceptar(page, responderJson(500, { error: 'interno' }));

  for (const valor of ['', 'a', '  a  ', 'a'.repeat(121)]) {
    await abrir(page);
    await llenar(page, { nombre: valor });
    const antes = peticiones.length;
    await botonEnviar(page).click();
    const error = page.locator('#contacto form [data-error="nombre"]');
    await expect(error).toBeVisible();
    await expect(error).toHaveText(MSG.nombre);
    const control = page.locator('#contacto form [name="nombre"]');
    await expect(control).toHaveAttribute('aria-invalid', 'true');
    await expect(control).toHaveAttribute(
      'aria-describedby',
      (await error.getAttribute('id')) ?? '',
    );
    await expect(control).toBeFocused();
    expect(peticiones.length, `no debe enviar con nombre ${JSON.stringify(valor)}`).toBe(
      antes,
    );
  }

  for (const valor of ['ab', 'a'.repeat(120), '😀'.repeat(120)]) {
    await abrir(page);
    await llenar(page, { nombre: valor });
    const antes = peticiones.length;
    await Promise.all([esperarRespuestaApi(page), botonEnviar(page).click()]);
    expect(peticiones.length, `debe enviar con nombre de ${[...valor].length}`).toBe(
      antes + 1,
    );
  }
});

test('F6. El teléfono valida los límites exactos, el signo + y los separadores', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const peticiones = await interceptar(page, responderJson(500, { error: 'interno' }));

  for (const valor of ['', '123456', '1234567890123456', 'abc1234567']) {
    await abrir(page);
    await llenar(page, { telefono: valor });
    const antes = peticiones.length;
    await botonEnviar(page).click();
    const error = page.locator('#contacto form [data-error="telefono"]');
    await expect(error).toBeVisible();
    await expect(error).toHaveText(MSG.telefono);
    const control = page.locator('#contacto form [name="telefono"]');
    await expect(control).toHaveAttribute('aria-invalid', 'true');
    await expect(control).toHaveAttribute(
      'aria-describedby',
      (await error.getAttribute('id')) ?? '',
    );
    await expect(control).toBeFocused();
    expect(peticiones.length, `no debe enviar con teléfono ${JSON.stringify(valor)}`).toBe(
      antes,
    );
  }

  for (const valor of [
    '1234567',
    '123456789012345',
    '+57 (310) 774-0572',
    '310 774 0572',
    '310-774-0572',
    '310.774.0572',
  ]) {
    await abrir(page);
    await llenar(page, { telefono: valor });
    const antes = peticiones.length;
    await Promise.all([esperarRespuestaApi(page), botonEnviar(page).click()]);
    expect(peticiones.length, `debe enviar con teléfono ${valor}`).toBe(antes + 1);
  }
});

test('F7. El servicio y el mensaje del cliente muestran sus mensajes exactos en los límites', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const peticiones = await interceptar(page, responderJson(500, { error: 'interno' }));

  await abrir(page);
  await llenar(page, { servicio: '' });
  await botonEnviar(page).click();
  const errorServicio = page.locator('#contacto form [data-error="servicio"]');
  await expect(errorServicio).toBeVisible();
  await expect(errorServicio).toHaveText(MSG.servicio);
  const servicio = page.locator('#contacto form [name="servicio"]');
  await expect(servicio).toHaveAttribute('aria-invalid', 'true');
  await expect(servicio).toHaveAttribute(
    'aria-describedby',
    (await errorServicio.getAttribute('id')) ?? '',
  );
  await expect(servicio).toBeFocused();
  expect(peticiones.length).toBe(0);

  const casosInvalidos: Array<{ servicio: string; mensaje: string; esperado: string }> = [
    { servicio: 'servicio-principal', mensaje: 'a'.repeat(2001), esperado: MSG.maximo },
    { servicio: 'pqr', mensaje: 'a'.repeat(9), esperado: MSG.minimo },
    { servicio: 'pqr', mensaje: '   123456789   ', esperado: MSG.minimo },
    { servicio: 'datos-personales', mensaje: 'a'.repeat(9), esperado: MSG.minimo },
    { servicio: 'pqr', mensaje: 'a'.repeat(2001), esperado: MSG.maximo },
  ];
  for (const caso of casosInvalidos) {
    await abrir(page);
    await llenar(page, caso);
    const antes = peticiones.length;
    await botonEnviar(page).click();
    const error = page.locator('#contacto form [data-error="mensaje"]');
    await expect(error).toBeVisible();
    await expect(error).toHaveText(caso.esperado);
    const control = page.locator('#contacto form [name="mensaje"]');
    await expect(control).toHaveAttribute('aria-invalid', 'true');
    await expect(control).toHaveAttribute(
      'aria-describedby',
      (await error.getAttribute('id')) ?? '',
    );
    await expect(control).toBeFocused();
    expect(peticiones.length, `${caso.servicio} con ${caso.mensaje.length} caracteres`).toBe(
      antes,
    );
  }

  const casosValidos: Array<{ servicio: string; mensaje: string }> = [
    { servicio: 'servicio-principal', mensaje: '' },
    { servicio: 'servicio-principal', mensaje: 'a'.repeat(2000) },
    { servicio: 'pqr', mensaje: 'a'.repeat(10) },
    { servicio: 'datos-personales', mensaje: 'a'.repeat(10) },
  ];
  for (const caso of casosValidos) {
    await abrir(page);
    await llenar(page, caso);
    const antes = peticiones.length;
    await Promise.all([esperarRespuestaApi(page), botonEnviar(page).click()]);
    expect(peticiones.length, `${caso.servicio} con ${caso.mensaje.length} caracteres`).toBe(
      antes + 1,
    );
  }
});

test('F8. Las casillas obligatorias faltantes muestran su mensaje, sin enviar ni marcar casillas, y el botón sigue habilitado', async ({
  page,
}) => {
  const peticiones = await interceptar(page, responderJson(500, { error: 'interno' }));
  const form = page.locator('#contacto form');
  const boton = botonEnviar(page);

  const casos = [
    {
      terminos: false,
      datos: true,
      mensajes: { terminos: MSG.terminos, datos: null },
      foco: 'terminos',
    },
    {
      terminos: true,
      datos: false,
      mensajes: { terminos: null, datos: MSG.datos },
      foco: 'datos',
    },
    {
      terminos: false,
      datos: false,
      mensajes: { terminos: MSG.terminos, datos: MSG.datos },
      foco: 'terminos',
    },
  ];

  for (const caso of casos) {
    await abrir(page);
    await expect(boton).toBeEnabled();
    await llenar(page, { terminos: caso.terminos, datos: caso.datos });
    await expect(form.locator('[name="terminos"]')).toBeChecked({
      checked: caso.terminos,
    });
    await expect(form.locator('[name="datos"]')).toBeChecked({ checked: caso.datos });
    await boton.click();
    await expect(boton).toBeEnabled();
    for (const campo of ['terminos', 'datos'] as const) {
      const error = form.locator(`[data-error="${campo}"]`);
      const esperado = caso.mensajes[campo];
      if (esperado !== null) {
        await expect(error).toBeVisible();
        await expect(error).toHaveText(esperado);
        const control = form.locator(`[name="${campo}"]`);
        await expect(control).toHaveAttribute('aria-invalid', 'true');
        await expect(control).toHaveAttribute(
          'aria-describedby',
          (await error.getAttribute('id')) ?? '',
        );
      } else {
        await expect(error).toBeHidden();
        await expect(form.locator(`[name="${campo}"]`)).not.toHaveAttribute(
          'aria-invalid',
          'true',
        );
      }
    }
    await expect(form.locator(`[name="${caso.foco}"]`)).toBeFocused();
    await expect(form.locator('[name="terminos"]')).toBeChecked({
      checked: caso.terminos,
    });
    await expect(form.locator('[name="datos"]')).toBeChecked({ checked: caso.datos });
    await expect(form.locator('[name="publicidad"]')).not.toBeChecked();
    expect(peticiones.length).toBe(0);
  }

  await abrir(page);
  await llenar(page, { terminos: false, datos: true });
  await boton.click();
  await expect(form.locator('[data-error="terminos"]')).toBeVisible();
  await expect(form.locator('[name="publicidad"]')).not.toBeChecked();
  await form.locator('[name="terminos"]').check();
  const antes = peticiones.length;
  await Promise.all([esperarRespuestaApi(page), boton.click()]);
  expect(peticiones.length).toBe(antes + 1);
  await expect(form.locator('[name="publicidad"]')).not.toBeChecked();
  await expect(form.locator('[name="terminos"]')).toBeChecked();
  await expect(form.locator('[name="datos"]')).toBeChecked();
});

test('F9. El envío manda el JSON exacto con publicidad en false y pagina sin query ni hash', async ({
  page,
}) => {
  const peticiones = await interceptar(page, responderJson(201, { radicado: RADICADO, fecha: FECHA }));
  const versionTerminos = await versionLegalEnPagina(page, 'terminos');
  const versionDatos = await versionLegalEnPagina(page, 'datos-personales');
  await abrir(page, '/?utm=origen#contacto');
  const datos: DatosFormulario = {
    nombre: '  Ana María  ',
    telefono: '+57 (310) 774-0572',
    servicio: 'otro-servicio',
    mensaje: '  Hola, quiero información.  ',
    publicidad: false,
  };
  await llenar(page, datos);
  await botonEnviar(page).click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();

  expect(peticiones).toHaveLength(1);
  const peticion = peticiones[0];
  expect(peticion.metodo).toBe('POST');
  expect(new URL(peticion.url).pathname).toBe('/api/solicitud.php');
  expect(peticion.tipo.toLowerCase()).toContain('application/json');
  expect(peticion.cuerpo).not.toBeNull();
  const cuerpo = peticion.cuerpo!;
  expect(Object.keys(cuerpo).sort()).toEqual([
    'casillas',
    'documentos',
    'mensaje',
    'nombre',
    'pagina',
    'servicio',
    'sitio_web',
    'telefono',
    'textos',
  ]);
  expect(cuerpo).toEqual({
    nombre: '  Ana María  ',
    telefono: '+57 (310) 774-0572',
    servicio: 'otro-servicio',
    mensaje: '  Hola, quiero información.  ',
    casillas: { terminos: true, datos: true, publicidad: false },
    documentos: { terminos: versionTerminos, 'datos-personales': versionDatos },
    textos: {
      terminos: TEXTOS.terminos,
      datos: TEXTOS.datos,
      publicidad: TEXTOS.publicidad,
    },
    pagina: 'http://localhost:4321/',
    sitio_web: '',
  });
  const documentos = cuerpo.documentos as Record<string, unknown>;
  expect(Number.isInteger(documentos.terminos)).toBe(true);
  expect(Number.isInteger(documentos['datos-personales'])).toBe(true);
  const casillas = cuerpo.casillas as Record<string, unknown>;
  for (const valor of Object.values(casillas)) {
    expect(typeof valor).toBe('boolean');
  }
});

test('F10. El envío manda publicidad true cuando se marca la casilla opcional', async ({
  page,
}) => {
  const peticiones = await interceptar(page, responderJson(201, { radicado: RADICADO, fecha: FECHA }));
  await abrir(page);
  await llenar(page, { publicidad: true });
  await botonEnviar(page).click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  expect(peticiones).toHaveLength(1);
  expect(peticiones[0].cuerpo?.casillas).toEqual({
    terminos: true,
    datos: true,
    publicidad: true,
  });
});

test('F11. Doble clic con respuesta lenta manda una sola petición y muestra Enviando… con aria-busy', async ({
  page,
}) => {
  const peticiones = await interceptar(page, async (route) => {
    await new Promise((resolver) => setTimeout(resolver, 500));
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ radicado: RADICADO, fecha: FECHA }),
    });
  });
  await abrir(page);
  await llenar(page);
  await botonEnviar(page).dblclick();
  await expect(botonEnviar(page)).toHaveAttribute('aria-busy', 'true');
  await expect(botonEnviar(page)).toContainText('Enviando…');
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  expect(peticiones).toHaveLength(1);
});

test('F12. Doble Enter con respuesta lenta manda una sola petición', async ({ page }) => {
  const peticiones = await interceptar(page, async (route) => {
    await new Promise((resolver) => setTimeout(resolver, 500));
    await route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ radicado: RADICADO, fecha: FECHA }),
    });
  });
  await abrir(page);
  await llenar(page);
  await botonEnviar(page).focus();
  await page.keyboard.press('Enter');
  await expect(botonEnviar(page)).toHaveAttribute('aria-busy', 'true');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  expect(peticiones).toHaveLength(1);
});

test('F13. Un 201 completo muestra la confirmación, el radicado, la fecha y el foco en el encabezado; uno incompleto da error general', async ({
  page,
}) => {
  let cuerpoRespuesta: unknown = { radicado: RADICADO, fecha: FECHA };
  await interceptar(page, (route) =>
    route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(cuerpoRespuesta),
    }),
  );
  await abrir(page);
  await llenar(page);
  await botonEnviar(page).click();
  const encabezado = page.getByRole('heading', { name: 'Recibimos tu solicitud' });
  await expect(encabezado).toBeVisible();
  await expect(encabezado).toBeFocused();
  await expect(page.locator('#contacto form')).toBeHidden();
  await expect(page.locator('[data-radicado]')).toHaveText(RADICADO);
  await expect(page.getByText(RADICADO, { exact: true })).toHaveCount(1);
  await expect(page.locator('[data-fecha]')).toHaveText('20 de diciembre de 2026, 10:05');
  await expect(page.getByRole('button', { name: 'Copiar radicado' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Enviar otra solicitud' })).toBeVisible();

  cuerpoRespuesta = { radicado: RADICADO };
  await abrir(page);
  await llenar(page);
  await botonEnviar(page).click();
  await expect(page.locator('#contacto [role="alert"]')).toHaveText(MSG.general);
  await expect(page.locator('#contacto form')).toBeVisible();
  await expect(encabezado).toBeHidden();
});

test('F14. La fecha de la respuesta se muestra en hora de Colombia para el primero de enero a medianoche', async ({
  page,
}) => {
  await interceptar(
    page,
    responderJson(201, { radicado: 'SW-20260101-0001', fecha: '2026-01-01T00:00:00-05:00' }),
  );
  await abrir(page);
  await llenar(page);
  await botonEnviar(page).click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  await expect(page.locator('[data-fecha]')).toHaveText('1 de enero de 2026, 00:00');
});

test('F15. Copiar radicado usa el portapapeles y, si falla, selecciona el radicado y pide Ctrl+C', async ({
  page,
  context,
}) => {
  await interceptar(page, responderJson(201, { radicado: RADICADO, fecha: FECHA }));
  await abrir(page);
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: new URL(page.url()).origin,
  });
  await llenar(page);
  await botonEnviar(page).click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();

  const copiar = page.getByRole('button', { name: 'Copiar radicado' });
  const estado = page.locator('[data-estado-copia]');
  await copiar.click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(RADICADO);
  await expect(estado).toHaveText('Radicado copiado.');

  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: () => Promise.reject(new Error('sin permiso')),
      },
    });
  });
  await copiar.click();
  await expect(estado).toHaveText('Cópialo con Ctrl+C');
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe(RADICADO);

  await page.evaluate(() => {
    (document.querySelector('[data-estado-copia]') as HTMLElement).textContent = '';
    window.getSelection()?.removeAllRanges();
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    });
  });
  await copiar.click();
  await expect(estado).toHaveText('Cópialo con Ctrl+C');
  expect(await page.evaluate(() => window.getSelection()?.toString() ?? '')).toBe(RADICADO);
});

test('F16. Enviar otra solicitud limpia el formulario y un segundo envío muestra su propio radicado', async ({
  page,
}) => {
  const radicadoUno = 'SW-20261220-0051';
  const radicadoDos = 'SW-20261220-0052';
  const peticiones = await interceptar(page, (route, _peticion, numero) =>
    route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({
        radicado: numero === 1 ? radicadoUno : radicadoDos,
        fecha: FECHA,
      }),
    }),
  );
  await abrir(page);
  await llenar(page, { nombre: 'Primera Persona', servicio: 'servicio-principal', publicidad: true });
  await botonEnviar(page).click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  await expect(page.locator('[data-radicado]')).toHaveText(radicadoUno);

  await page.getByRole('button', { name: 'Enviar otra solicitud' }).click();
  const form = page.locator('#contacto form');
  await expect(form).toBeVisible();
  await expect(page.locator('[data-confirmacion]')).toBeHidden();
  for (const campo of ['nombre', 'telefono', 'mensaje'] as const) {
    await expect(form.locator(`[name="${campo}"]`)).toHaveValue('');
  }
  await expect(form.locator('[name="servicio"]')).toHaveValue('');
  for (const casilla of ['terminos', 'datos', 'publicidad'] as const) {
    await expect(form.locator(`[name="${casilla}"]`)).not.toBeChecked();
  }
  await expect(form.locator('label[for="form-mensaje"]')).toHaveText('Mensaje (opcional)');

  await llenar(page, { nombre: 'Segunda Persona', servicio: 'otro-servicio', mensaje: 'Otro mensaje.' });
  await botonEnviar(page).click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  await expect(page.locator('[data-radicado]')).toHaveText(radicadoDos);
  await expect(page.getByText(radicadoUno, { exact: true })).toHaveCount(0);
  await expect(page.getByText(radicadoDos, { exact: true })).toHaveCount(1);
  expect(peticiones).toHaveLength(2);
  expect(peticiones[1].cuerpo?.nombre).toBe('Segunda Persona');
  expect(peticiones[1].cuerpo?.servicio).toBe('otro-servicio');
});

test('F17. Un 422 con campos muestra cada mensaje del servidor junto a su campo y conserva lo escrito', async ({
  page,
}) => {
  const mensajes = {
    nombre: 'Mensaje del servidor para el nombre.',
    telefono: 'Mensaje del servidor para el teléfono.',
    servicio: 'Elige un servicio válido.',
    mensaje: 'Mensaje del servidor para el mensaje.',
    'casillas.terminos': 'Falta aceptar los términos según el servidor.',
    'casillas.datos': 'Falta autorizar los datos según el servidor.',
  };
  const peticiones = await interceptar(
    page,
    responderJson(422, { error: 'validacion', campos: mensajes }),
  );
  await abrir(page);
  const datos: DatosFormulario = {
    nombre: 'Persona con error de servidor',
    telefono: '+57 (310) 774-0572',
    servicio: 'otro-servicio',
    mensaje: 'Un mensaje que se conserva.',
    publicidad: true,
  };
  await llenar(page, datos);
  await botonEnviar(page).click();
  await expect(page.locator('#contacto [role="alert"]')).toHaveText('');

  const pares: Array<{ campo: 'nombre' | 'telefono' | 'servicio' | 'mensaje' | 'terminos' | 'datos'; clave: keyof typeof mensajes }> = [
    { campo: 'nombre', clave: 'nombre' },
    { campo: 'telefono', clave: 'telefono' },
    { campo: 'servicio', clave: 'servicio' },
    { campo: 'mensaje', clave: 'mensaje' },
    { campo: 'terminos', clave: 'casillas.terminos' },
    { campo: 'datos', clave: 'casillas.datos' },
  ];
  const form = page.locator('#contacto form');
  for (const par of pares) {
    const error = form.locator(`[data-error="${par.campo}"]`);
    await expect(error).toBeVisible();
    await expect(error).toHaveText(mensajes[par.clave]);
    const control = form.locator(`[name="${par.campo}"]`);
    await expect(control).toHaveAttribute('aria-invalid', 'true');
    await expect(control).toHaveAttribute(
      'aria-describedby',
      (await error.getAttribute('id')) ?? '',
    );
  }
  await expect(form.locator('[name="nombre"]')).toBeFocused();
  await comprobarConservado(page, datos);
  expect(peticiones).toHaveLength(1);
});

test('F18. Un 422 con documentos o textos muestra el mensaje de recargar documentos', async ({
  page,
}) => {
  let campos: Record<string, string> = {
    'documentos.terminos': 'Recarga la página: el documento cambió.',
  };
  const peticiones = await interceptar(page, (route) =>
    route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'validacion', campos }),
    }),
  );
  const datos: DatosFormulario = {
    nombre: 'Persona con documentos viejos',
    telefono: '310 774 0572',
    servicio: 'servicio-principal',
    mensaje: 'Mensaje conservado.',
  };

  const casos: Array<Record<string, string>> = [
    { 'documentos.terminos': 'Recarga la página: el documento cambió.' },
    { 'textos.datos': 'Recarga la página: el documento cambió.' },
  ];
  for (const caso of casos) {
    campos = caso;
    await abrir(page);
    await llenar(page, datos);
    const antes = peticiones.length;
    await botonEnviar(page).click();
    const alerta = page.locator('#contacto [role="alert"]');
    await expect(alerta).toHaveText(MSG.recarga);
    await comprobarConservado(page, datos);
    expect(peticiones.length).toBe(antes + 1);
  }
});

test('F19. Un 422 rechazado y otros campos no mapeados muestran el mensaje de error general', async ({
  page,
}) => {
  const respuestas: unknown[] = [
    { error: 'rechazado' },
    { error: 'validacion', campos: { pagina: 'La dirección de la página no es válida.' } },
    {
      error: 'validacion',
      campos: { 'casillas.publicidad': 'Indica si quieres recibir novedades y promociones por WhatsApp.' },
    },
    { error: 'validacion', campos: { otro: 'Campo no permitido' } },
    { error: 'validacion', campos: {} },
  ];
  let cuerpo: unknown = respuestas[0];
  await interceptar(page, (route) =>
    route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify(cuerpo),
    }),
  );
  const datos: DatosFormulario = {
    nombre: 'Persona con rechazo',
    telefono: '310 774 0572',
    servicio: 'otro-servicio',
    mensaje: 'Mensaje conservado en el rechazo.',
  };
  for (const respuesta of respuestas) {
    cuerpo = respuesta;
    await abrir(page);
    await llenar(page, datos);
    await botonEnviar(page).click();
    await expect(page.locator('#contacto [role="alert"]')).toHaveText(MSG.general);
    await comprobarConservado(page, datos);
  }
});

test('F20. Los estados 400, 403, 413, 415 y 500 muestran el mensaje general en la región alert sobre el botón', async ({
  page,
}) => {
  test.setTimeout(120_000);
  let estado = 500;
  await interceptar(page, (route) =>
    route.fulfill({
      status: estado,
      contentType: 'application/json',
      body: JSON.stringify({ error: 'prueba' }),
    }),
  );
  const datos: DatosFormulario = {
    nombre: 'Persona con error del servidor',
    telefono: '+57 (310) 774-0572',
    servicio: 'otro-servicio',
    mensaje: 'Mensaje conservado tras el error.',
    publicidad: true,
  };

  for (const codigo of [400, 403, 413, 415, 500]) {
    estado = codigo;
    await abrir(page);
    await llenar(page, datos);
    await botonEnviar(page).click();
    const alerta = page.locator('#contacto [role="alert"]');
    await expect(alerta).toHaveText(MSG.general);
    await expect(alerta).toHaveAttribute('role', 'alert');
    const orden = await page.evaluate(() => {
      const region = document.querySelector('#contacto [data-general]');
      const boton = document.querySelector('#contacto [data-enviar]');
      return (
        region !== null &&
        boton !== null &&
        (region.compareDocumentPosition(boton) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      );
    });
    expect(orden, `región de alerta antes del botón en ${codigo}`).toBe(true);
    await comprobarConservado(page, datos);
  }
});

test('F21. Un 429 muestra el mensaje de límite y conserva lo escrito', async ({ page }) => {
  await interceptar(page, responderJson(429, { error: 'limite' }));
  await abrir(page);
  const datos: DatosFormulario = {
    nombre: 'Persona con límite',
    telefono: '+57 (310) 774-0572',
    servicio: 'asesoria',
    mensaje: 'Mensaje conservado tras el límite.',
  };
  await llenar(page, datos);
  await botonEnviar(page).click();
  await expect(page.locator('#contacto [role="alert"]')).toHaveText(MSG.limite);
  await comprobarConservado(page, datos);
});

test('F22. Sin conexión o con respuesta que no es JSON muestra el mensaje de conexión', async ({
  page,
}) => {
  let modo: 'abort' | 'texto' = 'abort';
  const peticiones = await interceptar(page, (route) => {
    if (modo === 'abort') {
      return route.abort('failed');
    }
    return route.fulfill({
      status: 200,
      contentType: 'text/plain',
      body: 'esto no es JSON',
    });
  });
  const datos: DatosFormulario = {
    nombre: 'Persona sin conexión',
    telefono: '310 774 0572',
    servicio: 'asesoria',
    mensaje: 'Mensaje conservado sin conexión.',
  };

  for (const caso of ['abort', 'texto'] as const) {
    modo = caso;
    await abrir(page);
    await llenar(page, datos);
    const antes = peticiones.length;
    await botonEnviar(page).click();
    await expect(page.locator('#contacto [role="alert"]')).toHaveText(MSG.conexion);
    await comprobarConservado(page, datos);
    expect(peticiones.length).toBe(antes + 1);
  }
});

test('F23. Tras un fallo de red, el reintento correcto da dos peticiones y un solo radicado en pantalla', async ({
  page,
}) => {
  const peticiones = await interceptar(page, (route, _peticion, numero) => {
    if (numero === 1) {
      return route.abort('failed');
    }
    return route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ radicado: RADICADO, fecha: FECHA }),
    });
  });
  await abrir(page);
  await llenar(page);
  await botonEnviar(page).click();
  await expect(page.locator('#contacto [role="alert"]')).toHaveText(MSG.conexion);
  await expect(page.locator('#contacto form')).toBeVisible();
  expect(peticiones).toHaveLength(1);

  await botonEnviar(page).click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  expect(peticiones).toHaveLength(2);
  await expect(page.locator('[data-radicado]')).toHaveText(RADICADO);
  await expect(page.getByText(RADICADO, { exact: true })).toHaveCount(1);
});

test('F24. El modo demostración no hace petición, muestra su mensaje y valida igual; el build con SITIO_DEMO=1 marca data-modo demo', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const peticiones = await interceptar(page, responderJson(201, { radicado: RADICADO, fecha: FECHA }));
  await abrir(page);
  const datos: DatosFormulario = {
    nombre: 'Persona en demo',
    telefono: '310 774 0572',
    servicio: 'otro-servicio',
    mensaje: 'Mensaje de demostración.',
    publicidad: true,
  };
  await llenar(page, datos);
  await page.locator('#contacto form').evaluate((formulario) => {
    (formulario as HTMLElement).dataset.modo = 'demo';
  });
  await botonEnviar(page).click();
  await expect(page.locator('#contacto [role="alert"]')).toHaveText(MSG.demo);
  expect(peticiones).toHaveLength(0);
  await expect(page.locator('#contacto form')).toBeVisible();
  await comprobarConservado(page, datos);

  await page.locator('#contacto form [name="nombre"]').fill('');
  await botonEnviar(page).click();
  await expect(page.locator('#contacto form [data-error="nombre"]')).toHaveText(MSG.nombre);
  await expect(page.locator('#contacto [role="alert"]')).toHaveText('');
  expect(peticiones).toHaveLength(0);

  const salida = path.join(process.cwd(), 'test-results', 'formulario-demo-build');
  rmSync(salida, { recursive: true, force: true });
  const env: Record<string, string | undefined> = { ...process.env };
  env.SITIO_URL = 'https://ejemplo.com';
  env.SITIO_DEMO = '1';
  delete env.SITIO_PRUEBAS;
  delete env.SITIO_FINAL;
  delete env.LEGAL_ORIGEN_PRUEBAS;
  try {
    const build = spawnSync(`npx astro build --outDir ${path.relative(process.cwd(), salida)}`, {
      cwd: process.cwd(),
      env,
      encoding: 'utf8',
      timeout: 120_000,
      shell: true,
    });
    expect(build.status, `${build.stdout ?? ''}\n${build.stderr ?? ''}`).toBe(0);
    const html = readFileSync(path.join(salida, 'index.html'), 'utf8');
    expect(html).toMatch(/<form\b[^>]*data-modo="demo"/);
    expect(html).not.toMatch(/<form\b[^>]*data-modo="envio"/);
  } finally {
    rmSync(salida, { recursive: true, force: true });
  }
});

test('F25. El campo trampa no es hidden, no se ve, no se alcanza con Tab y se envía vacío', async ({
  page,
}) => {
  const peticiones = await interceptar(page, responderJson(201, { radicado: RADICADO, fecha: FECHA }));
  await abrir(page);
  const trampa = page.locator('#contacto form input[name="sitio_web"]');
  await expect(trampa).toHaveCount(1);
  await expect(trampa).toHaveAttribute('type', 'text');
  await expect(trampa).toHaveAttribute('tabindex', '-1');
  await expect(trampa).toHaveAttribute('autocomplete', 'off');
  await expect(trampa).toBeHidden();
  await expect(trampa).toHaveValue('');
  const contenedor = trampa.locator('xpath=..');
  await expect(contenedor).toHaveAttribute('aria-hidden', 'true');

  await llenar(page);
  await botonEnviar(page).click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  expect(peticiones).toHaveLength(1);
  expect(peticiones[0].cuerpo?.sitio_web).toBe('');
});

test('F26. Con Tab se recorren los campos, casillas, enlaces y botón en orden y el campo trampa no se alcanza', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await abrir(page);
  const form = page.locator('#contacto form');
  await form.locator('[name="nombre"]').focus();
  const focos: Array<() => Promise<void>> = [
    async () => expect(form.locator('[name="telefono"]')).toBeFocused(),
    async () => expect(form.locator('[name="servicio"]')).toBeFocused(),
    async () => expect(form.locator('[name="mensaje"]')).toBeFocused(),
    async () => expect(form.locator('[name="terminos"]')).toBeFocused(),
    async () =>
      expect(form.locator('.formulario__casilla-texto a').nth(0)).toBeFocused(),
    async () => expect(form.locator('[name="datos"]')).toBeFocused(),
    async () =>
      expect(form.locator('.formulario__casilla-texto a').nth(1)).toBeFocused(),
    async () => expect(form.locator('[name="publicidad"]')).toBeFocused(),
    async () =>
      expect(form.locator('.formulario__casilla-texto a').nth(2)).toBeFocused(),
    async () => expect(botonEnviar(page)).toBeFocused(),
  ];
  for (const comprobar of focos) {
    await page.keyboard.press('Tab');
    await comprobar();
    const esTrampa = await page.evaluate(
      () => document.activeElement?.getAttribute('name') === 'sitio_web',
    );
    expect(esTrampa).toBe(false);
  }

  const estilo = await botonEnviar(page).evaluate((elemento) => {
    const estiloBorde = getComputedStyle(elemento);
    return { estilo: estiloBorde.outlineStyle, ancho: estiloBorde.outlineWidth };
  });
  expect(estilo.estilo).not.toBe('none');
  expect(estilo.ancho).not.toBe('0px');

  for (let intento = 0; intento < 6; intento += 1) {
    await page.keyboard.press('Tab');
    const nombreActivo = await page.evaluate(() =>
      document.activeElement?.getAttribute('name'),
    );
    expect(nombreActivo).not.toBe('sitio_web');
  }
});

test('F27. Sin desborde horizontal a 360, 768 y 1440 px y objetivos táctiles de 44 px', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await interceptar(page, responderJson(201, { radicado: RADICADO, fecha: FECHA }));
  for (const ancho of [360, 768, 1440]) {
    await page.setViewportSize({ width: ancho, height: 900 });
    await abrir(page);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `sin desborde a ${ancho}px con el formulario vacío`,
    ).toBe(true);

    await botonEnviar(page).click();
    await expect(page.locator('#contacto form [data-error="nombre"]')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `sin desborde a ${ancho}px con errores`,
    ).toBe(true);

    await llenar(page);
    await botonEnviar(page).click();
    await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      `sin desborde a ${ancho}px con la confirmación`,
    ).toBe(true);
  }

  for (const ancho of [320, 360, 496, 520, 544, 576, 632, 688, 712, 768, 1024, 1440]) {
    await page.setViewportSize({ width: ancho, height: 900 });
    await abrir(page);
    const objetivos = await page.locator('#contacto').evaluate((raiz) => {
      const elementos = raiz.querySelectorAll<HTMLElement>(
        'a, button, input, select, textarea',
      );
      const resultado: Array<{ etiqueta: string; id: string; ancho: number; alto: number }> = [];
      for (const elemento of elementos) {
        const caja = elemento.getBoundingClientRect();
        const estilo = getComputedStyle(elemento);
        if (
          caja.width === 0 &&
          caja.height === 0
        ) {
          continue;
        }
        if (estilo.visibility === 'hidden' || estilo.display === 'none') {
          continue;
        }
        resultado.push({
          etiqueta: elemento.tagName.toLowerCase(),
          id: elemento.id || elemento.getAttribute('name') || elemento.textContent?.trim() || '',
          ancho: caja.width,
          alto: caja.height,
        });
      }
      return resultado;
    });
    expect(objetivos.length).toBeGreaterThan(0);
    for (const objetivo of objetivos) {
      expect(
        objetivo.alto,
        `alto de ${objetivo.etiqueta} ${objetivo.id} a ${ancho}px`,
      ).toBeGreaterThanOrEqual(44);
      expect(
        objetivo.ancho,
        `ancho de ${objetivo.etiqueta} ${objetivo.id} a ${ancho}px`,
      ).toBeGreaterThanOrEqual(44);
    }
  }
});

test('F28. axe no reporta violaciones en #contacto vacío, con errores y con la confirmación', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await interceptar(page, responderJson(201, { radicado: RADICADO, fecha: FECHA }));
  await abrir(page);

  const vacio = await new AxeBuilder({ page }).include('#contacto').analyze();
  expect(vacio.violations).toEqual([]);

  await botonEnviar(page).click();
  await expect(page.locator('#contacto form [data-error="nombre"]')).toBeVisible();
  const conErrores = await new AxeBuilder({ page }).include('#contacto').analyze();
  expect(conErrores.violations).toEqual([]);

  await llenar(page);
  await botonEnviar(page).click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  const confirmacion = await new AxeBuilder({ page }).include('#contacto').analyze();
  expect(confirmacion.violations).toEqual([]);
});

test('F29. Capturas de #contacto a 360 y 1440 px en estado vacío, con errores y con confirmación', async ({
  page,
}) => {
  test.setTimeout(180_000);
  const carpeta = path.join(process.cwd(), 'test-results', 'formulario');
  mkdirSync(carpeta, { recursive: true });
  await interceptar(page, responderJson(201, { radicado: RADICADO, fecha: FECHA }));

  for (const ancho of [360, 1440]) {
    await page.setViewportSize({ width: ancho, height: 900 });
    await abrir(page);
    await page.evaluate(() => document.fonts.ready);
    await page.locator('#contacto').screenshot({
      path: path.join(carpeta, `contacto-${ancho}-vacio.png`),
      animations: 'disabled',
    });

    await botonEnviar(page).click();
    await expect(page.locator('#contacto form [data-error="nombre"]')).toBeVisible();
    await page.locator('#contacto').screenshot({
      path: path.join(carpeta, `contacto-${ancho}-errores.png`),
      animations: 'disabled',
    });

    await llenar(page);
    await botonEnviar(page).click();
    await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
    await page.locator('#contacto').screenshot({
      path: path.join(carpeta, `contacto-${ancho}-confirmacion.png`),
      animations: 'disabled',
    });
  }

  for (const ancho of [360, 1440]) {
    for (const estado of ['vacio', 'errores', 'confirmacion']) {
      expect(existsSync(path.join(carpeta, `contacto-${ancho}-${estado}.png`))).toBe(true);
    }
  }
});

test('F30. Sin respuesta en 15 s, AbortController corta el envío y muestra el mensaje de conexión', async ({
  page,
}) => {
  const peticiones = await interceptar(page, async () => {
    await new Promise(() => {});
  });
  await abrir(page);
  await page.clock.install({ time: new Date('2030-01-01T00:00:00Z') });
  await page.clock.pauseAt(new Date('2030-01-01T00:00:00Z'));
  const datos: DatosFormulario = {
    nombre: 'Ana María Pérez',
    telefono: '310 774 0572',
    servicio: 'servicio-principal',
    mensaje: 'Quiero una página para mi negocio.',
  };
  await llenar(page, datos);
  await botonEnviar(page).click();
  await expect(botonEnviar(page)).toHaveAttribute('aria-busy', 'true');
  await expect(botonEnviar(page)).toContainText('Enviando…');
  expect(peticiones).toHaveLength(1);
  await page.clock.fastForward(14999);
  await expect(botonEnviar(page)).toHaveAttribute('aria-busy', 'true');
  await expect(botonEnviar(page)).toContainText('Enviando…');
  await page.clock.fastForward(1);
  await expect(page.locator('#contacto [role="alert"]')).toHaveText(MSG.conexion);
  await expect(botonEnviar(page)).toContainText('Enviar solicitud');
  await expect(botonEnviar(page)).not.toHaveAttribute('aria-busy', 'true');
  await comprobarConservado(page, datos);
});

test('F31. Un 201 con cuerpo nulo, incompleto o con tipos inválidos da error general; una fecha mal formada no rompe la confirmación', async ({
  page,
}) => {
  let cuerpo: unknown = null;
  await interceptar(page, (route) =>
    route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify(cuerpo),
    }),
  );
  const datos: DatosFormulario = {
    nombre: 'Persona con respuesta rara',
    telefono: '310 774 0572',
    servicio: 'servicio-principal',
    mensaje: 'Mensaje para una respuesta rara.',
  };
  const casos: unknown[] = [
    null,
    { radicado: RADICADO },
    { fecha: FECHA },
    { radicado: 123, fecha: FECHA },
    { radicado: RADICADO, fecha: 123 },
  ];
  for (const caso of casos) {
    cuerpo = caso;
    await abrir(page);
    await llenar(page, datos);
    await botonEnviar(page).click();
    await expect(
      page.locator('#contacto [role="alert"]'),
      `respuesta 201 ${JSON.stringify(caso)}`,
    ).toHaveText(MSG.general);
    await expect(page.locator('#contacto form')).toBeVisible();
    await expect(page.locator('[data-confirmacion]')).toBeHidden();
  }

  cuerpo = { radicado: RADICADO, fecha: 'sin-fecha-valida' };
  await abrir(page);
  await llenar(page, datos);
  await botonEnviar(page).click();
  const encabezado = page.getByRole('heading', { name: 'Recibimos tu solicitud' });
  await expect(encabezado).toBeVisible();
  await expect(encabezado).toBeFocused();
  await expect(page.locator('[data-radicado]')).toHaveText(RADICADO);
  await expect(page.locator('[data-fecha]')).toHaveText('sin-fecha-valida');
});

test('F32. Un 422 con un solo campo, valores no texto o combinaciones aplica solo los errores y mensajes que corresponden', async ({
  page,
}) => {
  let cuerpo: unknown = null;
  await interceptar(page, (route) =>
    route.fulfill({
      status: 422,
      contentType: 'application/json',
      body: JSON.stringify(cuerpo),
    }),
  );
  const datos: DatosFormulario = {
    nombre: 'Persona con 422 variable',
    telefono: '310 774 0572',
    servicio: 'otro-servicio',
    mensaje: 'Mensaje conservado en el 422.',
  };
  const form = page.locator('#contacto form');
  const alerta = page.locator('#contacto [role="alert"]');
  const todosLosCampos = ['nombre', 'telefono', 'servicio', 'mensaje', 'terminos', 'datos'] as const;

  async function enviarCon(respuesta: unknown): Promise<void> {
    cuerpo = respuesta;
    await abrir(page);
    await llenar(page, datos);
    await botonEnviar(page).click();
  }

  await enviarCon({ error: 'validacion', campos: { telefono: 'Solo el teléfono.' } });
  await expect(form.locator('[data-error="telefono"]')).toBeVisible();
  await expect(form.locator('[data-error="telefono"]')).toHaveText('Solo el teléfono.');
  for (const campo of todosLosCampos) {
    if (campo === 'telefono') continue;
    const error = form.locator(`[data-error="${campo}"]`);
    await expect(error, `error ${campo}`).toBeHidden();
    await expect(error, `texto ${campo}`).toHaveText('');
    await expect(form.locator(`[name="${campo}"]`)).not.toHaveAttribute('aria-invalid', 'true');
  }
  await expect(form.locator('[data-error="publicidad"]')).toHaveCount(0);
  await expect(alerta).toHaveText('');

  await enviarCon({
    error: 'validacion',
    campos: { nombre: 123, telefono: 'Mensaje del servidor para teléfono.' },
  });
  await expect(form.locator('[data-error="telefono"]')).toHaveText(
    'Mensaje del servidor para teléfono.',
  );
  await expect(form.locator('[data-error="nombre"]')).toBeHidden();
  await expect(form.locator('[data-error="nombre"]')).toHaveText('');
  await expect(form.locator('[name="nombre"]')).not.toHaveAttribute('aria-invalid', 'true');
  await expect(alerta).toHaveText('');

  await enviarCon({
    error: 'validacion',
    campos: { nombre: 'Error de nombre del servidor.', otro: 'Campo no permitido' },
  });
  await expect(form.locator('[data-error="nombre"]')).toHaveText(
    'Error de nombre del servidor.',
  );
  await expect(form.locator('[data-error="nombre"]')).toBeVisible();
  await expect(alerta).toHaveText(MSG.general);

  await enviarCon({
    error: 'validacion',
    campos: {
      'documentos.terminos': 'Recarga la página: el documento cambió.',
      otro: 'Campo no permitido',
    },
  });
  await expect(alerta).toHaveText(MSG.recarga);
  await expect(form.locator('[data-error="nombre"]')).toBeHidden();

  await enviarCon({
    error: 'otro',
    campos: { nombre: 'Error que no se debe mostrar.' },
  });
  await expect(alerta).toHaveText(MSG.general);
  await expect(form.locator('[data-error="nombre"]')).toBeHidden();
  await expect(form.locator('[data-error="nombre"]')).toHaveText('');

  for (const respuesta of [
    { error: 'validacion' },
    { error: 'validacion', campos: null },
    null,
  ]) {
    await enviarCon(respuesta);
    await expect(alerta, `respuesta 422 ${JSON.stringify(respuesta)}`).toHaveText(MSG.general);
    await expect(form).toBeVisible();
    for (const campo of todosLosCampos) {
      await expect(form.locator(`[data-error="${campo}"]`)).toBeHidden();
      await expect(form.locator(`[name="${campo}"]`)).not.toHaveAttribute('aria-invalid', 'true');
    }
  }
});

test('F33. Un error del servidor con cuerpo HTML se responde según el código y no como fallo de conexión', async ({
  page,
}) => {
  let estado = 500;
  const peticiones = await interceptar(page, (route) =>
    route.fulfill({
      status: estado,
      contentType: 'text/html',
      body: '<html><body>Internal Server Error</body></html>',
    }),
  );
  const datos: DatosFormulario = {
    nombre: 'Persona con error HTML',
    telefono: '310 774 0572',
    servicio: 'servicio-principal',
    mensaje: 'Mensaje conservado tras un error HTML.',
  };
  for (const [codigo, mensaje] of [
    [500, MSG.general],
    [502, MSG.general],
    [429, MSG.limite],
  ] as const) {
    estado = codigo;
    await abrir(page);
    await llenar(page, datos);
    const antes = peticiones.length;
    await botonEnviar(page).click();
    await expect(page.locator('#contacto [role="alert"]'), String(codigo)).toHaveText(mensaje);
    await comprobarConservado(page, datos);
    expect(peticiones.length).toBe(antes + 1);
  }
});

test('F34. Los enlaces del aviso de privacidad dicen a los lectores de pantalla que abren otra pestaña', async ({
  page,
}) => {
  await abrir(page);
  const enlaces = page.locator('#contacto .formulario__aviso a');
  const total = await enlaces.count();
  expect(total).toBeGreaterThan(0);
  for (let i = 0; i < total; i += 1) {
    await expect(enlaces.nth(i).locator('.solo-lectores')).toHaveText('(abre en una pestaña nueva)');
    await expect(enlaces.nth(i)).toHaveAttribute('target', '_blank');
  }
});

test('F35. Una palabra de 300 letras en cualquiera de las casillas se parte y no desborda la página', async ({
  page,
}) => {
  for (const ancho of [360, 768, 1440]) {
    await page.setViewportSize({ width: ancho, height: 900 });
    for (const id of ['form-terminos', 'form-datos', 'form-publicidad']) {
      await abrir(page);
      const medidas = await page.locator(`#contacto label[for="${id}"]`).evaluate((etiqueta) => {
        etiqueta.textContent = 'a'.repeat(300);
        return {
          pagina: document.documentElement.scrollWidth,
          etiqueta: etiqueta.getBoundingClientRect().right,
          formulario: etiqueta.closest('form')!.getBoundingClientRect().right,
        };
      });
      expect(medidas.pagina, `página con ${id} a ${ancho}px`).toBeLessThanOrEqual(ancho);
      expect(medidas.etiqueta, `texto de ${id} a ${ancho}px`).toBeLessThanOrEqual(
        medidas.formulario + 0.5,
      );
    }
  }
});
