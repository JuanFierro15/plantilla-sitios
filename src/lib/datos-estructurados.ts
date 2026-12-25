// El JSON-LD de la portada: lo que leen los buscadores. Sale de los mismos
// datos que la página, así que nada se escribe dos veces.
import type { Negocio } from './datos-negocio.ts';
import { formatoPesos } from './formato.ts';
import type { Dia, Franja, Horario } from './horario.ts';
import type { Precio } from './precios.ts';

const MONEDA = 'COP';

const DIAS_EN_INGLES: Record<Dia, string> = {
  lunes: 'Monday',
  martes: 'Tuesday',
  miércoles: 'Wednesday',
  jueves: 'Thursday',
  viernes: 'Friday',
  sábado: 'Saturday',
  domingo: 'Sunday',
};

/** FoodEstablishment y sus subtipos en schema.org: los únicos que admiten hasMenu. */
const TIPOS_DE_COMIDA: readonly string[] = [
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
];

function direccionEstructurada({ direccion, ciudad, departamento }: Negocio) {
  if (direccion === null && ciudad === null && departamento === null) return null;
  return {
    '@type': 'PostalAddress',
    ...(direccion !== null && { streetAddress: direccion }),
    ...(ciudad !== null && { addressLocality: ciudad }),
    ...(departamento !== null && { addressRegion: departamento }),
    addressCountry: 'CO',
  };
}

/** Una entrada por franja, con todos los días que la tienen. Lo cerrado no aparece. */
function horarioEstructurado({ dias, festivos }: Horario) {
  const porDia: Array<[string, readonly Franja[]]> = [
    ...(Object.keys(DIAS_EN_INGLES) as Dia[]).map((dia): [string, readonly Franja[]] => [
      DIAS_EN_INGLES[dia],
      dias[dia],
    ]),
    ['PublicHolidays', festivos ?? []],
  ];

  const entradas = new Map<string, { dayOfWeek: string[]; opens: string; closes: string }>();
  for (const [dia, franjas] of porDia) {
    for (const { abre, cierra } of franjas) {
      const clave = `${abre}-${cierra}`;
      const entrada = entradas.get(clave) ?? { dayOfWeek: [], opens: abre, closes: cierra };
      entrada.dayOfWeek.push(dia);
      entradas.set(clave, entrada);
    }
  }
  return [...entradas.values()].map((entrada) => ({
    '@type': 'OpeningHoursSpecification',
    ...entrada,
  }));
}

function preciosEstructurados(tipo: string, precios: readonly Precio[]): Record<string, unknown> {
  const valores = precios.map(({ precio }) => precio);
  const menor = formatoPesos(Math.min(...valores));
  const mayor = formatoPesos(Math.max(...valores));
  const comunes = {
    priceRange: menor === mayor ? menor : `${menor} a ${mayor}`,
    currenciesAccepted: MONEDA,
  };

  const nombrar = ({ nombre, detalle }: Precio) => ({
    name: nombre,
    ...(detalle !== null && { description: detalle }),
  });
  if (TIPOS_DE_COMIDA.includes(tipo)) {
    return {
      ...comunes,
      hasMenu: {
        '@type': 'Menu',
        hasMenuItem: precios.map((elemento) => ({
          '@type': 'MenuItem',
          ...nombrar(elemento),
          offers: { '@type': 'Offer', price: elemento.precio, priceCurrency: MONEDA },
        })),
      },
    };
  }
  return {
    ...comunes,
    // Sin itemOffered: habría que decir si es un servicio o un producto, y aquí no se sabe.
    makesOffer: precios.map((elemento) => ({
      '@type': 'Offer',
      ...nombrar(elemento),
      price: elemento.precio,
      priceCurrency: MONEDA,
    })),
  };
}

/** Con `buscadores` en null no hay JSON-LD. Cada dato que falta quita su propiedad. */
export function datosEstructurados(
  negocio: Negocio,
  precios: readonly Precio[],
  sitio: URL | undefined,
): Record<string, unknown> | null {
  const { buscadores, imagenRedes, whatsapp, horario } = negocio;
  if (buscadores === null) return null;
  const direccion = direccionEstructurada(negocio);
  return {
    ...buscadores.otros,
    '@context': 'https://schema.org',
    '@type': buscadores.tipo,
    name: negocio.nombre,
    // Una dirección relativa no le sirve a un buscador: sin sitio, no van.
    ...(sitio && { url: new URL('/', sitio).href }),
    ...(sitio && imagenRedes && { image: new URL(imagenRedes.ruta, sitio).href }),
    ...(whatsapp !== null && { telephone: `+${whatsapp}` }),
    ...(direccion && { address: direccion }),
    ...(horario && { openingHoursSpecification: horarioEstructurado(horario) }),
    ...(precios.length > 0 && preciosEstructurados(buscadores.tipo, precios)),
  };
}
