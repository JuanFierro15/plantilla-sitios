// Configuración de SEO del sitio. Al crear un cliente nuevo, cambia estos tres
// campos: la revisión del build valida con ellos el h1 y el título de la
// página de inicio.
export interface ConfiguracionSeo {
  /** Servicio principal del negocio, en palabras que la gente busca. */
  servicio: string;
  /** Otras formas aceptadas del mismo servicio. */
  variantes: string[];
  /** Ciudad del negocio, o null si no es un negocio local. */
  ciudad: string | null;
}

export const configuracionSeo: ConfiguracionSeo = {
  servicio: 'sitios web',
  variantes: ['sitio web', 'páginas web', 'página web'],
  ciudad: 'Neiva',
};
