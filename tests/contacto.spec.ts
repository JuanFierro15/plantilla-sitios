import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { enlaceWhatsApp, validarWhatsapp, whatsappVisible } from '../src/lib/contacto.ts';
import { formatoPesos } from '../src/lib/formato.ts';

test('W1. validarWhatsapp acepta 57 y diez dígitos', () => {
  for (const numero of ['573000000001', '576088888888', '579999999999']) {
    expect(() => validarWhatsapp(numero), numero).not.toThrow();
  }
});

test('W2. validarWhatsapp rechaza lo demás y dice la forma correcta', () => {
  for (const numero of [
    '3000000001',
    '583000000001',
    '673000000001',
    '+573000000001',
    '57 300 000 0001',
    ' 573000000001',
    '573000000001 ',
    '573000000001\n',
    '5730000000012',
    '57300000000',
    '57300000000a',
    '',
  ]) {
    expect(() => validarWhatsapp(numero), JSON.stringify(numero)).toThrow(
      new Error(
        `El número de WhatsApp ${JSON.stringify(numero)} está mal escrito. Va con el 57 y los diez dígitos del celular, sin +, espacios ni guiones, por ejemplo 573000000001.`,
      ),
    );
  }
});

test('W3. enlaceWhatsApp codifica el mensaje, y se recupera entero', () => {
  const mensaje = '¿Mañana & tarde?\nTurno #2 más café';
  const enlace = enlaceWhatsApp('573000000001', mensaje);
  expect(enlace).toBe(
    'https://wa.me/573000000001?text=%C2%BFMa%C3%B1ana%20%26%20tarde%3F%0ATurno%20%232%20m%C3%A1s%20caf%C3%A9',
  );
  const url = new URL(enlace);
  expect(url.searchParams.get('text')).toBe(mensaje);
  expect([...url.searchParams.keys()]).toEqual(['text']);
  expect(url.hash).toBe('');
});

test('W4. whatsappVisible quita el 57 y separa el número', () => {
  expect(whatsappVisible('573000000001')).toBe('300 000 0001');
  expect(whatsappVisible('573124567890')).toBe('312 456 7890');
});

test('W5. formatoPesos separa los miles con punto, sin espacio ni decimales', () => {
  for (const [valor, esperado] of [
    [0, '$0'],
    [999, '$999'],
    [1000, '$1.000'],
    [34000, '$34.000'],
    [400000, '$400.000'],
    [1250000, '$1.250.000'],
  ] as const) {
    expect(formatoPesos(valor), String(valor)).toBe(esperado);
  }
});

test('W6. Node carga contacto.ts y formato.ts sin compilar el sitio', () => {
  const [contacto, formato] = ['contacto.ts', 'formato.ts'].map(
    (archivo) => pathToFileURL(path.resolve('src', 'lib', archivo)).href,
  );
  const resultado = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      'const { whatsappVisible } = await import(process.argv[1]);' +
        'const { formatoPesos } = await import(process.argv[2]);' +
        'process.stdout.write(`${whatsappVisible("573000000001")} ${formatoPesos(34000)}`);',
      contacto,
      formato,
    ],
    { encoding: 'utf8', timeout: 30_000 },
  );
  expect(resultado.status, resultado.stderr).toBe(0);
  expect(resultado.stdout).toBe('300 000 0001 $34.000');
});
