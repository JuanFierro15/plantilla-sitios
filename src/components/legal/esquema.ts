import { z } from 'astro/zod';
import { DOCUMENTOS, fechaValida } from '../../lib/legal.ts';

export const esquemaLegal = z.object({
  titulo: z
    .string()
    .refine((valor) => valor.trim().length > 0, { message: 'El título no puede estar vacío.' }),
  documento: z.enum(DOCUMENTOS, {
    message: 'El documento debe ser terminos, datos-personales, cookies, reembolso o aviso-privacidad.',
  }),
  version: z.number().int().positive({ message: 'La versión debe ser un entero mayor que 0.' }),
  vigencia: z.preprocess(
    (valor) => {
      if (valor instanceof Date && !Number.isNaN(valor.getTime())) {
        return valor.toISOString().slice(0, 10);
      }
      return valor;
    },
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, { message: 'La vigencia debe tener el formato AAAA-MM-DD.' })
      .refine(fechaValida, { message: 'La vigencia debe ser una fecha real del calendario.' }),
  ),
  borrador: z.boolean({ message: 'El campo borrador debe ser true o false.' }),
});
