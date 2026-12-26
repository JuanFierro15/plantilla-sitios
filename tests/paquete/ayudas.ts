import { expect, type Locator, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import type { IncomingHttpHeaders } from 'node:http';
import https from 'node:https';
import path from 'node:path';
import {
  CARPETA_PRIVADA,
  CASA,
  COMPOSE,
  CUENTA,
  PUERTO,
  RAIZ_WEB,
  SITIO,
} from '../../scripts/probar-paquete.mjs';

// Lo que comparten las pruebas de esta carpeta y tests/cuenta/cuenta.e2e.ts. Los
// contenedores los levanta y los baja scripts/probar-paquete.mjs o
// scripts/probar-cuenta.mjs.
export { CARPETA_PRIVADA, PUERTO, RAIZ_WEB, SITIO };

interface Resultado {
  estado: number | null;
  salida: string;
  error: string;
}

interface Respuesta {
  estado: number;
  cuerpo: string;
  cabeceras: IncomingHttpHeaders;
  /** Nombre, valor, nombre, valor…: aquí se ven los repetidos. */
  crudas: string[];
}

// Cada cliente cambia este archivo: el servicio y los textos se leen de él.
export const { casillas, servicios } = JSON.parse(
  readFileSync(path.resolve('src', 'lib', 'formulario.json'), 'utf8'),
) as {
  casillas: { terminos: string; datos: string; publicidad: string };
  servicios: Record<string, string>;
};
export const [SERVICIO] = Object.keys(servicios);

/** Las órdenes sobre los contenedores de un ensayo. */
export function enElProyecto(proyecto: string[]) {
  function compose(...argumentos: string[]): Resultado {
    const { status, stdout, stderr } = spawnSync('docker', [...proyecto, ...argumentos], {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    return { estado: status, salida: stdout ?? '', error: stderr ?? '' };
  }

  /** Corre una orden con el usuario de la cuenta, como por SSH en el hosting. */
  function cuenta(orden: string, carpeta = CASA, usuario = CUENTA): string {
    const { estado, salida, error } = compose(
      'exec',
      '-T',
      '--user',
      usuario,
      '--workdir',
      carpeta,
      'php',
      'bash',
      '-c',
      orden,
    );
    expect(estado, `${orden}\n${error}`).toBe(0);
    return salida.trim();
  }

  function mysql(
    consulta: string,
    usuario = 'root',
    clave = 'root_pruebas',
    base = 'sitio',
  ): Resultado {
    return compose(
      'exec',
      '-T',
      'db',
      'mysql',
      `-u${usuario}`,
      `-p${clave}`,
      '--default-character-set=utf8mb4',
      '--batch',
      '--raw',
      '-N',
      base,
      '-e',
      consulta,
    );
  }

  return { compose, cuenta, mysql };
}

export const { compose, cuenta, mysql } = enElProyecto(COMPOSE);

/** Llena lo obligatorio del formulario de la portada, sin enviarlo. */
export async function llenarFormulario(
  page: Page,
  { nombre, mensaje }: { nombre: string; mensaje: string },
): Promise<Locator> {
  const form = page.locator('#contacto form');
  await form.locator('[name="nombre"]').fill(nombre);
  await form.locator('[name="telefono"]').fill('300 000 0000');
  await form.locator('[name="servicio"]').selectOption({ value: SERVICIO });
  await form.locator('[name="mensaje"]').fill(mensaje);
  await form.getByLabel(casillas.terminos, { exact: true }).check();
  await form.getByLabel(casillas.datos, { exact: true }).check();
  return form;
}

/** Las formas de pedir algo que está `niveles` carpetas más arriba de la raíz web. */
export function subidas(niveles = 1): string[] {
  return [
    '/',
    `/${'../'.repeat(niveles)}`,
    `/api/../${'../'.repeat(niveles)}`,
    `/${'%2e%2e/'.repeat(niveles)}`,
    `/api/%2e%2e/${'%2e%2e/'.repeat(niveles)}`,
    `/${'..%2f'.repeat(niveles)}`,
    `/${'.%2e/'.repeat(niveles)}`,
    '//',
  ];
}

/**
 * Pide la ruta tal cual: el navegador resolvería los `..` antes de enviarla.
 * Cada petición abre su conexión (`agent: false`): Apache cierra a los 5 s las
 * que quedan libres, y reusar una en ese momento falla.
 */
export function pedirCruda(
  ruta: string,
  {
    dominio = 'localhost',
    puerto = PUERTO,
    cabeceras = {},
  }: { dominio?: string; puerto?: string; cabeceras?: Record<string, string> } = {},
): Promise<Respuesta> {
  return new Promise((resolver, rechazar) => {
    const opciones = {
      host: 'localhost',
      port: puerto,
      path: ruta,
      servername: dominio,
      headers: { ...cabeceras, host: `${dominio}:${puerto}` },
      rejectUnauthorized: false,
      agent: false,
    } as const;
    https
      .get(opciones, (res) => {
        const partes: Buffer[] = [];
        res.on('data', (parte: Buffer) => partes.push(parte));
        res.on('end', () =>
          resolver({
            estado: res.statusCode ?? 0,
            cuerpo: Buffer.concat(partes).toString('utf8'),
            cabeceras: res.headers,
            crudas: res.rawHeaders,
          }),
        );
      })
      .on('error', rechazar);
  });
}

export function sha256(datos: Buffer | string): string {
  return createHash('sha256').update(datos).digest('hex');
}

/** Permisos y ruta de cada archivo, sin config.php, que no viene en el paquete. */
export function archivos(carpeta: string): Array<{ modo: string; ruta: string }> {
  return cuenta(`find ${carpeta} -type f ! -path ${CARPETA_PRIVADA}/config.php -printf '%m %P\\n'`)
    .split('\n')
    .map((linea) => ({ modo: linea.slice(0, 3), ruta: linea.slice(4) }));
}

/** Lo compilado que se publica, relativo a la raíz web. */
function publicados(): string[] {
  const dist = path.join(SITIO, 'dist');
  return readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile())
    .map((entrada) =>
      path.relative(dist, path.join(entrada.parentPath, entrada.name)).split(path.sep).join('/'),
    )
    .filter((ruta) => ruta !== '_headers');
}

/**
 * En la raíz web están lo compilado y `ademas`, y nada más. Los archivos quedan
 * en 644 y las subcarpetas en 755: en algunos hostings los lee otro usuario.
 */
export function comprobarRaizWeb(ademas: string[]): void {
  const esperados = publicados();
  const subidos = archivos(RAIZ_WEB);
  expect(subidos.map((archivo) => archivo.ruta).sort()).toEqual([...esperados, ...ademas].sort());
  expect(esperados).toContain('.htaccess');
  expect(subidos.filter((archivo) => archivo.modo !== '644')).toEqual([]);
  expect(cuenta(`find ${RAIZ_WEB} -mindepth 1 -type d ! -perm 755`)).toBe('');
}

/** Lo que hay en el .tar.gz: solo escribe en `carpetas` y no cambia la raíz web. */
export function comprobarContenido(carpetas: string[]): string[] {
  const nombres = cuenta('tar -tzf paquete.tar.gz').split('\n');
  expect(nombres).toContain(`${RAIZ_WEB}/index.html`);
  // Con la carpeta en el paquete, extraerlo le quitaría los permisos del hosting.
  expect(nombres).not.toContain(`${RAIZ_WEB}/`);
  expect(nombres.filter((n) => !carpetas.includes(n.split('/')[0]))).toEqual([]);
  expect(nombres.filter((n) => n.split('/').includes('..'))).toEqual([]);
  expect(new Set(nombres).size).toBe(nombres.length);
  return nombres;
}

/**
 * Los permisos son los del paquete con cualquier umask de la cuenta, también al
 * extraerlo sobre carpetas que ya estaban mal.
 */
export function comprobarPermisos(carpetas: string[]): void {
  const [, privada] = carpetas;
  const yaEstaban = [`${RAIZ_WEB}/legal`, ...(privada ? [privada] : [])].join(' ');
  const casos = [
    ['0002', '-xpzf'],
    ['0022', '-xpzf'],
    ['0077', '-xpzf'],
    // El umask común en los hostings, si a alguien se le olvida la p.
    ['0002', '-xzf'],
  ];
  for (const [umask, opciones] of casos) {
    for (const antes of ['', `mkdir -m 777 ${yaEstaban}`]) {
      const caso = `umask ${umask}, tar ${opciones}, antes: ${antes || 'nada'}`;
      const permisos = cuenta(
        [
          'set -e',
          'rm -rf permisos; mkdir permisos; cd permisos',
          `mkdir -m 750 ${RAIZ_WEB}`,
          antes,
          `umask ${umask}`,
          `tar ${opciones} ../paquete.tar.gz`,
          "find . -mindepth 1 -printf '%y%m %P\\n'",
          'cd ..; rm -rf permisos',
        ].join('\n'),
      ).split('\n');
      expect(permisos.length, caso).toBeGreaterThan(10);
      expect(permisos.filter((linea) => !/^(?:f644|d755) /.test(linea)).sort(), caso).toEqual([
        ...(privada ? [`d700 ${privada}`] : []),
        `d750 ${RAIZ_WEB}`,
      ]);
    }
  }
}

/** Apache suele correr con otro usuario, que entra a la raíz web por su grupo. */
export function comprobarOtroUsuario(): void {
  expect(cuenta(`find ${RAIZ_WEB} ! -readable`, CASA, 'www-data')).toBe('');
}

/**
 * Pide cada archivo publicado, y además una página que no existe, una redirección,
 * una carpeta y la API: los seis encabezados llegan una sola vez y con su valor,
 * aunque la petición traiga otros.
 */
async function comprobarEncabezados(): Promise<void> {
  // Solo el primer bloque: un sitio puede agregar otros debajo. Su forma la
  // comprueba tests/plantilla.spec.ts.
  const primerBloque = readFileSync(path.resolve('public', '_headers'), 'utf8')
    .split(/\r?\n/)
    .slice(1, 7)
    .join('\n');
  const esperados = [...primerBloque.matchAll(/^\s+([A-Za-z-]+):\s*(.+?)\s*$/gm)].map(
    ([, nombre, valor]) => ({ nombre, valor }),
  );
  expect(esperados).toHaveLength(6);
  const nombres = esperados.map(({ nombre }) => nombre.toLowerCase());
  const correctos = esperados.map(({ nombre, valor }) => [nombre.toLowerCase(), valor]).sort();
  // Un `Header echo` distingue mayúsculas: como están en _headers, y como los
  // manda un navegador con HTTP/2.
  const peticiones = [esperados.map(({ nombre }) => nombre), nombres].map((lista) =>
    Object.fromEntries(lista.map((nombre) => [nombre, `ajeno-${nombre}`])),
  );

  const archivos = publicados();
  expect(archivos).toEqual(expect.arrayContaining(['index.html', '404.html', '.htaccess']));
  for (const [ruta, estado] of [
    ...archivos.map((archivo) => [`/${archivo}`, archivo === '.htaccess' ? 403 : 200] as const),
    ['/', 200],
    ['/no-existe/', 404],
    ['/legal/terminos', 301],
    ['/legal/', 403],
    ['/api/solicitud.php', existsSync(path.join(SITIO, 'src', 'components', 'formulario')) ? 405 : 404],
  ] as const) {
    for (const cabeceras of peticiones) {
      const respuesta = await pedirCruda(ruta.split('/').map(encodeURIComponent).join('/'), {
        cabeceras,
      });
      expect(respuesta.estado, ruta).toBe(estado);
      const recibidos: string[][] = [];
      for (let i = 0; i < respuesta.crudas.length; i += 2) {
        const nombre = respuesta.crudas[i].toLowerCase();
        if (nombres.includes(nombre)) recibidos.push([nombre, respuesta.crudas[i + 1]]);
      }
      expect(recibidos.sort(), ruta).toEqual(correctos);
    }
  }
}

/** El .htaccess publicado pone la página 404, los encabezados y no deja listar carpetas. */
export async function comprobarHtaccess(): Promise<void> {
  await comprobarEncabezados();
  const noExiste = await pedirCruda('/no-existe/');
  const portada = await pedirCruda('/');
  expect([portada.estado, noExiste.estado]).toEqual([200, 404]);
  expect(noExiste.cuerpo).toBe(readFileSync(path.join(SITIO, 'dist', '404.html'), 'utf8'));

  // Los enlaces del pie van sin la barra final.
  const sinBarra = await pedirCruda('/legal/terminos');
  expect(sinBarra.estado).toBe(301);
  expect(sinBarra.cabeceras.location).toBe(`https://localhost:${PUERTO}/legal/terminos/`);
  const terminos = await pedirCruda('/legal/terminos/');
  expect(terminos.estado).toBe(200);
  expect(terminos.cuerpo).toBe(
    readFileSync(path.join(SITIO, 'dist', 'legal', 'terminos', 'index.html'), 'utf8'),
  );

  expect((await pedirCruda('/legal/')).estado).toBe(403);
  // Sin él, este Apache sí la lista: el 403 es de nuestro archivo.
  cuenta(`mv ${RAIZ_WEB}/.htaccess htaccess-aparte`);
  try {
    const lista = await pedirCruda('/legal/');
    expect(lista.estado).toBe(200);
    expect(lista.cuerpo).toContain('Index of /legal');
  } finally {
    cuenta(`mv htaccess-aparte ${RAIZ_WEB}/.htaccess`);
  }
  expect((await pedirCruda('/legal/')).estado).toBe(403);
}

export function comprobarRedireccion(): void {
  const { salida } = compose(
    'exec',
    '-T',
    'php',
    'curl',
    '-sI',
    'http://localhost/legal/terminos/',
  );
  expect(salida).toMatch(/^HTTP\/1\.1 301 /);
  expect(salida).toMatch(/^location: https:\/\/localhost\/legal\/terminos\/\r?$/im);
}
