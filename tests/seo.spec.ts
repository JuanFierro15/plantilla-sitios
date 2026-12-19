import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { configuracionSeo } from '../src/lib/configuracion-seo.ts';
import { esPaginaRevisable, formatearProblema, revisarSeo } from '../src/lib/revision-seo.ts';
import type { ConfiguracionSeo } from '../src/lib/configuracion-seo.ts';
import type { PaginaHtml, ResultadoRevision } from '../src/lib/revision-seo.ts';

const TITULO_VALIDO = 'Nota de prueba';
const TITULO_INICIO_VALIDO = 'Sitios web en Neiva';
const H1_INICIO_VALIDO = 'Sitios web para negocios en Neiva';
const DESCRIPCION_VALIDA = 'd'.repeat(120);
const HTML_NOINDEX = '<meta name="robots" content="noindex, nofollow">';

interface OpcionesHtml {
  titulo?: string | null;
  descripcion?: string | null;
  cuerpo?: string;
  extraHead?: string;
}

function htmlPagina(opciones: OpcionesHtml = {}): string {
  const titulo = opciones.titulo === undefined ? TITULO_VALIDO : opciones.titulo;
  const descripcion =
    opciones.descripcion === undefined ? DESCRIPCION_VALIDA : opciones.descripcion;
  const cuerpo = opciones.cuerpo ?? '<main><h1>Nota de prueba</h1></main>';
  return [
    '<!doctype html>',
    '<html lang="es-CO">',
    '<head>',
    '<meta charset="utf-8">',
    titulo === null ? '' : `<title>${titulo}</title>`,
    descripcion === null ? '' : `<meta name="description" content="${descripcion}">`,
    opciones.extraHead ?? '',
    '</head>',
    '<body>',
    cuerpo,
    '</body>',
    '</html>',
  ].join('\n');
}

function htmlInicio(opciones: OpcionesHtml = {}): string {
  return htmlPagina({
    ...opciones,
    titulo: opciones.titulo === undefined ? TITULO_INICIO_VALIDO : opciones.titulo,
    descripcion: opciones.descripcion === undefined ? DESCRIPCION_VALIDA : opciones.descripcion,
    cuerpo: opciones.cuerpo ?? `<main><h1>${H1_INICIO_VALIDO}</h1></main>`,
  });
}

function revisarPagina(
  ruta: string,
  html: string,
  configuracion: ConfiguracionSeo = configuracionSeo,
  esDemo = false,
): ResultadoRevision {
  return revisarSeo([{ ruta, html }], { configuracion, esDemo });
}

function reglas(resultado: ResultadoRevision): string[] {
  return resultado.problemas.map((problema) => problema.regla);
}

test('R1: exige exactamente un h1 por página', () => {
  const sinH1 = revisarPagina(
    '/otra/',
    htmlPagina({ cuerpo: '<main><p>Sin encabezados</p></main>' }),
  );
  expect(reglas(sinH1)).toEqual(['R1']);
  expect(sinH1.problemas[0].mensaje).toContain('0');
  expect(formatearProblema(sinH1.problemas[0])).toMatch(/^\/otra\/: R1 \(un solo h1\): /);

  const dosH1 = revisarPagina(
    '/otra/',
    htmlPagina({ cuerpo: '<main><h1>Uno</h1><h1>Dos</h1></main>' }),
  );
  expect(reglas(dosH1)).toEqual(['R1']);
  expect(dosH1.problemas[0].mensaje).toContain('2');

  const unH1 = revisarPagina('/otra/', htmlPagina());
  expect(unH1.problemas).toEqual([]);

  const inicioSinH1 = revisarPagina(
    '/',
    htmlInicio({ cuerpo: '<main><p>Sin h1 en la portada</p></main>' }),
  );
  expect(reglas(inicioSinH1)).toEqual(['R1']);
});

test('R2: exige que el primer encabezado sea el h1 y sin saltos hacia abajo', () => {
  const paginaConCuerpo = (cuerpo: string): ResultadoRevision =>
    revisarPagina('/otra/', htmlPagina({ cuerpo: `<main>${cuerpo}</main>` }));

  expect(
    paginaConCuerpo('<h1>Uno</h1><h2>Dos</h2><h3>Tres</h3>').problemas,
  ).toEqual([]);
  expect(
    paginaConCuerpo('<h1>Uno</h1><h2>Dos</h2><h3>Tres</h3><h2>Cuatro</h2><h3>Cinco</h3><h4>Seis</h4><h2>Siete</h2>')
      .problemas,
  ).toEqual([]);

  const saltoH3 = paginaConCuerpo('<h1>Uno</h1><h3>Salto</h3>');
  expect(reglas(saltoH3)).toEqual(['R2']);
  expect(saltoH3.problemas[0].mensaje).toContain('h3');

  const empiezaH2 = paginaConCuerpo('<h2>Primero</h2><h1>Segundo</h1>');
  expect(reglas(empiezaH2)).toEqual(['R2']);
  expect(empiezaH2.problemas[0].mensaje).toContain('h2');
  expect(empiezaH2.problemas[0].mensaje).toContain('h1');

  const saltoH4 = paginaConCuerpo('<h1>Uno</h1><h2>Dos</h2><h4>Cuatro</h4>');
  expect(reglas(saltoH4)).toEqual(['R2']);
  expect(saltoH4.problemas[0].mensaje).toContain('h4');
});

test('R3: valida el h1 de la página de inicio con límites, variantes, ciudad y acentos', () => {
  const casosValidos = [
    'Sitios web para negocios en Neiva',
    'Sitios web en Neiva para negocios locales con diseño moderno',
    'Páginas web en NEIVA',
    'Sitios web para negocios en neiva',
    'Sitios web en Neivá',
    'Sitio web para negocios en Neiva',
  ];
  for (const h1 of casosValidos) {
    const resultado = revisarPagina('/', htmlInicio({ cuerpo: `<main><h1>${h1}</h1></main>` }));
    expect(resultado.problemas, `debe pasar: ${h1}`).toEqual([]);
  }

  const deOncePalabras = revisarPagina(
    '/',
    htmlInicio({
      cuerpo:
        '<main><h1>Sitios web en Neiva para negocios locales con diseño moderno claro</h1></main>',
    }),
  );
  expect(reglas(deOncePalabras)).toEqual(['R3']);
  expect(deOncePalabras.problemas[0].mensaje).toContain('11');

  for (const h1 of [
    'Sitios webs en Neiva',
    'Que tu negocio se vea desde lejos',
    'Sitios web para tu negocio',
    'Negocios en Neiva',
  ]) {
    const resultado = revisarPagina('/', htmlInicio({ cuerpo: `<main><h1>${h1}</h1></main>` }));
    expect(reglas(resultado), `debe fallar: ${h1}`).toEqual(['R3']);
  }

  const sinCiudad: ConfiguracionSeo = { ...configuracionSeo, ciudad: null };
  const resultadoSinCiudad = revisarPagina(
    '/',
    htmlInicio({ cuerpo: '<main><h1>Sitios web para tu negocio</h1></main>' }),
    sinCiudad,
  );
  expect(resultadoSinCiudad.problemas).toEqual([]);

  const otraRuta = revisarPagina(
    '/otra/',
    htmlPagina({ cuerpo: '<main><h1>Que tu negocio se vea desde lejos</h1></main>' }),
  );
  expect(otraRuta.problemas).toEqual([]);
});

test('R3: decodifica entidades HTML y quita etiquetas al contar palabras y comparar', () => {
  expect(
    revisarPagina(
      '/',
      htmlInicio({
        cuerpo: '<main><h1>Sitios&nbsp;web <span>en</span> Neiva</h1></main>',
      }),
    ).problemas,
  ).toEqual([]);

  expect(
    revisarPagina(
      '/',
      htmlInicio({
        cuerpo: '<main><h1><span>Sitios</span> web en Neiva</h1></main>',
      }),
    ).problemas,
  ).toEqual([]);

  expect(
    revisarPagina(
      '/',
      htmlInicio({ cuerpo: '<main><h1>P&aacute;ginas web en Neiva</h1></main>' }),
    ).problemas,
  ).toEqual([]);

  expect(
    revisarPagina(
      '/',
      htmlInicio({ cuerpo: '<main><h1>P&#225;ginas web en Neiva</h1></main>' }),
    ).problemas,
  ).toEqual([]);
});

test('R4: exige servicio y ciudad en el título de la página de inicio', () => {
  expect(reglas(revisarPagina('/', htmlInicio({ titulo: 'Negocios en Neiva' })))).toEqual([
    'R4',
  ]);
  expect(
    reglas(revisarPagina('/', htmlInicio({ titulo: 'Sitios web para negocios' }))),
  ).toEqual(['R4']);
  expect(
    revisarPagina('/', htmlInicio({ titulo: 'Páginas web en Neiva' })).problemas,
  ).toEqual([]);

  const sinCiudad: ConfiguracionSeo = { ...configuracionSeo, ciudad: null };
  expect(
    revisarPagina('/', htmlInicio({ titulo: 'Sitios web para tu negocio' }), sinCiudad)
      .problemas,
  ).toEqual([]);

  expect(
    revisarPagina('/otra/', htmlPagina({ titulo: 'Negocios locales' })).problemas,
  ).toEqual([]);

  const sinTitulo = revisarPagina('/', htmlInicio({ titulo: null }));
  expect(reglas(sinTitulo)).toContain('R4');
  expect(reglas(sinTitulo)).toContain('R5');
  const tituloVacio = revisarPagina('/', htmlInicio({ titulo: '' }));
  expect(reglas(tituloVacio)).toContain('R4');
  expect(reglas(tituloVacio)).toContain('R5');
});

test('R5: exige título presente, no vacío y de máximo 60 caracteres', () => {
  const titulo60 = 'x'.repeat(60);
  const titulo61 = 'x'.repeat(61);
  expect(titulo60.length).toBe(60);
  expect(revisarPagina('/otra/', htmlPagina({ titulo: titulo60 })).problemas).toEqual([]);

  const resultado61 = revisarPagina('/otra/', htmlPagina({ titulo: titulo61 }));
  expect(reglas(resultado61)).toEqual(['R5']);
  expect(resultado61.problemas[0].mensaje).toContain('61');

  const tituloInicio60 = `Sitios web en Neiva ${'x'.repeat(40)}`;
  const tituloInicio61 = `Sitios web en Neiva ${'x'.repeat(41)}`;
  expect(tituloInicio60.length).toBe(60);
  expect(tituloInicio61.length).toBe(61);
  expect(revisarPagina('/', htmlInicio({ titulo: tituloInicio60 })).problemas).toEqual([]);
  const inicio61 = revisarPagina('/', htmlInicio({ titulo: tituloInicio61 }));
  expect(reglas(inicio61)).toEqual(['R5']);
  expect(inicio61.problemas[0].mensaje).toContain('61');

  const vacio = revisarPagina('/otra/', htmlPagina({ titulo: '' }));
  expect(reglas(vacio)).toEqual(['R5']);
  expect(vacio.problemas[0].mensaje).toContain('vacío');

  const soloEspacios = revisarPagina('/otra/', htmlPagina({ titulo: '   ' }));
  expect(reglas(soloEspacios)).toEqual(['R5']);

  const ausente = revisarPagina('/otra/', htmlPagina({ titulo: null }));
  expect(reglas(ausente)).toEqual(['R5']);
});

test('R5: dos páginas con el mismo título dan problema en las dos y nombran a la otra', () => {
  const paginas: PaginaHtml[] = [
    { ruta: '/a/', html: htmlPagina({ titulo: 'Título repetido' }) },
    { ruta: '/b/', html: htmlPagina({ titulo: 'Título repetido' }) },
  ];
  const resultado = revisarSeo(paginas, { configuracion: configuracionSeo });
  expect(resultado.revisadas).toBe(2);
  expect(resultado.problemas).toHaveLength(2);
  expect(resultado.problemas.map((problema) => problema.regla)).toEqual(['R5', 'R5']);

  const porRuta = new Map(resultado.problemas.map((problema) => [problema.ruta, problema]));
  expect(porRuta.get('/a/')?.mensaje).toContain('/b/');
  expect(porRuta.get('/b/')?.mensaje).toContain('/a/');

  const sinDistinguirTildes: PaginaHtml[] = [
    { ruta: '/a/', html: htmlPagina({ titulo: 'Título repetido' }) },
    { ruta: '/b/', html: htmlPagina({ titulo: 'titulo repetido' }) },
  ];
  const normalizado = revisarSeo(sinDistinguirTildes, { configuracion: configuracionSeo });
  expect(normalizado.problemas.map((problema) => problema.regla)).toEqual(['R5', 'R5']);
});

test('R6: exige meta description de 120 a 160 caracteres inclusive', () => {
  for (const largo of [119, 120, 160, 161]) {
    const resultado = revisarPagina(
      '/otra/',
      htmlPagina({ descripcion: 'd'.repeat(largo) }),
    );
    if (largo === 120 || largo === 160) {
      expect(resultado.problemas, `descripción de ${largo}`).toEqual([]);
    } else {
      expect(reglas(resultado), `descripción de ${largo}`).toEqual(['R6']);
      expect(resultado.problemas[0].mensaje).toContain(String(largo));
    }
  }

  const sinMeta = revisarPagina('/otra/', htmlPagina({ descripcion: null }));
  expect(reglas(sinMeta)).toEqual(['R6']);

  const vacia = revisarPagina('/otra/', htmlPagina({ descripcion: '' }));
  expect(reglas(vacia)).toEqual(['R6']);

  const atributosInvertidos = htmlPagina({
    titulo: null,
    descripcion: null,
    extraHead: `<title>Nota de prueba</title><meta content='${DESCRIPCION_VALIDA}' name='description'>`,
  });
  expect(revisarPagina('/otra/', atributosInvertidos).problemas).toEqual([]);
});

test('R7: exige alt en todas las imágenes, también en la segunda y la última', () => {
  const conImagenes = (imagenes: string): ResultadoRevision =>
    revisarPagina(
      '/otra/',
      htmlPagina({ cuerpo: `<main><h1>Nota</h1>${imagenes}</main>` }),
    );

  const sinAlt = conImagenes('<img src="a.png">');
  expect(reglas(sinAlt)).toEqual(['R7']);
  expect(sinAlt.problemas[0].mensaje).toContain('1');

  expect(conImagenes('<img src="a.png" alt="">').problemas).toEqual([]);
  expect(conImagenes('<img src="a.png" alt="Descripción">').problemas).toEqual([]);
  expect(conImagenes("<img src='a.png' alt=''>").problemas).toEqual([]);

  const terceraSinAlt = conImagenes(
    '<img src="a.png" alt="uno"><img src="b.png" alt=""><img src="c.png">',
  );
  expect(reglas(terceraSinAlt)).toEqual(['R7']);
  expect(terceraSinAlt.problemas[0].mensaje).toContain('3');
  expect(terceraSinAlt.problemas[0].mensaje).not.toMatch(/\b1\b/);

  const segundaSinAlt = conImagenes(
    '<img src="a.png" alt="uno"><img src="b.png"><img src="c.png" alt="tres">',
  );
  expect(reglas(segundaSinAlt)).toEqual(['R7']);
  expect(segundaSinAlt.problemas[0].mensaje).toContain('2');

  const dosSinAlt = conImagenes(
    '<img src="a.png"><img src="b.png" alt=""><img src="c.png">',
  );
  expect(reglas(dosSinAlt)).toEqual(['R7']);
  expect(dosSinAlt.problemas[0].mensaje).toContain('1, 3');
});

test('C10: el filtro compartido excluye 404, prueba-jsonld y noindex fuera de demo', () => {
  for (const ruta of ['/404', '/404/', '/404.html', '/prueba-jsonld', '/prueba-jsonld/']) {
    expect(esPaginaRevisable(ruta, null, false), `${ruta} no se revisa`).toBe(false);
  }
  for (const ruta of ['/', '/otra/', '/prueba-seo', '/prueba-seo/']) {
    expect(esPaginaRevisable(ruta, null, false), `${ruta} sí se revisa`).toBe(true);
  }
  expect(esPaginaRevisable('https://ejemplo.com/404/', null, false)).toBe(false);
  expect(esPaginaRevisable('https://ejemplo.com/', null, false)).toBe(true);

  const conNoindex = htmlPagina({ extraHead: HTML_NOINDEX });
  expect(esPaginaRevisable('/gracias/', conNoindex, false)).toBe(false);
  expect(esPaginaRevisable('/gracias/', conNoindex, true)).toBe(true);
  expect(esPaginaRevisable('/gracias/', htmlPagina(), false)).toBe(true);

  const robotsInvertido = htmlPagina({
    extraHead: '<meta content="NOINDEX" name="ROBOTS">',
  });
  expect(esPaginaRevisable('/gracias/', robotsInvertido, false)).toBe(false);

  const paginas: PaginaHtml[] = [
    {
      ruta: '/404',
      html: htmlPagina({ cuerpo: '<main><h1>Uno</h1><h1>Dos</h1></main>' }),
    },
    {
      ruta: '/prueba-jsonld/',
      html: htmlPagina({ cuerpo: '<main><h1>Uno</h1><h1>Dos</h1></main>' }),
    },
    {
      ruta: '/gracias/',
      html: htmlPagina({
        extraHead: HTML_NOINDEX,
        cuerpo: '<main><h1>Uno</h1><h1>Dos</h1></main>',
      }),
    },
    { ruta: '/', html: htmlInicio() },
  ];

  const sinDemo = revisarSeo(paginas, { configuracion: configuracionSeo, esDemo: false });
  expect(sinDemo.revisadas).toBe(1);
  expect(sinDemo.problemas).toEqual([]);

  const conDemo = revisarSeo(paginas, { configuracion: configuracionSeo, esDemo: true });
  expect(conDemo.revisadas).toBe(2);
  expect(conDemo.problemas).toHaveLength(1);
  expect(conDemo.problemas[0].ruta).toBe('/gracias/');
  expect(conDemo.problemas[0].regla).toBe('R1');
});

test('C11: repetir la revisión da el mismo resultado y no guarda títulos entre llamadas', () => {
  const paginas: PaginaHtml[] = [
    { ruta: '/a/', html: htmlPagina({ titulo: 'Título repetido' }) },
    { ruta: '/b/', html: htmlPagina({ titulo: 'Título repetido' }) },
    {
      ruta: '/c/',
      html: htmlPagina({ cuerpo: '<main><h1>Uno</h1><h1>Dos</h1></main>' }),
    },
  ];
  const primera = revisarSeo(paginas, { configuracion: configuracionSeo });
  const segunda = revisarSeo(paginas, { configuracion: configuracionSeo });
  expect(segunda).toEqual(primera);
  expect(primera.problemas.length).toBeGreaterThan(0);

  const soloA = revisarSeo([{ ruta: '/a/', html: htmlPagina({ titulo: 'Título repetido' }) }], {
    configuracion: configuracionSeo,
  });
  expect(soloA.problemas).toEqual([]);
});

const RAIZ = process.cwd();
const DIST = path.resolve(RAIZ, 'dist');
const DIST_PRUEBAS = path.resolve(RAIZ, 'dist-pruebas');
const DIST_SEO_ROTO = path.resolve(RAIZ, 'dist-seo-roto');
const DIST_SEO_SIN_PRUEBAS = path.resolve(RAIZ, 'dist-seo-sin-pruebas');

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

function ejecutarBuild(
  comando: string,
  variables: Record<string, string | undefined>,
): { estado: number | null; salida: string } {
  const env: Record<string, string | undefined> = { ...process.env };
  env.SITIO_URL = 'https://ejemplo.com';
  delete env.SITIO_DEMO;
  delete env.SITIO_PRUEBAS;
  delete env.SITIO_PRUEBA_SEO;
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

test('el build real de la plantilla pasa la revisión SEO y lo dice', () => {
  test.setTimeout(120_000);
  rmSync(DIST, { recursive: true, force: true });
  const resultado = ejecutarBuild('npm run build', {});
  expect(resultado.estado, resultado.salida).toBe(0);
  expect(resultado.salida).toContain('Revisión SEO: 1 páginas sin problemas');

  expect(existsSync(path.join(DIST, 'prueba-seo', 'index.html'))).toBe(false);
  expect(listarHtml(DIST).some((archivo) => archivo.includes('prueba-seo'))).toBe(false);
  const sitemap = readFileSync(path.join(DIST, 'sitemap-0.xml'), 'utf8');
  expect(sitemap).not.toContain('prueba-seo');
  expect((sitemap.match(/<loc>/g) ?? []).length).toBe(1);

  expect(existsSync(path.join(DIST_PRUEBAS, 'prueba-seo', 'index.html'))).toBe(false);
  expect(listarHtml(DIST_PRUEBAS).some((archivo) => archivo.includes('prueba-seo'))).toBe(
    false,
  );
  const sitemapPruebas = readFileSync(path.join(DIST_PRUEBAS, 'sitemap-0.xml'), 'utf8');
  expect(sitemapPruebas).not.toContain('prueba-seo');
});

test('con SITIO_PRUEBAS=1 y SITIO_PRUEBA_SEO=1 el build falla y nombra /prueba-seo y cada regla rota', () => {
  test.setTimeout(120_000);
  rmSync(DIST_SEO_ROTO, { recursive: true, force: true });
  try {
    const resultado = ejecutarBuild('npx astro build --outDir dist-seo-roto', {
      SITIO_PRUEBAS: '1',
      SITIO_PRUEBA_SEO: '1',
    });
    expect(resultado.estado, resultado.salida).not.toBe(0);
    expect(resultado.salida).toContain('/prueba-seo');
    // R3 y R4 solo aplican a la página de inicio; /prueba-seo rompe estas cinco.
    for (const regla of ['R1', 'R2', 'R5', 'R6', 'R7']) {
      const linea = new RegExp(`/prueba-seo/?\\s*:\\s*${regla}\\b`);
      expect(resultado.salida, `la salida debe nombrar la regla ${regla}`).toMatch(linea);
    }
  } finally {
    rmSync(DIST_SEO_ROTO, { recursive: true, force: true });
  }
});

test('el build en modo demo revisa la portada aunque lleve noindex', () => {
  test.setTimeout(120_000);
  rmSync(DIST_SEO_SIN_PRUEBAS, { recursive: true, force: true });
  try {
    const resultado = ejecutarBuild('npx astro build --outDir dist-seo-sin-pruebas', {
      SITIO_DEMO: '1',
      SITIO_PRUEBAS: '1',
    });
    expect(resultado.estado, resultado.salida).toBe(0);
    expect(resultado.salida).toContain('Revisión SEO: 1 páginas sin problemas');
    const html = readFileSync(path.join(DIST_SEO_SIN_PRUEBAS, 'index.html'), 'utf8');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow">');
  } finally {
    rmSync(DIST_SEO_SIN_PRUEBAS, { recursive: true, force: true });
  }
});

test('sin SITIO_PRUEBA_SEO=1 no se inyecta /prueba-seo ni siquiera con SITIO_PRUEBAS=1', () => {
  test.setTimeout(180_000);
  const escenarios: Array<Record<string, string | undefined>> = [
    { SITIO_PRUEBAS: '1', SITIO_PRUEBA_SEO: undefined },
    { SITIO_PRUEBAS: '1', SITIO_PRUEBA_SEO: 'true' },
    { SITIO_PRUEBAS: undefined, SITIO_PRUEBA_SEO: '1' },
  ];
  for (const variables of escenarios) {
    rmSync(DIST_SEO_SIN_PRUEBAS, { recursive: true, force: true });
    try {
      const resultado = ejecutarBuild(
        'npx astro build --outDir dist-seo-sin-pruebas',
        variables,
      );
      const etiqueta = JSON.stringify(variables);
      expect(resultado.estado, `${etiqueta}\n${resultado.salida}`).toBe(0);
      expect(resultado.salida, etiqueta).toContain('Revisión SEO: 1 páginas sin problemas');
      expect(
        existsSync(path.join(DIST_SEO_SIN_PRUEBAS, 'prueba-seo', 'index.html')),
        etiqueta,
      ).toBe(false);
      expect(listarHtml(DIST_SEO_SIN_PRUEBAS), etiqueta).not.toContain('prueba-seo/index.html');
      const sitemap = readFileSync(path.join(DIST_SEO_SIN_PRUEBAS, 'sitemap-0.xml'), 'utf8');
      expect(sitemap, etiqueta).not.toContain('prueba-seo');
    } finally {
      rmSync(DIST_SEO_SIN_PRUEBAS, { recursive: true, force: true });
    }
  }
});
