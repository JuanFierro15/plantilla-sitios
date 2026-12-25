import { test, expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  estadoEn,
  festivosColombia,
  formatoHora,
  horarioAgrupado,
  validarHorario,
} from '../src/lib/horario.ts';
import type { Dia, Franja, Horario } from '../src/lib/horario.ts';

/** `'08:00-12:00 14:00-18:00'` son dos franjas, y `''` es cerrado. */
function franjas(texto: string): Franja[] {
  return texto
    .split(' ')
    .filter((franja) => franja !== '')
    .map((franja) => {
      const [abre, cierra] = franja.split('-');
      return { abre, cierra };
    });
}

/** Un horario con los días que se nombran; los demás quedan cerrados. */
function horarioDe(
  dias: Partial<Record<Dia, string>>,
  festivos: string | null = null,
  abiertoAhora = festivos !== null,
): Horario {
  return {
    dias: {
      lunes: franjas(dias.lunes ?? ''),
      martes: franjas(dias.martes ?? ''),
      miércoles: franjas(dias.miércoles ?? ''),
      jueves: franjas(dias.jueves ?? ''),
      viernes: franjas(dias.viernes ?? ''),
      sábado: franjas(dias.sábado ?? ''),
      domingo: franjas(dias.domingo ?? ''),
    },
    festivos: festivos === null ? null : franjas(festivos),
    abiertoAhora,
  };
}

function todosLosDias(horas: string, festivos: string | null = null): Horario {
  return horarioDe(
    {
      lunes: horas,
      martes: horas,
      miércoles: horas,
      jueves: horas,
      viernes: horas,
      sábado: horas,
      domingo: horas,
    },
    festivos,
  );
}

const BARBERIA = horarioDe({
  martes: '09:00-19:30',
  miércoles: '09:00-19:30',
  jueves: '09:00-19:30',
  viernes: '09:00-19:30',
  sábado: '09:00-19:30',
  domingo: '09:00-13:00',
});
const RESTAURANTE = horarioDe(
  { viernes: '11:30-17:00', sábado: '11:30-17:00', domingo: '11:30-17:00' },
  '11:30-17:00',
);
const BAR = horarioDe({ viernes: '18:00-02:00' }, '');
const SOLO_LUNES = horarioDe({ lunes: '08:00-12:00' }, '');
const SOLO_FESTIVOS = horarioDe({}, '10:00-16:00');

/** Pone los espacios duros de «a. m.» en un texto escrito a mano. H1 los comprueba uno por uno. */
function duros(texto: string): string {
  return texto.replace(/ ([ap])\. m\./g, '\u00a0$1.\u00a0m.');
}

/** Cada fila como `Martes a sábado: 9:00 a. m. a 7:30 p. m.`; las cerradas empiezan con `x`. */
function filas(horario: Horario): string[] {
  return horarioAgrupado(horario).map(
    ({ dias, horas, cerrado }) => `${cerrado ? 'x ' : ''}${dias}: ${horas}`,
  );
}

function enColombia(fechaHora: string): Date {
  return new Date(`${fechaHora}-05:00`);
}

const ABIERTO = 'Abierto ahora, hasta ';
const CERRADO = 'Cerrado ahora. Abrimos ';

/** Comprueba el texto y que `abierto` diga lo mismo que él. */
function comprobar(horario: Horario, casos: ReadonlyArray<readonly [string, string]>): void {
  for (const [fechaHora, texto] of casos) {
    expect(estadoEn(horario, enColombia(fechaHora)), fechaHora).toEqual({
      abierto: texto.startsWith('Abierto'),
      texto: duros(texto),
    });
  }
}

function fechas(anio: number, dias: string): string[] {
  return dias.split(' ').map((dia) => `${anio}-${dia}`);
}

test('H1. formatoHora pasa de 24 horas a a. m. y p. m., con espacios duros', () => {
  expect(formatoHora('09:00')).toBe('9:00\u00a0a.\u00a0m.');
  expect(formatoHora('19:30')).toBe('7:30\u00a0p.\u00a0m.');
  for (const [hora, esperado] of [
    ['00:00', '12:00 a. m.'],
    ['00:05', '12:05 a. m.'],
    ['01:00', '1:00 a. m.'],
    ['11:59', '11:59 a. m.'],
    ['12:00', '12:00 p. m.'],
    ['13:00', '1:00 p. m.'],
    ['23:59', '11:59 p. m.'],
  ]) {
    expect(formatoHora(hora), hora).toBe(duros(esperado));
  }
});

test('H2. horarioAgrupado da las filas de los dos pilotos', () => {
  expect(horarioAgrupado(BARBERIA)).toEqual([
    {
      dias: 'Martes a sábado',
      horas: '9:00\u00a0a.\u00a0m. a 7:30\u00a0p.\u00a0m.',
      cerrado: false,
    },
    { dias: 'Domingo', horas: '9:00\u00a0a.\u00a0m. a 1:00\u00a0p.\u00a0m.', cerrado: false },
    { dias: 'Lunes', horas: 'Cerrado', cerrado: true },
  ]);
  expect(horarioAgrupado(RESTAURANTE)).toEqual([
    {
      dias: 'Viernes a domingo y festivos',
      horas: '11:30\u00a0a.\u00a0m. a 5:00\u00a0p.\u00a0m.',
      cerrado: false,
    },
    { dias: 'Lunes a jueves', horas: 'Cerrado', cerrado: true },
  ]);
});

test('H3. horarioAgrupado une solo los días seguidos con las mismas franjas', () => {
  const casos: Array<[Horario, string[]]> = [
    [
      horarioDe({ sábado: '08:00-12:00', domingo: '08:00-12:00' }),
      ['Sábado y domingo: 8:00 a. m. a 12:00 p. m.', 'x Lunes a viernes: Cerrado'],
    ],
    [
      horarioDe({ lunes: '08:00-12:00', miércoles: '08:00-12:00', domingo: '08:00-12:00' }),
      [
        'Lunes: 8:00 a. m. a 12:00 p. m.',
        'Miércoles: 8:00 a. m. a 12:00 p. m.',
        'Domingo: 8:00 a. m. a 12:00 p. m.',
        'x Martes: Cerrado',
        'x Jueves a sábado: Cerrado',
      ],
    ],
    // Coincide solo la hora de abrir, solo la de cerrar o solo la primera franja: no se unen.
    [
      horarioDe({
        lunes: '08:00-12:00',
        martes: '08:00-18:00',
        miércoles: '14:00-18:00',
        jueves: '08:00-12:00 14:00-18:00',
        viernes: '08:00-12:00 14:00-18:00',
        sábado: '08:00-12:00 13:00-15:00 16:00-18:00',
        domingo: '08:00-12:00',
      }),
      [
        'Lunes: 8:00 a. m. a 12:00 p. m.',
        'Martes: 8:00 a. m. a 6:00 p. m.',
        'Miércoles: 2:00 p. m. a 6:00 p. m.',
        'Jueves y viernes: 8:00 a. m. a 12:00 p. m. y 2:00 p. m. a 6:00 p. m.',
        'Sábado: 8:00 a. m. a 12:00 p. m., 1:00 p. m. a 3:00 p. m. y 4:00 p. m. a 6:00 p. m.',
        'Domingo: 8:00 a. m. a 12:00 p. m.',
      ],
    ],
    [todosLosDias('18:00-02:00'), ['Lunes a domingo: 6:00 p. m. a 2:00 a. m.']],
  ];
  for (const [horario, esperado] of casos) {
    expect(filas(horario)).toEqual(esperado.map(duros));
  }
});

test('H4. horarioAgrupado suma los festivos a la última fila con sus franjas, o les da la suya', () => {
  const casos: Array<[Horario, string[]]> = [
    [
      horarioDe({ lunes: '08:00-12:00', domingo: '08:00-12:00' }, '08:00-12:00'),
      [
        'Lunes: 8:00 a. m. a 12:00 p. m.',
        'Domingo y festivos: 8:00 a. m. a 12:00 p. m.',
        'x Martes a sábado: Cerrado',
      ],
    ],
    [
      horarioDe({ sábado: '08:00-12:00', domingo: '08:00-12:00' }, '08:00-12:00'),
      ['Sábado, domingo y festivos: 8:00 a. m. a 12:00 p. m.', 'x Lunes a viernes: Cerrado'],
    ],
    [
      horarioDe({ sábado: '08:00-12:00' }, '08:00-13:00'),
      [
        'Sábado: 8:00 a. m. a 12:00 p. m.',
        'Festivos: 8:00 a. m. a 1:00 p. m.',
        'x Lunes a viernes: Cerrado',
        'x Domingo: Cerrado',
      ],
    ],
    [
      horarioDe({ sábado: '08:00-12:00' }, ''),
      [
        'Sábado: 8:00 a. m. a 12:00 p. m.',
        'x Lunes a viernes: Cerrado',
        'x Domingo y festivos: Cerrado',
      ],
    ],
    [
      todosLosDias('08:00-12:00', ''),
      ['Lunes a domingo: 8:00 a. m. a 12:00 p. m.', 'x Festivos: Cerrado'],
    ],
    [SOLO_FESTIVOS, ['Festivos: 10:00 a. m. a 4:00 p. m.', 'x Lunes a domingo: Cerrado']],
  ];
  for (const [horario, esperado] of casos) {
    expect(filas(horario)).toEqual(esperado.map(duros));
  }
});

// 2027 y 2028 salen del calendario oficial, con el 9 de julio de la Ley 2578 de 2026.
test('H5. festivosColombia da los 19 festivos de 2027 y de 2028, en orden', () => {
  expect(festivosColombia(2027)).toEqual(
    fechas(
      2027,
      '01-01 01-11 03-22 03-25 03-26 05-01 05-10 05-31 06-07 07-05 07-12 07-20 08-07 08-16 10-18 11-01 11-15 12-08 12-25',
    ),
  );
  expect(festivosColombia(2028)).toEqual(
    fechas(
      2028,
      '01-01 01-10 03-20 04-13 04-14 05-01 05-29 06-19 06-26 07-03 07-10 07-20 08-07 08-21 10-16 11-06 11-13 12-08 12-25',
    ),
  );
});

test('H6. festivosColombia trae el 9 de julio desde 2026, y no antes', () => {
  expect(festivosColombia(2025)).toEqual(
    fechas(
      2025,
      '01-01 01-06 03-24 04-17 04-18 05-01 06-02 06-23 06-30 07-20 08-07 08-18 10-13 11-03 11-17 12-08 12-25',
    ),
  );
  expect(festivosColombia(2026)).toEqual(
    fechas(
      2026,
      '01-01 01-12 03-23 04-02 04-03 05-01 05-18 06-08 06-15 06-29 07-13 07-20 08-07 08-17 10-12 11-02 11-16 12-08 12-25',
    ),
  );
});

// En 2030 el Sagrado Corazón y San Pedro caen el mismo lunes, el 1 de julio.
test('H7. festivosColombia no repite la fecha cuando dos festivos caen el mismo día', () => {
  expect(festivosColombia(2030)).toEqual(
    fechas(
      2030,
      '01-01 01-07 03-25 04-18 04-19 05-01 06-03 06-24 07-01 07-15 07-20 08-07 08-19 10-14 11-04 11-11 12-08 12-25',
    ),
  );
});

test('H8. estadoEn cambia en el segundo exacto de abrir y de cerrar, en las dos franjas', () => {
  comprobar(horarioDe({ martes: '08:00-12:00 14:00-18:00', miércoles: '08:00-12:00' }), [
    ['2027-01-19T00:00:00', `${CERRADO}hoy a las 8:00 a. m.`],
    ['2027-01-19T07:59:59', `${CERRADO}hoy a las 8:00 a. m.`],
    ['2027-01-19T08:00:00', `${ABIERTO}las 12:00 p. m.`],
    ['2027-01-19T11:59:59', `${ABIERTO}las 12:00 p. m.`],
    ['2027-01-19T12:00:00', `${CERRADO}hoy a las 2:00 p. m.`],
    ['2027-01-19T13:59:59', `${CERRADO}hoy a las 2:00 p. m.`],
    ['2027-01-19T14:00:00', `${ABIERTO}las 6:00 p. m.`],
    ['2027-01-19T17:59:59', `${ABIERTO}las 6:00 p. m.`],
    ['2027-01-19T18:00:00', `${CERRADO}mañana a las 8:00 a. m.`],
  ]);
});

test('H9. Las frases de estadoEn llevan espacios duros solo en la hora', () => {
  expect(estadoEn(RESTAURANTE, enColombia('2027-01-17T12:00:00')).texto).toBe(
    'Abierto ahora, hasta las 5:00\u00a0p.\u00a0m.',
  );
  expect(estadoEn(RESTAURANTE, enColombia('2027-01-17T09:00:00')).texto).toBe(
    'Cerrado ahora. Abrimos hoy a las 11:30\u00a0a.\u00a0m.',
  );
});

test('H10. La 1 lleva «la» y las demás horas «las», también 10, 11 y 12', () => {
  comprobar(horarioDe({ martes: '01:15-10:00 11:00-12:00 13:00-01:00' }), [
    ['2027-01-19T00:30:00', `${CERRADO}hoy a la 1:15 a. m.`],
    ['2027-01-19T02:00:00', `${ABIERTO}las 10:00 a. m.`],
    ['2027-01-19T10:30:00', `${CERRADO}hoy a las 11:00 a. m.`],
    ['2027-01-19T11:30:00', `${ABIERTO}las 12:00 p. m.`],
    ['2027-01-19T12:30:00', `${CERRADO}hoy a la 1:00 p. m.`],
    ['2027-01-19T14:00:00', `${ABIERTO}la 1:00 a. m.`],
  ]);
});

test('H11. Una franja que pasa de medianoche sigue abierta el día siguiente', () => {
  comprobar(BAR, [
    ['2027-01-15T17:59:59', `${CERRADO}hoy a las 6:00 p. m.`],
    ['2027-01-15T18:00:00', `${ABIERTO}las 2:00 a. m.`],
    ['2027-01-16T00:00:00', `${ABIERTO}las 2:00 a. m.`],
    ['2027-01-16T01:59:59', `${ABIERTO}las 2:00 a. m.`],
    ['2027-01-16T02:00:00', `${CERRADO}el viernes a las 6:00 p. m.`],
    // La noche del jueves no abrió: el viernes de madrugada está cerrado.
    ['2027-01-15T01:00:00', `${CERRADO}hoy a las 6:00 p. m.`],
  ]);
  comprobar(horarioDe({ domingo: '18:00-02:00' }), [
    ['2027-01-18T01:59:59', `${ABIERTO}las 2:00 a. m.`],
    ['2027-01-18T02:00:00', `${CERRADO}el domingo a las 6:00 p. m.`],
  ]);
  comprobar(horarioDe({ viernes: '18:00-00:00' }), [
    ['2027-01-15T23:59:59', `${ABIERTO}las 12:00 a. m.`],
    ['2027-01-16T00:00:00', `${CERRADO}el viernes a las 6:00 p. m.`],
  ]);
});

test('H12. Dos franjas sin pausa entre un día y el siguiente son una sola', () => {
  const seguido = horarioDe({ viernes: '18:00-00:00', sábado: '00:00-04:00 10:00-12:00' });
  comprobar(seguido, [
    ['2027-01-15T18:00:00', `${ABIERTO}las 4:00 a. m.`],
    ['2027-01-16T00:00:00', `${ABIERTO}las 4:00 a. m.`],
    ['2027-01-16T04:00:00', `${CERRADO}hoy a las 10:00 a. m.`],
  ]);
  // Con un minuto de pausa ya son dos.
  comprobar(horarioDe({ viernes: '18:00-00:00', sábado: '00:01-04:00' }), [
    ['2027-01-15T18:00:00', `${ABIERTO}las 12:00 a. m.`],
    ['2027-01-16T00:00:00', `${CERRADO}hoy a las 12:01 a. m.`],
  ]);
  // Tres días sin pausa: del viernes a las 6 p. m. al domingo a las 6 a. m.
  comprobar(horarioDe({ viernes: '18:00-05:00', sábado: '05:00-04:00', domingo: '04:00-06:00' }), [
    ['2027-01-15T18:00:00', `${ABIERTO}las 6:00 a. m.`],
  ]);
});

// El martes 20 de julio y el lunes 12 de julio de 2027 son festivos.
test('H13. En una fecha festiva mandan las franjas de los festivos', () => {
  const cierraFestivos = todosLosDias('08:00-18:00', '');
  comprobar(cierraFestivos, [
    ['2027-07-20T12:00:00', `${CERRADO}mañana a las 8:00 a. m.`],
    ['2027-07-12T12:00:00', `${CERRADO}mañana a las 8:00 a. m.`],
    ['2027-07-19T18:00:00', `${CERRADO}el miércoles a las 8:00 a. m.`],
    ['2027-07-13T12:00:00', `${ABIERTO}las 6:00 p. m.`],
  ]);
  comprobar(todosLosDias('08:00-18:00', '10:00-14:00'), [
    ['2027-07-20T09:59:59', `${CERRADO}hoy a las 10:00 a. m.`],
    ['2027-07-20T10:00:00', `${ABIERTO}las 2:00 p. m.`],
    ['2027-07-20T14:00:00', `${CERRADO}mañana a las 8:00 a. m.`],
  ]);
  comprobar(todosLosDias('08:00-18:00', null), [
    ['2027-07-20T12:00:00', `${ABIERTO}las 6:00 p. m.`],
  ]);
  comprobar(RESTAURANTE, [
    ['2027-01-11T12:00:00', `${ABIERTO}las 5:00 p. m.`],
    ['2027-01-18T12:00:00', `${CERRADO}el viernes a las 11:30 a. m.`],
    ['2027-07-18T17:00:00', `${CERRADO}el martes a las 11:30 a. m.`],
    ['2027-07-19T09:00:00', `${CERRADO}mañana a las 11:30 a. m.`],
  ]);
});

test('H14. La noche de la víspera sigue hasta su hora, sea festivo ayer u hoy', () => {
  // Hoy es festivo y cierra: la noche del lunes 19 termina el martes 20 a las 2.
  comprobar(todosLosDias('18:00-02:00', ''), [
    ['2027-07-20T01:59:59', `${ABIERTO}las 2:00 a. m.`],
    ['2027-07-20T02:00:00', `${CERRADO}mañana a las 6:00 p. m.`],
    // Ayer fue festivo y no abrió: el miércoles de madrugada está cerrado.
    ['2027-07-21T01:00:00', `${CERRADO}hoy a las 6:00 p. m.`],
  ]);
  // Ayer fue festivo con otras horas: la madrugada sigue con las de los festivos.
  comprobar(todosLosDias('18:00-02:00', '20:00-04:00'), [
    ['2027-07-21T03:59:59', `${ABIERTO}las 4:00 a. m.`],
    ['2027-07-21T04:00:00', `${CERRADO}hoy a las 6:00 p. m.`],
  ]);
});

test('H15. La franja de la víspera que se cruza con las del festivo es una sola con ellas', () => {
  comprobar(todosLosDias('18:00-02:00', '01:00-05:00'), [
    ['2027-07-19T20:00:00', `${ABIERTO}las 5:00 a. m.`],
    ['2027-07-20T00:30:00', `${ABIERTO}las 5:00 a. m.`],
    ['2027-07-20T01:30:00', `${ABIERTO}las 5:00 a. m.`],
    ['2027-07-20T05:00:00', `${CERRADO}mañana a las 6:00 p. m.`],
  ]);
  // Las del festivo caben dentro de la noche de la víspera: no adelantan el cierre.
  comprobar(todosLosDias('18:00-06:00', '01:00-02:00 03:00-04:00'), [
    ['2027-07-20T00:30:00', `${ABIERTO}las 6:00 a. m.`],
    ['2027-07-20T05:00:00', `${ABIERTO}las 6:00 a. m.`],
  ]);
});

test('H16. La próxima apertura se nombra por el día y, desde los siete días, con la fecha', () => {
  comprobar(horarioDe({ lunes: '08:00-12:00' }), [
    ['2027-01-11T07:00:00', `${CERRADO}hoy a las 8:00 a. m.`],
    ['2027-01-11T12:00:00', `${CERRADO}el lunes 18 de enero a las 8:00 a. m.`],
    ['2027-01-11T23:59:59', `${CERRADO}el lunes 18 de enero a las 8:00 a. m.`],
    ['2027-01-12T00:00:00', `${CERRADO}el lunes a las 8:00 a. m.`],
    ['2027-01-16T23:59:59', `${CERRADO}el lunes a las 8:00 a. m.`],
    ['2027-01-17T00:00:00', `${CERRADO}mañana a las 8:00 a. m.`],
  ]);
  // El sábado 16 de enero de 2027, con un solo día abierto cada vez.
  for (const [dia, cuando] of [
    ['lunes', 'el lunes'],
    ['martes', 'el martes'],
    ['miércoles', 'el miércoles'],
    ['jueves', 'el jueves'],
    ['viernes', 'el viernes'],
    ['sábado', 'el sábado 23 de enero'],
    ['domingo', 'mañana'],
  ] as const) {
    comprobar(horarioDe({ [dia]: '08:00-12:00' }), [
      ['2027-01-16T12:00:00', `${CERRADO}${cuando} a las 8:00 a. m.`],
    ]);
  }
});

test('H17. La fecha de la próxima apertura nombra bien los doce meses', () => {
  comprobar(horarioDe({ lunes: '08:00-12:00' }), [
    ['2027-01-04T12:00:00', `${CERRADO}el lunes 11 de enero a las 8:00 a. m.`],
    ['2027-02-01T12:00:00', `${CERRADO}el lunes 8 de febrero a las 8:00 a. m.`],
    ['2027-03-01T12:00:00', `${CERRADO}el lunes 8 de marzo a las 8:00 a. m.`],
    ['2027-03-29T12:00:00', `${CERRADO}el lunes 5 de abril a las 8:00 a. m.`],
    ['2027-05-03T12:00:00', `${CERRADO}el lunes 10 de mayo a las 8:00 a. m.`],
    ['2027-06-07T12:00:00', `${CERRADO}el lunes 14 de junio a las 8:00 a. m.`],
    ['2027-07-05T12:00:00', `${CERRADO}el lunes 12 de julio a las 8:00 a. m.`],
    ['2027-08-02T12:00:00', `${CERRADO}el lunes 9 de agosto a las 8:00 a. m.`],
    ['2027-09-06T12:00:00', `${CERRADO}el lunes 13 de septiembre a las 8:00 a. m.`],
    ['2027-10-04T12:00:00', `${CERRADO}el lunes 11 de octubre a las 8:00 a. m.`],
    ['2027-11-01T12:00:00', `${CERRADO}el lunes 8 de noviembre a las 8:00 a. m.`],
    ['2027-12-06T12:00:00', `${CERRADO}el lunes 13 de diciembre a las 8:00 a. m.`],
  ]);
});

// En 2028 son festivos los lunes 19 y 26 de junio, y 3 y 10 de julio.
test('H18. Un negocio que solo abre los lunes salta los cuatro lunes festivos de 2028', () => {
  comprobar(SOLO_LUNES, [
    ['2028-06-12T11:59:59', `${ABIERTO}las 12:00 p. m.`],
    ['2028-06-12T12:00:00', `${CERRADO}el lunes 17 de julio a las 8:00 a. m.`],
    ['2028-07-03T09:00:00', `${CERRADO}el lunes 17 de julio a las 8:00 a. m.`],
    ['2028-07-10T09:00:00', `${CERRADO}el lunes 17 de julio a las 8:00 a. m.`],
    ['2028-07-11T09:00:00', `${CERRADO}el lunes a las 8:00 a. m.`],
  ]);
});

test('H19. Un negocio abierto solo en festivos da la fecha del siguiente, también en el otro año', () => {
  comprobar(SOLO_FESTIVOS, [
    ['2027-12-25T16:00:00', `${CERRADO}el sábado 1 de enero a las 10:00 a. m.`],
    ['2027-12-26T09:00:00', `${CERRADO}el sábado a las 10:00 a. m.`],
    ['2027-12-31T09:00:00', `${CERRADO}mañana a las 10:00 a. m.`],
    ['2028-01-01T10:00:00', `${ABIERTO}las 4:00 p. m.`],
    // De los trechos más largos sin festivos.
    ['2027-01-11T16:00:00', `${CERRADO}el lunes 22 de marzo a las 10:00 a. m.`],
  ]);
});

test('H20. El 31 de diciembre nombra bien el día en que abre', () => {
  comprobar(todosLosDias('08:00-18:00'), [
    ['2027-12-31T18:00:00', `${CERRADO}mañana a las 8:00 a. m.`],
  ]);
  comprobar(todosLosDias('08:00-18:00', ''), [
    ['2027-12-31T18:00:00', `${CERRADO}el domingo a las 8:00 a. m.`],
  ]);
  comprobar(todosLosDias('18:00-02:00', ''), [
    ['2028-01-01T01:00:00', `${ABIERTO}las 2:00 a. m.`],
  ]);
});

test('H21. Sin ningún día abierto, estadoEn responde sin quedarse buscando', () => {
  for (const festivos of [null, '']) {
    expect(estadoEn(horarioDe({}, festivos), enColombia('2027-01-19T12:00:00'))).toEqual({
      abierto: false,
      texto: 'Cerrado ahora.',
    });
  }
});

const LECTOR =
  'const { estadoEn } = await import(process.argv[1]);' +
  'const [horario, instantes] = JSON.parse(process.argv[2]);' +
  'process.stdout.write(JSON.stringify({' +
  '  desfase: new Date("2027-01-15T12:00:00Z").getTimezoneOffset(),' +
  '  textos: instantes.map((instante) => estadoEn(horario, new Date(instante)).texto),' +
  '}));';

test('H22. estadoEn usa la fecha y la hora de Bogotá en cualquier zona horaria', () => {
  const modulo = pathToFileURL(path.resolve('src', 'lib', 'horario.ts')).href;
  const instantes = [
    '2027-01-17T16:29:59Z',
    '2027-01-17T16:30:00Z',
    // En UTC ya es sábado, y en Bogotá son las 9 p. m. del viernes.
    '2027-01-16T02:00:00Z',
    // En UTC ya es 1 de enero, y en Bogotá son las 8 p. m. del 31 de diciembre.
    '2028-01-01T01:00:00Z',
  ];
  for (const [zona, desfase] of [
    ['Asia/Tokyo', -540],
    ['America/Los_Angeles', 480],
    ['America/Bogota', 300],
  ] as const) {
    const resultado = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', LECTOR, modulo, JSON.stringify([RESTAURANTE, instantes])],
      { env: { ...process.env, TZ: zona }, encoding: 'utf8', timeout: 30_000 },
    );
    expect(resultado.status, `${zona}: ${resultado.stderr}`).toBe(0);
    expect(JSON.parse(resultado.stdout), zona).toEqual({
      desfase,
      textos: [
        `${CERRADO}hoy a las 11:30 a. m.`,
        `${ABIERTO}las 5:00 p. m.`,
        `${CERRADO}mañana a las 11:30 a. m.`,
        `${CERRADO}mañana a las 11:30 a. m.`,
      ].map(duros),
    });
  }
});

function rechaza(horario: Horario, mensaje: string): void {
  expect(() => validarHorario(horario), mensaje).toThrow(new Error(mensaje));
}

test('H23. validarHorario acepta los horarios correctos y no los cambia', () => {
  for (const horario of [
    BARBERIA,
    RESTAURANTE,
    BAR,
    SOLO_LUNES,
    SOLO_FESTIVOS,
    horarioDe({ martes: '00:00-23:59' }),
    horarioDe({ martes: '08:00-12:00 12:01-19:00 20:00-00:00' }),
    todosLosDias('18:00-02:00'),
    // La noche termina justo cuando abre el día siguiente.
    horarioDe({ viernes: '18:00-02:00', sábado: '02:00-10:00' }),
    horarioDe({ domingo: '18:00-00:00', lunes: '00:00-04:00' }),
    // Un festivo puede cruzarse con la noche de la víspera: estadoEn los une.
    todosLosDias('18:00-02:00', '01:00-05:00'),
  ]) {
    const antes = structuredClone(horario);
    expect(() => validarHorario(horario)).not.toThrow();
    expect(horario).toEqual(antes);
  }
});

test('H24. validarHorario rechaza una hora mal escrita, en abre o en cierra', () => {
  for (const hora of [
    '9:00',
    '24:00',
    '30:00',
    '0a:00',
    '2a:00',
    '09:60',
    '09:0a',
    '09:0',
    '09:000',
    '0900',
    '09.00',
    ' 09:00',
    '09:00 ',
    '09:00\n',
    '',
  ]) {
    const mensaje = `tiene una hora mal escrita: ${JSON.stringify(hora)}. Va como HH:MM de 24 horas, de 00:00 a 23:59, por ejemplo 09:00.`;
    const conFranja = (franja: Franja): Horario => ({
      ...BARBERIA,
      dias: { ...BARBERIA.dias, martes: [{ abre: '06:00', cierra: '07:00' }, franja] },
    });
    rechaza(conFranja({ abre: hora, cierra: '19:00' }), `El horario del martes ${mensaje}`);
    rechaza(conFranja({ abre: '08:00', cierra: hora }), `El horario del martes ${mensaje}`);
    rechaza(
      { ...BARBERIA, festivos: [{ abre: '08:00', cierra: hora }] },
      `El horario de los festivos ${mensaje}`,
    );
  }
});

test('H25. validarHorario rechaza las franjas de un mismo día que no cuadran', () => {
  const casos: Array<[string, string]> = [
    [
      '09:00-09:00',
      'abre y cierra a la misma hora, 09:00. Corrige una de las dos o, si está cerrado, deja la lista vacía.',
    ],
    [
      '00:00-00:00',
      'abre y cierra a la misma hora, 00:00. Corrige una de las dos o, si está cerrado, deja la lista vacía.',
    ],
    [
      '14:00-18:00 08:00-12:00',
      'tiene las franjas desordenadas: 14:00-18:00 y 08:00-12:00. Escríbelas en el orden en que abren.',
    ],
    [
      '18:00-02:00 08:00-12:00',
      'tiene las franjas desordenadas: 18:00-02:00 y 08:00-12:00. Escríbelas en el orden en que abren.',
    ],
    [
      '18:00-02:00 20:00-22:00',
      'tiene la franja 18:00-02:00, que pasa de medianoche y no es la última del día. Corrige su hora de cierre o quita las que siguen.',
    ],
    [
      '08:00-12:00 11:59-18:00',
      'tiene dos franjas que se cruzan: 08:00-12:00 y 11:59-18:00. Corrige sus horas.',
    ],
    [
      '08:00-12:00 08:00-12:00',
      'tiene dos franjas que se cruzan: 08:00-12:00 y 08:00-12:00. Corrige sus horas.',
    ],
    [
      '08:00-12:00 12:00-18:00',
      'tiene dos franjas que se tocan: 08:00-12:00 y 12:00-18:00. Únelas en una sola.',
    ],
    [
      '06:00-07:00 08:00-12:00 11:00-18:00',
      'tiene dos franjas que se cruzan: 08:00-12:00 y 11:00-18:00. Corrige sus horas.',
    ],
  ];
  for (const [horas, problema] of casos) {
    rechaza(horarioDe({ lunes: horas }), `El horario del lunes ${problema}`);
    rechaza(horarioDe({ domingo: horas }), `El horario del domingo ${problema}`);
    rechaza(horarioDe({ lunes: '08:00-12:00' }, horas), `El horario de los festivos ${problema}`);
  }
});

test('H26. validarHorario rechaza una noche que se cruza con el día siguiente', () => {
  rechaza(
    horarioDe({ viernes: '08:00-12:00 18:00-02:01', sábado: '02:00-10:00 12:00-14:00' }),
    'El horario del viernes tiene la franja 18:00-02:01, que se cruza con la del sábado, 02:00-10:00. Corrige el cierre del viernes o la apertura del sábado.',
  );
  rechaza(
    horarioDe({ domingo: '18:00-03:00', lunes: '00:00-04:00' }),
    'El horario del domingo tiene la franja 18:00-03:00, que se cruza con la del lunes, 00:00-04:00. Corrige el cierre del domingo o la apertura del lunes.',
  );
});

test('H27. validarHorario rechaza un horario sin días abiertos y un estado sin festivos', () => {
  const sinDias =
    'El horario no tiene ningún día abierto. Escribe al menos una franja en un día de la semana o en los festivos.';
  rechaza(horarioDe({}, null), sinDias);
  rechaza(horarioDe({}, ''), sinDias);
  rechaza(
    { ...BARBERIA, abiertoAhora: true },
    'El horario de los festivos no está definido (festivos: null) y abiertoAhora está en true. Escribe sus franjas, deja la lista vacía si el negocio cierra, o pon abiertoAhora en false.',
  );
});
