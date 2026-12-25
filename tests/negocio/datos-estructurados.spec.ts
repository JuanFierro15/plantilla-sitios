import { test, expect } from '@playwright/test';
import { datosEstructurados } from '../../src/lib/datos-estructurados.ts';
import type { Negocio } from '../../src/lib/datos-negocio.ts';
import type { Dia, Franja, Horario } from '../../src/lib/horario.ts';
import type { Precio } from '../../src/lib/precios.ts';
import {
  BARBERIA,
  JSONLD_BARBERIA,
  JSONLD_RESTAURANTE,
  PRECIOS_BARBERIA,
  PRECIOS_RESTAURANTE,
  RESTAURANTE,
  VACIO,
} from './pilotos.ts';

const SITIO = new URL('https://ejemplo.com');
const MINIMO: Negocio = { ...VACIO, buscadores: { tipo: 'Dentist', otros: {} } };
const JSONLD_MINIMO = {
  '@context': 'https://schema.org',
  '@type': 'Dentist',
  name: 'Negocio sin datos',
  url: 'https://ejemplo.com/',
};

function datosDe(cambio: Partial<Negocio>, precios: readonly Precio[] = [], base = MINIMO) {
  return datosEstructurados({ ...base, ...cambio }, precios, SITIO);
}

function horarioCon(
  dias: Partial<Record<Dia, Franja[]>>,
  festivos: Horario['festivos'] = null,
): Horario {
  return {
    dias: {
      lunes: [],
      martes: [],
      miércoles: [],
      jueves: [],
      viernes: [],
      sábado: [],
      domingo: [],
      ...dias,
    },
    festivos,
    abiertoAhora: false,
  };
}

const entrada = (dayOfWeek: string[], opens: string, closes: string) => ({
  '@type': 'OpeningHoursSpecification',
  dayOfWeek,
  opens,
  closes,
});

test('E1. Los datos de la barbería dan un BarberShop con sus ofertas y sin el lunes', () => {
  expect(datosEstructurados(BARBERIA, PRECIOS_BARBERIA, SITIO)).toStrictEqual(JSONLD_BARBERIA);
});

test('E2. Los datos del restaurante dan un Restaurant con su carta y los festivos', () => {
  expect(datosEstructurados(RESTAURANTE, PRECIOS_RESTAURANTE, SITIO)).toStrictEqual(
    JSONLD_RESTAURANTE,
  );
});

test('E3. Con buscadores en null no hay JSON-LD, aunque estén los demás datos', () => {
  expect(
    datosEstructurados({ ...BARBERIA, buscadores: null }, PRECIOS_BARBERIA, SITIO),
  ).toBeNull();
});

test('E4. Cada dato que falta quita su propiedad y ninguna otra', () => {
  expect(datosDe({})).toStrictEqual(JSONLD_MINIMO);

  const quitar = (...claves: string[]) =>
    Object.fromEntries(Object.entries(JSONLD_BARBERIA).filter(([clave]) => !claves.includes(clave)));
  const sin = (cambio: Partial<Negocio>) => datosDe(cambio, PRECIOS_BARBERIA, BARBERIA);
  expect(sin({ whatsapp: null })).toStrictEqual(quitar('telephone'));
  expect(sin({ horario: null })).toStrictEqual(quitar('openingHoursSpecification'));
  expect(sin({ imagenRedes: null })).toStrictEqual(quitar('image'));
  expect(datosDe({}, [], BARBERIA)).toStrictEqual(
    quitar('priceRange', 'currenciesAccepted', 'makesOffer'),
  );
  expect(datosEstructurados(BARBERIA, PRECIOS_BARBERIA, undefined)).toStrictEqual(
    quitar('url', 'image'),
  );
});

test('E5. La dirección lleva solo las partes que hay, y sin ninguna no sale', () => {
  const address = (cambio: Partial<Negocio>) => datosDe(cambio)?.address;
  const partes = { '@type': 'PostalAddress', addressCountry: 'CO' };
  expect(address({ ciudad: 'Neiva', departamento: 'Huila' })).toStrictEqual({
    ...partes,
    addressLocality: 'Neiva',
    addressRegion: 'Huila',
  });
  expect(address({ direccion: 'Calle 1' })).toStrictEqual({ ...partes, streetAddress: 'Calle 1' });
  expect(address({ ciudad: 'Neiva' })).toStrictEqual({ ...partes, addressLocality: 'Neiva' });
  expect(address({ departamento: 'Huila' })).toStrictEqual({ ...partes, addressRegion: 'Huila' });
  // La zona es para la página: no basta para una dirección ni sale en los buscadores.
  expect(datosDe({ zona: 'a las afueras de Neiva' })).toStrictEqual(JSONLD_MINIMO);
});

test('E6. Lo calculado manda sobre otros, y lo que no se calcula queda tal cual', () => {
  const otros = {
    '@context': 'otro',
    '@type': 'Otro',
    name: 'Otro',
    url: 'otra',
    telephone: '+576088000000',
    sameAs: ['https://ejemplo.com/red'],
  };
  expect(datosDe({ whatsapp: '573000000002', buscadores: { tipo: 'Dentist', otros } })).toStrictEqual({
    ...JSONLD_MINIMO,
    telephone: '+573000000002',
    sameAs: ['https://ejemplo.com/red'],
  });
  expect(datosDe({ buscadores: { tipo: 'Dentist', otros } })?.telephone).toBe('+576088000000');
});

test('E7. Dos franjas en un día dan dos entradas, y los días separados con la misma franja van juntos', () => {
  const manana = { abre: '08:00', cierra: '12:00' };
  const tarde = { abre: '14:00', cierra: '18:00' };
  expect(
    datosDe({ horario: horarioCon({ lunes: [manana, tarde], miércoles: [manana], domingo: [tarde] }) })
      ?.openingHoursSpecification,
  ).toStrictEqual([
    entrada(['Monday', 'Wednesday'], '08:00', '12:00'),
    entrada(['Monday', 'Sunday'], '14:00', '18:00'),
  ]);
});

test('E8. Dos franjas que solo comparten la apertura o el cierre van aparte', () => {
  expect(
    datosDe({
      horario: horarioCon({
        martes: [{ abre: '08:00', cierra: '12:00' }],
        jueves: [{ abre: '08:00', cierra: '13:00' }],
        viernes: [{ abre: '09:00', cierra: '13:00' }],
      }),
    })?.openingHoursSpecification,
  ).toStrictEqual([
    entrada(['Tuesday'], '08:00', '12:00'),
    entrada(['Thursday'], '08:00', '13:00'),
    entrada(['Friday'], '09:00', '13:00'),
  ]);
});

test('E9. Una franja que pasa de medianoche cierra a una hora menor que la de abrir', () => {
  expect(
    datosDe({ horario: horarioCon({ sábado: [{ abre: '18:00', cierra: '02:00' }] }) })
      ?.openingHoursSpecification,
  ).toStrictEqual([entrada(['Saturday'], '18:00', '02:00')]);
});

test('E10. Los festivos salen con su propia franja, y cerrados o en null no aparecen', () => {
  const lunes = [{ abre: '08:00', cierra: '18:00' }];
  const horas = (festivos: Horario['festivos']) =>
    datosDe({ horario: horarioCon({ lunes }, festivos) })?.openingHoursSpecification;
  expect(horas([{ abre: '10:00', cierra: '14:00' }])).toStrictEqual([
    entrada(['Monday'], '08:00', '18:00'),
    entrada(['PublicHolidays'], '10:00', '14:00'),
  ]);
  for (const cerrado of [[], null]) {
    expect(horas(cerrado)).toStrictEqual([entrada(['Monday'], '08:00', '18:00')]);
  }
});

test('E11. Si todos los precios son iguales, el rango es uno solo', () => {
  const precio = (id: string, valor: number): Precio => ({
    id,
    nombre: id,
    detalle: null,
    precio: valor,
  });
  expect(datosDe({}, [precio('uno', 8000)])?.priceRange).toBe('$8.000');
  expect(datosDe({}, [precio('uno', 8000), precio('dos', 8000)])?.priceRange).toBe('$8.000');
  expect(datosDe({}, [precio('uno', 32000), precio('dos', 8000)])?.priceRange).toBe(
    '$8.000 a $32.000',
  );
});

test('E12. Los diez tipos de comida llevan hasMenu, y los demás makesOffer', () => {
  const precios: Precio[] = [{ id: 'uno', nombre: 'Uno', detalle: null, precio: 1000 }];
  const claves = (tipo: string) =>
    Object.keys(datosDe({ buscadores: { tipo, otros: {} } }, precios)!).filter((clave) =>
      ['hasMenu', 'makesOffer'].includes(clave),
    );
  for (const tipo of [
    'FoodEstablishment',
    'Bakery',
    'BarOrPub',
    'Brewery',
    'CafeOrCoffeeShop',
    'Distillery',
    'FastFoodRestaurant',
    'IceCreamShop',
    'Restaurant',
    'Winery',
  ]) {
    expect(claves(tipo), tipo).toEqual(['hasMenu']);
  }
  for (const tipo of ['BarberShop', 'Dentist', 'LocalBusiness', 'Store']) {
    expect(claves(tipo), tipo).toEqual(['makesOffer']);
  }
});
