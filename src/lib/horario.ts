// Horario del negocio. Funciones puras y sin dependencias: sirven igual en el
// build y en el navegador, y no dependen de la zona horaria de quien mira.

const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'] as const;

export type Dia = (typeof DIAS)[number];

/** Horas de Colombia, HH:MM de 24 horas. Si `cierra` es menor que `abre`, cierra al día siguiente. */
export interface Franja {
  abre: string;
  cierra: string;
}

export interface Horario {
  /** Una lista vacía es un día cerrado. */
  dias: Record<Dia, readonly Franja[]>;
  /** null: el sitio no dice nada de los festivos. Lista vacía: cerrado. */
  festivos: readonly Franja[] | null;
  /** Muestra «Abierto ahora» o cuándo abre. Exige decir qué pasa en festivos. */
  abiertoAhora: boolean;
}

export interface FilaHorario {
  dias: string;
  horas: string;
  cerrado: boolean;
}

const MESES = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];
const MINUTO_MS = 60_000;
const DIA_MS = 86_400_000;
/** Colombia está en UTC-5 todo el año. */
const DESFASE_COLOMBIA_MS = 5 * 3_600_000;
/** Hasta dónde se busca la próxima apertura: en un año siempre cae algún festivo. */
const TOPE_DIAS = 366;

/** Las horas HH:MM se comparan como texto: siempre llevan dos dígitos. */
function pasaDeMedianoche({ abre, cierra }: Franja): boolean {
  return cierra < abre;
}

function enCifras({ abre, cierra }: Franja): string {
  return `${abre}-${cierra}`;
}

/** Detiene el build si el horario está mal escrito, y dice qué corregir. */
export function validarHorario(horario: Horario): void {
  for (const dia of DIAS) {
    validarFranjas(`El horario del ${dia}`, horario.dias[dia]);
  }
  if (horario.festivos !== null) {
    validarFranjas('El horario de los festivos', horario.festivos);
  }

  // Con los festivos no se revisa el cruce: caen en cualquier día, y estadoEn
  // une la noche de la víspera con las horas del festivo.
  for (const [indice, dia] of DIAS.entries()) {
    const siguiente = DIAS[(indice + 1) % DIAS.length];
    const ultima = horario.dias[dia].at(-1);
    const primera = horario.dias[siguiente].at(0);
    if (ultima && primera && pasaDeMedianoche(ultima) && ultima.cierra > primera.abre) {
      throw new Error(
        `El horario del ${dia} tiene la franja ${enCifras(ultima)}, que se cruza con la del ${siguiente}, ${enCifras(primera)}. Corrige el cierre del ${dia} o la apertura del ${siguiente}.`,
      );
    }
  }

  if (![...Object.values(horario.dias), horario.festivos ?? []].some(({ length }) => length > 0)) {
    throw new Error(
      'El horario no tiene ningún día abierto. Escribe al menos una franja en un día de la semana o en los festivos.',
    );
  }
  if (horario.abiertoAhora && horario.festivos === null) {
    throw new Error(
      'El horario de los festivos no está definido (festivos: null) y abiertoAhora está en true. Escribe sus franjas, deja la lista vacía si el negocio cierra, o pon abiertoAhora en false.',
    );
  }
}

function validarFranjas(quien: string, franjas: readonly Franja[]): void {
  for (const { abre, cierra } of franjas) {
    for (const hora of [abre, cierra]) {
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(hora)) {
        throw new Error(
          `${quien} tiene una hora mal escrita: ${JSON.stringify(hora)}. Va como HH:MM de 24 horas, de 00:00 a 23:59, por ejemplo 09:00.`,
        );
      }
    }
    if (abre === cierra) {
      throw new Error(
        `${quien} abre y cierra a la misma hora, ${abre}. Corrige una de las dos o, si está cerrado, deja la lista vacía.`,
      );
    }
  }

  for (const [indice, franja] of franjas.slice(1).entries()) {
    const anterior = franjas[indice];
    const par = `${enCifras(anterior)} y ${enCifras(franja)}`;
    if (franja.abre < anterior.abre) {
      throw new Error(
        `${quien} tiene las franjas desordenadas: ${par}. Escríbelas en el orden en que abren.`,
      );
    }
    if (pasaDeMedianoche(anterior)) {
      throw new Error(
        `${quien} tiene la franja ${enCifras(anterior)}, que pasa de medianoche y no es la última del día. Corrige su hora de cierre o quita las que siguen.`,
      );
    }
    if (franja.abre < anterior.cierra) {
      throw new Error(`${quien} tiene dos franjas que se cruzan: ${par}. Corrige sus horas.`);
    }
    if (franja.abre === anterior.cierra) {
      throw new Error(`${quien} tiene dos franjas que se tocan: ${par}. Únelas en una sola.`);
    }
  }
}

/** De HH:MM de 24 horas a «9:00 a. m.», con espacios duros para que no se parta en dos líneas. */
export function formatoHora(hora: string): string {
  const [horas, minutos] = hora.split(':');
  const valor = Number(horas);
  return `${valor % 12 || 12}:${minutos}\u00a0${valor < 12 ? 'a' : 'p'}.\u00a0m.`;
}

/** «A», «A y B» o «A, B y C». */
function enLista(partes: readonly string[]): string {
  const ultima = partes[partes.length - 1];
  return partes.length === 1 ? ultima : `${partes.slice(0, -1).join(', ')} y ${ultima}`;
}

function textoFranjas(franjas: readonly Franja[]): string {
  if (franjas.length === 0) return 'Cerrado';
  return enLista(
    franjas.map(({ abre, cierra }) => `${formatoHora(abre)} a ${formatoHora(cierra)}`),
  );
}

/**
 * Horario en texto: une los días seguidos con las mismas franjas. Primero las
 * filas abiertas, en el orden de la semana, y después las cerradas.
 */
export function horarioAgrupado({ dias, festivos }: Horario): FilaHorario[] {
  const grupos: Array<{ nombres: string[]; horas: string; cerrado: boolean }> = [];
  for (const dia of DIAS) {
    const horas = textoFranjas(dias[dia]);
    const anterior = grupos.at(-1);
    if (anterior?.horas === horas) anterior.nombres.push(dia);
    else grupos.push({ nombres: [dia], horas, cerrado: dias[dia].length === 0 });
  }

  const filas = grupos.map(({ nombres, horas, cerrado }) => ({
    partes: nombres.length > 2 ? [`${nombres[0]} a ${nombres.at(-1)}`] : nombres,
    horas,
    cerrado,
  }));
  if (festivos !== null) {
    const horas = textoFranjas(festivos);
    const igual = filas.findLast((fila) => fila.horas === horas);
    if (igual) igual.partes.push('festivos');
    else filas.push({ partes: ['festivos'], horas, cerrado: festivos.length === 0 });
  }

  return [...filas.filter(({ cerrado }) => !cerrado), ...filas.filter(({ cerrado }) => cerrado)].map(
    ({ partes, horas, cerrado }) => {
      const texto = enLista(partes);
      return { dias: texto.charAt(0).toUpperCase() + texto.slice(1), horas, cerrado };
    },
  );
}

function fechaTexto(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

function alLunes(ms: number): number {
  return ms + ((8 - new Date(ms).getUTCDay()) % 7) * DIA_MS;
}

/** Domingo de Pascua del calendario gregoriano. */
function pascua(anio: number): number {
  const a = anio % 19;
  const b = Math.floor(anio / 100);
  const c = anio % 100;
  const h =
    (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const resto = h + l - 7 * Math.floor((a + 11 * h + 22 * l) / 451) + 114;
  return Date.UTC(anio, Math.floor(resto / 31) - 1, (resto % 31) + 1);
}

/** Festivos de Colombia como fechas AAAA-MM-DD, en orden. */
export function festivosColombia(anio: number): string[] {
  const dia = (mes: number, numero: number): number => Date.UTC(anio, mes - 1, numero);
  const fijos = [dia(1, 1), dia(5, 1), dia(7, 20), dia(8, 7), dia(12, 8), dia(12, 25)];
  const trasladados = [
    dia(1, 6),
    dia(3, 19),
    dia(6, 29),
    // El 9 de julio es festivo desde 2026, por la Ley 2578 de ese año. Hay una
    // demanda en la Corte Constitucional: si la tumba, se borra esta línea.
    ...(anio >= 2026 ? [dia(7, 9)] : []),
    dia(8, 15),
    dia(10, 12),
    dia(11, 1),
    dia(11, 11),
  ].map(alLunes);
  const domingo = pascua(anio);
  const dePascua = [-3, -2, 43, 64, 71].map((dias) => domingo + dias * DIA_MS);
  // Dos festivos pueden caer el mismo lunes: la fecha va una sola vez.
  return [...new Set([...fijos, ...trasladados, ...dePascua].map(fechaTexto))].sort();
}

function nombreDia(ms: number): Dia {
  return DIAS[(new Date(ms).getUTCDay() + 6) % 7];
}

function franjasDe({ dias, festivos }: Horario, dia: number): readonly Franja[] {
  const fecha = fechaTexto(dia);
  if (festivos !== null && festivosColombia(Number(fecha.slice(0, 4))).includes(fecha)) {
    return festivos;
  }
  return dias[nombreDia(dia)];
}

function minutosDe(hora: string): number {
  const [horas, minutos] = hora.split(':').map(Number);
  return horas * 60 + minutos;
}

/** Las franjas con su fecha, desde las de ayer: una puede seguir abierta hoy. */
function* franjasDesdeAyer(
  horario: Horario,
  hoy: number,
): Generator<{ abre: number; cierra: number }> {
  for (let dias = -1; dias <= TOPE_DIAS; dias += 1) {
    const dia = hoy + dias * DIA_MS;
    for (const franja of franjasDe(horario, dia)) {
      const diaCierre = pasaDeMedianoche(franja) ? dia + DIA_MS : dia;
      yield {
        abre: dia + minutosDe(franja.abre) * MINUTO_MS,
        cierra: diaCierre + minutosDe(franja.cierra) * MINUTO_MS,
      };
    }
  }
}

/** La hora de un instante con su artículo: «las 5:00 p. m.» o «la 1:00 p. m.». */
function horaConArticulo(ms: number): string {
  const hora = formatoHora(new Date(ms).toISOString().slice(11, 16));
  return `${hora.startsWith('1:') ? 'la' : 'las'} ${hora}`;
}

function cuandoAbre(abre: number, hoy: number): string {
  const dias = Math.floor((abre - hoy) / DIA_MS);
  if (dias === 0) return 'hoy';
  if (dias === 1) return 'mañana';
  if (dias < 7) return `el ${nombreDia(abre)}`;
  const fecha = new Date(abre);
  return `el ${nombreDia(abre)} ${fecha.getUTCDate()} de ${MESES[fecha.getUTCMonth()]}`;
}

/** Si el negocio está abierto en ese instante, y hasta cuándo o cuándo abre. */
export function estadoEn(horario: Horario, instante: Date): { abierto: boolean; texto: string } {
  // La hora de Colombia se lee como si fuera UTC: así no cuenta la zona del equipo.
  const ahora = instante.getTime() - DESFASE_COLOMBIA_MS;
  const hoy = Math.floor(ahora / DIA_MS) * DIA_MS;

  let cierre: number | null = null;
  for (const { abre, cierra } of franjasDesdeAyer(horario, hoy)) {
    if (cierre !== null) {
      // Ya está abierto: las franjas que siguen sin pausa corren la hora de cerrar.
      if (abre > cierre) break;
      cierre = Math.max(cierre, cierra);
    } else if (abre > ahora) {
      return {
        abierto: false,
        texto: `Cerrado ahora. Abrimos ${cuandoAbre(abre, hoy)} a ${horaConArticulo(abre)}`,
      };
    } else if (cierra > ahora) {
      cierre = cierra;
    }
  }
  return cierre === null
    ? { abierto: false, texto: 'Cerrado ahora.' }
    : { abierto: true, texto: `Abierto ahora, hasta ${horaConArticulo(cierre)}` };
}
