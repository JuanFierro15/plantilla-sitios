const LARGO_MAXIMO = 40;

/** El nombre del negocio como nombre de archivo y de imagen de Docker. */
export function identificador(nombre) {
  const texto = nombre
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, LARGO_MAXIMO)
    .replace(/^-|-$/g, '');
  if (texto === '') {
    throw new Error(
      `El nombre del negocio ("${nombre}") no tiene letras ni números para nombrar el paquete: corrígelo en src/lib/negocio.ts.`,
    );
  }
  return texto;
}
