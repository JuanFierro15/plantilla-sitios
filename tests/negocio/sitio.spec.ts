// Sobre los datos reales del repositorio: cuida el sitio de cada cliente.
import { test, expect, type Page } from '@playwright/test';
import { negocio } from '../../src/lib/negocio.ts';

/** Carga la imagen en el navegador. Con un archivo que falta o está dañado da null. */
function medir(page: Page, ruta: string): Promise<{ ancho: number; alto: number } | null> {
  return page.evaluate(
    (src) =>
      new Promise<{ ancho: number; alto: number } | null>((resolve) => {
        const imagen = new Image();
        imagen.onload = () => resolve({ ancho: imagen.naturalWidth, alto: imagen.naturalHeight });
        imagen.onerror = () => resolve(null);
        imagen.src = src;
      }),
    ruta,
  );
}

test('T1. La imagen para redes existe y mide lo que dicen los datos', async ({ page }) => {
  const { imagenRedes } = negocio;
  test.skip(imagenRedes === null, 'El sitio no tiene imagen para redes.');
  await page.goto('/');
  expect(await medir(page, imagenRedes!.ruta), imagenRedes!.ruta).toEqual({
    ancho: imagenRedes!.ancho,
    alto: imagenRedes!.alto,
  });
});

test('T2. Cada ícono existe y es una imagen', async ({ page }) => {
  test.skip(negocio.iconos.length === 0, 'El sitio no tiene íconos.');
  await page.goto('/');
  for (const { href } of negocio.iconos) {
    expect(await medir(page, href), href).not.toBeNull();
  }
});
