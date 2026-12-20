# Documentos legales

Cada documento vive en su carpeta y cada versión en su propio archivo:

```
src/content/legal/
├── terminos/v1.md
├── datos-personales/v1.md
├── cookies/v1.md
├── reembolso/v1.md          (opcional: solo si el negocio vende o cobra a distancia)
└── aviso-privacidad/v1.md   (texto corto que va debajo del formulario)
```

Los `v1.md` de la plantilla son plantillas: el responsable de los datos es el
cliente y Pharos Dev es el encargado. Antes del sitio final, el cliente da
sus datos, se completa cada marca y una abogada revisa los textos.

## Qué completa cada cliente

- **Marcas `[[PENDIENTE: …]]`:** un dato que falta y que la ley pide (nombre o
  razón social, NIT o cédula, dirección, correo, teléfono) o una sección que
  hay que escribir para el negocio (las condiciones comerciales de los
  términos). La marca entera se reemplaza por el dato o el texto.
- **Marcas `[[EJEMPLO: …]]`:** un texto propuesto (el nombre comercial, el
  canal de publicidad, los plazos de conservación). Si sirve para el
  cliente, se quitan los corchetes y la etiqueta y queda el texto; si no, se
  cambia.
- El freno es `npm run build:final`: falla si alguna versión que se va a
  publicar (la vigente y las anteriores ya en vigor de los documentos con
  página, y la vigente del aviso de privacidad) tiene `borrador: true` o
  alguna de las dos marcas (sin distinguir mayúsculas). Las versiones con
  vigencia futura no se publican ni cuentan. La demo sí muestra las marcas,
  resaltadas, para revisarlas con el cliente.
- **`vigencia`:** la fecha desde la que rige el texto aprobado del cliente.
  Una fecha futura deja el documento sin versión vigente y el build falla.

## Si el negocio no vende ni cobra a distancia

La política de reembolso y retracto solo hace falta si el cliente vende o
cobra por el sitio, por WhatsApp o por teléfono. Si no, se borra la carpeta
`reembolso/` completa y la sección "Retracto y reembolso" de los términos.
Sin la carpeta, el sitio no publica la página ni su enlace del pie, y
`vigentes.json` no la lleva. Si algún documento publicado sigue enlazando
`/legal/reembolso`, el build se detiene y nombra el archivo.

## Reglas

- **Una versión publicada en el sitio final no se edita.** Un cambio crea
  `v2.md` (con `version: 2` y su nueva `vigencia`) y la anterior sigue
  publicada en `/legal/<documento>/<vigencia>`, porque el registro de cada
  aceptación apunta a la versión que esa persona leyó (id, versión y huella
  SHA-256 del texto publicado).
- **Un borrador que solo estuvo en la demo se corrige en su mismo archivo**
  hasta que se apruebe: la demo no registra aceptaciones. No se deja atrás
  como versión anterior, porque el sitio final publica también las anteriores
  y el freno las revisa todas.
- La versión vigente es la de número mayor cuya `vigencia` ya llegó.
  `borrador: true` marca que esa versión todavía no está aprobada.
- **Nombres de archivo:** en el origen legal solo se permiten
  `<documento>/v<n>.md` (con `<documento>` uno de `terminos`,
  `datos-personales`, `cookies`, `reembolso` o `aviso-privacidad`, y `<n>` un
  entero desde 1 sin ceros a la izquierda) y `README.md` en la raíz. Cualquier
  otro `.md`, en cualquier profundidad, detiene el build.
- Front matter de cada archivo:
  - `titulo`: el título visible.
  - `documento`: el id de la carpeta (`terminos`, `datos-personales`,
    `cookies`, `reembolso`, `aviso-privacidad`).
  - `version`: entero, empieza en 1, y coincide con `<n>` del nombre del
    archivo.
  - `vigencia`: fecha `AAAA-MM-DD` desde la que rige (también es la ruta de
    la versión). La vigencia crece con la versión: si `vN` tiene número mayor
    que `vM`, su vigencia es posterior.
  - `borrador`: `true` mientras el cliente no apruebe el texto y la abogada
    no lo revise.
- `vigencia`, `version`, `documento` y `borrador` se escriben **sin comillas
  ni comentarios `#`**, y `borrador` es `true` o `false` en minúsculas. Cada
  campo va en una sola línea `campo: valor`, sin sangría, sin líneas de
  comentario y sin valores de varias líneas (`>` o `|`). Si no, el build se
  detiene.
- **La versión vigente se decide al compilar.** El día en que entra en vigor
  una versión nueva hay que volver a compilar el sitio con
  `npm run build:final` (que también regenera `servidor/privado/vigentes.json`)
  y subir los dos juntos. Si no, el servidor rechaza los envíos con "Recarga
  la página: el documento cambió.".
- **Subida en binario:** los archivos se suben en binario (cPanel con `.zip`,
  SFTP o FTP binario), nunca FTP en modo ASCII, que cambia los saltos de línea
  y la huella.
- Las cédulas no se publican en la demo: van solo en el sitio final.

Estos textos no son asesoría jurídica: una abogada los revisa antes de
publicar el sitio final de cada cliente.
