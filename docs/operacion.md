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

**Un reclamo se anota en máximo 2 días hábiles,** mejor el día que llega, sin
esperar a confirmar a la persona. Va sin `--radicado` y sin datos personales:

```bash
php servidor-formulario/titular.php evento reclamo --canal whatsapp --atendio "Nombre de quien atiende" --detalle "Reclamo en trámite: pide borrar los datos de <radicado>"
```

Sigue en trámite hasta que registres qué se decidió (paso 3).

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
guardados con `+57`. Por eso, antes de decir, corregir o suprimir algo, o de
registrar un evento con `--radicado`, sigue el paso 2.

Una solicitud suprimida ya no tiene teléfono: esa solo se encuentra por
radicado.

### 2. Confirmar que es el titular

**Sin confirmar, no muestres, corrijas, borres ni entregues nada.** El radicado,
la fecha y el servicio no confirman a nadie.

Busca el `nombre`, el `telefono` y el `mensaje` de la solicitud con la consulta del
paso 3. No digas ninguno, ni cuál falló. Compara con la solicitud que quiere ver o
borrar, no con la petición que acaba de enviar. Si son varias, confirma cada una:
haz lo que pide solo con las confirmadas y no menciones las demás.

**A. Te escribe por WhatsApp desde el número guardado.** Pídele el nombre, una sola
vez. Si coincide, está confirmado; si no, no lo está. Mira el número en la
información del contacto. Es el mismo solo si:

- escribe desde un celular colombiano (`+57 3…`) y el guardado es ese celular, con
  `57` o `0057` delante o sin él; o
- el guardado empieza por `+` y es igual, con todos sus dígitos.

**B. En cualquier otro caso** (otro número, llamada, SMS, correo o formulario),
escríbele tú al número guardado, el mismo día. Si es un fijo, llámalo. A un celular
de 10 dígitos que empieza por 3, ponle `+57`. Di solo esto:

> Hola, soy [nombre], de [negocio]. Recibimos una petición sobre datos personales.
> ¿La hiciste tú? ¿A qué nombre? No pedimos claves ni dinero.

| Qué responde | Qué haces |
| --- | --- |
| Que sí, y el nombre coincide | Confirmado. Pregúntale por ahí qué necesita y haz solo eso |
| Que no la hizo | **No confirmado** |
| Otra cosa, o nada en 2 días hábiles | No le cuentes nada y pasa a C |

**C. No se pudo por ese número.** Pídele a quien te escribió, una sola vez, el
nombre, el teléfono que dejó y qué escribió en el mensaje. Si coinciden los tres,
avisa al número guardado antes de hacer lo que pide:

> Hola, soy [nombre], de [negocio]. Nos pidieron ver, cambiar o borrar datos dejados
> con este número. Si no fuiste tú, respóndenos. No pedimos claves ni dinero.

Quien te escribió queda confirmado solo si el aviso **llegó** (los dos chulos, o
alguien contestó la llamada) y en 2 días hábiles no responden, o dicen que el número
es nuevo para ellos. En todo lo demás, **no confirmado**: falla un dato, no hay
mensaje guardado, el aviso no llega o contestan otra cosa.

**Cuándo coincide.** El nombre, si son iguales un nombre y un apellido, sin mirar
tildes; si se guardó una sola palabra, esa. El mensaje, si la persona dice un detalle
de lo que escribió que no se adivina por el servicio.

**No confirmado.** Responde a quien te escribió siempre lo mismo. Si el radicado no
existe o la solicitud está suprimida, pídele antes los datos de C:

> No pudimos confirmar que esos datos sean tuyos, así que no podemos darte
> información ni hacer cambios. Si todavía tienes el teléfono que dejaste en el
> formulario, escríbenos por WhatsApp desde ese número.

Regístralo sin `--radicado`; si pedía corregir, borrar o revocar, cambia `consulta`
por `reclamo`:

```bash
php servidor-formulario/titular.php evento consulta --canal whatsapp --atendio "Nombre de quien atiende" --detalle "Sin confirmar: preguntó por <radicado>"
```

- Si te escribe por WhatsApp sin radicado y `buscar` con su número no muestra nada,
  dile que con ese número no hay solicitudes.
- Si representa al titular, o el titular murió, pídele el documento que lo acredita y
  consúltalo con el abogado, aunque escriba desde el número guardado.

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

Si esa solicitud ya está suprimida, no envíes nada, tampoco la prueba de la
autorización: ya no hay nombre ni teléfono con qué confirmar a quien la pide.
Sigue **No confirmado**, en el paso 2.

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

**No recibir más publicidad.** Sácalo de la lista de difusión: el comando solo
deja la constancia, y `publicidad` sigue en `1` porque es la prueba de lo que
aceptó ese día. Su solicitud sigue igual:

```bash
php servidor-formulario/titular.php evento baja-publicidad --radicado <radicado> --canal whatsapp --atendio "Nombre de quien atiende"
```

**Revocar la autorización.** Queda la constancia, pero **no borra nada**: si
también pide borrar, sigue con la supresión.

```bash
php servidor-formulario/titular.php evento revocacion --radicado <radicado> --canal correo --atendio "Nombre de quien atiende"
```

**Borrar.** Quita el nombre, el teléfono y el mensaje, y deja la constancia en
el mismo paso. **No se puede deshacer.** Antes mira si es o fue cliente, y
pregúntale si quiere la prueba de su autorización: después de borrar ya no se le
puede entregar.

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
Una consulta o un reclamo de alguien sin solicitudes se registra igual, sin
`--radicado`.

| Respuesta del comando | Qué hacer |
| --- | --- |
| `No existe la solicitud …` | revisa el radicado |
| `La solicitud … ya estaba suprimida.` | si acabas de borrarla, ya quedó; si alguien pregunta por ella, no le digas que está suprimida: sigue **No confirmado**, en el paso 2 |
| `Error: …` y el uso | falta un dato o está mal escrito; no se guardó nada |
| `titular: error interno.` | no se pudo usar la base: revisa `config.php` |

### 4. Ver todo lo que se ha hecho

```sql
SELECT radicado, tipo,
       DATE_SUB(fecha_utc, INTERVAL 5 HOUR) AS fecha_colombia,
       canal, atendido_por, detalle
FROM eventos_titular
WHERE radicado = '<radicado>' OR detalle LIKE '%<radicado>%'
ORDER BY id;
```

La segunda parte del `WHERE` trae lo que se registró sin `--radicado`, si lo
escribiste en el detalle.

## Sacar la prueba de una autorización

Entrégala solo a quien ya confirmaste en el paso 2, también si te dio el
radicado. La consulta sirve aunque la solicitud esté suprimida, pero en ese caso
no se le entrega a quien la pide (paso 3, **Consultar**). Por radicado:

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

Para un fijo o un número de otro país, saca primero los radicados con `buscar` y
usa esa misma consulta con cada uno.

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

Si buscaste por teléfono, confirma cada radicado como en el paso 2 y quita los
que no confirmaste. Entrega el resultado de la consulta junto con esos dos `.md`. Mira también sus
eventos: una autorización revocada después sigue probando que existió, pero ya
no permite usar los datos.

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
