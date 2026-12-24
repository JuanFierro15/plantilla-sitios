import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import {
  esPaginaRevisable,
  formatearProblema,
  leerPaginasHtml,
  revisarSeo,
} from '../src/lib/revision-seo.ts';
import { SITIO_DE_MUESTRA } from '../src/lib/negocio.ts';
import type { PaginaHtml, ResultadoRevision } from '../src/lib/revision-seo.ts';

type ConfiguracionSeo = {
  servicio: string;
  variantes: string[];
  ciudad: string | null;
};

const CONFIGURACION_PRUEBA: ConfiguracionSeo = {
  servicio: 'sitios web',
  variantes: ['sitio web', 'páginas web', 'página web'],
  ciudad: 'Neiva',
};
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
  configuracion: ConfiguracionSeo = CONFIGURACION_PRUEBA,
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

  const sinCiudad: ConfiguracionSeo = { ...CONFIGURACION_PRUEBA, ciudad: null };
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

  const sinCiudad: ConfiguracionSeo = { ...CONFIGURACION_PRUEBA, ciudad: null };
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
  const resultado = revisarSeo(paginas, { configuracion: CONFIGURACION_PRUEBA });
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
  const normalizado = revisarSeo(sinDistinguirTildes, { configuracion: CONFIGURACION_PRUEBA });
  expect(normalizado.problemas.map((problema) => problema.regla)).toEqual(['R5', 'R5']);
});

test('R5: cada problema de título lleva su motivo en el detalle', () => {
  const problemasDe = (titulo: string | null) =>
    revisarPagina('/otra/', htmlPagina({ titulo })).problemas;
  const problema = (mensaje: string, detalle: object) => ({
    ruta: '/otra/',
    regla: 'R5',
    mensaje,
    detalle,
  });

  expect(problemasDe(null)).toEqual([problema('falta el elemento <title>', { motivo: 'falta' })]);
  for (const vacio of ['', '   ']) {
    expect(problemasDe(vacio), JSON.stringify(vacio)).toEqual([
      problema('el <title> está vacío', { motivo: 'vacio' }),
    ]);
  }
  expect(problemasDe('x'.repeat(60))).toEqual([]);
  expect(problemasDe('x'.repeat(61))).toEqual([
    problema('el <title> mide 61 caracteres (máximo 60)', { motivo: 'largo', largo: 61 }),
  ]);
  expect(problemasDe('x'.repeat(75))).toEqual([
    problema('el <title> mide 75 caracteres (máximo 60)', { motivo: 'largo', largo: 75 }),
  ]);
});

test('R5: el detalle de un título repetido trae todas las otras rutas y no la propia', () => {
  const detalles = (rutas: string[]) =>
    revisarSeo(
      rutas.map((ruta) => ({ ruta, html: htmlPagina({ titulo: 'Título repetido' }) })),
      { configuracion: CONFIGURACION_PRUEBA },
    ).problemas.map((problema) => ({
      ruta: problema.ruta,
      detalle: problema.regla === 'R5' ? problema.detalle : null,
    }));

  expect(detalles(['/a/', '/b/'])).toEqual([
    { ruta: '/a/', detalle: { motivo: 'repetido', otras: ['/b/'] } },
    { ruta: '/b/', detalle: { motivo: 'repetido', otras: ['/a/'] } },
  ]);
  expect(detalles(['/a/', '/b/', '/c/'])).toEqual([
    { ruta: '/a/', detalle: { motivo: 'repetido', otras: ['/b/', '/c/'] } },
    { ruta: '/b/', detalle: { motivo: 'repetido', otras: ['/a/', '/c/'] } },
    { ruta: '/c/', detalle: { motivo: 'repetido', otras: ['/a/', '/b/'] } },
  ]);
});

test('R5: un título largo y repetido da dos problemas, uno por cada motivo', () => {
  const html = htmlPagina({ titulo: 'x'.repeat(61) });
  const resultado = revisarSeo(
    [
      { ruta: '/a/', html },
      { ruta: '/b/', html },
    ],
    { configuracion: CONFIGURACION_PRUEBA },
  );

  expect(
    resultado.problemas.map((problema) => ({
      ruta: problema.ruta,
      regla: problema.regla,
      detalle: problema.regla === 'R5' ? problema.detalle : null,
    })),
  ).toEqual([
    { ruta: '/a/', regla: 'R5', detalle: { motivo: 'largo', largo: 61 } },
    { ruta: '/a/', regla: 'R5', detalle: { motivo: 'repetido', otras: ['/b/'] } },
    { ruta: '/b/', regla: 'R5', detalle: { motivo: 'largo', largo: 61 } },
    { ruta: '/b/', regla: 'R5', detalle: { motivo: 'repetido', otras: ['/a/'] } },
  ]);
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

  const sinDemo = revisarSeo(paginas, { configuracion: CONFIGURACION_PRUEBA, esDemo: false });
  expect(sinDemo.revisadas).toBe(1);
  expect(sinDemo.problemas).toEqual([]);

  const conDemo = revisarSeo(paginas, { configuracion: CONFIGURACION_PRUEBA, esDemo: true });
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
  const primera = revisarSeo(paginas, { configuracion: CONFIGURACION_PRUEBA });
  const segunda = revisarSeo(paginas, { configuracion: CONFIGURACION_PRUEBA });
  expect(segunda).toEqual(primera);
  expect(primera.problemas.length).toBeGreaterThan(0);

  const soloA = revisarSeo([{ ruta: '/a/', html: htmlPagina({ titulo: 'Título repetido' }) }], {
    configuracion: CONFIGURACION_PRUEBA,
  });
  expect(soloA.problemas).toEqual([]);
});

test('R3 y R4: la puntuación y los guiones separan palabras y las rayas no cuentan', () => {
  expect(
    revisarPagina('/', htmlInicio({ titulo: 'Sitios web en Neiva, Huila' })).problemas,
  ).toEqual([]);

  for (const h1 of [
    'Sitios web para negocios en Neiva.',
    '¿Sitios web en Neiva?',
    'Sitios-web en Neiva',
    'Sitios web en Neiva — para negocios locales con diseño moderno',
  ]) {
    expect(
      revisarPagina('/', htmlInicio({ cuerpo: `<main><h1>${h1}</h1></main>` })).problemas,
      `debe pasar: ${h1}`,
    ).toEqual([]);
  }

  const deOnce = revisarPagina(
    '/',
    htmlInicio({
      cuerpo:
        '<main><h1>Sitios web en Neiva — para negocios locales con diseño moderno claro</h1></main>',
    }),
  );
  expect(reglas(deOnce)).toEqual(['R3']);
  expect(deOnce.problemas[0].mensaje).toContain('11');
});

test('R3: reconoce una ciudad de dos palabras completa y en orden', () => {
  const configuracionSantaMarta: ConfiguracionSeo = {
    ...CONFIGURACION_PRUEBA,
    ciudad: 'Santa Marta',
  };
  const pagina = (h1: string): ResultadoRevision =>
    revisarPagina(
      '/',
      htmlInicio({
        titulo: 'Sitios web en Santa Marta',
        cuerpo: `<main><h1>${h1}</h1></main>`,
      }),
      configuracionSantaMarta,
    );

  expect(pagina('Sitios web en Santa Marta').problemas).toEqual([]);

  const soloSanta = pagina('Sitios web en Santa');
  expect(reglas(soloSanta)).toEqual(['R3']);
  expect(soloSanta.problemas[0].mensaje).toContain('Santa Marta');

  const invertida = pagina('Sitios web en Marta Santa');
  expect(reglas(invertida)).toEqual(['R3']);
  expect(invertida.problemas[0].mensaje).toContain('Santa Marta');
});

test('R3: las etiquetas de bloque separan palabras y las de línea no', () => {
  expect(
    revisarPagina('/', htmlInicio({ cuerpo: '<main><h1>Sitios web<br>en Neiva</h1></main>' }))
      .problemas,
  ).toEqual([]);

  expect(
    revisarPagina(
      '/',
      htmlInicio({ cuerpo: '<main><h1><span>Sitios</span>web en Neiva</h1></main>' }),
    ).problemas.map((problema) => problema.regla),
  ).toEqual(['R3']);

  expect(
    revisarPagina(
      '/',
      htmlInicio({
        cuerpo:
          '<main><h1>Sitios web<br>en Neiva para negocios locales con diseño moderno</h1></main>',
      }),
    ).problemas,
  ).toEqual([]);

  const deOnce = revisarPagina(
    '/',
    htmlInicio({
      cuerpo:
        '<main><h1>Sitios web en Neiva para negocios<br>locales con diseño moderno claro</h1></main>',
    }),
  );
  expect(reglas(deOnce)).toEqual(['R3']);
  expect(deOnce.problemas[0].mensaje).toContain('11');
});

test('C4: los comentarios HTML no cuentan como contenido ni esconden noindex', () => {
  const comentarioNoindex = htmlPagina({
    extraHead: '<!-- <meta name="robots" content="noindex"> -->',
  });
  expect(esPaginaRevisable('/gracias/', comentarioNoindex, false)).toBe(true);
  expect(
    revisarSeo([{ ruta: '/gracias/', html: comentarioNoindex }], {
      configuracion: CONFIGURACION_PRUEBA,
    }).revisadas,
  ).toBe(1);

  const soloH1Comentado = revisarPagina(
    '/',
    htmlInicio({ cuerpo: '<main><!-- <h1>Sitios web en Neiva</h1> --></main>' }),
  );
  expect(reglas(soloH1Comentado)).toEqual(['R1']);

  const h1Comentado = revisarPagina(
    '/otra/',
    htmlPagina({ cuerpo: '<main><!-- <h1>viejo</h1> --><h1>Nota</h1></main>' }),
  );
  expect(h1Comentado.problemas).toEqual([]);

  const imgComentada = revisarPagina(
    '/otra/',
    htmlPagina({ cuerpo: '<main><h1>Nota</h1><!-- <img src="a.png"> --></main>' }),
  );
  expect(imgComentada.problemas).toEqual([]);
});

test('C5: script, style, template y svg no aportan contenido a las reglas', () => {
  const conScript = revisarPagina(
    '/otra/',
    htmlPagina({
      cuerpo: `<main><h1>Nota</h1><script>const imagen = '<img src=x>';</script></main>`,
    }),
  );
  expect(conScript.problemas).toEqual([]);

  const conScriptH1 = revisarPagina(
    '/otra/',
    htmlPagina({
      cuerpo: `<main><h1>Nota</h1><script>document.write('<h1>Oculto</h1>');</script></main>`,
    }),
  );
  expect(conScriptH1.problemas).toEqual([]);

  const conStyle = revisarPagina(
    '/otra/',
    htmlPagina({
      cuerpo: `<main><h1>Nota</h1><style>.x::after { content: '<img src=x>'; }</style></main>`,
    }),
  );
  expect(conStyle.problemas).toEqual([]);

  const conTemplate = revisarPagina(
    '/otra/',
    htmlPagina({
      cuerpo: '<main><template><h2>Oculto</h2></template><h1>Nota</h1></main>',
    }),
  );
  expect(conTemplate.problemas).toEqual([]);

  const conSvg = revisarPagina(
    '/',
    htmlInicio({
      titulo: null,
      cuerpo:
        '<main><h1>Sitios web para negocios en Neiva</h1><svg><title>Sitios web en Neiva</title></svg></main>',
    }),
  );
  expect(reglas(conSvg)).toEqual(['R4', 'R5']);

  const svgConContenido = revisarPagina(
    '/otra/',
    htmlPagina({
      cuerpo: '<main><svg><h1>Oculto</h1><img src="a.png"></svg><h1>Nota</h1></main>',
    }),
  );
  expect(svgConContenido.problemas).toEqual([]);
});

test('R3: un svg o un comentario dentro del h1 separa palabras', () => {
  for (const h1 of [
    '<h1>Sitios web<svg><title>x</title></svg>en Neiva</h1>',
    '<h1>Sitios web<!-- x -->en Neiva</h1>',
  ]) {
    const resultado = revisarPagina('/', htmlInicio({ cuerpo: `<main>${h1}</main>` }));
    expect(reglas(resultado), h1).toEqual([]);
  }
});

test('C4: comentarios y bloques se quitan de izquierda a derecha en una sola pasada', () => {
  const scriptConComentario = revisarPagina(
    '/',
    htmlInicio({
      cuerpo: '<main><script>a="<!--"</script><h1>Sitios web en Neiva</h1><!-- fin --></main>',
    }),
  );
  expect(reglas(scriptConComentario)).toEqual([]);

  const imagenSinAlt = revisarPagina(
    '/otra/',
    htmlPagina({
      cuerpo:
        '<main><h1>Nota de prueba</h1><script>a="<!--"</script><img src="x.png"><!-- fin --></main>',
    }),
  );
  expect(reglas(imagenSinAlt)).toEqual(['R7']);

  const comentarioConScript = revisarPagina(
    '/',
    htmlInicio({
      cuerpo: '<main><!-- <script>x</script> --><h1>Sitios web en Neiva</h1></main>',
    }),
  );
  expect(reglas(comentarioConScript)).toEqual([]);

  const scriptComentadoAntesDelH1 = revisarPagina(
    '/',
    htmlInicio({
      cuerpo: '<main><!-- <script> --><h1>Sitios web en Neiva</h1><script>x</script></main>',
    }),
  );
  expect(reglas(scriptComentadoAntesDelH1)).toEqual([]);
});

test('C5: las etiquetas en línea no separan palabras y las demás sí', () => {
  const etiquetasEnLinea = [
    'a',
    'abbr',
    'b',
    'bdi',
    'bdo',
    'cite',
    'code',
    'data',
    'del',
    'dfn',
    'em',
    'i',
    'ins',
    'kbd',
    'mark',
    'q',
    's',
    'samp',
    'small',
    'span',
    'strong',
    'sub',
    'sup',
    'time',
    'u',
    'var',
    'wbr',
  ];
  for (const etiqueta of etiquetasEnLinea) {
    const resultado = revisarPagina(
      '/',
      htmlInicio({
        cuerpo: `<main><h1><${etiqueta}>S</${etiqueta}>itios web en Neiva</h1></main>`,
      }),
    );
    expect(reglas(resultado), etiqueta).toEqual([]);
  }

  for (const h1 of [
    'Sitios web en Nei<wbr>va',
    'Sitios web en Nei<wbr/>va',
  ]) {
    const resultado = revisarPagina('/', htmlInicio({ cuerpo: `<main><h1>${h1}</h1></main>` }));
    expect(reglas(resultado), h1).toEqual([]);
  }

  const mayusculasConAtributos = revisarPagina(
    '/',
    htmlInicio({
      cuerpo: '<main><h1><SPAN class="x">S</SPAN>itios web en Neiva</h1></main>',
    }),
  );
  expect(reglas(mayusculasConAtributos)).toEqual([]);

  for (const h1 of [
    'Sitios web<br>en Neiva',
    'Sitios web<br/>en Neiva',
    'Sitios web<p>en Neiva</p>',
    'Sitios web<div>en Neiva</div>',
    'Sitios<spanx>web</spanx> en Neiva',
    'Sitios<span-x>web</span-x> en Neiva',
    'Sitios<abbrx>web</abbrx> en Neiva',
    'Sitios<wbrx>web</wbrx> en Neiva',
    'Sitios<wbr-x>web</wbr-x> en Neiva',
  ]) {
    const resultado = revisarPagina('/', htmlInicio({ cuerpo: `<main><h1>${h1}</h1></main>` }));
    expect(reglas(resultado), h1).toEqual([]);
  }

  const enLineaPegan = revisarPagina(
    '/',
    htmlInicio({ cuerpo: '<main><h1><span>Sitios</span>web en Neiva</h1></main>' }),
  );
  expect(reglas(enLineaPegan)).toEqual(['R3']);
});

test('C6: título y descripción solo se leen del head', () => {
  const sinHead = [
    '<!doctype html>',
    '<html lang="es-CO">',
    `<title>${TITULO_VALIDO}</title>`,
    `<meta content="${DESCRIPCION_VALIDA}" name="description">`,
    '<body><main><h1>Nota de prueba</h1></main></body>',
    '</html>',
  ].join('\n');
  expect(revisarPagina('/otra/', sinHead).problemas).toEqual([]);

  const descripcionEnBody = revisarPagina(
    '/otra/',
    htmlPagina({
      descripcion: null,
      cuerpo: `<main><h1>Nota de prueba</h1><meta name="description" content="${DESCRIPCION_VALIDA}"></main>`,
    }),
  );
  expect(reglas(descripcionEnBody)).toEqual(['R6']);

  const tituloEnBody = revisarPagina(
    '/otra/',
    htmlPagina({
      titulo: null,
      cuerpo: '<main><h1>Nota de prueba</h1><title>Nota de prueba</title></main>',
    }),
  );
  expect(reglas(tituloEnBody)).toEqual(['R5']);

  const entreHeadYBody = [
    '<!doctype html>',
    '<html lang="es-CO">',
    '<head></head>',
    `<title>${TITULO_VALIDO}</title>`,
    `<meta name="description" content="${DESCRIPCION_VALIDA}">`,
    '<body><main><h1>Nota de prueba</h1></main></body>',
    '</html>',
  ].join('\n');
  expect(reglas(revisarPagina('/otra/', entreHeadYBody))).toEqual(['R5', 'R6']);

  const sinHeadDespuesDelBody = [
    '<!doctype html>',
    '<html lang="es-CO">',
    '<body><main><h1>Nota de prueba</h1></main>',
    `<title>${TITULO_VALIDO}</title>`,
    `<meta name="description" content="${DESCRIPCION_VALIDA}">`,
    '</body>',
    '</html>',
  ].join('\n');
  expect(reglas(revisarPagina('/otra/', sinHeadDespuesDelBody))).toEqual(['R5', 'R6']);
});

test('C7: R7 reconoce solo la etiqueta img exacta', () => {
  const conHtml = (extra: string): ResultadoRevision =>
    revisarPagina('/otra/', htmlPagina({ cuerpo: `<main><h1>Nota</h1>${extra}</main>` }));

  expect(
    conHtml('<img-comparison-slider src="a.png"></img-comparison-slider>').problemas,
  ).toEqual([]);

  for (const imagen of ['<img src="a.png">', '<IMG SRC="a.png">', '<img/>']) {
    const resultado = conHtml(imagen);
    expect(reglas(resultado), `debe fallar: ${imagen}`).toEqual(['R7']);
    expect(resultado.problemas[0].mensaje, imagen).toContain('1');
  }

  const mezcla = conHtml('<img-comparison-slider src="a.png"><IMG SRC="b.png">');
  expect(reglas(mezcla)).toEqual(['R7']);
  expect(mezcla.problemas[0].mensaje).toContain('1');
  expect(mezcla.problemas[0].mensaje).not.toMatch(/\b2\b/);
});

test('C8: al normalizar se conserva la ñ', () => {
  const configuracionUnas: ConfiguracionSeo = {
    servicio: 'uñas',
    variantes: [],
    ciudad: null,
  };
  const pagina = (h1: string): ResultadoRevision =>
    revisarPagina(
      '/',
      htmlInicio({ titulo: 'Uñas en tu casa', cuerpo: `<main><h1>${h1}</h1></main>` }),
      configuracionUnas,
    );

  const unas = pagina('Arreglamos unas cosas');
  expect(reglas(unas)).toEqual(['R3']);

  expect(pagina('Uñas en tu casa').problemas).toEqual([]);
  expect(pagina('UÑAS a domicilio').problemas).toEqual([]);
});

test('R3 y R4: el mensaje nombra el archivo de configuración de SEO', () => {
  const r3 = revisarPagina(
    '/',
    htmlInicio({ cuerpo: '<main><h1>Sitios web para tu negocio</h1></main>' }),
  );
  expect(reglas(r3)).toEqual(['R3']);
  expect(r3.problemas[0].mensaje).toContain('src/lib/configuracion-seo.ts');

  const r3Palabras = revisarPagina(
    '/',
    htmlInicio({
      cuerpo:
        '<main><h1>Sitios web en Neiva para negocios locales con diseño moderno claro</h1></main>',
    }),
  );
  expect(reglas(r3Palabras)).toEqual(['R3']);
  expect(r3Palabras.problemas[0].mensaje).toContain('src/lib/configuracion-seo.ts');

  const r4 = revisarPagina('/', htmlInicio({ titulo: 'Negocios en Neiva' }));
  expect(reglas(r4)).toEqual(['R4']);
  expect(r4.problemas[0].mensaje).toContain('src/lib/configuracion-seo.ts');
});

test('C9: leerPaginasHtml lee solo las páginas generadas por Astro', () => {
  rmSync(DIST_SEO_LECTURA, { recursive: true, force: true });
  mkdirSync(path.join(DIST_SEO_LECTURA, 'a', 'b'), { recursive: true });
  writeFileSync(path.join(DIST_SEO_LECTURA, 'index.html'), '<html>raiz</html>');
  writeFileSync(path.join(DIST_SEO_LECTURA, 'a', 'index.html'), '<html>a</html>');
  writeFileSync(path.join(DIST_SEO_LECTURA, 'a', 'b', 'index.html'), '<html>b</html>');
  writeFileSync(path.join(DIST_SEO_LECTURA, 'suelto.html'), '<html>suelto</html>');
  writeFileSync(path.join(DIST_SEO_LECTURA, 'google1234.html'), '<html>publico</html>');
  try {
    const paginas = leerPaginasHtml(DIST_SEO_LECTURA, [
      { pathname: '' },
      { pathname: 'a/' },
      { pathname: 'falta' },
      { pathname: 'a/b/' },
      { pathname: 'a/falta/' },
      { pathname: 'suelto' },
    ]);
    expect(paginas.map((pagina) => pagina.ruta)).toEqual(['/', '/a/', '/a/b/', '/suelto']);
    expect(paginas.map((pagina) => pagina.html)).toEqual([
      '<html>raiz</html>',
      '<html>a</html>',
      '<html>b</html>',
      '<html>suelto</html>',
    ]);
    expect(paginas.some((pagina) => pagina.ruta.includes('google'))).toBe(false);

    const conBarras = leerPaginasHtml(DIST_SEO_LECTURA, [
      { pathname: '/' },
      { pathname: '/a/b/' },
    ]);
    expect(conBarras.map((pagina) => pagina.ruta)).toEqual(['/', '/a/b/']);
  } finally {
    rmSync(DIST_SEO_LECTURA, { recursive: true, force: true });
  }
});

test('C9: las páginas de redirección no se revisan, ni en demo ni fuera de demo', () => {
  const redireccion = htmlPagina({
    extraHead: '<meta http-equiv="refresh" content="0; url=/otra/">',
    cuerpo: '<main><h1>Uno</h1><h1>Dos</h1></main>',
  });
  expect(esPaginaRevisable('/redir/', redireccion, false)).toBe(false);
  expect(esPaginaRevisable('/redir/', redireccion, true)).toBe(false);

  const redireccionMayusculas = htmlPagina({
    extraHead: "<META CONTENT='0; url=/otra/' HTTP-EQUIV='refresh'>",
  });
  expect(esPaginaRevisable('/redir/', redireccionMayusculas, false)).toBe(false);

  const paginas: PaginaHtml[] = [
    { ruta: '/redir/', html: redireccion },
    { ruta: '/', html: htmlInicio() },
  ];
  expect(
    revisarSeo(paginas, { configuracion: CONFIGURACION_PRUEBA, esDemo: false }).revisadas,
  ).toBe(1);
  expect(
    revisarSeo(paginas, { configuracion: CONFIGURACION_PRUEBA, esDemo: true }).revisadas,
  ).toBe(1);
});

test('C9: el build no revisa un HTML copiado de public/', () => {
  test.setTimeout(120_000);
  const archivoPublico = path.join(RAIZ, 'public', 'google1234.html');
  rmSync(DIST_SEO_PUBLICO, { recursive: true, force: true });
  writeFileSync(archivoPublico, '<p>verificación de Google sin h1 ni title</p>');
  try {
    const resultado = ejecutarBuild('npx astro build --outDir dist-seo-publico', {});
    expect(resultado.estado, resultado.salida).toBe(0);
    expectPaginasRevisadas(resultado.salida, DIST_SEO_PUBLICO);
    expect(resultado.salida).not.toContain('google1234');
    expect(existsSync(path.join(DIST_SEO_PUBLICO, 'google1234.html'))).toBe(true);
  } finally {
    rmSync(archivoPublico, { force: true });
    rmSync(DIST_SEO_PUBLICO, { recursive: true, force: true });
  }
});

const RAIZ = process.cwd();
const DIST_PRUEBAS = path.resolve(RAIZ, 'dist-pruebas');
const DIST_SEO_NORMAL = path.resolve(RAIZ, 'dist-seo-normal');
const DIST_SEO_ROTO = path.resolve(RAIZ, 'dist-seo-roto');
const DIST_SEO_SIN_PRUEBAS = path.resolve(RAIZ, 'dist-seo-sin-pruebas');
const DIST_SEO_LECTURA = path.resolve(RAIZ, 'dist-seo-lectura');
const DIST_SEO_PUBLICO = path.resolve(RAIZ, 'dist-seo-publico');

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

function contarPaginasEnSitemap(dir: string): number {
  const sitemap = readFileSync(path.join(dir, 'sitemap-0.xml'), 'utf8');
  return (sitemap.match(/<loc>/g) ?? []).length;
}

function contarPaginasRevisadas(salida: string): number {
  const coincidencia = /Revisión SEO: (\d+) páginas sin problemas/.exec(salida);
  expect(coincidencia, salida).not.toBeNull();
  return Number(coincidencia ? coincidencia[1] : '');
}

// Las páginas legales fechadas llevan noindex y no van en el sitemap, pero el
// modo demo y el sitio de muestra las revisan igual: ahí se suman al máximo.
function contarPaginasLegalesFechadas(dir: string): number {
  return listarHtml(dir).filter((relativo) =>
    /^legal\/(?:terminos|datos-personales|cookies|reembolso)\/\d{4}-\d{2}-\d{2}\/index\.html$/.test(relativo),
  ).length;
}

function expectPaginasRevisadas(
  salida: string,
  dir: string,
  mensaje?: string,
  extra = SITIO_DE_MUESTRA ? contarPaginasLegalesFechadas(dir) : 0,
): void {
  const revisadas = contarPaginasRevisadas(salida);
  expect(revisadas, mensaje ?? salida).toBeGreaterThanOrEqual(1);
  expect(revisadas, mensaje ?? salida).toBeLessThanOrEqual(contarPaginasEnSitemap(dir) + extra);
}

test('el build real de la plantilla pasa la revisión SEO y lo dice', () => {
  test.setTimeout(120_000);
  rmSync(DIST_SEO_NORMAL, { recursive: true, force: true });
  try {
    const resultado = ejecutarBuild('npx astro build --outDir dist-seo-normal', {});
    expect(resultado.estado, resultado.salida).toBe(0);
    const paginasSitemap = contarPaginasEnSitemap(DIST_SEO_NORMAL);
    expect(paginasSitemap).toBeGreaterThan(0);
    expectPaginasRevisadas(resultado.salida, DIST_SEO_NORMAL);

    expect(existsSync(path.join(DIST_SEO_NORMAL, 'prueba-seo', 'index.html'))).toBe(false);
    expect(listarHtml(DIST_SEO_NORMAL).some((archivo) => archivo.includes('prueba-seo'))).toBe(
      false,
    );
    const sitemap = readFileSync(path.join(DIST_SEO_NORMAL, 'sitemap-0.xml'), 'utf8');
    expect(sitemap).not.toContain('prueba-seo');

    expect(existsSync(path.join(DIST_PRUEBAS, 'prueba-seo', 'index.html'))).toBe(false);
    expect(listarHtml(DIST_PRUEBAS).some((archivo) => archivo.includes('prueba-seo'))).toBe(
      false,
    );
    const sitemapPruebas = readFileSync(path.join(DIST_PRUEBAS, 'sitemap-0.xml'), 'utf8');
    expect(sitemapPruebas).not.toContain('prueba-seo');
  } finally {
    rmSync(DIST_SEO_NORMAL, { recursive: true, force: true });
  }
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
    expect(resultado.salida).toMatch(/Revisión SEO: 5 problema\(s\) en \d+ página\(s\)/);
    expect(resultado.salida).toContain('src/lib/configuracion-seo.ts');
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
    expectPaginasRevisadas(
      resultado.salida,
      DIST_SEO_SIN_PRUEBAS,
      undefined,
      contarPaginasLegalesFechadas(DIST_SEO_SIN_PRUEBAS),
    );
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
      expectPaginasRevisadas(resultado.salida, DIST_SEO_SIN_PRUEBAS, etiqueta);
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
