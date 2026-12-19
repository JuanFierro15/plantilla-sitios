const valorDemo = process.env.SITIO_DEMO ?? '';

if (valorDemo !== '' && valorDemo !== '0' && valorDemo !== '1') {
  console.warn(
    `Aviso: SITIO_DEMO="${valorDemo}" no es un valor reconocido; se ignora y el modo demo queda desactivado.`,
  );
}

export const esDemo: boolean = valorDemo === '1';
