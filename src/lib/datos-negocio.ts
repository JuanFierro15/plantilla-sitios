// La forma de los datos del negocio y su revisión: un dato mal escrito detiene
// el build y el mensaje dice qué corregir.
import { validarWhatsapp } from './contacto.ts';
import { validarHorario, type Horario } from './horario.ts';

export interface Negocio {
  nombre: string;
  /** Con el 57 y sin espacios: '573001234567'. */
  whatsapp: string | null;
  correo: string | null;
  direccion: string | null;
  /** Una referencia para llegar, como «a las afueras de Neiva». Sale en la página, no en los buscadores. */
  zona: string | null;
  ciudad: string | null;
  departamento: string | null;
  horario: Horario | null;
  /** Lo que leen los buscadores. Con null, el sitio no lleva JSON-LD. */
  buscadores: {
    /** Un tipo de negocio de schema.org: 'BarberShop', 'Restaurant', 'Dentist'… */
    tipo: string;
    /** Otras propiedades de schema.org, tal cual: { servesCuisine: 'Asado huilense' }. */
    otros: Record<string, unknown>;
  } | null;
  /** La imagen al compartir el enlace, en public/, con sus medidas en px. */
  imagenRedes: ImagenRedes | null;
  /** Una etiqueta <link> por ícono, con su archivo en public/. */
  iconos: readonly Icono[];
}

export interface ImagenRedes {
  ruta: string;
  ancho: number;
  alto: number;
  alt: string;
}

export interface Icono {
  rel: string;
  href: string;
  type?: string;
  sizes?: string;
}

const TEXTOS_OPCIONALES = [
  'whatsapp',
  'correo',
  'direccion',
  'zona',
  'ciudad',
  'departamento',
] as const;

function errorEn(campo: string, problema: string): Error {
  return new Error(`src/lib/negocio.ts, campo "${campo}": ${problema}`);
}

function validarTexto(campo: string, valor: unknown, siFalta: string): void {
  if (typeof valor !== 'string' || valor === '' || valor !== valor.trim()) {
    throw errorEn(
      campo,
      `${JSON.stringify(valor)} no sirve. Va un texto sin espacios al inicio ni al final; ${siFalta}.`,
    );
  }
}

function validarRuta(campo: string, valor: string): void {
  validarTexto(campo, valor, 'este dato es obligatorio');
  if (!/^\/(?!\/)/.test(valor)) {
    throw errorEn(
      campo,
      `${JSON.stringify(valor)} no sirve. Va la ruta del archivo dentro de public/, empezando por /, por ejemplo /redes.jpg.`,
    );
  }
}

/** Corre la revisión de otro módulo y le agrega al error dónde está el dato. */
function revisarCon(campo: string, revisar: () => void): void {
  try {
    revisar();
  } catch (error) {
    throw errorEn(campo, (error as Error).message);
  }
}

/** Un buscador descarta la ficha si trae propiedades vacías. */
function validarOtros(campo: string, valor: unknown): void {
  if (typeof valor === 'string') {
    validarTexto(campo, valor, 'si el dato falta, quita la propiedad');
  } else if (valor === undefined || typeof valor === 'object') {
    const partes = Object.entries(valor ?? {});
    if (partes.length === 0) {
      throw errorEn(campo, 'está vacío. Si el dato falta, quita la propiedad.');
    }
    for (const [clave, parte] of partes) validarOtros(`${campo}.${clave}`, parte);
  }
}

/** Detiene el build si un dato del negocio está mal escrito, y dice cuál y cómo va. */
export function validarNegocio(negocio: Negocio): void {
  validarTexto('nombre', negocio.nombre, 'el nombre es obligatorio y no puede ir en null');
  for (const campo of TEXTOS_OPCIONALES) {
    if (negocio[campo] !== null) {
      validarTexto(campo, negocio[campo], 'si el dato falta, va null, sin comillas');
    }
  }

  const { whatsapp, correo, horario, buscadores, imagenRedes, iconos } = negocio;
  if (whatsapp !== null) revisarCon('whatsapp', () => validarWhatsapp(whatsapp));
  if (correo !== null && !/^[\w.+-]+@[a-z\d-]+(?:\.[a-z\d-]+)+$/i.test(correo)) {
    throw errorEn(
      'correo',
      `${JSON.stringify(correo)} está mal escrito. Va completo y sin tildes, por ejemplo hola@ejemplo.com.`,
    );
  }
  if (horario !== null) revisarCon('horario', () => validarHorario(horario));

  if (buscadores !== null) {
    validarTexto(
      'buscadores.tipo',
      buscadores.tipo,
      'si el sitio no lleva datos para buscadores, "buscadores" va en null',
    );
    for (const [clave, valor] of Object.entries(buscadores.otros)) {
      validarOtros(`buscadores.otros.${clave}`, valor);
    }
  }

  if (imagenRedes !== null) {
    validarRuta('imagenRedes.ruta', imagenRedes.ruta);
    validarTexto('imagenRedes.alt', imagenRedes.alt, 'di qué se ve en la imagen');
    for (const medida of ['ancho', 'alto'] as const) {
      if (!Number.isInteger(imagenRedes[medida]) || imagenRedes[medida] < 1) {
        throw errorEn(
          `imagenRedes.${medida}`,
          `${JSON.stringify(imagenRedes[medida])} no sirve. Va un número entero de píxeles, sin comillas, por ejemplo 1200.`,
        );
      }
    }
  }

  for (const [indice, icono] of iconos.entries()) {
    const campo = `iconos, posición ${indice + 1}`;
    validarTexto(`${campo}, rel`, icono.rel, 'este dato es obligatorio');
    validarRuta(`${campo}, href`, icono.href);
    for (const opcional of ['type', 'sizes'] as const) {
      if (icono[opcional] !== undefined) {
        validarTexto(`${campo}, ${opcional}`, icono[opcional], 'si el dato falta, quita el campo');
      }
    }
  }
}
