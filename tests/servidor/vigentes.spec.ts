import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = path.join(raiz, 'scripts', 'vigentes.mjs');
const legalFixture = path.join(raiz, 'tests', 'servidor', 'fixtures', 'legal');
const formularioPrueba = path.join(raiz, 'tests', 'fixtures', 'formulario.json');

const CASILLAS_ESPERADAS = {
  terminos: 'Leí y acepto los Términos y condiciones',
  datos: 'Autorizo el tratamiento de mis datos según la Política de tratamiento de datos personales y privacidad',
  publicidad: 'Quiero recibir novedades y promociones por WhatsApp',
};

const SERVICIOS_ESPERADOS = {
  'servicio-principal': 'Servicio principal',
  'otro-servicio': 'Otro servicio',
  asesoria: 'Aún no sé, quiero asesoría',
};

const SERVICIOS_PRUEBA = {
  'servicio-principal': 'Servicio principal',
};

const CONTENIDO_V2 = [
  '---',
  'titulo: Términos de prueba',
  'documento: terminos',
  'version: 2',
  'vigencia: 2026-03-01',
  'borrador: false',
  '---',
  '',
  'Texto de prueba con tilde: acción.',
  '',
].join('\n');

const CAMPOS_VALIDOS: Record<string, string | undefined> = {
  titulo: 'Términos de prueba',
  documento: 'terminos',
  version: '1',
  vigencia: '2026-01-01',
  borrador: 'false',
};

interface DocumentoVigente {
  version: number;
  vigencia: string;
  borrador: boolean;
  huella: string;
}

interface SalidaVigentes {
  fecha: string;
  documentos: Record<string, DocumentoVigente>;
  casillas: Record<string, string>;
  servicios: Record<string, string>;
}

const temporales: string[] = [];

function temporal(): string {
  const base = path.join(raiz, 'test-results');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(path.join(base, 'vigentes-'));
  temporales.push(dir);
  return dir;
}

test.afterEach(() => {
  while (temporales.length > 0) {
    const dir = temporales.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function correr(argumentos: string[], cwd = raiz): { codigo: number; salida: string } {
  const resultado = spawnSync(process.execPath, [script, ...argumentos], {
    cwd,
    encoding: 'utf8',
  });
  return {
    codigo: resultado.status ?? -1,
    salida: `${resultado.stdout ?? ''}${resultado.stderr ?? ''}`,
  };
}

function contenidoConCampos(campos: Record<string, string | undefined>): string {
  const lineas = ['---'];
  for (const clave of ['titulo', 'documento', 'version', 'vigencia', 'borrador']) {
    const valor = campos[clave];
    if (valor !== undefined) lineas.push(`${clave}: ${valor}`);
  }
  lineas.push('---', '', 'Texto de prueba.');
  return `${lineas.join('\n')}\n`;
}

function escribirDocumento(
  origen: string,
  carpeta: string,
  archivo: string,
  contenido: string,
): void {
  mkdirSync(path.join(origen, carpeta), { recursive: true });
  writeFileSync(path.join(origen, carpeta, archivo), contenido, 'utf8');
  // Las pruebas de este archivo ejercitan una regla sobre un documento; los
  // documentos obligatorios que no nombran se siembran vigentes y válidos.
  for (const documento of ['terminos', 'datos-personales', 'cookies', 'aviso-privacidad']) {
    if (documento === carpeta) continue;
    const rutaStub = path.join(origen, documento, 'v1.md');
    if (existsSync(rutaStub)) continue;
    mkdirSync(path.join(origen, documento), { recursive: true });
    writeFileSync(
      rutaStub,
      contenidoConCampos({
        ...CAMPOS_VALIDOS,
        documento,
        vigencia: '2000-01-01',
      }),
      'utf8',
    );
  }
}

function leerSalida(ruta: string): SalidaVigentes {
  return JSON.parse(readFileSync(ruta, 'utf8')) as SalidaVigentes;
}

function crearEnlaceRoto(ruta: string, destinoInexistente: string): void {
  symlinkSync(destinoInexistente, ruta, 'junction');
}

function volverIlegible(ruta: string): () => void {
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
    chmodSync(ruta, 0o644);
  };
}

function afirmarError(
  resultado: { codigo: number; salida: string },
  salida: string,
  mensaje: string,
): void {
  expect(resultado.codigo).toBe(1);
  expect(resultado.salida).toBe(`${mensaje}\n`);
  expect(existsSync(salida)).toBe(false);
}

test('elige la versión de número mayor cuya vigencia ya llegó', () => {
  const dir = temporal();
  const febrero = path.join(dir, 'febrero.json');
  const marzo = path.join(dir, 'marzo.json');

  const r1 = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-02-28',
    '--formulario',
    formularioPrueba,
    '--salida',
    febrero,
  ]);
  expect(r1.codigo).toBe(0);
  const salidaFebrero = leerSalida(febrero);
  expect(salidaFebrero.fecha).toBe('2026-02-28');
  expect(salidaFebrero.documentos.terminos).toEqual({
    version: 1,
    vigencia: '2026-01-01',
    borrador: false,
    huella: expect.stringMatching(/^[0-9a-f]{64}$/),
  });
  expect(salidaFebrero.casillas).toEqual(CASILLAS_ESPERADAS);

  const r2 = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    marzo,
  ]);
  expect(r2.codigo).toBe(0);
  const salidaMarzo = leerSalida(marzo);
  expect(salidaMarzo.fecha).toBe('2026-03-01');
  expect(salidaMarzo.documentos.terminos).toEqual({
    version: 2,
    vigencia: '2026-03-01',
    borrador: false,
    huella: 'e67a0357819dc6beb775dfeaa2ef78ed91200d50e399d2bafe15a91f645fc5ef',
  });
});

test('elige el número de versión mayor aunque otra versión tenga vigencia más reciente', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  escribirDocumento(
    origen,
    'terminos',
    'v1.md',
    contenidoConCampos({ ...CAMPOS_VALIDOS, vigencia: '2026-06-01' }),
  );
  escribirDocumento(
    origen,
    'terminos',
    'v2.md',
    contenidoConCampos({ ...CAMPOS_VALIDOS, version: '2', vigencia: '2026-03-01' }),
  );
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-07-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo).toBe(0);
  expect(leerSalida(salida).documentos.terminos.version).toBe(2);
});

test('da la huella escrita a mano para v2.md con LF y con CRLF', () => {
  const dir = temporal();
  const salidaLf = path.join(dir, 'lf.json');
  const rLf = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salidaLf,
  ]);
  expect(rLf.codigo).toBe(0);
  expect(leerSalida(salidaLf).documentos.terminos.huella).toBe(
    'e67a0357819dc6beb775dfeaa2ef78ed91200d50e399d2bafe15a91f645fc5ef',
  );

  const origenCrlf = path.join(dir, 'legal-crlf');
  const contenidoCrlf = CONTENIDO_V2.replace(/\n/g, '\r\n');
  expect(Buffer.byteLength(contenidoCrlf, 'utf8')).toBeGreaterThan(
    Buffer.byteLength(CONTENIDO_V2, 'utf8'),
  );
  expect(createHash('sha256').update(contenidoCrlf, 'utf8').digest('hex')).toBe(
    'f92afcf78629c765e9999942b23d40c3130512eed5fa09d321101181a077211a',
  );
  escribirDocumento(origenCrlf, 'terminos', 'v2.md', contenidoCrlf);
  const salidaCrlf = path.join(dir, 'crlf.json');
  const rCrlf = correr([
    '--origen',
    origenCrlf,
    '--fecha',
    '2026-03-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salidaCrlf,
  ]);
  expect(rCrlf.codigo).toBe(0);
  expect(leerSalida(salidaCrlf).documentos.terminos.huella).toBe(
    'e67a0357819dc6beb775dfeaa2ef78ed91200d50e399d2bafe15a91f645fc5ef',
  );
});

test('con el origen de pruebas y la fecha 2026-12-20 da los cinco documentos en versión 1', () => {
  const dir = temporal();
  const salida = path.join(dir, 'pruebas.json');
  const resultado = correr([
    '--origen',
    'tests/fixtures/legal',
    '--fecha',
    '2026-12-20',
    '--formulario',
    'tests/fixtures/formulario.json',
    '--salida',
    salida,
  ]);
  expect(resultado.codigo).toBe(0);
  const datos = leerSalida(salida);
  expect(datos.fecha).toBe('2026-12-20');
  expect(Object.keys(datos.documentos).sort()).toEqual([
    'aviso-privacidad',
    'cookies',
    'datos-personales',
    'reembolso',
    'terminos',
  ]);
  for (const documento of Object.values(datos.documentos)) {
    expect(documento.version).toBe(1);
    expect(documento.vigencia).toBe('2026-12-20');
    expect(documento.borrador).toBe(true);
    expect(documento.huella).toMatch(/^[0-9a-f]{64}$/);
  }
  expect(datos.casillas).toEqual(CASILLAS_ESPERADAS);
  expect(datos.servicios).toEqual(SERVICIOS_ESPERADOS);
});

test('con el origen real y sin --fecha da la versión vigente hoy de cada documento, con su huella y el reembolso opcional', () => {
  const hoyEnBogota = () =>
    new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Bogota' }).format(new Date());
  const dir = temporal();
  const salida = path.join(dir, 'real.json');
  const antes = hoyEnBogota();
  const resultado = correr(['--salida', salida]);
  const despues = hoyEnBogota();
  expect(resultado.codigo).toBe(0);
  const datos = leerSalida(salida);
  // Dos valores solo si la medianoche cae en medio de la corrida.
  expect([antes, despues]).toContain(datos.fecha);

  const legalReal = path.join(raiz, 'src', 'content', 'legal');
  const carpetaReembolso = path.join(legalReal, 'reembolso');
  const tieneReembolso =
    existsSync(carpetaReembolso) &&
    readdirSync(carpetaReembolso).some((archivo) => /^v\d+\.md$/.test(archivo));
  const esperados = ['aviso-privacidad', 'cookies', 'datos-personales', 'terminos'];
  if (tieneReembolso) esperados.push('reembolso');
  expect(Object.keys(datos.documentos).sort()).toEqual(esperados.sort());

  for (const [documento, datosDocumento] of Object.entries(datos.documentos)) {
    const carpeta = path.join(legalReal, documento);
    const vigente = readdirSync(carpeta)
      .filter((archivo) => /^v\d+\.md$/.test(archivo))
      .map((archivo) => {
        const contenido = readFileSync(path.join(carpeta, archivo), 'utf8').replace(/\r\n/g, '\n');
        return {
          version: Number(archivo.slice(1, -3)),
          vigencia: /^vigencia:\s*(\d{4}-\d{2}-\d{2})\s*$/m.exec(contenido)?.[1] ?? '',
          huella: createHash('sha256').update(contenido, 'utf8').digest('hex'),
        };
      })
      .filter((version) => version.vigencia !== '' && version.vigencia <= datos.fecha)
      .sort((a, b) => b.version - a.version)[0];
    expect(vigente, `${documento} con versión vigente el ${datos.fecha}`).toBeDefined();
    expect(datosDocumento.version, `versión vigente de ${documento}`).toBe(vigente.version);
    expect(datosDocumento.vigencia, `vigencia de ${documento}`).toBe(vigente.vigencia);
    expect(datosDocumento.huella, `huella de ${documento} v${vigente.version}.md`).toBe(
      vigente.huella,
    );
  }

  const formularioReal = JSON.parse(
    readFileSync(path.join(raiz, 'src', 'lib', 'formulario.json'), 'utf8'),
  ) as Pick<SalidaVigentes, 'casillas' | 'servicios'>;
  const idsReales = Object.keys(formularioReal.servicios);
  expect(idsReales.length, 'servicios en src/lib/formulario.json').toBeGreaterThan(0);
  expect(datos.casillas).toEqual(formularioReal.casillas);
  expect(datos.servicios).toEqual(formularioReal.servicios);
  expect(Object.keys(datos.servicios)).toEqual(idsReales);
});

test('usa por defecto origen, casillas, fecha y salida relativos al directorio actual', () => {
  const dir = temporal();
  escribirDocumento(
    path.join(dir, 'src', 'content', 'legal'),
    'terminos',
    'v1.md',
    contenidoConCampos({
      ...CAMPOS_VALIDOS,
      vigencia: '2000-01-01',
    }),
  );
  mkdirSync(path.join(dir, 'src', 'lib'), { recursive: true });
  writeFileSync(
    path.join(dir, 'src', 'lib', 'formulario.json'),
    JSON.stringify({ casillas: CASILLAS_ESPERADAS, servicios: SERVICIOS_ESPERADOS }),
    'utf8',
  );

  const resultado = correr([], dir);
  expect(resultado.codigo).toBe(0);
  const salida = path.join(dir, 'servidor', 'privado', 'vigentes.json');
  expect(existsSync(salida)).toBe(true);
  const datos = leerSalida(salida);
  expect(datos.fecha).toMatch(/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/);
  expect(datos.documentos.terminos.version).toBe(1);
  expect(datos.documentos.terminos.vigencia).toBe('2000-01-01');
  expect(datos.documentos.terminos.huella).toMatch(/^[0-9a-f]{64}$/);
  expect(datos.casillas).toEqual(CASILLAS_ESPERADAS);
  expect(datos.servicios).toEqual(SERVICIOS_ESPERADOS);
});

test('falla si un documento no tiene versión vigente en la fecha', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  escribirDocumento(
    origen,
    'terminos',
    'v2.md',
    contenidoConCampos({ ...CAMPOS_VALIDOS, version: '2', vigencia: '2026-03-01' }),
  );
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-02-28',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  afirmarError(
    resultado,
    salida,
    `El documento terminos no tiene versión vigente el 2026-02-28: ${path.join(origen, 'terminos', 'v2.md')}`,
  );
});

test('falla si documento no es igual al nombre de su carpeta', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  escribirDocumento(
    origen,
    'terminos',
    'v1.md',
    contenidoConCampos({ ...CAMPOS_VALIDOS, documento: 'cookies' }),
  );
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-01-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  afirmarError(
    resultado,
    salida,
    `El campo documento de ${path.join(origen, 'terminos', 'v1.md')} es "cookies" y no coincide con la carpeta "terminos"`,
  );
});

test('falla si version no es igual al número del nombre del archivo', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  escribirDocumento(
    origen,
    'terminos',
    'v1.md',
    contenidoConCampos({ ...CAMPOS_VALIDOS, version: '2' }),
  );
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-01-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  afirmarError(
    resultado,
    salida,
    `La versión 2 de ${path.join(origen, 'terminos', 'v1.md')} no coincide con el número del archivo v1.md`,
  );
});

test('falla si version no es un número entero', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  escribirDocumento(
    origen,
    'terminos',
    'v1.md',
    contenidoConCampos({ ...CAMPOS_VALIDOS, version: 'uno' }),
  );
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-01-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  afirmarError(
    resultado,
    salida,
    `La versión de ${path.join(origen, 'terminos', 'v1.md')} no es un número entero`,
  );
});

test('falla si hay dos archivos con el mismo número', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  escribirDocumento(origen, 'terminos', 'v1.md', contenidoConCampos(CAMPOS_VALIDOS));
  escribirDocumento(origen, 'terminos', 'v01.md', contenidoConCampos(CAMPOS_VALIDOS));
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-01-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  afirmarError(
    resultado,
    salida,
    `Hay dos archivos con el número 1 en terminos: v01.md y v1.md (${path.join(origen, 'terminos', 'v1.md')})`,
  );
});

for (const campo of ['titulo', 'documento', 'version', 'vigencia', 'borrador']) {
  test(`falla si falta ${campo} en el front matter`, () => {
    const dir = temporal();
    const origen = path.join(dir, 'legal');
    const campos = { ...CAMPOS_VALIDOS };
    delete campos[campo];
    escribirDocumento(origen, 'terminos', 'v1.md', contenidoConCampos(campos));
    const salida = path.join(dir, 'salida.json');
    const resultado = correr([
      '--origen',
      origen,
      '--fecha',
      '2026-01-01',
      '--formulario',
      formularioPrueba,
      '--salida',
      salida,
    ]);
    afirmarError(
      resultado,
      salida,
      `Falta el campo ${campo} en el archivo ${path.join(origen, 'terminos', 'v1.md')}`,
    );
  });
}

for (const vigencia of ['2026-02-30', '2026-13-01', '19-12-2026', '2026-1-1']) {
  test(`falla si vigencia no es una fecha AAAA-MM-DD existente: ${vigencia}`, () => {
    const dir = temporal();
    const origen = path.join(dir, 'legal');
    escribirDocumento(
      origen,
      'terminos',
      'v1.md',
      contenidoConCampos({ ...CAMPOS_VALIDOS, vigencia }),
    );
    const salida = path.join(dir, 'salida.json');
    const resultado = correr([
      '--origen',
      origen,
      '--fecha',
      '2026-01-01',
      '--formulario',
      formularioPrueba,
      '--salida',
      salida,
    ]);
    afirmarError(
      resultado,
      salida,
      `La vigencia "${vigencia}" de ${path.join(origen, 'terminos', 'v1.md')} no es una fecha AAAA-MM-DD válida`,
    );
  });
}

for (const fecha of ['2026-13-01', '2026-02-30', '19-12-2026', '2026-1-1']) {
  test(`falla con --fecha inválida: ${fecha}`, () => {
    const dir = temporal();
    const salida = path.join(dir, 'salida.json');
    const resultado = correr([
      '--origen',
      legalFixture,
      '--fecha',
      fecha,
      '--formulario',
      formularioPrueba,
      '--salida',
      salida,
    ]);
    afirmarError(
      resultado,
      salida,
      `La opción --fecha no es una fecha AAAA-MM-DD válida: ${fecha}`,
    );
  });
}

const CASILLAS_INVALIDAS: Array<[string, unknown, string]> = [
  [
    'sin datos',
    {
      casillas: { terminos: CASILLAS_ESPERADAS.terminos, publicidad: CASILLAS_ESPERADAS.publicidad },
      servicios: SERVICIOS_PRUEBA,
    },
    'En {ruta}, casillas debe tener exactamente las claves terminos, datos y publicidad',
  ],
  [
    'con clave de más',
    { casillas: { ...CASILLAS_ESPERADAS, extra: 'texto' }, servicios: SERVICIOS_PRUEBA },
    'En {ruta}, casillas debe tener exactamente las claves terminos, datos y publicidad',
  ],
  [
    'con publicidad vacía',
    { casillas: { ...CASILLAS_ESPERADAS, publicidad: '' }, servicios: SERVICIOS_PRUEBA },
    'En {ruta}, casillas debe tener un texto no vacío en publicidad',
  ],
  [
    'con publicidad solo espacios',
    { casillas: { ...CASILLAS_ESPERADAS, publicidad: '   ' }, servicios: SERVICIOS_PRUEBA },
    'En {ruta}, casillas debe tener un texto no vacío en publicidad',
  ],
  [
    'con terminos no texto',
    { casillas: { ...CASILLAS_ESPERADAS, terminos: 3 }, servicios: SERVICIOS_PRUEBA },
    'En {ruta}, casillas debe tener un texto no vacío en terminos',
  ],
  [
    'con arreglo',
    {
      casillas: [CASILLAS_ESPERADAS.terminos, CASILLAS_ESPERADAS.datos],
      servicios: SERVICIOS_PRUEBA,
    },
    'En {ruta}, casillas debe ser un objeto JSON',
  ],
];

for (const [descripcion, contenido, mensaje] of CASILLAS_INVALIDAS) {
  test(`falla si el archivo de casillas está ${descripcion}`, () => {
    const dir = temporal();
    const archivoCasillas = path.join(dir, 'casillas-malas.json');
    writeFileSync(archivoCasillas, JSON.stringify(contenido), 'utf8');
    const salida = path.join(dir, 'salida.json');
    const resultado = correr([
      '--origen',
      legalFixture,
      '--fecha',
      '2026-03-01',
      '--formulario',
      archivoCasillas,
      '--salida',
      salida,
    ]);
    afirmarError(resultado, salida, mensaje.replace('{ruta}', archivoCasillas));
  });
}

test('falla si el archivo de casillas no es JSON válido', () => {
  const dir = temporal();
  const archivoCasillas = path.join(dir, 'casillas-malas.json');
  writeFileSync(archivoCasillas, '{terminos: roto', 'utf8');
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--formulario',
    archivoCasillas,
    '--salida',
    salida,
  ]);
  afirmarError(
    resultado,
    salida,
    `El archivo del formulario ${archivoCasillas} no es JSON válido`,
  );
});

test('en un error no sobrescribe una salida que ya existía', () => {
  const dir = temporal();
  const salida = path.join(dir, 'salida.json');
  writeFileSync(salida, 'contenido previo', 'utf8');
  const resultado = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2025-12-31',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo).toBe(1);
  expect(resultado.salida).toBe(
    `El documento terminos no tiene versión vigente el 2025-12-31: ${path.join(legalFixture, 'terminos', 'v1.md')}, ${path.join(legalFixture, 'terminos', 'v2.md')}\n`,
  );
  expect(readFileSync(salida, 'utf8')).toBe('contenido previo');
});

test('falla si una opción no tiene valor al final', () => {
  const dir = temporal();
  const salidaImplicita = path.join(dir, 'servidor', 'privado', 'vigentes.json');
  const resultado = correr(
    ['--origen', legalFixture, '--fecha', '2026-03-01', '--formulario', formularioPrueba, '--salida'],
    dir,
  );
  afirmarError(resultado, salidaImplicita, 'Falta el valor de --salida');

  const dir2 = temporal();
  const salida = path.join(dir2, 'salida.json');
  const resultado2 = correr([
    '--origen',
    legalFixture,
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
    '--fecha',
  ]);
  afirmarError(resultado2, salida, 'Falta el valor de --fecha');
});

test('falla con un argumento no reconocido', () => {
  const dir = temporal();
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
    '--desconocido',
  ]);
  afirmarError(resultado, salida, 'Argumento no reconocido: --desconocido');
});

test('tolera líneas en blanco dentro del front matter', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  const contenido = [
    '---',
    'titulo: Términos de prueba',
    '',
    'documento: terminos',
    'version: 1',
    '',
    'vigencia: 2026-01-01',
    'borrador: false',
    '---',
    '',
    'Texto de prueba.',
    '',
  ].join('\n');
  escribirDocumento(origen, 'terminos', 'v1.md', contenido);
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-01-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo).toBe(0);
  expect(leerSalida(salida).documentos.terminos.version).toBe(1);
});

test('falla si no se puede leer el archivo de casillas', () => {
  const dir = temporal();
  const casillasDirectorio = path.join(dir, 'casillas-directorio');
  mkdirSync(casillasDirectorio);
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--formulario',
    casillasDirectorio,
    '--salida',
    salida,
  ]);
  afirmarError(
    resultado,
    salida,
    `No se pudo leer el archivo del formulario ${casillasDirectorio}`,
  );
});

test('falla si no se puede leer la carpeta de origen', () => {
  const dir = temporal();
  const origen = path.join(dir, 'no-existe');
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-03-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  afirmarError(
    resultado,
    salida,
    `No se pudo leer la carpeta de documentos legales ${origen}`,
  );
});

test('ignora una entrada del origen cuyo stat falla', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  escribirDocumento(origen, 'terminos', 'v1.md', contenidoConCampos(CAMPOS_VALIDOS));
  crearEnlaceRoto(path.join(origen, 'averia'), path.join(dir, 'no-existe'));
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-01-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo).toBe(0);
  expect(leerSalida(salida).documentos.terminos.version).toBe(1);
});

test('ignora un archivo de versión cuyo stat falla', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  escribirDocumento(
    origen,
    'terminos',
    'v2.md',
    contenidoConCampos({ ...CAMPOS_VALIDOS, version: '2' }),
  );
  crearEnlaceRoto(path.join(origen, 'terminos', 'v1.md'), path.join(dir, 'no-existe'));
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-01-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo).toBe(0);
  expect(leerSalida(salida).documentos.terminos.version).toBe(2);
});

test('ignora una carpeta llamada v1.md', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  escribirDocumento(
    origen,
    'terminos',
    'v2.md',
    contenidoConCampos({ ...CAMPOS_VALIDOS, version: '2' }),
  );
  mkdirSync(path.join(origen, 'terminos', 'v1.md'), { recursive: true });
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-01-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo).toBe(0);
  expect(leerSalida(salida).documentos.terminos.version).toBe(2);
});

test('falla si no se puede leer un archivo de versión', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  const archivo = path.join(origen, 'terminos', 'v1.md');
  escribirDocumento(origen, 'terminos', 'v1.md', contenidoConCampos(CAMPOS_VALIDOS));
  const salida = path.join(dir, 'salida.json');
  const restaurar = volverIlegible(archivo);
  try {
    const resultado = correr([
      '--origen',
      origen,
      '--fecha',
      '2026-01-01',
      '--formulario',
      formularioPrueba,
      '--salida',
      salida,
    ]);
    afirmarError(resultado, salida, `No se pudo leer el archivo ${archivo}`);
  } finally {
    restaurar();
  }
});

test('falla si un archivo no tiene front matter válido', () => {
  const casos = [
    'Texto sin front matter.\n',
    '---\ntitulo: Términos de prueba\ndocumento: terminos\nversion: 1\nvigencia: 2026-01-01\nborrador: false\n',
    'Prefacio\n---\ntitulo: Términos de prueba\ndocumento: terminos\nversion: 1\nvigencia: 2026-01-01\nborrador: false\n---\n',
    '---\ntitulo Términos de prueba\ndocumento: terminos\nversion: 1\nvigencia: 2026-01-01\nborrador: false\n---\n',
  ];
  for (const contenido of casos) {
    const dir = temporal();
    const origen = path.join(dir, 'legal');
    const archivo = path.join(origen, 'terminos', 'v1.md');
    escribirDocumento(origen, 'terminos', 'v1.md', contenido);
    const salida = path.join(dir, 'salida.json');
    const resultado = correr([
      '--origen',
      origen,
      '--fecha',
      '2026-01-01',
      '--formulario',
      formularioPrueba,
      '--salida',
      salida,
    ]);
    expect(resultado.codigo).toBe(1);
    expect(resultado.salida).toBe(
      `El archivo ${archivo} no tiene un front matter válido\n`,
    );
    expect(existsSync(salida)).toBe(false);
  }
});

test('falla si un campo del front matter está vacío', () => {
  for (const campo of ['titulo', 'documento', 'version', 'vigencia', 'borrador']) {
    const dir = temporal();
    const origen = path.join(dir, 'legal');
    const archivo = path.join(origen, 'terminos', 'v1.md');
    escribirDocumento(
      origen,
      'terminos',
      'v1.md',
      contenidoConCampos({ ...CAMPOS_VALIDOS, [campo]: '' }),
    );
    const salida = path.join(dir, 'salida.json');
    const resultado = correr([
      '--origen',
      origen,
      '--fecha',
      '2026-01-01',
      '--formulario',
      formularioPrueba,
      '--salida',
      salida,
    ]);
    afirmarError(resultado, salida, `Falta el campo ${campo} en el archivo ${archivo}`);
  }
});

test('falla si version no es un entero aunque Number la acepte', () => {
  for (const version of ['+1', '1.0']) {
    const dir = temporal();
    const origen = path.join(dir, 'legal');
    const archivo = path.join(origen, 'terminos', 'v1.md');
    escribirDocumento(
      origen,
      'terminos',
      'v1.md',
      contenidoConCampos({ ...CAMPOS_VALIDOS, version }),
    );
    const salida = path.join(dir, 'salida.json');
    const resultado = correr([
      '--origen',
      origen,
      '--fecha',
      '2026-01-01',
      '--formulario',
      formularioPrueba,
      '--salida',
      salida,
    ]);
    afirmarError(resultado, salida, `La versión de ${archivo} no es un número entero`);
  }
});

test('falla si borrador no es true ni false', () => {
  for (const borrador of ['tal vez', 'TRUE', '0']) {
    const dir = temporal();
    const origen = path.join(dir, 'legal');
    const archivo = path.join(origen, 'terminos', 'v1.md');
    escribirDocumento(
      origen,
      'terminos',
      'v1.md',
      contenidoConCampos({ ...CAMPOS_VALIDOS, borrador }),
    );
    const salida = path.join(dir, 'salida.json');
    const resultado = correr([
      '--origen',
      origen,
      '--fecha',
      '2026-01-01',
      '--formulario',
      formularioPrueba,
      '--salida',
      salida,
    ]);
    afirmarError(
      resultado,
      salida,
      `El campo borrador de ${archivo} debe ser true o false`,
    );
  }
});

test('falla si no se puede escribir el archivo de salida', () => {
  const dir = temporal();
  const bloqueo = path.join(dir, 'bloqueo');
  writeFileSync(bloqueo, 'archivo que impide crear la carpeta', 'utf8');
  const salida = path.join(bloqueo, 'salida.json');
  const resultado = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  afirmarError(resultado, salida, `No se pudo escribir el archivo de salida ${salida}`);
});

test('ignora archivos sueltos en el origen y archivos que no son versiones', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  escribirDocumento(origen, 'terminos', 'v1.md', contenidoConCampos(CAMPOS_VALIDOS));
  mkdirSync(origen, { recursive: true });
  writeFileSync(path.join(origen, 'suelto.txt'), 'no es un documento', 'utf8');
  writeFileSync(path.join(origen, 'terminos', 'notas.md'), 'no es una versión', 'utf8');
  writeFileSync(path.join(origen, 'terminos', 'v1.txt'), 'no es una versión', 'utf8');
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    origen,
    '--fecha',
    '2026-01-01',
    '--formulario',
    formularioPrueba,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo).toBe(0);
  expect(leerSalida(salida).documentos.terminos.version).toBe(1);
});

test('acepta textos de casilla de 300 caracteres justos, también con emojis', () => {
  const dir = temporal();
  const archivoCasillas = path.join(dir, 'casillas-300.json');
  const casillasLimite = {
    terminos: 'a'.repeat(300),
    datos: 'é'.repeat(300),
    publicidad: '😀'.repeat(300),
  };
  writeFileSync(
    archivoCasillas,
    JSON.stringify({ casillas: casillasLimite, servicios: SERVICIOS_ESPERADOS }),
    'utf8',
  );
  const salida = path.join(dir, 'salida.json');
  const resultado = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--formulario',
    archivoCasillas,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo).toBe(0);
  expect(leerSalida(salida).casillas).toEqual(casillasLimite);
  expect(leerSalida(salida).servicios).toEqual(SERVICIOS_ESPERADOS);
});

test('rechaza una casilla que pasa de 300 caracteres y nombra la casilla y el tope', () => {
  for (const clave of ['terminos', 'datos', 'publicidad']) {
    const dir = temporal();
    const archivoCasillas = path.join(dir, 'casillas-301.json');
    const casillasExcedidas = {
      ...CASILLAS_ESPERADAS,
      [clave]: 'x'.repeat(301),
    };
    writeFileSync(
      archivoCasillas,
      JSON.stringify({ casillas: casillasExcedidas, servicios: SERVICIOS_ESPERADOS }),
      'utf8',
    );
    const salida = path.join(dir, 'salida.json');
    const resultado = correr([
      '--origen',
      legalFixture,
      '--fecha',
      '2026-03-01',
      '--formulario',
      archivoCasillas,
      '--salida',
      salida,
    ]);
    afirmarError(
      resultado,
      salida,
      `El texto de la casilla ${clave} no puede pasar de 300 caracteres`,
    );
  }
});
