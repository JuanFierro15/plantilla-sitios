import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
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
    `${buscar} -printf '%p %y %m %u %T@\\n' && ${buscar} -type f -exec sha256sum {} +`,
  ).split('\n');
  expect(lineas.some((linea) => linea.includes(`${sitio.carpetas.web}/index.html`))).toBe(true);
  return lineas.sort();
}

const adicional = ({ dominio }: Alojado): Sitio | undefined =>
  SITIOS.find((sitio) => sitio.dominio === dominio);

/** Todo lo que no puede cambiar en un sitio cuando se trabaja en otro. */
async function foto(sitio: Alojado) {
  const respuestas: Record<string, string> = {};
  for (const ruta of ['/', '/legal/terminos/', '/legal/terminos/v1.md', '/api/solicitud.php']) {
    const { estado, cuerpo } = await pedir(sitio, ruta);
    respuestas[ruta] = `${estado} ${sha256(cuerpo)}`;
  }
  expect(respuestas['/']).toMatch(/^200 /);
  const propio = adicional(sitio);
  return {
    archivos: archivosDe(sitio),
    datos: propio ? volcado(propio.base) : null,
    respuestas,
  };
}

const estadoDeConfig = ({ carpetas: { privada } }: Sitio): string =>
  cuenta(
    `sha256sum ${privada}/config.php && stat -c '%a %Y' ${privada}/config.php && stat -c '%a' ${privada}`,
  );

/** La portada es la de ese sitio, en esa versión. */
async function comprobarPortada(donde: Sitio, version: number, deQuien = donde): Promise<void> {
  const { estado, cuerpo } = await pedir(donde, '/');
  expect({
    estado,
    canonical: /<link rel="canonical" href="([^"]*)">/.exec(cuerpo)?.[1],
    versiones: VERSIONES.filter((posible) => cuerpo.includes(textoDeVersion(posible))),
  }).toEqual({ estado: 200, canonical: `${deQuien.origen}/`, versiones: [version] });
}

/** Un envío real desde la página del sitio. Devuelve el radicado que muestra. */
async function enviar(page: Page, sitio: Sitio, mensaje: string): Promise<string> {
  await page.goto(`${sitio.origen}/`);
  const form = await llenarFormulario(page, { nombre: `Titular de ${sitio.base}`, mensaje });
  await form.locator('[data-enviar]').click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  return (await page.locator('[data-radicado]').textContent())?.trim() ?? '';
}

/** El comando de la guía que retira un sitio, desde su carpeta. */
const RETIRAR = `find ${RAIZ_WEB} -mindepth 1 -maxdepth 1 ! -name cgi-bin ! -name .well-known -exec mv -t "$retirado" {} +`;

/**
 * El bloque de la guía que extrae un paquete, en la carpeta del sitio. Con puerto, porque
 * los paquetes del ensayo lo llevan. Da lo que muestra, también por error, y al final el código.
 */
function extraerComoLaGuia(
  sitio: Sitio,
  paquete: string,
  dominio = new URL(sitio.origen).host,
): string {
  const guia = readFileSync(path.resolve('docs', 'publicar.md'), 'utf8').replaceAll('\r\n', '\n');
  const bloque = /```bash\n((?:(?!```).)*?mktemp -d "anterior-.*?)```/s.exec(guia)?.[1] ?? '';
  expect(bloque).toContain('<dominio>');
  const orden = bloque.replace('<dominio>', dominio).replace('<paquete>', paquete);
  return cuenta(`exec 2>&1\nexport HOME="$PWD"\n${orden}\necho "código $?"`, sitio.carpetas.sitio);
}

/** Publica con la guía y quita la carpeta donde quedó la versión anterior. */
function publicarConLaGuia(sitio: Sitio, version: number): void {
  const salida = extraerComoLaGuia(sitio, `${version}.tar.gz`).split('\n');
  expect(salida).toEqual(expect.arrayContaining(['.htaccess', 'api', 'index.html', 'código 0']));
  cuenta('rm -r anterior-*', sitio.carpetas.sitio);
}

/** Queda solo lo del hosting. Sin nuestro .htaccess, este Apache lista la carpeta. */
async function comprobarVacia(sitio: Alojado): Promise<void> {
  expect(cuenta(`ls -A ${sitio.carpetas.web}`).split('\n').sort()).toEqual([
    '.well-known',
    'cgi-bin',
  ]);
  const portada = await pedir(sitio, '/');
  expect(portada.estado).toBe(200);
  expect(portada.cuerpo).toContain('<title>Index of /</title>');
  expect(await pedir(sitio, '/.well-known/hosting.txt')).toMatchObject({
    estado: 200,
    cuerpo: 'hosting\n',
  });
}

test('C1. Cada dominio tiene su paquete extraído en su carpeta, al lado del sitio principal', async () => {
  expect(LARGO.dominio.startsWith(CORTO.dominio)).toBe(true);
  expect(cuenta(`ls -A ${AGRUPA}`).split('\n').sort()).toEqual(
    [CORTO.dominio, LARGO.dominio].sort(),
  );
  expect(await pedir(PRINCIPAL, '/')).toMatchObject({
    estado: 200,
    cuerpo: PRINCIPAL.pagina,
  });
  for (const sitio of SITIOS) {
    const { web, privada, paquetes } = sitio.carpetas;
    await comprobarPortada(sitio, 1);
    const delPaquete = cuenta(`tar -tzf ${paqueteDe(sitio, 1)}`)
      .split('\n')
      .filter((ruta) => !ruta.endsWith('/'));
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
    const radicado = await enviar(page, sitio, `Enviado desde ${sitio.dominio}.`);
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
  test(`C2. La API de ${propio.dominio} no acepta lo que se envía desde ${otro.dominio}`, () => {
    // Sin tipo JSON no se guarda nada: solo se ve si pasó el control del origen.
    const desde = (origen: string) =>
      cuenta(
        `curl -sk --resolve ${propio.dominio}:443:127.0.0.1 -w ' %{http_code}' -H 'Origin: ${origen}' -H 'Content-Type: text/plain' -d x https://${propio.dominio}/api/solicitud.php`,
      );
    expect(desde(otro.origen)).toBe('{"error":"origen"} 403');
    expect(desde(propio.origen)).toBe('{"error":"tipo"} 415');
  });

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
    // Y ese dominio sí estaba respondiendo, con su página y no con la del principal.
    const propio = adicional(desde);
    if (propio) await comprobarPortada(propio, 1);
    else {
      expect(await pedir(desde, '/')).toMatchObject({ estado: 200, cuerpo: PRINCIPAL.pagina });
    }
  });
}

for (const [sitio, otro] of PAREJAS) {
  const { carpetas } = sitio;
  const enSuCarpeta = (orden: string) => cuenta(orden, carpetas.sitio);

  test(`C4. Actualizar, volver atrás, retirar y volver a poner ${sitio.dominio} no toca los otros sitios`, async ({
    page,
  }) => {
    asegurarSolicitudes();
    const ajenos = async () => ({
      principal: await foto(PRINCIPAL),
      otro: await foto(otro),
      dominios: cuenta(`ls -A ${AGRUPA}`),
    });
    const antes = await ajenos();
    const config = estadoDeConfig(sitio);
    let datos = volcado(sitio.base);

    /** Corre la operación, comprueba su efecto y compara los otros dos sitios. */
    async function operar(nombre: string, operacion: () => void, efecto: () => Promise<void>) {
      await test.step(nombre, async () => {
        operacion();
        await efecto();
        expect(estadoDeConfig(sitio)).toBe(config);
        expect(volcado(sitio.base)).toBe(datos);
        expect(await ajenos()).toEqual(antes);
      });
    }

    /** La API sigue guardando en su base, y solo en la suya. */
    async function comprobarEnvio(despuesDe: string) {
      await test.step(`envío después de ${despuesDe}`, async () => {
        const cuantas = () => Number(sql('SELECT COUNT(*) FROM solicitudes', sitio.base));
        const habia = cuantas();
        const mensaje = `Enviado después de ${despuesDe}.`;
        const radicado = await enviar(page, sitio, mensaje);
        expect(radicado).toMatch(new RegExp(`^${sitio.prefijo}-\\d{8}-\\d{4}$`));
        expect(cuantas()).toBe(habia + 1);
        expect(
          sql(
            `SELECT mensaje, pagina_url FROM solicitudes JOIN consentimientos USING (radicado) WHERE radicado = '${radicado}'`,
            sitio.base,
          ),
        ).toBe(`${mensaje}\t${sitio.origen}/`);
        expect(await ajenos()).toEqual(antes);
        datos = volcado(sitio.base);
      });
    }

    await comprobarPortada(sitio, 1);
    await operar('actualizar', () => publicarConLaGuia(sitio, 2), () =>
      comprobarPortada(sitio, 2),
    );
    await comprobarEnvio('actualizar');
    await operar('volver atrás', () => publicarConLaGuia(sitio, 1), () =>
      comprobarPortada(sitio, 1),
    );
    await comprobarEnvio('volver atrás');
    await operar(
      'retirar',
      () =>
        enSuCarpeta(`set -e
retirado=$(mktemp -d "$PWD/retirado.XXXXXX")
${RETIRAR}`),
      async () => {
        expect(cuenta(`ls -A ${carpetas.sitio}/retirado.*`).split('\n')).toEqual(
          expect.arrayContaining(['.htaccess', 'api', 'index.html']),
        );
        await comprobarVacia(sitio);
        expect((await pedir(sitio, '/api/solicitud.php')).estado).toBe(404);
      },
    );
    await operar('volver a poner', () => publicarConLaGuia(sitio, 1), async () => {
      await comprobarPortada(sitio, 1);
      expect(await pedir(sitio, '/api/solicitud.php')).toMatchObject({
        estado: 405,
        cuerpo: '{"error":"metodo"}',
      });
    });
    await comprobarEnvio('volver a poner');
    // Lo retirado no hace parte del sitio en las pruebas que siguen.
    enSuCarpeta('rm -r retirado.*');
  });
}

test('C4. Retirar y volver a poner el sitio principal no toca los dominios adicionales', async () => {
  asegurarSolicitudes();
  const { web } = PRINCIPAL.carpetas;
  const adicionales = async () => [await foto(CORTO), await foto(LARGO)];
  const antes = await adicionales();
  cuenta(`mkdir retirado && ${RETIRAR.replace('$retirado', 'retirado')}`);
  expect(cuenta('ls -A retirado')).toBe('index.html');
  await comprobarVacia(PRINCIPAL);
  expect(await adicionales()).toEqual(antes);

  cuenta(`mv retirado/index.html ${web}/ && rmdir retirado`);
  expect(await pedir(PRINCIPAL, '/')).toMatchObject({ estado: 200, cuerpo: PRINCIPAL.pagina });
  expect(await adicionales()).toEqual(antes);
});

for (const [sitio, otro] of PAREJAS) {
  test(`C5. El bloque de la guía no pone el paquete de ${otro.dominio} en la carpeta de ${sitio.dominio}, y no cambia nada`, async () => {
    const { carpetas } = sitio;
    const ajeno = 'ajeno.tar.gz';
    asegurarSolicitudes();
    cuenta(`cp ${paqueteDe(otro, 1)} ${carpetas.paquetes}/${ajeno}`);
    const todo = () =>
      cuenta(
        "set -o pipefail; find . -printf '%p %m %s %T@\\n' | sort; find . -type f -exec sha256sum {} + | sort -k 2",
        carpetas.sitio,
      );
    const ajenos = async () => [await foto(PRINCIPAL), await foto(otro)];
    const antes = { todo: todo(), ajenos: await ajenos(), datos: volcado(sitio.base) };
    const [propio, delOtro] = [sitio, otro].map(({ origen }) => new URL(origen).host);

    for (const [paquete, dominio, motivo] of [
      // Se equivoca de paquete.
      [ajeno, propio, `el paquete no es de ${propio}`],
      // Se para en la carpeta de otro sitio.
      [ajeno, delOtro, `public_html tiene archivos que no son de ${delOtro}`],
      ['1.tar.gz', delOtro, `el paquete no es de ${delOtro}`],
    ]) {
      expect(extraerComoLaGuia(sitio, paquete, dominio)).toBe(
        `PARA: ${motivo}. No se cambió nada.\ncódigo 1`,
      );
      expect(todo()).toBe(antes.todo);
    }
    await comprobarPortada(sitio, 1);
    expect(volcado(sitio.base)).toBe(antes.datos);
    expect(await ajenos()).toEqual(antes.ajenos);
    cuenta(`rm ${carpetas.paquetes}/${ajeno}`);
  });
}
