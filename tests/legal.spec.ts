import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  DESCRIPCIONES_LEGALES,
  DOCUMENTOS,
  elegirVigente,
  esProblemaTituloLegalPermitido,
  fechaHoyBogota,
  fechaLegalDelBuild,
  fechaValida,
  formatearFechaLarga,
  leerArchivosLegales,
  problemasFrenoFinal,
  resaltarMarcas,
  tituloPaginaLegal,
  validarFechasCrudas,
  validarVersionesUnicas,
  versionVigente,
  versionesAnteriores,
  versionesPublicadas,
} from '../src/lib/legal.ts';
import { revisarSeo } from '../src/lib/revision-seo.ts';
import type { DetalleTitulo, ProblemaSeo } from '../src/lib/revision-seo.ts';
import { negocio, SITIO_DE_MUESTRA } from '../src/lib/negocio.ts';
import { esquemaLegal } from '../src/components/legal/esquema.ts';

const RAIZ = process.cwd();
const TEST_RESULTS = path.resolve(RAIZ, 'test-results');
const CARPETA_LEGAL_REAL = path.join(RAIZ, 'src', 'content', 'legal');
const MESES_LARGOS = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;

const PAGINAS = [
  {
    documento: 'terminos',
    titulo: 'Términos y condiciones',
    enlacePie: 'Términos y condiciones',
  },
  {
    documento: 'datos-personales',
    titulo: 'Política de tratamiento de datos personales y privacidad',
    enlacePie: 'Tratamiento de datos personales',
  },
  {
    documento: 'cookies',
    titulo: 'Política de cookies',
    enlacePie: 'Política de cookies',
  },
  {
    documento: 'reembolso',
    titulo: 'Política de reembolso y retracto',
    enlacePie: 'Reembolso y retracto',
  },
] as const;

interface VersionReal {
  archivo: string;
  version: number;
  vigencia: string;
}

function hoyEnBogota(): string {
  const partes = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const valor = (tipo: string): string =>
    partes.find((parte) => parte.type === tipo)?.value ?? '';
  return `${valor('year')}-${valor('month')}-${valor('day')}`;
}

function fechaLargaPropia(fecha: string): string {
  const [anio, mes, dia] = fecha.split('-');
  return `${Number(dia)} de ${MESES_LARGOS[Number(mes) - 1]} de ${anio}`;
}

function leerVersionReal(documento: string, archivo: string): VersionReal {
  const contenido = readFileSync(
    path.join(CARPETA_LEGAL_REAL, documento, archivo),
    'utf8',
  ).replace(/\r\n/g, '\n');
  const version = /^version:\s*(\d+)\s*$/m.exec(contenido)?.[1];
  const vigencia = /^vigencia:\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(contenido)?.[1];
  if (!version || !vigencia) {
    throw new Error(`No se pudo leer version y vigencia de src/content/legal/${documento}/${archivo}.`);
  }
  return { archivo, version: Number(version), vigencia };
}

function versionesReales(documento: string): VersionReal[] {
  const carpeta = path.join(CARPETA_LEGAL_REAL, documento);
  if (!existsSync(carpeta)) return [];
  return readdirSync(carpeta)
    .filter((archivo) => /^v\d+\.md$/.test(archivo))
    .map((archivo) => leerVersionReal(documento, archivo))
    .sort((a, b) => a.version - b.version);
}

function paginasDelSitio(): Array<(typeof PAGINAS)[number]> {
  const publicados = new Set<string>();
  for (const entrada of readdirSync(CARPETA_LEGAL_REAL, { withFileTypes: true })) {
    if (!entrada.isDirectory()) continue;
    const carpeta = path.join(CARPETA_LEGAL_REAL, entrada.name);
    if (
      readdirSync(carpeta, { withFileTypes: true }).some(
        (archivo) => archivo.isFile() && /^v\d+\.md$/.test(archivo.name),
      )
    ) {
      publicados.add(entrada.name);
    }
  }
  for (const obligatorio of ['terminos', 'datos-personales', 'cookies']) {
    expect(publicados.has(obligatorio), `${obligatorio} debe tener un v<n>.md`).toBe(true);
  }
  return PAGINAS.filter((pagina) => publicados.has(pagina.documento));
}

function versionesEnVigor(documento: string, hoy = hoyEnBogota()): VersionReal[] {
  return versionesReales(documento).filter((version) => version.vigencia <= hoy);
}

function versionVigenteReal(documento: string, hoy = hoyEnBogota()): VersionReal {
  const enVigor = versionesEnVigor(documento, hoy);
  const vigente = [...enVigor].sort((a, b) => b.version - a.version)[0];
  if (!vigente) {
    throw new Error(`El documento ${documento} no tiene versión vigente el ${hoy}.`);
  }
  return vigente;
}

function lineaDeVersion(version: VersionReal): string {
  return `Versión ${version.version} · Vigente desde el ${fechaLargaPropia(version.vigencia)}`;
}

function rutaRelativa(rutaAbsoluta: string): string {
  return path.relative(RAIZ, rutaAbsoluta).split(path.sep).join('/');
}

function ejecutarBuild(
  comando: string,
  variables: Record<string, string | undefined>,
): { estado: number | null; salida: string } {
  const env: Record<string, string | undefined> = { ...process.env };
  env.SITIO_URL = 'https://ejemplo.com';
  delete env.SITIO_DEMO;
  delete env.SITIO_PRUEBAS;
  delete env.SITIO_PRUEBA_SEO;
  delete env.SITIO_FINAL;
  delete env.LEGAL_ORIGEN_PRUEBAS;
  for (const [clave, valor] of Object.entries(variables)) {
    if (valor === undefined) {
      delete env[clave];
    } else {
      env[clave] = valor;
    }
  }
  const resultado = spawnSync(comando, {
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

function crearCopiaLegal(nombre: string): { carpeta: string; origen: string } {
  const carpeta = path.join(TEST_RESULTS, nombre);
  rmSync(carpeta, { recursive: true, force: true });
  mkdirSync(carpeta, { recursive: true });
  const origen = path.join(carpeta, 'legal');
  cpSync(path.join(RAIZ, 'tests', 'fixtures', 'legal'), origen, { recursive: true });
  return { carpeta, origen };
}

function crearCopiaLimpiaV1(nombre: string): { carpeta: string; origen: string } {
  const copia = crearCopiaLegal(nombre);
  for (const documento of DOCUMENTOS) {
    const carpetaDocumento = path.join(copia.origen, documento);
    for (const archivo of readdirSync(carpetaDocumento)) {
      if (/^v\d+\.md$/.test(archivo)) {
        rmSync(path.join(carpetaDocumento, archivo), { force: true });
      }
    }
    const original = readFileSync(
      path.join(RAIZ, 'tests', 'fixtures', 'legal', documento, 'v1.md'),
      'utf8',
    ).replace(/\r\n/g, '\n');
    const v1 = original
      .replace(/^vigencia: .*$/m, 'vigencia: 2025-01-01')
      .replace(/^borrador: true$/m, 'borrador: false')
      .replace(/\[\[(?:PENDIENTE|EJEMPLO):\s*([\s\S]*?)\]\]/gi, '$1');
    writeFileSync(path.join(carpetaDocumento, 'v1.md'), v1, 'utf8');
  }
  return copia;
}

function contenidoTerminos(numero: number, vigencia: string, borrador: boolean, extra = ''): string {
  const base = readFileSync(
    path.join(RAIZ, 'tests', 'fixtures', 'legal', 'terminos', 'v1.md'),
    'utf8',
  )
    .replace(/\r\n/g, '\n')
    .replace(/^version: \d+$/m, `version: ${numero}`)
    .replace(/^vigencia: .*$/m, `vigencia: ${vigencia}`)
    .replace(/^borrador: .*$/m, `borrador: ${borrador ? 'true' : 'false'}`)
    .replace(/\[\[(?:PENDIENTE|EJEMPLO):\s*([\s\S]*?)\]\]/gi, '$1');
  return extra === '' ? base : `${base}\n${extra}\n`;
}

function prepararCopiaLimpia(nombre: string): { carpeta: string; origen: string } {
  const copia = crearCopiaLegal(nombre);
  for (const documento of DOCUMENTOS) {
    const carpetaDocumento = path.join(copia.origen, documento);
    const rutaV1 = path.join(carpetaDocumento, 'v1.md');
    const original = readFileSync(rutaV1, 'utf8').replace(/\r\n/g, '\n');
    // La anterior también limpia: el sitio final la publica y el freno la revisa.
    const v1 = original
      .replace(/^vigencia: .*$/m, 'vigencia: 2025-01-01')
      .replace(/^borrador: true$/m, 'borrador: false')
      .replace(/\[\[(?:PENDIENTE|EJEMPLO):\s*([\s\S]*?)\]\]/g, '$1');
    writeFileSync(rutaV1, v1, 'utf8');
    const v2 = original
      .replace(/^version: \d+$/m, 'version: 2')
      .replace(/^vigencia: .*$/m, 'vigencia: 2025-12-19')
      .replace(/^borrador: true$/m, 'borrador: false')
      .replace(/\[\[(?:PENDIENTE|EJEMPLO):\s*([\s\S]*?)\]\]/g, '$1');
    writeFileSync(path.join(carpetaDocumento, 'v2.md'), v2, 'utf8');
  }
  return copia;
}

async function enfocarConTab(page: Page, nombre: string, etiquetaEsperada: string): Promise<void> {
  for (let intento = 0; intento < 25; intento += 1) {
    await page.keyboard.press('Tab');
    const activo = await page.evaluate(() => {
      const elemento = document.activeElement as HTMLElement | null;
      if (!elemento) return null;
      const estilo = getComputedStyle(elemento);
      return {
        etiqueta: elemento.tagName.toLowerCase(),
        texto: (elemento.textContent ?? '').replace(/\s+/g, ' ').trim(),
        aria: elemento.getAttribute('aria-label') ?? '',
        estiloBorde: estilo.outlineStyle,
        anchoBorde: estilo.outlineWidth,
      };
    });
    if (activo === null) continue;
    const nombreVisible = activo.texto !== '' ? activo.texto : activo.aria;
    if (nombreVisible === nombre) {
      expect(activo.etiqueta, `etiqueta de ${nombre}`).toBe(etiquetaEsperada);
      expect(activo.estiloBorde, `foco visible en ${nombre}`).not.toBe('none');
      expect(activo.anchoBorde, `foco visible en ${nombre}`).not.toBe('0px');
      return;
    }
  }
  throw new Error(`No se llegó con Tab a "${nombre}".`);
}

test('1. Las cuatro páginas vigentes responden 200 con su h1, versión, título, descripción y canonical', async ({
  page,
}) => {
  const paginas = paginasDelSitio();
  const hoy = hoyEnBogota();
  for (const pagina of paginas) {
    const url = `/legal/${pagina.documento}/`;
    const respuesta = await page.goto(url);
    expect(respuesta?.status(), url).toBe(200);

    const tituloConSufijo = `${pagina.titulo} | ${negocio.nombre}`;
    await expect(page, `título de ${pagina.documento}`).toHaveTitle(
      tituloConSufijo.length <= 70 ? tituloConSufijo : pagina.titulo,
    );

    await expect(page.locator('h1')).toHaveCount(1);
    await expect(page.locator('h1')).toHaveText(pagina.titulo);

    const enVigor = versionesEnVigor(pagina.documento, hoy);
    const vigente = versionVigenteReal(pagina.documento, hoy);
    const archivoVigente = `v${vigente.version}.md`;
    expect(
      existsSync(path.join(CARPETA_LEGAL_REAL, pagina.documento, archivoVigente)),
      `debe existir ${archivoVigente}`,
    ).toBe(true);
    const vigenciaArchivo = leerVersionReal(pagina.documento, archivoVigente).vigencia;
    expect(vigenciaArchivo, `${archivoVigente} vigencia`).toBe(vigente.vigencia);
    await expect(
      page.getByText(lineaDeVersion(vigente), { exact: true }),
    ).toBeVisible();

    const descripcion = await page.locator('meta[name="description"]').getAttribute('content');
    expect(descripcion, `descripción de ${pagina.documento}`).not.toBeNull();
    expect(descripcion!.length, `descripción de ${pagina.documento}`).toBeGreaterThanOrEqual(70);
    expect(descripcion!.length, `descripción de ${pagina.documento}`).toBeLessThanOrEqual(160);

    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `https://ejemplo.com/legal/${pagina.documento}/`,
    );
    if (SITIO_DE_MUESTRA) {
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        'content',
        'noindex, nofollow',
      );
    } else {
      await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
    }
    await expect(page.getByText('Esta versión ya no está vigente.', { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('heading', { name: 'Versiones anteriores' }),
    ).toHaveCount(enVigor.length > 1 ? 1 : 0);

    await expect(page.locator('header.legal-barra a[href="/"]')).toHaveCount(2);
    await expect(page.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '/');
    await expect(page.locator('footer.pie')).toBeVisible();

    const descargar = page.getByRole('link', { name: 'Descargar' });
    await expect(descargar).toHaveAttribute(
      'href',
      `/legal/${pagina.documento}/${archivoVigente}`,
    );
    await expect(descargar).toHaveAttribute('download', '');
    await expect(page.getByRole('button', { name: 'Imprimir' })).toBeVisible();

    const orden = await page.evaluate(() => {
      const h1 = document.querySelector('h1');
      const version = document.querySelector('.legal-version');
      const acciones = document.querySelector('.legal-acciones');
      if (!h1 || !version || !acciones) return false;
      return (
        (h1.compareDocumentPosition(version) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 &&
        (version.compareDocumentPosition(acciones) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
      );
    });
    expect(orden, `orden de h1, versión y acciones en ${url}`).toBe(true);
  }
});

test('2. Las páginas fechadas responden 200 con noindex y sin canonical; aviso de privacidad no tiene página', async ({
  page,
  request,
}) => {
  const paginas = paginasDelSitio();
  const hoy = hoyEnBogota();
  for (const pagina of paginas) {
    const enVigor = versionesEnVigor(pagina.documento, hoy);
    const vigente = versionVigenteReal(pagina.documento, hoy);
    for (const version of enVigor) {
      const url = `/legal/${pagina.documento}/${version.vigencia}/`;
      const respuesta = await page.goto(url);
      expect(respuesta?.status(), url).toBe(200);
      await expect(page.locator('h1')).toHaveText(pagina.titulo);
      await expect(page.getByText(lineaDeVersion(version), { exact: true })).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
        'content',
        'noindex, nofollow',
      );
      await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
      await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);
      const aviso = page.getByText('Esta versión ya no está vigente.', { exact: true });
      if (version.version === vigente.version) {
        await expect(aviso).toHaveCount(0);
      } else {
        await expect(aviso).toBeVisible();
      }
    }
    for (const futura of versionesReales(pagina.documento).filter(
      (version) => version.vigencia > hoy,
    )) {
      const url = `/legal/${pagina.documento}/${futura.vigencia}/`;
      const respuesta = await request.get(url);
      expect(respuesta.status(), `${url} con vigencia futura`).toBe(404);
    }
  }

  const ausente = await request.get('/legal/aviso-privacidad/');
  expect(ausente.status()).toBe(404);

  const sitemapRespuesta = await request.get('/sitemap-0.xml');
  expect(sitemapRespuesta.status()).toBe(200);
  const sitemap = await sitemapRespuesta.text();
  for (const pagina of paginas) {
    expect(sitemap).toContain(`<loc>https://ejemplo.com/legal/${pagina.documento}/</loc>`);
  }
  expect(sitemap).not.toMatch(/\/legal\/[\w-]+\/\d{4}-\d{2}-\d{2}\//);
});

test('3. Desde el pie de / se llega a cada documento legal y ninguno da 404', async ({
  page,
  request,
}) => {
  const paginas = paginasDelSitio();
  await page.goto('/');
  const enlaces = page.locator('footer.pie a[href^="/legal/"]');
  await expect(enlaces).toHaveCount(paginas.length);
  const hrefs = await enlaces.evaluateAll((elementos) =>
    elementos.map((elemento) => elemento.getAttribute('href')),
  );
  expect(hrefs).toEqual(paginas.map((pagina) => `/legal/${pagina.documento}`));

  for (const href of hrefs) {
    const respuesta = await request.get(href!);
    expect(respuesta.status(), href!).toBe(200);
  }

  for (const indice of [1, paginas.length - 1]) {
    await page.goto('/');
    const enlace = page.locator('footer.pie a[href^="/legal/"]').nth(indice);
    await expect(enlace).toHaveText(paginas[indice].enlacePie);
    const esperaRespuesta = page.waitForResponse(
      (respuesta) =>
        respuesta.request().resourceType() === 'document' && respuesta.url().includes('/legal/'),
    );
    await enlace.click();
    const respuesta = await esperaRespuesta;
    expect(respuesta.status(), `clic en ${paginas[indice].documento}`).toBe(200);
    await expect(page.locator('h1')).toHaveText(paginas[indice].titulo);
  }
});

test('4. El .md de cada versión responde 200 y su SHA-256 coincide con el archivo y con vigentes.mjs', async ({
  request,
}) => {
  const paginas = paginasDelSitio();
  const hoy = hoyEnBogota();
  mkdirSync(TEST_RESULTS, { recursive: true });
  const salida = path.join(TEST_RESULTS, 'legal-vigentes-prueba.json');
  rmSync(salida, { force: true });
  try {
    const script = spawnSync(
      process.execPath,
      ['scripts/vigentes.mjs', '--salida', salida],
      { cwd: RAIZ, encoding: 'utf8' },
    );
    expect(script.status, `${script.stdout}\n${script.stderr}`).toBe(0);
    const vigentes = JSON.parse(readFileSync(salida, 'utf8')) as {
      documentos: Record<string, { version: number; vigencia: string; huella: string }>;
    };

    for (const pagina of paginas) {
      const documento = pagina.documento;
      const carpeta = path.join(CARPETA_LEGAL_REAL, documento);
      const versiones = versionesReales(documento);
      expect(versiones.length, documento).toBeGreaterThan(0);

      for (const version of versiones) {
        const url = `/legal/${documento}/${version.archivo}`;
        const respuesta = await request.get(url);
        if (version.vigencia <= hoy) {
          expect(respuesta.status(), url).toBe(200);
          const tipo = (respuesta.headers()['content-type'] ?? '').toLowerCase();
          expect(tipo, url).toContain('text/markdown');

          const cuerpo = await respuesta.body();
          const huellaRespuesta = createHash('sha256').update(cuerpo).digest('hex');
          const fuente = readFileSync(path.join(carpeta, version.archivo), 'utf8').replace(
            /\r\n/g,
            '\n',
          );
          const huellaArchivo = createHash('sha256').update(fuente, 'utf8').digest('hex');
          expect(huellaRespuesta, `${url} frente al archivo`).toBe(huellaArchivo);
        } else {
          expect(respuesta.status(), `${url} con vigencia futura`).toBe(404);
        }
      }

      const vigente = versionVigenteReal(documento, hoy);
      const fuenteVigente = readFileSync(
        path.join(carpeta, vigente.archivo),
        'utf8',
      ).replace(/\r\n/g, '\n');
      const huellaVigente = createHash('sha256')
        .update(fuenteVigente, 'utf8')
        .digest('hex');
      expect(vigentes.documentos[documento], `${documento} en vigentes.mjs`).toBeDefined();
      expect(vigentes.documentos[documento].version, `${documento} versión vigente`).toBe(
        vigente.version,
      );
      expect(vigentes.documentos[documento].huella, `${documento} huella vigente`).toBe(
        huellaVigente,
      );
    }
  } finally {
    rmSync(salida, { force: true });
  }
});

test('5. Las marcas PENDIENTE y EJEMPLO se muestran resaltadas sin corchetes', async ({ page }) => {
  test.setTimeout(120_000);
  const salida = path.join(TEST_RESULTS, 'legal-marcas-fixture');
  rmSync(salida, { recursive: true, force: true });
  try {
    const build = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salida)}`, {
      LEGAL_ORIGEN_PRUEBAS: 'tests/fixtures/legal',
    });
    expect(build.estado, build.salida).toBe(0);
    const htmlFixture = readFileSync(
      path.join(salida, 'legal', 'datos-personales', 'index.html'),
      'utf8',
    );
    await page.setContent(htmlFixture, { waitUntil: 'domcontentloaded' });
    const marcas = page.locator('mark.legal-marca');
    await expect(marcas).toHaveCount(17);
    const textos = await marcas.allTextContents();
    for (const texto of textos) {
      expect(texto).toMatch(/^(Pendiente|Ejemplo): \S/);
    }
    await expect(marcas.first()).toContainText(
      'Pendiente: nombre de la persona natural o razón social de la empresa',
    );
    const visibleFixture = await page.locator('main').innerText();
    expect(visibleFixture).not.toContain('[[');
    expect(visibleFixture).not.toContain(']]');
  } finally {
    rmSync(salida, { recursive: true, force: true });
  }

  for (const pagina of paginasDelSitio()) {
    await page.goto(`/legal/${pagina.documento}/`);
    const visible = await page.locator('main').innerText();
    expect(visible, pagina.documento).not.toContain('[[');
    expect(visible, pagina.documento).not.toContain(']]');
  }

  const html = resaltarMarcas(
    '<p>Falta [[PENDIENTE: el correo]] y [[EJEMPLO: un precio de prueba]].</p>',
  );
  expect(html).toContain('<mark class="legal-marca">Pendiente: el correo</mark>');
  expect(html).toContain('<mark class="legal-marca">Ejemplo: un precio de prueba</mark>');
  expect(html).not.toContain('[[');
  expect(html).not.toContain(']]');

  const multilinea = resaltarMarcas('<p>[[EJEMPLO: dato\nen dos líneas]]</p>');
  expect(multilinea).toContain('<mark class="legal-marca">Ejemplo: dato\nen dos líneas</mark>');
});

test('6. Sin desborde horizontal a 360 y 1440 px, axe sin violaciones graves y teclado con foco visible', async ({
  page,
}) => {
  test.setTimeout(120_000);
  for (const pagina of paginasDelSitio()) {
    const url = `/legal/${pagina.documento}/`;
    for (const ancho of [360, 1440]) {
      await page.setViewportSize({ width: ancho, height: 800 });
      await page.goto(url);
      const sinDesborde = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(sinDesborde, `${url} a ${ancho}px no debe desbordar`).toBe(true);
    }

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(url);
    const resultado = await new AxeBuilder({ page }).analyze();
    const graves = resultado.violations.filter(
      (violacion) => violacion.impact === 'serious' || violacion.impact === 'critical',
    );
    expect(graves, `violaciones graves en ${url}`).toEqual([]);

    await page.goto(url);
    await enfocarConTab(page, 'Volver al inicio', 'a');
    await enfocarConTab(page, 'Imprimir', 'button');
    await enfocarConTab(page, 'Descargar', 'a');
  }
});

test('7. Las páginas legales no traen scripts en línea ni atributos on*, y Imprimir llama a window.print()', async ({
  page,
  request,
}) => {
  const paginas = paginasDelSitio();
  const hoy = hoyEnBogota();
  const urls = paginas.flatMap((pagina) => [
    `/legal/${pagina.documento}/`,
    ...versionesEnVigor(pagina.documento, hoy).map(
      (version) => `/legal/${pagina.documento}/${version.vigencia}/`,
    ),
  ]);
  for (const url of urls) {
    const respuesta = await request.get(url);
    expect(respuesta.status(), url).toBe(200);
    const html = await respuesta.text();
    const etiquetasScript = [...html.matchAll(/<script\b([^>]*)>/gi)];
    const sinSrc = etiquetasScript.filter((coincidencia) => !/\bsrc\s*=/i.test(coincidencia[1]));
    expect(sinSrc.map((coincidencia) => coincidencia[0]), `${url} sin scripts en línea`).toEqual(
      [],
    );
    expect(
      etiquetasScript.length,
      `${url} debe cargar el script de Imprimir desde un archivo`,
    ).toBeGreaterThan(0);
    const etiquetas = html.match(/<[^>]+>/g) ?? [];
    const conEvento = etiquetas.filter((etiqueta) => /\son[a-z][a-z0-9_-]*\s*=/i.test(etiqueta));
    expect(conEvento, `${url} sin atributos on*`).toEqual([]);
  }

  await page.goto('/legal/terminos/');
  await page.evaluate(() => {
    const ventana = window as Window & { __llamadasPrint?: number };
    ventana.__llamadasPrint = 0;
    ventana.print = () => {
      ventana.__llamadasPrint = (ventana.__llamadasPrint ?? 0) + 1;
    };
  });
  const boton = page.getByRole('button', { name: 'Imprimir' });
  await boton.click();
  await boton.click();
  const llamadas = await page.evaluate(
    () => (window as Window & { __llamadasPrint?: number }).__llamadasPrint,
  );
  expect(llamadas).toBe(2);
});

test('8. Con @media print solo se ven el título, la versión y el texto', async ({ page }) => {
  await page.goto('/legal/terminos/');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('header.legal-barra')).toBeHidden();
  await expect(page.locator('.legal-acciones')).toBeHidden();
  await expect(page.locator('footer.pie')).toBeHidden();
  await expect(page.locator('h1')).toBeVisible();
  await expect(
    page.getByText(lineaDeVersion(versionVigenteReal('terminos')), { exact: true }),
  ).toBeVisible();
  await expect(page.locator('.legal-lectura')).toBeVisible();
  await expect(page.locator('.legal-lectura p').first()).toBeVisible();
});

test('9. La vigencia elige la versión correcta en los límites de fecha y avisa si no hay vigente', () => {
  const versiones = [
    { version: 2, vigencia: '2026-03-01' },
    { version: 1, vigencia: '2026-01-01' },
  ];
  expect(versionVigente(versiones, '2026-02-28')?.version).toBe(1);
  expect(versionVigente(versiones, '2026-03-01')?.version).toBe(2);
  expect(versionVigente(versiones, '2026-01-01')?.version).toBe(1);
  expect(versionVigente(versiones, '2025-12-31')).toBeNull();

  const numeroMayor = [
    { version: 1, vigencia: '2026-05-01' },
    { version: 2, vigencia: '2026-01-01' },
  ];
  expect(versionVigente(numeroMayor, '2026-06-01')?.version).toBe(2);

  const futura = [{ version: 1, vigencia: '2099-01-01' }];
  expect(versionVigente(futura, '2026-12-19')).toBeNull();
  expect(() => elegirVigente('cookies', futura, '2026-12-19')).toThrow(
    /^El documento cookies no tiene versión vigente para la fecha 2026-12-19\.$/,
  );

  expect(formatearFechaLarga('2026-12-19')).toBe('19 de diciembre de 2026');
  expect(formatearFechaLarga('2026-01-05')).toBe('5 de enero de 2026');
  expect(() => formatearFechaLarga('2026-13-01')).toThrow(
    /^La fecha "2026-13-01" no es una fecha AAAA-MM-DD válida\.$/,
  );
  expect(() => versionVigente(versiones, '2026-13-01')).toThrow(
    /^La fecha "2026-13-01" no es una fecha AAAA-MM-DD válida\.$/,
  );
  expect(fechaValida('2024-02-29')).toBe(true);
  expect(fechaValida('2025-02-29')).toBe(false);
  expect(fechaHoyBogota(new Date('2026-12-20T04:30:00Z'))).toBe('2026-12-19');
  expect(fechaHoyBogota(new Date('2026-12-20T04:59:59.999Z'))).toBe('2026-12-19');
  expect(fechaHoyBogota(new Date('2026-12-20T05:00:00Z'))).toBe('2026-12-20');
});

test('10. La validación de duplicados nombra los dos archivos', () => {
  expect(() =>
    validarVersionesUnicas([
      { documento: 'terminos', version: 1, vigencia: '2026-01-01', archivo: 'a/v1.md' },
      { documento: 'terminos', version: 1, vigencia: '2026-02-01', archivo: 'a/v2.md' },
    ]),
  ).toThrow(/a\/v1\.md.*a\/v2\.md/);
  expect(() =>
    validarVersionesUnicas([
      { documento: 'cookies', version: 1, vigencia: '2026-01-01', archivo: 'b/v1.md' },
      { documento: 'cookies', version: 2, vigencia: '2026-01-01', archivo: 'b/v2.md' },
    ]),
  ).toThrow(/b\/v1\.md.*b\/v2\.md/);
});

test('11. El esquema rechaza front matter inválido y acepta los valores límite', () => {
  const valido = {
    titulo: 'Términos y condiciones',
    documento: 'terminos',
    version: 1,
    vigencia: '2026-12-19',
    borrador: true,
  };
  expect(esquemaLegal.safeParse(valido).success).toBe(true);
  for (const documento of DOCUMENTOS) {
    expect(esquemaLegal.safeParse({ ...valido, documento }).success).toBe(true);
  }
  expect(esquemaLegal.safeParse({ ...valido, version: 2, borrador: false }).success).toBe(true);
  expect(esquemaLegal.safeParse({ ...valido, vigencia: '2024-02-29' }).success).toBe(true);
  expect(esquemaLegal.safeParse({ ...valido, vigencia: new Date('2026-12-19T00:00:00Z') }).success).toBe(
    true,
  );

  const invalidos: Array<Record<string, unknown>> = [
    { ...valido, titulo: '' },
    { ...valido, titulo: '   ' },
    { ...valido, titulo: 3 },
    { ...valido, documento: 'otro' },
    { ...valido, documento: undefined },
    { ...valido, version: 0 },
    { ...valido, version: -1 },
    { ...valido, version: 1.5 },
    { ...valido, version: '1' },
    { ...valido, vigencia: '2026-13-01' },
    { ...valido, vigencia: '2026-02-30' },
    { ...valido, vigencia: '2025-02-29' },
    { ...valido, vigencia: '19-12-2026' },
    { ...valido, vigencia: '2026-12-19T00:00:00Z' },
    { ...valido, vigencia: undefined },
    { ...valido, borrador: 'true' },
    { ...valido, borrador: 1 },
    { ...valido, borrador: undefined },
  ];
  for (const invalido of invalidos) {
    expect(esquemaLegal.safeParse(invalido).success, JSON.stringify(invalido)).toBe(false);
  }
});

test('12. El freno del build final falla con los documentos de prueba y con demo o pruebas', async () => {
  test.setTimeout(240_000);
  const carpetaReal = path.join(TEST_RESULTS, 'legal-final-real');
  const carpetaDemo = path.join(TEST_RESULTS, 'legal-final-demo');
  const carpetaPruebas = path.join(TEST_RESULTS, 'legal-final-pruebas');
  try {
    const real = ejecutarBuild(
      `npx astro build --outDir ${rutaRelativa(carpetaReal)}`,
      { SITIO_FINAL: '1', LEGAL_ORIGEN_PRUEBAS: 'tests/fixtures/legal' },
    );
    expect(real.estado, real.salida).not.toBe(0);
    expect(real.salida).toMatch(/build final/i);
    expect(real.salida).toContain(
      'tests/fixtures/legal/terminos/v1.md: es borrador y tiene 9 marcas PENDIENTE y 3 marcas EJEMPLO',
    );
    expect(real.salida).toContain(
      'tests/fixtures/legal/datos-personales/v1.md: es borrador y tiene 9 marcas PENDIENTE y 8 marcas EJEMPLO',
    );
    expect(real.salida).toContain(
      'tests/fixtures/legal/cookies/v1.md: es borrador y tiene 1 marca PENDIENTE y 1 marca EJEMPLO',
    );
    expect(real.salida).toContain(
      'tests/fixtures/legal/reembolso/v1.md: es borrador y tiene 3 marcas PENDIENTE y 2 marcas EJEMPLO',
    );
    expect(real.salida).toContain(
      'tests/fixtures/legal/aviso-privacidad/v1.md: es borrador y tiene 3 marcas PENDIENTE y 1 marca EJEMPLO',
    );

    const demo = ejecutarBuild(
      `npx astro build --outDir ${rutaRelativa(carpetaDemo)}`,
      { SITIO_FINAL: '1', SITIO_DEMO: '1' },
    );
    expect(demo.estado, demo.salida).not.toBe(0);
    expect(demo.salida).toMatch(/build final no puede ser demo ni de pruebas/i);

    const pruebas = ejecutarBuild(
      `npx astro build --outDir ${rutaRelativa(carpetaPruebas)}`,
      { SITIO_FINAL: '1', SITIO_PRUEBAS: '1' },
    );
    expect(pruebas.estado, pruebas.salida).not.toBe(0);
    expect(pruebas.salida).toMatch(/build final no puede ser demo ni de pruebas/i);
  } finally {
    rmSync(carpetaReal, { recursive: true, force: true });
    rmSync(carpetaDemo, { recursive: true, force: true });
    rmSync(carpetaPruebas, { recursive: true, force: true });
  }
});

test('13. Sin SITIO_FINAL, o con 0 o true, el build pasa; con SITIO_FINAL=1 sobre una copia limpia también', async () => {
  test.setTimeout(300_000);
  const salidas: string[] = [];
  const copia = prepararCopiaLimpia('legal-copia-limpia');
  const salidaCopia = path.join(TEST_RESULTS, 'legal-final-copia');
  salidas.push(copia.carpeta, salidaCopia);
  try {
    for (const [indice, valor] of [undefined, '0', 'true'].entries()) {
      const salida = path.join(TEST_RESULTS, `legal-sin-final-${indice}`);
      salidas.push(salida);
      const resultado = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salida)}`, {
        SITIO_FINAL: valor,
      });
      expect(resultado.estado, `SITIO_FINAL=${String(valor)}\n${resultado.salida}`).toBe(0);
      expect(resultado.salida).toMatch(/Revisión SEO: \d+ páginas sin problemas/);
    }

    const limpio = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaCopia)}`, {
      SITIO_FINAL: '1',
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(limpio.estado, limpio.salida).toBe(0);
    expect(limpio.salida).toMatch(/Revisión SEO: \d+ páginas sin problemas/);

    const paginaVigente = readFileSync(
      path.join(salidaCopia, 'legal', 'terminos', 'index.html'),
      'utf8',
    );
    expect(paginaVigente).toContain('Versión 2 · Vigente desde el 19 de diciembre de 2025');
    expect(paginaVigente).toContain('Versiones anteriores');
    expect(paginaVigente).toContain('href="/legal/terminos/2025-01-01/"');
    expect(paginaVigente).not.toContain('Esta versión ya no está vigente.');

    const paginaAnterior = readFileSync(
      path.join(salidaCopia, 'legal', 'terminos', '2025-01-01', 'index.html'),
      'utf8',
    );
    expect(paginaAnterior).toContain('Versión 1 · Vigente desde el 1 de enero de 2025');
    expect(paginaAnterior).toContain('Esta versión ya no está vigente.');
    expect(paginaAnterior).toContain('href="/legal/terminos/"');
    expect(paginaAnterior).not.toContain('Pendiente:');
    expect(paginaAnterior).not.toContain('[[');

    const problemaCopiaLimpia = problemasFrenoFinal(copia.origen, '2026-12-19');
    expect(problemaCopiaLimpia).toEqual([]);
  } finally {
    for (const ruta of salidas) {
      rmSync(ruta, { recursive: true, force: true });
    }
  }
});

test('14. Duplicados de versión o vigencia y front matter inválido detienen el build', async () => {
  test.setTimeout(240_000);
  const carpetas: string[] = [];
  try {
    const dupVersion = crearCopiaLegal('legal-dup-version');
    carpetas.push(dupVersion.carpeta);
    const terminosV1 = readFileSync(path.join(dupVersion.origen, 'terminos', 'v1.md'), 'utf8');
    const terminosV2 = terminosV1
      .replace(/^vigencia: .*$/m, 'vigencia: 2025-01-01')
      .replace(/\r\n/g, '\n');
    writeFileSync(path.join(dupVersion.origen, 'terminos', 'v2.md'), terminosV2, 'utf8');
    const salidaDupVersion = path.join(TEST_RESULTS, 'legal-build-dup-version');
    carpetas.push(salidaDupVersion);
    const r1 = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaDupVersion)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(dupVersion.origen),
    });
    expect(r1.estado, r1.salida).not.toBe(0);
    expect(r1.salida).toMatch(/terminos\/v1\.md/);
    expect(r1.salida).toMatch(/terminos\/v2\.md/);
    expect(r1.salida).toMatch(/mismo número/i);

    const dupVigencia = crearCopiaLegal('legal-dup-vigencia');
    carpetas.push(dupVigencia.carpeta);
    const avisoV1 = readFileSync(
      path.join(dupVigencia.origen, 'aviso-privacidad', 'v1.md'),
      'utf8',
    );
    const avisoV2 = avisoV1
      .replace(/^version: \d+$/m, 'version: 2')
      .replace(/\r\n/g, '\n');
    writeFileSync(path.join(dupVigencia.origen, 'aviso-privacidad', 'v2.md'), avisoV2, 'utf8');
    const salidaDupVigencia = path.join(TEST_RESULTS, 'legal-build-dup-vigencia');
    carpetas.push(salidaDupVigencia);
    const r2 = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaDupVigencia)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(dupVigencia.origen),
    });
    expect(r2.estado, r2.salida).not.toBe(0);
    expect(r2.salida).toMatch(/aviso-privacidad\/v1\.md/);
    expect(r2.salida).toMatch(/aviso-privacidad\/v2\.md/);
    expect(r2.salida).toMatch(/misma vigencia/i);

    const invalido = crearCopiaLegal('legal-front-invalido');
    carpetas.push(invalido.carpeta);
    const rutaTerminos = path.join(invalido.origen, 'terminos', 'v1.md');
    const contenidoInvalido = readFileSync(rutaTerminos, 'utf8').replace(
      /^version: \d+$/m,
      'version: 0',
    );
    writeFileSync(rutaTerminos, contenidoInvalido, 'utf8');
    const salidaInvalido = path.join(TEST_RESULTS, 'legal-build-front-invalido');
    carpetas.push(salidaInvalido);
    const r3 = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaInvalido)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(invalido.origen),
    });
    expect(r3.estado, r3.salida).not.toBe(0);
    expect(r3.salida).toMatch(/terminos\/v1/);
    expect(r3.salida).toMatch(/InvalidContentEntryDataError|data does not match collection schema/i);

    const fechaInvalida = crearCopiaLegal('legal-fecha-invalida');
    carpetas.push(fechaInvalida.carpeta);
    const rutaFecha = path.join(fechaInvalida.origen, 'cookies', 'v1.md');
    const contenidoFechaInvalida = readFileSync(rutaFecha, 'utf8').replace(
      /^vigencia: .*$/m,
      'vigencia: 2026-02-30',
    );
    writeFileSync(rutaFecha, contenidoFechaInvalida, 'utf8');
    const salidaFechaInvalida = path.join(TEST_RESULTS, 'legal-build-fecha-invalida');
    carpetas.push(salidaFechaInvalida);
    const r4 = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaFechaInvalida)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(fechaInvalida.origen),
    });
    expect(r4.estado, r4.salida).not.toBe(0);
    expect(r4.salida).toMatch(/cookies\/v1\.md/);
    expect(r4.salida).toContain('2026-02-30');
  } finally {
    for (const ruta of carpetas) {
      rmSync(ruta, { recursive: true, force: true });
    }
  }
});

test('15. La excepción de título legal permite hasta 70 caracteres solo en páginas legales', () => {
  const mensaje = (largo: number): string =>
    `el <title> mide ${largo} caracteres (máximo 60)`;
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/datos-personales/',
      mensaje: mensaje(69),
      detalle: { motivo: 'largo', largo: 69 },
    }),
  ).toBe(true);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/datos-personales/',
      mensaje: mensaje(70),
      detalle: { motivo: 'largo', largo: 70 },
    }),
  ).toBe(true);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/datos-personales/',
      mensaje: mensaje(71),
      detalle: { motivo: 'largo', largo: 71 },
    }),
  ).toBe(false);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/terminos/',
      mensaje: mensaje(61),
      detalle: { motivo: 'largo', largo: 61 },
    }),
  ).toBe(true);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/aviso-privacidad/',
      mensaje: mensaje(69),
      detalle: { motivo: 'largo', largo: 69 },
    }),
  ).toBe(false);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/terminos/2026-12-19/',
      mensaje: mensaje(69),
      detalle: { motivo: 'largo', largo: 69 },
    }),
  ).toBe(true);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/terminos/2026-12-19/',
      mensaje: mensaje(71),
      detalle: { motivo: 'largo', largo: 71 },
    }),
  ).toBe(false);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/aviso-privacidad/2026-12-19/',
      mensaje: mensaje(69),
      detalle: { motivo: 'largo', largo: 69 },
    }),
  ).toBe(false);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/otra/',
      mensaje: mensaje(61),
      detalle: { motivo: 'largo', largo: 61 },
    }),
  ).toBe(false);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/terminos/',
      mensaje: 'el título "Términos" está repetido en /legal/terminos/2026-12-19/',
      detalle: { motivo: 'repetido', otras: ['/legal/terminos/2026-12-19/'] },
    }),
  ).toBe(true);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/terminos/2026-12-19/',
      mensaje: 'el título "Términos" está repetido en /legal/terminos/',
      detalle: { motivo: 'repetido', otras: ['/legal/terminos/'] },
    }),
  ).toBe(true);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/terminos/',
      mensaje:
        'el título "Términos" está repetido en /legal/terminos/2026-12-19/, /legal/terminos/2025-01-01/',
      detalle: { motivo: 'repetido', otras: ['/legal/terminos/2026-12-19/', '/legal/terminos/2025-01-01/'] },
    }),
  ).toBe(true);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/terminos/',
      mensaje: 'el título "Términos" está repetido en /legal/cookies/',
      detalle: { motivo: 'repetido', otras: ['/legal/cookies/'] },
    }),
  ).toBe(false);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/terminos/',
      mensaje:
        'el título "Términos" está repetido en /legal/terminos/2026-12-19/, /legal/cookies/',
      detalle: { motivo: 'repetido', otras: ['/legal/terminos/2026-12-19/', '/legal/cookies/'] },
    }),
  ).toBe(false);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/terminos/',
      mensaje: 'el título "Términos" está repetido en /',
      detalle: { motivo: 'repetido', otras: ['/'] },
    }),
  ).toBe(false);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R1',
      ruta: '/legal/datos-personales/',
      mensaje: mensaje(69),
    }),
  ).toBe(false);
  expect(
    esProblemaTituloLegalPermitido({
      regla: 'R5',
      ruta: '/legal/datos-personales/',
      mensaje: 'falta el elemento <title>',
      detalle: { motivo: 'falta' },
    }),
  ).toBe(false);
});

test('16. El freno detecta EJEMPLO sin PENDIENTE, combina marcas y no reporta vigentes limpias', () => {
  const copia = prepararCopiaLimpia('legal-freno-marcas');
  try {
    expect(problemasFrenoFinal(copia.origen, '2026-12-19')).toEqual([]);

    const terminos = path.join(copia.origen, 'terminos', 'v2.md');
    writeFileSync(
      terminos,
      `${readFileSync(terminos, 'utf8')}\n[[EJEMPLO: cuota mensual de prueba]]\n`,
      'utf8',
    );
    const datos = path.join(copia.origen, 'datos-personales', 'v2.md');
    writeFileSync(
      datos,
      `${readFileSync(datos, 'utf8')}\n[[PENDIENTE: falta un dato]]\n`,
      'utf8',
    );
    const cookies = path.join(copia.origen, 'cookies', 'v2.md');
    writeFileSync(
      cookies,
      `${readFileSync(cookies, 'utf8')}\n[[EJEMPLO: primero]] y [[EJEMPLO: segundo]]\n`,
      'utf8',
    );
    const reembolso = path.join(copia.origen, 'reembolso', 'v2.md');
    writeFileSync(
      reembolso,
      `${readFileSync(reembolso, 'utf8')}\n[[PENDIENTE: falta otro]] y [[EJEMPLO: prueba]]\n`,
      'utf8',
    );

    expect(problemasFrenoFinal(copia.origen, '2026-12-19')).toEqual([
      `${rutaRelativa(terminos)}: tiene 1 marca EJEMPLO`,
      `${rutaRelativa(datos)}: tiene 1 marca PENDIENTE`,
      `${rutaRelativa(cookies)}: tiene 2 marcas EJEMPLO`,
      `${rutaRelativa(reembolso)}: tiene 1 marca PENDIENTE y 1 marca EJEMPLO`,
    ]);
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
  }
});

test('17. La lectura legal valida rutas externas, front matter mal formado y entradas que no son archivos', () => {
  const carpetas: string[] = [];
  const externos: string[] = [];
  try {
    const externo = mkdtempSync(path.join(tmpdir(), 'pharos-legal-'));
    externos.push(externo);
    const origenExterno = path.join(externo, 'legal');
    cpSync(path.join(RAIZ, 'tests', 'fixtures', 'legal'), origenExterno, { recursive: true });
    const problemasExternos = problemasFrenoFinal(origenExterno, '2026-12-20');
    const rutaExternaTerminos = path
      .join(origenExterno, 'terminos', 'v1.md')
      .split(path.sep)
      .join('/');
    expect(problemasExternos).toContain(
      `${rutaExternaTerminos}: es borrador y tiene 9 marcas PENDIENTE y 3 marcas EJEMPLO`,
    );
    expect(problemasExternos).toHaveLength(5);

    const malos = [
      {
        nombre: 'sin-apertura',
        contenido:
          'titulo: Prueba\ndocumento: terminos\nversion: 1\nvigencia: 2026-12-19\nborrador: true\n---\n\nTexto.\n',
      },
      {
        nombre: 'sin-cierre',
        contenido:
          '---\ntitulo: Prueba\ndocumento: terminos\nversion: 1\nvigencia: 2026-12-19\nborrador: true\n\nTexto.\n',
      },
    ];
    for (const malo of malos) {
      const copia = crearCopiaLegal(`legal-front-${malo.nombre}`);
      carpetas.push(copia.carpeta);
      writeFileSync(path.join(copia.origen, 'terminos', 'v1.md'), malo.contenido, 'utf8');
      expect(() => leerArchivosLegales(copia.origen)).toThrow(
        /terminos\/v1\.md:? no tiene un front matter válido\.$/,
      );
      expect(() => validarFechasCrudas(copia.origen)).toThrow(
        /terminos\/v1\.md:? no tiene un front matter válido\.$/,
      );
    }

    const conLineas = crearCopiaLegal('legal-front-lineas');
    carpetas.push(conLineas.carpeta);
    const rutaTerminos = path.join(conLineas.origen, 'terminos', 'v1.md');
    const base = readFileSync(rutaTerminos, 'utf8').replace(/\r\n/g, '\n');

    writeFileSync(rutaTerminos, base.replace('---\ntitulo:', '---\n\ntitulo:'), 'utf8');
    const leidosConBlanco = leerArchivosLegales(conLineas.origen);
    expect(leidosConBlanco.find((archivo) => archivo.documento === 'terminos')?.version).toBe(1);
    expect(() => validarFechasCrudas(conLineas.origen)).not.toThrow();

    writeFileSync(
      rutaTerminos,
      base.replace('borrador: true\n---', 'borrador: true\nsin dos puntos\n---'),
      'utf8',
    );
    expect(() => leerArchivosLegales(conLineas.origen)).toThrow(
      /terminos\/v1\.md:? no tiene un front matter válido\.$/,
    );

    writeFileSync(
      rutaTerminos,
      base.replace('borrador: true\n---', 'borrador: true\nvigenciaX\n---'),
      'utf8',
    );
    expect(() => validarFechasCrudas(conLineas.origen)).toThrow(
      /terminos\/v1\.md: la línea \d+ del front matter no es "campo: valor"/,
    );
    expect(() => leerArchivosLegales(conLineas.origen)).toThrow(
      /terminos\/v1\.md:? no tiene un front matter válido\.$/,
    );

    writeFileSync(rutaTerminos, base.replace('documento: terminos', 'documento: otro'), 'utf8');
    expect(() => leerArchivosLegales(conLineas.origen)).toThrow(
      /terminos\/v1\.md:? tiene campos de front matter inválidos\.$/,
    );
    expect(() => problemasFrenoFinal(conLineas.origen, '2026-12-19')).toThrow(
      /terminos\/v1\.md: el campo documento \("otro"\) no coincide con la carpeta "terminos"\.$/,
    );

    writeFileSync(rutaTerminos, base.replace('borrador: true', 'borrador: quizas'), 'utf8');
    expect(() => leerArchivosLegales(conLineas.origen)).toThrow(
      /terminos\/v1\.md:? tiene campos de front matter inválidos\.$/,
    );

    const raras = crearCopiaLegal('legal-entradas-raras');
    carpetas.push(raras.carpeta);
    rmSync(path.join(raras.origen, 'cookies'), { recursive: true, force: true });
    writeFileSync(path.join(raras.origen, 'cookies'), 'no es una carpeta', 'utf8');
    mkdirSync(path.join(raras.origen, 'terminos', 'v9.md'));
    const carpetaExtra = path.join(raras.origen, 'otro');
    mkdirSync(carpetaExtra);
    writeFileSync(path.join(carpetaExtra, 'v1.md'), 'sin front matter', 'utf8');
    const leidosRaros = leerArchivosLegales(raras.origen);
    expect(leidosRaros).toHaveLength(4);
    expect(leidosRaros.some((archivo) => archivo.documento === 'cookies')).toBe(false);
    expect(leidosRaros.some((archivo) => archivo.archivo.endsWith('/v9.md'))).toBe(false);
    expect(leidosRaros.some((archivo) => archivo.archivo.includes('/otro/'))).toBe(false);
    renameSync(
      path.join(carpetaExtra, 'v1.md'),
      path.join(carpetaExtra, 'notas.txt'),
    );
    expect(() => validarFechasCrudas(raras.origen)).not.toThrow();

    const inexistente = path.join(TEST_RESULTS, 'legal-carpeta-que-no-existe');
    expect(leerArchivosLegales(inexistente)).toEqual([]);
    expect(() => validarFechasCrudas(inexistente)).not.toThrow();
  } finally {
    for (const ruta of carpetas) {
      rmSync(ruta, { recursive: true, force: true });
    }
    for (const ruta of externos) {
      rmSync(ruta, { recursive: true, force: true });
    }
  }
});

test('18. El freno cuenta PENDIENTE y EJEMPLO sin distinguir mayúsculas en el build final', () => {
  test.setTimeout(300_000);
  const copia = crearCopiaLimpiaV1('legal-freno-mayusculas');
  const rutasTerminos = path.join(copia.origen, 'terminos', 'v1.md');
  const limpio = readFileSync(rutasTerminos, 'utf8');
  const salidas = [copia.carpeta];
  try {
    const casos = [
      { nombre: 'pendiente', marca: '[[Pendiente: NIT]]', esperado: 'terminos/v1.md: tiene 1 marca PENDIENTE' },
      { nombre: 'ejemplo', marca: '[[ejemplo: $50.000]]', esperado: 'terminos/v1.md: tiene 1 marca EJEMPLO' },
    ];
    for (const caso of casos) {
      writeFileSync(rutasTerminos, `${limpio}\n${caso.marca}\n`, 'utf8');
      const salida = path.join(TEST_RESULTS, `legal-freno-mayus-${caso.nombre}`);
      salidas.push(salida);
      const resultado = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salida)}`, {
        SITIO_FINAL: '1',
        LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
      });
      expect(resultado.estado, resultado.salida).not.toBe(0);
      expect(resultado.salida).toContain(caso.esperado);
      expect(resultado.salida).not.toContain('es borrador');
    }

    writeFileSync(rutasTerminos, limpio, 'utf8');
    const salidaLimpia = path.join(TEST_RESULTS, 'legal-freno-mayus-limpia');
    salidas.push(salidaLimpia);
    const limpia = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaLimpia)}`, {
      SITIO_FINAL: '1',
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(limpia.estado, limpia.salida).toBe(0);
    expect(limpia.salida).toMatch(/Revisión SEO: \d+ páginas sin problemas/);
  } finally {
    for (const ruta of salidas) {
      rmSync(ruta, { recursive: true, force: true });
    }
  }
});

test('19. Solo se permiten README.md en la raíz y <documento>/v<n>.md desde 1 sin ceros a la izquierda', () => {
  test.setTimeout(240_000);
  const copia = crearCopiaLimpiaV1('legal-nombres-archivo');
  const salidas: string[] = [copia.carpeta];
  try {
    expect(() => validarFechasCrudas(copia.origen)).not.toThrow();
    const casos = [
      { rel: 'terminos/v2-borrador.md', regex: /terminos\/v2-borrador\.md: el nombre de archivo no está permitido/ },
      { rel: 'borradores/v2.md', regex: /borradores\/v2\.md: el nombre de archivo no está permitido/ },
      { rel: 'terminos/v02.md', regex: /terminos\/v02\.md: el nombre de archivo no está permitido/ },
      { rel: 'terminos/sub/v2.md', regex: /terminos\/sub\/v2\.md: el nombre de archivo no está permitido/ },
      { rel: 'terminos/v2.md/v2.md', regex: /terminos\/v2\.md\/v2\.md: el nombre de archivo no está permitido/ },
      { rel: 'terminos/rev2.md', regex: /terminos\/rev2\.md: el nombre de archivo no está permitido/ },
      { rel: 'notas.md', regex: /notas\.md: el nombre de archivo no está permitido/ },
      { rel: 'otro/terminos/v2.md', regex: /otro\/terminos\/v2\.md: el nombre de archivo no está permitido/ },
      { rel: 'terminos/v2.md.copia.md', regex: /terminos\/v2\.md\.copia\.md: el nombre de archivo no está permitido/ },
      { rel: 'terminos/v2xmd.md', regex: /terminos\/v2xmd\.md: el nombre de archivo no está permitido/ },
      { rel: 'terminos/zz-ultimo.md', regex: /terminos\/zz-ultimo\.md: el nombre de archivo no está permitido/ },
      { rel: 'terminos/v0.md', regex: /terminos\/v0\.md: el nombre de archivo no está permitido/ },
      { rel: 'terminos/README.md', regex: /terminos\/README\.md: el nombre de archivo no está permitido/ },
    ];
    for (const caso of casos) {
      const ruta = path.join(copia.origen, ...caso.rel.split('/'));
      mkdirSync(path.dirname(ruta), { recursive: true });
      writeFileSync(ruta, 'contenido cualquiera', 'utf8');
      expect(() => validarFechasCrudas(copia.origen), caso.rel).toThrow(caso.regex);
      rmSync(ruta, { force: true });
    }

    const rutaV10 = path.join(copia.origen, 'terminos', 'v10.md');
    writeFileSync(rutaV10, contenidoTerminos(10, '2025-06-01', false), 'utf8');
    expect(() => validarFechasCrudas(copia.origen)).not.toThrow();
    rmSync(rutaV10, { force: true });

    const conSegundo = path.join(copia.origen, 'terminos', 'v2-borrador.md');
    writeFileSync(conSegundo, 'contenido cualquiera', 'utf8');
    const salidaSegundo = path.join(TEST_RESULTS, 'legal-nombres-segundo');
    salidas.push(salidaSegundo);
    const rSegundo = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaSegundo)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(rSegundo.estado, rSegundo.salida).not.toBe(0);
    expect(rSegundo.salida).toContain('terminos/v2-borrador.md');
    rmSync(conSegundo, { force: true });

    const conUltimo = path.join(copia.origen, 'terminos', 'zz-ultimo.md');
    writeFileSync(conUltimo, 'contenido cualquiera', 'utf8');
    const salidaUltimo = path.join(TEST_RESULTS, 'legal-nombres-ultimo');
    salidas.push(salidaUltimo);
    const rUltimo = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaUltimo)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(rUltimo.estado, rUltimo.salida).not.toBe(0);
    expect(rUltimo.salida).toContain('terminos/zz-ultimo.md');
  } finally {
    for (const ruta of salidas) {
      rmSync(ruta, { recursive: true, force: true });
    }
  }
});

test('20. Un v<n>.md con documento o version que no coincide con su carpeta o nombre detiene el build', () => {
  test.setTimeout(240_000);
  const copia = crearCopiaLimpiaV1('legal-coherencia-campos');
  const rutaV1 = path.join(copia.origen, 'terminos', 'v1.md');
  const baseV1 = readFileSync(rutaV1, 'utf8');
  const rutaV2 = path.join(copia.origen, 'terminos', 'v2.md');
  const salidas: string[] = [copia.carpeta];
  try {
    const documentoIncorrecto = contenidoTerminos(2, '2025-06-01', false).replace(
      /^documento: terminos$/m,
      'documento: cookies',
    );
    writeFileSync(rutaV2, documentoIncorrecto, 'utf8');
    const salidaDocumento = path.join(TEST_RESULTS, 'legal-coherencia-documento');
    salidas.push(salidaDocumento);
    const rDocumento = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaDocumento)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(rDocumento.estado, rDocumento.salida).not.toBe(0);
    expect(rDocumento.salida).toContain('terminos/v2.md');
    expect(rDocumento.salida).toMatch(/campo documento/i);

    const versionIncorrecta = contenidoTerminos(3, '2025-06-01', false);
    writeFileSync(rutaV2, versionIncorrecta, 'utf8');
    const salidaVersion = path.join(TEST_RESULTS, 'legal-coherencia-version');
    salidas.push(salidaVersion);
    const rVersion = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaVersion)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(rVersion.estado, rVersion.salida).not.toBe(0);
    expect(rVersion.salida).toContain('terminos/v2.md');
    expect(rVersion.salida).toMatch(/campo version/i);

    const baseV2 = contenidoTerminos(2, '2025-06-01', false);
    for (const valor of ['3.0', '03', '+3', '0x3']) {
      writeFileSync(
        rutaV2,
        baseV2.replace(/^version: \d+$/m, `version: ${valor}`),
        'utf8',
      );
      expect(() => validarFechasCrudas(copia.origen), valor).toThrow(
        /terminos\/v2\.md: el campo version .* no es un entero sin ceros a la izquierda\./,
      );
    }
    writeFileSync(
      rutaV2,
      baseV2.replace(/^version: \d+$/m, '"version": 2'),
      'utf8',
    );
    expect(() => validarFechasCrudas(copia.origen)).toThrow(
      /terminos\/v2\.md: el campo version no puede llevar comillas ni comentarios/,
    );
    rmSync(rutaV2, { force: true });

    writeFileSync(
      rutaV1,
      baseV1.replace(/^documento: .*\n/m, ''),
      'utf8',
    );
    expect(() => validarFechasCrudas(copia.origen)).not.toThrow();
    writeFileSync(
      rutaV1,
      baseV1.replace(/^version: .*\n/m, ''),
      'utf8',
    );
    expect(() => validarFechasCrudas(copia.origen)).toThrow(
      /terminos\/v1\.md: el campo version \(falta\) no es un entero sin ceros a la izquierda\./,
    );
    writeFileSync(rutaV1, baseV1, 'utf8');
  } finally {
    for (const ruta of salidas) {
      rmSync(ruta, { recursive: true, force: true });
    }
  }
});

test('21. Comillas o comentarios en vigencia, version, documento o borrador detienen el build', () => {
  test.setTimeout(240_000);
  const copia = crearCopiaLimpiaV1('legal-sin-comillas');
  const rutaV1 = path.join(copia.origen, 'terminos', 'v1.md');
  const base = readFileSync(rutaV1, 'utf8');
  const salidas: string[] = [copia.carpeta];
  try {
    const casos: Array<{ campo: string; contenido: string }> = [
      { campo: 'vigencia', contenido: base.replace(/^vigencia: .*$/m, 'vigencia: "2026-12-19"') },
      { campo: 'vigencia', contenido: base.replace(/^vigencia: .*$/m, "vigencia: '2026-12-19'") },
      { campo: 'vigencia', contenido: base.replace(/^vigencia: .*$/m, 'vigencia: 2026-12-19 # nota') },
      { campo: 'version', contenido: base.replace(/^version: \d+$/m, 'version: "1"') },
      { campo: 'documento', contenido: base.replace(/^documento: .*$/m, 'documento: "terminos"') },
      { campo: 'borrador', contenido: base.replace(/^borrador: .*$/m, 'borrador: "false"') },
    ];
    for (const caso of casos) {
      writeFileSync(rutaV1, caso.contenido, 'utf8');
      expect(() => validarFechasCrudas(copia.origen), caso.contenido).toThrow(
        new RegExp(`terminos/v1\\.md: el valor de ${caso.campo} no puede llevar comillas ni comentarios`),
      );
    }

    writeFileSync(rutaV1, base.replace(/^vigencia: .*\n/m, ''), 'utf8');
    expect(() => validarFechasCrudas(copia.origen)).toThrow(
      /terminos\/v1\.md: la vigencia \(falta\) no es una fecha AAAA-MM-DD válida\./,
    );

    for (const [campo, contenido] of [
      ['documento', base.replace(/^documento: .*$/m, "'documento': terminos")],
      ['borrador', base.replace(/^borrador: .*$/m, "'borrador': false")],
    ] as const) {
      writeFileSync(rutaV1, contenido, 'utf8');
      expect(() => validarFechasCrudas(copia.origen), contenido).toThrow(
        new RegExp(
          `terminos/v1\\.md: el campo ${campo} no puede llevar comillas ni comentarios`,
        ),
      );
    }

    const comentario = base.replace(/^vigencia: .*$/m, 'vigencia: 2026-12-19 # nota');
    writeFileSync(rutaV1, comentario, 'utf8');
    const salidaComentario = path.join(TEST_RESULTS, 'legal-comillas-comentario');
    salidas.push(salidaComentario);
    const rComentario = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaComentario)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(rComentario.estado, rComentario.salida).not.toBe(0);
    expect(rComentario.salida).toContain('terminos/v1.md');
    expect(rComentario.salida).toMatch(/sin comillas ni comentarios/i);

    writeFileSync(rutaV1, base, 'utf8');
    const salidaLimpia = path.join(TEST_RESULTS, 'legal-comillas-limpia');
    salidas.push(salidaLimpia);
    const rLimpia = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaLimpia)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(rLimpia.estado, rLimpia.salida).toBe(0);
  } finally {
    for (const ruta of salidas) {
      rmSync(ruta, { recursive: true, force: true });
    }
  }
});

test('22. Una versión con vigencia futura no se publica ni cuenta para el freno', () => {
  test.setTimeout(240_000);
  const copia = crearCopiaLimpiaV1('legal-vigencia-futura');
  const futura = contenidoTerminos(2, '2099-01-01', true, '[[PENDIENTE: correo]]');
  writeFileSync(path.join(copia.origen, 'terminos', 'v2.md'), futura, 'utf8');
  const salida = path.join(TEST_RESULTS, 'legal-build-vigencia-futura');
  try {
    const resultado = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salida)}`, {
      SITIO_FINAL: '1',
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(resultado.estado, resultado.salida).toBe(0);
    expect(existsSync(path.join(salida, 'legal', 'terminos', '2099-01-01'))).toBe(false);
    expect(existsSync(path.join(salida, 'legal', 'terminos', 'v2.md'))).toBe(false);

    const pagina = readFileSync(path.join(salida, 'legal', 'terminos', 'index.html'), 'utf8');
    expect(pagina).toContain('Versión 1 · Vigente desde el 1 de enero de 2025');
    expect(pagina).not.toContain('Versiones anteriores');
    expect(pagina).not.toContain('Esta versión ya no está vigente.');
    expect(pagina).not.toContain('2099');

    const sitemap = readFileSync(path.join(salida, 'sitemap-0.xml'), 'utf8');
    expect(sitemap).not.toContain('2099');
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
    rmSync(salida, { recursive: true, force: true });
  }
});

test('23. Las versiones anteriores en vigor se listan de la más nueva a la más vieja', () => {
  test.setTimeout(240_000);
  const copia = crearCopiaLimpiaV1('legal-varias-versiones');
  const carpetaTerminos = path.join(copia.origen, 'terminos');
  writeFileSync(path.join(carpetaTerminos, 'v1.md'), contenidoTerminos(1, '2024-01-01', false), 'utf8');
  writeFileSync(path.join(carpetaTerminos, 'v2.md'), contenidoTerminos(2, '2024-06-01', false), 'utf8');
  writeFileSync(path.join(carpetaTerminos, 'v3.md'), contenidoTerminos(3, '2025-01-01', false), 'utf8');
  writeFileSync(
    path.join(carpetaTerminos, 'v4.md'),
    contenidoTerminos(4, '2099-01-01', true, '[[PENDIENTE: correo]]'),
    'utf8',
  );
  const salida = path.join(TEST_RESULTS, 'legal-build-varias-versiones');
  try {
    const resultado = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salida)}`, {
      SITIO_FINAL: '1',
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(resultado.estado, resultado.salida).toBe(0);

    const pagina = readFileSync(path.join(salida, 'legal', 'terminos', 'index.html'), 'utf8');
    expect(pagina).toContain('Versión 3 · Vigente desde el 1 de enero de 2025');
    expect(pagina).not.toContain('Versión 4');
    expect(pagina).not.toContain('2099');
    const enlacesFechados = [...pagina.matchAll(/href="(\/legal\/terminos\/\d{4}-\d{2}-\d{2}\/)"/g)].map(
      (coincidencia) => coincidencia[1],
    );
    expect(enlacesFechados).toEqual([
      '/legal/terminos/2024-06-01/',
      '/legal/terminos/2024-01-01/',
    ]);
    expect(pagina).toContain('Versiones anteriores');

    const paginaV1 = readFileSync(
      path.join(salida, 'legal', 'terminos', '2024-01-01', 'index.html'),
      'utf8',
    );
    expect(paginaV1).toContain('Versión 1 · Vigente desde el 1 de enero de 2024');
    expect(paginaV1).toContain('Esta versión ya no está vigente.');
    expect(paginaV1).toContain('href="/legal/terminos/"');

    const paginaV2 = readFileSync(
      path.join(salida, 'legal', 'terminos', '2024-06-01', 'index.html'),
      'utf8',
    );
    expect(paginaV2).toContain('Versión 2 · Vigente desde el 1 de junio de 2024');
    expect(paginaV2).toContain('Esta versión ya no está vigente.');
    expect(paginaV2).toContain('href="/legal/terminos/"');

    expect(existsSync(path.join(salida, 'legal', 'terminos', '2099-01-01'))).toBe(false);
    expect(existsSync(path.join(salida, 'legal', 'terminos', 'v4.md'))).toBe(false);

    const vigente = { version: 3, vigencia: '2025-01-01' };
    const versiones = [
      { version: 4, vigencia: '2099-01-01' },
      { version: 2, vigencia: '2024-06-01' },
      { version: 1, vigencia: '2024-01-01' },
      { version: 3, vigencia: '2025-01-01' },
    ];
    expect(
      versionesAnteriores(versiones, vigente, '2026-12-19').map((version) => version.version),
    ).toEqual([2, 1]);
    const conFuturaMenor = [
      { version: 3, vigencia: '2025-01-01' },
      { version: 2, vigencia: '2099-01-01' },
      { version: 1, vigencia: '2024-01-01' },
    ];
    expect(
      versionesAnteriores(conFuturaMenor, vigente, '2026-12-19').map((version) => version.version),
    ).toEqual([1]);
    const mismaFecha = [
      { version: 2, vigencia: '2026-06-01' },
      { version: 1, vigencia: '2026-01-01' },
    ];
    expect(
      versionesAnteriores(mismaFecha, { version: 3, vigencia: '2026-12-19' }, '2026-06-01').map(
        (version) => version.version,
      ),
    ).toEqual([2, 1]);
    expect(
      versionesAnteriores(
        [
          { version: 2, vigencia: '2099-01-01' },
          { version: 1, vigencia: '2020-01-01' },
        ],
        { version: 3, vigencia: '2020-01-01' },
      ).map((version) => version.version),
    ).toEqual([1]);
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
    rmSync(salida, { recursive: true, force: true });
  }
});

test('24. La vigencia debe crecer con el número de versión', () => {
  test.setTimeout(240_000);
  const copia = crearCopiaLimpiaV1('legal-vigencia-decreciente');
  const carpetaTerminos = path.join(copia.origen, 'terminos');
  writeFileSync(path.join(carpetaTerminos, 'v1.md'), contenidoTerminos(1, '2025-06-01', false), 'utf8');
  writeFileSync(path.join(carpetaTerminos, 'v2.md'), contenidoTerminos(2, '2025-01-01', false), 'utf8');
  const salida = path.join(TEST_RESULTS, 'legal-build-vigencia-decreciente');
  const salidaTercera = path.join(TEST_RESULTS, 'legal-build-vigencia-tercera');
  const salidaDecima = path.join(TEST_RESULTS, 'legal-build-vigencia-decima');
  try {
    const resultado = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salida)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(resultado.estado, resultado.salida).not.toBe(0);
    expect(resultado.salida).toContain('terminos/v1.md');
    expect(resultado.salida).toContain('terminos/v2.md');
    expect(resultado.salida).toMatch(/vigencia debe crecer con la versión/i);

    writeFileSync(path.join(carpetaTerminos, 'v1.md'), contenidoTerminos(1, '2025-01-01', false), 'utf8');
    writeFileSync(path.join(carpetaTerminos, 'v2.md'), contenidoTerminos(2, '2025-06-01', false), 'utf8');
    writeFileSync(path.join(carpetaTerminos, 'v3.md'), contenidoTerminos(3, '2025-03-01', false), 'utf8');
    const tercera = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaTercera)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(tercera.estado, tercera.salida).not.toBe(0);
    expect(tercera.salida).toContain('terminos/v2.md');
    expect(tercera.salida).toContain('terminos/v3.md');
    expect(tercera.salida).toMatch(/vigencia debe crecer con la versión/i);

    // Un solo día de diferencia en el mismo mes también cuenta.
    rmSync(path.join(carpetaTerminos, 'v3.md'));
    writeFileSync(path.join(carpetaTerminos, 'v1.md'), contenidoTerminos(1, '2025-06-02', false), 'utf8');
    writeFileSync(path.join(carpetaTerminos, 'v2.md'), contenidoTerminos(2, '2025-06-01', false), 'utf8');
    expect(() => validarFechasCrudas(copia.origen)).toThrow(/vigencia debe crecer con la versión/i);
    writeFileSync(path.join(carpetaTerminos, 'v2.md'), contenidoTerminos(2, '2025-06-03', false), 'utf8');
    expect(() => validarFechasCrudas(copia.origen)).not.toThrow();
    writeFileSync(path.join(carpetaTerminos, 'v1.md'), contenidoTerminos(1, '2025-01-01', false), 'utf8');

    // v10 va antes que v2 en orden alfabético: la regla compara por número.
    writeFileSync(path.join(carpetaTerminos, 'v2.md'), contenidoTerminos(2, '2025-03-01', false), 'utf8');
    writeFileSync(path.join(carpetaTerminos, 'v10.md'), contenidoTerminos(10, '2025-06-01', false), 'utf8');
    const decima = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaDecima)}`, {
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(decima.estado, decima.salida).toBe(0);
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
    rmSync(salida, { recursive: true, force: true });
    rmSync(salidaTercera, { recursive: true, force: true });
    rmSync(salidaDecima, { recursive: true, force: true });
  }
});

test('25. El freno del build final corre también en astro:build:start con build() programático', () => {
  test.setTimeout(240_000);
  const carpeta = path.join(TEST_RESULTS, 'legal-build-programatico');
  rmSync(carpeta, { recursive: true, force: true });
  mkdirSync(carpeta, { recursive: true });
  const script = path.join(carpeta, 'script.mjs');
  const codigo = [
    "import { build } from 'astro';",
    '',
    'try {',
    '  await build({',
    '    root: process.cwd(),',
    '    outDir: process.argv[2],',
    "    logLevel: 'silent',",
    '  });',
    "  console.log('BUILD_COMPLETADO');",
    '} catch (error) {',
    '  console.error(error instanceof Error ? error.message : String(error));',
    '  process.exitCode = 1;',
    '}',
    '',
  ].join('\n');
  writeFileSync(script, codigo, 'utf8');
  const scriptRel = rutaRelativa(script);
  try {
    const salidaReal = path.join(carpeta, 'salida-real');
    const real = ejecutarBuild(`node ${scriptRel} ${rutaRelativa(salidaReal)}`, {
      SITIO_FINAL: '1',
      LEGAL_ORIGEN_PRUEBAS: 'tests/fixtures/legal',
    });
    expect(real.estado, real.salida).not.toBe(0);
    expect(real.salida).toMatch(/build final se detuvo/i);
    expect(real.salida).toContain(
      'tests/fixtures/legal/terminos/v1.md: es borrador y tiene 9 marcas PENDIENTE y 3 marcas EJEMPLO',
    );

    const salidaDemo = path.join(carpeta, 'salida-demo');
    const demo = ejecutarBuild(`node ${scriptRel} ${rutaRelativa(salidaDemo)}`, {
      SITIO_FINAL: '1',
      SITIO_DEMO: '1',
    });
    expect(demo.estado, demo.salida).not.toBe(0);
    expect(demo.salida).toMatch(/build final no puede ser demo ni de pruebas/i);

    const salidaPruebas = path.join(carpeta, 'salida-pruebas');
    const pruebas = ejecutarBuild(`node ${scriptRel} ${rutaRelativa(salidaPruebas)}`, {
      SITIO_FINAL: '1',
      SITIO_PRUEBAS: '1',
    });
    expect(pruebas.estado, pruebas.salida).not.toBe(0);
    expect(pruebas.salida).toMatch(/build final no puede ser demo ni de pruebas/i);
  } finally {
    rmSync(carpeta, { recursive: true, force: true });
  }
});

test('27. La fecha del build se calcula una sola vez por proceso', () => {
  const clave = Symbol.for('sitio.legal.fechaBuild');
  const almacen = globalThis as unknown as Record<symbol, string | undefined>;
  const globalMutable = globalThis as unknown as { Date: DateConstructor };
  const fechaPrevia = almacen[clave];
  const DateReal = globalMutable.Date;
  const dateFijo = (iso: string): DateConstructor => {
    function FechaFija(...args: unknown[]): Date {
      if (args.length === 0) return new DateReal(iso);
      return new (DateReal as unknown as new (...valores: unknown[]) => Date)(...args);
    }
    const constructorFecha = FechaFija as unknown as DateConstructor;
    constructorFecha.now = () => new DateReal(iso).getTime();
    constructorFecha.parse = DateReal.parse;
    constructorFecha.UTC = DateReal.UTC;
    return constructorFecha;
  };
  try {
    delete almacen[clave];
    globalMutable.Date = dateFijo('2026-12-20T04:30:00.000Z');
    const primera = fechaLegalDelBuild();
    expect(primera).toBe('2026-12-19');
    globalMutable.Date = dateFijo('2026-12-21T04:30:00.000Z');
    expect(fechaHoyBogota()).toBe('2026-12-20');
    expect(fechaLegalDelBuild()).toBe(primera);
    expect(fechaLegalDelBuild()).toBe('2026-12-19');
  } finally {
    globalMutable.Date = DateReal;
    if (fechaPrevia === undefined) {
      delete almacen[clave];
    } else {
      almacen[clave] = fechaPrevia;
    }
  }
});

test('28. El script de Imprimir queda dentro de body y antes de </body>', async ({ request }) => {
  const paginas = paginasDelSitio();
  const hoy = hoyEnBogota();
  const urls = paginas.flatMap((pagina) => [
    `/legal/${pagina.documento}/`,
    ...versionesEnVigor(pagina.documento, hoy).map(
      (version) => `/legal/${pagina.documento}/${version.vigencia}/`,
    ),
  ]);
  for (const url of urls) {
    const respuesta = await request.get(url);
    expect(respuesta.status(), url).toBe(200);
    const html = await respuesta.text();
    const ultimoScript = html.lastIndexOf('<script');
    const cierreBody = html.indexOf('</body>');
    const cierreHtml = html.indexOf('</html>');
    expect(ultimoScript, `${url} debe tener script`).toBeGreaterThanOrEqual(0);
    expect(cierreBody, `${url} debe cerrar body`).toBeGreaterThanOrEqual(0);
    expect(ultimoScript, `${url} script antes de </body>`).toBeLessThan(cierreBody);
    expect(cierreBody, `${url} body antes de </html>`).toBeLessThan(cierreHtml);
    expect(html.slice(cierreBody), `${url} sin scripts después de body`).not.toContain('<script');
  }
});

test('29. esRutaLegalFechada reconoce solo los cuatro documentos con página', async () => {
  const modulo = (await import(new URL('../astro.config.mjs', import.meta.url).href)) as {
    esRutaLegalFechada: (valor: string) => boolean;
  };
  const { esRutaLegalFechada } = modulo;
  for (const valor of [
    '/legal/terminos/2026-12-19/',
    '/legal/reembolso/2026-12-19',
    '/legal/datos-personales/2026-12-19/',
    '/legal/cookies/2026-12-19/',
    'https://ejemplo.com/legal/terminos/2026-12-19/',
  ]) {
    expect(esRutaLegalFechada(valor), valor).toBe(true);
  }
  for (const valor of [
    '/legal/otro/2026-12-19/',
    '/legal/terminos/2026-12-19/x',
    '/legal/terminos/2026-1-19/',
    '/legal/terminos/2026-12-1/',
    '/legal/terminos/12026-12-19/',
    '/x/legal/terminos/2026-12-19/',
    '/legal/aviso-privacidad/2026-12-19/',
  ]) {
    expect(esRutaLegalFechada(valor), valor).toBe(false);
  }
});

test('30. Con SITIO_DEMO=1 la revisión SEO también detecta problemas en las páginas fechadas', () => {
  test.setTimeout(300_000);
  const copia = crearCopiaLimpiaV1('legal-demo-seo-fechada');
  const carpetaTerminos = path.join(copia.origen, 'terminos');
  writeFileSync(
    path.join(carpetaTerminos, 'v1.md'),
    contenidoTerminos(1, '2025-01-01', false, '# Encabezado extra'),
    'utf8',
  );
  writeFileSync(path.join(carpetaTerminos, 'v2.md'), contenidoTerminos(2, '2025-12-19', false), 'utf8');
  const salidaCopia = path.join(TEST_RESULTS, 'legal-build-demo-seo-fechada');
  const salidaReal = path.join(TEST_RESULTS, 'legal-build-demo-seo-real');
  try {
    const copiaDemo = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaCopia)}`, {
      SITIO_DEMO: '1',
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(copiaDemo.estado, copiaDemo.salida).not.toBe(0);
    expect(copiaDemo.salida).toContain('/legal/terminos/2025-01-01/');
    expect(copiaDemo.salida).toMatch(/ R1 \(/);

    const realDemo = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salidaReal)}`, {
      SITIO_DEMO: '1',
    });
    expect(realDemo.estado, realDemo.salida).toBe(0);
    expect(realDemo.salida).toMatch(/Revisión SEO: \d+ páginas sin problemas/);
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
    rmSync(salidaCopia, { recursive: true, force: true });
    rmSync(salidaReal, { recursive: true, force: true });
  }
});

test('31. Una versión con vigencia igual a la fecha del build se publica y genera su .md', () => {
  test.setTimeout(240_000);
  const hoy = fechaHoyBogota();
  const copia = crearCopiaLimpiaV1('legal-vigencia-hoy');
  const contenidoV2 = contenidoTerminos(2, hoy, false);
  writeFileSync(path.join(copia.origen, 'terminos', 'v2.md'), contenidoV2, 'utf8');
  // Un día después de hoy: el borde excluido de las versiones futuras.
  const manana = new Date(Date.parse(`${hoy}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  writeFileSync(
    path.join(copia.origen, 'terminos', 'v3.md'),
    contenidoTerminos(3, manana, true, '[[PENDIENTE: dato de mañana]]'),
    'utf8',
  );
  const salida = path.join(TEST_RESULTS, 'legal-build-vigencia-hoy');
  try {
    const resultado = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salida)}`, {
      SITIO_FINAL: '1',
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(resultado.estado, resultado.salida).toBe(0);

    const rutaPagina = path.join(salida, 'legal', 'terminos', hoy, 'index.html');
    expect(existsSync(rutaPagina)).toBe(true);
    const pagina = readFileSync(rutaPagina, 'utf8');
    expect(pagina).toContain(`Versión 2 · Vigente desde el ${formatearFechaLarga(hoy)}`);

    const rutaMd = path.join(salida, 'legal', 'terminos', 'v2.md');
    expect(existsSync(rutaMd)).toBe(true);
    expect(readFileSync(rutaMd, 'utf8')).toBe(contenidoV2);

    expect(existsSync(path.join(salida, 'legal', 'terminos', manana))).toBe(false);
    expect(existsSync(path.join(salida, 'legal', 'terminos', 'v3.md'))).toBe(false);
    expect(readFileSync(path.join(salida, 'legal', 'terminos', 'index.html'), 'utf8')).toContain(
      `Versión 2 · Vigente desde el ${formatearFechaLarga(hoy)}`,
    );
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
    rmSync(salida, { recursive: true, force: true });
  }
});

test('32. Vigencias a un día del borde: la de mañana no cuenta, la de hoy sí', () => {
  const versiones = [
    { version: 1, vigencia: '2026-12-18' },
    { version: 2, vigencia: '2026-12-19' },
    { version: 3, vigencia: '2026-12-20' },
  ];
  expect(versionVigente(versiones, '2026-12-19')?.version).toBe(2);
  expect(versionVigente(versiones, '2026-12-20')?.version).toBe(3);
  expect(
    versionesAnteriores(versiones, { version: 10, vigencia: '2026-12-19' }, '2026-12-19').map(
      (version) => version.version,
    ),
  ).toEqual([2, 1]);
  expect(versionesPublicadas('terminos', versiones, '2026-12-19').map((v) => v.version)).toEqual([1, 2]);
  expect(versionesPublicadas('terminos', versiones, '2026-12-20').map((v) => v.version)).toEqual([1, 2, 3]);
  expect(versionesPublicadas('aviso-privacidad', versiones, '2026-12-19').map((v) => v.version)).toEqual([2]);
});

test('33. El freno revisa también las versiones anteriores que se publican', () => {
  test.setTimeout(240_000);
  const copia = crearCopiaLimpiaV1('legal-freno-anteriores');
  const terminos = path.join(copia.origen, 'terminos');
  const aviso = path.join(copia.origen, 'aviso-privacidad');
  const salida = path.join(TEST_RESULTS, 'legal-build-freno-anteriores');
  try {
    // Una anterior en borrador con una marca, y una vigente limpia.
    writeFileSync(path.join(terminos, 'v1.md'), contenidoTerminos(1, '2025-01-01', true, '[[PENDIENTE: NIT]]'), 'utf8');
    writeFileSync(path.join(terminos, 'v2.md'), contenidoTerminos(2, '2025-06-01', false), 'utf8');
    // El aviso de privacidad no publica sus anteriores: su v1 en borrador no frena.
    const avisoV1 = readFileSync(path.join(aviso, 'v1.md'), 'utf8').replace(/^borrador: false$/m, 'borrador: true');
    writeFileSync(path.join(aviso, 'v1.md'), avisoV1, 'utf8');
    const avisoV2 = avisoV1
      .replace(/^version: 1$/m, 'version: 2')
      .replace(/^vigencia: .*$/m, 'vigencia: 2025-06-01')
      .replace(/^borrador: true$/m, 'borrador: false');
    writeFileSync(path.join(aviso, 'v2.md'), avisoV2, 'utf8');

    expect(problemasFrenoFinal(copia.origen, '2026-12-19')).toEqual([
      `${rutaRelativa(path.join(terminos, 'v1.md'))}: es borrador y tiene 1 marca PENDIENTE`,
    ]);

    const resultado = ejecutarBuild(`npx astro build --outDir ${rutaRelativa(salida)}`, {
      SITIO_FINAL: '1',
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    });
    expect(resultado.estado, resultado.salida).not.toBe(0);
    expect(resultado.salida).toContain('terminos/v1.md: es borrador y tiene 1 marca PENDIENTE');

    // Con la anterior limpia, una vigencia de hoy en borrador frena y la de mañana no.
    writeFileSync(path.join(terminos, 'v1.md'), contenidoTerminos(1, '2025-01-01', false), 'utf8');
    expect(problemasFrenoFinal(copia.origen, '2026-12-19')).toEqual([]);
    writeFileSync(path.join(terminos, 'v3.md'), contenidoTerminos(3, '2026-12-20', true), 'utf8');
    expect(problemasFrenoFinal(copia.origen, '2026-12-19')).toEqual([]);
    expect(problemasFrenoFinal(copia.origen, '2026-12-20')).toEqual([
      `${rutaRelativa(path.join(terminos, 'v3.md'))}: es borrador`,
    ]);
    rmSync(path.join(terminos, 'v3.md'));

    // El freno llamado solo también rechaza un archivo con otro nombre.
    writeFileSync(path.join(terminos, 'v2-borrador.md'), contenidoTerminos(2, '2025-06-01', true), 'utf8');
    expect(() => problemasFrenoFinal(copia.origen, '2026-12-19')).toThrow(
      /terminos\/v2-borrador\.md: el nombre de archivo no está permitido/,
    );
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
    rmSync(salida, { recursive: true, force: true });
  }
});

test('34. El front matter va en líneas "campo: valor" y borrador es true o false', () => {
  const copia = crearCopiaLimpiaV1('legal-front-matter-lineas');
  const ruta = path.join(copia.origen, 'terminos', 'v1.md');
  const original = readFileSync(ruta, 'utf8');
  try {
    expect(() => validarFechasCrudas(copia.origen)).not.toThrow();
    const casos: Array<{ nombre: string; cambiar: (texto: string) => string; regex: RegExp }> = [
      {
        nombre: 'borrador False',
        cambiar: (texto) => texto.replace(/^borrador: false$/m, 'borrador: False'),
        regex: /borrador debe ser true o false/,
      },
      {
        nombre: 'borrador sí',
        cambiar: (texto) => texto.replace(/^borrador: false$/m, 'borrador: yes'),
        regex: /borrador debe ser true o false/,
      },
      {
        nombre: 'línea de comentario',
        cambiar: (texto) => texto.replace(/^borrador: false$/m, 'borrador: false\n# revisado: abogada'),
        regex: /no es "campo: valor" en una sola línea/,
      },
      {
        nombre: 'título con > (varias líneas)',
        cambiar: (texto) => texto.replace(/^titulo: .*$/m, 'titulo: >'),
        regex: /no es "campo: valor" en una sola línea/,
      },
      {
        nombre: 'campo con sangría',
        cambiar: (texto) => texto.replace(/^titulo: /m, '  titulo: '),
        regex: /no es "campo: valor" en una sola línea/,
      },
    ];
    for (const caso of casos) {
      writeFileSync(ruta, caso.cambiar(original), 'utf8');
      expect(() => validarFechasCrudas(copia.origen), caso.nombre).toThrow(caso.regex);
    }
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
  }
});

test('35. El título legal agrega el sufijo solo si cabe en 70 caracteres', () => {
  const nombre70 = '123456789012345678901234567890123456789012345';
  const nombre71 = '1234567890123456789012345678901234567890123456';
  expect(nombre70.length).toBe(45);
  expect(nombre71.length).toBe(46);
  expect(`Términos y condiciones | ${nombre70}`.length).toBe(70);
  expect(`Términos y condiciones | ${nombre71}`.length).toBe(71);
  expect(tituloPaginaLegal('Términos y condiciones', nombre70)).toBe(
    `Términos y condiciones | ${nombre70}`,
  );
  expect(tituloPaginaLegal('Términos y condiciones', nombre71)).toBe('Términos y condiciones');
  expect(
    tituloPaginaLegal('Política de tratamiento de datos personales y privacidad', 'Nombre del negocio'),
  ).toBe('Política de tratamiento de datos personales y privacidad');
  // Sin segundo argumento usa el nombre del negocio, que puede ser muy largo.
  const conNombreReal = `T | ${negocio.nombre}`;
  expect(tituloPaginaLegal('T')).toBe(conNombreReal.length <= 70 ? conNombreReal : 'T');
});

test('36. Las descripciones legales son las de la plantilla y cada página las publica', async ({
  page,
}) => {
  const esperadas: Record<string, string> = {
    terminos:
      'Cómo funciona este sitio, qué pasa cuando nos escribes para pedir información y qué derechos tienes como consumidor en Colombia.',
    'datos-personales':
      'Descubre qué datos tuyos recogemos, para qué los usamos, cuánto tiempo los guardamos y cómo ejercer tus derechos sobre ellos.',
    cookies:
      'Conoce cómo trata este sitio las cookies y tecnologías similares, qué datos se guardan en tu navegador y cómo puedes cuidar tu privacidad.',
    reembolso:
      'Te explicamos cuándo puedes ejercer el derecho de retracto, cómo pedir un reembolso y qué pasa si cancelas una compra o un servicio.',
    'aviso-privacidad':
      'Aviso breve que resume quién trata tus datos personales cuando nos escribes, para qué los usa y cómo puedes ejercer tus derechos.',
  };
  expect(DESCRIPCIONES_LEGALES).toEqual(esperadas);
  for (const pagina of paginasDelSitio()) {
    await page.goto(`/legal/${pagina.documento}/`);
    await expect(page.locator('meta[name="description"]')).toHaveAttribute(
      'content',
      esperadas[pagina.documento],
    );
  }
});

test('37. Pie, barra y copyright usan el nombre del negocio y no dejan rastro de Pharos', async ({
  page,
}) => {
  // El año del build, en hora de Colombia, calculado aparte del código del pie.
  const anio = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Bogota', year: 'numeric' }).format(new Date());
  const paginas = paginasDelSitio();
  const enlaces = paginas.map((pagina) => pagina.enlacePie);
  const rutas = ['/', ...paginas.map((pagina) => `/legal/${pagina.documento}/`)];
  for (const ruta of rutas) {
    const respuesta = await page.goto(ruta);
    expect(respuesta?.status(), ruta).toBe(200);
    await expect(page.locator('footer.pie'), `un pie en ${ruta}`).toHaveCount(1);
    await expect(page.locator('footer.pie a[href^="/legal/"]')).toHaveText(enlaces);
    await expect(page.locator('footer.pie')).toContainText(`© ${anio} ${negocio.nombre}`);
    await expect(page.locator('footer.pie img, header.legal-barra img')).toHaveCount(0);
    expect(await page.title(), ruta).not.toContain('Pharos');
    const cabecera =
      ruta === '/' ? '' : await page.locator('header.legal-barra').innerHTML();
    const pie = await page.locator('footer.pie').innerHTML();
    // Solo un sitio de muestra nombra a Pharos, una vez y en su aviso.
    const partes = `${cabecera} ${pie}`.split('Sitio de muestra de Pharos Dev, negocio ficticio');
    expect(partes, `aviso de sitio de muestra en ${ruta}`).toHaveLength(SITIO_DE_MUESTRA ? 2 : 1);
    expect(partes.join('').toLowerCase(), ruta).not.toContain('pharos');
  }

  for (const pagina of paginas) {
    await page.goto(`/legal/${pagina.documento}/`);
    const enlacesInicio = page.locator('header.legal-barra a[href="/"]');
    await expect(enlacesInicio).toHaveCount(2);
    await expect(enlacesInicio).toHaveText([negocio.nombre, 'Volver al inicio']);
  }
});

test('38. Los estilos legales y del pie solo usan variables definidas en tokens.css', () => {
  const leer = (ruta: string): string => readFileSync(path.join(RAIZ, ruta), 'utf8');
  const tokens = leer('src/styles/tokens.css');
  const definidas = new Set(
    [...tokens.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((coincidencia) => coincidencia[1]),
  );
  const usadas = new Set<string>();
  for (const archivo of ['src/styles/legal.css', 'src/styles/pie.css']) {
    for (const coincidencia of leer(archivo).matchAll(/var\((--[a-z0-9-]+)(?:\s*,[^)]*)?\)/g)) {
      usadas.add(coincidencia[1]);
    }
  }
  const faltantes = [...usadas].filter((variable) => !definidas.has(variable));
  expect(faltantes).toEqual([]);
  expect(usadas.size).toBeGreaterThan(0);
});

test('39. En impresión el pie de la portada también se oculta', async ({ page }) => {
  await page.goto('/');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('footer.pie')).toBeHidden();
  await expect(page.locator('main')).toBeVisible();
});

function permitido(ruta: string, detalle: DetalleTitulo, mensaje = ''): boolean {
  return esProblemaTituloLegalPermitido({ regla: 'R5', ruta, mensaje, detalle });
}

test('40. La excepción de título legal decide por el detalle, sin leer el mensaje', () => {
  const ruta = '/legal/datos-personales/';
  for (const mensaje of [
    '',
    'el título es demasiado largo',
    'el <title> mide 71 caracteres (máximo 60)',
    'falta el elemento <title>',
  ]) {
    expect(permitido(ruta, { motivo: 'largo', largo: 70 }, mensaje), mensaje).toBe(true);
  }
  for (const mensaje of [
    '',
    'el título es demasiado largo',
    'el <title> mide 70 caracteres (máximo 60)',
  ]) {
    expect(permitido(ruta, { motivo: 'largo', largo: 71 }, mensaje), mensaje).toBe(false);
  }

  const mismoDocumento: DetalleTitulo = {
    motivo: 'repetido',
    otras: ['/legal/datos-personales/2026-12-19/'],
  };
  const otroDocumento: DetalleTitulo = { motivo: 'repetido', otras: ['/legal/cookies/'] };
  for (const mensaje of ['', 'título duplicado', 'el título "X" está repetido en /legal/cookies/']) {
    expect(permitido(ruta, mismoDocumento, mensaje), mensaje).toBe(true);
  }
  for (const mensaje of [
    '',
    'título duplicado',
    'el título "X" está repetido en /legal/datos-personales/2026-12-19/',
  ]) {
    expect(permitido(ruta, otroDocumento, mensaje), mensaje).toBe(false);
  }

  expect(permitido(ruta, { motivo: 'falta' }, 'el <title> mide 61 caracteres (máximo 60)')).toBe(
    false,
  );
});

test('41. Un título repetido solo se permite entre páginas del mismo documento legal', () => {
  const repetido = (ruta: string, otras: string[]): boolean =>
    permitido(ruta, { motivo: 'repetido', otras });

  expect(
    repetido('/legal/cookies/2026-12-19/', ['/legal/cookies/', '/legal/cookies/2025-01-01/']),
  ).toBe(true);
  expect(repetido('/legal/terminos/', ['/legal/cookies/'])).toBe(false);
  expect(
    repetido('/legal/terminos/', [
      '/legal/terminos/2026-12-19/',
      '/legal/terminos/2025-01-01/',
      '/legal/reembolso/',
    ]),
  ).toBe(false);
  expect(
    repetido('/legal/terminos/', ['/legal/cookies/', '/legal/terminos/2026-12-19/']),
  ).toBe(false);
  expect(repetido('/legal/terminos/', ['/'])).toBe(false);
  expect(repetido('/legal/terminos/', ['/legal/terminos/2026-12-19/', '/'])).toBe(false);
  expect(repetido('/legal/terminos/', [])).toBe(false);
  // Dos páginas que no son legales no comparten documento.
  expect(repetido('/otra/', ['/'])).toBe(false);
});

test('42. Los títulos ausentes o vacíos y las demás reglas nunca se permiten en páginas legales', () => {
  const rutas = [
    '/legal/terminos/',
    '/legal/datos-personales/',
    '/legal/cookies/2026-12-19/',
    '/legal/reembolso/',
  ];
  for (const ruta of rutas) {
    expect(permitido(ruta, { motivo: 'falta' }), `falta en ${ruta}`).toBe(false);
    expect(permitido(ruta, { motivo: 'vacio' }), `vacío en ${ruta}`).toBe(false);
    for (const regla of ['R1', 'R2', 'R3', 'R4', 'R6', 'R7'] as const) {
      expect(
        esProblemaTituloLegalPermitido({
          regla,
          ruta,
          mensaje: 'el <title> mide 61 caracteres (máximo 60)',
        }),
        `${regla} en ${ruta}`,
      ).toBe(false);
    }
  }
});

test('43. Los problemas de revisarSeo pasan por la excepción de título legal', () => {
  const pagina = (ruta: string, titulo: string): { ruta: string; html: string } => ({
    ruta,
    html: [
      '<!doctype html>',
      '<html lang="es-CO">',
      '<head>',
      `<title>${titulo}</title>`,
      `<meta name="description" content="${'d'.repeat(120)}">`,
      '</head>',
      '<body><main><h1>Documento legal</h1></main></body>',
      '</html>',
    ].join('\n'),
  });
  const resumir = (problema: ProblemaSeo): string =>
    `${problema.ruta} ${problema.regla === 'R5' ? problema.detalle.motivo : problema.regla}`;
  const revisar = (paginas: Array<{ ruta: string; html: string }>) => {
    const todos = revisarSeo(paginas).problemas;
    return {
      todos: todos.map(resumir),
      quedan: todos
        .filter((problema) => !esProblemaTituloLegalPermitido(problema))
        .map(resumir),
    };
  };

  const largos = revisar([
    pagina('/legal/terminos/', 'a'.repeat(60)),
    pagina('/legal/datos-personales/', 'b'.repeat(61)),
    pagina('/legal/cookies/', 'c'.repeat(70)),
    pagina('/legal/reembolso/', 'e'.repeat(71)),
  ]);
  expect(largos.todos).toEqual([
    '/legal/datos-personales/ largo',
    '/legal/cookies/ largo',
    '/legal/reembolso/ largo',
  ]);
  expect(largos.quedan).toEqual(['/legal/reembolso/ largo']);

  const mismoDocumento = revisar([
    pagina('/legal/terminos/', 'Términos y condiciones'),
    pagina('/legal/terminos/2026-12-19/', 'Términos y condiciones'),
  ]);
  expect(mismoDocumento.todos).toEqual([
    '/legal/terminos/ repetido',
    '/legal/terminos/2026-12-19/ repetido',
  ]);
  expect(mismoDocumento.quedan).toEqual([]);

  const otroDocumento = revisar([
    pagina('/legal/terminos/', 'Título compartido'),
    pagina('/legal/cookies/', 'Título compartido'),
  ]);
  expect(otroDocumento.quedan).toEqual(['/legal/terminos/ repetido', '/legal/cookies/ repetido']);

  // Largo y repetido a la vez: cada problema se decide por separado.
  const muyLargoMismoDocumento = revisar([
    pagina('/legal/terminos/', 'f'.repeat(71)),
    pagina('/legal/terminos/2026-12-19/', 'f'.repeat(71)),
  ]);
  expect(muyLargoMismoDocumento.quedan).toEqual([
    '/legal/terminos/ largo',
    '/legal/terminos/2026-12-19/ largo',
  ]);
  const largoOtroDocumento = revisar([
    pagina('/legal/terminos/', 'g'.repeat(65)),
    pagina('/legal/cookies/', 'g'.repeat(65)),
  ]);
  expect(largoOtroDocumento.quedan).toEqual([
    '/legal/terminos/ repetido',
    '/legal/cookies/ repetido',
  ]);
});

test('44. Las rutas parecidas a una página legal no tienen la excepción de título', () => {
  for (const ruta of [
    '/legal/',
    '/legal/terminos',
    '/legal/terminos/extra/',
    '/legal/terminos/2026-12-19',
    '/legal/terminos/2026-12-19/extra/',
    '/otra/legal/terminos/',
  ]) {
    expect(permitido(ruta, { motivo: 'largo', largo: 61 }), ruta).toBe(false);
    expect(permitido('/legal/terminos/', { motivo: 'repetido', otras: [ruta] }), ruta).toBe(false);
  }
});
