import { test, expect } from '@playwright/test';
import path from 'node:path';
import {
  AGRUPA,
  COMPOSE,
  PRINCIPAL,
  PUERTO,
  SITIOS,
  VERSIONES,
  paqueteDe,
  textoDeVersion,
} from '../../scripts/probar-cuenta.mjs';
import { CARPETA_PRIVADA, CASA, RAIZ_WEB } from '../../scripts/probar-paquete.mjs';
import {
  enElProyecto,
  llenarFormulario,
  pedirCruda,
  sha256,
  subidas,
} from '../paquete/ayudas.ts';

// Dos dominios adicionales al lado del sitio principal, en la misma cuenta. Los
// levanta y los baja scripts/probar-cuenta.mjs, con la versión 1 publicada.

type Sitio = (typeof SITIOS)[number];
type Alojado = Pick<Sitio, 'dominio' | 'carpetas'>;

const { compose, cuenta, mysql } = enElProyecto(COMPOSE);
const TODOS: Alojado[] = [PRINCIPAL, ...SITIOS];
const [CORTO, LARGO] = SITIOS;
// Cada sitio con el otro, en los dos sentidos.
const PAREJAS = [
  [CORTO, LARGO],
  [LARGO, CORTO],
];

const pedir = (sitio: Alojado, ruta: string) =>
  pedirCruda(ruta, { dominio: sitio.dominio, puerto: PUERTO });

function sql(consulta: string, base: string): string {
  const { estado, salida, error } = mysql(consulta, 'root', 'root_pruebas', base);
  expect(estado, `${consulta}\n${error}`).toBe(0);
  return salida.trim();
}

/**
 * Deja una solicitud en cada base que no tenga ninguna. En la suite completa ya
 * están las de C2; esto permite correr sola cualquiera de las demás pruebas.
 */
function asegurarSolicitudes(): void {
  for (const { base } of SITIOS) {
    sql(
      `INSERT INTO solicitudes (radicado, creada_utc, tipo, servicio)
       SELECT 'ENSAYO', UTC_TIMESTAMP(), 'pqr', 'pqr' FROM DUAL
       WHERE NOT EXISTS (SELECT 1 FROM solicitudes)`,
      base,
    );
  }
}

/** Todos los datos de la base y su estructura. */
function volcado(base: string): string {
  const { estado, salida, error } = compose(
    'exec',
    '-T',
    'db',
    'mysqldump',
    '-uroot',
    '-proot_pruebas',
    '--skip-comments',
    '--order-by-primary',
    base,
  );
  expect(estado, error).toBe(0);
  expect(salida).toContain('INSERT INTO `solicitudes`');
  return salida;
}

/** Contenido, permisos, dueño y fecha de cada archivo y carpeta del sitio. */
function archivosDe(sitio: Alojado): string[] {
  // Los dominios adicionales están dentro de la carpeta del principal.
  const buscar = `find ${sitio.carpetas.sitio} -path ${AGRUPA} -prune -o`;
  const lineas = cuenta(
    `${buscar} -printf '%p %y %m %u %T@\\n'; ${buscar} -type f -exec sha256sum {} +`,
  ).split('\n');
  expect(lineas.some((linea) => linea.includes(`${sitio.carpetas.web}/index.html`))).toBe(true);
  return lineas.sort();
}

/** Todo lo que no puede cambiar en un sitio cuando se trabaja en otro. */
async function foto(sitio: Alojado) {
  const respuestas: Record<string, string> = {};
  for (const ruta of ['/', '/legal/terminos/', '/legal/terminos/v1.md', '/api/solicitud.php']) {
    const { estado, cuerpo } = await pedir(sitio, ruta);
    respuestas[ruta] = `${estado} ${sha256(cuerpo)}`;
  }
  expect(respuestas['/']).toMatch(/^200 /);
  const propio = SITIOS.find(({ dominio }) => dominio === sitio.dominio);
  return {
    archivos: archivosDe(sitio),
    datos: propio ? volcado(propio.base) : null,
    respuestas,
  };
}

const estadoDeConfig = ({ carpetas: { privada } }: Sitio): string =>
  cuenta(`sha256sum ${privada}/config.php; stat -c '%a %Y' ${privada}/config.php; stat -c '%a' ${privada}`);

/** La portada es la de ese sitio, en esa versión. */
async function comprobarPortada(donde: Sitio, version: number, deQuien = donde): Promise<void> {
  const { estado, cuerpo } = await pedir(donde, '/');
  expect({
    estado,
    canonical: /<link rel="canonical" href="([^"]*)">/.exec(cuerpo)?.[1],
    versiones: VERSIONES.filter((posible) => cuerpo.includes(textoDeVersion(posible))),
  }).toEqual({ estado: 200, canonical: `${deQuien.origen}/`, versiones: [version] });
}

test('C1. Cada dominio tiene su paquete extraído en su carpeta, al lado del sitio principal', async () => {
  expect(LARGO.dominio.startsWith(CORTO.dominio)).toBe(true);
  expect(cuenta(`ls -A ${AGRUPA}`).split('\n').sort()).toEqual(
    [CORTO.dominio, LARGO.dominio].sort(),
  );
  expect(await pedir(PRINCIPAL, '/')).toEqual({ estado: 200, cuerpo: PRINCIPAL.pagina });
  for (const sitio of SITIOS) {
    const { web, privada, paquetes } = sitio.carpetas;
    await comprobarPortada(sitio, 1);
    const delPaquete = cuenta(`tar -tzf ${paqueteDe(sitio, 1)}`).split('\n');
    expect(delPaquete.length).toBeGreaterThan(50);
    const subidos = cuenta(`find ${web} ${privada} -type f -printf '%H/%P\\n'`)
      .split('\n')
      .map((ruta) => path.posix.relative(sitio.carpetas.sitio, ruta));
    expect(subidos.sort()).toEqual(
      [
        ...delPaquete,
        `${RAIZ_WEB}/.well-known/hosting.txt`,
        `${CARPETA_PRIVADA}/config.php`,
      ].sort(),
    );
    expect(cuenta(`stat -c '%a' ${web} ${privada} ${privada}/config.php ${paquetes}`)).toBe(
      '750\n700\n600\n700',
    );
  }
  expect(cuenta(`find ${CASA} ! -user "$(id -un)"`)).toBe('');
});

test('C2. Un envío real desde cada dominio queda solo en su base y con su prefijo', async ({
  page,
}) => {
  const enviados: Record<string, string> = { [CORTO.base]: '', [LARGO.base]: '' };
  for (const sitio of SITIOS) {
    await page.goto(`${sitio.origen}/`);
    const form = await llenarFormulario(page, {
      nombre: `Titular de ${sitio.base}`,
      mensaje: `Enviado desde ${sitio.dominio}.`,
    });
    await form.locator('[data-enviar]').click();
    await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
    const radicado = (await page.locator('[data-radicado]').textContent())?.trim() ?? '';
    expect(radicado).toMatch(new RegExp(`^${sitio.prefijo}-\\d{8}-0001$`));
    enviados[sitio.base] = [
      radicado,
      `Titular de ${sitio.base}`,
      `Enviado desde ${sitio.dominio}.`,
      `${sitio.origen}/`,
    ].join('\t');
    // Se miran las dos bases después de cada envío.
    for (const { base } of SITIOS) {
      expect(
        sql(
          'SELECT radicado, nombre, mensaje, pagina_url FROM solicitudes LEFT JOIN consentimientos USING (radicado)',
          base,
        ),
        `${base} después de enviar desde ${sitio.dominio}`,
      ).toBe(enviados[base]);
    }
  }
});

for (const [propio, otro] of PAREJAS) {
  for (const [rol, { usuario, clave }] of Object.entries(propio.usuarios)) {
    test(`C2. El usuario ${rol} de ${propio.dominio} lee su base y no la de ${otro.dominio}`, () => {
      asegurarSolicitudes();
      const leer = (base: string) =>
        mysql(`SELECT COUNT(*) FROM ${base}.solicitudes`, usuario, clave, propio.base);
      const suya = leer(propio.base);
      expect(suya.estado, suya.error).toBe(0);
      expect(suya.salida.trim()).toBe('1');
      // MySQL responde lo mismo si la tabla no existe: existe y tiene datos.
      expect(sql('SELECT COUNT(*) FROM solicitudes', otro.base)).toBe('1');
      const ajena = leer(otro.base);
      expect(ajena.estado).toBe(1);
      expect(ajena.salida).toBe('');
      expect(ajena.error).toMatch(
        new RegExp(
          `ERROR 1142 \\(42000\\) at line 1: SELECT command denied to user '${usuario}'@'[^']+' for table 'solicitudes'`,
        ),
      );
    });
  }
}

/** Lo que nunca sale por la web, de toda la cuenta. */
function privadosDeLaCuenta(): string[] {
  const rutas = TODOS.flatMap(({ carpetas: { privada } }) =>
    cuenta(`find ${privada} -type f`)
      .split('\n')
      // De las librerías basta una muestra: la carpeta entera está fuera.
      .filter(
        (ruta) =>
          !ruta.startsWith(`${privada}/vendor/`) ||
          ruta === `${privada}/vendor/composer/installed.json`,
      ),
  );
  for (const { carpetas } of TODOS) expect(rutas).toContain(`${carpetas.privada}/config.php`);
  return [...rutas, ...SITIOS.flatMap((sitio) => [paqueteDe(sitio, 1), paqueteDe(sitio, 2)])];
}

for (const desde of TODOS) {
  test(`C3. Desde ${desde.dominio} no se puede pedir nada privado de ningún sitio`, async () => {
    const privados = privadosDeLaCuenta();
    expect(privados.length).toBeGreaterThan(45);
    const { web } = desde.carpetas;
    const pedidos = new Set<string>();
    // Desde la raíz web hacia arriba, hasta la carpeta de inicio.
    let base = web;
    for (let nivel = 1; base !== CASA; nivel += 1) {
      base = path.posix.dirname(base);
      for (const privado of privados.filter((ruta) => ruta.startsWith(`${base}/`))) {
        const ruta = path.posix.relative(base, privado);
        for (const subida of ['/api/', ...subidas(nivel)]) pedidos.add(`${subida}${ruta}`);
      }
    }
    // Con la ruta completa desde la carpeta de inicio entran los tres sitios.
    for (const privado of privados) {
      expect(pedidos).toContain(`/${path.posix.relative(CASA, privado)}`);
    }
    const lista = [...pedidos];
    // De a 16: son miles y cada una abre su conexión.
    for (let i = 0; i < lista.length; i += 16) {
      await Promise.all(
        lista.slice(i, i + 16).map(async (ruta) => {
          const { estado, cuerpo } = await pedir(desde, ruta);
          expect([400, 403, 404], `${ruta} dio ${estado}`).toContain(estado);
          expect(cuerpo, ruta).not.toMatch(/clave_|<\?php|CREATE TABLE/);
        }),
      );
    }
    // Y ese dominio sí estaba respondiendo.
    expect((await pedir(desde, '/')).estado).toBe(200);
  });
}

for (const [sitio, otro] of PAREJAS) {
  const { carpetas } = sitio;
  const enSuCarpeta = (orden: string) => cuenta(orden, carpetas.sitio);

  test(`C4. Actualizar, volver atrás, retirar y volver a poner ${sitio.dominio} no toca los otros sitios`, async () => {
    asegurarSolicitudes();
    const ajenos = async () => ({
      principal: await foto(PRINCIPAL),
      otro: await foto(otro),
      dominios: cuenta(`ls -A ${AGRUPA}`),
    });
    const antes = await ajenos();
    const config = estadoDeConfig(sitio);
    const datos = volcado(sitio.base);

    /** Corre la operación, comprueba su efecto y compara los otros dos sitios. */
    async function operar(nombre: string, orden: string, efecto: () => Promise<void>) {
      await test.step(nombre, async () => {
        enSuCarpeta(orden);
        await efecto();
        expect(estadoDeConfig(sitio)).toBe(config);
        expect(volcado(sitio.base)).toBe(datos);
        expect(await ajenos()).toEqual(antes);
      });
    }

    await comprobarPortada(sitio, 1);
    await operar('actualizar', `tar -xzf ${paqueteDe(sitio, 2)}`, () =>
      comprobarPortada(sitio, 2),
    );
    await operar('volver atrás', `tar -xzf ${paqueteDe(sitio, 1)}`, () =>
      comprobarPortada(sitio, 1),
    );
    await operar(
      'retirar',
      `set -e
retirado=$(mktemp -d "$PWD/retirado.XXXXXX")
find ${RAIZ_WEB} -mindepth 1 -maxdepth 1 ! -name cgi-bin ! -name .well-known -exec mv -t "$retirado" {} +`,
      async () => {
        expect(cuenta(`ls -A ${carpetas.web}`).split('\n').sort()).toEqual([
          '.well-known',
          'cgi-bin',
        ]);
        expect(cuenta(`ls -A ${carpetas.sitio}/retirado.*`).split('\n')).toEqual(
          expect.arrayContaining(['.htaccess', 'api', 'index.html']),
        );
        expect((await pedir(sitio, '/')).estado).toBe(403);
        expect((await pedir(sitio, '/api/solicitud.php')).estado).toBe(404);
        expect((await pedir(sitio, '/.well-known/hosting.txt')).cuerpo).toBe('hosting\n');
      },
    );
    await operar('volver a poner', `tar -xzf ${paqueteDe(sitio, 1)}`, async () => {
      await comprobarPortada(sitio, 1);
      expect(await pedir(sitio, '/api/solicitud.php')).toEqual({
        estado: 405,
        cuerpo: '{"error":"metodo"}',
      });
    });
  });
}

for (const [sitio, otro] of PAREJAS) {
  test(`C5. HOY nada impide extraer el paquete de ${otro.dominio} en la carpeta de ${sitio.dominio} (falta el freno); el paquete correcto lo repone`, async () => {
    const { carpetas } = sitio;
    asegurarSolicitudes();
    const huellas = () =>
      cuenta(`find ${carpetas.web} ${carpetas.privada} -type f -exec sha256sum {} + | sort -k 2`);
    const ajenos = async () => [await foto(PRINCIPAL), await foto(otro)];
    const antes = await ajenos();
    const config = estadoDeConfig(sitio);
    const datos = volcado(sitio.base);
    const correctas = huellas();
    await comprobarPortada(sitio, 1);

    cuenta(`tar -xzf ${paqueteDe(otro, 1)}`, carpetas.sitio);
    await comprobarPortada(sitio, 1, otro);
    expect(huellas()).not.toBe(correctas);
    expect(estadoDeConfig(sitio)).toBe(config);
    expect(volcado(sitio.base)).toBe(datos);

    cuenta(`tar -xzf ${paqueteDe(sitio, 1)}`, carpetas.sitio);
    await comprobarPortada(sitio, 1);
    expect(huellas()).toBe(correctas);
    expect(estadoDeConfig(sitio)).toBe(config);
    expect(volcado(sitio.base)).toBe(datos);
    expect(await ajenos()).toEqual(antes);
  });
}
