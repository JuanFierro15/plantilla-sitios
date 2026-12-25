import { expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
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

// Lo que comparten formulario.e2e.ts y pagina.e2e.ts. Los contenedores los
// levanta y los baja scripts/probar-paquete.mjs.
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
}

export function compose(...argumentos: string[]): Resultado {
  const { status, stdout, stderr } = spawnSync('docker', [...COMPOSE, ...argumentos], {
    encoding: 'utf8',
  });
  return { estado: status, salida: stdout ?? '', error: stderr ?? '' };
}

/** Corre una orden con el usuario de la cuenta, como por SSH en el hosting. */
export function cuenta(orden: string, usuario: string = CUENTA): string {
  const { estado, salida, error } = compose(
    'exec',
    '-T',
    '--user',
    usuario,
    '--workdir',
    CASA,
    'php',
    'bash',
    '-c',
    orden,
  );
  expect(estado, `${orden}\n${error}`).toBe(0);
  return salida.trim();
}

/**
 * Pide la ruta tal cual: el navegador resolvería los `..` antes de enviarla.
 * Cada petición abre su conexión (`agent: false`): Apache cierra a los 5 s las
 * que quedan libres, y reusar una en ese momento falla.
 */
export function pedirCruda(ruta: string): Promise<Respuesta> {
  return new Promise((resolver, rechazar) => {
    const opciones = {
      host: 'localhost',
      port: PUERTO,
      path: ruta,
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

/**
 * En la raíz web están lo compilado y `ademas`, y nada más. Los archivos quedan
 * en 644 y las subcarpetas en 755: en algunos hostings los lee otro usuario.
 */
export function comprobarRaizWeb(ademas: string[]): void {
  const dist = path.join(SITIO, 'dist');
  const esperados = readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entrada) => entrada.isFile())
    .map((entrada) =>
      path.relative(dist, path.join(entrada.parentPath, entrada.name)).split(path.sep).join('/'),
    )
    .filter((ruta) => ruta !== '_headers');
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
  expect(cuenta(`find ${RAIZ_WEB} ! -readable`, 'www-data')).toBe('');
}

/** El .htaccess publicado pone la página 404, los encabezados y no deja listar carpetas. */
export async function comprobarHtaccess(): Promise<void> {
  const encabezados = [
    ...readFileSync(path.resolve('public', '_headers'), 'utf8').matchAll(
      /^\s+([A-Za-z-]+):\s*(.+?)\s*$/gm,
    ),
  ];
  expect(encabezados).toHaveLength(6);
  const noExiste = await pedirCruda('/no-existe/');
  const portada = await pedirCruda('/');
  expect([portada.estado, noExiste.estado]).toEqual([200, 404]);
  expect(noExiste.cuerpo).toBe(readFileSync(path.join(SITIO, 'dist', '404.html'), 'utf8'));
  for (const { cabeceras } of [portada, noExiste]) {
    for (const [, nombre, valor] of encabezados) {
      expect(cabeceras[nombre.toLowerCase()], nombre).toBe(valor);
    }
  }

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
