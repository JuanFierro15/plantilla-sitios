import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const script = path.join(raiz, 'scripts', 'vigentes.mjs');
const formularioPrueba = path.join(raiz, 'tests', 'fixtures', 'formulario.json');
const formularioReal = path.join(raiz, 'src', 'lib', 'formulario.json');
const casillasJson = path.join(raiz, 'src', 'lib', 'casillas.json');
const legalFixture = path.join(raiz, 'tests', 'servidor', 'fixtures', 'legal');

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

const temporales: string[] = [];

function temporal(): string {
  const base = path.join(raiz, 'test-results');
  mkdirSync(base, { recursive: true });
  const dir = mkdtempSync(path.join(base, 'vigentes-formulario-'));
  temporales.push(dir);
  return dir;
}

test.afterEach(() => {
  while (temporales.length > 0) {
    const dir = temporales.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

function correr(argumentos: string[], cwd = raiz): {
  codigo: number;
  stdout: string;
  stderr: string;
} {
  const resultado = spawnSync(process.execPath, [script, ...argumentos], {
    cwd,
    encoding: 'utf8',
  });
  return {
    codigo: resultado.status ?? -1,
    stdout: resultado.stdout ?? '',
    stderr: resultado.stderr ?? '',
  };
}

function base(): { casillas: Record<string, string>; servicios: Record<string, unknown> } {
  return {
    casillas: { ...CASILLAS_ESPERADAS },
    servicios: { ...SERVICIOS_ESPERADOS },
  };
}

function afirmarErrorFormulario(
  contenido: string | null,
  mensaje: string,
  preparar?: (ruta: string, dir: string) => void,
): void {
  const dir = temporal();
  const ruta = path.join(dir, 'formulario.json');
  if (preparar) {
    preparar(ruta, dir);
  } else if (contenido !== null) {
    writeFileSync(ruta, contenido, 'utf8');
  }
  const salida = path.join(dir, 'salida.json');
  writeFileSync(salida, 'contenido previo', 'utf8');
  const resultado = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--formulario',
    ruta,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo).toBe(1);
  expect(resultado.stdout).toBe('');
  expect(resultado.stderr).toBe(`${mensaje.replaceAll('{ruta}', ruta)}\n`);
  expect(readFileSync(salida, 'utf8')).toBe('contenido previo');
}

test('C11. El formulario.json de prueba tiene el contenido pedido, casillas.json no existe y la salida lleva casillas y servicios en orden', () => {
  expect(existsSync(casillasJson)).toBe(false);
  const texto = readFileSync(formularioPrueba, 'utf8').replace(/\r\n/g, '\n');
  const contenidoEsperado = `${JSON.stringify(
    {
      casillas: CASILLAS_ESPERADAS,
      servicios: SERVICIOS_ESPERADOS,
    },
    null,
    2,
  )}\n`;
  expect(texto).toBe(contenidoEsperado);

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
  ]);
  expect(resultado.codigo, resultado.stderr).toBe(0);
  expect(resultado.stderr).toBe('');
  const datos = JSON.parse(readFileSync(salida, 'utf8')) as {
    casillas: Record<string, string>;
    servicios: Record<string, string>;
  };
  expect(datos.casillas).toEqual(CASILLAS_ESPERADAS);
  expect(datos.servicios).toEqual(SERVICIOS_ESPERADOS);
  expect(Object.keys(datos.servicios)).toEqual([
    'servicio-principal',
    'otro-servicio',
    'asesoria',
  ]);
  const crudo = readFileSync(salida, 'utf8');
  expect(crudo.indexOf('"casillas"')).toBeLessThan(crudo.indexOf('"servicios"'));

  const dirOpcion = temporal();
  const salidaOpcion = path.join(dirOpcion, 'salida.json');
  writeFileSync(salidaOpcion, 'contenido previo', 'utf8');
  const opcion = correr([
    '--casillas',
    formularioPrueba,
    '--salida',
    salidaOpcion,
  ]);
  expect(opcion.codigo).toBe(1);
  expect(opcion.stdout).toBe('');
  expect(opcion.stderr).toBe('Argumento no reconocido: --casillas\n');
  expect(readFileSync(salidaOpcion, 'utf8')).toBe('contenido previo');
});

test('C11. Sin --formulario usa src/lib/formulario.json y la salida lleva sus casillas y servicios en su orden', () => {
  const real = JSON.parse(readFileSync(formularioReal, 'utf8')) as {
    casillas: Record<string, string>;
    servicios: Record<string, string>;
  };
  const idsReales = Object.keys(real.servicios);
  expect(idsReales.length, 'servicios en src/lib/formulario.json').toBeGreaterThan(0);

  const salida = path.join(temporal(), 'salida.json');
  const resultado = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--salida',
    salida,
  ]);
  expect(resultado.codigo, resultado.stderr).toBe(0);
  expect(resultado.stderr).toBe('');
  const datos = JSON.parse(readFileSync(salida, 'utf8')) as typeof real;
  expect(datos.casillas).toEqual(real.casillas);
  expect(datos.servicios).toEqual(real.servicios);
  expect(Object.keys(datos.servicios)).toEqual(idsReales);
});

test('C12. Rechaza archivos de formulario con forma raíz inválida y no toca la salida', () => {
  afirmarErrorFormulario(null, 'No se pudo leer el archivo del formulario {ruta}');
  afirmarErrorFormulario('{ roto', 'El archivo del formulario {ruta} no es JSON válido');
  for (const raiz of ['[]', 'null', '1', '"x"']) {
    afirmarErrorFormulario(
      raiz,
      'El archivo del formulario {ruta} debe ser un objeto JSON',
    );
  }
  afirmarErrorFormulario(
    JSON.stringify({ servicios: SERVICIOS_ESPERADOS }),
    'El archivo del formulario {ruta} debe tener exactamente las claves casillas y servicios',
  );
  afirmarErrorFormulario(
    JSON.stringify({ casillas: CASILLAS_ESPERADAS }),
    'En {ruta}, servicios debe ser un objeto JSON con al menos una opción',
  );
  afirmarErrorFormulario(
    JSON.stringify({ casillas: [] }),
    'En {ruta}, servicios debe ser un objeto JSON con al menos una opción',
  );
  afirmarErrorFormulario(
    JSON.stringify({ ...base(), extra: 'texto' }),
    'El archivo del formulario {ruta} debe tener exactamente las claves casillas y servicios',
  );
});

test('C12. Rechaza casillas mal formadas, vacías o de más de 300 caracteres', () => {
  for (const casillas of [[], null]) {
    afirmarErrorFormulario(
      JSON.stringify({ casillas, servicios: SERVICIOS_ESPERADOS }),
      'En {ruta}, casillas debe ser un objeto JSON',
    );
  }
  afirmarErrorFormulario(
    JSON.stringify({
      casillas: { terminos: CASILLAS_ESPERADAS.terminos, publicidad: CASILLAS_ESPERADAS.publicidad },
      servicios: SERVICIOS_ESPERADOS,
    }),
    'En {ruta}, casillas debe tener exactamente las claves terminos, datos y publicidad',
  );
  afirmarErrorFormulario(
    JSON.stringify({
      casillas: { ...CASILLAS_ESPERADAS, extra: 'texto' },
      servicios: SERVICIOS_ESPERADOS,
    }),
    'En {ruta}, casillas debe tener exactamente las claves terminos, datos y publicidad',
  );
  afirmarErrorFormulario(
    JSON.stringify({
      casillas: {
        terminos: CASILLAS_ESPERADAS.terminos,
        publicidad: CASILLAS_ESPERADAS.publicidad,
        otra: 'texto',
      },
      servicios: SERVICIOS_ESPERADOS,
    }),
    'En {ruta}, casillas debe tener exactamente las claves terminos, datos y publicidad',
  );
  for (const clave of ['terminos', 'datos', 'publicidad']) {
    for (const valor of ['', '   ', 3]) {
      const formulario = base();
      formulario.casillas[clave] = valor as unknown as string;
      afirmarErrorFormulario(
        JSON.stringify(formulario),
        `En {ruta}, casillas debe tener un texto no vacío en ${clave}`,
      );
    }
    const formulario = base();
    formulario.casillas[clave] = '😀'.repeat(301);
    afirmarErrorFormulario(
      JSON.stringify(formulario),
      `El texto de la casilla ${clave} no puede pasar de 300 caracteres`,
    );
  }

  const dir = temporal();
  const archivo = path.join(dir, 'formulario.json');
  const salida = path.join(dir, 'salida.json');
  const formularioLimite = {
    casillas: {
      terminos: 'é'.repeat(300),
      datos: '😀'.repeat(300),
      publicidad: 'x'.repeat(300),
    },
    servicios: SERVICIOS_ESPERADOS,
  };
  writeFileSync(archivo, JSON.stringify(formularioLimite), 'utf8');
  const resultado = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--formulario',
    archivo,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo, resultado.stderr).toBe(0);
  expect(JSON.parse(readFileSync(salida, 'utf8')).casillas).toEqual(formularioLimite.casillas);
});

test('C12. Rechaza servicios que no son un objeto con al menos una opción', () => {
  for (const servicios of [{}, [], ['a'], null, 'a']) {
    afirmarErrorFormulario(
      JSON.stringify({ casillas: CASILLAS_ESPERADAS, servicios }),
      'En {ruta}, servicios debe ser un objeto JSON con al menos una opción',
    );
  }
});

function serviciosConPosicion(
  posicion: number,
  id: string,
  etiqueta: unknown,
): Record<string, unknown> {
  const entradas: Array<[string, unknown]> = [
    ['uno', 'Uno'],
    ['dos', 'Dos'],
    ['tres', 'Tres'],
  ];
  entradas[posicion] = [id, etiqueta];
  const resultado: Record<string, unknown> = {};
  for (const [clave, valor] of entradas) {
    resultado[clave] = valor;
  }
  return resultado;
}

test('C12. Rechaza ids de servicio inválidos o reservados en la primera, segunda y última entrada', () => {
  const invalidos = [
    'Faro',
    '1corte',
    '-corte',
    'corte-',
    'corte--fino',
    'corte_fino',
    'corté',
    ' corte',
    'a'.repeat(31),
    'corte\n',
    'corte\u2028',
  ];
  const mensajeInvalido =
    'En {ruta}, el id de servicio "{id}" no es válido: usa minúsculas sin tilde, dígitos y guiones, empieza por letra y mide como máximo 30 caracteres';
  for (const id of invalidos) {
    for (const posicion of [0, 1, 2]) {
      const formulario = {
        casillas: CASILLAS_ESPERADAS,
        servicios: serviciosConPosicion(posicion, id, 'Etiqueta'),
      };
      afirmarErrorFormulario(
        JSON.stringify(formulario),
        mensajeInvalido.replace('{id}', id),
      );
    }
  }
  for (const id of ['pqr', 'datos-personales']) {
    for (const posicion of [0, 1, 2]) {
      const formulario = {
        casillas: CASILLAS_ESPERADAS,
        servicios: serviciosConPosicion(posicion, id, 'Etiqueta'),
      };
      afirmarErrorFormulario(
        JSON.stringify(formulario),
        `En {ruta}, el id de servicio "${id}" está reservado`,
      );
    }
  }
});

test('C12. Rechaza etiquetas de servicio inválidas en la primera, segunda y última entrada', () => {
  const invalidas: unknown[] = [
    '',
    ' Corte',
    'Corte ',
    '\u00a0Corte',
    '\u180eCorte',
    'Corte\u180e',
    '\u180e Corte',
    'Cor\nte',
    'Cor\tte',
    'Cor\u0000te',
    'Cor\u001fte',
    'Cor\u007fte',
    'Cor\u0080te',
    'Cor\u0085te',
    'Cor\u009fte',
    'Cor\u2028te',
    'Cor\u2029te',
    'a'.repeat(101),
    '😀'.repeat(101),
    String.fromCharCode(0xd800),
    42,
  ];
  const mensaje =
    'En {ruta}, la etiqueta del servicio objetivo no es válida: debe ser un texto de 1 a 100 caracteres, sin saltos de línea ni caracteres de control y sin espacios al inicio ni al final';
  for (const etiqueta of invalidas) {
    for (const posicion of [0, 1, 2]) {
      const formulario = {
        casillas: CASILLAS_ESPERADAS,
        servicios: serviciosConPosicion(posicion, 'objetivo', etiqueta),
      };
      afirmarErrorFormulario(JSON.stringify(formulario), mensaje);
    }
  }
});

test('C12. Acepta ids de 30 caracteres, etiquetas de 100 multibyte, &, <, comillas y conserva el orden', () => {
  const dir = temporal();
  const archivo = path.join(dir, 'formulario.json');
  const salida = path.join(dir, 'salida.json');
  const id30 = `a${'1'.repeat(29)}`;
  const etiqueta100 = `${'á'.repeat(99)}z`;
  const etiquetaEmojis = '😀'.repeat(100);
  const etiquetaEspecial = 'Áreas & <servicios> "especiales" \'con comillas\' y tildes';
  const servicios = {
    [id30]: etiqueta100,
    zeta: etiquetaEspecial,
    alfa: 'Alfa',
    beta: 'Beta',
    emojis: etiquetaEmojis,
  };
  writeFileSync(
    archivo,
    JSON.stringify({ casillas: CASILLAS_ESPERADAS, servicios }),
    'utf8',
  );
  const resultado = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--formulario',
    archivo,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo, resultado.stderr).toBe(0);
  expect(resultado.stderr).toBe('');
  const datos = JSON.parse(readFileSync(salida, 'utf8')) as {
    servicios: Record<string, string>;
  };
  expect(datos.servicios).toEqual(servicios);
  expect(Object.keys(datos.servicios)).toEqual([id30, 'zeta', 'alfa', 'beta', 'emojis']);
  expect([...etiqueta100].length).toBe(100);
  expect([...etiquetaEmojis].length).toBe(100);
  expect(etiquetaEmojis.length).toBe(200);
});

test('C12. Acepta ids con dígitos y etiquetas de 100 emojis en la segunda y la última entrada', () => {
  const dir = temporal();
  const archivo = path.join(dir, 'formulario.json');
  const salida = path.join(dir, 'salida.json');
  const etiquetaEmojis = '😀'.repeat(100);
  const servicios = {
    alfa: 'Alfa',
    corte2: etiquetaEmojis,
    omega: etiquetaEmojis,
  };
  writeFileSync(
    archivo,
    JSON.stringify({ casillas: CASILLAS_ESPERADAS, servicios }),
    'utf8',
  );
  const resultado = correr([
    '--origen',
    legalFixture,
    '--fecha',
    '2026-03-01',
    '--formulario',
    archivo,
    '--salida',
    salida,
  ]);
  expect(resultado.codigo, resultado.stderr).toBe(0);
  expect(resultado.stderr).toBe('');
  const datos = JSON.parse(readFileSync(salida, 'utf8')) as {
    servicios: Record<string, string>;
  };
  expect(datos.servicios).toEqual(servicios);
  expect(Object.keys(datos.servicios)).toEqual(['alfa', 'corte2', 'omega']);
});

test('C12. Un documento obligatorio con v1.md de enlace roto cuenta como ausente', () => {
  for (const documento of ['terminos', 'datos-personales', 'cookies', 'aviso-privacidad']) {
    const dir = temporal();
    const origen = path.join(dir, 'legal');
    cpSync(legalFixture, origen, { recursive: true });
    rmSync(path.join(origen, documento), { recursive: true, force: true });
    mkdirSync(path.join(origen, documento), { recursive: true });
    symlinkSync(
      path.join(dir, 'no-existe-v1.md'),
      path.join(origen, documento, 'v1.md'),
      'junction',
    );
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
    expect(resultado.codigo, documento).toBe(1);
    expect(resultado.stdout, documento).toBe('');
    expect(resultado.stderr, documento).toBe(`Falta el documento obligatorio ${documento}\n`);
    expect(existsSync(salida), documento).toBe(false);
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

test('Revisión PR 5. Una casilla con un sustituto UTF-16 suelto se rechaza (en la primera y la última casilla)', () => {
  for (const clave of ['terminos', 'publicidad']) {
    const formulario = base();
    formulario.casillas[clave] = 'Texto con \ud800 suelto';
    afirmarErrorFormulario(
      JSON.stringify(formulario),
      `En {ruta}, el texto de la casilla ${clave} tiene caracteres Unicode mal formados`,
    );
  }
});

test('Revisión PR 5. Una versión 0 se rechaza: el servidor exige versión 1 o mayor', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  cpSync(legalFixture, origen, { recursive: true });
  const carpeta = path.join(origen, 'cookies');
  const v0 = path.join(carpeta, 'v0.md');
  const original = readFileSync(path.join(carpeta, 'v1.md'), 'utf8');
  rmSync(path.join(carpeta, 'v1.md'));
  writeFileSync(v0, original.replace(/^version: 1$/m, 'version: 0'), 'utf8');
  const salida = path.join(dir, 'salida.json');
  const resultado = correr(['--origen', origen, '--fecha', '2026-03-01', '--salida', salida]);
  expect(resultado.codigo).toBe(1);
  expect(resultado.stderr).toBe(`La versión de ${v0} debe ser 1 o mayor\n`);
  expect(existsSync(salida)).toBe(false);
});

test('Revisión PR 5. Una carpeta de documento que no se puede leer detiene el script y no cuenta como ausente', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  cpSync(legalFixture, origen, { recursive: true });
  const reembolso = path.join(origen, 'reembolso');
  mkdirSync(reembolso, { recursive: true });
  writeFileSync(
    path.join(reembolso, 'v1.md'),
    readFileSync(path.join(origen, 'cookies', 'v1.md'), 'utf8').replace(
      /^documento: cookies$/m,
      'documento: reembolso',
    ),
    'utf8',
  );
  const salida = path.join(dir, 'salida.json');
  const restaurar = negarLectura(reembolso);
  let resultado;
  try {
    resultado = correr(['--origen', origen, '--fecha', '2026-03-01', '--salida', salida]);
  } finally {
    restaurar();
  }
  expect(resultado.codigo).toBe(1);
  expect(resultado.stderr).toBe(`No se pudo leer la carpeta ${reembolso}\n`);
  expect(existsSync(salida)).toBe(false);

  // Con la lectura restaurada, el mismo origen sí publica reembolso.
  const otra = correr(['--origen', origen, '--fecha', '2026-03-01', '--salida', salida]);
  expect(otra.codigo, otra.stderr).toBe(0);
  const datos = JSON.parse(readFileSync(salida, 'utf8')) as { documentos: Record<string, unknown> };
  expect(Object.keys(datos.documentos)).toContain('reembolso');
});

test('Revisión PR 5. Una versión que no cabe en un entero seguro se rechaza: el servidor exige un entero', () => {
  const dir = temporal();
  const origen = path.join(dir, 'legal');
  cpSync(legalFixture, origen, { recursive: true });
  const carpeta = path.join(origen, 'cookies');
  const grande = path.join(carpeta, 'v99999999999999999999.md');
  const original = readFileSync(path.join(carpeta, 'v1.md'), 'utf8');
  rmSync(path.join(carpeta, 'v1.md'));
  writeFileSync(grande, original.replace(/^version: 1$/m, 'version: 99999999999999999999'), 'utf8');
  const salida = path.join(dir, 'salida.json');
  const resultado = correr(['--origen', origen, '--fecha', '2026-03-01', '--salida', salida]);
  expect(resultado.codigo).toBe(1);
  expect(resultado.stderr).toBe(`La versión de ${grande} es demasiado grande\n`);
  expect(existsSync(salida)).toBe(false);
});
