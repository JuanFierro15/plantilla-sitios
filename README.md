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

4. Llena los datos del negocio y los precios como se explica en [Datos del negocio](#datos-del-negocio), completa los textos legales como se explica en [Documentos legales](#documentos-legales), y las opciones del formulario como se explica en [Formulario de contacto](#formulario-de-contacto).

## Variables de entorno

| Variable | Uso | Valor por defecto |
| --- | --- | --- |
| `SITIO_URL` | Variable obligatoria para compilar el sitio final: si falta o está vacía, `astro build` falla con un error. La demo (`SITIO_DEMO=1`) y las pruebas (`SITIO_PRUEBAS=1`) no la necesitan. Origen público del sitio (solo esquema y dominio); se usa en `canonical`, `og:url`, `og:image` y `robots.txt`. Debe ser un origen `http` o `https` sin ruta, sin `?` ni `#`; se acepta una sola barra final. Ejemplos válidos: `https://cliente.com` y `https://cliente.com/`. Ejemplos inválidos: `https://cliente.com/inicio`, `https://cliente.com?x=1`, `https://cliente.com/#arriba` y `ftp://cliente.com`. | `https://ejemplo.com`: sin aviso al compilar la demo o las pruebas; con aviso en `astro dev`, `astro check` y `astro preview` |
| `SITIO_DEMO` | Si vale exactamente `1`, activa el modo demo: todas las páginas llevan `noindex, nofollow` y `robots.txt` permite el rastreo para que el buscador lea el `noindex`. Cualquier otro valor lo desactiva; si el valor no es vacío, `0` ni `1`, el build advierte y sigue sin modo demo. Un [sitio de muestra](#sitios-de-muestra) no se indexa con ningún valor. | Desactivado |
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

La demo se publica sin indexación en buscadores gracias al modo demo. El `noindex` solo cubre las páginas HTML (no los PDF ni las imágenes de `public/`). Los encabezados de seguridad los toma Cloudflare Pages desde `public/_headers`, que se copia a `dist/_headers`. No los pone en lo que responden `_worker.js`, la carpeta `functions/` ni las redirecciones de `_redirects`: por eso la prueba 11 se detiene si aparece uno de ellos.

## Sitios de muestra

Un sitio de muestra enseña el trabajo de la agencia con un negocio ficticio y nunca debe salir en los buscadores. En ese repositorio, pon `SITIO_DE_MUESTRA` en `true` en `src/lib/negocio.ts`. Con cualquier valor de `SITIO_DEMO`:

- todas las páginas llevan `noindex, nofollow`, y las que tenían `canonical` lo conservan;
- `robots.txt` permite el rastreo y no anuncia el sitemap;
- el pie avisa que el negocio es ficticio;
- la revisión de SEO del build sigue revisando todas las páginas.

`SITIO_URL` se exige igual que en cualquier sitio.

**En el sitio de un cliente queda en `false`.** Si alguien la deja en `true`, Google no mostraría el sitio, así que `npm run build:final` se detiene y lo dice. Para publicar una muestra con ese comando hay que declararlo: `npm run build:final -- --muestra`.

## Permitir un mapa o un video embebido

La política `Content-Security-Policy` no permite iframes de terceros por defecto. Para incrustar un mapa o un video:

1. Agrega el dominio del proveedor a la directiva `frame-src` en `public/_headers` (por ejemplo, `frame-src https://www.google.com https://www.youtube.com;`).
2. Agrega el mismo cambio con los mismos valores en `public/.htaccess`, dentro del `Header always set Content-Security-Policy`.
3. Actualiza el valor esperado de `Content-Security-Policy` en la prueba 11 de `tests/plantilla.spec.ts` para que la prueba de encabezados siga reflejando el valor real.

La directiva `form-action 'self'` bloquea los formularios que envían a otro dominio. Para permitirlo, agrega el dominio del proveedor a `form-action` en `public/_headers` y `public/.htaccess` y actualiza la prueba 11, igual que con `frame-src`.

## Publicar el sitio final en Apache o LiteSpeed

`npm run paquete`, con `SITIO_URL` definida con el origen del dominio final (por ejemplo, `https://cliente.com`, sin ruta), arma en `paquete/` el archivo que se sube a cPanel. Corre `npm run build:final`, así que se detiene si queda un texto legal en borrador o una marca. Necesita Docker.

- [docs/publicar.md](docs/publicar.md): cómo publicar, comprobar el sitio, subir una versión nueva y volver atrás. Empieza por comprobar que la cuenta de cPanel no sea de otro sitio: cada sitio va en su propia cuenta.
- [docs/operacion.md](docs/operacion.md): cómo atender a quien pregunta por sus datos y cómo cambiar un documento legal.

## Reglas de SEO

Al terminar `npm run build`, una integración de Astro revisa el HTML solo de las páginas que genera Astro (toma la lista de páginas del build), no de los archivos `.html` copiados desde `public/`, como la verificación de Google Search Console. Aplica el mismo filtro que el sitemap: salta la `404`, `/prueba-jsonld` y, fuera del modo demo y de los sitios de muestra, las páginas con `<meta name="robots" content="noindex...">`. Además salta las páginas de redirección (`<meta http-equiv="refresh">`), en demo y fuera de demo. Las páginas revisadas son las del sitemap menos las que llevan `noindex` (salvo en demo y en los sitios de muestra, donde lo llevan todas) y las de redirección. Si alguna regla falla, el build imprime cada problema con la ruta de la página y la regla, y termina con un error. Si todo pasa, imprime `Revisión SEO: <n> páginas sin problemas`.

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

## Datos del negocio

Los datos del cliente van en dos archivos: `src/lib/negocio.ts` y `src/lib/precios.json`. De ellos salen los datos del negocio en la página, las etiquetas para redes, los íconos y los datos para buscadores. El título, el `h1` y los textos de la portada se escriben en `src/pages/index.astro`.

- Un dato mal escrito detiene `npm run build` con un mensaje que nombra el archivo y el campo.
- Un dato que el cliente no tiene va en `null`, sin comillas, y su pieza no sale. `nombre` es obligatorio.
- `iconos` y `otros` nunca van en `null`: si no hay nada, van en `[]` y `{}`. Con `null`, el build se detiene con un error que no nombra el campo.
- Los textos van sin espacios al inicio ni al final y nunca vacíos.

### Campos de `negocio.ts`

| Campo | Cómo va | Dónde sale |
| --- | --- | --- |
| `nombre` | Texto. | Pie, páginas legales, redes y buscadores. |
| `whatsapp` | `57` y diez dígitos, entre comillas, sin `+`, espacios ni guiones. | Enlace en «Contacto», si la portada tiene esa sección, y teléfono para buscadores. |
| `correo` | Completo, como `hola@ejemplo.com`, sin tildes, eñes ni espacios. | Enlace en «Contacto», si la portada tiene esa sección. |
| `direccion` | Texto. | «Dónde estamos» y buscadores. |
| `zona` | Texto: una referencia para llegar. | «Dónde estamos»; no llega a los buscadores. |
| `ciudad` | Texto. | «Dónde estamos» y buscadores. |
| `departamento` | Texto. | «Dónde estamos» y buscadores. |
| `horario` | Ver [Horario](#horario). | Sección «Horario» y buscadores. |
| `buscadores` | Ver [Buscadores](#buscadores). | Datos para buscadores de la portada. |
| `imagenRedes` | Ver [Imagen e íconos](#imagen-e-íconos). | Al compartir la portada y, con `buscadores`, en sus datos. |
| `iconos` | Ver [Imagen e íconos](#imagen-e-íconos). | Todas las páginas. |

`ciudad` no reemplaza la de `src/lib/configuracion-seo.ts`, que es la que revisa el SEO.

`SITIO_DE_MUESTRA`, al final de `negocio.ts`, queda en `false` en el sitio de un cliente (ver [Sitios de muestra](#sitios-de-muestra)).

Un ejemplo completo:

```ts
export const negocio: Negocio = {
  nombre: 'Restaurante de Ejemplo',
  whatsapp: '573000000000',
  correo: 'hola@ejemplo.com',
  direccion: 'Calle 1 # 2-3',
  zona: 'frente al parque principal',
  ciudad: 'Neiva',
  departamento: 'Huila',
  horario: {
    dias: {
      lunes: [],
      martes: [{ abre: '12:00', cierra: '15:00' }, { abre: '18:00', cierra: '22:00' }],
      miércoles: [{ abre: '12:00', cierra: '22:00' }],
      jueves: [{ abre: '12:00', cierra: '22:00' }],
      viernes: [{ abre: '18:00', cierra: '02:00' }],
      sábado: [{ abre: '12:00', cierra: '23:59' }],
      domingo: [{ abre: '12:00', cierra: '17:00' }],
    },
    festivos: [{ abre: '12:00', cierra: '17:00' }],
    abiertoAhora: true,
  },
  buscadores: {
    tipo: 'Restaurant',
    otros: { servesCuisine: 'Comida colombiana' },
  },
  imagenRedes: {
    ruta: '/redes.jpg',
    ancho: 1200,
    alto: 630,
    alt: 'Mesas del restaurante',
  },
  iconos: [
    { rel: 'icon', href: '/favicon.svg', type: 'image/svg+xml' },
    { rel: 'apple-touch-icon', href: '/apple-touch-icon.png', sizes: '180x180' },
  ],
};
```

### Horario

- `dias` lleva siempre los siete días, escritos como en el ejemplo (`miércoles` y `sábado` con tilde). Una lista vacía es un día cerrado.
- Cada franja tiene `abre` y `cierra` en `HH:MM` de 24 horas, de `00:00` a `23:59`, y las dos horas no pueden ser iguales.
- Las franjas de un día van en el orden en que abren, sin cruzarse ni tocarse.
- Si `cierra` es menor que `abre`, cierra al día siguiente. Esa franja debe ser la última del día y no puede cruzarse con la primera del día siguiente.
- `festivos` usa las mismas franjas. En `null`, el sitio no dice nada de los festivos; en `[]`, dice que está cerrado.
- Hace falta al menos una franja en la semana o en los festivos.
- `abiertoAhora: true` muestra si está abierto a la hora de Colombia y exige que `festivos` no sea `null`. Si no lo quieres, va en `false`.

### Buscadores

- Con `buscadores: null`, el sitio no lleva datos para buscadores.
- `tipo` es un tipo de [schema.org](https://schema.org/LocalBusiness), como `Restaurant` o `Dentist`.
- `otros` son más propiedades de schema.org, sin valores vacíos ni `null`: si un dato falta, quita la propiedad.
- No repitas en `otros` lo que ya sale de los demás campos (nombre, teléfono, dirección, horario y precios): gana el dato del campo.

### Imagen e íconos

- Los archivos van en `public/`, y su ruta empieza por una sola `/`: `public/redes.jpg` se escribe `/redes.jpg`.
- `imagenRedes` lleva `ruta`, `ancho` y `alto` (enteros en píxeles, sin comillas) y `alt`, que dice qué se ve.
- `iconos` es una lista. Cada uno lleva `rel` y `href` (la ruta del archivo) y, si aplican, `type` y `sizes`.

El build no comprueba que esos archivos existan ni que el `tipo` exista en schema.org: revísalo a mano.

### Precios

`src/lib/precios.json` es una lista y cada elemento solo admite los campos de abajo. Si no hay precios, va `[]` y la sección «Precios» no sale.

```json
[
  { "id": "almuerzo", "nombre": "Almuerzo del día", "detalle": null, "precio": 18000 },
  { "id": "clase-cocina", "nombre": "Clase de cocina", "detalle": "Incluye ingredientes", "precio": 80000, "minutos": 90 }
]
```

- `id`: no se repite; solo minúsculas sin tilde ni eñe, dígitos y guiones.
- `nombre`: texto.
- `detalle`: texto o `null`, pero el campo va siempre.
- `precio`: entero en pesos desde 1000, sin comillas, puntos ni signo de pesos.
- `minutos`: opcional, entero desde 1 y sin comillas. Si no aplica, quita el campo.

## Documentos legales

Las páginas legales salen de `src/content/legal/`. Cada cliente completa:

- El nombre comercial en `negocio.nombre`, dentro de `src/lib/negocio.ts` (ver [Datos del negocio](#datos-del-negocio)). Se usa en el `<title>` de las páginas legales, en la barra superior, en el pie y en el aviso de copyright.
- Los textos de los documentos, reemplazando las marcas `[[PENDIENTE: …]]` y `[[EJEMPLO: …]]` de cada `v1.md`. El detalle de qué significa cada marca y cómo se versionan los documentos está en `src/content/legal/README.md`.
- Las opciones del formulario en `src/lib/formulario.json`: los textos de las casillas (`casillas`) y las opciones de servicio (`servicios`) que se publican en `vigentes.json`.

La demo (`SITIO_DEMO=1`) muestra las marcas resaltadas para revisarlas con el cliente. `npm run build:final` no deja publicar ninguna marca ni ningún documento en borrador: si quedan, el build se detiene y nombra el archivo.

Si el negocio no vende ni cobra a distancia, borra la carpeta `src/content/legal/reembolso/` completa y la sección "Retracto y reembolso" de `src/content/legal/terminos/v1.md`. Sin esa carpeta, el sitio no publica la página de reembolso, el pie no la enlaza, el sitemap no la lista y `vigentes.json` no la incluye. Si otro documento publicado sigue enlazando `/legal/reembolso`, el build se detiene y nombra el archivo.

## Formulario de contacto

El formulario está en `src/components/formulario/Formulario.astro` y la portada lo muestra en la sección `#contacto` de `src/pages/index.astro`, después del primer párrafo.

Las opciones del grupo "Servicios" del selector "¿Qué te interesa?" y los textos de las casillas (`casillas`) se cambian en `src/lib/formulario.json`. Las opciones `pqr` ("Petición, queja o reclamo") y `datos-personales` ("Mis datos personales") siempre aparecen en el grupo "Otras solicitudes" y no van en ese archivo. `npm run vigentes` y `npm run build:final` rechazan un `formulario.json` que el servidor no aceptaría: los ids de servicio van en minúsculas sin tilde, empiezan por letra, usan dígitos y guiones y miden hasta 30 caracteres, y cada etiqueta es un texto de 1 a 100 caracteres sin espacios al inicio ni al final. El archivo debe traer exactamente las claves `casillas` (con `terminos`, `datos` y `publicidad`) y `servicios`.

Al cambiar ese archivo no hay que tocar las pruebas: las del comportamiento usan uno fijo, `tests/fixtures/formulario.json`, y las del sitio real (`tests/formulario/formulario-sitio.spec.ts` y `npm run test:formulario`) leen el del cliente.

En la demo (`SITIO_DEMO=1`) el formulario valida igual que en producción pero no envía datos: muestra el mensaje de que es una página de demostración.

`npm run test:formulario` prueba el formulario de punta a punta contra el servidor real en Docker (proyecto `sitio-formulario`, puerto `8088` o el que indiques con `FORMULARIO_PUERTO`) y necesita Docker en marcha. Al terminar, el script baja el proyecto `sitio-formulario`.

### Quitar el formulario

Si un cliente no lleva formulario:

1. En `src/pages/index.astro`, sigue uno de estos dos caminos:
   - **Conservar los enlaces de WhatsApp y correo:** la sección `#contacto` se queda con `EnlacesContacto`. Quita el `import` de `Formulario` y solo el `<div data-seccion="formulario">` con lo que tiene dentro. Si `whatsapp` y `correo` están en `null`, la sección quedaría sin forma de contacto: sigue el otro camino.
   - **Quitar la sección completa:** se van también esos enlaces. Quita la sección `#contacto`, los `import` de `Formulario` y de `EnlacesContacto`, y la regla `#contacto` del `<style>` (si el `<style>` queda vacío, quítalo también).
2. Borra `src/components/formulario/`, `src/lib/opciones-formulario.ts`, `tests/formulario/formulario.spec.ts`, `tests/formulario/formulario.e2e.ts`, `tests/formulario/formulario-plantilla.spec.ts`, `tests/formulario/formulario-sitio.spec.ts`, `tests/formulario/probar-formulario.spec.ts`, `tests/formulario/mensaje-telefono.spec.ts`, `tests/formulario/config.formulario.php`, `scripts/probar-formulario.mjs`, `playwright.formulario.config.ts`, `servidor/docker/compose.formulario.yaml`, `tests/paquete/formulario.e2e.ts` y `tests/paquete/config.paquete.php`, y quita el script `test:formulario` de `package.json` y el trabajo `formulario` completo de `.github/workflows/ci.yml` (si se queda, el CI falla en cada PR). El trabajo `servidor` se queda: prueba `servidor/`, que sigue en el repositorio. El trabajo `paquete` también, pero solo con `sin-formulario`: quita `mysql` y `mariadb` de la lista `variante` en `ci.yml` y de la lista `PAQUETE` en `scripts/cambios-ci.mjs`.
3. En `playwright.config.ts`, quita la variable `FORMULARIO_ORIGEN_PRUEBAS` del `webServer` y su comentario. En `.gitignore`, quita `dist-formulario/` y `tests/formulario/.generado/`.
4. En este `README.md`, quita la sección "Formulario de contacto" completa (guarda en "Servidor del formulario" los párrafos de abajo que dicen qué no borrar); la línea de `npm run test:formulario` y la palabra "formulario" de la lista de la suite completa, en "Comandos"; y las menciones del paso 4 de "Crear un cliente nuevo" y de "Documentos legales". En "Servidor del formulario", di que el sitio no lo usa.
5. No subas `servidor/` ni `vigentes.json` al hosting: `npm run paquete` los deja fuera, y se detiene si esta receta quedó a medias.
6. Ajusta los textos legales que hablan del formulario. Es un cambio de contenido: apruébalo con el cliente y con quien revisa los textos.
   - `datos-personales`: secciones 2, 3, 4, 6 y 7. La 7 cambia de fondo, porque sin formulario el sitio no guarda datos en ningún servidor.
   - `terminos`: la introducción y las secciones 2, 4 y 10.
   - `reembolso`: el paso 1 de la sección 3.
   - `cookies`: el punto sobre el envío abusivo, en "Este sitio no usa cookies".

Las descripciones de las páginas legales (`src/lib/legal.ts`) sirven con y sin formulario: no hay que cambiarlas.

No borres `src/content/legal/aviso-privacidad/` (el build lo exige) ni `src/lib/formulario.json` (lo lee `scripts/vigentes.mjs`). Tampoco borres `tests/fixtures/formulario.json`: lo leen las pruebas de `tests/servidor/` y `tests/probar-cliente.spec.ts`.

No borres `tests/formulario/build-final.spec.ts`, `tests/formulario/fake-child-process.mjs` ni `tests/formulario/reloj-simulado.mjs`, que prueban `npm run build:final`.

## Servidor del formulario

El formulario usa el servidor PHP y MySQL que vive en `servidor/`.
La configuración y las pruebas están en [servidor/README.md](servidor/README.md); la publicación en cPanel, en [docs/publicar.md](docs/publicar.md).

## Comandos

```bash
npm run dev           # servidor de desarrollo
npm run build         # compila el sitio estático en dist/
npm run build:final   # compila el sitio final con el freno de documentos legales y regenera vigentes.json
npm run paquete       # corre build:final y arma en paquete/ el .tar.gz que se sube al hosting (necesita Docker)
npm run vigentes      # regenera servidor/privado/vigentes.json sin compilar
npm run preview       # sirve dist/ localmente
npm run check         # revisa tipos y errores de Astro
npm test              # ejecuta las pruebas de Playwright
npm run test:servidor # corre las pruebas PHPUnit del servidor en Docker
npm run test:formulario # pruebas de punta a punta del formulario (necesita Docker)
npm run test:paquete # prueba el paquete extraído en un Apache como el del hosting (necesita Docker)
npm run test:cuenta # prueba varios sitios en una misma cuenta de cPanel (necesita Docker)
npm run test:cliente # simula los datos de un cliente y corre Playwright en una copia
```

`npm test` compila en `dist-pruebas/`, que está en `.gitignore` y nunca se sube al hosting.

`npm run test:cliente` es de la plantilla: copia el repositorio a `.cliente-simulado/`, aplica los datos de un cliente de prueba y corre Playwright en esa copia; en los sitios de clientes no se usa. Sin opciones usa la variante `completo`: nombre, textos legales sin reembolso, README y un `formulario.json` de un solo servicio. `npm run test:cliente -- --variante formulario tests/formulario tests/servidor` cambia solo `src/lib/formulario.json`, por uno de seis servicios, y corre esas dos carpetas.

`npm run test:cuenta` también es de la plantilla y no se usa en los sitios de clientes: publica dos sitios más en la cuenta de un sitio principal y comprueba que publicar, actualizar o retirar uno no toca a los demás. Usa el puerto `8454` o el que indiques con `CUENTA_PUERTO`, así que puede correr a la vez que `npm run test:paquete`.

La suite completa (tipos, página, servidor, formulario, paquete, varios sitios en una cuenta y cliente simulado) corre en GitHub Actions en cada push de un PR y en `main`: `.github/workflows/ci.yml`. Las pruebas del servidor corren con MySQL 8.0 y con MariaDB 10.6; en un PR, la segunda solo si el PR cambia algo que la afecta. La prueba del paquete corre siempre en `main`, y en un PR también, salvo que solo cambie documentos u otras pruebas; la de varios sitios en una cuenta corre en esos mismos casos, pero solo en el repositorio de la plantilla. Las listas están en `scripts/cambios-ci.mjs`. Si proteges `main` con checks obligatorios, no marques los del paquete, el de la cuenta ni el de MariaDB: un PR que no los corre quedaría esperándolos. En tu computador basta con las pruebas de lo que cambiaste, por ejemplo `npm test -- tests/seo.spec.ts`; el PR se fusiona cuando la suite de su último commit pasa.
