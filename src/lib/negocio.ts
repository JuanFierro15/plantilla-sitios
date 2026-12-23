// Cada cliente pone aquí su nombre comercial.
export const negocio = { nombre: 'Nombre del negocio' } as const;

/**
 * Solo va en `true` en un sitio de muestra con un negocio ficticio: ninguna
 * página se indexa y el pie lo avisa. En el sitio de un cliente queda en `false`.
 */
export const SITIO_DE_MUESTRA: boolean = false;
