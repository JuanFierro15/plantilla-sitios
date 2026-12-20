# Documentos legales

Cada documento vive en su carpeta y cada versión en su propio archivo:

```
src/content/legal/
├── terminos/v1.md
├── datos-personales/v1.md
├── cookies/v1.md
├── reembolso/v1.md
└── aviso-privacidad/v1.md   (texto corto que va debajo del formulario)
```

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
  - `borrador`: `true` mientras no la apruebe Juan y la revise la abogada.
- `vigencia`, `version`, `documento` y `borrador` se escriben **sin comillas
  ni comentarios `#`**, y `borrador` es `true` o `false` en minúsculas. Cada
  campo va en una sola línea `campo: valor`, sin sangría, sin líneas de
  comentario y sin valores de varias líneas (`>` o `|`). Si no, el build se
  detiene.
- **Marcas:**
  - `[[PENDIENTE: …]]`: un dato que falta y que la ley pide (cédula o NIT,
    dirección, correo, IVA). La demo puede mostrarlas; el sitio final no.
  - `[[EJEMPLO: …]]`: una condición comercial propuesta, para que Juan la
    confirme o la corrija en un borrador.
  - El freno es `npm run build:final`: falla si alguna versión que se va a
    publicar (la vigente y las anteriores ya en vigor de los cuatro documentos
    con página, y la vigente del aviso de privacidad) tiene `borrador: true` o
    alguna de las dos marcas (sin distinguir mayúsculas). Las versiones con
    vigencia futura no se publican ni cuentan.
- **La versión vigente se decide al compilar.** El día en que entra en vigor
  una versión nueva hay que volver a compilar el sitio y regenerar
  `servidor/privado/vigentes.json` con `node scripts/vigentes.mjs`, y subir los
  dos juntos. Si no, el servidor rechaza los envíos con "Recarga la página: el
  documento cambió.".
- **Subida en binario:** los archivos se suben en binario (cPanel con `.zip`,
  SFTP o FTP binario), nunca FTP en modo ASCII, que cambia los saltos de línea
  y la huella.
- Las cédulas no se publican en la demo: van solo en el sitio final.

No es asesoría jurídica: los textos se redactaron con el marco de
`planificacion/etapas/1-piloto-pharos/revision/marco-legal.md` y una abogada
los revisa antes del sitio final.
