import { test, expect } from '@playwright/test';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { CASA, CUENTA, conRegistroBinario } from '../../scripts/probar-paquete.mjs';
import {
  CARPETA_PRIVADA,
  PUERTO,
  RAIZ_WEB,
  SERVICIO,
  SITIO,
  archivos,
  casillas,
  compose,
  comprobarContenido,
  comprobarHtaccess,
  comprobarOtroUsuario,
  comprobarPermisos,
  comprobarRaizWeb,
  comprobarRedireccion,
  cuenta,
  llenarFormulario,
  mysql,
  pedirCruda,
  sha256,
  subidas,
} from './ayudas.ts';

const VERSIONES: Record<string, RegExp> = {
  mysql: /^8\.0\.\d+$/,
  mariadb: /^10\.6\..*MariaDB/,
};

function sql(consulta: string): string {
  const { estado, salida, error } = mysql(consulta);
  expect(estado, `${consulta}\n${error}`).toBe(0);
  return salida.trim();
}

const CON_DISPARADORES = [
  '002_disparadores_consentimientos.sql',
  '004_vencimiento_consentimientos.sql',
];

/** Con la fecha en que se creó cada uno: quitarlo y volver a ponerlo se nota. */
function disparadores(): string {
  return sql(
    'SELECT trigger_name, created, definer, action_statement FROM information_schema.triggers WHERE trigger_schema = DATABASE() ORDER BY 1',
  );
}

let radicado = '';

// Desde la 4, cada prueba usa la solicitud que dejó la anterior.
test.describe.configure({ mode: 'serial' });

// Con el registro binario, el paquete se publica sin migrar: aquí se ve la falla
// y su salida, y las pruebas que siguen usan la base que queda.
if (conRegistroBinario(process.env.PAQUETE_MOTOR ?? '')) {
  test('0. Con el registro binario, migrar falla en la 002 hasta que se permite crear disparadores', () => {
    expect(
      sql('SELECT @@log_bin, @@log_bin_trust_function_creators'),
      'La base debe arrancar con log_bin encendido y log_bin_trust_function_creators apagado: sin eso esta prueba no prueba nada.',
    ).toBe('1\t0');
    const migrar = `php ${CARPETA_PRIVADA}/migrar.php`;
    const migraciones = () => sql('SELECT nombre FROM migraciones ORDER BY nombre');

    const primero = compose(
      'exec',
      '-T',
      '--user',
      CUENTA,
      '--workdir',
      CASA,
      'php',
      'bash',
      '-c',
      migrar,
    );
    expect(primero.estado, primero.salida).not.toBe(0);
    expect(primero.error).toContain('002_disparadores_consentimientos.sql');
    expect(primero.error).toContain('1419');
    expect(migraciones()).toBe('001_tablas.sql');

    sql('SET GLOBAL log_bin_trust_function_creators = 1');
    expect(cuenta(migrar)).toBe(
      'Migraciones aplicadas: 002_disparadores_consentimientos.sql, 003_vencimiento.sql, 004_vencimiento_consentimientos.sql, 005_quitar_candado_total.sql',
    );
    expect(migraciones()).toBe(
      '001_tablas.sql\n002_disparadores_consentimientos.sql\n003_vencimiento.sql\n004_vencimiento_consentimientos.sql\n005_quitar_candado_total.sql',
    );
  });

  test('0b. Si el error 1419 sale al repetir una migración, no falta ningún disparador', () => {
    const antes = disparadores();
    for (const migracion of CON_DISPARADORES) {
      sql(`DELETE FROM migraciones WHERE nombre IN ('${migracion}', '005_quitar_candado_total.sql')`);
      sql('SET GLOBAL log_bin_trust_function_creators = 0');
      const intento = compose(
        'exec',
        '-T',
        '--user',
        CUENTA,
        '--workdir',
        CASA,
        'php',
        'php',
        `${CARPETA_PRIVADA}/migrar.php`,
      );
      expect(intento.estado, intento.salida).not.toBe(0);
      expect(intento.error).toContain(migracion);
      expect(intento.error).toContain('1419');
      expect(disparadores()).toBe(antes);

      sql('SET GLOBAL log_bin_trust_function_creators = 1');
      expect(cuenta(`php ${CARPETA_PRIVADA}/migrar.php`)).toBe(
        `Migraciones aplicadas: ${migracion}, 005_quitar_candado_total.sql`,
      );
      expect(disparadores()).toBe(antes);
    }
  });
}

test(`1. En ${RAIZ_WEB} queda lo compilado y la API, y nada más`, () => {
  comprobarRaizWeb(['api/solicitud.php']);
});

test('2. En la carpeta privada queda la lista cerrada, con las librerías sin las de desarrollo', () => {
  const subidos = archivos(CARPETA_PRIVADA);
  const propios = subidos.map((a) => a.ruta).filter((ruta) => !ruta.startsWith('vendor/'));
  const src = readdirSync(path.resolve('servidor', 'privado', 'src')).map((n) => `src/${n}`);
  expect(propios.sort()).toEqual(
    [
      'arranque.php',
      'config.ejemplo.php',
      'migraciones/001_tablas.sql',
      'migraciones/002_disparadores_consentimientos.sql',
      'migraciones/003_vencimiento.sql',
      'migraciones/004_vencimiento_consentimientos.sql',
      'migraciones/005_quitar_candado_total.sql',
      'migrar.php',
      'titular.php',
      'vigentes.json',
      ...src,
    ].sort(),
  );
  expect(cuenta(`ls -A ${CARPETA_PRIVADA}/vendor`).split('\n').sort()).toEqual([
    'autoload.php',
    'composer',
    'phpmailer',
  ]);
  expect(subidos.filter((archivo) => archivo.modo !== '644')).toEqual([]);
});

test('2b. El .tar.gz no trae config.php ni librerías del equipo, y solo escribe en sus dos carpetas', () => {
  const nombres = comprobarContenido([RAIZ_WEB, CARPETA_PRIVADA]);
  expect(nombres.length).toBeGreaterThan(50);
  // La copia del sitio tenía los dos: ver scripts/probar-paquete.mjs.
  expect(nombres).not.toContain(`${CARPETA_PRIVADA}/config.php`);
  expect(nombres.filter((n) => n.startsWith(`${CARPETA_PRIVADA}/vendor/phpunit/`))).toEqual([]);
});

test('3. Extraer no cambia los permisos de la raíz web, y lo privado solo lo lee la cuenta', () => {
  expect(
    cuenta(`stat -c '%a %U:%G' ${RAIZ_WEB} ${CARPETA_PRIVADA} ${CARPETA_PRIVADA}/config.php`),
  ).toBe(['750 sitio:www-data', '700 sitio:sitio', '600 sitio:sitio'].join('\n'));
  comprobarOtroUsuario();
});

test('3b. Los permisos no dependen del umask de la cuenta ni de las carpetas que ya estaban', () => {
  comprobarPermisos([RAIZ_WEB, CARPETA_PRIVADA]);
});

test('4. Un envío real desde la página deja la solicitud, el consentimiento y el aviso por correo', async ({
  page,
}) => {
  const errores: string[] = [];
  page.on('pageerror', (error) => errores.push(error.message));
  page.on('console', (mensaje) => {
    if (mensaje.type() === 'error') errores.push(mensaje.text());
  });
  await page.goto('/');
  const form = await llenarFormulario(page, {
    nombre: 'Titular de Prueba Ñandú',
    mensaje: 'Envío de prueba del paquete.',
  });
  await expect(form.getByLabel(casillas.publicidad, { exact: true })).not.toBeChecked();
  await form.locator('[data-enviar]').click();
  await expect(page.getByRole('heading', { name: 'Recibimos tu solicitud' })).toBeVisible();
  radicado = (await page.locator('[data-radicado]').textContent())?.trim() ?? '';
  expect(radicado).toMatch(/^SW-\d{8}-0001$/);
  expect(errores).toEqual([]);

  expect(
    sql('SELECT radicado, tipo, servicio, nombre, telefono, mensaje, estado FROM solicitudes'),
  ).toBe(
    [
      radicado,
      'cotizacion',
      SERVICIO,
      'Titular de Prueba Ñandú',
      '3000000000',
      'Envío de prueba del paquete.',
      'nueva',
    ].join('\t'),
  );

  const huella = async (documento: string): Promise<string> => {
    const respuesta = await page.request.get(`/legal/${documento}/v1.md`);
    expect(respuesta.status(), documento).toBe(200);
    expect(respuesta.headers()['content-type'], documento).toBe('text/markdown; charset=utf-8');
    return sha256(await respuesta.body());
  };
  expect(
    sql(
      'SELECT radicado, pagina_url, terminos_version, terminos_huella, datos_version, datos_huella, obligatorias_marcadas, publicidad FROM consentimientos',
    ),
  ).toBe(
    [
      radicado,
      `https://localhost:${PUERTO}/`,
      '1',
      await huella('terminos'),
      '1',
      await huella('datos-personales'),
      '1',
      '0',
    ].join('\t'),
  );
  expect(sql('SELECT terminos_texto, datos_texto, publicidad_texto FROM consentimientos')).toBe(
    [casillas.terminos, casillas.datos, casillas.publicidad].join('\t'),
  );

  const correos = compose('exec', '-T', 'php', 'curl', '-s', 'http://correo:8025/api/v1/messages');
  const { messages } = JSON.parse(correos.salida) as { messages: Array<{ Subject: string }> };
  expect(messages).toHaveLength(1);
  expect(messages[0].Subject).toContain(radicado);
});

test('5. El motor es el pedido y ningún usuario edita ni borra un consentimiento', () => {
  expect(sql('SELECT VERSION()')).toMatch(VERSIONES[process.env.PAQUETE_MOTOR ?? '']);
  for (const [usuario, clave] of [
    ['sitio_web', 'clave_sitio_pruebas'],
    ['sitio_admin', 'clave_admin_pruebas'],
  ]) {
    for (const consulta of [
      'UPDATE consentimientos SET publicidad = 1',
      'DELETE FROM consentimientos',
    ]) {
      const intento = mysql(consulta, usuario, clave);
      expect(intento.estado, `${usuario}: ${consulta}`).not.toBe(0);
      expect(intento.error).toContain('consentimientos es solo de insercion');
    }
  }
  const quitar = mysql(
    'DROP TRIGGER consentimientos_borrar_vencidos',
    'sitio_web',
    'clave_sitio_pruebas',
  );
  expect(quitar.estado).not.toBe(0);
  expect(quitar.error).toMatch(/denied/);
  expect(sql('SELECT publicidad FROM consentimientos')).toBe('0');
});

test('5b. Correr a mano el archivo de una migración se detiene y no quita ningún disparador', () => {
  const antes = disparadores();
  expect(antes.split('\n')).toHaveLength(3);
  for (const migracion of CON_DISPARADORES) {
    const archivo = readFileSync(path.resolve('servidor', 'migraciones', migracion), 'utf8');
    const intento = mysql(archivo, 'sitio_admin', 'clave_admin_pruebas');
    expect(intento.estado, migracion).not.toBe(0);
    expect(intento.error).toContain('1359');
    expect(disparadores()).toBe(antes);
  }
});

test('6. Nada de lo privado se puede pedir por la web', async () => {
  const privados = ['config.php', ...archivos(CARPETA_PRIVADA).map((archivo) => archivo.ruta)];
  // De las librerías basta una muestra: la carpeta entera está fuera.
  const muestra = privados.filter(
    (ruta) => !ruta.startsWith('vendor/') || ruta === 'vendor/composer/installed.json',
  );
  expect(muestra.length).toBeGreaterThan(20);
  const formas = ['/', '/api/', ...subidas().map((subida) => `${subida}${CARPETA_PRIVADA}/`)];
  for (const ruta of muestra) {
    for (const subida of formas) {
      const { estado, cuerpo } = await pedirCruda(`${subida}${ruta}`);
      expect([400, 403, 404], `${subida}${ruta} dio ${estado}`).toContain(estado);
      expect(cuerpo, `${subida}${ruta}`).not.toMatch(/clave_|<\?php|CREATE TABLE/);
    }
  }
  for (const ruta of ['/_headers', '/.htaccess', '/paquete.tar.gz', '/../paquete.tar.gz', '/api/']) {
    const { estado } = await pedirCruda(ruta);
    expect([400, 403, 404], `${ruta} dio ${estado}`).toContain(estado);
  }
  expect(await pedirCruda('/api/solicitud.php')).toMatchObject({
    estado: 405,
    cuerpo: '{"error":"metodo"}',
  });
});

test('7. Con http redirige a https', () => {
  comprobarRedireccion();
});

test('7b. El .htaccess pone la página 404 y los encabezados, y no deja listar carpetas', async () => {
  await comprobarHtaccess();
});

test('8. Extraer el paquete encima repone sus archivos y no toca config.php ni la base', async () => {
  const config = `${CARPETA_PRIVADA}/config.php`;
  const estadoDeConfig = `sha256sum ${config}; stat -c "%a %Y" ${config}`;
  const antes = cuenta(estadoDeConfig);
  const vigentes = sha256(readFileSync(path.join(SITIO, 'servidor', 'privado', 'vigentes.json')));
  cuenta(`echo dañado > ${CARPETA_PRIVADA}/vigentes.json; echo dañado > ${RAIZ_WEB}/index.html`);
  cuenta('umask 0002; tar -xpzf paquete.tar.gz');
  expect(cuenta(estadoDeConfig)).toBe(antes);
  expect(cuenta(`sha256sum < ${CARPETA_PRIVADA}/vigentes.json`)).toContain(vigentes);
  expect(cuenta(`stat -c '%a' ${RAIZ_WEB} ${CARPETA_PRIVADA}`)).toBe('750\n700');
  expect(cuenta(`php ${CARPETA_PRIVADA}/migrar.php`)).toBe('Sin migraciones pendientes.');
  expect(sql('SELECT COUNT(*) FROM consentimientos')).toBe('1');
  expect((await pedirCruda('/')).cuerpo).toContain('</html>');
});

test('9. La solicitud de prueba se suprime y queda la constancia', () => {
  expect(radicado).not.toBe('');
  expect(
    cuenta(
      `php ${CARPETA_PRIVADA}/titular.php suprimir ${radicado} --canal formulario --atendio Prueba`,
    ),
  ).toBe(`Solicitud ${radicado} suprimida.`);
  expect(sql('SELECT nombre, telefono, mensaje, estado FROM solicitudes')).toBe(
    'NULL\tNULL\tNULL\tsuprimida',
  );
  expect(sql('SELECT radicado, tipo FROM eventos_titular')).toBe(`${radicado}\tsupresion`);
  expect(sql('SELECT COUNT(*) FROM consentimientos')).toBe('1');
});
