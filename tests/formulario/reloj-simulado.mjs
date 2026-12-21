// Reloj para las pruebas de scripts: cada `new Date()` sin argumentos (y
// `Date.now()`) toma el siguiente instante de FAKE_FECHAS; el último se repite.
const instantes = JSON.parse(process.env.FAKE_FECHAS ?? '[]').map((texto) => Date.parse(texto));
const DateReal = globalThis.Date;
let indice = 0;

function siguiente() {
  if (instantes.length === 0) return DateReal.now();
  const valor = instantes[Math.min(indice, instantes.length - 1)];
  indice += 1;
  return valor;
}

class DateSimulada extends DateReal {
  constructor(...args) {
    if (args.length === 0) {
      super(siguiente());
    } else {
      super(...args);
    }
  }

  static now() {
    return siguiente();
  }
}

globalThis.Date = DateSimulada;
