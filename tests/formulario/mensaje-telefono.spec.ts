import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';

// El ejemplo es un número inventado: el de un negocio real saldría en el sitio
// de cada cliente.
const MENSAJE = 'Escribe un teléfono válido, por ejemplo 300 000 0000.';

for (const archivo of [
  'src/components/formulario/Formulario.astro',
  'servidor/privado/src/ValidadorSolicitud.php',
]) {
  test(`El error del teléfono usa un número inventado: ${archivo}`, () => {
    const mensajes = readFileSync(archivo, 'utf8').match(/Escribe un teléfono válido[^'"]*/g);
    expect(mensajes).toEqual([MENSAJE]);
  });
}
