/** Un número mal escrito abre un chat que no existe: por eso detiene el build. */
export function validarWhatsapp(numero: string): void {
  if (!/^57\d{10}$/.test(numero)) {
    throw new Error(
      `El número de WhatsApp ${JSON.stringify(numero)} está mal escrito. Va con el 57 y los diez dígitos del celular, sin +, espacios ni guiones, por ejemplo 573000000001.`,
    );
  }
}

export function enlaceWhatsApp(numero: string, mensaje: string): string {
  return `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`;
}

/** El número como se lee en Colombia, sin el 57: `300 000 0001`. */
export function whatsappVisible(numero: string): string {
  return `${numero.slice(2, 5)} ${numero.slice(5, 8)} ${numero.slice(8)}`;
}
