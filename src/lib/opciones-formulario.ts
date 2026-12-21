import { readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Opciones del formulario (casillas y servicios). Solo las pruebas definen
 * FORMULARIO_ORIGEN_PRUEBAS para compilar con otro archivo sin tocar el del
 * repositorio. El sitio final (SITIO_FINAL=1) siempre usa el archivo real, el
 * mismo con que scripts/vigentes.mjs escribe vigentes.json.
 */
export function opcionesFormulario(): {
  casillas: { terminos: string; datos: string; publicidad: string };
  servicios: Record<string, string>;
} {
  const origenPruebas = process.env.FORMULARIO_ORIGEN_PRUEBAS;
  const ruta =
    process.env.SITIO_FINAL !== '1' &&
    origenPruebas !== undefined &&
    origenPruebas.trim() !== ''
      ? path.resolve(process.cwd(), origenPruebas)
      : path.resolve(process.cwd(), 'src', 'lib', 'formulario.json');
  return JSON.parse(readFileSync(ruta, 'utf8')) as {
    casillas: { terminos: string; datos: string; publicidad: string };
    servicios: Record<string, string>;
  };
}
