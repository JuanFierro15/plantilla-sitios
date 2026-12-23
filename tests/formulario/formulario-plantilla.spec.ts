import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RAIZ = process.cwd();
const COMPONENTE = path.join(RAIZ, 'src', 'components', 'formulario', 'Formulario.astro');
const TOKENS = path.join(RAIZ, 'src', 'styles', 'tokens.css');
const BASE_BUILD = path.join(RAIZ, 'test-results', 'formulario-plantilla');

function rutaRelativa(rutaAbsoluta: string): string {
  return path.relative(RAIZ, rutaAbsoluta).split(path.sep).join('/');
}

function ejecutarBuild(
  variables: Record<string, string>,
  salida: string,
): { estado: number | null; salida: string } {
  const env: Record<string, string | undefined> = { ...process.env };
  env.SITIO_URL = 'https://ejemplo.com';
  delete env.SITIO_DEMO;
  delete env.SITIO_PRUEBAS;
  delete env.SITIO_PRUEBA_SEO;
  delete env.SITIO_FINAL;
  delete env.LEGAL_ORIGEN_PRUEBAS;
  for (const clave of Object.keys(env)) {
    if (clave.toUpperCase() === 'FORMULARIO_ORIGEN_PRUEBAS') delete env[clave];
  }
  for (const [clave, valor] of Object.entries(variables)) {
    env[clave] = valor;
  }
  const resultado = spawnSync(`npx astro build --outDir ${rutaRelativa(salida)}`, {
    cwd: RAIZ,
    env,
    encoding: 'utf8',
    timeout: 120_000,
    shell: true,
  });
  return {
    estado: resultado.status,
    salida: `${resultado.stdout ?? ''}\n${resultado.stderr ?? ''}`,
  };
}

interface ResultadoCaso {
  rutaHtml: string;
  estado: number | null;
  salida: string;
}

function compilarConVariable(nombre: string, valorVariable: string): ResultadoCaso {
  const salida = path.join(BASE_BUILD, `${nombre}-dist`);
  rmSync(salida, { recursive: true, force: true });
  const resultado = ejecutarBuild({ FORMULARIO_ORIGEN_PRUEBAS: valorVariable }, salida);
  return {
    rutaHtml: path.join(salida, 'index.html'),
    estado: resultado.estado,
    salida: resultado.salida,
  };
}

function compilarCaso(nombre: string, datos: unknown): ResultadoCaso {
  const archivo = path.join(BASE_BUILD, `${nombre}.json`);
  writeFileSync(archivo, JSON.stringify(datos), 'utf8');
  return compilarConVariable(nombre, rutaRelativa(archivo));
}

const DATOS_CASO_A = {
  casillas: {
    terminos: 'Acepto los Términos & <condiciones>',
    datos: 'Autorizo el "tratamiento" de mis datos',
    publicidad: 'Quiero <b>novedades</b> & promociones',
  },
  servicios: {
    'diseno-web': 'Diseño & <web> "pro"',
  },
};

const DATOS_CASO_B = {
  casillas: {
    terminos: 'Acepto los términos',
    datos: 'Autorizo el tratamiento de mis datos',
    publicidad: 'Quiero recibir novedades',
  },
  servicios: {
    zeta: 'Zeta',
    servicio: 'Servicios',
    terminos: 'Términos',
    'form-servicio': 'Formulario',
    a1: 'Uno',
    b2: 'Dos',
    c3: 'Tres',
    d4: 'Cuatro',
    e5: 'Cinco',
    f6: 'Seis',
    g7: 'Siete',
    ultimo: 'Último',
  },
};

const SERVICIOS_CASO_B = [
  { valor: 'zeta', texto: 'Zeta' },
  { valor: 'servicio', texto: 'Servicios' },
  { valor: 'terminos', texto: 'Términos' },
  { valor: 'form-servicio', texto: 'Formulario' },
  { valor: 'a1', texto: 'Uno' },
  { valor: 'b2', texto: 'Dos' },
  { valor: 'c3', texto: 'Tres' },
  { valor: 'd4', texto: 'Cuatro' },
  { valor: 'e5', texto: 'Cinco' },
  { valor: 'f6', texto: 'Seis' },
  { valor: 'g7', texto: 'Siete' },
  { valor: 'ultimo', texto: 'Último' },
];

let casoA: ResultadoCaso;
let casoB: ResultadoCaso;
let casoVacio: ResultadoCaso;
let casoEspacios: ResultadoCaso;

test.describe('Opciones del formulario compiladas desde otro archivo', () => {
  test.beforeAll(() => {
    test.setTimeout(300_000);
    rmSync(BASE_BUILD, { recursive: true, force: true });
    mkdirSync(BASE_BUILD, { recursive: true });
    casoA = compilarCaso('caso-a', DATOS_CASO_A);
    casoB = compilarCaso('caso-b', DATOS_CASO_B);
    casoVacio = compilarConVariable('caso-vacio', '');
    casoEspacios = compilarConVariable('caso-espacios', '   ');
  });

  test.afterAll(() => {
    rmSync(BASE_BUILD, { recursive: true, force: true });
  });

  test('P1. Con otra sola opción y caracteres especiales, el HTML publicado la escapa y muestra los textos del archivo', async ({
    page,
  }) => {
    expect(casoA.estado, casoA.salida).toBe(0);
    await page.setContent(readFileSync(casoA.rutaHtml, 'utf8'));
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
        opciones: [{ valor: 'diseno-web', texto: 'Diseño & <web> "pro"' }],
      },
      {
        etiqueta: 'Otras solicitudes',
        opciones: [
          { valor: 'pqr', texto: 'Petición, queja o reclamo' },
          { valor: 'datos-personales', texto: 'Mis datos personales' },
        ],
      },
    ]);

    await expect(form.locator('web, b')).toHaveCount(0);
    await expect(form).toHaveAttribute(
      'data-texto-terminos',
      'Acepto los Términos & <condiciones>',
    );
    await expect(form).toHaveAttribute(
      'data-texto-datos',
      'Autorizo el "tratamiento" de mis datos',
    );
    await expect(form).toHaveAttribute(
      'data-texto-publicidad',
      'Quiero <b>novedades</b> & promociones',
    );
    await expect(form.locator('label[for="form-terminos"]')).toHaveText(
      'Acepto los Términos & <condiciones>',
    );
    await expect(form.locator('label[for="form-datos"]')).toHaveText(
      'Autorizo el "tratamiento" de mis datos',
    );
    await expect(form.locator('label[for="form-publicidad"]')).toHaveText(
      'Quiero <b>novedades</b> & promociones',
    );
  });

  test('P2. Con muchas opciones y nombres parecidos al componente, el grupo Servicios las publica todas en orden', async ({
    page,
  }) => {
    expect(casoB.estado, casoB.salida).toBe(0);
    await page.setContent(readFileSync(casoB.rutaHtml, 'utf8'));
    const form = page.locator('#contacto form');
    await expect(form).toHaveCount(1);

    const select = form.locator('select[name="servicio"]');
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
        opciones: SERVICIOS_CASO_B,
      },
      {
        etiqueta: 'Otras solicitudes',
        opciones: [
          { valor: 'pqr', texto: 'Petición, queja o reclamo' },
          { valor: 'datos-personales', texto: 'Mis datos personales' },
        ],
      },
    ]);
    expect(grupos[0].opciones).toHaveLength(12);
    expect(grupos[0].opciones[1]).toEqual({ valor: 'servicio', texto: 'Servicios' });
    expect(grupos[0].opciones[11]).toEqual({ valor: 'ultimo', texto: 'Último' });
  });

  test('P6. Con FORMULARIO_ORIGEN_PRUEBAS vacía o solo espacios, el HTML publicado usa las opciones de src/lib/formulario.json', async ({
    page,
  }) => {
    const real = JSON.parse(
      readFileSync(path.join(RAIZ, 'src', 'lib', 'formulario.json'), 'utf8'),
    ) as {
      casillas: { terminos: string; datos: string; publicidad: string };
      servicios: Record<string, string>;
    };
    const serviciosReales = Object.entries(real.servicios).map(([valor, texto]) => ({
      valor,
      texto,
    }));
    expect(serviciosReales.length, 'servicios en src/lib/formulario.json').toBeGreaterThan(0);

    for (const [nombre, caso] of [
      ['vacía', casoVacio],
      ['solo espacios', casoEspacios],
    ] as const) {
      expect(caso.estado, `${nombre}: ${caso.salida}`).toBe(0);
      await page.setContent(readFileSync(caso.rutaHtml, 'utf8'));
      const form = page.locator('#contacto form');
      await expect(form).toHaveCount(1);

      const select = form.locator('select[name="servicio"]');
      const directas = await select.locator(':scope > option').evaluateAll((opciones) =>
        opciones.map((opcion) => ({
          valor: (opcion as HTMLOptionElement).value,
          texto: opcion.textContent?.trim() ?? '',
        })),
      );
      expect(directas, nombre).toEqual([{ valor: '', texto: 'Elige una opción' }]);

      const grupos = await select.locator('optgroup').evaluateAll((elementos) =>
        elementos.map((grupo) => ({
          etiqueta: grupo.getAttribute('label'),
          opciones: [...grupo.querySelectorAll('option')].map((opcion) => ({
            valor: opcion.value,
            texto: opcion.textContent?.trim() ?? '',
          })),
        })),
      );
      expect(grupos, nombre).toEqual([
        {
          etiqueta: 'Servicios',
          opciones: serviciosReales,
        },
        {
          etiqueta: 'Otras solicitudes',
          opciones: [
            { valor: 'pqr', texto: 'Petición, queja o reclamo' },
            { valor: 'datos-personales', texto: 'Mis datos personales' },
          ],
        },
      ]);

      await expect(form, nombre).toHaveAttribute(
        'data-texto-terminos',
        real.casillas.terminos,
      );
      await expect(form, nombre).toHaveAttribute(
        'data-texto-datos',
        real.casillas.datos,
      );
      await expect(form, nombre).toHaveAttribute(
        'data-texto-publicidad',
        real.casillas.publicidad,
      );
      await expect(form.locator('label[for="form-terminos"]'), nombre).toHaveText(
        real.casillas.terminos,
      );
      await expect(form.locator('label[for="form-datos"]'), nombre).toHaveText(
        real.casillas.datos,
      );
      await expect(form.locator('label[for="form-publicidad"]'), nombre).toHaveText(
        real.casillas.publicidad,
      );
    }
  });
});

function propiedadesDefinidas(css: string): Map<string, string> {
  const definidas = new Map<string, string>();
  // Una declaración comentada no define nada para el navegador.
  const sinComentarios = css.replace(/\/\*[\s\S]*?\*\//g, '');
  for (const coincidencia of sinComentarios.matchAll(
    /(?<![\w-])(--[a-zA-Z0-9_-]+)\s*:\s*([^;{}]+)(?:;|(?=\}))/g,
  )) {
    definidas.set(coincidencia[1], coincidencia[2].trim());
  }
  return definidas;
}

function variablesCssFaltantes(componente: string, tokensCss: string): string[] {
  const usadas = [
    ...new Set(
      [...componente.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)].map(
        (coincidencia) => coincidencia[1],
      ),
    ),
  ];
  const estilos = [...componente.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)]
    .map((coincidencia) => coincidencia[1])
    .join('\n');
  const definidas = propiedadesDefinidas(tokensCss);
  const definidasEnComponente = propiedadesDefinidas(estilos);
  return usadas.filter(
    (variable) => !definidas.has(variable) && !definidasEnComponente.has(variable),
  );
}

test('P3. El componente solo usa variables CSS definidas en tokens.css o en su propio estilo', () => {
  const componente = readFileSync(COMPONENTE, 'utf8');
  const tokensCss = readFileSync(TOKENS, 'utf8');
  const usadas = [...componente.matchAll(/var\(\s*(--[a-zA-Z0-9_-]+)/g)];
  expect(usadas.length).toBeGreaterThan(0);
  expect(variablesCssFaltantes(componente, tokensCss)).toEqual([]);

  const conVariablePropia = `
    <style>
      .pieza {
        --_espacio: 1rem;
        gap: var(--_espacio);
      }
    </style>
  `;
  expect(variablesCssFaltantes(conVariablePropia, tokensCss)).toEqual([]);

  const conVariableDesconocida = `
    <style>
      .pieza {
        gap: var(--_sin-definir);
      }
    </style>
  `;
  expect(variablesCssFaltantes(conVariableDesconocida, tokensCss)).toEqual(['--_sin-definir']);

  const conVariableAjena = `
    <style>
      .pieza {
        color: var(--azul-egeo);
      }
    </style>
  `;
  expect(variablesCssFaltantes(conVariableAjena, tokensCss)).toEqual(['--azul-egeo']);

  const conSelectorBemParecido = `
    <style>
      .a__boton--azul-egeo:hover {
        color: red;
      }
      .pieza {
        color: var(--azul-egeo);
      }
    </style>
  `;
  expect(variablesCssFaltantes(conSelectorBemParecido, tokensCss)).toEqual(['--azul-egeo']);

  const definidaFueraDelEstilo = `
    <script>
      const css = '--_fuera: 1rem;';
    </script>
    <style>
      .pieza {
        gap: var(--_fuera);
      }
    </style>
  `;
  expect(variablesCssFaltantes(definidaFueraDelEstilo, tokensCss)).toEqual(['--_fuera']);

  const conComentarios = `
    <style>
      /* boton--azul-egeo: variante de Pharos; */
      /* foo---azul-egeo: variante; */
      /* --azul-egeo: { x; */
      /* --azul-egeo: x } y; */
      /* --azul-egeo: #123456; */
      .pieza {
        color: var(--azul-egeo);
      }
    </style>
  `;
  expect(variablesCssFaltantes(conComentarios, tokensCss)).toEqual(['--azul-egeo']);

  const sinPuntoYComaFinal = `
    <style>
      .pieza { --_sin-cierre: 1rem }
      .otra { gap: var(--_sin-cierre); }
    </style>
  `;
  expect(variablesCssFaltantes(sinPuntoYComaFinal, tokensCss)).toEqual([]);

  const usoComentado = `
    <style>
      /* color: var(--azul-egeo); */
      .pieza { color: var(--color-texto); }
    </style>
  `;
  expect(variablesCssFaltantes(usoComentado, tokensCss)).toEqual([]);

  const definidas = propiedadesDefinidas(tokensCss);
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

  const estilos = await oculto.evaluate((elemento) => {
    const computados = getComputedStyle(elemento);
    return {
      overflow: computados.overflow,
      clip: computados.getPropertyValue('clip'),
    };
  });
  expect(estilos.overflow).toBe('hidden');
  expect(estilos.clip).not.toBe('auto');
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

// Los dos archivos reales de P7 y el de pruebas van como texto, y lo esperado
// se escribe aparte: así la prueba no compara un valor consigo mismo.
const REAL_UN_SERVICIO = `{
  "casillas": {
    "terminos": "Acepto los términos del taller",
    "datos": "Autorizo al taller a tratar mis datos",
    "publicidad": "Quiero ofertas del taller"
  },
  "servicios": { "alineacion": "Alineación & balanceo" }
}`;

const REAL_CINCO_SERVICIOS = `{
  "casillas": {
    "terminos": "Acepto los términos de la peluquería",
    "datos": "Autorizo a la peluquería a tratar mis datos",
    "publicidad": "Quiero ofertas de la peluquería"
  },
  "servicios": {
    "tinte": "Tinte",
    "corte": "Corte",
    "peinado": "Peinado",
    "barba": "Barba",
    "manicure": "Manicure"
  }
}`;

const OTRO_ARCHIVO = `{
  "casillas": { "terminos": "T de pruebas", "datos": "D de pruebas", "publicidad": "P de pruebas" },
  "servicios": { "solo-pruebas": "Solo pruebas", "mas-pruebas": "Más pruebas" }
}`;

const LECTOR_OPCIONES =
  'const { opcionesFormulario } = await import(process.argv[1]);' +
  'process.stdout.write(JSON.stringify(opcionesFormulario()));';

function leerOpcionesEn(carpeta: string, variables: Record<string, string>): unknown {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const clave of Object.keys(env)) {
    if (['FORMULARIO_ORIGEN_PRUEBAS', 'SITIO_FINAL'].includes(clave.toUpperCase())) {
      delete env[clave];
    }
  }
  const modulo = pathToFileURL(path.join(RAIZ, 'src', 'lib', 'opciones-formulario.ts')).href;
  const resultado = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', LECTOR_OPCIONES, modulo],
    { cwd: carpeta, env: { ...env, ...variables }, encoding: 'utf8', timeout: 30_000 },
  );
  expect(resultado.status, `${JSON.stringify(variables)}: ${resultado.stderr}`).toBe(0);
  return JSON.parse(resultado.stdout);
}

test('P7. opcionesFormulario lee src/lib/formulario.json salvo con FORMULARIO_ORIGEN_PRUEBAS, que SITIO_FINAL=1 ignora', () => {
  const esperadoOtro = {
    casillas: { terminos: 'T de pruebas', datos: 'D de pruebas', publicidad: 'P de pruebas' },
    servicios: { 'solo-pruebas': 'Solo pruebas', 'mas-pruebas': 'Más pruebas' },
  };
  const reales = [
    {
      nombre: 'un servicio',
      texto: REAL_UN_SERVICIO,
      ids: ['alineacion'],
      esperado: {
        casillas: {
          terminos: 'Acepto los términos del taller',
          datos: 'Autorizo al taller a tratar mis datos',
          publicidad: 'Quiero ofertas del taller',
        },
        servicios: { alineacion: 'Alineación & balanceo' },
      },
    },
    {
      nombre: 'cinco servicios',
      texto: REAL_CINCO_SERVICIOS,
      ids: ['tinte', 'corte', 'peinado', 'barba', 'manicure'],
      esperado: {
        casillas: {
          terminos: 'Acepto los términos de la peluquería',
          datos: 'Autorizo a la peluquería a tratar mis datos',
          publicidad: 'Quiero ofertas de la peluquería',
        },
        servicios: {
          tinte: 'Tinte',
          corte: 'Corte',
          peinado: 'Peinado',
          barba: 'Barba',
          manicure: 'Manicure',
        },
      },
    },
  ];
  const base = path.join(RAIZ, 'test-results');
  mkdirSync(base, { recursive: true });
  const carpeta = mkdtempSync(path.join(base, 'opciones-formulario-'));
  try {
    mkdirSync(path.join(carpeta, 'src', 'lib'), { recursive: true });
    writeFileSync(path.join(carpeta, 'otro.json'), OTRO_ARCHIVO, 'utf8');
    for (const { nombre, texto, ids, esperado } of reales) {
      writeFileSync(path.join(carpeta, 'src', 'lib', 'formulario.json'), texto, 'utf8');

      const casosReal: Array<Record<string, string>> = [
        {},
        { FORMULARIO_ORIGEN_PRUEBAS: '' },
        { FORMULARIO_ORIGEN_PRUEBAS: '   ' },
        { FORMULARIO_ORIGEN_PRUEBAS: 'otro.json', SITIO_FINAL: '1' },
      ];
      for (const variables of casosReal) {
        const caso = `${nombre}, archivo real con ${JSON.stringify(variables)}`;
        const opciones = leerOpcionesEn(carpeta, variables) as typeof esperado;
        expect(opciones, caso).toEqual(esperado);
        expect(Object.keys(opciones.servicios), caso).toEqual(ids);
      }

      const casosOtro: Array<Record<string, string>> = [
        { FORMULARIO_ORIGEN_PRUEBAS: 'otro.json' },
        { FORMULARIO_ORIGEN_PRUEBAS: path.join(carpeta, 'otro.json') },
        { FORMULARIO_ORIGEN_PRUEBAS: 'otro.json', SITIO_FINAL: '0' },
      ];
      for (const variables of casosOtro) {
        const caso = `${nombre}, otro archivo con ${JSON.stringify(variables)}`;
        const opciones = leerOpcionesEn(carpeta, variables) as typeof esperadoOtro;
        expect(opciones, caso).toEqual(esperadoOtro);
        expect(Object.keys(opciones.servicios), caso).toEqual(['solo-pruebas', 'mas-pruebas']);
      }
    }
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});
