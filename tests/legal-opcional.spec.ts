import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import {
  DOCUMENTOS,
  documentosPublicados,
  esArchivoInexistente,
  problemasEnlacesLegales,
  problemasFrenoFinal,
} from '../src/lib/legal.ts';

const RAIZ = process.cwd();
const TEST_RESULTS = path.resolve(RAIZ, 'test-results');
const FECHA = '2026-12-20';

function rutaRelativa(rutaAbsoluta: string): string {
  return path.relative(RAIZ, rutaAbsoluta).split(path.sep).join('/');
}

function ejecutarBuild(
  variables: Record<string, string | undefined>,
  salida: string,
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
  const resultado = spawnSync(
    `npx astro build --outDir ${rutaRelativa(salida)}`,
    {
      cwd: RAIZ,
      env,
      encoding: 'utf8',
      timeout: 120_000,
      shell: true,
    },
  );
  return {
    estado: resultado.status,
    salida: `${resultado.stdout ?? ''}\n${resultado.stderr ?? ''}`,
  };
}

function ejecutarVigentes(origen: string, salida: string): {
  estado: number | null;
  stdout: string;
  stderr: string;
} {
  const resultado = spawnSync(
    process.execPath,
    [
      'scripts/vigentes.mjs',
      '--origen',
      origen,
      '--fecha',
      FECHA,
      '--salida',
      salida,
    ],
    { cwd: RAIZ, encoding: 'utf8', timeout: 60_000 },
  );
  return {
    estado: resultado.status,
    stdout: resultado.stdout ?? '',
    stderr: resultado.stderr ?? '',
  };
}

function limpiarDocumento(contenido: string): string {
  return contenido
    .replace(/\r\n/g, '\n')
    .replace(/^vigencia: .*$/m, 'vigencia: 2025-01-01')
    .replace(/^borrador: true$/m, 'borrador: false')
    .replace(/\[\[(?:PENDIENTE|EJEMPLO):\s*([\s\S]*?)\]\]/gi, '$1');
}

type VarianteSinReembolso = true | 'vacia' | 'solo-txt' | 'solo-dir' | 'enlace-roto';

function crearCopia(
  nombre: string,
  opciones: { limpia?: boolean; sinReembolso?: VarianteSinReembolso } = {},
): { carpeta: string; origen: string } {
  const carpeta = path.join(TEST_RESULTS, nombre);
  rmSync(carpeta, { recursive: true, force: true });
  mkdirSync(carpeta, { recursive: true });
  const origen = path.join(carpeta, 'legal');
  cpSync(path.join(RAIZ, 'tests', 'fixtures', 'legal'), origen, { recursive: true });
  if (opciones.limpia) {
    for (const documento of DOCUMENTOS) {
      const rutaV1 = path.join(origen, documento, 'v1.md');
      if (!existsSync(rutaV1)) continue;
      writeFileSync(rutaV1, limpiarDocumento(readFileSync(rutaV1, 'utf8')), 'utf8');
    }
  }
  if (opciones.sinReembolso !== undefined) {
    const carpetaReembolso = path.join(origen, 'reembolso');
    rmSync(carpetaReembolso, { recursive: true, force: true });
    if (opciones.sinReembolso === 'vacia') {
      mkdirSync(carpetaReembolso, { recursive: true });
    } else if (opciones.sinReembolso === 'solo-txt') {
      mkdirSync(carpetaReembolso, { recursive: true });
      writeFileSync(path.join(carpetaReembolso, 'notas.txt'), 'no es una versión', 'utf8');
    } else if (opciones.sinReembolso === 'solo-dir') {
      mkdirSync(path.join(carpetaReembolso, 'v1.md'), { recursive: true });
    } else if (opciones.sinReembolso === 'enlace-roto') {
      mkdirSync(carpetaReembolso, { recursive: true });
      symlinkSync(
        path.join(carpeta, 'destino-inexistente-v1.md'),
        path.join(carpetaReembolso, 'v1.md'),
        'junction',
      );
    }
    const rutaTerminos = path.join(origen, 'terminos', 'v1.md');
    const terminos = readFileSync(rutaTerminos, 'utf8').replace(/\r\n/g, '\n');
    writeFileSync(
      rutaTerminos,
      terminos.replace(/\(\/legal\/reembolso\)/g, '(#retracto)'),
      'utf8',
    );
  }
  return { carpeta, origen };
}

function leer(ruta: string): string {
  return readFileSync(ruta, 'utf8').replace(/\r\n/g, '\n');
}

test('C6. Sin reembolso (carpeta borrada, vacía o con un archivo que no es .md) el sitio compila sin esa política', () => {
  test.setTimeout(300_000);
  for (const variante of [true, 'vacia', 'solo-txt', 'solo-dir', 'enlace-roto'] as const) {
    const sufijo = variante === true ? 'borrada' : variante;
    const copia = crearCopia(`legal-opcional-sin-${sufijo}`, {
      limpia: true,
      sinReembolso: variante,
    });
    const salida = path.join(TEST_RESULTS, `legal-opcional-build-sin-${sufijo}`);
    try {
      expect(documentosPublicados(copia.origen)).toEqual([
        'terminos',
        'datos-personales',
        'cookies',
        'aviso-privacidad',
      ]);
      expect(problemasFrenoFinal(copia.origen, FECHA)).toEqual([]);

      const resultado = ejecutarBuild(
        {
          SITIO_FINAL: '1',
          LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
        },
        salida,
      );
      expect(resultado.estado, resultado.salida).toBe(0);
      expect(existsSync(path.join(salida, 'legal', 'reembolso'))).toBe(false);
      expect(existsSync(path.join(salida, 'legal', 'reembolso', 'index.html'))).toBe(false);
      expect(existsSync(path.join(salida, 'legal', 'reembolso', 'v1.md'))).toBe(false);

      const portada = leer(path.join(salida, 'index.html'));
      const pie = /<footer class="pie">[\s\S]*?<\/footer>/.exec(portada)?.[0] ?? '';
      expect(pie).not.toBe('');
      expect([...pie.matchAll(/href="([^"]+)"/g)].map((c) => c[1])).toEqual([
        '/legal/terminos',
        '/legal/datos-personales',
        '/legal/cookies',
      ]);
      expect(pie).not.toContain('Reembolso y retracto');
      expect(pie).not.toContain('/legal/reembolso');

      const sitemap = leer(path.join(salida, 'sitemap-0.xml'));
      expect(sitemap).not.toContain('/legal/reembolso/');

      const salidaVigentes = path.join(copia.carpeta, 'vigentes.json');
      const vigentes = ejecutarVigentes(copia.origen, salidaVigentes);
      expect(vigentes.estado, vigentes.stderr).toBe(0);
      const datos = JSON.parse(leer(salidaVigentes)) as {
        documentos: Record<string, unknown>;
      };
      expect(Object.keys(datos.documentos).sort()).toEqual([
        'aviso-privacidad',
        'cookies',
        'datos-personales',
        'terminos',
      ]);
      expect(Object.keys(datos.documentos)).not.toContain('reembolso');
    } finally {
      rmSync(copia.carpeta, { recursive: true, force: true });
      rmSync(salida, { recursive: true, force: true });
    }
  }
});

test('C6. Nombres de versión que no cumplen v<n>.md no cuentan como documento presente', () => {
  const nombres = ['xv1.md', 'v1.mdx', 'v.md', 'v1xmd'];
  for (const [indice, nombre] of nombres.entries()) {
    const copia = crearCopia(`legal-opcional-nombre-${indice}`, {
      limpia: true,
      sinReembolso: true,
    });
    const carpetaReembolso = path.join(copia.origen, 'reembolso');
    try {
      mkdirSync(carpetaReembolso, { recursive: true });
      writeFileSync(path.join(carpetaReembolso, nombre), 'no es una versión válida', 'utf8');
      expect(documentosPublicados(copia.origen), nombre).not.toContain('reembolso');
      expect(documentosPublicados(copia.origen), nombre).toEqual([
        'terminos',
        'datos-personales',
        'cookies',
        'aviso-privacidad',
      ]);
    } finally {
      rmSync(copia.carpeta, { recursive: true, force: true });
    }
  }
});

test('C6. Una carpeta de reembolso que es un enlace roto cuenta como ausente', () => {
  const copia = crearCopia('legal-opcional-carpeta-rota', {
    limpia: true,
    sinReembolso: true,
  });
  try {
    const carpetaReembolso = path.join(copia.origen, 'reembolso');
    symlinkSync(
      path.join(copia.carpeta, 'destino-inexistente-carpeta'),
      carpetaReembolso,
      'junction',
    );
    expect(documentosPublicados(copia.origen)).toEqual([
      'terminos',
      'datos-personales',
      'cookies',
      'aviso-privacidad',
    ]);
    expect(problemasFrenoFinal(copia.origen, FECHA)).toEqual([]);
    const salidaVigentes = path.join(copia.carpeta, 'vigentes.json');
    const vigentes = ejecutarVigentes(copia.origen, salidaVigentes);
    expect(vigentes.estado, vigentes.stderr).toBe(0);
    const datos = JSON.parse(leer(salidaVigentes)) as {
      documentos: Record<string, unknown>;
    };
    expect(Object.keys(datos.documentos).sort()).toEqual([
      'aviso-privacidad',
      'cookies',
      'datos-personales',
      'terminos',
    ]);
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
  }
});

test('C7. Un reembolso con vigencia futura no cuenta como ausente y detiene el build y vigentes.mjs', () => {
  test.setTimeout(180_000);
  const copia = crearCopia('legal-opcional-reembolso-futuro', { limpia: true });
  const salida = path.join(TEST_RESULTS, 'legal-opcional-build-reembolso-futuro');
  try {
    const rutaReembolso = path.join(copia.origen, 'reembolso', 'v1.md');
    writeFileSync(
      rutaReembolso,
      leer(rutaReembolso).replace(/^vigencia: .*$/m, 'vigencia: 2099-01-01'),
      'utf8',
    );

    const resultado = ejecutarBuild(
      { LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen) },
      salida,
    );
    expect(resultado.estado, resultado.salida).not.toBe(0);
    expect(resultado.salida).toContain('El documento reembolso no tiene versión vigente');

    const salidaSinSitio = path.join(TEST_RESULTS, 'legal-opcional-build-reembolso-futuro-sin-url');
    try {
      const sinUrl = ejecutarBuild(
        {
          SITIO_URL: undefined,
          LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
        },
        salidaSinSitio,
      );
      expect(sinUrl.estado, sinUrl.salida).not.toBe(0);
      expect(sinUrl.salida).toContain('El documento reembolso no tiene versión vigente');
      expect(sinUrl.salida).not.toContain('Falta SITIO_URL');
    } finally {
      rmSync(salidaSinSitio, { recursive: true, force: true });
    }

    const salidaVigentes = path.join(copia.carpeta, 'vigentes.json');
    const vigentes = ejecutarVigentes(copia.origen, salidaVigentes);
    expect(vigentes.estado).toBe(1);
    expect(vigentes.stderr).toContain('El documento reembolso no tiene versión vigente');
    expect(existsSync(salidaVigentes)).toBe(false);
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
    rmSync(salida, { recursive: true, force: true });
  }
});

test('C8. Sin un documento obligatorio, el build y vigentes.mjs fallan con el documento que falta', () => {
  test.setTimeout(300_000);
  for (const documento of ['terminos', 'datos-personales', 'cookies', 'aviso-privacidad'] as const) {
    const copia = crearCopia(`legal-opcional-sin-${documento}`);
    const salida = path.join(TEST_RESULTS, `legal-opcional-build-sin-${documento}`);
    try {
      rmSync(path.join(copia.origen, documento), { recursive: true, force: true });
      expect(() => documentosPublicados(copia.origen)).toThrow(
        `Falta el documento obligatorio ${documento}`,
      );

      const resultado = ejecutarBuild(
        { LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen) },
        salida,
      );
      expect(resultado.estado, resultado.salida).not.toBe(0);
      expect(resultado.salida).toContain(`Falta el documento obligatorio ${documento}`);

      if (documento === 'terminos') {
        const salidaSinUrl = path.join(
          TEST_RESULTS,
          'legal-opcional-build-sin-terminos-sin-url',
        );
        try {
          const sinUrl = ejecutarBuild(
            {
              SITIO_URL: undefined,
              LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
            },
            salidaSinUrl,
          );
          expect(sinUrl.estado, sinUrl.salida).not.toBe(0);
          expect(sinUrl.salida).toContain('Falta el documento obligatorio terminos');
        } finally {
          rmSync(salidaSinUrl, { recursive: true, force: true });
        }
      }

      const salidaVigentes = path.join(copia.carpeta, 'vigentes.json');
      const vigentes = ejecutarVigentes(copia.origen, salidaVigentes);
      expect(vigentes.estado).toBe(1);
      expect(vigentes.stderr).toBe(`Falta el documento obligatorio ${documento}\n`);
      expect(existsSync(salidaVigentes)).toBe(false);
    } finally {
      rmSync(copia.carpeta, { recursive: true, force: true });
      rmSync(salida, { recursive: true, force: true });
    }
  }

  const copiaVacia = crearCopia('legal-opcional-obligatorio-vacio', { limpia: true });
  try {
    const carpetaDatos = path.join(copiaVacia.origen, 'datos-personales');
    rmSync(carpetaDatos, { recursive: true, force: true });
    mkdirSync(path.join(carpetaDatos, 'v1.md'), { recursive: true });
    expect(() => documentosPublicados(copiaVacia.origen)).toThrow(
      'Falta el documento obligatorio datos-personales',
    );
    const salidaVigentes = path.join(copiaVacia.carpeta, 'vigentes.json');
    const vigentes = ejecutarVigentes(copiaVacia.origen, salidaVigentes);
    expect(vigentes.estado).toBe(1);
    expect(vigentes.stderr).toBe('Falta el documento obligatorio datos-personales\n');
  } finally {
    rmSync(copiaVacia.carpeta, { recursive: true, force: true });
  }

  for (const documento of ['terminos', 'datos-personales', 'cookies', 'aviso-privacidad'] as const) {
    const copiaRota = crearCopia(`legal-opcional-obligatorio-enlace-roto-${documento}`, {
      limpia: true,
    });
    const salidaRota = path.join(
      TEST_RESULTS,
      `legal-opcional-build-obligatorio-enlace-roto-${documento}`,
    );
    try {
      const carpetaDocumento = path.join(copiaRota.origen, documento);
      rmSync(carpetaDocumento, { recursive: true, force: true });
      mkdirSync(carpetaDocumento, { recursive: true });
      symlinkSync(
        path.join(copiaRota.carpeta, `no-existe-${documento}-v1.md`),
        path.join(carpetaDocumento, 'v1.md'),
        'junction',
      );
      expect(() => documentosPublicados(copiaRota.origen), documento).toThrow(
        `Falta el documento obligatorio ${documento}`,
      );
      const salidaVigentes = path.join(copiaRota.carpeta, `vigentes-${documento}.json`);
      const vigentes = ejecutarVigentes(copiaRota.origen, salidaVigentes);
      expect(vigentes.estado, documento).toBe(1);
      expect(vigentes.stderr, documento).toBe(`Falta el documento obligatorio ${documento}\n`);
      expect(existsSync(salidaVigentes), documento).toBe(false);
      if (documento === 'terminos') {
        const resultado = ejecutarBuild(
          { LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copiaRota.origen) },
          salidaRota,
        );
        expect(resultado.estado, resultado.salida).not.toBe(0);
        expect(resultado.salida).toContain(`Falta el documento obligatorio ${documento}`);
      }
    } finally {
      rmSync(copiaRota.carpeta, { recursive: true, force: true });
      rmSync(salidaRota, { recursive: true, force: true });
    }
  }
});

test('C9. Un enlace publicado a /legal/reembolso sin reembolso detiene el build en cualquier modo', () => {
  test.setTimeout(300_000);
  const copia = crearCopia('legal-opcional-enlace', {
    limpia: true,
    sinReembolso: true,
  });
  const rutaTerminos = path.join(copia.origen, 'terminos', 'v1.md');
  const originalTerminos = leer(rutaTerminos);
  try {
    const lineaTerminos = `${rutaRelativa(rutaTerminos)}: enlaza /legal/reembolso, que el sitio no publica.`;
    expect(problemasEnlacesLegales(copia.origen, FECHA)).toEqual([]);

    for (const sufijo of ['', '/', '#x', ')']) {
      writeFileSync(
        rutaTerminos,
        `${originalTerminos}\nEnlace de prueba: /legal/reembolso${sufijo}.\n`,
        'utf8',
      );
      expect(problemasEnlacesLegales(copia.origen, FECHA), sufijo).toEqual([lineaTerminos]);
    }
    writeFileSync(rutaTerminos, `${originalTerminos}\n\n/legal/reembolso`, 'utf8');
    expect(problemasEnlacesLegales(copia.origen, FECHA)).toEqual([lineaTerminos]);

    writeFileSync(
      rutaTerminos,
      `${originalTerminos}\nEnlaces permitidos: /legal/reembolsos, /legal/reembolso-x y /legal/reembolso1.\n`,
      'utf8',
    );
    expect(problemasEnlacesLegales(copia.origen, FECHA)).toEqual([]);

    const rutaCookies = path.join(copia.origen, 'cookies', 'v1.md');
    const originalCookies = leer(rutaCookies);
    writeFileSync(
      rutaCookies,
      `${originalCookies}\nEnlace: /legal/reembolso)\n`,
      'utf8',
    );
    expect(problemasEnlacesLegales(copia.origen, FECHA)).toEqual([
      `${rutaRelativa(rutaCookies)}: enlaza /legal/reembolso, que el sitio no publica.`,
    ]);
    writeFileSync(rutaCookies, originalCookies, 'utf8');

    const rutaAviso = path.join(copia.origen, 'aviso-privacidad', 'v1.md');
    const originalAviso = leer(rutaAviso);
    writeFileSync(rutaAviso, `${originalAviso}\nEnlace: /legal/reembolso#x\n`, 'utf8');
    expect(problemasEnlacesLegales(copia.origen, FECHA)).toEqual([
      `${rutaRelativa(rutaAviso)}: enlaza /legal/reembolso, que el sitio no publica.`,
    ]);
    writeFileSync(rutaAviso, originalAviso, 'utf8');

    const rutaTerminosV2 = path.join(copia.origen, 'terminos', 'v2.md');
    const futura = originalTerminos
      .replace(/^version: \d+$/m, 'version: 2')
      .replace(/^vigencia: .*$/m, 'vigencia: 2099-01-01')
      .replace(/^borrador: .*$/m, 'borrador: true');
    writeFileSync(rutaTerminosV2, `${futura}\nEnlace futuro: /legal/reembolso/\n`, 'utf8');
    writeFileSync(rutaTerminos, originalTerminos, 'utf8');
    expect(problemasEnlacesLegales(copia.origen, FECHA)).toEqual([]);

    const anterior = originalTerminos.replace(/^vigencia: .*$/m, 'vigencia: 2025-01-01');
    const vigente = originalTerminos
      .replace(/^version: \d+$/m, 'version: 2')
      .replace(/^vigencia: .*$/m, 'vigencia: 2025-06-01');
    writeFileSync(
      path.join(copia.origen, 'terminos', 'v1.md'),
      `${anterior}\nEnlace anterior: /legal/reembolso\n`,
      'utf8',
    );
    writeFileSync(rutaTerminosV2, vigente, 'utf8');
    expect(problemasEnlacesLegales(copia.origen, FECHA)).toEqual([lineaTerminos]);

    writeFileSync(rutaTerminos, originalTerminos, 'utf8');
    writeFileSync(
      rutaTerminosV2,
      originalTerminos.replace(/^version: \d+$/m, 'version: 1'),
      'utf8',
    );
    const rutaV1 = path.join(copia.origen, 'terminos', 'v1.md');
    expect(() => problemasEnlacesLegales(copia.origen, FECHA)).toThrow(
      `El documento terminos tiene dos versiones con el mismo número (1): ${rutaRelativa(rutaV1)} y ${rutaRelativa(rutaTerminosV2)}.`,
    );
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
  }

  for (const modo of [
    { nombre: 'normal', variables: {} },
    { nombre: 'sin-sitio-url', variables: { SITIO_URL: undefined } },
    { nombre: 'demo', variables: { SITIO_DEMO: '1' } },
    { nombre: 'pruebas', variables: { SITIO_PRUEBAS: '1' } },
  ]) {
    const copiaModo = crearCopia(`legal-opcional-enlace-${modo.nombre}`, {
      limpia: true,
      sinReembolso: true,
    });
    const salida = path.join(TEST_RESULTS, `legal-opcional-build-enlace-${modo.nombre}`);
    try {
      const ruta = path.join(copiaModo.origen, 'terminos', 'v1.md');
      const contenido = leer(ruta);
      const rutaVisible = rutaRelativa(ruta);
      writeFileSync(ruta, `${contenido}\nEnlace: /legal/reembolso/.\n`, 'utf8');
      const resultado = ejecutarBuild(
        { ...modo.variables, LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copiaModo.origen) },
        salida,
      );
      expect(resultado.estado, resultado.salida).not.toBe(0);
      expect(resultado.salida).toContain(
        `${rutaVisible}: enlaza /legal/reembolso, que el sitio no publica.`,
      );
    } finally {
      rmSync(copiaModo.carpeta, { recursive: true, force: true });
      rmSync(salida, { recursive: true, force: true });
    }
  }

  const copiaFutura = crearCopia('legal-opcional-enlace-futuro', {
    limpia: true,
    sinReembolso: true,
  });
  const salidaFutura = path.join(TEST_RESULTS, 'legal-opcional-build-enlace-futuro');
  try {
    const ruta = path.join(copiaFutura.origen, 'terminos', 'v1.md');
    const original = leer(ruta);
    const futura = original
      .replace(/^version: \d+$/m, 'version: 2')
      .replace(/^vigencia: .*$/m, 'vigencia: 2099-01-01')
      .replace(/^borrador: .*$/m, 'borrador: true');
    writeFileSync(
      path.join(copiaFutura.origen, 'terminos', 'v2.md'),
      `${futura}\nEnlace futuro: /legal/reembolso/\n`,
      'utf8',
    );
    const resultado = ejecutarBuild(
      { LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copiaFutura.origen) },
      salidaFutura,
    );
    expect(resultado.estado, resultado.salida).toBe(0);
  } finally {
    rmSync(copiaFutura.carpeta, { recursive: true, force: true });
    rmSync(salidaFutura, { recursive: true, force: true });
  }
});

test('C9. Dos archivos con el enlace dan dos líneas y con reembolso publicado no falla', () => {
  const sinReembolso = crearCopia('legal-opcional-enlace-dos-archivos', {
    limpia: true,
    sinReembolso: true,
  });
  try {
    const rutaTerminos = path.join(sinReembolso.origen, 'terminos', 'v1.md');
    const rutaCookies = path.join(sinReembolso.origen, 'cookies', 'v1.md');
    writeFileSync(rutaTerminos, `${leer(rutaTerminos)}\nEnlace: /legal/reembolso/.\n`, 'utf8');
    writeFileSync(rutaCookies, `${leer(rutaCookies)}\nEnlace: /legal/reembolso#x\n`, 'utf8');
    expect(problemasEnlacesLegales(sinReembolso.origen, FECHA)).toEqual([
      `${rutaRelativa(rutaTerminos)}: enlaza /legal/reembolso, que el sitio no publica.`,
      `${rutaRelativa(rutaCookies)}: enlaza /legal/reembolso, que el sitio no publica.`,
    ]);
  } finally {
    rmSync(sinReembolso.carpeta, { recursive: true, force: true });
  }

  const conReembolso = crearCopia('legal-opcional-enlace-con-reembolso', { limpia: true });
  try {
    const rutaTerminos = path.join(conReembolso.origen, 'terminos', 'v1.md');
    writeFileSync(rutaTerminos, `${leer(rutaTerminos)}\nEnlace: /legal/reembolso/.\n`, 'utf8');
    expect(problemasEnlacesLegales(conReembolso.origen, FECHA)).toEqual([]);
  } finally {
    rmSync(conReembolso.carpeta, { recursive: true, force: true });
  }
});

test('C7/C9. Un front matter malformado prevalece sobre el error de vigencia en la validación previa', () => {
  test.setTimeout(180_000);
  const copia = crearCopia('legal-opcional-forma-sobre-vigencia', { limpia: true });
  const salida = path.join(TEST_RESULTS, 'legal-opcional-build-forma-sobre-vigencia');
  try {
    const rutaV1 = path.join(copia.origen, 'terminos', 'v1.md');
    const original = leer(rutaV1);
    rmSync(rutaV1);
    const malo = original
      .replace(/^version: \d+$/m, 'version: 2')
      .replace(/^documento: .*$/m, 'documento: cookies')
      .replace(/^vigencia: .*$/m, 'vigencia: 2099-01-01');
    writeFileSync(path.join(copia.origen, 'terminos', 'v2.md'), malo, 'utf8');
    const resultado = ejecutarBuild(
      { LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen) },
      salida,
    );
    expect(resultado.estado, resultado.salida).not.toBe(0);
    expect(resultado.salida).toContain(
      'el campo documento ("cookies") no coincide con la carpeta "terminos"',
    );
    expect(resultado.salida).not.toContain('no tiene versión vigente');
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
    rmSync(salida, { recursive: true, force: true });
  }
});

test('C9. astro check no ejecuta la validación de enlaces del build', () => {
  test.setTimeout(120_000);
  const copia = crearCopia('legal-opcional-check-enlace', {
    limpia: true,
    sinReembolso: true,
  });
  try {
    const ruta = path.join(copia.origen, 'terminos', 'v1.md');
    writeFileSync(ruta, `${leer(ruta)}\nEnlace: /legal/reembolso/.\n`, 'utf8');
    const env: Record<string, string | undefined> = {
      ...process.env,
      SITIO_URL: 'https://ejemplo.com',
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    };
    delete env.SITIO_DEMO;
    delete env.SITIO_PRUEBAS;
    delete env.SITIO_PRUEBA_SEO;
    delete env.SITIO_FINAL;
    const resultado = spawnSync('npx astro check', {
      cwd: RAIZ,
      env,
      encoding: 'utf8',
      timeout: 120_000,
      shell: true,
    });
    expect(
      resultado.status,
      `${resultado.stdout ?? ''}\n${resultado.stderr ?? ''}`,
    ).toBe(0);
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
  }
});

test('C9. El build programático valida los enlaces aunque no corra por la CLI de build', () => {
  test.setTimeout(180_000);
  const copia = crearCopia('legal-opcional-programatico-enlace', {
    limpia: true,
    sinReembolso: true,
  });
  const carpeta = path.join(TEST_RESULTS, 'legal-opcional-programatico-script');
  rmSync(carpeta, { recursive: true, force: true });
  mkdirSync(carpeta, { recursive: true });
  try {
    const ruta = path.join(copia.origen, 'terminos', 'v1.md');
    writeFileSync(ruta, `${leer(ruta)}\nEnlace: /legal/reembolso/.\n`, 'utf8');
    const script = path.join(carpeta, 'build.mjs');
    writeFileSync(
      script,
      [
        "import { build } from 'astro';",
        '',
        'try {',
        '  await build({ root: process.cwd(), outDir: process.argv[2], logLevel: "silent" });',
        '  console.log("BUILD_COMPLETADO");',
        '} catch (error) {',
        '  console.error(error instanceof Error ? error.message : String(error));',
        '  process.exitCode = 1;',
        '}',
        '',
      ].join('\n'),
      'utf8',
    );
    const env: Record<string, string | undefined> = {
      ...process.env,
      SITIO_URL: 'https://ejemplo.com',
      LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen),
    };
    delete env.SITIO_DEMO;
    delete env.SITIO_PRUEBAS;
    delete env.SITIO_PRUEBA_SEO;
    delete env.SITIO_FINAL;
    const salida = path.join(carpeta, 'salida');
    const resultado = spawnSync(
      process.execPath,
      [rutaRelativa(script), rutaRelativa(salida)],
      { cwd: RAIZ, env, encoding: 'utf8', timeout: 120_000 },
    );
    const texto = `${resultado.stdout ?? ''}\n${resultado.stderr ?? ''}`;
    expect(resultado.status, texto).not.toBe(0);
    expect(texto).not.toContain('BUILD_COMPLETADO');
    expect(texto).toContain(
      `${rutaRelativa(ruta)}: enlaza /legal/reembolso, que el sitio no publica.`,
    );
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
    rmSync(carpeta, { recursive: true, force: true });
  }
});

test('C10. Dos builds seguidos en el mismo proceso no heredan los documentos del build anterior', () => {
  test.setTimeout(300_000);
  const conReembolso = crearCopia('legal-opcional-dos-builds-con', { limpia: true });
  const sinReembolso = crearCopia('legal-opcional-dos-builds-sin', {
    limpia: true,
    sinReembolso: true,
  });
  const carpeta = path.join(TEST_RESULTS, 'legal-opcional-dos-builds');
  rmSync(carpeta, { recursive: true, force: true });
  mkdirSync(carpeta, { recursive: true });
  const script = path.join(carpeta, 'script.mjs');
  const codigo = [
    "import { build } from 'astro';",
    '',
    'const [origen1, salida1, origen2, salida2] = process.argv.slice(2);',
    'process.env.LEGAL_ORIGEN_PRUEBAS = origen1;',
    'await build({ root: process.cwd(), outDir: salida1, logLevel: "silent" });',
    'process.env.LEGAL_ORIGEN_PRUEBAS = origen2;',
    'await build({ root: process.cwd(), outDir: salida2, logLevel: "silent" });',
    "console.log('DOBLE_BUILD_COMPLETADO');",
    '',
  ].join('\n');
  writeFileSync(script, codigo, 'utf8');
  const scriptRel = rutaRelativa(script);
  const env: Record<string, string | undefined> = {
    ...process.env,
    SITIO_URL: 'https://ejemplo.com',
  };
  delete env.SITIO_DEMO;
  delete env.SITIO_PRUEBAS;
  delete env.SITIO_PRUEBA_SEO;
  delete env.SITIO_FINAL;
  delete env.LEGAL_ORIGEN_PRUEBAS;
  try {
    for (const orden of ['con-luego-sin', 'sin-luego-con']) {
      const primero = orden === 'con-luego-sin' ? conReembolso : sinReembolso;
      const segundo = orden === 'con-luego-sin' ? sinReembolso : conReembolso;
      const salidaPrimero = path.join(carpeta, `salida-${orden}-1`);
      const salidaSegundo = path.join(carpeta, `salida-${orden}-2`);
      const resultado = spawnSync(
        process.execPath,
        [
          scriptRel,
          rutaRelativa(primero.origen),
          rutaRelativa(salidaPrimero),
          rutaRelativa(segundo.origen),
          rutaRelativa(salidaSegundo),
        ],
        { cwd: RAIZ, env, encoding: 'utf8', timeout: 120_000 },
      );
      expect(resultado.status, `${resultado.stdout}\n${resultado.stderr}`).toBe(0);
      expect(resultado.stdout).toContain('DOBLE_BUILD_COMPLETADO');

      const primeroCon = primero === conReembolso;
      expect(
        existsSync(path.join(salidaPrimero, 'legal', 'reembolso', 'index.html')),
        `${orden}: primer build`,
      ).toBe(primeroCon);
      expect(
        existsSync(path.join(salidaSegundo, 'legal', 'reembolso', 'index.html')),
        `${orden}: segundo build`,
      ).toBe(!primeroCon);
    }
  } finally {
    rmSync(conReembolso.carpeta, { recursive: true, force: true });
    rmSync(sinReembolso.carpeta, { recursive: true, force: true });
    rmSync(carpeta, { recursive: true, force: true });
  }
});

function negarLectura(ruta: string): () => void {
  if (process.platform === 'win32') {
    const usuario = process.env.USERNAME ?? '';
    const resultado = spawnSync('icacls', [ruta, '/deny', `${usuario}:(R)`], {
      encoding: 'utf8',
    });
    if (resultado.status !== 0) {
      throw new Error(`No se pudo negar la lectura de ${ruta}: ${resultado.stderr}`);
    }
    return () => {
      spawnSync('icacls', [ruta, '/remove:d', usuario], { encoding: 'utf8' });
    };
  }
  chmodSync(ruta, 0o000);
  return () => {
    chmodSync(ruta, 0o755);
  };
}

test('Revisión PR 5. Solo ENOENT y ENOTDIR cuentan como documento inexistente', () => {
  expect(esArchivoInexistente({ code: 'ENOENT' })).toBe(true);
  expect(esArchivoInexistente({ code: 'ENOTDIR' })).toBe(true);
  expect(esArchivoInexistente({ code: 'EPERM' })).toBe(false);
  expect(esArchivoInexistente({ code: 'EACCES' })).toBe(false);
  expect(esArchivoInexistente({ code: 'ELOOP' })).toBe(false);
  expect(esArchivoInexistente({ code: 'EIO' })).toBe(false);
  expect(esArchivoInexistente(new Error('sin código'))).toBe(false);
  expect(esArchivoInexistente(null)).toBe(false);
  expect(esArchivoInexistente(undefined)).toBe(false);
});

test('Revisión PR 5. Un reembolso que no se puede leer detiene el build y no se publica el sitio sin él', () => {
  test.setTimeout(180_000);
  const copia = crearCopia('legal-opcional-reembolso-ilegible', { limpia: true });
  const salida = path.join(copia.carpeta, 'dist');
  try {
    // Sin enlaces a /legal/reembolso: así la revisión de enlaces no lo delata.
    const rutaTerminos = path.join(copia.origen, 'terminos', 'v1.md');
    writeFileSync(
      rutaTerminos,
      leer(rutaTerminos).replace(/\(\/legal\/reembolso\)/g, '(#retracto)'),
      'utf8',
    );
    const reembolso = path.join(copia.origen, 'reembolso');
    expect(documentosPublicados(copia.origen)).toContain('reembolso');

    const restaurar = negarLectura(reembolso);
    let build;
    try {
      expect(() => documentosPublicados(copia.origen)).toThrow(/^(EPERM|EACCES): .*scandir/);
      build = ejecutarBuild({ LEGAL_ORIGEN_PRUEBAS: rutaRelativa(copia.origen) }, salida);
    } finally {
      restaurar();
    }
    expect(build.estado, build.salida).not.toBe(0);
    expect(build.salida).toMatch(/EPERM|EACCES/);
    expect(existsSync(path.join(salida, 'index.html'))).toBe(false);
  } finally {
    rmSync(copia.carpeta, { recursive: true, force: true });
  }
});
