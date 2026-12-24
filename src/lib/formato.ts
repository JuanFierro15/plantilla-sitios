/** Formato `$34.000` para un valor entero en pesos. */
export function formatoPesos(valor: number): string {
  // Intl con es-CO deja un espacio después de "$".
  return `$${String(valor).replace(/\B(?=(?:\d{3})+$)/g, '.')}`;
}
