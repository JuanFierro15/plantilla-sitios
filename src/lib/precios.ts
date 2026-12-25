// Los precios se cambian en precios.json. Aquí se revisa que estén bien
// escritos: si no lo están, el build se detiene y dice qué corregir.
import datosPrecios from './precios.json' with { type: 'json' };

export interface Precio {
  id: string;
  nombre: string;
  detalle: string | null;
  /** Pesos colombianos, entero. */
  precio: number;
  /** Cuánto dura el servicio. Es opcional: si no aplica, el campo no se pone. */
  minutos?: number;
}

const ARCHIVO = 'src/lib/precios.json';
/** Con punto de miles, JSON lee 25.000 como 25 y 999.000 como 999: menos de 1000 se rechaza. */
const PRECIO_MINIMO = 1000;
const OBLIGATORIOS: readonly string[] = ['id', 'nombre', 'detalle', 'precio'];
const CAMPOS = `${OBLIGATORIOS.join(', ')} y, si aplica, minutos`;

function esTextoLimpio(valor: unknown): valor is string {
  return typeof valor === 'string' && valor !== '' && valor === valor.trim();
}

function esId(valor: unknown): valor is string {
  return typeof valor === 'string' && /^[a-z0-9-]+$/.test(valor);
}

function esEnteroDesde(minimo: number, valor: unknown): valor is number {
  return typeof valor === 'number' && Number.isSafeInteger(valor) && valor >= minimo;
}

export function validarPrecios(datos: unknown): Precio[] {
  if (!Array.isArray(datos)) {
    throw new Error(`${ARCHIVO}: los precios deben ser una lista; si no hay, va vacía: [].`);
  }

  const posiciones = new Map<string, number>();
  return datos.map((dato: unknown, indice): Precio => {
    const posicion = indice + 1;
    if (typeof dato !== 'object' || dato === null || Array.isArray(dato)) {
      throw new Error(
        `${ARCHIVO}: el elemento en la posición ${posicion} debe tener los campos ${CAMPOS}.`,
      );
    }
    const elemento = dato as Record<string, unknown>;
    const quien = esId(elemento.id)
      ? `el elemento "${elemento.id}" (posición ${posicion})`
      : `el elemento en la posición ${posicion}`;
    const error = (campo: string, problema: string): Error =>
      new Error(`${ARCHIVO}: ${quien}, campo "${campo}": ${problema}.`);

    // Primero los campos de más: un "precioo" se nombra antes que el "precio" que falta.
    for (const campo of Object.keys(elemento)) {
      if (!OBLIGATORIOS.includes(campo) && campo !== 'minutos') {
        throw error(campo, `ese campo no existe; los campos son ${CAMPOS}`);
      }
    }
    for (const campo of OBLIGATORIOS) {
      if (!Object.hasOwn(elemento, campo)) {
        throw error(campo, 'falta este campo');
      }
    }

    const { id, nombre, detalle, precio, minutos } = elemento;
    if (!esId(id)) {
      throw error('id', 'debe ir en minúsculas sin tilde, solo con letras, dígitos y guiones');
    }
    const repetido = posiciones.get(id);
    if (repetido !== undefined) {
      throw error('id', `está repetido; ya lo usa el elemento en la posición ${repetido}`);
    }
    posiciones.set(id, posicion);
    if (!esTextoLimpio(nombre)) {
      throw error('nombre', 'debe ser un texto, sin espacios al inicio ni al final');
    }
    if (detalle !== null && !esTextoLimpio(detalle)) {
      throw error('detalle', 'debe ser un texto sin espacios al inicio ni al final, o null');
    }
    if (!esEnteroDesde(PRECIO_MINIMO, precio)) {
      throw error(
        'precio',
        `debe ser un número entero desde ${PRECIO_MINIMO}, sin comillas, puntos ni signo de pesos`,
      );
    }
    if (!Object.hasOwn(elemento, 'minutos')) {
      return { id, nombre, detalle, precio };
    }
    if (!esEnteroDesde(1, minutos)) {
      throw error('minutos', 'debe ser un número entero desde 1, sin comillas; si no aplica, quita el campo');
    }
    return { id, nombre, detalle, precio, minutos };
  });
}

export const precios: readonly Precio[] = validarPrecios(datosPrecios);
