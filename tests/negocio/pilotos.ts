// Los datos de los dos sitios piloto, copiados de sus repositorios, y el JSON-LD
// que deben dar, escrito a mano. Los dos negocios son ficticios.
import type { Negocio } from '../../src/lib/datos-negocio.ts';
import type { Precio } from '../../src/lib/precios.ts';

const NUEVE_A_SIETE = [{ abre: '09:00', cierra: '19:30' }];
const ASADO = [{ abre: '11:30', cierra: '17:00' }];

export const BARBERIA: Negocio = {
  nombre: 'Barbería Bahareque',
  whatsapp: '573000000000',
  correo: null,
  direccion: 'Calle 00 # 00-00, barrio de ejemplo',
  zona: null,
  ciudad: 'Neiva',
  departamento: 'Huila',
  horario: {
    dias: {
      lunes: [],
      martes: NUEVE_A_SIETE,
      miércoles: NUEVE_A_SIETE,
      jueves: NUEVE_A_SIETE,
      viernes: NUEVE_A_SIETE,
      sábado: NUEVE_A_SIETE,
      domingo: [{ abre: '09:00', cierra: '13:00' }],
    },
    festivos: null,
    abiertoAhora: false,
  },
  buscadores: {
    tipo: 'BarberShop',
    otros: {
      description:
        'Barbería en Neiva con turno por WhatsApp. Sitio de muestra: el negocio es ficticio.',
    },
  },
  imagenRedes: {
    ruta: '/redes.jpg',
    ancho: 1200,
    alto: 630,
    alt: 'Silla de barbero verde junto a un letrero que dice Barbería Bahareque',
  },
  iconos: [
    { rel: 'icon', type: 'image/png', sizes: '96x96', href: '/icono.png' },
    { rel: 'apple-touch-icon', sizes: '180x180', href: '/icono-apple.png' },
  ],
};

export const PRECIOS_BARBERIA: readonly Precio[] = [
  { id: 'corte', nombre: 'Corte', precio: 20000, minutos: 40, detalle: null },
  { id: 'corte-y-barba', nombre: 'Corte y barba', precio: 32000, minutos: 60, detalle: null },
  { id: 'barba', nombre: 'Barba', precio: 15000, minutos: 25, detalle: null },
  {
    id: 'corte-de-nino',
    nombre: 'Corte de niño',
    precio: 18000,
    minutos: 40,
    detalle: 'hasta 10 años',
  },
  { id: 'cejas', nombre: 'Cejas', precio: 8000, minutos: 10, detalle: null },
];

export const JSONLD_BARBERIA = {
  '@context': 'https://schema.org',
  '@type': 'BarberShop',
  name: 'Barbería Bahareque',
  description: 'Barbería en Neiva con turno por WhatsApp. Sitio de muestra: el negocio es ficticio.',
  url: 'https://ejemplo.com/',
  image: 'https://ejemplo.com/redes.jpg',
  telephone: '+573000000000',
  priceRange: '$8.000 a $32.000',
  currenciesAccepted: 'COP',
  address: {
    '@type': 'PostalAddress',
    streetAddress: 'Calle 00 # 00-00, barrio de ejemplo',
    addressLocality: 'Neiva',
    addressRegion: 'Huila',
    addressCountry: 'CO',
  },
  openingHoursSpecification: [
    {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
      opens: '09:00',
      closes: '19:30',
    },
    {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Sunday'],
      opens: '09:00',
      closes: '13:00',
    },
  ],
  makesOffer: [
    { '@type': 'Offer', name: 'Corte', price: 20000, priceCurrency: 'COP' },
    { '@type': 'Offer', name: 'Corte y barba', price: 32000, priceCurrency: 'COP' },
    { '@type': 'Offer', name: 'Barba', price: 15000, priceCurrency: 'COP' },
    {
      '@type': 'Offer',
      name: 'Corte de niño',
      description: 'hasta 10 años',
      price: 18000,
      priceCurrency: 'COP',
    },
    { '@type': 'Offer', name: 'Cejas', price: 8000, priceCurrency: 'COP' },
  ],
};

export const RESTAURANTE: Negocio = {
  nombre: 'Leña y Totumo',
  whatsapp: '573000000001',
  correo: 'hola@ejemplo.com',
  direccion: 'Kilómetro 0 vía de ejemplo',
  zona: 'a las afueras de Neiva',
  ciudad: 'Neiva',
  departamento: 'Huila',
  horario: {
    dias: {
      lunes: [],
      martes: [],
      miércoles: [],
      jueves: [],
      viernes: ASADO,
      sábado: ASADO,
      domingo: ASADO,
    },
    festivos: ASADO,
    abiertoAhora: true,
  },
  buscadores: {
    tipo: 'Restaurant',
    otros: { servesCuisine: 'Asado huilense', acceptsReservations: true },
  },
  imagenRedes: {
    ruta: '/redes.jpg',
    ancho: 1200,
    alto: 630,
    alt: 'Horno de barro encendido, de noche',
  },
  iconos: [{ rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' }],
};

export const PRECIOS_RESTAURANTE: readonly Precio[] = [
  { id: 'asado', nombre: 'Asado huilense', detalle: 'con insulso, arepa y yuca', precio: 34000 },
  { id: 'compartir', nombre: 'Asado para compartir', detalle: 'para 3 personas', precio: 95000 },
  { id: 'costilla', nombre: 'Costilla al horno de leña', detalle: null, precio: 36000 },
  { id: 'sancocho', nombre: 'Sancocho de gallina', detalle: 'solo los domingos', precio: 32000 },
  { id: 'infantil', nombre: 'Plato infantil', detalle: null, precio: 18000 },
  { id: 'envueltos', nombre: 'Envueltos de maíz', detalle: '2 unidades', precio: 8000 },
  { id: 'cholupa', nombre: 'Jugo de cholupa', detalle: null, precio: 9000 },
  { id: 'limonada', nombre: 'Limonada de panela', detalle: 'la jarra', precio: 16000 },
];

function plato(name: string, price: number, description?: string) {
  return {
    '@type': 'MenuItem',
    name,
    ...(description === undefined ? {} : { description }),
    offers: { '@type': 'Offer', price, priceCurrency: 'COP' },
  };
}

export const JSONLD_RESTAURANTE = {
  '@context': 'https://schema.org',
  '@type': 'Restaurant',
  name: 'Leña y Totumo',
  url: 'https://ejemplo.com/',
  image: 'https://ejemplo.com/redes.jpg',
  telephone: '+573000000001',
  priceRange: '$8.000 a $95.000',
  currenciesAccepted: 'COP',
  address: {
    '@type': 'PostalAddress',
    streetAddress: 'Kilómetro 0 vía de ejemplo',
    addressLocality: 'Neiva',
    addressRegion: 'Huila',
    addressCountry: 'CO',
  },
  servesCuisine: 'Asado huilense',
  acceptsReservations: true,
  openingHoursSpecification: [
    {
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: ['Friday', 'Saturday', 'Sunday', 'PublicHolidays'],
      opens: '11:30',
      closes: '17:00',
    },
  ],
  hasMenu: {
    '@type': 'Menu',
    hasMenuItem: [
      plato('Asado huilense', 34000, 'con insulso, arepa y yuca'),
      plato('Asado para compartir', 95000, 'para 3 personas'),
      plato('Costilla al horno de leña', 36000),
      plato('Sancocho de gallina', 32000, 'solo los domingos'),
      plato('Plato infantil', 18000),
      plato('Envueltos de maíz', 8000, '2 unidades'),
      plato('Jugo de cholupa', 9000),
      plato('Limonada de panela', 16000, 'la jarra'),
    ],
  },
};

/** Como nace un sitio: solo el nombre. */
export const VACIO: Negocio = {
  nombre: 'Negocio sin datos',
  whatsapp: null,
  correo: null,
  direccion: null,
  zona: null,
  ciudad: null,
  departamento: null,
  horario: null,
  buscadores: null,
  imagenRedes: null,
  iconos: [],
};
