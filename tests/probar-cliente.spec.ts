import { test, expect } from '@playwright/test';
import childProcess, { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';

const RAIZ = process.cwd();
const BASE = path.join(RAIZ, 'test-results', 'probar-cliente');
const FORMULARIO_EJEMPLO = readFileSync(
  path.join(RAIZ, 'tests', 'fixtures', 'formulario.json'),
  'utf8',
);

interface Formulario {
  casillas: Record<string, string>;
  servicios: Record<string, string>;
}

interface ModuloCliente {
  VARIANTES: string[];
  FORMULARIOS_CLIENTE: { uno: Formulario; varios: Formulario };
  parsearArgumentos: (argv: string[]) => {
    variante: string;
    argumentosPlaywright: string[];
  };
  aplicarVariante: (variante: string, raiz?: string) => void;
  borrarCopia: (raiz?: string) => void;
  copiarArchivos: (raiz: string, destino: string) => string[];
  enlazarNodeModules: (origen: string, destino: string) => void;
  copiarResultadosDeFallo: (copia: string, raiz?: string) => boolean;
  ejecutarCli: (argv?: string[], raiz?: string) => Promise<number>;
  matarArbol: (
    hijo: { exitCode: number | null; pid?: number; kill: (senal?: string) => boolean } | null,
  ) => void;
  codigoDePlaywright: (resultado: number | null) => number;
  agregarVersionesTerminos: (raiz: string) => void;
}

async function cargarModulo(): Promise<ModuloCliente> {
  return (await import(
    new URL('../scripts/probar-cliente.mjs', import.meta.url).href
  )) as ModuloCliente;
}

const temporales: string[] = [];

test.afterEach(() => {
  while (temporales.length > 0) {
    const dir = temporales.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function carpetaTemporal(prefijo: string): string {
  mkdirSync(BASE, { recursive: true });
  const dir = mkdtempSync(path.join(BASE, prefijo));
  temporales.push(dir);
  return dir;
}

function escribir(ruta: string, contenido: string): void {
  mkdirSync(path.dirname(ruta), { recursive: true });
  writeFileSync(ruta, contenido, 'utf8');
}

function inicializarGit(repo: string): void {
  const init = spawnSync('git', ['init', '-q'], { cwd: repo, encoding: 'utf8' });
  expect(init.status, init.stderr).toBe(0);
  const add = spawnSync('git', ['add', '.'], { cwd: repo, encoding: 'utf8' });
  expect(add.status, add.stderr).toBe(0);
}

function crearRepoConCli(raiz: string, codigoCli: string): void {
  crearRaizCompleta(raiz);
  escribir(path.join(raiz, '.gitignore'), 'node_modules/\n.cliente-simulado/\n');
  escribir(
    path.join(raiz, 'node_modules', '@playwright', 'test', 'cli.js'),
    codigoCli,
  );
  inicializarGit(raiz);
}

async function esperarHasta(condicion: () => boolean, tiempoMaximo: number): Promise<void> {
  const inicio = Date.now();
  while (!condicion()) {
    if (Date.now() - inicio > tiempoMaximo) {
      throw new Error('Se agotó el tiempo esperando la condición.');
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

async function capturarStderr<T>(
  ejecutar: () => Promise<T>,
): Promise<{ resultado: T; errores: string }> {
  const original = process.stderr.write;
  let errores = '';
  process.stderr.write = ((parte: string | Uint8Array) => {
    errores += typeof parte === 'string' ? parte : Buffer.from(parte).toString('utf8');
    return true;
  }) as typeof process.stderr.write;
  try {
    const resultado = await ejecutar();
    return { resultado, errores };
  } finally {
    process.stderr.write = original;
  }
}

function crearRaizCompleta(raiz: string): void {
  escribir(
    path.join(raiz, 'src', 'lib', 'negocio.ts'),
    "export const negocio = { nombre: 'Nombre del negocio' } as const;\n",
  );
  escribir(
    path.join(raiz, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    [
      '---',
      'titulo: Términos y condiciones',
      'documento: terminos',
      'version: 1',
      'vigencia: 2026-12-20',
      'borrador: true',
      '---',
      '',
      'Texto [[EJEMPLO: del negocio]].',
      '',
      '## 5. Condiciones comerciales',
      '',
      'Texto de condiciones.',
      '',
      '## 6. Retracto y reembolso',
      '',
      'Enlace a la [política](/legal/reembolso).',
      '',
      '## 7. Propiedad del contenido',
      '',
      'Texto de propiedad.',
      '',
    ].join('\n'),
  );
  escribir(
    path.join(raiz, 'src', 'content', 'legal', 'reembolso', 'v1.md'),
    [
      '---',
      'titulo: Política de reembolso y retracto',
      'documento: reembolso',
      'version: 1',
      'vigencia: 2026-12-20',
      'borrador: true',
      '---',
      '',
      'Texto [[PENDIENTE: de la política]].',
      '',
    ].join('\n'),
  );
  escribir(path.join(raiz, 'README.md'), '# plantilla-sitios\n\nREADME original.\n');
  escribir(path.join(raiz, 'src', 'lib', 'formulario.json'), FORMULARIO_EJEMPLO);
}

function leerFormulario(raiz: string): Formulario {
  return JSON.parse(
    readFileSync(path.join(raiz, 'src', 'lib', 'formulario.json'), 'utf8'),
  ) as Formulario;
}

function instantanea(carpeta: string): Record<string, string> {
  const resultado: Record<string, string> = {};
  const recorrer = (dir: string, prefijo: string): void => {
    for (const entrada of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (prefijo === '' && (entrada.name === '.git' || entrada.name === '.cliente-simulado')) {
        continue;
      }
      const ruta = path.join(dir, entrada.name);
      const relativa = prefijo === '' ? entrada.name : `${prefijo}/${entrada.name}`;
      const info = lstatSync(ruta);
      if (info.isSymbolicLink()) {
        resultado[relativa] = 'enlace';
      } else if (info.isDirectory()) {
        resultado[relativa] = 'directorio';
        recorrer(ruta, relativa);
      } else {
        resultado[relativa] = readFileSync(ruta, 'utf8');
      }
    }
  };
  recorrer(carpeta, '');
  return resultado;
}

test('variante desconocida: falla, nombra las válidas y no crea la copia', async () => {
  const modulo = await cargarModulo();
  const base = carpetaTemporal('variante-desconocida-');
  const repo = path.join(base, 'repo');
  crearRaizCompleta(repo);
  escribir(path.join(repo, '.gitignore'), 'node_modules/\n.cliente-simulado/\n');
  inicializarGit(repo);
  const { resultado, errores } = await capturarStderr(() =>
    modulo.ejecutarCli(['--variante', 'desconocida'], repo),
  );
  expect(resultado).toBe(1);
  expect(errores).toBe(
    'Variante desconocida: "desconocida". Variantes válidas: nombre, textos, sin-reembolso, formulario, completo.\n',
  );
  expect(existsSync(path.join(repo, '.cliente-simulado'))).toBe(false);
});

test('como comando: --variante desconocida imprime el error, sale con código 1 y no borra una copia en curso', () => {
  const repo = carpetaTemporal('comando-');
  const script = path.join(repo, 'scripts', 'probar-cliente.mjs');
  escribir(script, readFileSync(path.join(RAIZ, 'scripts', 'probar-cliente.mjs'), 'utf8'));
  const enCurso = path.join(repo, '.cliente-simulado', 'en-curso.txt');
  escribir(enCurso, 'otra corrida');
  const resultado = spawnSync(process.execPath, [script, '--variante', 'desconocida'], {
    cwd: repo,
    encoding: 'utf8',
    timeout: 30_000,
  });
  expect(resultado.status, resultado.stderr).toBe(1);
  expect(resultado.stderr).toBe(
    'Variante desconocida: "desconocida". Variantes válidas: nombre, textos, sin-reembolso, formulario, completo.\n',
  );
  expect(readFileSync(enCurso, 'utf8')).toBe('otra corrida');
});

test('parsearArgumentos acepta --variante <v>, rechaza valor faltante y desconocidas, y pasa el resto a Playwright', async () => {
  const modulo = await cargarModulo();
  expect(modulo.parsearArgumentos([])).toEqual({
    variante: 'completo',
    argumentosPlaywright: [],
  });
  expect(
    modulo.parsearArgumentos(['--variante', 'textos', 'tests/legal.spec.ts', '--grep', 'x']),
  ).toEqual({
    variante: 'textos',
    argumentosPlaywright: ['tests/legal.spec.ts', '--grep', 'x'],
  });
  expect(modulo.parsearArgumentos(['--variante=nombre'])).toEqual({
    variante: 'completo',
    argumentosPlaywright: ['--variante=nombre'],
  });
  expect(() => modulo.parsearArgumentos(['--variante'])).toThrow(
    /^Falta el valor de --variante\. Variantes válidas: nombre, textos, sin-reembolso, formulario, completo\.$/,
  );
  expect(() => modulo.parsearArgumentos(['--variante', '--grep', 'x'])).toThrow(
    /^Falta el valor de --variante\. Variantes válidas: nombre, textos, sin-reembolso, formulario, completo\.$/,
  );
  expect(() => modulo.parsearArgumentos(['--variante', 'otra'])).toThrow(
    /^Variante desconocida: "otra"\. Variantes válidas: nombre, textos, sin-reembolso, formulario, completo\.$/,
  );
});

test('un reemplazo que no encuentra lo que busca falla y dice qué faltó', async () => {
  const modulo = await cargarModulo();

  const sinNombre = carpetaTemporal('sin-nombre-');
  escribir(
    path.join(sinNombre, 'src', 'lib', 'negocio.ts'),
    "export const negocio = { nombre: 'Otro negocio' } as const;\n",
  );
  expect(() => modulo.aplicarVariante('nombre', sinNombre)).toThrow(
    /No se encontró 'Nombre del negocio' en src\/lib\/negocio\.ts/,
  );

  const sinArchivoNombre = carpetaTemporal('sin-archivo-nombre-');
  expect(() => modulo.aplicarVariante('nombre', sinArchivoNombre)).toThrow(
    /No se encontró el archivo del nombre del negocio en src\/lib\/negocio\.ts/,
  );

  const sinMarcas = carpetaTemporal('sin-marcas-');
  escribir(
    path.join(sinMarcas, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\nvigencia: 2026-12-20\nborrador: true\n---\n\nTexto limpio.\n',
  );
  expect(() => modulo.aplicarVariante('textos', sinMarcas)).toThrow(
    /No se encontraron marcas PENDIENTE o EJEMPLO en src\/content\/legal\/terminos\/v1\.md/,
  );

  const sinBorrador = carpetaTemporal('sin-borrador-');
  escribir(
    path.join(sinBorrador, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\nvigencia: 2026-12-20\n---\n\nTexto [[EJEMPLO: de prueba]].\n',
  );
  expect(() => modulo.aplicarVariante('textos', sinBorrador)).toThrow(
    /No se encontró el campo borrador en src\/content\/legal\/terminos\/v1\.md/,
  );

  const sinVigencia = carpetaTemporal('sin-vigencia-');
  escribir(
    path.join(sinVigencia, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\nborrador: true\n---\n\nTexto [[EJEMPLO: de prueba]].\n',
  );
  expect(() => modulo.aplicarVariante('textos', sinVigencia)).toThrow(
    /No se encontró el campo vigencia en src\/content\/legal\/terminos\/v1\.md/,
  );

  const sinReembolso = carpetaTemporal('sin-reembolso-carpeta-');
  expect(() => modulo.aplicarVariante('sin-reembolso', sinReembolso)).toThrow(
    /No se encontró la carpeta de reembolso en src\/content\/legal\/reembolso/,
  );

  const sinSeccion = carpetaTemporal('sin-seccion-');
  escribir(
    path.join(sinSeccion, 'src', 'content', 'legal', 'reembolso', 'v1.md'),
    '---\nversion: 1\n---\n\nTexto.\n',
  );
  escribir(
    path.join(sinSeccion, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\n---\n\nSin la sección de retracto.\n',
  );
  expect(() => modulo.aplicarVariante('sin-reembolso', sinSeccion)).toThrow(
    /No se encontró la sección "Retracto y reembolso" en src\/content\/legal\/terminos\/v1\.md/,
  );

  const sinReadme = carpetaTemporal('sin-readme-');
  crearRaizCompleta(sinReadme);
  escribir(path.join(sinReadme, 'README.md'), '# Otro documento\n');
  expect(() => modulo.aplicarVariante('completo', sinReadme)).toThrow(
    /No se encontró # plantilla-sitios en README\.md/,
  );

  const sinVersionUno = carpetaTemporal('sin-version-uno-');
  crearRaizCompleta(sinVersionUno);
  escribir(
    path.join(sinVersionUno, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    readFileSync(
      path.join(sinVersionUno, 'src', 'content', 'legal', 'terminos', 'v1.md'),
      'utf8',
    ).replace('version: 1', 'version: 2'),
  );
  expect(() => modulo.aplicarVariante('completo', sinVersionUno)).toThrow(
    /No se encontró "version: 1" en src\/content\/legal\/terminos\/v1\.md/,
  );
});

test('la variante completo aplica los datos de un cliente sobre una raíz mínima', async () => {
  const modulo = await cargarModulo();
  const raiz = carpetaTemporal('completo-');
  crearRaizCompleta(raiz);
  modulo.aplicarVariante('completo', raiz);

  expect(readFileSync(path.join(raiz, 'src', 'lib', 'negocio.ts'), 'utf8')).toContain(
    "'Panadería & Café La Espiga'",
  );
  expect(existsSync(path.join(raiz, 'src', 'content', 'legal', 'reembolso'))).toBe(false);
  expect(readFileSync(path.join(raiz, 'README.md'), 'utf8')).toBe(
    '# Panadería & Café La Espiga\n\nSitio web del cliente simulado.\n\nEste README es del cliente y no describe la plantilla.\n',
  );

  const terminos = path.join(raiz, 'src', 'content', 'legal', 'terminos');
  const v1 = readFileSync(path.join(terminos, 'v1.md'), 'utf8');
  expect(v1).not.toContain('[[');
  expect(v1).not.toContain(']]');
  expect(v1).toContain('version: 1');
  expect(v1).toContain('vigencia: 2026-12-21');
  expect(v1).toContain('borrador: false');
  expect(v1).not.toContain('Retracto y reembolso');
  expect(v1).not.toContain('/legal/reembolso');

  const v2 = readFileSync(path.join(terminos, 'v2.md'), 'utf8');
  expect(v2).toContain('version: 2');
  expect(v2).toContain('vigencia: 2026-12-22');
  expect(v2).toContain('borrador: false');
  expect(v2).not.toContain('[[');

  const v3 = readFileSync(path.join(terminos, 'v3.md'), 'utf8');
  expect(v3).toContain('version: 3');
  expect(v3).toContain('vigencia: 2099-01-01');
  expect(v3).toContain('borrador: true');
  expect(v3).toContain('[[PENDIENTE:');

  const formulario = leerFormulario(raiz);
  expect(formulario).toEqual(modulo.FORMULARIOS_CLIENTE.uno);
  expect(Object.keys(formulario.servicios)).toEqual(['pedidos-por-encargo']);

  expect(() => modulo.aplicarVariante('otra', raiz)).toThrow(
    /Variante desconocida: "otra"/,
  );
});

test('la variante formulario escribe el archivo de varios servicios y no cambia nada más', async () => {
  const modulo = await cargarModulo();
  expect(modulo.VARIANTES).toEqual([
    'nombre',
    'textos',
    'sin-reembolso',
    'formulario',
    'completo',
  ]);
  const raiz = carpetaTemporal('formulario-');
  crearRaizCompleta(raiz);
  const antes = instantanea(raiz);
  modulo.aplicarVariante('formulario', raiz);

  const despues = instantanea(raiz);
  const escrito = despues['src/lib/formulario.json'];
  expect(despues).toEqual({ ...antes, 'src/lib/formulario.json': escrito });
  expect(escrito.endsWith('}\n')).toBe(true);
  const formulario = leerFormulario(raiz);
  expect(formulario).toEqual(modulo.FORMULARIOS_CLIENTE.varios);
  expect(Object.keys(formulario.servicios)).toEqual([
    'pan-del-dia',
    'tortas-personalizadas-de-bodas',
    'servicio',
    'desayunos-sorpresa',
    'cafe-en-grano',
    'refrigerios-empresas',
  ]);
});

test('las variantes nombre, textos y sin-reembolso no cambian formulario.json', async () => {
  const modulo = await cargarModulo();
  for (const variante of ['nombre', 'textos', 'sin-reembolso']) {
    const raiz = carpetaTemporal(`formulario-intacto-${variante}-`);
    crearRaizCompleta(raiz);
    modulo.aplicarVariante(variante, raiz);
    expect(
      readFileSync(path.join(raiz, 'src', 'lib', 'formulario.json'), 'utf8'),
      variante,
    ).toBe(FORMULARIO_EJEMPLO);
  }
});

test('los formularios del cliente traen los casos límite y no comparten nada con el de ejemplo', async () => {
  const { uno, varios } = (await cargarModulo()).FORMULARIOS_CLIENTE;
  const ejemplo = JSON.parse(FORMULARIO_EJEMPLO) as Formulario;
  expect(Object.keys(ejemplo.servicios)).toHaveLength(3);
  expect(Object.keys(uno.servicios)).toHaveLength(1);
  expect(Object.keys(varios.servicios)).toHaveLength(6);

  const textosDeUno = [...Object.values(uno.casillas), ...Object.values(uno.servicios)].join('\n');
  for (const caracter of ['&', '"', '<', "'", '🥐']) {
    expect(textosDeUno, caracter).toContain(caracter);
  }

  expect([...'tortas-personalizadas-de-bodas']).toHaveLength(30);
  expect(varios.servicios['tortas-personalizadas-de-bodas']).toBe('Tortas de boda');
  expect([...varios.servicios['desayunos-sorpresa']]).toHaveLength(100);
  expect(varios.servicios.servicio).toBe('Servicio de mesa para eventos');
  expect([...varios.casillas.datos]).toHaveLength(300);
  const ids = Object.keys(varios.servicios);
  expect(ids).not.toEqual([...ids].sort());
  expect(ids).not.toEqual([...ids].sort().reverse());

  const datosDe = (formulario: Formulario) => [
    ...Object.keys(formulario.servicios),
    ...Object.values(formulario.servicios),
    ...Object.values(formulario.casillas),
  ];
  const delEjemplo = new Set(datosDe(ejemplo));
  expect(delEjemplo.size).toBe(9);
  for (const [nombre, formulario] of Object.entries({ uno, varios })) {
    const repetidos = datosDe(formulario).filter((dato) => delEjemplo.has(dato));
    expect(repetidos, nombre).toEqual([]);
  }
});

test('scripts/vigentes.mjs acepta los formularios del cliente y conserva sus servicios en orden', async () => {
  const { uno, varios } = (await cargarModulo()).FORMULARIOS_CLIENTE;
  for (const [nombre, formulario] of Object.entries({ uno, varios })) {
    const dir = carpetaTemporal(`vigentes-${nombre}-`);
    const archivo = path.join(dir, 'formulario.json');
    const salida = path.join(dir, 'vigentes.json');
    escribir(archivo, JSON.stringify(formulario));
    const resultado = spawnSync(
      process.execPath,
      [
        path.join(RAIZ, 'scripts', 'vigentes.mjs'),
        '--origen',
        path.join(RAIZ, 'tests', 'servidor', 'fixtures', 'legal'),
        '--fecha',
        '2026-03-01',
        '--formulario',
        archivo,
        '--salida',
        salida,
      ],
      { cwd: RAIZ, encoding: 'utf8', timeout: 30_000 },
    );
    expect(resultado.stderr, nombre).toBe('');
    expect(resultado.status, nombre).toBe(0);
    const datos = JSON.parse(readFileSync(salida, 'utf8')) as Formulario;
    expect(datos.casillas, nombre).toEqual(formulario.casillas);
    expect(datos.servicios, nombre).toEqual(formulario.servicios);
    expect(Object.keys(datos.servicios), nombre).toEqual(Object.keys(formulario.servicios));
  }
});

test('las variantes formulario y completo fallan sin tocar formulario.json si falta o ya no es el de ejemplo', async () => {
  const modulo = await cargarModulo();
  const casillas = { terminos: 'T', datos: 'D', publicidad: 'P' };
  const ajenos: Record<string, string> = {
    'otro-id': JSON.stringify({ casillas, servicios: { corte: 'Corte' } }),
    'id-como-etiqueta': JSON.stringify({ casillas, servicios: { corte: 'servicio-principal' } }),
    'id-fuera-de-servicios': JSON.stringify({
      casillas,
      'servicio-principal': 'Servicio principal',
      servicios: { corte: 'Corte' },
    }),
    'sin-servicios': JSON.stringify({ casillas }),
    'servicios-nulo': JSON.stringify({ casillas, servicios: null }),
    nulo: 'null',
    'no-es-json': '{ "servicios": { "servicio-principal": "Servicio principal" }',
  };
  for (const variante of ['formulario', 'completo']) {
    const sinArchivo = carpetaTemporal(`${variante}-sin-formulario-`);
    crearRaizCompleta(sinArchivo);
    const ausente = path.join(sinArchivo, 'src', 'lib', 'formulario.json');
    rmSync(ausente);
    expect(() => modulo.aplicarVariante(variante, sinArchivo), variante).toThrow(
      /^No se encontró el archivo del formulario en src\/lib\/formulario\.json$/,
    );
    expect(existsSync(ausente), variante).toBe(false);

    // Si no se puede leer, sale la causa y no que falta el servicio de ejemplo.
    const ilegible = carpetaTemporal(`${variante}-ilegible-`);
    crearRaizCompleta(ilegible);
    rmSync(path.join(ilegible, 'src', 'lib', 'formulario.json'));
    mkdirSync(path.join(ilegible, 'src', 'lib', 'formulario.json'));
    expect(() => modulo.aplicarVariante(variante, ilegible), variante).toThrow(/^EISDIR\b/);

    for (const [nombre, contenido] of Object.entries(ajenos)) {
      const raiz = carpetaTemporal(`${variante}-${nombre}-`);
      crearRaizCompleta(raiz);
      const ruta = path.join(raiz, 'src', 'lib', 'formulario.json');
      escribir(ruta, contenido);
      expect(() => modulo.aplicarVariante(variante, raiz), `${variante}: ${nombre}`).toThrow(
        /^No se encontró el servicio de ejemplo "servicio-principal" en src\/lib\/formulario\.json$/,
      );
      expect(readFileSync(ruta, 'utf8'), `${variante}: ${nombre}`).toBe(contenido);
    }
  }
});

test('una copia vieja se borra sin seguir sus enlaces ni tocar el checkout', async () => {
  const modulo = await cargarModulo();
  const base = carpetaTemporal('copia-vieja-');
  const paquete = path.join(base, 'paquete-real');
  escribir(path.join(paquete, 'index.js'), 'export const valor = 42;\n');
  const repo = path.join(base, 'repo');
  // El Playwright falso corre dentro de la copia nueva: sale con 3 si
  // encuentra un resto de la vieja.
  crearRepoConCli(
    repo,
    "const { existsSync } = require('node:fs');\nprocess.exit(existsSync('node_modules/.astro/cache.json') || existsSync('node_modules/paquete-real') ? 3 : 0);\n",
  );
  const copiaVieja = path.join(repo, '.cliente-simulado');
  const enlaceViejo = path.join(copiaVieja, 'node_modules', 'paquete-real');
  mkdirSync(path.dirname(enlaceViejo), { recursive: true });
  symlinkSync(paquete, enlaceViejo, 'junction');
  escribir(path.join(copiaVieja, 'node_modules', '.astro', 'cache.json'), '{}');

  const { resultado, errores } = await capturarStderr(() =>
    modulo.ejecutarCli(['--variante', 'nombre'], repo),
  );
  expect(errores).toBe('');
  expect(resultado).toBe(0);
  expect(existsSync(copiaVieja)).toBe(false);
  expect(readFileSync(path.join(paquete, 'index.js'), 'utf8')).toBe(
    'export const valor = 42;\n',
  );
});

test('copiar y limpiar no modifica el checkout ni vacía los paquetes de node_modules', async () => {
  const modulo = await cargarModulo();
  const base = carpetaTemporal('checkout-');
  const repo = path.join(base, 'repo');
  escribir(path.join(repo, '.gitignore'), 'ignorado/\nnode_modules/\n');
  escribir(path.join(repo, 'README.md'), '# plantilla-sitios\n');
  escribir(path.join(repo, 'src', 'lib', 'negocio.ts'), "export const negocio = { nombre: 'Nombre del negocio' } as const;\n");
  escribir(
    path.join(repo, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\n---\n\nTexto.\n',
  );
  escribir(path.join(repo, 'suelto.txt'), 'archivo sin seguimiento\n');
  escribir(path.join(repo, 'ignorado', 'no-va.txt'), 'ignorado\n');
  escribir(path.join(repo, 'node_modules', 'pkg-a', 'index.js'), 'pkg a\n');
  escribir(path.join(repo, 'node_modules', 'archivo-suelto.txt'), 'no es paquete\n');
  escribir(
    path.join(repo, 'node_modules', '@scope', 'pkg-b', 'index.js'),
    'pkg b\n',
  );
  escribir(
    path.join(repo, 'node_modules', '@scope', 'notas.txt'),
    'no es paquete\n',
  );
  escribir(path.join(repo, 'node_modules', '.astro', 'cache.json'), '{}');
  escribir(path.join(repo, 'node_modules', '.vite', 'cache.json'), '{}');
  escribir(path.join(repo, 'node_modules', '.bin', 'herramienta'), 'bin\n');

  const init = spawnSync('git', ['init', '-q'], { cwd: repo, encoding: 'utf8' });
  expect(init.status, init.stderr).toBe(0);
  const add = spawnSync(
    'git',
    ['add', '.gitignore', 'README.md', 'src'],
    { cwd: repo, encoding: 'utf8' },
  );
  expect(add.status, add.stderr).toBe(0);

  const antes = instantanea(repo);
  const copia = path.join(repo, '.cliente-simulado');
  mkdirSync(copia, { recursive: true });
  const copiados = modulo.copiarArchivos(repo, copia);
  expect(copiados.sort()).toEqual(
    [
      '.gitignore',
      'README.md',
      'src/content/legal/terminos/v1.md',
      'src/lib/negocio.ts',
      'suelto.txt',
    ].sort(),
  );
  expect(existsSync(path.join(copia, 'suelto.txt'))).toBe(true);
  expect(existsSync(path.join(copia, 'ignorado', 'no-va.txt'))).toBe(false);
  expect(existsSync(path.join(copia, 'node_modules'))).toBe(false);

  modulo.enlazarNodeModules(
    path.join(repo, 'node_modules'),
    path.join(copia, 'node_modules'),
  );
  expect(lstatSync(path.join(copia, 'node_modules', 'pkg-a')).isSymbolicLink()).toBe(true);
  expect(
    lstatSync(path.join(copia, 'node_modules', '@scope', 'pkg-b')).isSymbolicLink(),
  ).toBe(true);
  expect(lstatSync(path.join(copia, 'node_modules', '.bin')).isSymbolicLink()).toBe(true);
  expect(readdirSync(path.join(copia, 'node_modules')).sort()).toEqual([
    '.bin',
    '@scope',
    'pkg-a',
  ]);
  expect(readdirSync(path.join(copia, 'node_modules', '@scope'))).toEqual(['pkg-b']);
  expect(() =>
    lstatSync(path.join(copia, 'node_modules', 'archivo-suelto.txt')),
  ).toThrow(/ENOENT/);
  expect(existsSync(path.join(copia, 'node_modules', '.astro'))).toBe(false);
  expect(existsSync(path.join(copia, 'node_modules', '.vite'))).toBe(false);
  expect(instantanea(repo)).toEqual(antes);

  modulo.borrarCopia(repo);
  expect(existsSync(copia)).toBe(false);
  expect(instantanea(repo)).toEqual(antes);
  expect(readFileSync(path.join(repo, 'node_modules', 'pkg-a', 'index.js'), 'utf8')).toBe(
    'pkg a\n',
  );
  expect(
    readFileSync(
      path.join(repo, 'node_modules', '@scope', 'pkg-b', 'index.js'),
      'utf8',
    ),
  ).toBe('pkg b\n');
});

test('los resultados del fallo se copian a test-results/cliente', async () => {
  const modulo = await cargarModulo();
  const base = carpetaTemporal('resultados-');
  const raiz = path.join(base, 'raiz');
  const copia = path.join(raiz, '.cliente-simulado');
  escribir(path.join(copia, 'test-results', 'fallo', 'error.txt'), 'detalle\n');
  escribir(path.join(raiz, 'test-results', 'cliente', 'viejo.txt'), 'viejo\n');

  expect(modulo.copiarResultadosDeFallo(copia, raiz)).toBe(true);
  expect(
    readFileSync(
      path.join(raiz, 'test-results', 'cliente', 'fallo', 'error.txt'),
      'utf8',
    ),
  ).toBe('detalle\n');
  expect(existsSync(path.join(raiz, 'test-results', 'cliente', 'viejo.txt'))).toBe(false);

  rmSync(path.join(copia, 'test-results'), { recursive: true, force: true });
  expect(modulo.copiarResultadosDeFallo(copia, raiz)).toBe(false);
});

test('test:cliente devuelve el código exacto de Playwright y copia los artefactos del fallo', async () => {
  const modulo = await cargarModulo();
  const base = carpetaTemporal('fallo-cli-');
  const repo = path.join(base, 'repo');
  crearRepoConCli(
    repo,
    "const fs = require('node:fs');\nfs.mkdirSync('test-results', { recursive: true });\nfs.writeFileSync('test-results/resultado.txt', 'fallo\\n');\nprocess.exit(7);\n",
  );
  const codigo = await modulo.ejecutarCli([], repo);
  expect(codigo).toBe(7);
  expect(existsSync(path.join(repo, '.cliente-simulado'))).toBe(false);
  expect(
    readFileSync(path.join(repo, 'test-results', 'cliente', 'resultado.txt'), 'utf8'),
  ).toBe('fallo\n');
});

test('test:cliente con éxito no copia artefactos y devuelve 0', async () => {
  const modulo = await cargarModulo();
  const base = carpetaTemporal('exito-cli-');
  const repo = path.join(base, 'repo');
  crearRepoConCli(
    repo,
    "const fs = require('node:fs');\nfs.mkdirSync('test-results', { recursive: true });\nfs.writeFileSync('test-results/ok.txt', 'ok\\n');\nprocess.exit(0);\n",
  );
  const codigo = await modulo.ejecutarCli([], repo);
  expect(codigo).toBe(0);
  expect(existsSync(path.join(repo, '.cliente-simulado'))).toBe(false);
  expect(existsSync(path.join(repo, 'test-results', 'cliente'))).toBe(false);
});

test('test:cliente convierte un error al lanzar Playwright en fallo', async () => {
  const modulo = await cargarModulo();
  const base = carpetaTemporal('error-spawn-');
  const repo = path.join(base, 'repo');
  crearRepoConCli(repo, 'process.exit(0);\n');
  const spawnOriginal = childProcess.spawn;
  try {
    childProcess.spawn = (() => {
      const hijo = new EventEmitter() as EventEmitter & { exitCode: number | null; pid: number };
      hijo.exitCode = null;
      hijo.pid = 4321;
      setImmediate(() => hijo.emit('error', new Error('fallo simulado de spawn')));
      return hijo;
    }) as unknown as typeof childProcess.spawn;
    syncBuiltinESMExports();
    const { resultado, errores } = await capturarStderr(() => modulo.ejecutarCli([], repo));
    expect(resultado).toBe(1);
    expect(errores).toContain('fallo simulado de spawn');
    expect(existsSync(path.join(repo, '.cliente-simulado'))).toBe(false);
  } finally {
    childProcess.spawn = spawnOriginal;
    syncBuiltinESMExports();
  }
});

test('codigoDePlaywright: un proceso muerto por señal vale 1 y un código real se conserva', async () => {
  const modulo = await cargarModulo();
  expect(modulo.codigoDePlaywright(null)).toBe(1);
  expect(modulo.codigoDePlaywright(0)).toBe(0);
  expect(modulo.codigoDePlaywright(7)).toBe(7);
});

test('copiarArchivos ignora archivos listados por git que ya no existen en disco', async () => {
  const modulo = await cargarModulo();
  const base = carpetaTemporal('archivo-borrado-');
  const repo = path.join(base, 'repo');
  const destino = path.join(base, 'destino');
  mkdirSync(repo, { recursive: true });
  mkdirSync(destino, { recursive: true });
  escribir(path.join(repo, 'borrado.txt'), 'existía al indexar\n');
  inicializarGit(repo);
  unlinkSync(path.join(repo, 'borrado.txt'));
  expect(modulo.copiarArchivos(repo, destino)).toEqual([]);
  expect(existsSync(path.join(destino, 'borrado.txt'))).toBe(false);
});

test('copiarArchivos falla si git no puede listar los archivos', async () => {
  const modulo = await cargarModulo();
  const dir = mkdtempSync(path.join(tmpdir(), 'probar-cliente-sin-git-'));
  temporales.push(dir);
  const destino = path.join(dir, 'destino');
  expect(() => modulo.copiarArchivos(dir, destino)).toThrow(
    /^No se pudieron listar los archivos del repositorio con git ls-files:/,
  );
});

test('borrarCopia propaga errores de lstat distintos de ENOENT', async () => {
  const modulo = await cargarModulo();
  const lstatOriginal = fs.lstatSync;
  try {
    fs.lstatSync = (() => {
      const error = new Error('fallo simulado de lstat') as NodeJS.ErrnoException;
      error.code = 'EACCES';
      throw error;
    }) as typeof fs.lstatSync;
    syncBuiltinESMExports();
    expect(() => modulo.borrarCopia(carpetaTemporal('lstat-error-'))).toThrow(
      /^fallo simulado de lstat$/,
    );
  } finally {
    fs.lstatSync = lstatOriginal;
    syncBuiltinESMExports();
  }
});

test('borrarCopia desenlaza la propia copia si es un enlace y no toca el destino', async () => {
  const modulo = await cargarModulo();
  const base = carpetaTemporal('copia-enlace-');
  const raiz = path.join(base, 'raiz');
  const destino = path.join(base, 'destino');
  const otro = path.join(base, 'otro');
  escribir(path.join(destino, 'archivo.txt'), 'contenido\n');
  escribir(path.join(otro, 'index.js'), 'otro\n');
  symlinkSync(otro, path.join(destino, 'enlace-interno'), 'junction');
  mkdirSync(raiz, { recursive: true });
  const copia = path.join(raiz, '.cliente-simulado');
  symlinkSync(destino, copia, 'junction');
  modulo.borrarCopia(raiz);
  expect(existsSync(copia)).toBe(false);
  expect(readFileSync(path.join(destino, 'archivo.txt'), 'utf8')).toBe('contenido\n');
  expect(lstatSync(path.join(destino, 'enlace-interno')).isSymbolicLink()).toBe(true);
  expect(readFileSync(path.join(otro, 'index.js'), 'utf8')).toBe('otro\n');
});

test('variante textos: carpeta faltante, archivos que no son v<n>.md y ausencia de versiones', async () => {
  const modulo = await cargarModulo();
  const sinCarpeta = carpetaTemporal('textos-sin-carpeta-');
  expect(() => modulo.aplicarVariante('textos', sinCarpeta)).toThrow(
    /^No se encontró la carpeta de documentos legales en src\/content\/legal$/,
  );

  const sinArchivos = carpetaTemporal('textos-sin-archivos-');
  escribir(
    path.join(sinArchivos, 'src', 'content', 'legal', 'terminos', 'xv1.md'),
    'sin marcas\n',
  );
  escribir(
    path.join(sinArchivos, 'src', 'content', 'legal', 'terminos', 'v1.mdx'),
    'sin marcas\n',
  );
  escribir(
    path.join(sinArchivos, 'src', 'content', 'legal', 'terminos', 'v1x.md'),
    'sin marcas\n',
  );
  escribir(
    path.join(sinArchivos, 'src', 'content', 'legal', 'terminos', 'v1xmd'),
    'sin marcas\n',
  );
  expect(() => modulo.aplicarVariante('textos', sinArchivos)).toThrow(
    /^No se encontraron archivos v<n>\.md en src\/content\/legal$/,
  );

  const conValido = carpetaTemporal('textos-nombres-');
  escribir(
    path.join(conValido, 'src', 'content', 'legal', 'README.md'),
    'no es una carpeta\n',
  );
  escribir(
    path.join(conValido, 'src', 'content', 'legal', 'terminos', 'xv1.md'),
    'sin marcas\n',
  );
  escribir(
    path.join(conValido, 'src', 'content', 'legal', 'terminos', 'v1.mdx'),
    'sin marcas\n',
  );
  escribir(
    path.join(conValido, 'src', 'content', 'legal', 'terminos', 'v1x.md'),
    'sin marcas\n',
  );
  escribir(
    path.join(conValido, 'src', 'content', 'legal', 'terminos', 'v1xmd'),
    'sin marcas\n',
  );
  escribir(
    path.join(conValido, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\nvigencia: 2026-12-20\nborrador: true\n---\n\nTexto [[EJEMPLO: válido]].\n',
  );
  modulo.aplicarVariante('textos', conValido);
  expect(
    readFileSync(
      path.join(conValido, 'src', 'content', 'legal', 'terminos', 'v1.md'),
      'utf8',
    ),
  ).toContain('Texto válido.');
  expect(
    readFileSync(
      path.join(conValido, 'src', 'content', 'legal', 'terminos', 'xv1.md'),
      'utf8',
    ),
  ).toBe('sin marcas\n');
});

test('variante textos: marcas multilínea, marca malformada y anclas de borrador y vigencia', async () => {
  const modulo = await cargarModulo();
  const multilinea = carpetaTemporal('textos-multilinea-');
  escribir(
    path.join(multilinea, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\nvigencia: 2026-12-20\nborrador: true\n---\n\nTexto [[EJEMPLO: dato\ndos líneas]].\n',
  );
  modulo.aplicarVariante('textos', multilinea);
  const contenidoMultilinea = readFileSync(
    path.join(multilinea, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    'utf8',
  );
  expect(contenidoMultilinea).toContain('Texto dato\ndos líneas.');
  expect(contenidoMultilinea).not.toContain('[[');
  expect(contenidoMultilinea).not.toContain(']]');

  const malformada = carpetaTemporal('textos-malformada-');
  escribir(
    path.join(malformada, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\nvigencia: 2026-12-20\nborrador: true\n---\n\nTexto [[EJEMPLO: ok]] y [[PENDIENTE: sin cierre\n',
  );
  expect(() => modulo.aplicarVariante('textos', malformada)).toThrow(
    /^Quedaron marcas sin reemplazar en src\/content\/legal\/terminos\/v1\.md$/,
  );

  const anclas = carpetaTemporal('textos-anclas-');
  escribir(
    path.join(anclas, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    [
      '---',
      'titulo: borrador: true',
      'titulo2: vigencia: 2020-01-01',
      'version: 1',
      'vigencia: 2026-12-20',
      'borrador: true',
      '---',
      '',
      'Texto [[EJEMPLO: ok]].',
      'Texto borrador: true',
      'borrador: true extra',
      'texto vigencia: 2020-01-01',
      'vigencia: 2020-01-01 extra',
      '',
    ].join('\n'),
  );
  modulo.aplicarVariante('textos', anclas);
  const contenidoAnclas = readFileSync(
    path.join(anclas, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    'utf8',
  );
  expect(contenidoAnclas).toContain('titulo: borrador: true');
  expect(contenidoAnclas).toContain('titulo2: vigencia: 2020-01-01');
  expect(contenidoAnclas).toMatch(/^borrador: false$/m);
  expect(contenidoAnclas).toMatch(/^vigencia: 2026-12-21$/m);
  expect(contenidoAnclas).toContain('Texto borrador: true');
  expect(contenidoAnclas).toContain('borrador: true extra');
  expect(contenidoAnclas).toContain('texto vigencia: 2020-01-01');
  expect(contenidoAnclas).toContain('vigencia: 2020-01-01 extra');

  const borradorFalse = carpetaTemporal('textos-borrador-false-');
  escribir(
    path.join(borradorFalse, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\nvigencia: 2026-12-20\nborrador: false   \n---\n\nTexto [[EJEMPLO: ok]].\n',
  );
  modulo.aplicarVariante('textos', borradorFalse);
  expect(
    readFileSync(
      path.join(borradorFalse, 'src', 'content', 'legal', 'terminos', 'v1.md'),
      'utf8',
    ),
  ).toMatch(/^borrador: false$/m);
});

test('variante sin-reembolso: faltan términos, carpeta vacía o versiones', async () => {
  const modulo = await cargarModulo();

  const sinTerminos = carpetaTemporal('sin-reembolso-sin-terminos-');
  escribir(
    path.join(sinTerminos, 'src', 'content', 'legal', 'reembolso', 'v1.md'),
    '---\nversion: 1\n---\n\nTexto.\n',
  );
  expect(() => modulo.aplicarVariante('sin-reembolso', sinTerminos)).toThrow(
    /^No se encontró la carpeta de términos en src\/content\/legal\/terminos$/,
  );

  const terminosVacio = carpetaTemporal('sin-reembolso-terminos-vacio-');
  escribir(
    path.join(terminosVacio, 'src', 'content', 'legal', 'reembolso', 'v1.md'),
    '---\nversion: 1\n---\n\nTexto.\n',
  );
  escribir(
    path.join(terminosVacio, 'src', 'content', 'legal', 'terminos', 'notas.txt'),
    'no es versión\n',
  );
  expect(() => modulo.aplicarVariante('sin-reembolso', terminosVacio)).toThrow(
    /^No se encontraron archivos v<n>\.md en src\/content\/legal\/terminos$/,
  );

  const reembolsoVacio = carpetaTemporal('sin-reembolso-vacio-');
  escribir(
    path.join(reembolsoVacio, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\n---\n\n## 6. Retracto y reembolso\n\nTexto.\n',
  );
  mkdirSync(
    path.join(reembolsoVacio, 'src', 'content', 'legal', 'reembolso'),
    { recursive: true },
  );
  expect(() => modulo.aplicarVariante('sin-reembolso', reembolsoVacio)).toThrow(
    /^No se encontró ningún archivo v<n>\.md en src\/content\/legal\/reembolso$/,
  );
});

test('variante sin-reembolso: solo reconoce el encabezado exacto y borra hasta el final', async () => {
  const modulo = await cargarModulo();

  const encabezadosFalsos = carpetaTemporal('sin-reembolso-encabezados-');
  escribir(
    path.join(encabezadosFalsos, 'src', 'content', 'legal', 'reembolso', 'v1.md'),
    '---\nversion: 1\n---\n\nTexto.\n',
  );
  escribir(
    path.join(encabezadosFalsos, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    [
      '---',
      'version: 1',
      '---',
      '',
      'Texto previo ## 6. Retracto y reembolso',
      '## 6. Retracto y reembolso extra',
      '## 6 Retracto y reembolso',
      '',
    ].join('\n'),
  );
  expect(() => modulo.aplicarVariante('sin-reembolso', encabezadosFalsos)).toThrow(
    /^No se encontró la sección "Retracto y reembolso" en src\/content\/legal\/terminos\/v1\.md$/,
  );

  const seccionFinal = carpetaTemporal('sin-reembolso-final-');
  escribir(
    path.join(seccionFinal, 'src', 'content', 'legal', 'reembolso', 'v1.md'),
    '---\nversion: 1\n---\n\nTexto.\n',
  );
  escribir(
    path.join(seccionFinal, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    [
      '---',
      'version: 1',
      '---',
      '',
      '## 5. Condiciones comerciales',
      '',
      'Texto de condiciones.',
      '',
      '##   6.   Retracto y reembolso',
      '',
      'El derecho de retracto.',
      'nota ## no es encabezado',
      '##sin-espacio',
      'Enlace [reembolso](/legal/reembolso).',
    ].join('\n'),
  );
  modulo.aplicarVariante('sin-reembolso', seccionFinal);
  const contenido = readFileSync(
    path.join(seccionFinal, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    'utf8',
  );
  expect(contenido).toContain('## 5. Condiciones comerciales');
  expect(contenido).not.toContain('Retracto y reembolso');
  expect(contenido).not.toContain('/legal/reembolso');
  expect(contenido).not.toContain('El derecho de retracto.');
  expect(existsSync(path.join(seccionFinal, 'src', 'content', 'legal', 'reembolso'))).toBe(
    false,
  );
});

test('variante completo: faltan README y términos v1', async () => {
  const modulo = await cargarModulo();

  const sinReadme = carpetaTemporal('completo-sin-readme-');
  crearRaizCompleta(sinReadme);
  rmSync(path.join(sinReadme, 'README.md'));
  expect(() => modulo.aplicarVariante('completo', sinReadme)).toThrow(
    /^No se encontró el README de la raíz en README\.md$/,
  );

  const sinV1 = carpetaTemporal('completo-sin-v1-');
  crearRaizCompleta(sinV1);
  const carpetaTerminos = path.join(sinV1, 'src', 'content', 'legal', 'terminos');
  const original = readFileSync(path.join(carpetaTerminos, 'v1.md'), 'utf8');
  rmSync(path.join(carpetaTerminos, 'v1.md'));
  escribir(
    path.join(carpetaTerminos, 'v2.md'),
    original.replace('version: 1', 'version: 2'),
  );
  expect(() => modulo.aplicarVariante('completo', sinV1)).toThrow(
    /^No se encontró términos v1\.md en src\/content\/legal\/terminos\/v1\.md$/,
  );
});

test('agregarVersionesTerminos exige las líneas exactas de versión, vigencia y borrador', async () => {
  const modulo = await cargarModulo();
  const valido = (extra: Partial<Record<'version' | 'vigencia' | 'borrador', string>> = {}) =>
    [
      '---',
      `version: ${extra.version ?? '1'}`,
      `vigencia: ${extra.vigencia ?? '2026-12-21'}`,
      `borrador: ${extra.borrador ?? 'false'}`,
      '---',
      '',
      'Texto.',
      '',
    ].join('\n');

  const casos: Array<{ nombre: string; contenido: string; mensaje: string }> = [
    {
      nombre: 'version-12',
      contenido: valido().replace('version: 1', 'version: 12'),
      mensaje: 'No se encontró "version: 1" en src/content/legal/terminos/v1.md',
    },
    {
      nombre: 'version-en-cuerpo',
      contenido: `---\nvigencia: 2026-12-21\nborrador: false\n---\n\ntexto version: 1\n`,
      mensaje: 'No se encontró "version: 1" en src/content/legal/terminos/v1.md',
    },
    {
      nombre: 'vigencia-extra',
      contenido: valido().replace('vigencia: 2026-12-21', 'vigencia: 2026-12-21 extra'),
      mensaje: 'No se encontró "vigencia: 2026-12-21" en src/content/legal/terminos/v1.md',
    },
    {
      nombre: 'vigencia-en-cuerpo',
      contenido: `---\nversion: 1\nborrador: false\n---\n\ntexto vigencia: 2026-12-21\n`,
      mensaje: 'No se encontró "vigencia: 2026-12-21" en src/content/legal/terminos/v1.md',
    },
    {
      nombre: 'vigencia-cualquiera',
      contenido: valido().replace('vigencia: 2026-12-21', 'vigencia: cualquier cosa'),
      mensaje: 'No se encontró "vigencia: 2026-12-21" en src/content/legal/terminos/v1.md',
    },
    {
      nombre: 'borrador-true',
      contenido: valido().replace('borrador: false', 'borrador: true'),
      mensaje: 'No se encontró "borrador: false" en src/content/legal/terminos/v1.md',
    },
    {
      nombre: 'borrador-extra',
      contenido: valido().replace('borrador: false', 'borrador: false extra'),
      mensaje: 'No se encontró "borrador: false" en src/content/legal/terminos/v1.md',
    },
    {
      nombre: 'borrador-en-cuerpo',
      contenido: `---\nversion: 1\nvigencia: 2026-12-21\n---\n\ntexto borrador: false\n`,
      mensaje: 'No se encontró "borrador: false" en src/content/legal/terminos/v1.md',
    },
  ];
  for (const caso of casos) {
    const raiz = carpetaTemporal(`terminos-${caso.nombre}-`);
    escribir(
      path.join(raiz, 'src', 'content', 'legal', 'terminos', 'v1.md'),
      caso.contenido,
    );
    expect(() => modulo.agregarVersionesTerminos(raiz), caso.nombre).toThrow(
      caso.mensaje,
    );
  }
});

test('cada variante aplica solo su parte', async () => {
  const modulo = await cargarModulo();

  const nombre = carpetaTemporal('variante-nombre-');
  escribir(
    path.join(nombre, 'src', 'lib', 'negocio.ts'),
    "export const negocio = { nombre: 'Nombre del negocio' } as const;\n",
  );
  modulo.aplicarVariante('nombre', nombre);
  expect(readFileSync(path.join(nombre, 'src', 'lib', 'negocio.ts'), 'utf8')).toBe(
    "export const negocio = { nombre: 'Panadería & Café La Espiga' } as const;\n",
  );

  const textos = carpetaTemporal('variante-textos-');
  escribir(
    path.join(textos, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\nvigencia: 2026-12-20\nborrador: true\n---\n\nTexto [[EJEMPLO: aplicado]].\n',
  );
  modulo.aplicarVariante('textos', textos);
  const contenidoTextos = readFileSync(
    path.join(textos, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    'utf8',
  );
  expect(contenidoTextos).toContain('Texto aplicado.');
  expect(contenidoTextos).toContain('vigencia: 2026-12-21');
  expect(contenidoTextos).toContain('borrador: false');

  const sinReembolso = carpetaTemporal('variante-sin-reembolso-');
  escribir(
    path.join(sinReembolso, 'src', 'content', 'legal', 'reembolso', 'v1.md'),
    '---\nversion: 1\n---\n\nTexto.\n',
  );
  escribir(
    path.join(sinReembolso, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion: 1\n---\n\n## 6. Retracto y reembolso\n\nTexto.\n',
  );
  modulo.aplicarVariante('sin-reembolso', sinReembolso);
  expect(
    existsSync(path.join(sinReembolso, 'src', 'content', 'legal', 'reembolso')),
  ).toBe(false);
  expect(
    readFileSync(
      path.join(sinReembolso, 'src', 'content', 'legal', 'terminos', 'v1.md'),
      'utf8',
    ),
  ).not.toContain('Retracto y reembolso');

  // Basta con formulario.json: la variante no necesita ningún otro archivo.
  const formulario = carpetaTemporal('variante-formulario-');
  escribir(path.join(formulario, 'src', 'lib', 'formulario.json'), FORMULARIO_EJEMPLO);
  modulo.aplicarVariante('formulario', formulario);
  expect(leerFormulario(formulario)).toEqual(modulo.FORMULARIOS_CLIENTE.varios);
});

test('matarArbol usa taskkill en Windows y kill en otros sistemas, y respeta procesos ya terminados', async () => {
  const modulo = await cargarModulo();
  const spawnSyncOriginal = childProcess.spawnSync;
  const platformOriginal = Object.getOwnPropertyDescriptor(process, 'platform');
  const llamadas: Array<[string, string[]]> = [];
  const kills: Array<string | undefined> = [];
  try {
    childProcess.spawnSync = ((comando: string, args: string[]) => {
      llamadas.push([String(comando), args.map(String)]);
      return { status: 0, stdout: '', stderr: '', pid: 0 };
    }) as typeof childProcess.spawnSync;
    syncBuiltinESMExports();

    Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
    modulo.matarArbol({
      exitCode: null,
      pid: 1234,
      kill: (senal?: string) => {
        kills.push(senal);
        return true;
      },
    });
    expect(llamadas).toEqual([['taskkill', ['/pid', '1234', '/T', '/F']]]);
    expect(kills).toEqual([]);

    Object.defineProperty(process, 'platform', { value: 'linux', configurable: true });
    modulo.matarArbol({
      exitCode: null,
      pid: 1234,
      kill: (senal?: string) => {
        kills.push(senal);
        return true;
      },
    });
    expect(llamadas).toHaveLength(1);
    expect(kills).toEqual(['SIGTERM']);

    modulo.matarArbol({
      exitCode: 0,
      pid: 1234,
      kill: (senal?: string) => {
        kills.push(senal);
        return true;
      },
    });
    modulo.matarArbol(null);
    expect(llamadas).toHaveLength(1);
    expect(kills).toEqual(['SIGTERM']);
  } finally {
    childProcess.spawnSync = spawnSyncOriginal;
    syncBuiltinESMExports();
    if (platformOriginal) Object.defineProperty(process, 'platform', platformOriginal);
  }
});

const CLI_LENTO = `const fs = require('node:fs');
fs.writeFileSync(process.env.FAKE_CLI_MARCADOR_INICIO, 'inicio');
setTimeout(() => {
  fs.writeFileSync(process.env.FAKE_CLI_MARCADOR_VIVO, 'vivo');
  process.exit(0);
}, 800);
setInterval(() => {}, 1000);
`;

async function probarSenal(senal: 'SIGINT' | 'SIGTERM', codigoEsperado: number): Promise<void> {
  const modulo = await cargarModulo();
  const base = carpetaTemporal(`senal-${senal}-`);
  const repo = path.join(base, 'repo');
  crearRepoConCli(repo, CLI_LENTO);
  const marcadorInicio = path.join(base, 'inicio.txt');
  const marcadorVivo = path.join(base, 'vivo.txt');
  const envInicio = process.env.FAKE_CLI_MARCADOR_INICIO;
  const envVivo = process.env.FAKE_CLI_MARCADOR_VIVO;
  process.env.FAKE_CLI_MARCADOR_INICIO = marcadorInicio;
  process.env.FAKE_CLI_MARCADOR_VIVO = marcadorVivo;
  const copia = path.join(repo, '.cliente-simulado');
  const exitOriginal = process.exit;
  const codigos: Array<number | undefined> = [];
  let promesa: Promise<number> | undefined;
  // Playwright también escucha estas señales y cierra su navegador al recibirlas:
  // sin apartarlo, falla la siguiente prueba que abra una página.
  const ajenos = process.rawListeners(senal) as NodeJS.SignalsListener[];
  for (const ajeno of ajenos) process.off(senal, ajeno);
  try {
    promesa = modulo.ejecutarCli([], repo);
    await esperarHasta(() => existsSync(marcadorInicio), 5000);
    process.exit = ((codigo?: number) => {
      codigos.push(codigo);
      return undefined as never;
    }) as typeof process.exit;
    process.emit(senal);
    expect(codigos).toEqual([codigoEsperado]);
    expect(existsSync(copia)).toBe(false);
    const codigo = await Promise.race([
      promesa,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('El Playwright simulado no terminó tras la señal')), 3000),
      ),
    ]);
    expect(typeof codigo).toBe('number');
    expect(existsSync(marcadorVivo)).toBe(false);
  } finally {
    process.exit = exitOriginal;
    if (envInicio === undefined) delete process.env.FAKE_CLI_MARCADOR_INICIO;
    else process.env.FAKE_CLI_MARCADOR_INICIO = envInicio;
    if (envVivo === undefined) delete process.env.FAKE_CLI_MARCADOR_VIVO;
    else process.env.FAKE_CLI_MARCADOR_VIVO = envVivo;
    if (promesa) {
      await Promise.race([
        promesa.catch(() => undefined),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
    }
    for (const ajeno of ajenos) process.on(senal, ajeno);
    if (existsSync(copia)) modulo.borrarCopia(repo);
  }
}

test('SIGINT mata al hijo, borra la copia y sale con 130', async () => {
  await probarSenal('SIGINT', 130);
});

test('SIGTERM mata al hijo, borra la copia y sale con 143', async () => {
  await probarSenal('SIGTERM', 143);
});

test('enlazarNodeModules enlaza un scope que es enlace como un solo enlace', async () => {
  const modulo = await cargarModulo();
  const base = carpetaTemporal('scope-enlace-');
  const modulos = path.join(base, 'origen', 'node_modules');
  const destino = path.join(base, 'destino', 'node_modules');
  const scopeReal = path.join(base, 'scope-real');
  escribir(path.join(scopeReal, 'pkg', 'index.js'), 'pkg\n');
  mkdirSync(modulos, { recursive: true });
  symlinkSync(scopeReal, path.join(modulos, '@scope'), 'junction');
  modulo.enlazarNodeModules(modulos, destino);
  expect(lstatSync(path.join(destino, '@scope')).isSymbolicLink()).toBe(true);
  expect(readFileSync(path.join(destino, '@scope', 'pkg', 'index.js'), 'utf8')).toBe(
    'pkg\n',
  );
});

test('variante textos valida borrador y vigencia con anclas y forma exacta', async () => {
  const modulo = await cargarModulo();
  const casos: Array<{ nombre: string; contenido: string; error: RegExp }> = [
    {
      nombre: 'borrador-sin-inicio',
      contenido:
        '---\nnota borrador: true\nversion: 1\nvigencia: 2026-12-20\n---\n\nTexto [[EJEMPLO: ok]].\n',
      error: /^No se encontró el campo borrador en src\/content\/legal\/terminos\/v1\.md$/,
    },
    {
      nombre: 'borrador-con-extra',
      contenido:
        '---\nborrador: true extra\nversion: 1\nvigencia: 2026-12-20\n---\n\nTexto [[EJEMPLO: ok]].\n',
      error: /^No se encontró el campo borrador en src\/content\/legal\/terminos\/v1\.md$/,
    },
    {
      nombre: 'borrador-mayusculas',
      contenido:
        '---\nborrador: TRUE\nversion: 1\nvigencia: 2026-12-20\n---\n\nTexto [[EJEMPLO: ok]].\n',
      error: /^No se encontró el campo borrador en src\/content\/legal\/terminos\/v1\.md$/,
    },
    {
      nombre: 'vigencia-sin-inicio',
      contenido:
        '---\nnota vigencia: 2026-12-20\nversion: 1\nborrador: true\n---\n\nTexto [[EJEMPLO: ok]].\n',
      error: /^No se encontró el campo vigencia en src\/content\/legal\/terminos\/v1\.md$/,
    },
    {
      nombre: 'vigencia-con-extra',
      contenido:
        '---\nvigencia: 2026-12-20 extra\nversion: 1\nborrador: true\n---\n\nTexto [[EJEMPLO: ok]].\n',
      error: /^No se encontró el campo vigencia en src\/content\/legal\/terminos\/v1\.md$/,
    },
    {
      nombre: 'vigencia-no-numerica',
      contenido:
        '---\nvigencia: abcd-12-20\nversion: 1\nborrador: true\n---\n\nTexto [[EJEMPLO: ok]].\n',
      error: /^No se encontró el campo vigencia en src\/content\/legal\/terminos\/v1\.md$/,
    },
    {
      nombre: 'vigencia-mes-no-numerico',
      contenido:
        '---\nvigencia: 2026-ab-20\nversion: 1\nborrador: true\n---\n\nTexto [[EJEMPLO: ok]].\n',
      error: /^No se encontró el campo vigencia en src\/content\/legal\/terminos\/v1\.md$/,
    },
    {
      nombre: 'vigencia-dia-no-numerico',
      contenido:
        '---\nvigencia: 2026-12-ab\nversion: 1\nborrador: true\n---\n\nTexto [[EJEMPLO: ok]].\n',
      error: /^No se encontró el campo vigencia en src\/content\/legal\/terminos\/v1\.md$/,
    },
  ];
  for (const caso of casos) {
    const raiz = carpetaTemporal(`textos-validacion-${caso.nombre}-`);
    escribir(
      path.join(raiz, 'src', 'content', 'legal', 'terminos', 'v1.md'),
      caso.contenido,
    );
    expect(() => modulo.aplicarVariante('textos', raiz), caso.nombre).toThrow(caso.error);
  }
});

test('sin-reembolso exige nombres v<n>.md exactos en reembolso y en términos', async () => {
  const modulo = await cargarModulo();
  const nombresInvalidos = ['xv1.md', 'v1.mdx', 'v1x.md', 'v1xmd'];
  for (const nombre of nombresInvalidos) {
    const raiz = carpetaTemporal(`reembolso-nombre-${nombre.replace(/\W/g, '-')}-`);
    escribir(
      path.join(raiz, 'src', 'content', 'legal', 'reembolso', nombre),
      '---\nversion: 1\n---\n\nTexto.\n',
    );
    escribir(
      path.join(raiz, 'src', 'content', 'legal', 'terminos', 'v1.md'),
      '---\nversion: 1\n---\n\n## 6. Retracto y reembolso\n\nTexto.\n',
    );
    expect(() => modulo.aplicarVariante('sin-reembolso', raiz), nombre).toThrow(
      /^No se encontró ningún archivo v<n>\.md en src\/content\/legal\/reembolso$/,
    );
  }
  for (const nombre of nombresInvalidos) {
    const raiz = carpetaTemporal(`terminos-nombre-${nombre.replace(/\W/g, '-')}-`);
    escribir(
      path.join(raiz, 'src', 'content', 'legal', 'reembolso', 'v1.md'),
      '---\nversion: 1\n---\n\nTexto.\n',
    );
    escribir(
      path.join(raiz, 'src', 'content', 'legal', 'terminos', nombre),
      '---\nversion: 1\n---\n\nSin sección.\n',
    );
    expect(() => modulo.aplicarVariante('sin-reembolso', raiz), nombre).toThrow(
      /^No se encontraron archivos v<n>\.md en src\/content\/legal\/terminos$/,
    );
  }
});

test('agregarVersionesTerminos acepta espacios múltiples en los campos exactos y los normaliza en v2 y v3', async () => {
  const modulo = await cargarModulo();
  const raiz = carpetaTemporal('terminos-espacios-');
  escribir(
    path.join(raiz, 'src', 'content', 'legal', 'terminos', 'v1.md'),
    '---\nversion:  1  \nvigencia:  2026-12-21  \nborrador:  false  \n---\n\nTexto.\n',
  );
  modulo.agregarVersionesTerminos(raiz);
  const terminos = path.join(raiz, 'src', 'content', 'legal', 'terminos');
  const v2 = readFileSync(path.join(terminos, 'v2.md'), 'utf8');
  expect(v2).toMatch(/^version: 2$/m);
  expect(v2).toMatch(/^vigencia: 2026-12-22$/m);
  const v3 = readFileSync(path.join(terminos, 'v3.md'), 'utf8');
  expect(v3).toMatch(/^version: 3$/m);
  expect(v3).toMatch(/^vigencia: 2099-01-01$/m);
  expect(v3).toMatch(/^borrador: true$/m);
});

test('variante textos reemplaza solo la vigencia válida y admite varios espacios', async () => {
  const modulo = await cargarModulo();
  const raiz = carpetaTemporal('textos-espacios-');
  const ruta = path.join(raiz, 'src', 'content', 'legal', 'terminos', 'v1.md');
  const invalidas = ['vigencia: abcd-12-20', 'vigencia: 2026-ab-20', 'vigencia: 2026-12-ab'];
  escribir(
    ruta,
    [
      '---',
      'version: 1',
      ...invalidas,
      'vigencia:  2026-12-20',
      'borrador:  true',
      '---',
      '',
      'Texto [[EJEMPLO: ok]].',
      '',
    ].join('\n'),
  );
  modulo.aplicarVariante('textos', raiz);
  expect(readFileSync(ruta, 'utf8').split('\n')).toEqual([
    '---',
    'version: 1',
    ...invalidas,
    'vigencia: 2026-12-21',
    'borrador: false',
    '---',
    '',
    'Texto ok.',
    '',
  ]);
});

test('agregarVersionesTerminos solo cambia los campos que empiezan la línea', async () => {
  const modulo = await cargarModulo();
  const raiz = carpetaTemporal('versiones-anclas-');
  const carpeta = path.join(raiz, 'src', 'content', 'legal', 'terminos');
  const notas = ['nota: version: 1', 'nota2: vigencia: 2026-12-21', 'nota3: borrador: false'];
  escribir(
    path.join(carpeta, 'v1.md'),
    ['---', ...notas, 'version: 1', 'vigencia: 2026-12-21', 'borrador: false', '---', '', 'Texto.', ''].join('\n'),
  );
  modulo.agregarVersionesTerminos(raiz);
  const cabecera = (archivo: string) =>
    readFileSync(path.join(carpeta, archivo), 'utf8').split('\n').slice(1, 7);
  expect(cabecera('v2.md')).toEqual([
    ...notas,
    'version: 2',
    'vigencia: 2026-12-22',
    'borrador: false',
  ]);
  expect(cabecera('v3.md')).toEqual([
    ...notas,
    'version: 3',
    'vigencia: 2099-01-01',
    'borrador: true',
  ]);
});
