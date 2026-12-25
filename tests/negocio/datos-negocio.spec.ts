import { test, expect } from '@playwright/test';
import { validarNegocio, type Negocio } from '../../src/lib/datos-negocio.ts';
import { negocio } from '../../src/lib/negocio.ts';
import { BARBERIA, RESTAURANTE, VACIO } from './pilotos.ts';

/** Los datos llegan de un archivo que se escribe a mano: pueden no cumplir los tipos. */
function rechaza(cambio: Record<string, unknown>, mensaje: string): void {
  const datos = { ...RESTAURANTE, ...cambio } as unknown as Negocio;
  expect(() => validarNegocio(datos), JSON.stringify(cambio)).toThrow(new Error(mensaje));
}

function acepta(cambio: Partial<Negocio>): void {
  expect(() => validarNegocio({ ...RESTAURANTE, ...cambio }), JSON.stringify(cambio)).not.toThrow();
}

const IMAGEN = { ruta: '/redes.jpg', ancho: 1200, alto: 630, alt: 'Horno encendido' };
const ICONO = { rel: 'icon', href: '/icono.png' };

test('D1. validarNegocio acepta los datos del repositorio, los de los pilotos y los de un sitio recién creado', () => {
  for (const datos of [negocio, BARBERIA, RESTAURANTE, VACIO]) {
    expect(() => validarNegocio(datos), datos.nombre).not.toThrow();
  }
});

test('D2. El nombre es obligatorio y va limpio', () => {
  for (const [nombre, visto] of [
    ['', '""'],
    ['   ', '"   "'],
    [' Leña', '" Leña"'],
    ['Leña ', '"Leña "'],
    ['Leña\n', '"Leña\\n"'],
    [null, 'null'],
    [undefined, 'undefined'],
    [7, '7'],
  ] as const) {
    rechaza(
      { nombre },
      `src/lib/negocio.ts, campo "nombre": ${visto} no sirve. Va un texto sin espacios al inicio ni al final; el nombre es obligatorio y no puede ir en null.`,
    );
  }
});

test('D3. Cada texto que puede faltar va en null, y vacío o con espacios se rechaza', () => {
  for (const campo of ['whatsapp', 'correo', 'direccion', 'zona', 'ciudad', 'departamento']) {
    acepta({ [campo]: null });
    for (const [valor, visto] of [
      ['', '""'],
      ['  ', '"  "'],
      [' Neiva', '" Neiva"'],
      ['Neiva ', '"Neiva "'],
      [undefined, 'undefined'],
      [573000000001, '573000000001'],
    ] as const) {
      rechaza(
        { [campo]: valor },
        `src/lib/negocio.ts, campo "${campo}": ${visto} no sirve. Va un texto sin espacios al inicio ni al final; si el dato falta, va null, sin comillas.`,
      );
    }
  }
});

test('D4. Un WhatsApp sin el 57 se rechaza, con el archivo, el campo y cómo va', () => {
  rechaza(
    { whatsapp: '3000000001' },
    'src/lib/negocio.ts, campo "whatsapp": El número de WhatsApp "3000000001" está mal escrito. Va con el 57 y los diez dígitos del celular, sin +, espacios ni guiones, por ejemplo 573000000001.',
  );
});

test('D5. El correo va completo, con su arroba y su dominio', () => {
  for (const correo of [
    'hola@ejemplo.com',
    'ventas.neiva+web@mi-negocio.com.co',
    'A_1@EJEMPLO.CO',
    'mi-correo@24horas.co',
    'hola@sede.4-esquinas.co',
  ]) {
    acepta({ correo });
  }
  for (const correo of [
    'hola.ejemplo.com',
    '@ejemplo.com',
    'hola@',
    'hola@ejemplo',
    'hola@ejemplo.',
    'hola@.com',
    'hola@@ejemplo.com',
    'hola@mi_negocio.com',
    'hola@ejemplo.com ahora',
    'hola@ejemplo.com, otro@ejemplo.com',
    'ho la@ejemplo.com',
    'hola?cc=x@ejemplo.com',
    'mailto:hola@ejemplo.com',
  ]) {
    rechaza(
      { correo },
      `src/lib/negocio.ts, campo "correo": "${correo}" está mal escrito. Va completo y sin tildes, por ejemplo hola@ejemplo.com.`,
    );
  }
});

test('D6. Un horario que validarHorario rechaza nombra el archivo y el campo', () => {
  const horario = RESTAURANTE.horario!;
  acepta({ horario: null });
  rechaza(
    { horario: { ...horario, dias: { ...horario.dias, domingo: [{ abre: '9:00', cierra: '13:00' }] } } },
    'src/lib/negocio.ts, campo "horario": El horario del domingo tiene una hora mal escrita: "9:00". Va como HH:MM de 24 horas, de 00:00 a 23:59, por ejemplo 09:00.',
  );
});

test('D7. Los datos para buscadores llevan un tipo y ninguna propiedad vacía, a cualquier profundidad', () => {
  acepta({ buscadores: null });
  acepta({ buscadores: { tipo: 'Dentist', otros: {} } });
  acepta({
    buscadores: {
      tipo: 'Dentist',
      otros: { a: 0, b: false, c: ['uno', 'dos'], d: { e: { f: 'tres' } } },
    },
  });
  for (const [tipo, visto] of [
    ['', '""'],
    ['Dentist ', '"Dentist "'],
    [null, 'null'],
  ] as const) {
    rechaza(
      { buscadores: { tipo, otros: {} } },
      `src/lib/negocio.ts, campo "buscadores.tipo": ${visto} no sirve. Va un texto sin espacios al inicio ni al final; si el sitio no lleva datos para buscadores, "buscadores" va en null.`,
    );
  }
  for (const vacio of [null, undefined, [], {}]) {
    rechaza(
      { buscadores: { tipo: 'Dentist', otros: { bien: 'sí', founder: vacio } } },
      'src/lib/negocio.ts, campo "buscadores.otros.founder": está vacío. Si el dato falta, quita la propiedad.',
    );
  }
  rechaza(
    { buscadores: { tipo: 'Dentist', otros: { founder: { name: 'Ana', email: null } } } },
    'src/lib/negocio.ts, campo "buscadores.otros.founder.email": está vacío. Si el dato falta, quita la propiedad.',
  );
  rechaza(
    { buscadores: { tipo: 'Dentist', otros: { sameAs: ['https://ejemplo.com', ' '] } } },
    'src/lib/negocio.ts, campo "buscadores.otros.sameAs.1": " " no sirve. Va un texto sin espacios al inicio ni al final; si el dato falta, quita la propiedad.',
  );
});

test('D8. La imagen para redes lleva su ruta dentro de public/, sus medidas y su texto', () => {
  acepta({ imagenRedes: null });
  acepta({ imagenRedes: { ...IMAGEN, ancho: 1, alto: 1 } });
  rechaza(
    { imagenRedes: { ...IMAGEN, ruta: '' } },
    'src/lib/negocio.ts, campo "imagenRedes.ruta": "" no sirve. Va un texto sin espacios al inicio ni al final; este dato es obligatorio.',
  );
  for (const ruta of ['redes.jpg', 'public/redes.jpg', '//redes.jpg', 'https://ejemplo.com/redes.jpg']) {
    rechaza(
      { imagenRedes: { ...IMAGEN, ruta } },
      `src/lib/negocio.ts, campo "imagenRedes.ruta": "${ruta}" no sirve. Va la ruta del archivo dentro de public/, empezando por /, por ejemplo /redes.jpg.`,
    );
  }
  rechaza(
    { imagenRedes: { ...IMAGEN, alt: '' } },
    'src/lib/negocio.ts, campo "imagenRedes.alt": "" no sirve. Va un texto sin espacios al inicio ni al final; di qué se ve en la imagen.',
  );
  for (const medida of ['ancho', 'alto']) {
    for (const [valor, visto] of [
      [0, '0'],
      [-1200, '-1200'],
      [1200.5, '1200.5'],
      ['1200', '"1200"'],
      [undefined, 'undefined'],
    ] as const) {
      rechaza(
        { imagenRedes: { ...IMAGEN, [medida]: valor } },
        `src/lib/negocio.ts, campo "imagenRedes.${medida}": ${visto} no sirve. Va un número entero de píxeles, sin comillas, por ejemplo 1200.`,
      );
    }
  }
});

test('D9. Cada ícono se revisa, también el segundo, y el error dice cuál es', () => {
  acepta({ iconos: [] });
  acepta({ iconos: [ICONO, { ...ICONO, type: 'image/png', sizes: '96x96' }] });
  const TEXTO = 'no sirve. Va un texto sin espacios al inicio ni al final;';
  rechaza(
    { iconos: [ICONO, { ...ICONO, rel: '' }] },
    `src/lib/negocio.ts, campo "iconos, posición 2, rel": "" ${TEXTO} este dato es obligatorio.`,
  );
  rechaza(
    { iconos: [{ ...ICONO, href: 'icono.png' }, ICONO] },
    'src/lib/negocio.ts, campo "iconos, posición 1, href": "icono.png" no sirve. Va la ruta del archivo dentro de public/, empezando por /, por ejemplo /redes.jpg.',
  );
  for (const opcional of ['type', 'sizes']) {
    rechaza(
      { iconos: [ICONO, { ...ICONO, [opcional]: '' }] },
      `src/lib/negocio.ts, campo "iconos, posición 2, ${opcional}": "" ${TEXTO} si el dato falta, quita el campo.`,
    );
  }
});
