import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { negocio, SITIO_DE_MUESTRA } from '../src/lib/negocio.ts';
import { borrarSitioTemporal, copiarSitio, fijarMuestra } from './ayudas/sitio-temporal.ts';

// Cada prueba compila una copia del repositorio con SITIO_DE_MUESTRA puesta a
// mano: así se prueban los dos valores en la plantilla, en el sitio de un
// cliente y en un sitio de muestra.
const RAIZ = process.cwd();
const BASE = path.join(RAIZ, 'test-results', 'sitio-de-muestra');
const NOINDEX = '<meta name="robots" content="noindex, nofollow">';
const AVISO = 'Sitio de muestra de Pharos Dev, negocio ficticio';
const VARIABLES = [
  'SITIO_DEMO',
  'SITIO_PRUEBAS',
  'SITIO_PRUEBA_SEO',
  'SITIO_FINAL',
  'LEGAL_ORIGEN_PRUEBAS',
  'FORMULARIO_ORIGEN_PRUEBAS',
];

const copias: string[] = [];
test.afterEach(() => {
  for (const copia of copias.splice(0)) borrarSitioTemporal(copia);
});

function copiaCon(muestra: boolean): string {
  mkdirSync(BASE, { recursive: true });
  const copia = mkdtempSync(path.join(BASE, 'caso-'));
  copias.push(copia);
  copiarSitio(copia);
  fijarMuestra(copia, muestra);
  return copia;
}

function correr(
  copia: string,
  argumentos: string[],
  variables: Record<string, string> = {},
): { estado: number | null; salida: string } {
  const env: Record<string, string | undefined> = { ...process.env };
  for (const clave of VARIABLES) delete env[clave];
  const resultado = spawnSync(process.execPath, argumentos, {
    cwd: copia,
    env: { ...env, SITIO_URL: 'https://ejemplo.com', ...variables },
    encoding: 'utf8',
    timeout: 120_000,
  });
  return {
    estado: resultado.status,
    salida: `${resultado.stdout ?? ''}\n${resultado.stderr ?? ''}`,
  };
}

function compilar(copia: string, demo?: string): { estado: number | null; salida: string } {
  rmSync(path.join(copia, 'dist'), { recursive: true, force: true });
  return correr(
    copia,
    [path.join('node_modules', 'astro', 'bin', 'astro.mjs'), 'build'],
    demo === undefined ? {} : { SITIO_DEMO: demo },
  );
}

function listarHtml(dir: string): string[] {
  return readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .map((archivo) => archivo.split(path.sep).join('/'))
    .filter((archivo) => archivo.endsWith('.html'));
}

// Si un cliente agrega una página que debe llevar noindex (por ejemplo
// /gracias), la suma aquí y en la prueba 7 de plantilla.spec.ts.
function llevaNoindexSiempre(relativo: string): boolean {
  return (
    relativo === '404.html' ||
    /^legal\/(?:terminos|datos-personales|cookies|reembolso)\/\d{4}-\d{2}-\d{2}\/index\.html$/.test(
      relativo,
    )
  );
}

function paginasRevisadas(salida: string): number {
  const coincidencia = /Revisión SEO: (\d+) páginas sin problemas/.exec(salida);
  expect(coincidencia, salida).not.toBeNull();
  return Number(coincidencia![1]);
}

test('M1. El sitio de un cliente se indexa: solo la 404 y las versiones fechadas llevan noindex', () => {
  test.setTimeout(300_000);
  const copia = copiaCon(false);
  for (const demo of [undefined, '0', 'true']) {
    const etiqueta = `SITIO_DEMO=${demo ?? 'sin definir'}`;
    const resultado = compilar(copia, demo);
    expect(resultado.estado, `${etiqueta}\n${resultado.salida}`).toBe(0);

    const dist = path.join(copia, 'dist');
    const paginas = listarHtml(dist);
    expect(paginas, etiqueta).toEqual(
      expect.arrayContaining(['index.html', '404.html', 'legal/terminos/index.html']),
    );
    for (const pagina of paginas) {
      const html = readFileSync(path.join(dist, pagina), 'utf8');
      if (llevaNoindexSiempre(pagina)) {
        expect(html, `${pagina} con ${etiqueta}`).toContain(NOINDEX);
      } else {
        expect(html, `${pagina} con ${etiqueta}`).not.toMatch(/noindex/i);
      }
      expect(html, `${pagina} con ${etiqueta}`).not.toContain(AVISO);
    }
    expect(readFileSync(path.join(dist, 'robots.txt'), 'utf8'), etiqueta).toBe(
      'User-agent: *\nAllow: /\nSitemap: https://ejemplo.com/sitemap-index.xml\n',
    );
    expect(paginasRevisadas(resultado.salida), etiqueta).toBe(
      paginas.filter((pagina) => !llevaNoindexSiempre(pagina)).length,
    );
  }
});

test('M2. Un sitio de muestra nunca se indexa, conserva el canonical, lo avisa en el pie y revisa el SEO de todas sus páginas', () => {
  test.setTimeout(300_000);
  const copia = copiaCon(true);
  for (const demo of [undefined, '0', '1', 'true']) {
    const etiqueta = `SITIO_DEMO=${demo ?? 'sin definir'}`;
    const resultado = compilar(copia, demo);
    expect(resultado.estado, `${etiqueta}\n${resultado.salida}`).toBe(0);

    const dist = path.join(copia, 'dist');
    const paginas = listarHtml(dist);
    expect(paginas, etiqueta).toEqual(
      expect.arrayContaining(['index.html', '404.html', 'legal/terminos/index.html']),
    );
    for (const pagina of paginas) {
      const html = readFileSync(path.join(dist, pagina), 'utf8');
      expect(html, `${pagina} con ${etiqueta}`).toContain(NOINDEX);
      if (!llevaNoindexSiempre(pagina)) {
        const url = `https://ejemplo.com/${pagina.replace(/index\.html$/, '')}`;
        expect(html, `${pagina} con ${etiqueta}`).toContain(`<link rel="canonical" href="${url}">`);
        expect(html, `${pagina} con ${etiqueta}`).toContain(
          `<meta property="og:url" content="${url}">`,
        );
      }
    }
    for (const pagina of ['index.html', 'legal/terminos/index.html']) {
      const html = readFileSync(path.join(dist, pagina), 'utf8');
      expect(html.split(AVISO), `aviso en ${pagina} con ${etiqueta}`).toHaveLength(2);
    }
    expect(readFileSync(path.join(dist, 'robots.txt'), 'utf8'), etiqueta).toBe(
      'User-agent: *\nAllow: /\n',
    );
    expect(paginasRevisadas(resultado.salida), etiqueta).toBe(
      paginas.filter((pagina) => pagina !== '404.html').length,
    );
  }
});

for (const muestra of [false, true]) {
  test(`M3. Con SITIO_DE_MUESTRA en ${muestra}, un error de SEO detiene el build y nombra la página y la regla`, () => {
    test.setTimeout(150_000);
    const copia = copiaCon(muestra);
    writeFileSync(
      path.join(copia, 'src', 'pages', 'dos-titulos.astro'),
      [
        '---',
        "import Base from '../layouts/Base.astro';",
        '---',
        `<Base titulo="Página con dos títulos" descripcion="${'d'.repeat(120)}">`,
        '  <main><h1>Primero</h1><h1>Segundo</h1></main>',
        '</Base>',
        '',
      ].join('\n'),
    );
    const resultado = compilar(copia);
    // En Windows, Node a veces se cae al salir con error y no devuelve 1.
    expect(resultado.estado, resultado.salida).not.toBe(0);
    expect(resultado.salida).toMatch(/^\/dos-titulos\/?: R1 \(/m);
    expect(resultado.salida).toContain('Revisión SEO: 1 problema(s)');
  });
}

test('M4. build:final se detiene si SITIO_DE_MUESTRA y --muestra no coinciden, y no le pasa --muestra a Astro', () => {
  test.setTimeout(120_000);
  const FAKE = pathToFileURL(path.join(RAIZ, 'tests', 'formulario', 'fake-child-process.mjs')).href;
  const casos = [
    { muestra: false, argumentos: [], astro: ['build'] },
    { muestra: false, argumentos: ['--muestra'], error: '--muestra es solo para sitios de muestra' },
    { muestra: true, argumentos: [], error: 'SITIO_DE_MUESTRA está en true' },
    { muestra: true, argumentos: ['--muestra'], astro: ['build'] },
    {
      muestra: true,
      argumentos: ['--outDir', 'dist-x', '--muestra'],
      astro: ['build', '--outDir', 'dist-x'],
    },
  ];
  const copias = new Map([
    [false, copiaCon(false)],
    [true, copiaCon(true)],
  ]);
  for (const [indice, caso] of casos.entries()) {
    const etiqueta = JSON.stringify(caso);
    const copia = copias.get(caso.muestra)!;
    const log = path.join(copia, `eventos-${indice}.jsonl`);
    const resultado = correr(
      copia,
      ['--import', FAKE, path.join('scripts', 'build-final.mjs'), ...caso.argumentos],
      { FAKE_CHILD_LOG: log },
    );
    if (caso.error !== undefined) {
      expect(resultado.estado, `${etiqueta}\n${resultado.salida}`).toBe(1);
      expect(resultado.salida, etiqueta).toContain(caso.error);
      expect(existsSync(log), `${etiqueta}: no debe compilar nada`).toBe(false);
      continue;
    }
    expect(resultado.estado, `${etiqueta}\n${resultado.salida}`).toBe(0);
    const eventos = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((linea) => JSON.parse(linea) as { kind: string; args: string[] });
    expect(eventos.map((evento) => evento.kind), etiqueta).toEqual(['build', 'vigentes']);
    expect(eventos[0].args.slice(1), etiqueta).toEqual(caso.astro);
  }
});

test('M5. La plantilla trae SITIO_DE_MUESTRA en false, para que un cliente nuevo nazca indexable', () => {
  const nombre: string = negocio.nombre;
  test.skip(nombre !== 'Nombre del negocio', 'Este repositorio ya es de un cliente o una muestra.');
  expect(SITIO_DE_MUESTRA).toBe(false);
});

test('M6. La copia no se lleva las claves del equipo, y al borrarla quedan las dependencias', () => {
  // Los archivos inventados van en una copia, que hace de repositorio: así no se
  // toca el config.php de quien corre la prueba. Las claves de la raíz, como las
  // de un archivo de entorno, no pasan porque la lista de lo que se copia es cerrada.
  const equipo = copiaCon(false);
  cpSync(path.join(RAIZ, 'tests', 'ayudas'), path.join(equipo, 'tests', 'ayudas'), {
    recursive: true,
  });
  const delEquipo = ['config.php', 'vigentes.json', 'vendor/autoload.php'];
  mkdirSync(path.join(equipo, 'servidor', 'privado', 'vendor'));
  for (const archivo of delEquipo) {
    writeFileSync(path.join(equipo, 'servidor', 'privado', archivo), 'clave inventada');
  }
  writeFileSync(path.join(equipo, 'clave-inventada.txt'), 'clave inventada');

  const codigo = `
    import { existsSync, readdirSync } from 'node:fs';
    import { borrarSitioTemporal, copiarSitio } from './tests/ayudas/sitio-temporal.ts';
    copiarSitio('copia');
    const raiz = readdirSync('copia').sort();
    const privado = readdirSync('copia/servidor/privado');
    const enlazado = existsSync('copia/node_modules/astro/package.json');
    borrarSitioTemporal('copia');
    console.log(JSON.stringify({ raiz, privado, enlazado, borrada: !existsSync('copia') }));
  `;
  const resultado = correr(equipo, ['--input-type=module-typescript', '-e', codigo]);
  expect(resultado.estado, resultado.salida).toBe(0);
  const visto = JSON.parse(resultado.salida.trim().split('\n')[0]) as {
    raiz: string[];
    privado: string[];
    enlazado: boolean;
    borrada: boolean;
  };
  expect(visto.raiz).toEqual([
    'astro.config.mjs',
    'node_modules',
    'package.json',
    'pruebas',
    'public',
    'scripts',
    'servidor',
    'src',
    'tsconfig.json',
  ]);
  expect(visto.privado).toContain('config.ejemplo.php');
  for (const nombre of ['config.php', 'vigentes.json', 'vendor']) {
    expect(visto.privado).not.toContain(nombre);
  }
  expect(visto.enlazado).toBe(true);
  expect(visto.borrada).toBe(true);
  expect(existsSync(path.join(equipo, 'node_modules', 'astro', 'package.json'))).toBe(true);
  expect(existsSync(path.join(RAIZ, 'node_modules', 'astro', 'package.json'))).toBe(true);
});
