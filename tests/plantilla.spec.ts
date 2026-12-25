import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { SITIO_DE_MUESTRA } from '../src/lib/negocio.ts';

const DIST = path.resolve(process.cwd(), 'dist-pruebas');
const DIST_DEMO = path.resolve(process.cwd(), 'dist-demo');
const SITIO_URL_ESPERADO = 'https://ejemplo.com';
// Sin modo demo, solo el sitio de muestra deja de anunciar el sitemap.
const ROBOTS_ESPERADO = SITIO_DE_MUESTRA
  ? 'User-agent: *\nAllow: /\n'
  : 'User-agent: *\nAllow: /\nSitemap: https://ejemplo.com/sitemap-index.xml\n';

function listarHtml(dir: string, raiz = dir): string[] {
  const entradas = readdirSync(dir, { withFileTypes: true });
  const archivos = entradas.flatMap((entrada) => {
    const completa = path.join(dir, entrada.name);
    if (entrada.isDirectory()) {
      return listarHtml(completa, raiz);
    }
    if (entrada.name.endsWith('.html')) {
      return [path.relative(raiz, completa).split(path.sep).join('/')];
    }
    return [];
  });
  return archivos.sort();
}

function urlDeArchivo(relativo: string): string {
  if (relativo === 'index.html') {
    return '/';
  }
  if (relativo.endsWith('/index.html')) {
    return `/${relativo.slice(0, -'/index.html'.length)}/`;
  }
  return `/${relativo}`;
}

// Las pruebas de modo demo y de SITIO_URL compilan en dist-demo y leen
// directamente los HTML y el robots.txt generados en disco. Así no hace falta
// levantar otro servidor ni usar otro puerto.
function ejecutarBuildDistDemo(
  variables: Record<string, string | undefined>,
): { estado: number | null; salida: string } {
  rmSync(DIST_DEMO, { recursive: true, force: true });
  const env: Record<string, string | undefined> = {
    ...process.env,
    SITIO_URL: SITIO_URL_ESPERADO,
    SITIO_DEMO: '',
    SITIO_PRUEBAS: '1',
  };
  for (const [clave, valor] of Object.entries(variables)) {
    if (valor === undefined) {
      delete env[clave];
    } else {
      env[clave] = valor;
    }
  }
  const resultado = spawnSync('npx astro build --outDir dist-demo', {
    cwd: process.cwd(),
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

function construirEnDistDemo(
  variables: Record<string, string | undefined>,
): { estado: number | null; salida: string } {
  const resultado = ejecutarBuildDistDemo(variables);
  if (resultado.estado !== 0) {
    throw new Error(`astro build falló (código ${resultado.estado}):\n${resultado.salida}`);
  }
  return resultado;
}

function construirDemo(valorSitioDemo: string): void {
  construirEnDistDemo({ SITIO_DEMO: valorSitioDemo });
}

// Una sola regla, para todo el sitio: con otra ruta, o sin sangría, Cloudflare
// deja páginas sin esos encabezados. Las líneas vacías y los comentarios se los salta.
function parsearHeadersCloudflare(texto: string): Map<string, string> {
  const mapa = new Map<string, string>();
  const [regla, ...lineas] = texto.split(/\r?\n/).filter((linea) => !/^\s*(?:#|$)/.test(linea));
  expect(regla, '_headers empieza por la regla de todo el sitio').toBe('/*');
  for (const linea of lineas) {
    const [, nombre, valor] = /^[ \t]+([A-Za-z-]+):[ \t]*(\S.*?)[ \t]*$/.exec(linea) ?? [];
    expect(nombre, `_headers: no es un encabezado de esa regla: ${linea}`).toBeDefined();
    expect(mapa.has(nombre), `_headers repite ${nombre}`).toBe(false);
    mapa.set(nombre, valor);
  }
  return mapa;
}

// Los de seguridad van solo con `Header always set`: con otra forma, Apache los
// envía dos veces o los quita.
function parsearHeadersHtaccess(texto: string, deSeguridad: string[]): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const linea of texto.split(/\r?\n/).map((cruda) => cruda.trim())) {
    if (!/^Header\s/i.test(linea)) continue;
    const coincidencia = /^Header\s+always\s+set\s+(\S+)\s+"(.*)"$/i.exec(linea);
    if (coincidencia) {
      expect(mapa.has(coincidencia[1]), `.htaccess repite ${coincidencia[1]}`).toBe(false);
      mapa.set(coincidencia[1], coincidencia[2]);
      continue;
    }
    const tocado = deSeguridad.find((nombre) => linea.toLowerCase().includes(nombre.toLowerCase()));
    expect(tocado, `.htaccess: ${linea}`).toBeUndefined();
  }
  return mapa;
}

test('1. La página de inicio carga sin errores de consola ni respuestas 4xx o 5xx', async ({
  page,
}) => {
  const erroresConsola: string[] = [];
  const erroresPagina: string[] = [];
  const respuestasMalas: string[] = [];

  page.on('console', (mensaje) => {
    if (mensaje.type() === 'error') {
      erroresConsola.push(mensaje.text());
    }
  });
  page.on('pageerror', (error) => {
    erroresPagina.push(error.message);
  });
  page.on('response', (respuesta) => {
    if (respuesta.status() >= 400) {
      respuestasMalas.push(`${respuesta.status()} ${respuesta.url()}`);
    }
  });

  const respuesta = await page.goto('/');
  expect(respuesta?.status()).toBe(200);
  await page.evaluate(() => document.fonts.ready);

  expect(erroresConsola).toEqual([]);
  expect(erroresPagina).toEqual([]);
  expect(respuestasMalas).toEqual([]);
});

test('2. Sin desborde horizontal a 360, 768 y 1440 px en todas las páginas', async ({ page }) => {
  const paginas = listarHtml(DIST);
  expect(paginas).toContain('index.html');
  expect(paginas).toContain('404.html');

  for (const ancho of [360, 768, 1440]) {
    await page.setViewportSize({ width: ancho, height: 800 });
    for (const relativo of paginas) {
      const url = urlDeArchivo(relativo);
      await page.goto(url);
      const sinDesborde = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth,
      );
      expect(sinDesborde, `${url} a ${ancho}px no debe desbordar`).toBe(true);
    }
  }
});

test('3. axe sin violaciones serious ni critical en inicio y 404', async ({ page }) => {
  for (const url of ['/', '/no-existe']) {
    await page.goto(url);
    const resultado = await new AxeBuilder({ page }).analyze();
    const graves = resultado.violations.filter(
      (violacion) => violacion.impact === 'serious' || violacion.impact === 'critical',
    );
    expect(graves, `violaciones graves en ${url}`).toEqual([]);
  }
});

test('4. Exactamente un h1 en cada página', async ({ page }) => {
  const paginas = listarHtml(DIST);
  expect(paginas).toEqual(
    expect.arrayContaining(['index.html', '404.html', 'prueba-jsonld/index.html']),
  );
  expect(paginas.length).toBeGreaterThanOrEqual(3);

  for (const relativo of paginas) {
    const url = urlDeArchivo(relativo);
    await page.goto(url);
    const cantidadH1 = await page.locator('h1').count();
    expect(cantidadH1, `${url} debe tener exactamente un h1`).toBe(1);
  }
});

test('5. Una ruta que no existe muestra la página 404 con su h1', async ({ page }) => {
  const respuesta = await page.goto('/no-existe');
  expect(respuesta?.status()).toBe(404);
  await expect(page.locator('h1')).toHaveText('Página no encontrada');
  await expect(page.locator('a[href="/"]')).toBeVisible();
});

test('6. canonical y og:url usan SITIO_URL, salvo en páginas con noindex', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://ejemplo.com/',
  );
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
    'content',
    'https://ejemplo.com/',
  );
  await expect(page.locator('meta[name="twitter:card"]')).toHaveAttribute('content', 'summary');
  await expect(page.locator('meta[property="og:image"]')).toHaveCount(0);
  await expect(page.locator('script[type="application/ld+json"]')).toHaveCount(0);

  await page.goto('/404.html');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex, nofollow',
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);

  await page.goto('/prueba-jsonld/');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    'noindex, nofollow',
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveCount(0);
  await expect(page.locator('meta[property="og:url"]')).toHaveCount(0);

  construirEnDistDemo({ SITIO_DEMO: undefined, SITIO_URL: 'https://otro.co' });
  const inicioOtro = readFileSync(path.join(DIST_DEMO, 'index.html'), 'utf8');
  expect(inicioOtro).toContain('<link rel="canonical" href="https://otro.co/">');
  expect(inicioOtro).toContain('<meta property="og:url" content="https://otro.co/">');

  const pagina404Otro = readFileSync(path.join(DIST_DEMO, '404.html'), 'utf8');
  expect(pagina404Otro).toContain('<meta name="robots" content="noindex, nofollow">');
  expect(pagina404Otro).not.toContain('<link rel="canonical"');
  expect(pagina404Otro).not.toContain('<meta property="og:url"');

  const paginaPruebaOtro = readFileSync(
    path.join(DIST_DEMO, 'prueba-jsonld', 'index.html'),
    'utf8',
  );
  expect(paginaPruebaOtro).toContain('<meta name="robots" content="noindex, nofollow">');
  expect(paginaPruebaOtro).not.toContain('<link rel="canonical"');
  expect(paginaPruebaOtro).not.toContain('<meta property="og:url"');
});

test('7. Sin SITIO_DEMO solo las páginas marcadas llevan noindex (en un sitio de muestra, todas) y robots.txt permite el rastreo', async ({
  request,
}) => {
  const paginas = listarHtml(DIST);
  expect(paginas).toContain('index.html');
  expect(paginas).toContain('404.html');
  expect(paginas).toContain('prueba-jsonld/index.html');

  for (const relativo of paginas) {
    const html = readFileSync(path.join(DIST, relativo), 'utf8');
    if (SITIO_DE_MUESTRA || relativo === '404.html' || relativo === 'prueba-jsonld/index.html' || /^legal\/(?:terminos|datos-personales|cookies|reembolso)\/\d{4}-\d{2}-\d{2}\/index\.html$/.test(relativo)) {
      expect(html, `${relativo} debe llevar noindex, nofollow`).toContain(
        '<meta name="robots" content="noindex, nofollow">',
      );
    } else {
      // Si un cliente agrega una página que debe llevar noindex (por ejemplo
      // /gracias), la suma a la condición de arriba.
      expect(html, `${relativo} no debe tener noindex`).not.toMatch(
        /<meta[^>]+name="robots"[^>]+noindex/i,
      );
    }
  }

  const respuesta = await request.get('/robots.txt');
  expect(respuesta.status()).toBe(200);
  expect(await respuesta.text()).toBe(
    ROBOTS_ESPERADO,
  );
});

test('8. Con SITIO_DEMO=1 el inicio y la 404 llevan noindex y robots.txt permite el rastreo sin sitemap', async () => {
  construirDemo('1');

  const paginas = listarHtml(DIST_DEMO);
  expect(paginas).toContain('index.html');
  expect(paginas).toContain('404.html');

  for (const relativo of paginas) {
    const html = readFileSync(path.join(DIST_DEMO, relativo), 'utf8');
    expect(html, `${relativo} debe llevar noindex, nofollow`).toContain(
      '<meta name="robots" content="noindex, nofollow">',
    );
  }

  const robots = readFileSync(path.join(DIST_DEMO, 'robots.txt'), 'utf8');
  expect(robots).toBe('User-agent: *\nAllow: /\n');
});

test('9. Con SITIO_DEMO distinto de 1 el sitio se comporta como sin la variable', async () => {
  for (const valor of ['', '0', '01', '1 ', ' 1', 'true']) {
    construirDemo(valor);

    for (const relativo of listarHtml(DIST_DEMO)) {
      if (relativo === 'prueba-jsonld/index.html') {
        continue;
      }
      const html = readFileSync(path.join(DIST_DEMO, relativo), 'utf8');
      if (SITIO_DE_MUESTRA || relativo === '404.html' || /^legal\/(?:terminos|datos-personales|cookies|reembolso)\/\d{4}-\d{2}-\d{2}\/index\.html$/.test(relativo)) {
        expect(html, `${relativo} con SITIO_DEMO=${JSON.stringify(valor)} debe llevar noindex`).toContain(
          '<meta name="robots" content="noindex, nofollow">',
        );
      } else {
        expect(
          html,
          `${relativo} con SITIO_DEMO=${JSON.stringify(valor)} no debe tener noindex`,
        ).not.toMatch(/<meta[^>]+name="robots"[^>]+noindex/i);
      }
    }

    const robots = readFileSync(path.join(DIST_DEMO, 'robots.txt'), 'utf8');
    expect(robots, `robots.txt con SITIO_DEMO=${JSON.stringify(valor)}`).toBe(
      ROBOTS_ESPERADO,
    );
  }
});

test('10. dist/sitemap-index.xml existe y el sitemap no lista la 404', () => {
  const rutaIndice = path.join(DIST, 'sitemap-index.xml');
  expect(existsSync(rutaIndice)).toBe(true);

  const indice = readFileSync(rutaIndice, 'utf8');
  expect(indice).toContain('https://ejemplo.com/sitemap-0.xml');

  const rutaUrls = path.join(DIST, 'sitemap-0.xml');
  expect(existsSync(rutaUrls)).toBe(true);
  const urls = readFileSync(rutaUrls, 'utf8');
  expect(urls).toContain('<loc>https://ejemplo.com/</loc>');
  expect(urls).not.toContain('404');
  expect(urls).not.toContain('prueba-jsonld');
});

test('11. _headers y .htaccess declaran los mismos seis encabezados de seguridad', () => {
  const esperados: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'X-Frame-Options': 'DENY',
    'Strict-Transport-Security': 'max-age=31536000',
    'Content-Security-Policy':
      "default-src 'self'; object-src 'none'; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  };

  const textoCloudflare = readFileSync(path.join(DIST, '_headers'), 'utf8');
  const textoHtaccess = readFileSync(path.join(DIST, '.htaccess'), 'utf8');
  const headersCloudflare = parsearHeadersCloudflare(textoCloudflare);
  const headersHtaccess = parsearHeadersHtaccess(textoHtaccess, Object.keys(esperados));

  expect(headersCloudflare.size).toBe(6);
  expect(headersHtaccess.size).toBe(6);

  for (const [nombre, valor] of Object.entries(esperados)) {
    expect(headersCloudflare.get(nombre), `_headers: ${nombre}`).toBe(valor);
    expect(headersHtaccess.get(nombre), `.htaccess: ${nombre}`).toBe(valor);
  }

  const condHttps = textoHtaccess.indexOf('RewriteCond %{HTTPS} off');
  const condProxy = textoHtaccess.indexOf('RewriteCond %{HTTP:X-Forwarded-Proto} !https');
  const regla = textoHtaccess.indexOf('RewriteRule ');
  expect(condHttps).toBeGreaterThanOrEqual(0);
  expect(condProxy).toBeGreaterThanOrEqual(0);
  expect(regla).toBeGreaterThan(condHttps);
  expect(regla).toBeGreaterThan(condProxy);

  const abreRewrite = textoHtaccess.indexOf('<IfModule mod_rewrite.c>');
  const cierraRewrite = textoHtaccess.indexOf('</IfModule>', abreRewrite);
  expect(abreRewrite).toBeGreaterThanOrEqual(0);
  expect(cierraRewrite).toBeGreaterThan(regla);
  expect(condHttps).toBeGreaterThan(abreRewrite);
  expect(condProxy).toBeGreaterThan(abreRewrite);

  expect(textoHtaccess).toContain('<IfModule mod_headers.c>');
  expect(textoHtaccess).toMatch(
    /<IfModule mod_headers\.c>[\s\S]*?Header always set Strict-Transport-Security "max-age=31536000"[\s\S]*?<\/IfModule>/,
  );
  expect(textoHtaccess).toContain('ErrorDocument 404 /404.html');
});

test('12. El JSON-LD escapa < y conserva el texto original', async ({ request }) => {
  const respuesta = await request.get('/prueba-jsonld/');
  expect(respuesta.status()).toBe(200);
  const html = await respuesta.text();

  expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
  expect(html).toContain('<meta property="og:image" content="https://ejemplo.com/imagen-redes.png">');
  expect(html).toContain('<meta name="twitter:card" content="summary_large_image">');
  expect(html).not.toContain('</script><script>alert(1)</script>');

  const coincidencia = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
  expect(coincidencia).not.toBeNull();
  const contenido = coincidencia![1];
  expect(contenido).not.toContain('</script><script>');
  expect(contenido).toContain('\\u003c');

  const datos = JSON.parse(contenido) as Record<string, unknown>;
  expect(datos).toEqual({
    nombre: 'Prueba JSON-LD',
    texto: '</script><script>alert(1)</script>',
  });
});

test('13. SITIO_URL exige un origen http o https válido y usa el origen en canonical', () => {
  const invalidos = [
    'https://a.co/sub',
    'https://a.co?x=1',
    'https://a.co/?',
    'https://a.co/#seccion',
    'ftp://a.co',
    'no-es-url',
    'https://u@a.co',
    'https://:clave@a.co',
    ' https://a.co',
  ];
  for (const valor of invalidos) {
    const resultado = ejecutarBuildDistDemo({ SITIO_URL: valor });
    expect(resultado.estado, `SITIO_URL=${valor} debe hacer fallar el build`).not.toBe(0);
    expect(resultado.salida, `el error debe nombrar ${valor}`).toContain(valor);
    expect(resultado.salida).toContain('origen http o https');
  }

  for (const valor of ['https://a.co/', 'https://a.co']) {
    construirEnDistDemo({ SITIO_URL: valor, SITIO_DEMO: undefined });
    const inicio = readFileSync(path.join(DIST_DEMO, 'index.html'), 'utf8');
    expect(inicio, `canonical con SITIO_URL=${valor}`).toContain(
      '<link rel="canonical" href="https://a.co/">',
    );
    expect(inicio, `og:url con SITIO_URL=${valor}`).toContain(
      '<meta property="og:url" content="https://a.co/">',
    );
  }

  const sinUrl = ejecutarBuildDistDemo({
    SITIO_URL: undefined,
    SITIO_DEMO: undefined,
    SITIO_PRUEBAS: undefined,
  });
  expect(sinUrl.estado, 'SITIO_URL sin definir debe hacer fallar el build').not.toBe(0);
  expect(sinUrl.salida).toContain('Falta SITIO_URL');
  expect(sinUrl.salida).toContain('https://tunegocio.com');

  const urlVacia = ejecutarBuildDistDemo({
    SITIO_URL: '',
    SITIO_DEMO: undefined,
    SITIO_PRUEBAS: undefined,
  });
  expect(urlVacia.estado, 'SITIO_URL vacía debe hacer fallar el build').not.toBe(0);
  expect(urlVacia.salida).toContain('Falta SITIO_URL');
  expect(urlVacia.salida).toContain('https://tunegocio.com');

  const enDemo = construirEnDistDemo({
    SITIO_URL: undefined,
    SITIO_DEMO: '1',
    SITIO_PRUEBAS: undefined,
  });
  expect(enDemo.salida).not.toContain('Aviso: SITIO_URL');
  const inicioDemo = readFileSync(path.join(DIST_DEMO, 'index.html'), 'utf8');
  expect(inicioDemo).toContain('<link rel="canonical" href="https://ejemplo.com/">');

  const enPruebas = construirEnDistDemo({
    SITIO_URL: undefined,
    SITIO_DEMO: undefined,
    SITIO_PRUEBAS: '1',
  });
  expect(enPruebas.salida).not.toContain('Aviso: SITIO_URL');
  const inicioPruebas = readFileSync(path.join(DIST_DEMO, 'index.html'), 'utf8');
  expect(inicioPruebas).toContain('<link rel="canonical" href="https://ejemplo.com/">');
});

test('14. SITIO_DEMO avisa con valores no reconocidos y solo el 1 exacto activa el modo demo', () => {
  for (const valor of ['true', '01', '1 ', ' 1']) {
    const resultado = construirEnDistDemo({ SITIO_DEMO: valor });
    expect(resultado.estado, `SITIO_DEMO=${JSON.stringify(valor)} debe compilar`).toBe(0);
    expect(resultado.salida, `debe advertir por ${JSON.stringify(valor)}`).toContain(
      `SITIO_DEMO="${valor}"`,
    );
    const robots = readFileSync(path.join(DIST_DEMO, 'robots.txt'), 'utf8');
    expect(robots, `robots.txt con SITIO_DEMO=${JSON.stringify(valor)}`).toBe(
      ROBOTS_ESPERADO,
    );
  }

  for (const valor of ['1', '0', '']) {
    const resultado = construirEnDistDemo({ SITIO_DEMO: valor });
    expect(resultado.estado, `SITIO_DEMO=${JSON.stringify(valor)} debe compilar`).toBe(0);
    expect(
      resultado.salida,
      `SITIO_DEMO=${JSON.stringify(valor)} no debe advertir`,
    ).not.toContain('Aviso: SITIO_DEMO');
  }
});

test('15. prueba-jsonld solo se genera con SITIO_PRUEBAS=1', () => {
  construirEnDistDemo({ SITIO_PRUEBAS: undefined, SITIO_DEMO: undefined });
  expect(existsSync(path.join(DIST_DEMO, 'prueba-jsonld', 'index.html'))).toBe(false);
  expect(listarHtml(DIST_DEMO)).not.toContain('prueba-jsonld/index.html');
  expect(existsSync(path.join(process.cwd(), 'src', 'pages', 'prueba-jsonld.astro'))).toBe(false);
  expect(existsSync(path.join(process.cwd(), 'pruebas', 'prueba-jsonld.astro'))).toBe(true);

  construirEnDistDemo({ SITIO_PRUEBAS: '1', SITIO_DEMO: undefined });
  expect(existsSync(path.join(DIST_DEMO, 'prueba-jsonld', 'index.html'))).toBe(true);
  expect(listarHtml(DIST_DEMO)).toContain('prueba-jsonld/index.html');
});

test('16. og:image resuelve una imagen relativa contra SITIO_URL', () => {
  construirEnDistDemo({
    SITIO_PRUEBAS: '1',
    SITIO_PRUEBA_IMAGEN: '/redes.png',
    SITIO_DEMO: undefined,
  });
  const html = readFileSync(path.join(DIST_DEMO, 'prueba-jsonld', 'index.html'), 'utf8');
  expect(html).toContain('<meta property="og:image" content="https://ejemplo.com/redes.png">');
});

test('17. El sitemap filtra por ruta y no por el dominio de SITIO_URL', () => {
  construirEnDistDemo({
    SITIO_URL: 'https://prueba-jsonld.com',
    SITIO_PRUEBAS: '1',
    SITIO_DEMO: undefined,
  });
  const urls = readFileSync(path.join(DIST_DEMO, 'sitemap-0.xml'), 'utf8');
  expect(urls).toContain('<loc>https://prueba-jsonld.com/</loc>');
  expect(urls).not.toContain('404');
  expect(urls).not.toContain('https://prueba-jsonld.com/prueba-jsonld');
});

test("18. outDir es dist-pruebas solo con SITIO_PRUEBAS=1 y dist en cualquier otro caso", () => {
  function leerOutDir(valor: string | undefined): string {
    const env: Record<string, string | undefined> = {
      ...process.env,
      SITIO_URL: SITIO_URL_ESPERADO,
      SITIO_DEMO: '',
    };
    if (valor === undefined) {
      delete env.SITIO_PRUEBAS;
    } else {
      env.SITIO_PRUEBAS = valor;
    }
    const resultado = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        "const m = await import('./astro.config.mjs'); console.log(m.default.outDir);",
      ],
      { cwd: process.cwd(), env, encoding: 'utf8', timeout: 30_000 },
    );
    expect(resultado.status, resultado.stderr ?? '').toBe(0);
    return (resultado.stdout ?? '').trim().split(/\r?\n/).pop() ?? '';
  }

  expect(leerOutDir('1')).toBe('dist-pruebas');
  for (const valor of [undefined, '', '0', 'true', '01', '1 ', ' 1']) {
    expect(
      leerOutDir(valor),
      `SITIO_PRUEBAS=${JSON.stringify(valor)} debe compilar en dist`,
    ).toBe('dist');
  }
});

test('19. Sin SITIO_URL, astro build falla sin demo ni pruebas y astro check termina con código 0', () => {
  const build = ejecutarBuildDistDemo({
    SITIO_URL: undefined,
    SITIO_DEMO: undefined,
    SITIO_PRUEBAS: undefined,
  });
  expect(build.estado, 'astro build sin SITIO_URL debe fallar').not.toBe(0);
  expect(build.salida).toContain('Falta SITIO_URL');
  expect(build.salida).toContain('https://tunegocio.com');
  expect(existsSync(path.join(DIST_DEMO, 'index.html'))).toBe(false);

  for (const [etiqueta, variables] of [
    ['SITIO_DEMO=true', { SITIO_DEMO: 'true', SITIO_PRUEBAS: undefined }],
    ['SITIO_PRUEBAS=0', { SITIO_DEMO: undefined, SITIO_PRUEBAS: '0' }],
  ] as const) {
    const resultado = ejecutarBuildDistDemo({
      SITIO_URL: undefined,
      ...variables,
    });
    expect(resultado.estado, `${etiqueta} sin SITIO_URL debe fallar`).not.toBe(0);
    expect(resultado.salida, `${etiqueta} sin SITIO_URL`).toContain('Falta SITIO_URL');
  }

  const env: Record<string, string | undefined> = { ...process.env };
  delete env.SITIO_URL;
  delete env.SITIO_DEMO;
  delete env.SITIO_PRUEBAS;
  const check = spawnSync('npx astro check', {
    cwd: process.cwd(),
    env,
    encoding: 'utf8',
    timeout: 120_000,
    shell: true,
  });
  const salidaCheck = `${check.stdout ?? ''}\n${check.stderr ?? ''}`;
  expect(check.status, salidaCheck).toBe(0);
  expect(salidaCheck).toContain('Aviso: SITIO_URL no está definida');
});
