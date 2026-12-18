import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const DIST = path.resolve(process.cwd(), 'dist');
const DIST_DEMO = path.resolve(process.cwd(), 'dist-demo');
const SITIO_URL_ESPERADO = 'https://ejemplo.com';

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
function construirEnDistDemo(variables: Record<string, string | undefined>): void {
  rmSync(DIST_DEMO, { recursive: true, force: true });
  const env: Record<string, string | undefined> = {
    ...process.env,
    SITIO_URL: SITIO_URL_ESPERADO,
  };
  for (const [clave, valor] of Object.entries(variables)) {
    if (valor === undefined) {
      delete env[clave];
    } else {
      env[clave] = valor;
    }
  }
  execSync('npx astro build --outDir dist-demo', {
    cwd: process.cwd(),
    env,
    stdio: 'pipe',
    timeout: 120_000,
  });
}

function construirDemo(valorSitioDemo: string): void {
  construirEnDistDemo({ SITIO_DEMO: valorSitioDemo });
}

function parsearHeadersCloudflare(texto: string): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const linea of texto.split(/\r?\n/)) {
    const limpia = linea.trim();
    if (!limpia || limpia.startsWith('#') || limpia === '/*') {
      continue;
    }
    const separador = limpia.indexOf(':');
    if (separador === -1) {
      continue;
    }
    mapa.set(limpia.slice(0, separador).trim(), limpia.slice(separador + 1).trim());
  }
  return mapa;
}

function parsearHeadersHtaccess(texto: string): Map<string, string> {
  const mapa = new Map<string, string>();
  for (const linea of texto.split(/\r?\n/)) {
    const coincidencia = linea.trim().match(/^Header\s+always\s+set\s+(\S+)\s+"(.*)"$/i);
    if (coincidencia) {
      mapa.set(coincidencia[1], coincidencia[2]);
    }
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

test('6. canonical y og:url son absolutos y usan la URL de SITIO_URL', async ({ page }) => {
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
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    'https://ejemplo.com/404/',
  );
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute(
    'content',
    'https://ejemplo.com/404/',
  );

  construirEnDistDemo({ SITIO_DEMO: undefined, SITIO_URL: 'https://otro.co' });
  const inicioOtro = readFileSync(path.join(DIST_DEMO, 'index.html'), 'utf8');
  expect(inicioOtro).toContain('<link rel="canonical" href="https://otro.co/">');
  expect(inicioOtro).toContain('<meta property="og:url" content="https://otro.co/">');

  const pagina404Otro = readFileSync(path.join(DIST_DEMO, '404.html'), 'utf8');
  expect(pagina404Otro).toContain('<link rel="canonical" href="https://otro.co/404/">');
  expect(pagina404Otro).toContain('<meta property="og:url" content="https://otro.co/404/">');
});

test('7. Sin SITIO_DEMO ninguna página tiene noindex y robots.txt permite el rastreo', async ({
  request,
}) => {
  for (const relativo of listarHtml(DIST)) {
    if (relativo === 'prueba-jsonld/index.html') {
      continue;
    }
    const html = readFileSync(path.join(DIST, relativo), 'utf8');
    expect(html, `${relativo} no debe tener noindex`).not.toMatch(
      /<meta[^>]+name="robots"[^>]+noindex/i,
    );
  }

  const respuesta = await request.get('/robots.txt');
  expect(respuesta.status()).toBe(200);
  expect(await respuesta.text()).toBe(
    'User-agent: *\nAllow: /\nSitemap: https://ejemplo.com/sitemap-index.xml\n',
  );
});

test('8. Con SITIO_DEMO=1 el inicio y la 404 llevan noindex y robots.txt bloquea', async () => {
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
  expect(robots).toContain('User-agent: *');
  expect(robots).toContain('Disallow: /');
  expect(robots).not.toContain('Sitemap:');
});

test('9. Con SITIO_DEMO=0 y SITIO_DEMO=true el sitio se comporta como sin la variable', async () => {
  for (const valor of ['0', 'true']) {
    construirDemo(valor);

    for (const relativo of listarHtml(DIST_DEMO)) {
      if (relativo === 'prueba-jsonld/index.html') {
        continue;
      }
      const html = readFileSync(path.join(DIST_DEMO, relativo), 'utf8');
      expect(html, `${relativo} con SITIO_DEMO=${valor} no debe tener noindex`).not.toMatch(
        /<meta[^>]+name="robots"[^>]+noindex/i,
      );
    }

    const robots = readFileSync(path.join(DIST_DEMO, 'robots.txt'), 'utf8');
    expect(robots, `robots.txt con SITIO_DEMO=${valor}`).toBe(
      'User-agent: *\nAllow: /\nSitemap: https://ejemplo.com/sitemap-index.xml\n',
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

test('11. _headers y .htaccess declaran los mismos cinco encabezados de seguridad', () => {
  const esperados: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
      "default-src 'self'; script-src 'self' https://static.cloudflareinsights.com; connect-src 'self' https://cloudflareinsights.com; img-src 'self' data:; style-src 'self' 'unsafe-inline'; font-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
  };

  const textoCloudflare = readFileSync(path.join(DIST, '_headers'), 'utf8');
  const textoHtaccess = readFileSync(path.join(DIST, '.htaccess'), 'utf8');
  const headersCloudflare = parsearHeadersCloudflare(textoCloudflare);
  const headersHtaccess = parsearHeadersHtaccess(textoHtaccess);

  expect(headersCloudflare.size).toBe(5);
  expect(headersHtaccess.size).toBe(5);

  for (const [nombre, valor] of Object.entries(esperados)) {
    expect(headersCloudflare.get(nombre), `_headers: ${nombre}`).toBe(valor);
    expect(headersHtaccess.get(nombre), `.htaccess: ${nombre}`).toBe(valor);
  }

  expect(textoHtaccess).toContain('RewriteCond %{HTTPS} off');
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
