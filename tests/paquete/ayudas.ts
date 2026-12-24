import { expect } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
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

export function compose(...argumentos: string[]): Resultado {
  const { status, stdout, stderr } = spawnSync('docker', [...COMPOSE, ...argumentos], {
    encoding: 'utf8',
  });
  return { estado: status, salida: stdout ?? '', error: stderr ?? '' };
}

/** Corre una orden con el usuario de la cuenta, como por SSH en el hosting. */
export function cuenta(orden: string): string {
  const { estado, salida, error } = compose(
    'exec',
    '-T',
    '--user',
    CUENTA,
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
export function pedirCruda(ruta: string): Promise<{ estado: number; cuerpo: string }> {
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
          resolver({ estado: res.statusCode ?? 0, cuerpo: Buffer.concat(partes).toString('utf8') }),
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

/** En la raíz web están lo compilado y `ademas`, todo con permisos 644, y nada más. */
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
