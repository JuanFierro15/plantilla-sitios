# plantilla-sitios

Plantilla base en [Astro](https://astro.build) para los sitios estáticos de clientes de la agencia. Incluye un layout con SEO base, encabezados de seguridad, modo demo y una suite de pruebas con Playwright. El diseño propio de cada cliente se agrega después.

## Requisitos

- Node 24 o superior.
- npm.

## Crear un cliente nuevo

1. Crea el repositorio privado del cliente a partir de esta plantilla y clónalo:

   ```bash
   gh repo create <cliente> --private --template JuanFierro15/plantilla-sitios
   git clone https://github.com/<cuenta>/<cliente>.git
   ```

2. Entra a la carpeta del cliente e instala las dependencias:

   ```bash
   npm install
   ```

3. Configura el servicio principal, sus variantes y la ciudad del cliente en `src/lib/configuracion-seo.ts`, en los campos `servicio`, `variantes` y `ciudad` (usa `ciudad: null` si el negocio no es local). La revisión del build usa esos datos para validar el `h1` y el `<title>` de la página de inicio.

4. Completa el nombre del negocio y los textos legales como se explica en [Documentos legales](#documentos-legales), y las opciones del formulario como se explica en [Formulario de contacto](#formulario-de-contacto).

## Variables de entorno

| Variable | Uso | Valor por defecto |
| --- | --- | --- |
| `SITIO_URL` | Variable obligatoria para compilar el sitio final: si falta o está vacía, `astro build` falla con un error. La demo (`SITIO_DEMO=1`) y las pruebas (`SITIO_PRUEBAS=1`) no la necesitan. Origen público del sitio (solo esquema y dominio); se usa en `canonical`, `og:url`, `og:image` y `robots.txt`. Debe ser un origen `http` o `https` sin ruta, sin `?` ni `#`; se acepta una sola barra final. Ejemplos válidos: `https://cliente.com` y `https://cliente.com/`. Ejemplos inválidos: `https://cliente.com/inicio`, `https://cliente.com?x=1`, `https://cliente.com/#arriba` y `ftp://cliente.com`. | `https://ejemplo.com`: sin aviso al compilar la demo o las pruebas; con aviso en `astro dev`, `astro check` y `astro preview` |
| `SITIO_DEMO` | Si vale exactamente `1`, activa el modo demo: todas las páginas llevan `noindex, nofollow` y `robots.txt` permite el rastreo para que el buscador lea el `noindex`. Cualquier otro valor lo desactiva; si el valor no es vacío, `0` ni `1`, el build advierte y sigue sin modo demo. | Desactivado |
| `SITIO_PRUEBAS` | Solo para pruebas: si vale exactamente `1`, inyecta la ruta `/prueba-jsonld` y compila en `dist-pruebas/` en vez de `dist/`. Nunca lo definas en producción; sin esa variable el build no incluye esa página. | Desactivado |
| `SITIO_PRUEBA_SEO` | Solo para pruebas: si vale exactamente `1` junto con `SITIO_PRUEBAS=1`, inyecta la página `/prueba-seo`, que rompe las reglas de SEO a propósito para comprobar que el build se detiene. Sin esa variable la página no existe. | Desactivado |

## Conectar la demo a Cloudflare Pages

En Cloudflare Pages crea el proyecto conectado al repositorio del cliente con estos ajustes:

- Comando de build: `npm run build`
- Carpeta de salida: `dist`
- Variable de entorno: `NODE_VERSION=24`
- Variable de entorno: `SITIO_DEMO=1`
- Variable de entorno: `SITIO_URL` con el origen de la demo en Cloudflare Pages (por ejemplo, `https://cliente.pages.dev`, sin ruta)

En Cloudflare Pages las variables de entorno se definen aparte para *Production* y para *Preview*: configura `SITIO_URL` y `SITIO_DEMO` en cada entorno según corresponda (por ejemplo, el dominio final en *Production* y la URL de la demo con `SITIO_DEMO=1` en *Preview*). Revisa las dos secciones antes de desplegar.

No definas `SITIO_PRUEBAS` en Cloudflare Pages: es solo para la suite de pruebas y nunca debe estar en producción.

La demo se publica sin indexación en buscadores gracias al modo demo. El `noindex` solo cubre las páginas HTML (no los PDF ni las imágenes de `public/`). Los encabezados de seguridad los toma Cloudflare Pages desde `public/_headers`, que se copia a `dist/_headers`.

## Permitir un mapa o un video embebido

La política `Content-Security-Policy` no permite iframes de terceros por defecto. Para incrustar un mapa o un video:

1. Agrega el dominio del proveedor a la directiva `frame-src` en `public/_headers` (por ejemplo, `frame-src https://www.google.com https://www.youtube.com;`).
2. Agrega el mismo cambio con los mismos valores en `public/.htaccess`, dentro del `Header always set Content-Security-Policy`.
3. Actualiza el valor esperado de `Content-Security-Policy` en la prueba 11 de `tests/plantilla.spec.ts` para que la prueba de encabezados siga reflejando el valor real.

La directiva `form-action 'self'` bloquea los formularios que envían a otro dominio. Para permitirlo, agrega el dominio del proveedor a `form-action` en `public/_headers` y `public/.htaccess` y actualiza la prueba 11, igual que con `frame-src`.

## Publicar el sitio final en Apache o LiteSpeed

1. Corre `npm run build:final` con `SITIO_URL` definida: el comando detiene la publicación si queda una marca o un borrador y regenera `servidor/privado/vigentes.json`.
2. Sube el contenido de `dist/` al hosting compartido (por ejemplo, HostGator). `dist/` ya incluye `.htaccess` con los encabezados de seguridad, la redirección a HTTPS y la página 404. Es un archivo oculto: si subes con el Administrador de archivos de cPanel, activa «Mostrar archivos ocultos» y confirma que quedó en `public_html`.
3. Define `SITIO_URL` con el origen del dominio final al momento de compilar (por ejemplo, `https://cliente.com`, sin ruta). No definas `SITIO_DEMO` (o déjalo distinto de `1`) para que el sitio no quede en modo demo, y no definas `SITIO_PRUEBAS`.
4. Borra la demo de Cloudflare Pages (o quita su despliegue) cuando el sitio final esté publicado.
5. Si el sitio tiene el formulario, sube `vigentes.json` a la ruta configurada en `config.php` cada vez que recompiles el sitio (ver [Servidor del formulario](#servidor-del-formulario)).

## Reglas de SEO

Al terminar `npm run build`, una integración de Astro revisa el HTML solo de las páginas que genera Astro (toma la lista de páginas del build), no de los archivos `.html` copiados desde `public/`, como la verificación de Google Search Console. Aplica el mismo filtro que el sitemap: salta la `404`, `/prueba-jsonld` y, fuera del modo demo, las páginas con `<meta name="robots" content="noindex...">`. Además salta las páginas de redirección (`<meta http-equiv="refresh">`), en demo y fuera de demo. Las páginas revisadas son las del sitemap menos las que llevan `noindex` fuera de demo y las de redirección. Si alguna regla falla, el build imprime cada problema con la ruta de la página y la regla, y termina con un error. Si todo pasa, imprime `Revisión SEO: <n> páginas sin problemas`.

Las reglas son:

- **R1:** exactamente un `h1` por página.
- **R2:** el primer encabezado es el `h1` y la jerarquía no baja más de un nivel a la vez (saltar de `h1` a `h3` es un error; subir de nivel está bien).
- **R3 (solo la página de inicio, `/`):** el `h1` tiene 10 palabras o menos, contiene el servicio principal o una de sus variantes y contiene la ciudad si el negocio es local.
- **R4 (solo la página de inicio):** el `<title>` contiene el servicio principal o una variante y la ciudad si el negocio es local.
- **R5:** el `<title>` existe, no está vacío, mide 60 caracteres o menos y no se repite entre páginas revisadas.
- **R6:** la `<meta name="description">` existe y mide entre 120 y 160 caracteres.
- **R7:** toda `<img>` tiene el atributo `alt` (puede quedar vacío en una imagen decorativa).

El servicio, sus variantes y la ciudad se configuran en `src/lib/configuracion-seo.ts`, en los campos `servicio`, `variantes` y `ciudad`. Al crear un cliente nuevo, cambia esos tres campos: si el negocio no es local, usa `ciudad: null`.

Cuando el build falla por SEO, lee las líneas que nombran cada página y su regla, corrige el texto o la etiqueta correspondiente en la página y vuelve a correr `npm run build`. La regla de redacción del `h1` es: dice el servicio principal (y la ciudad, si el negocio es local) en 10 palabras o menos, sin metáforas. Las frases de marca van debajo, como texto y no como título.

La revisión garantiza que la estructura de las páginas cumpla estas reglas; no garantiza un puesto en Google.

## Documentos legales

Las páginas legales salen de `src/content/legal/`. Cada cliente completa:

- El nombre comercial en `negocio.nombre`, dentro de `src/lib/negocio.ts`. Se usa en el `<title>` de las páginas legales, en la barra superior, en el pie y en el aviso de copyright.
- Los textos de los documentos, reemplazando las marcas `[[PENDIENTE: …]]` y `[[EJEMPLO: …]]` de cada `v1.md`. El detalle de qué significa cada marca y cómo se versionan los documentos está en `src/content/legal/README.md`.
- Las opciones del formulario en `src/lib/formulario.json`: los textos de las casillas (`casillas`) y las opciones de servicio (`servicios`) que se publican en `vigentes.json`.

La demo (`SITIO_DEMO=1`) muestra las marcas resaltadas para revisarlas con el cliente. `npm run build:final` no deja publicar ninguna marca ni ningún documento en borrador: si quedan, el build se detiene y nombra el archivo.

Si el negocio no vende ni cobra a distancia, borra la carpeta `src/content/legal/reembolso/` completa y la sección "Retracto y reembolso" de `src/content/legal/terminos/v1.md`. Sin esa carpeta, el sitio no publica la página de reembolso, el pie no la enlaza, el sitemap no la lista y `vigentes.json` no la incluye. Si otro documento publicado sigue enlazando `/legal/reembolso`, el build se detiene y nombra el archivo.

## Formulario de contacto

El formulario está en `src/components/formulario/Formulario.astro` y la portada lo muestra en la sección `#contacto` de `src/pages/index.astro`, después del primer párrafo.

Las opciones del grupo "Servicios" del selector "¿Qué te interesa?" y los textos de las casillas (`casillas`) se cambian en `src/lib/formulario.json`. Las opciones `pqr` ("Petición, queja o reclamo") y `datos-personales` ("Mis datos personales") siempre aparecen en el grupo "Otras solicitudes" y no van en ese archivo. `npm run vigentes` y `npm run build:final` rechazan un `formulario.json` que el servidor no aceptaría: los ids de servicio van en minúsculas sin tilde, empiezan por letra, usan dígitos y guiones y miden hasta 30 caracteres, y cada etiqueta es un texto de 1 a 100 caracteres sin espacios al inicio ni al final. El archivo debe traer exactamente las claves `casillas` (con `terminos`, `datos` y `publicidad`) y `servicios`.

Al cambiar `src/lib/formulario.json`, actualiza también los valores de la plantilla que están escritos a mano en `tests/formulario/formulario.spec.ts` (la prueba F1, `TEXTOS` y todos los ids de servicio), en `tests/formulario/formulario.e2e.ts` (`TEXTOS` y los ids de servicio), en `tests/servidor/vigentes-formulario.spec.ts` y en `tests/servidor/vigentes.spec.ts`; si no, esas pruebas fallan con otro archivo.

En la demo (`SITIO_DEMO=1`) el formulario valida igual que en producción pero no envía datos: muestra el mensaje de que es una página de demostración.

`npm run test:formulario` prueba el formulario de punta a punta contra el servidor real en Docker (proyecto `sitio-formulario`, puerto `8088` o el que indiques con `FORMULARIO_PUERTO`) y necesita Docker en marcha. Al terminar, el script baja el proyecto `sitio-formulario`.

### Quitar el formulario

Si un cliente no lleva formulario:

1. En `src/pages/index.astro`, quita el `import` de `Formulario` y la sección `#contacto` completa junto con su regla `#contacto` del `<style>`; o, si la sección se queda con otro contenido, el `import` y solo el `<div data-seccion="formulario">`.
2. Borra `src/components/formulario/`, `src/lib/opciones-formulario.ts`, `tests/formulario/formulario.spec.ts`, `tests/formulario/formulario.e2e.ts`, `tests/formulario/formulario-plantilla.spec.ts`, `tests/formulario/probar-formulario.spec.ts`, `tests/formulario/config.formulario.php`, `scripts/probar-formulario.mjs`, `playwright.formulario.config.ts` y `servidor/docker/compose.formulario.yaml`, y quita el script `test:formulario` de `package.json` y el trabajo `formulario` completo de `.github/workflows/ci.yml` (si se queda, el CI falla en cada PR). El trabajo `servidor` se queda: prueba `servidor/`, que sigue en el repositorio.
3. No subas `servidor/` ni `vigentes.json` al hosting.
4. Revisa en los textos legales las secciones que hablan del formulario.

No borres `src/content/legal/aviso-privacidad/` (el build lo exige) ni `src/lib/formulario.json` (lo lee `scripts/vigentes.mjs`).

No borres `tests/formulario/build-final.spec.ts`, `tests/formulario/fake-child-process.mjs` ni `tests/formulario/reloj-simulado.mjs`, que prueban `npm run build:final`.

## Servidor del formulario

El formulario envía los datos a `servidor/publico/solicitud.php`, que usa el
código privado de `servidor/privado/` para guardar la solicitud y el
consentimiento en MySQL y avisar por correo. En el hosting compartido se
instala así:

1. **Base de datos y usuarios.** Crea la base de datos (por ejemplo `sitio`) y
   dos usuarios:

   - El usuario del sitio (por ejemplo `sitio_web`) solo necesita
     `SELECT, INSERT, UPDATE, DELETE` sobre la base. Es el que usa
     `solicitud.php` al atender un envío.
   - El usuario de administración (por ejemplo `sitio_admin`) es el que corre
     las migraciones; necesita permisos para crear tablas, índices y
     disparadores. Las migraciones de `servidor/migraciones/` crean las tablas
     (`001_tablas.sql`) y dos disparadores sobre `consentimientos`
     (`002_disparadores_consentimientos.sql`) que impiden editar o borrar
     consentimientos: solo se pueden insertar. Para crear disparadores, MySQL
     pide el privilegio `TRIGGER` y, si el registro binario está activado,
     además `SUPER` o `log_bin_trust_function_creators = 1`; el usuario del
     sitio no debe tener permisos para crear ni borrar disparadores.

2. **Archivos públicos y privados.**

   - Sube `servidor/publico/solicitud.php` a `public_html/api/solicitud.php`.
   - Copia el contenido de `servidor/privado/` a la carpeta privada
     `servidor-formulario/`, al lado de `public_html` (fuera de la web). Allí
     van también `config.php`, `vigentes.json` y las dependencias de Composer:
     instálalas en esa misma carpeta con `composer install --no-dev` (el repo
     usa `composer install --working-dir=/home/sitio/servidor-formulario --no-interaction --no-progress`
     en `scripts/probar-servidor.mjs` para las pruebas), para que exista
     `servidor-formulario/vendor/autoload.php`. Así no se instala PHPUnit en el
     hosting.
   - Sube `servidor/migraciones/` a la carpeta `migraciones/` que está junto a
     `servidor-formulario/` (fuera de `public_html`; en Docker se monta en
     `/home/sitio/migraciones`, junto a `/home/sitio/servidor-formulario`).
     `migrar.php` busca las migraciones primero en
     `dirname(__DIR__) . '/migraciones'`, es decir, en esa carpeta hermana de
     `servidor-formulario/`, y si no existe ahí, dentro de
     `servidor-formulario/migraciones/`.

3. **Configuración.** Copia `servidor/privado/config.ejemplo.php` como
   `servidor-formulario/config.php` y llena cada clave:

   - `origenes`: lista de orígenes permitidos para la página y para la
     cabecera `Origin` de las peticiones (esquema y dominio, con barra final
     opcional; sin ruta). El servidor compara `Origin` contra esta lista pero
     no envía cabeceras CORS.
   - `limite_por_hora`: envíos permitidos por hora desde una misma IP.
   - `sal_ip`: sal larga y aleatoria de 16 caracteres o más; no uses la del
     ejemplo. Con la sal de ejemplo o una más corta, el formulario responde
     error interno.
   - `prefijo_radicado`: de 2 a 4 letras mayúsculas sin tilde (por ejemplo
     `SW`). Identifica las solicitudes de este sitio y forma los radicados
     `<PREFIJO>-AAAAMMDD-NNNN`. No se cambia después de publicar, porque los
     radicados anteriores dejarían de reconocerse (incluido `titular.php`).
   - `vigentes`: ruta al archivo `vigentes.json` (por ejemplo
     `__DIR__ . '/vigentes.json'`).
   - `base_datos`: conexión MySQL con el usuario del sitio (`sitio_web`).
   - `base_datos_admin`: conexión MySQL con el usuario de administración
     (`sitio_admin`), que usan las migraciones.
   - `correo`: servidor SMTP, remitente y destinatarios del aviso. Si falta o
     está mal configurado, la solicitud se guarda igual pero no se envía el
     aviso.

4. **Publicar y subir `vigentes.json`.** Compila el sitio y sube `dist/` como
   se explica en [Publicar el sitio final en Apache o LiteSpeed](#publicar-el-sitio-final-en-apache-o-litespeed).
   Cada vez que recompiles el sitio, sube `vigentes.json` a la ruta de la clave
   `vigentes` de `config.php`. Ese archivo trae los documentos, las casillas y
   la clave `servicios`: un objeto con los ids y las etiquetas visibles de las
   opciones de "¿Qué te interesa?". Las casillas y `servicios` salen de
   `src/lib/formulario.json`. Las opciones `pqr` ("Petición, queja o
   reclamo") y `datos-personales` ("Mis datos personales") son fijas del
   servidor y no van en `servicios`. Si `vigentes.json` falta, no se puede leer
   o no trae `servicios` con la forma esperada, el formulario responde `500`
   `{"error":"interno"}` y no guarda la solicitud.

5. **Migraciones y atención de derechos.** Desde la carpeta
   `servidor-formulario/`, corre:

   ```bash
   php migrar.php
   ```

   Aplica las migraciones pendientes de `servidor/migraciones/` con el usuario
   `base_datos_admin` y las anota en la tabla `migraciones`; si no hay
   pendientes, no cambia nada.

   Para suprimir datos, registrar eventos y buscar solicitudes por teléfono,
   `php titular.php` se corre desde la misma carpeta y solo funciona en la
   línea de comandos. Los comandos que acepta su ayuda son:

   ```bash
   php titular.php suprimir <radicado> --canal <canal> --atendio <nombre> [--detalle <texto>]
   php titular.php evento <tipo> [--radicado <radicado>] --canal <canal> --atendio <nombre> [--detalle <texto>]
   php titular.php buscar <telefono>
   ```

   Los canales válidos son `whatsapp`, `telefono`, `correo`, `formulario` y
   `presencial`; los tipos de evento son `revocacion`, `baja-publicidad`,
   `consulta` y `reclamo` (`revocacion` y `baja-publicidad` exigen
   `--radicado`). `suprimir` borra nombre, teléfono y mensaje de la solicitud,
   la marca como `suprimida` y registra el evento; el radicado debe tener el
   prefijo configurado en `prefijo_radicado`. Si `prefijo_radicado` falta o no
   es válido, `titular.php` sale con código 1 sin tocar la base.

6. **Pruebas.** `npm run test:servidor` corre las pruebas PHPUnit del servidor
   contra MySQL 8.0 y Mailpit en Docker. Necesita Docker instalado y no usa tu
   PHP local.

## Comandos

```bash
npm run dev           # servidor de desarrollo
npm run build         # compila el sitio estático en dist/
npm run build:final   # compila el sitio final con el freno de documentos legales y regenera vigentes.json
npm run vigentes      # regenera servidor/privado/vigentes.json sin compilar
npm run preview       # sirve dist/ localmente
npm run check         # revisa tipos y errores de Astro
npm test              # ejecuta las pruebas de Playwright
npm run test:servidor # corre las pruebas PHPUnit del servidor en Docker
npm run test:formulario # pruebas de punta a punta del formulario (necesita Docker)
```

`npm test` compila en `dist-pruebas/`, que está en `.gitignore` y nunca se sube al hosting.

La suite completa (tipos, página, servidor y formulario) corre en GitHub Actions en cada push de un PR y en `main`: `.github/workflows/ci.yml`. En tu computador basta con las pruebas de lo que cambiaste, por ejemplo `npm test -- tests/seo.spec.ts`; el PR se fusiona cuando la suite de su último commit pasa.

**Aviso:** varias pruebas esperan los datos de ejemplo. Al cambiar el nombre del negocio, completar los textos legales, borrar `src/content/legal/reembolso/` o reemplazar este README, fallan aunque el sitio esté bien. Mientras se resuelve la [issue #9 de la plantilla](https://github.com/JuanFierro15/plantilla-sitios/issues/9), actualiza en esas pruebas los valores esperados.
