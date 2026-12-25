// Los datos del negocio: cada cliente pone aquí los suyos, y la página, las
// etiquetas para redes y los buscadores salen de ellos. Un dato que el cliente
// no tiene va en null, y su pieza no sale. Los precios van en precios.json.
// Lo cargan scripts de Node: aquí solo se importan tipos.
import type { Negocio } from './datos-negocio.ts';

export const negocio: Negocio = {
  nombre: 'Nombre del negocio',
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

/**
 * Solo va en `true` en un sitio de muestra con un negocio ficticio: ninguna
 * página se indexa y el pie lo avisa. En el sitio de un cliente queda en `false`.
 */
export const SITIO_DE_MUESTRA: boolean = false;
