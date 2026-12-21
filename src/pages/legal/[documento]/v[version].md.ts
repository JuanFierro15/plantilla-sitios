import type { APIRoute } from 'astro';
import { cargarVersionesLegales } from '../../../components/legal/coleccion.ts';
import {
  DOCUMENTOS_CON_PAGINA,
  documentosPublicados,
  fechaLegalDelBuild,
  versionesPublicadas,
} from '../../../lib/legal.ts';

export const prerender = true;

export async function getStaticPaths() {
  const grupos = await cargarVersionesLegales();
  const fecha = fechaLegalDelBuild();
  const publicados = documentosPublicados();
  return DOCUMENTOS_CON_PAGINA.filter((documento) => publicados.includes(documento)).flatMap(
    (documento) =>
      versionesPublicadas(documento, grupos.get(documento) ?? [], fecha).map((entrada) => ({
        params: { documento, version: String(entrada.version) },
        props: { contenido: entrada.contenido },
      })),
  );
}

export const GET: APIRoute = ({ props }) => {
  const { contenido } = props as { contenido: string };
  return new Response(contenido, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
    },
  });
};
