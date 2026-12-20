import { getCollection } from 'astro:content';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  DOCUMENTOS,
  normalizarSaltos,
  ordenarVersiones,
  validarVersionesUnicas,
  type DocumentoLegal,
} from '../../lib/legal.ts';

export interface EntradaLegal {
  id: string;
  documento: DocumentoLegal;
  titulo: string;
  version: number;
  vigencia: string;
  borrador: boolean;
  archivo: string;
  contenido: string;
  html: string;
}

let cache: Promise<Map<DocumentoLegal, EntradaLegal[]>> | null = null;

async function cargar(): Promise<Map<DocumentoLegal, EntradaLegal[]>> {
  const entradas = await getCollection('legal');
  const lista: EntradaLegal[] = entradas.map((entrada) => {
    const filePath = entrada.filePath ?? entrada.id;
    const rutaAbsoluta = path.isAbsolute(filePath)
      ? filePath
      : path.resolve(process.cwd(), filePath);
    const contenido = normalizarSaltos(readFileSync(rutaAbsoluta, 'utf8'));
    const renderizado = (entrada as unknown as { rendered?: { html?: string } }).rendered;
    if (typeof renderizado?.html !== 'string') {
      throw new Error(`No se pudo leer el HTML renderizado de ${filePath}.`);
    }
    return {
      id: entrada.id,
      documento: entrada.data.documento,
      titulo: entrada.data.titulo,
      version: entrada.data.version,
      vigencia: entrada.data.vigencia,
      borrador: entrada.data.borrador,
      archivo: filePath.split(path.sep).join('/'),
      contenido,
      html: renderizado.html,
    };
  });

  validarVersionesUnicas(lista);

  const mapa = new Map<DocumentoLegal, EntradaLegal[]>();
  for (const documento of DOCUMENTOS) {
    mapa.set(documento, []);
  }
  for (const entrada of lista) {
    mapa.get(entrada.documento)?.push(entrada);
  }
  for (const [documento, versiones] of mapa) {
    mapa.set(documento, ordenarVersiones(versiones));
  }
  return mapa;
}

export function cargarVersionesLegales(): Promise<Map<DocumentoLegal, EntradaLegal[]>> {
  if (cache === null) {
    cache = cargar();
  }
  return cache;
}
