# Operación: datos personales y documentos legales

Cómo atender a quien pregunta por sus datos, cómo probar una autorización y
cómo cambiar un documento legal. Los plazos y lo que se conserva los fija la
política de tratamiento de datos (secciones 5, 6 y 8): si cambia, manda ella.

En un sitio sin formulario el servidor no guarda datos de nadie. De esta guía
aplican los plazos para responder, a quien escriba por WhatsApp o por correo, y
[Publicar una versión nueva de un documento legal](#publicar-una-versión-nueva-de-un-documento-legal).

Falta el borrado de las solicitudes viejas cuando vence el plazo de la sección
8: está pendiente en la issue #41.

Los comandos se corren por SSH en la carpeta de inicio del hosting
(`/home/<usuario>`), y las consultas SQL, en **phpMyAdmin** con la base
escogida. Cambia `<radicado>` por el de la solicitud. Las dos cosas dejan ver datos personales: no copies resultados en
issues, en el repositorio ni en chats que no sean con el titular.

## Atender una consulta o un reclamo

| Qué pide | Es | Plazo | Si no alcanzas |
| --- | --- | --- | --- |
| Saber qué datos tenemos, o la prueba de su autorización | consulta | 10 días hábiles | avisar antes de que venza, con el motivo: 5 días hábiles más |
| Corregir, borrar o revocar | reclamo | 15 días hábiles | avisar antes de que venza, con el motivo: 8 días hábiles más |

Si a un reclamo le falta información, se pide en los 5 días siguientes. Si pasan
2 meses sin que la envíe, se entiende que desistió.

### 1. Encontrar sus solicitudes

Con el radicado ya la tienes. Con el teléfono, corre antes la primera línea: sin
ella, el número queda escrito en el historial de la terminal del hosting, aunque
después lo suprimas. Dura hasta que cierres la sesión.

```bash
set +o history
php servidor-formulario/titular.php buscar "300 000 0001"
```

Sale una línea por solicitud: radicado, fecha y hora de Colombia, tipo, servicio
y estado.

- **Un celular colombiano** se busca una sola vez: salen también las solicitudes
  que lo tienen con `+57`, con `57` o con `0057`.
- **Un fijo o un número de otro país** se busca siempre cinco veces, aunque la
  primera ya muestre algo, porque cada persona lo escribe distinto:
  1. con `+` y el código del país: `"+1 300 000 0001"`;
  2. con el código y sin el `+`: `"1 300 000 0001"`;
  3. con `00` y el código: `"00 1 300 000 0001"`;
  4. sin el código: `"300 000 0001"`;
  5. como se marca allá mismo: un fijo, solo con sus 7 dígitos, `"234 5678"`; un
     número de otro país, con el `0` inicial, `"0300 000 0001"`.

  Si una forma responde que el teléfono no es válido, es muy larga y nadie pudo
  guardarla así: sigue con las otras.

Pueden salir solicitudes de otras personas: sin su código, un número de otro país
se ve igual que un celular colombiano, y esa búsqueda muestra también los
guardados con `+57`. Por eso, antes de hacer lo que pide, sigue el paso 2.

Una solicitud suprimida ya no tiene teléfono: esa solo se encuentra por
radicado.

### 2. Confirmar que es el titular

**Si pide no recibir más publicidad, hazlo hoy mismo** (paso 3), sin confirmar nada y
aunque pida algo más. Lo demás sigue aquí.

**Sin confirmar, no muestres, corrijas, borres ni entregues nada.** Lo atiendes tú solo
si se cumplen las cuatro condiciones:

1. te escribe por WhatsApp **desde el teléfono guardado** en la solicitud;
2. pide por sus propios datos;
3. te da el nombre guardado **a la primera**;
4. ningún otro caso frena una solicitud con ese teléfono (la tabla de abajo).

**Con todo lo demás, decide el responsable de los datos.** No busques el motivo, no des
otra oportunidad y no digas qué falló.

Haz esto en orden, el mismo día que llega:

1. **Busca.** Mira el teléfono guardado en la solicitud que pide (consulta del paso 3) y
   búscalo como en el paso 1. Si no da un radicado, busca el número que dé o, si no, el
   número desde el que escribe. Usa solo las que en esa consulta tengan ese mismo
   teléfono: las demás pueden ser de otras personas.
2. **Mira los eventos** de cada radicado (paso 4): cada caso frena según su última marca.
3. **Anota el caso antes de preguntar nada.** Si otro caso lo frena o la solicitud está
   suprimida, es `Con el responsable`, llegue como llegue. Si no, mira la tabla:

   | Marca | Cuándo | ¿Frena otro caso? |
   | --- | --- | --- |
   | `En trámite` | escribe desde el teléfono guardado y solo pide por sus propios datos | sí |
   | `Espera su mensaje` | llegó de cualquier otra forma y solo pide por sus propios datos | no |
   | `Con el responsable` | todo lo demás: pide por otra persona, el titular murió, no la hizo, no puede escribir desde ahí… | sí |
   | `Cerrado` | ya se hizo lo que pidió, o el responsable decidió | no; si pasó por el responsable, sí, salvo que diga «vuelve al trato normal» |

   ```bash
   php servidor-formulario/titular.php evento reclamo --canal whatsapp --atendio "Nombre de quien atiende" --detalle "En trámite: pide borrar sus datos. <radicado> <radicado>"
   ```

   Cambia la marca, el canal y lo que pide; si solo quiere saber qué datos tenemos, o la
   prueba, es `consulta`. Van todos los radicados, también los suprimidos, sin `--radicado`
   y sin datos personales. Si no hay ninguno, anótalo igual. Si llega otro después, repite
   con él los puntos 1 y 2 y anótalo: si tiene otro teléfono, o algo lo frena o está
   suprimido, el caso pasa al responsable.

   **El número que responde aquí es el del caso.** Todo lo que pase después se anota con
   ese mismo comando, la marca nueva, ese número y los radicados:
   `--detalle "Cerrado, caso <número>: se borraron sus datos. <radicado> <radicado>"`.
   Mira después la consulta de cada día: debe mostrarlo o, si lo cerraste, faltar solo ese.
   Una petición nueva es un caso nuevo.

   Si es `Con el responsable`, cuéntaselo ya, sin esperar a que conteste el nombre.
4. **Si escribe por WhatsApp y pide por sus datos, pídele nombre y apellido,** siempre: así
   la pregunta no dice si ese número está guardado. Compáralo solo si quedó `En trámite`, y
   cuenta solo lo que conteste a esa pregunta. Coincide si son iguales un nombre y un
   apellido, sin mirar tildes; si no se guardó apellido, todo lo guardado. Se compara con
   la solicitud que quiere ver, cambiar o borrar, no con la que acaba de enviar; si no dio
   un radicado, haz lo que pide solo en las que tengan ese nombre, sin mencionar las otras.
5. **Mira otra vez los eventos.** Si se cumplen las cuatro condiciones, haz lo que pide
   (paso 3), respóndele en ese chat y anota `Cerrado`.
6. **Si no se cumplen,** mándale la respuesta de abajo, siempre la misma, exista o no la
   solicitud. Si estaba `En trámite`, pásalo al responsable:

   > Recibimos tu petición y te respondemos a más tardar el [fecha en que vence el
   > plazo]. Para cuidar los datos, solo damos información o hacemos cambios si la
   > persona lo confirma desde el teléfono que dejó en el formulario. Si es el tuyo,
   > escríbenos por WhatsApp desde ese número. Si no puedes escribir desde ahí, ya lo
   > hiciste o pides por otra persona, dínoslo aquí mismo: lo revisa el responsable de los
   > datos. Cómo los tratamos: https://[dominio]/legal/datos-personales/

Si un caso que `Espera su mensaje` escribe desde el teléfono guardado, empieza de nuevo en
el punto 1 con el mismo número: **el plazo cuenta desde que entró.** Si contesta otra cosa,
pásalo al responsable ese mismo día. También si en 3 días hábiles no escribe, o no te
contesta el nombre.

**Pasarlo al responsable** es anotar `Con el responsable` y contárselo **en ese momento**,
con los radicados, qué pide, por dónde escribió, qué pasó y **qué día vence el plazo, que
no se detiene**. Los datos guardados muéstraselos en persona; no los mandes por chat.

El teléfono es el mismo solo si:

- es un celular colombiano: escribe desde `+57 3…` y el guardado es ese celular, con `57`
  o `0057` delante o sin él; o
- el guardado empieza por `+` o por `00` y el código del país, y es igual, con todos sus
  dígitos.

**El responsable de los datos** es quien decide sobre ellos en el negocio; si nadie más lo
hace, el dueño. Decide por escrito qué prueba pedir (en un reclamo, en los 5 días
siguientes) y qué responder. Si tiene dudas, le pregunta al abogado antes de que venza el
plazo. Mientras no quede decidido, no se muestra, cambia ni borra nada. Si el plazo va a
vencer, avísale a la persona antes, con el motivo, como dice la tabla del comienzo.

El responsable puede escribir o llamar al teléfono guardado si le sirve y está seguro de
cuál es el número, sin contar qué datos tenemos. Al terminar anota `Cerrado` y qué
decidió, con «vuelve al trato normal» si sus próximas peticiones ya no las decide él.

### 3. Hacer lo que pide

**Consultar.** Lo que se guarda de una solicitud:

```sql
SELECT radicado,
       DATE_SUB(creada_utc, INTERVAL 5 HOUR) AS fecha_colombia,
       servicio, nombre, telefono, mensaje, estado
FROM solicitudes
WHERE radicado = '<radicado>';
```

Además se guarda la prueba de la autorización (más abajo). Respóndele y deja la
constancia:

```bash
php servidor-formulario/titular.php evento consulta --radicado <radicado> --canal whatsapp --atendio "Nombre de quien atiende" --detalle "Se le enviaron sus datos"
```

**Corregir.** Cambia solo el campo que pidió (`nombre` o `telefono`) y deja la
constancia, sin escribir en ella el dato personal. El teléfono va sin espacios,
guiones, puntos ni paréntesis, como lo guarda el formulario: con ellos, `buscar`
no lo vuelve a encontrar.

```sql
UPDATE solicitudes SET telefono = '3000000009'
WHERE radicado = '<radicado>' AND estado <> 'suprimida';
```

Si dice que no cambió ninguna fila, mírala con la consulta de arriba: ya tenía
ese dato, o está suprimida y no hay nada que corregir. Si cambió:

```bash
php servidor-formulario/titular.php evento reclamo --radicado <radicado> --canal whatsapp --atendio "Nombre de quien atiende" --detalle "Se corrigió el teléfono"
```

**No recibir más publicidad.** Saca el número de la lista de difusión el mismo día. Para
esto no pidas nombre ni abras un caso, y hazlo también si piden sacar otro número: no se
muestra ni se borra nada, y se puede deshacer. De esto responde solo que a ese número no
le llegarán más promociones, aparezca o no en `buscar`.

Deja la constancia con cada radicado de ese mismo teléfono (paso 2). `publicidad` sigue en
`1`, porque es la prueba de lo que aceptó ese día:

```bash
php servidor-formulario/titular.php evento baja-publicidad --radicado <radicado> --canal whatsapp --atendio "Nombre de quien atiende"
```

Si no tiene solicitudes, anótalo así, sin escribir el número:

```bash
php servidor-formulario/titular.php evento reclamo --canal whatsapp --atendio "Nombre de quien atiende" --detalle "Cerrado: baja de publicidad de un número sin solicitudes"
```

**Revocar la autorización.** Queda la constancia, pero **no borra nada**: si
también pide borrar, sigue con la supresión.

```bash
php servidor-formulario/titular.php evento revocacion --radicado <radicado> --canal whatsapp --atendio "Nombre de quien atiende"
```

**Borrar.** Quita el nombre, el teléfono y el mensaje, y deja la constancia en
el mismo paso. **No se puede deshacer.** Antes mira si es o fue cliente, y
pregúntale si quiere la prueba de su autorización: después de borrar ya no hay con
qué confirmarlo, y tendría que decidirlo el responsable de los datos.

```bash
php servidor-formulario/titular.php suprimir <radicado> --canal whatsapp --atendio "Nombre de quien atiende"
```

**Si es o fue cliente, no corras ese comando.** La sección 8 de la política dice
qué se conserva y por cuánto tiempo, sin usarlo para nada más:

1. Sácalo de la lista de difusión y registra `evento baja-publicidad`.
2. Borra lo que no haga falta conservar, como el mensaje:

   ```sql
   UPDATE solicitudes SET mensaje = NULL WHERE radicado = '<radicado>';
   ```

3. Registra `evento reclamo` y dile en la respuesta qué se conserva y por qué.

Al suprimir:

- Va solicitud por solicitud: si tiene varias, repítelo con cada radicado.
- Registra antes las otras constancias (revocación, reclamo): después de
  suprimir ya no se aceptan para ese radicado.
- La prueba de la autorización se conserva, sin nombre ni teléfono. Díselo en la
  respuesta, con el motivo.
- Borra también su conversación y su contacto de WhatsApp, y el correo de aviso
  de esa solicitud: tienen los mismos datos y el comando no los toca.

Los canales son `whatsapp`, `telefono`, `correo`, `formulario` y `presencial`.

| Respuesta del comando | Qué hacer |
| --- | --- |
| `No existe la solicitud …` | revisa el radicado |
| `La solicitud … ya estaba suprimida.` | si acabas de borrarla, ya quedó; si alguien pregunta por ella, no le digas que está suprimida: es un caso del responsable de los datos (paso 2) |
| `Error: …` y el uso | falta un dato o está mal escrito; no se guardó nada |
| `titular: error interno.` | no se pudo usar la base: revisa `config.php` |

### 4. Ver todo lo que se ha hecho

```sql
SELECT id, radicado, tipo,
       DATE_SUB(fecha_utc, INTERVAL 5 HOUR) AS fecha_colombia,
       canal, atendido_por, detalle
FROM eventos_titular
WHERE radicado = '<radicado>' OR detalle LIKE '%<radicado>%'
ORDER BY id;
```

**Cada día hábil, mira los casos sin cerrar.** El plazo cuenta desde `entro`.
Busca los que ya pasaron 3 días hábiles sin respuesta (`desde`) y los que están por vencer:

```sql
SELECT c.id AS caso,
       DATE_SUB(c.fecha_utc, INTERVAL 5 HOUR) AS entro,
       c.tipo, c.canal, u.atendido_por,
       c.detalle AS primero, u.detalle AS ultimo,
       DATE_SUB(u.fecha_utc, INTERVAL 5 HOUR) AS desde
FROM eventos_titular c
JOIN eventos_titular u ON u.id = (
  SELECT MAX(e.id) FROM eventos_titular e
  WHERE e.id = c.id
     OR SUBSTRING_INDEX(e.detalle, ':', 1) LIKE CONCAT('%, caso ', c.id)
)
WHERE c.radicado IS NULL
  AND SUBSTRING_INDEX(IFNULL(c.detalle, ''), ':', 1) NOT REGEXP ', caso [0-9]+$'
  AND IFNULL(u.detalle, '') NOT LIKE 'Cerrado%'
ORDER BY c.id;
```

## Sacar la prueba de una autorización

Entrégala solo a quien ya confirmaste en el paso 2, también si te dio el radicado. Por
radicado:

```sql
SELECT c.radicado,
       DATE_SUB(c.creado_utc, INTERVAL 5 HOUR) AS fecha_colombia,
       s.nombre, s.telefono, s.estado,
       c.ip, c.user_agent, c.pagina_url,
       c.obligatorias_marcadas,
       c.terminos_texto, c.terminos_version, c.terminos_huella,
       c.datos_texto, c.datos_version, c.datos_huella,
       c.publicidad, c.publicidad_texto,
       c.metodo
FROM consentimientos c
JOIN solicitudes s ON s.radicado = c.radicado
WHERE c.radicado = '<radicado>';
```

Para un fijo o un número de otro país, saca primero los radicados con `buscar`,
después de correr `set +o history` (paso 1), y usa esa misma consulta con cada uno.

Por teléfono, solo para un celular colombiano. Cambia el número en las cuatro
formas; no busques por los últimos dígitos, porque saldrían datos de personas de
otros países:

```sql
SELECT c.radicado,
       DATE_SUB(c.creado_utc, INTERVAL 5 HOUR) AS fecha_colombia,
       s.nombre, s.telefono,
       c.ip, c.user_agent, c.pagina_url,
       c.obligatorias_marcadas,
       c.terminos_texto, c.terminos_version, c.terminos_huella,
       c.datos_texto, c.datos_version, c.datos_huella,
       c.publicidad, c.publicidad_texto,
       c.metodo
FROM consentimientos c
JOIN solicitudes s ON s.radicado = c.radicado
WHERE s.telefono IN ('3000000001', '573000000001', '+573000000001', '00573000000001')
ORDER BY c.id;
```

- `obligatorias_marcadas` en `1`: marcó las dos casillas obligatorias.
- `publicidad` en `1`: aceptó la publicidad; en `0`, no la aceptó.
- `_version` y `_huella` dicen qué documento aceptó. Para mostrar que el texto
  no ha cambiado, calcula la huella de los dos publicados, con la versión que
  salió en `terminos_version` y en `datos_version`. Deben ser iguales a
  `terminos_huella` y a `datos_huella`:

  ```bash
  curl -s https://<dominio>/legal/terminos/v<terminos_version>.md | sha256sum
  curl -s https://<dominio>/legal/datos-personales/v<datos_version>.md | sha256sum
  ```

Si buscaste por teléfono, confirma cada radicado como en el paso 2 y quita los que no
confirmaste. Entrega el resultado de la consulta junto con esos dos `.md`. Mira también
sus eventos: una autorización revocada después sigue probando que existió, pero ya no
permite usar los datos.

La tabla `consentimientos` no se edita ni se borra: la base rechaza cualquier
intento con `consentimientos es solo de insercion`. No quites esos disparadores.

## Publicar una versión nueva de un documento legal

Una versión publicada **no se corrige**, ni siquiera una tilde: cada
autorización apunta a la huella del texto que esa persona leyó. Todo cambio es
una versión nueva. Las reglas completas de los archivos están en
[src/content/legal/README.md](../src/content/legal/README.md).

1. En una rama, copia la última versión. Por ejemplo, para los términos:

   ```bash
   cp src/content/legal/terminos/v1.md src/content/legal/terminos/v2.md
   ```

2. En `v2.md` cambia `version: 2`, la `vigencia` (posterior a la de `v1.md`) y
   el texto. Déjalo con `borrador: true` mientras se revisa.
3. Cuando esté aprobado, pon `borrador: false` y fusiona el PR.
4. **El día de la vigencia**, no antes, arma el paquete y súbelo como dice
   [publicar.md](publicar.md#subir-una-versión-nueva). La versión vigente se
   decide al compilar: un paquete armado antes de esa fecha no trae la nueva.
5. Comprueba que la página muestra la versión nueva y que la anterior sigue
   publicada. El aviso de privacidad no tiene página: míralo debajo del
   formulario. Si cambiaste los términos o la política de datos y el sitio tiene
   formulario, haz un envío de prueba y anota el
   radicado que sale en la pantalla. Debe quedar con la versión nueva:

   ```sql
   SELECT radicado, terminos_version, datos_version
   FROM consentimientos WHERE radicado = '<radicado>';
   ```

   Después suprime esa solicitud, con ese mismo radicado.

Quien tenía la página abierta desde antes verá, al enviar, «Actualizamos los
documentos legales. Recarga la página para leer la versión vigente y vuelve a
enviar.»: es lo esperado.

Si la política de datos cambia **para qué** se usan los datos, publicarla no
basta: a quienes ya autorizaron hay que pedirles una autorización nueva antes de
usar sus datos para eso.
