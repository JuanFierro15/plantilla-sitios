import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const RAIZ = process.cwd();
const COMPONENTE = path.join(RAIZ, 'src', 'components', 'formulario', 'Formulario.astro');
const TOKENS = path.join(RAIZ, 'src', 'styles', 'tokens.css');
const FORMULARIO_JSON = path.join(RAIZ, 'src', 'lib', 'formulario.json');

interface DatosFormulario {
  casillas: Record<'terminos' | 'datos' | 'publicidad', string>;
  servicios: Record<string, string>;
}

function leerFormulario(): DatosFormulario {
  return JSON.parse(readFileSync(FORMULARIO_JSON, 'utf8')) as DatosFormulario;
}

function contieneComoTexto(fuente: string, texto: string): boolean {
  const escapado = texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}_-])${escapado}(?![\\p{L}\\p{N}_-])`, 'u').test(fuente);
}

// Un id escrito a mano aparece entre comillas (atributo o literal). Buscarlo
// solo así evita falsas alarmas con palabras del código, como legal o datos.
function contieneComoLiteral(fuente: string, texto: string): boolean {
  const escapado = texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(['"\`])${escapado}\\1`).test(fuente);
}

function propiedadesDefinidas(css: string): Map<string, string> {
  const definidas = new Map<string, string>();
  for (const coincidencia of css.matchAll(/(--[a-zA-Z0-9-]+)\s*:\s*([^;]+);/g)) {
    definidas.set(coincidencia[1], coincidencia[2].trim());
  }
  return definidas;
}

test('P1. Las opciones de servicio y los textos de las casillas salen de src/lib/formulario.json', async ({
  page,
}) => {
  const datos = leerFormulario();
  await page.goto('/');
  const form = page.locator('#contacto form');
  await expect(form).toHaveCount(1);

  const select = form.locator('select[name="servicio"]');
  const directas = await select.locator(':scope > option').evaluateAll((opciones) =>
    opciones.map((opcion) => ({
      valor: (opcion as HTMLOptionElement).value,
      texto: opcion.textContent?.trim() ?? '',
    })),
  );
  expect(directas).toEqual([{ valor: '', texto: 'Elige una opción' }]);

  const grupos = await select.locator('optgroup').evaluateAll((elementos) =>
    elementos.map((grupo) => ({
      etiqueta: grupo.getAttribute('label'),
      opciones: [...grupo.querySelectorAll('option')].map((opcion) => ({
        valor: opcion.value,
        texto: opcion.textContent?.trim() ?? '',
      })),
    })),
  );
  expect(grupos).toEqual([
    {
      etiqueta: 'Servicios',
      opciones: Object.entries(datos.servicios).map(([valor, texto]) => ({ valor, texto })),
    },
    {
      etiqueta: 'Otras solicitudes',
      opciones: [
        { valor: 'pqr', texto: 'Petición, queja o reclamo' },
        { valor: 'datos-personales', texto: 'Mis datos personales' },
      ],
    },
  ]);

  for (const clave of ['terminos', 'datos', 'publicidad'] as const) {
    await expect(form.locator(`label[for="form-${clave}"]`)).toHaveText(datos.casillas[clave]);
    await expect(form).toHaveAttribute(`data-texto-${clave}`, datos.casillas[clave]);
  }
});

test('P2. Formulario.astro no escribe a mano ids, etiquetas ni textos de casilla del archivo', () => {
  const datos = leerFormulario();
  const componente = readFileSync(COMPONENTE, 'utf8');
  const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(componente)?.[1] ?? '';
  const select = /<select\b[\s\S]*?<\/select>/.exec(componente)?.[0] ?? '';
  expect(frontmatter.trim().length).toBeGreaterThan(0);
  expect(select.trim().length).toBeGreaterThan(0);
  const codigoServicios = `${frontmatter}\n${select}`;
  for (const [id, etiqueta] of Object.entries(datos.servicios)) {
    expect(
      contieneComoLiteral(codigoServicios, id),
      `el id ${id} no debe estar escrito en el componente`,
    ).toBe(false);
    expect(
      contieneComoTexto(codigoServicios, etiqueta),
      `la etiqueta ${etiqueta} no debe estar escrita en el componente`,
    ).toBe(false);
  }
  for (const texto of Object.values(datos.casillas)) {
    expect(
      contieneComoTexto(componente, texto),
      `el texto de casilla ${texto} no debe estar escrito en el componente`,
    ).toBe(false);
  }
});

test('P3. El componente solo usa variables CSS definidas en tokens.css', () => {
  const componente = readFileSync(COMPONENTE, 'utf8');
  const usadas = [
    ...new Set(
      [...componente.matchAll(/var\(\s*(--[a-zA-Z0-9-]+)/g)].map(
        (coincidencia) => coincidencia[1],
      ),
    ),
  ];
  expect(usadas.length).toBeGreaterThan(0);

  const tokensCss = readFileSync(TOKENS, 'utf8');
  const definidas = propiedadesDefinidas(tokensCss);
  for (const variable of usadas) {
    expect(definidas.has(variable), `${variable} debe estar definida en tokens.css`).toBe(true);
  }

  expect(definidas.get('--color-error')).toBe('#b91c1c');
  expect(definidas.get('--color-borde')).toBe('#6b7280');
});

test('P4. .solo-lectores oculta el texto a la vista y lo deja en el nombre accesible del enlace', async ({
  page,
}) => {
  await page.goto('/');
  const enlace = page.locator('#contacto .formulario__aviso a').first();
  await expect(enlace).toBeVisible();
  const oculto = enlace.locator('.solo-lectores');
  await expect(oculto).toHaveText('(abre en una pestaña nueva)');

  const caja = await oculto.boundingBox();
  expect(caja).not.toBeNull();
  expect(caja?.width ?? Infinity).toBeLessThanOrEqual(1);
  expect(caja?.height ?? Infinity).toBeLessThanOrEqual(1);
  await expect(enlace).toHaveAccessibleName(/\(abre en una pestaña nueva\)$/);
});

test('P5. La portada tiene la sección de contacto con su h2 y el formulario dentro', async ({
  page,
}) => {
  await page.goto('/');
  const seccion = page.locator('main section#contacto');
  await expect(seccion).toHaveCount(1);
  await expect(seccion).toHaveAttribute('aria-labelledby', 'contacto-titulo');

  const titulo = seccion.locator('h2#contacto-titulo');
  await expect(titulo).toHaveCount(1);
  await expect(titulo).toHaveText('Contacto');
  await expect(seccion.locator('p').first()).toHaveText(
    'Cuéntanos qué necesitas y te respondemos pronto.',
  );

  const contenedor = seccion.locator('div[data-seccion="formulario"]');
  await expect(contenedor).toHaveCount(1);
  await expect(contenedor.locator('form')).toHaveCount(1);

  const vaDespuesDelPrimerParrafo = await page.evaluate(() => {
    const principal = document.querySelector('main');
    if (principal === null) return false;
    const primerParrafo = principal.querySelector(':scope > p');
    const contacto = principal.querySelector(':scope > section#contacto');
    if (primerParrafo === null || contacto === null) return false;
    return (
      (primerParrafo.compareDocumentPosition(contacto) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
    );
  });
  expect(vaDespuesDelPrimerParrafo).toBe(true);
});
