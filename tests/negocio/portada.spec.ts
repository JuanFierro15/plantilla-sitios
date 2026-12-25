// La portada con los datos de otros negocios: cada caso es una copia del
// repositorio compilada una vez. Los esperados se escriben a mano.
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Negocio } from '../../src/lib/datos-negocio.ts';
import type { Precio } from '../../src/lib/precios.ts';
import { crearCopia, ORIGEN, servir, type Copia } from './copia.ts';
import {
  BARBERIA,
  JSONLD_BARBERIA,
  JSONLD_RESTAURANTE,
  PRECIOS_BARBERIA,
  PRECIOS_RESTAURANTE,
  RESTAURANTE,
  VACIO,
} from './pilotos.ts';

const NOMBRE_RARO = 'Niños "al día" & </script><b>Cía.</b>';
const DETALLE_RARO = 'con "flúor" & </script><b>sin dolor</b>';

const CASOS = {
  barberia: { negocio: BARBERIA, precios: PRECIOS_BARBERIA },
  restaurante: { negocio: RESTAURANTE, precios: PRECIOS_RESTAURANTE },
  // Sin WhatsApp, dirección, horario ni imagen, y con textos que podrían romper el HTML.
  medias: {
    negocio: {
      ...VACIO,
      nombre: NOMBRE_RARO,
      correo: 'citas@ejemplo.com',
      ciudad: 'Neiva',
      departamento: 'Huila',
      buscadores: { tipo: 'Dentist', otros: {} },
    },
    precios: [
      { id: 'revision', nombre: 'Revisión', detalle: null, precio: 50000 },
      { id: 'limpieza', nombre: NOMBRE_RARO, detalle: DETALLE_RARO, precio: 90000, minutos: 1 },
    ],
  },
  soloDireccion: {
    negocio: {
      ...VACIO,
      direccion: 'Carrera 0 # 0-00',
      buscadores: { tipo: 'Store', otros: {} },
    },
    precios: [],
  },
  soloZona: {
    negocio: {
      ...VACIO,
      zona: 'a la entrada del pueblo',
      buscadores: { tipo: 'Store', otros: {} },
    },
    precios: [],
  },
  vacio: { negocio: VACIO, precios: [] },
} satisfies Record<string, { negocio: Negocio; precios: readonly Precio[] }>;
type Caso = keyof typeof CASOS;

const TIENE_CONTACTO = readFileSync(path.join('src', 'pages', 'index.astro'), 'utf8').includes(
  'id="contacto"',
);

/** Cuántas copias se compilan a la vez: cada una es un proceso de Node con Vite. */
const A_LA_VEZ = 3;

async function porTandas<T>(elementos: readonly T[], hacer: (elemento: T) => Promise<void>) {
  const pendientes = [...elementos];
  const turnos = Array.from({ length: A_LA_VEZ }, async () => {
    for (let uno = pendientes.shift(); uno !== undefined; uno = pendientes.shift()) await hacer(uno);
  });
  await Promise.all(turnos);
}

const copias = new Map<Caso, Copia>();

test.beforeAll(async () => {
  test.setTimeout(400_000);
  await porTandas(Object.keys(CASOS) as Caso[], async (caso) => {
    const copia = crearCopia();
    copias.set(caso, copia);
    const { estado, salida } = await copia.compilar(CASOS[caso].negocio, CASOS[caso].precios);
    expect(estado, `${caso}\n${salida}`).toBe(0);
  });
});

test.afterAll(() => {
  for (const copia of copias.values()) copia.borrar();
});

const dist = (caso: Caso) => copias.get(caso)!.dist;

async function abrir(page: Page, caso: Caso): Promise<void> {
  await servir(page, dist(caso));
  await page.goto(`${ORIGEN}/`);
}

async function jsonLd(page: Page): Promise<unknown> {
  const bloques = await page.locator('script[type="application/ld+json"]').allTextContents();
  expect(bloques).toHaveLength(1);
  return JSON.parse(bloques[0]);
}

/** Cada fila como se lee, con los espacios y los saltos de línea en uno solo. */
async function filas(page: Page, seccion: string): Promise<string[]> {
  const textos = await page.locator(`${seccion} .negocio__fila`).allInnerTexts();
  return textos.map((texto) => texto.replace(/\s+/g, ' ').trim());
}

/** Las secciones que ponen los datos, en el orden en que salen antes de #contacto. */
function piezas(page: Page): Promise<string[]> {
  return page
    .locator('main > section:not(#contacto)')
    .evaluateAll((secciones) => secciones.map(({ id }) => id));
}

function meta(page: Page, propiedad: string): Promise<string[]> {
  return page
    .locator(`meta[property="${propiedad}"]`)
    .evaluateAll((etiquetas) => etiquetas.map((una) => una.getAttribute('content') ?? ''));
}

test('P1. La barbería muestra sus servicios, su horario y su dirección', async ({ page }) => {
  await abrir(page, 'barberia');
  expect(await piezas(page)).toEqual(['precios', 'horario', 'ubicacion']);
  await expect(page.locator('main > section:not(#contacto) > h2')).toHaveText([
    'Precios',
    'Horario',
    'Dónde estamos',
  ]);
  expect(await filas(page, '#precios')).toEqual([
    'Corte $20.000 40 minutos',
    'Corte y barba $32.000 60 minutos',
    'Barba $15.000 25 minutos',
    'Corte de niño $18.000 40 minutos, hasta 10 años',
    'Cejas $8.000 10 minutos',
  ]);
  expect(await filas(page, '#horario')).toEqual([
    'Martes a sábado 9:00 a. m. a 7:30 p. m.',
    'Domingo 9:00 a. m. a 1:00 p. m.',
    'Lunes Cerrado',
  ]);
  await expect(page.locator('#ubicacion p')).toHaveText([
    'Calle 00 # 00-00, barrio de ejemplo',
    'Neiva, Huila',
  ]);
  await expect(page.locator('#ubicacion address p')).toHaveCount(2);
  expect(await jsonLd(page)).toStrictEqual(JSONLD_BARBERIA);
});

test('P2. El restaurante muestra su carta, los festivos y la zona', async ({ page }) => {
  await abrir(page, 'restaurante');
  expect(await piezas(page)).toEqual(['precios', 'horario', 'ubicacion']);
  expect(await filas(page, '#precios')).toEqual([
    'Asado huilense $34.000 con insulso, arepa y yuca',
    'Asado para compartir $95.000 para 3 personas',
    'Costilla al horno de leña $36.000',
    'Sancocho de gallina $32.000 solo los domingos',
    'Plato infantil $18.000',
    'Envueltos de maíz $8.000 2 unidades',
    'Jugo de cholupa $9.000',
    'Limonada de panela $16.000 la jarra',
  ]);
  // Sin duración ni detalle no queda una nota vacía.
  await expect(page.locator('.negocio__nota')).toHaveCount(5);
  expect(await filas(page, '#horario')).toEqual([
    'Viernes a domingo y festivos 11:30 a. m. a 5:00 p. m.',
    'Lunes a jueves Cerrado',
  ]);
  await expect(page.locator('#ubicacion p')).toHaveText([
    'Kilómetro 0 vía de ejemplo',
    'Neiva, Huila',
    'a las afueras de Neiva',
  ]);
  await expect(page.locator('#ubicacion address p')).toHaveCount(2);
  expect(await jsonLd(page)).toStrictEqual(JSONLD_RESTAURANTE);
});

test.describe('enlaces de contacto', () => {
  // El README deja quitar el formulario con toda la sección, y los enlaces se van con ella.
  test.skip(!TIENE_CONTACTO, 'La portada de este sitio no tiene la sección #contacto.');

  const enlaces = (page: Page) => page.locator('#contacto > .negocio__enlaces a');

  test('P3. Salen solo el WhatsApp y el correo que hay, y el WhatsApp abre otra pestaña', async ({
    page,
  }) => {
    await abrir(page, 'barberia');
    await expect(enlaces(page)).toHaveText(['WhatsApp: 300 000 0000 (abre en una pestaña nueva)']);
    await expect(enlaces(page)).toHaveAttribute(
      'href',
      'https://wa.me/573000000000?text=Hola%2C%20quiero%20m%C3%A1s%20informaci%C3%B3n.',
    );
    await expect(enlaces(page)).toHaveAttribute('target', '_blank');
    await expect(enlaces(page)).toHaveAttribute('rel', 'noopener');
    await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);

    await page.unrouteAll();
    await abrir(page, 'restaurante');
    await expect(enlaces(page)).toHaveText([
      'WhatsApp: 300 000 0001 (abre en una pestaña nueva)',
      'Correo: hola@ejemplo.com',
    ]);
    await expect(enlaces(page).nth(1)).toHaveAttribute('href', 'mailto:hola@ejemplo.com');

    await page.unrouteAll();
    await abrir(page, 'medias');
    await expect(enlaces(page)).toHaveText(['Correo: citas@ejemplo.com']);
  });

  for (const ancho of [360, 768, 1440]) {
    test(`P3. A ${ancho} px los enlaces miden al menos 44 px de alto`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await abrir(page, 'restaurante');
      await expect(enlaces(page)).toHaveCount(2);
      for (const enlace of await enlaces(page).all()) {
        expect((await enlace.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await expect(page.locator('#contacto > link[rel="stylesheet"]')).toHaveCount(1);
      await expect(page.locator('#contacto > ul')).toHaveCSS('list-style-type', 'none');
    });
  }
});

test('P4. Sin datos solo queda el contacto: ni piezas, ni etiquetas, ni estilos, ni scripts', async ({
  page,
}) => {
  await abrir(page, 'vacio');
  expect(await piezas(page)).toEqual([]);
  await expect(page.locator('main > :not(#contacto)')).toHaveCount(2);
  await expect(page.locator('[class*="negocio"]')).toHaveCount(0);
  await expect(page.locator('body link')).toHaveCount(0);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);
  await expect(page.locator('script[src*="Horario"]')).toHaveCount(0);
  await expect(page.locator('meta[property^="og:image"]')).toHaveCount(0);
  await expect(page.locator('link[rel*="icon"]')).toHaveCount(0);
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary');
  expect(await meta(page, 'og:site_name')).toEqual(['Negocio sin datos']);
});

test('P5. Con datos a medias sale solo lo que hay, y los textos raros se ven tal cual', async ({
  page,
}) => {
  await abrir(page, 'medias');
  expect(await piezas(page)).toEqual(['precios', 'ubicacion']);
  expect(await filas(page, '#precios')).toEqual([
    'Revisión $50.000',
    'Niños "al día" & </script><b>Cía.</b> $90.000 1 minuto, con "flúor" & </script><b>sin dolor</b>',
  ]);
  await expect(page.locator('#ubicacion p')).toHaveText(['Neiva, Huila']);
  await expect(page.locator('a[href*="wa.me"]')).toHaveCount(0);

  await expect(page.locator('b')).toHaveCount(0);
  await expect(page.locator('.pie')).toContainText(NOMBRE_RARO);
  expect(await meta(page, 'og:site_name')).toEqual([NOMBRE_RARO]);
  expect(await jsonLd(page)).toStrictEqual({
    '@context': 'https://schema.org',
    '@type': 'Dentist',
    name: 'Niños "al día" & </script><b>Cía.</b>',
    url: 'https://ejemplo.com/',
    address: {
      '@type': 'PostalAddress',
      addressLocality: 'Neiva',
      addressRegion: 'Huila',
      addressCountry: 'CO',
    },
    priceRange: '$50.000 a $90.000',
    currenciesAccepted: 'COP',
    makesOffer: [
      { '@type': 'Offer', name: 'Revisión', price: 50000, priceCurrency: 'COP' },
      {
        '@type': 'Offer',
        name: 'Niños "al día" & </script><b>Cía.</b>',
        description: 'con "flúor" & </script><b>sin dolor</b>',
        price: 90000,
        priceCurrency: 'COP',
      },
    ],
  });
});

test('P6. Con solo la dirección o solo la zona, la ubicación no deja huecos', async ({ page }) => {
  const minimo = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: 'Negocio sin datos',
    url: 'https://ejemplo.com/',
  };
  await abrir(page, 'soloDireccion');
  expect(await piezas(page)).toEqual(['ubicacion']);
  await expect(page.locator('#ubicacion address p')).toHaveText(['Carrera 0 # 0-00']);
  await expect(page.locator('#ubicacion p')).toHaveCount(1);
  await expect(page.locator('.negocio__enlaces')).toHaveCount(0);
  expect(await jsonLd(page)).toStrictEqual({
    ...minimo,
    address: { '@type': 'PostalAddress', streetAddress: 'Carrera 0 # 0-00', addressCountry: 'CO' },
  });

  await page.unrouteAll();
  await abrir(page, 'soloZona');
  expect(await piezas(page)).toEqual(['ubicacion']);
  await expect(page.locator('#ubicacion p')).toHaveText(['a la entrada del pueblo']);
  await expect(page.locator('address')).toHaveCount(0);
  expect(await jsonLd(page)).toStrictEqual(minimo);
});

test('P7. Ninguna página deja a la vista un null, un undefined ni un elemento de texto vacío', async ({
  page,
}) => {
  for (const caso of Object.keys(CASOS) as Caso[]) {
    await page.unrouteAll();
    await abrir(page, caso);
    const main = page.locator('main');
    await expect(main, caso).not.toContainText(/null|undefined|NaN|\[object/);
    const vacios = await page
      .locator('main :is(h1, h2, h3, li, dt, dd, ul, dl, address, a), .negocio :is(p, span):not([hidden])')
      .evaluateAll((elementos) =>
        elementos.filter((uno) => !uno.textContent?.trim()).map((uno) => uno.outerHTML),
      );
    expect(vacios, caso).toEqual([]);
  }
});

test('P8. La imagen para redes sale en la portada y los íconos en todas las páginas', () => {
  const DOS_ICONOS =
    '<link rel="icon" href="/icono.png" type="image/png" sizes="96x96"><link rel="apple-touch-icon" href="/icono-apple.png" sizes="180x180">';
  const IMAGEN = [
    '<meta property="og:image" content="https://ejemplo.com/redes.jpg">',
    '<meta property="og:image:width" content="1200">',
    '<meta property="og:image:height" content="630">',
    '<meta property="og:image:alt" content="Silla de barbero verde junto a un letrero que dice Barbería Bahareque">',
    '<meta name="twitter:card" content="summary_large_image">',
  ];
  const paginas = readdirSync(dist('barberia'), { recursive: true, encoding: 'utf8' })
    .map((archivo) => archivo.replaceAll('\\', '/'))
    .filter((archivo) => archivo.endsWith('.html'));
  expect(paginas).toEqual(
    expect.arrayContaining(['index.html', '404.html', 'legal/terminos/index.html']),
  );
  for (const pagina of paginas) {
    const html = readFileSync(path.join(dist('barberia'), pagina), 'utf8');
    expect(html, pagina).toContain(DOS_ICONOS);
    expect(html, pagina).toContain('<meta property="og:site_name" content="Barbería Bahareque">');
    if (pagina === 'index.html') {
      for (const etiqueta of IMAGEN) expect(html).toContain(etiqueta);
    } else {
      expect(html, pagina).not.toContain('og:image');
      expect(html, pagina).not.toContain('application/ld+json');
    }
  }
});

test.describe('abierto ahora', () => {
  // El 15 de enero de 2027 es viernes: el restaurante abre de 11:30 a 5:00.
  const viernes = (hora: string) => new Date(`2027-01-15T${hora}-05:00`);
  const ABIERTO = 'Abierto ahora, hasta las 5:00 p. m.';
  const POR_ABRIR = 'Cerrado ahora. Abrimos hoy a las 11:30 a. m.';
  const YA_CERRO = 'Cerrado ahora. Abrimos mañana a las 11:30 a. m.';

  for (const timezoneId of ['America/Bogota', 'Asia/Tokyo']) {
    test.describe(timezoneId, () => {
      test.use({ timezoneId });

      for (const [hora, texto] of [
        ['11:29:59', POR_ABRIR],
        ['11:30:00', ABIERTO],
        ['16:59:59', ABIERTO],
        ['17:00:00', YA_CERRO],
      ]) {
        test(`P9. A las ${hora} de Bogotá dice "${texto}"`, async ({ page }) => {
          await page.clock.setFixedTime(viernes(hora));
          await abrir(page, 'restaurante');
          await expect(page.locator('[data-abierto-ahora]')).toBeVisible();
          await expect(page.locator('[data-abierto-ahora]')).toHaveText(texto);
          await expect(page.locator('[data-abierto-ahora]')).not.toHaveAttribute('aria-live');
        });
      }
    });
  }

  for (const [antes, textoAntes, textoDespues] of [
    ['11:29:45', POR_ABRIR, ABIERTO],
    ['16:59:45', ABIERTO, YA_CERRO],
  ]) {
    test(`P10. Abierta desde las ${antes}, la página cambia sola en medio minuto`, async ({
      page,
    }) => {
      await page.clock.install({ time: viernes(antes) });
      await abrir(page, 'restaurante');
      await expect(page.locator('[data-abierto-ahora]')).toHaveText(textoAntes);
      await page.clock.runFor(30_000);
      await expect(page.locator('[data-abierto-ahora]')).toHaveText(textoDespues);
    });
  }

  test('P11. Con abiertoAhora en false no hay aviso ni script', async ({ page }) => {
    await abrir(page, 'barberia');
    await expect(page.locator('#horario')).toBeVisible();
    await expect(page.locator('[data-abierto-ahora]')).toHaveCount(0);
    await expect(page.locator('script[src*="Horario"]')).toHaveCount(0);
    // El mismo selector sí encuentra el script donde debe estar.
    await page.unrouteAll();
    await abrir(page, 'restaurante');
    await expect(page.locator('script[src*="Horario"]')).toHaveCount(1);
  });

  test.describe('sin JavaScript', () => {
    test.use({ javaScriptEnabled: false });

    test('P12. El aviso no ocupa espacio y el horario se lee', async ({ page }) => {
      await abrir(page, 'restaurante');
      await expect(page.locator('[data-abierto-ahora]')).toHaveCount(1);
      expect(await page.locator('[data-abierto-ahora]').boundingBox()).toBeNull();
      expect(await filas(page, '#horario')).toHaveLength(2);
    });
  });
});

for (const caso of ['barberia', 'restaurante'] as const) {
  for (const ancho of [360, 768, 1440]) {
    test(`P13. ${caso} a ${ancho} px: sin desborde y sin fallas de accesibilidad`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await abrir(page, caso);
      const desborde = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(desborde).toBe(0);

      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(
        violations.filter(({ impact }) => impact === 'serious' || impact === 'critical'),
      ).toEqual([]);
    });
  }
}

test('P14. Cada pieza trae sus estilos, y la política de seguridad los deja cargar', async ({
  page,
}) => {
  const bloqueos: string[] = [];
  page.on('console', (mensaje) => {
    if (mensaje.text().includes('Content Security Policy')) bloqueos.push(mensaje.text());
  });
  await servir(page, dist('restaurante'));
  const respuesta = await page.goto(`${ORIGEN}/`);
  expect(respuesta!.headers()['content-security-policy']).toContain("default-src 'self'");
  await expect(page.locator('[data-abierto-ahora]')).toBeVisible();

  for (const pieza of ['#precios', '#horario', '#ubicacion']) {
    await expect(page.locator(`${pieza} > link[rel="stylesheet"]`), pieza).toHaveCount(1);
    await expect(page.locator(pieza), pieza).toHaveCSS('display', 'grid');
    await expect(page.locator(pieza), pieza).toHaveCSS('padding', '24px 16px');
  }
  await expect(page.locator('#ubicacion address')).toHaveCSS('font-style', 'normal');
  expect(bloqueos).toEqual([]);
});

test('P15. Un dato mal escrito detiene el build y el mensaje nombra el archivo y el campo', async () => {
  test.setTimeout(400_000);
  const horario = {
    ...BARBERIA.horario!,
    dias: { ...BARBERIA.horario!.dias, domingo: [{ abre: '9:00', cierra: '13:00' }] },
  };
  const casos: Array<[Partial<Negocio>, readonly Precio[], string]> = [
    [{ whatsapp: '3000000000' }, [], 'src/lib/negocio.ts, campo "whatsapp": El número'],
    [{ direccion: '' }, [], 'src/lib/negocio.ts, campo "direccion": "" no sirve'],
    [{ ciudad: ' Neiva' }, [], 'src/lib/negocio.ts, campo "ciudad": " Neiva" no sirve'],
    [{ zona: 'al sur ' }, [], 'src/lib/negocio.ts, campo "zona": "al sur " no sirve'],
    [
      { correo: 'hola.ejemplo.com' },
      [],
      'src/lib/negocio.ts, campo "correo": "hola.ejemplo.com" está mal escrito',
    ],
    [{ horario }, [], 'src/lib/negocio.ts, campo "horario": El horario del domingo'],
    [
      {},
      [{ id: 'corte', nombre: 'Corte', detalle: null, precio: 0 }],
      'src/lib/precios.json: el elemento "corte" (posición 1), campo "precio": debe ser',
    ],
  ];
  await porTandas(casos, async ([cambio, precios, mensaje]) => {
    const copia = crearCopia();
    try {
      const { estado, salida } = await copia.compilar({ ...BARBERIA, ...cambio }, precios);
      // En Windows, Node a veces se cae al salir con error y no devuelve 1.
      expect(estado, `${mensaje}\n${salida}`).not.toBe(0);
      expect(salida).toContain(mensaje);
    } finally {
      copia.borrar();
    }
  });
});
