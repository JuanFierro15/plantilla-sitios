#!/usr/bin/env node
// Prueba varios sitios en una misma cuenta de cPanel: publica dos dominios
// adicionales al lado de un sitio principal, cada uno con el paquete que arma
// el comando real, y comprueba que lo que se le hace a uno no toca a los demás.
//   npm run test:cuenta
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CARPETA_PRIVADA,
  CASA,
  MOTORES,
  RAIZ_WEB,
  armar,
  crearEnsayo,
  env,
  extraer,
  probarCon,
} from './probar-paquete.mjs';

export const PUERTO = process.env.CUENTA_PUERTO ?? '8454';

// ---- Dónde queda cada sitio en la cuenta. Solo se dice aquí. ----
const CARPETA_SITIOS = 'sitios';
/** La carpeta que agrupa los dominios adicionales. */
export const AGRUPA = `${CASA}/${CARPETA_SITIOS}`;

function carpetas(sitio) {
  return {
    sitio,
    web: `${sitio}/${RAIZ_WEB}`,
    privada: `${sitio}/${CARPETA_PRIVADA}`,
    paquetes: `${sitio}/paquetes`,
  };
}

/** El sitio que ya estaba en la cuenta. No sale de un paquete ni usa la base. */
export const PRINCIPAL = {
  dominio: 'principal.test',
  carpetas: carpetas(CASA),
  pagina: '<!doctype html><title>Principal</title><h1>Sitio principal de la cuenta</h1>\n',
  marca: 'clave_del_sitio_principal',
};

// El primer dominio es el comienzo del segundo, como cliente.com y cliente.com.co.
// Las bases llevan el prefijo de la cuenta, como en cPanel, y solo cambian donde
// la primera tiene un guion bajo: en un permiso de MySQL, `_` vale por cualquier
// letra.
export const SITIOS = [
  { dominio: 'cliente.test', base: 'cuenta_cliente_a', prefijo: 'CRT' },
  { dominio: 'cliente.testigo.test', base: 'cuenta_cliente2a', prefijo: 'LRG' },
].map((sitio) => ({
  ...sitio,
  origen: `https://${sitio.dominio}:${PUERTO}`,
  carpetas: carpetas(`${AGRUPA}/${sitio.dominio}`),
  usuarios: {
    web: { usuario: `${sitio.base}_web`, clave: `clave_web_${sitio.base}` },
    admin: { usuario: `${sitio.base}_admin`, clave: `clave_admin_${sitio.base}` },
  },
}));

export const VERSIONES = [1, 2];
/** Lo que distingue en la página una versión de otra. */
export const textoDeVersion = (version) => `Versión ${version} del ensayo`;
/** El .tar.gz de una versión, en la carpeta de su sitio. */
export const paqueteDe = (sitio, version) => `${sitio.carpetas.paquetes}/${version}.tar.gz`;

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const COPIAS = path.join(raiz, 'test-results', 'cuenta');

const ensayo = crearEnsayo('cuenta', COPIAS);
export const COMPOSE = ensayo.compose;
const { docker, enLaCuenta, bajar } = ensayo;

const leer = (...partes) =>
  readFileSync(path.join(raiz, ...partes), 'utf8').replaceAll('\r\n', '\n');

/**
 * Pone los valores del sitio. Cada texto debe estar las veces que se dicen: uno
 * que falte o sobre dejaría lo mismo en los dos sitios, y ninguna prueba lo vería.
 */
function llenar(archivo, texto, cambios) {
  return cambios.reduce((actual, [buscado, veces, valor]) => {
    const partes = actual.split(buscado);
    if (partes.length - 1 !== veces) {
      throw new Error(`${archivo} trae ${buscado} ${partes.length - 1} veces y se esperaban ${veces}.`);
    }
    return partes.join(valor);
  }, texto);
}

function ponerVersion(copia, version) {
  const ruta = path.join(copia, 'src', 'layouts', 'Base.astro');
  const partes = readFileSync(ruta, 'utf8').split('</body>');
  if (partes.length !== 2) throw new Error('src/layouts/Base.astro debe tener un solo </body>.');
  writeFileSync(ruta, partes.join(`<p>${textoDeVersion(version)}</p></body>`));
}

/** Arma los paquetes de todos los sitios y devuelve dónde quedó cada uno. */
async function armarPaquetes() {
  const paquetes = [];
  mkdirSync(path.join(COPIAS, 'paquetes'), { recursive: true });
  for (const sitio of SITIOS) {
    for (const version of VERSIONES) {
      console.log(`\n== Paquete ${version} de ${sitio.dominio} ==`);
      const armado = await armar({
        copia: path.join(COPIAS, 'sitio'),
        origen: sitio.origen,
        cambiar: (copia) => ponerVersion(copia, version),
      });
      // La copia se borra al armar el siguiente.
      const archivo = path.join(COPIAS, 'paquetes', `${sitio.base}-${version}.tar.gz`);
      renameSync(armado, archivo);
      paquetes.push({ sitio, version, archivo });
    }
  }
  return paquetes;
}

/**
 * Los usuarios y permisos de 01_base.sql, con los nombres y claves del sitio.
 * El permiso lleva los guiones bajos escapados, como los pone cPanel.
 */
function sqlDe({ base, usuarios: { web, admin } }) {
  const archivo = '01_base.sql';
  const sql = llenar(archivo, leer('servidor', 'docker', 'inicio', archivo), [
    ['EXISTS sitio ', 1, `EXISTS ${base} `],
    ['ON sitio.*', 2, `ON \`${base.replaceAll('_', '\\_')}\`.*`],
    ["'sitio_web'@'%'", 2, `'${web.usuario}'@'%'`],
    ["'sitio_admin'@'%'", 2, `'${admin.usuario}'@'%'`],
    ["'clave_sitio_pruebas'", 1, `'${web.clave}'`],
    ["'clave_admin_pruebas'", 1, `'${admin.clave}'`],
  ]);
  if (sql.includes('sitio')) throw new Error(`${archivo} trae otro «sitio» sin cambiar.`);
  return sql;
}

function configDe({ origen, base, prefijo, usuarios: { web, admin } }) {
  const archivo = 'config.cuenta.php';
  const config = llenar(archivo, leer('tests', 'cuenta', archivo), [
    ['__ORIGEN__', 1, origen],
    ['__SAL_IP__', 1, `sal-de-pruebas-cuenta-${base}-1234567890`],
    ['__PREFIJO__', 1, prefijo],
    ['__BASE__', 2, base],
    ['__USUARIO_WEB__', 1, web.usuario],
    ['__CLAVE_WEB__', 1, web.clave],
    ['__USUARIO_ADMIN__', 1, admin.usuario],
    ['__CLAVE_ADMIN__', 1, admin.clave],
  ]);
  // __DIR__ es de PHP y __MARCA__ está en el comentario que las explica.
  const sobran = config.replace('__DIR__', '').replace('__MARCA__', '').match(/[\w-]*__[\w-]*/g);
  if (sobran) throw new Error(`${archivo} trae ${sobran.join(', ')} sin cambiar.`);
  return config;
}

// Lo que hace el hosting: el dominio y su raíz web, y la base con sus usuarios.
async function agregarDominio(sitio) {
  const { dominio, carpetas: donde } = sitio;
  const archivo = `sitio-${dominio}.conf`;
  await docker(
    'exec',
    '-T',
    'php',
    'bash',
    '-c',
    [
      'set -e',
      'cd /etc/apache2/sites-available',
      // Después de paquete.conf en orden alfabético: el primero atiende los
      // dominios que ningún otro nombra, y ese es el sitio principal.
      `sed -e 's#${PRINCIPAL.carpetas.web}#${donde.web}#' -e 's#^<VirtualHost.*#&\\n    ServerName ${dominio}#' paquete.conf > ${archivo}`,
      // sed no avisa si no encontró qué cambiar.
      ...[`DocumentRoot ${donde.web}`, `<Directory ${donde.web}>`, `ServerName ${dominio}`].map(
        (linea) =>
          `grep -qF '${linea}' ${archivo} || { echo 'A ${archivo} le falta: ${linea}' >&2; exit 1; }`,
      ),
      `a2ensite sitio-${dominio}`,
    ].join('\n'),
  );
  await docker('exec', '-T', 'db', 'mysql', '-uroot', '-proot_pruebas', '-e', sqlDe(sitio));
}

const prepararRaizWeb = ({ web }) => [
  `install -d -m 750 ${web} ${web}/cgi-bin ${web}/.well-known`,
  `echo hosting > ${web}/.well-known/hosting.txt`,
];

const publicarPrincipal = () =>
  enLaCuenta([
    ...prepararRaizWeb(PRINCIPAL.carpetas),
    `echo '${PRINCIPAL.pagina.trim()}' > ${PRINCIPAL.carpetas.web}/index.html`,
    `install -d -m 700 ${PRINCIPAL.carpetas.privada}`,
    `echo "<?php return ['clave' => '${PRINCIPAL.marca}'];" > ${PRINCIPAL.carpetas.privada}/config.php`,
    `chmod 600 ${PRINCIPAL.carpetas.privada}/config.php`,
  ]);

// Los pasos de quien publica, en la carpeta del sitio.
async function publicar(sitio, paquetes) {
  const { carpetas: donde } = sitio;
  await enLaCuenta([
    `mkdir -p ${donde.sitio}`,
    ...prepararRaizWeb(donde),
    `install -d -m 700 ${donde.paquetes}`,
  ]);
  for (const { version, archivo } of paquetes.filter((paquete) => paquete.sitio === sitio)) {
    // docker cp deja el archivo a nombre de root: la cuenta lo copia.
    const subido = `/tmp/${sitio.base}-${version}.tar.gz`;
    await docker('cp', archivo, `php:${subido}`);
    await enLaCuenta([`install -m 644 ${subido} ${paqueteDe(sitio, version)}`]);
  }
  await enLaCuenta(
    [
      ...extraer(paqueteDe(sitio, 1)),
      `cat > ${donde.privada}/config.php <<'FIN'\n${configDe(sitio)}FIN`,
      `chmod 600 ${donde.privada}/config.php`,
      `php ${donde.privada}/migrar.php`,
    ],
    donde.sitio,
  );
}

/** Levanta la cuenta con el sitio principal y los dos dominios en su versión 1. */
async function levantar(paquetes) {
  await docker('up', '--build', '--wait');
  await publicarPrincipal();
  for (const sitio of SITIOS) {
    await agregarDominio(sitio);
    await publicar(sitio, paquetes);
  }
  await docker('exec', '-T', 'php', 'apache2ctl', 'graceful');
  // Apache relee los dominios sin avisar cuándo termina.
  await enLaCuenta(
    SITIOS.map(
      ({ dominio, origen }) =>
        `timeout 20 bash -c 'until curl -sk --resolve ${dominio}:443:127.0.0.1 https://${dominio}/ | grep -q "${origen}/"; do sleep 0.2; done' || { echo "${dominio} no responde con su página" >&2; exit 1; }`,
    ),
  );
}

/** El entorno de esta cuenta: el compose es el del paquete, en otro puerto. */
function prepararEntorno() {
  Object.assign(env, { PAQUETE_PUERTO: PUERTO, BASE_DATOS_IMAGEN: MOTORES.mysql });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length > 2) {
    process.stderr.write('Este comando no recibe argumentos.\n');
    process.exitCode = 2;
  } else {
    prepararEntorno();
    await ensayo.ejecutar(async () => {
      const paquetes = await armarPaquetes();
      bajar();
      try {
        await levantar(paquetes);
        await probarCon('playwright.cuenta.config.ts', 'tests/cuenta/cuenta.e2e.ts');
      } finally {
        bajar();
      }
    });
  }
}
