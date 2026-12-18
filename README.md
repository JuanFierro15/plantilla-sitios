# plantilla-sitios

Plantilla base en [Astro](https://astro.build) para los sitios estáticos de clientes de Pharos Dev. Incluye un layout con SEO base, encabezados de seguridad, modo demo y una suite de pruebas con Playwright. El diseño propio de cada cliente se agrega después.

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

## Variables de entorno

| Variable | Uso | Valor por defecto |
| --- | --- | --- |
| `SITIO_URL` | URL pública del sitio; se usa en `canonical`, `og:url` y `robots.txt`. | `https://ejemplo.com` |
| `SITIO_DEMO` | Si vale exactamente `1`, activa el modo demo: todas las páginas llevan `noindex, nofollow` y `robots.txt` bloquea el rastreo. Cualquier otro valor lo desactiva. | Desactivado |

## Conectar la demo a Cloudflare Pages

En Cloudflare Pages crea el proyecto conectado al repositorio del cliente con estos ajustes:

- Comando de build: `npm run build`
- Carpeta de salida: `dist`
- Variable de entorno: `NODE_VERSION=24`
- Variable de entorno: `SITIO_DEMO=1`
- Variable de entorno: `SITIO_URL` con la URL de la demo en Cloudflare Pages

La demo se publica sin indexación en buscadores gracias al modo demo. Los encabezados de seguridad los toma Cloudflare Pages desde `public/_headers`, que se copia a `dist/_headers`.

## Publicar el sitio final en Apache o LiteSpeed

1. Corre `npm run build`.
2. Sube el contenido de `dist/` al hosting compartido (por ejemplo, Hostinger). `dist/` ya incluye `.htaccess` con los encabezados de seguridad, la redirección a HTTPS y la página 404.
3. Define `SITIO_URL` con el dominio final al momento de compilar. No definas `SITIO_DEMO` (o déjalo distinto de `1`) para que el sitio no quede en modo demo.
4. Borra la demo de Cloudflare Pages (o quita su despliegue) cuando el sitio final esté publicado.

## Comandos

```bash
npm run dev      # servidor de desarrollo
npm run build    # compila el sitio estático en dist/
npm run preview  # sirve dist/ localmente
npm run check    # revisa tipos y errores de Astro
npm test         # ejecuta las pruebas de Playwright
```
