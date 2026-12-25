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

**Sin confirmar, no muestres, corrijas, borres ni entregues nada.** Solo confirma una
respuesta que llega **desde el teléfono guardado** en la solicitud, con el nombre
guardado. No confirman a nadie el silencio, que un mensaje haya llegado, ni saberse el
radicado, la fecha, el servicio, el teléfono o el mensaje.

Mira el `nombre` y el `telefono` de la solicitud con la consulta del paso 3, sin decirle
ninguno ni cuál no coincide. Compara con la solicitud que quiere ver, cambiar o borrar,
no con la petición que acaba de enviar. El nombre coincide si son iguales un nombre y un
apellido, sin mirar tildes; si no se guardó apellido, todo lo guardado. **Se pregunta una
sola vez:** si no coincide, decide el responsable de los datos, aunque después dé otro.
Si son varias solicitudes, confirma cada una y no menciones las de otras personas.

**A. Te escribe por WhatsApp desde el teléfono guardado.** Pídele nombre y apellido. Si
coinciden y pide por sus propios datos, está confirmado: haz lo que pide y respóndele por
ahí mismo. Mira el número en la información del contacto. Es el mismo solo si:

- escribe desde un celular colombiano (`+57 3…`) y el guardado es ese celular, con
  `57` o `0057` delante o sin él; o
- el guardado empieza por `+` o por `00` y el código del país, y es igual, con todos sus
  dígitos.

**B. En cualquier otro caso** (otro número, llamada, SMS, correo o formulario), haz esto
el mismo día. Si en A no coincidió el nombre o pide por otra persona, o si alguien cuenta,
desde cualquier número, que el titular murió, **haz solo el 1 y el 3:** no le escribas al
teléfono guardado.

1. **Responde siempre lo mismo,** exista o no el radicado y esté o no suprimida la
   solicitud:

   > Recibimos tu petición y te respondemos a más tardar el [fecha en que vence el
   > plazo]. Para cuidar los datos, solo damos información o hacemos cambios si la
   > persona lo confirma desde el teléfono que dejó en el formulario. Si es el tuyo,
   > escríbenos por WhatsApp desde ese número. Si no puedes, ya lo hiciste o pides por
   > otra persona, dínoslo: lo revisa el responsable de los datos. Cómo los tratamos:
   > https://[dominio]/legal/datos-personales/

2. **Escríbele por WhatsApp al teléfono guardado,** o llámalo si es un fijo o no tiene
   WhatsApp. Di solo esto:

   > Hola, soy [nombre], de [negocio]. Recibimos una petición sobre datos personales.
   > ¿La hiciste tú, por tus propios datos? ¿Con qué nombre y apellido? No pedimos
   > claves ni dinero.

   Si en ese chat o en esa llamada dice que sí, que son sus datos, y el nombre coincide,
   está confirmado. Pregúntale por ahí qué necesita, haz solo eso y respóndele por ahí.
   Si pide sus datos o la prueba en una llamada, no se los leas: cómo entregárselos lo
   decide el responsable de los datos.

   Hazlo solo si sabes con seguridad cuál es el número:

   - el que empieza por `+` o por `00` y el código del país;
   - un celular de 10 dígitos que empieza por 3: ponle `+57`. **No se lo pongas si hay
     señas de que es de otro país:** la persona escribe desde un número de otro país, dice
     que vive afuera o el mensaje lo deja ver;
   - uno de 12 dígitos que empieza por `573`: ponle solo el `+`;
   - un fijo de 10 dígitos que empieza por 60.

   Con cualquier otro, como un fijo de 7 dígitos, y ante la duda, no escribas ni llames:
   podrías contactar a otra persona.

3. **Si ese día no quedó confirmado, pásale el caso al responsable de los datos.**

**El responsable de los datos** es quien decide sobre ellos en el negocio; si nadie más
lo hace, el dueño. Si eres tú, decídelo con el abogado. Le tocan, entre otros:

- nadie contesta, o contestan que no la hicieron. Lo segundo vale solo para ese caso: si
  después piden algo desde ese teléfono, es un caso nuevo;
- la persona ya no tiene ese teléfono, o no sabes a qué número escribir;
- el nombre no coincide, el radicado no existe o la solicitud está suprimida;
- alguien pide por otra persona, o el titular murió, **aunque escriba desde el teléfono
  guardado y dé bien el nombre**.

Dile el radicado, qué pide, por dónde escribió, qué pasó al escribirle al teléfono
guardado y **qué día vence el plazo, que no se detiene** mientras decide. Los datos
guardados muéstraselos en persona; no los mandes por chat. Anótalo así, sin datos
personales; si es un reclamo, basta con lo que ya anotaste como «en trámite»:

```bash
php servidor-formulario/titular.php evento consulta --canal whatsapp --atendio "Nombre de quien atiende" --detalle "Sin confirmar, lo decide el responsable: pregunta por <radicado>"
```

El responsable decide con el abogado qué prueba pedir (en un reclamo, en los 5 días
siguientes) y qué responder. Mientras no lo decida por escrito, no se muestra, cambia ni
borra nada. **Hay una sola excepción:** si el caso le pasó porque nadie contestó o porque
la petición llegó por otro número o medio, el titular todavía puede confirmar desde el
teléfono guardado, como en A o en B. No vale si desde ese teléfono dieron un nombre que no
coincide o pidieron por otra persona, ni si el titular murió: eso queda con el
responsable, también en las peticiones que lleguen después.

Si el plazo va a vencer, avísale a la persona antes, con el motivo, como dice la tabla del
comienzo. Si el responsable lo aprueba y la solicitud sigue activa, hazlo como en el paso
3. Si no, o si la solicitud está suprimida, anota lo que se decidió con otro `evento` del
mismo tipo, también sin `--radicado`.

Si alguien escribe por WhatsApp sin radicado y `buscar` con su número no muestra nada,
dile que con ese número no aparece ninguna y pregúntale por el radicado o por otro número.
Si te da alguno, sigue B; si no, pásale el caso al responsable.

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
autorización: ya no hay nombre ni teléfono con qué confirmar a quien la pide. El
caso es del responsable de los datos (paso 2).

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
Una consulta o un reclamo de alguien sin solicitudes se registra igual, sin
`--radicado`.

| Respuesta del comando | Qué hacer |
| --- | --- |
| `No existe la solicitud …` | revisa el radicado |
| `La solicitud … ya estaba suprimida.` | si acabas de borrarla, ya quedó; si alguien pregunta por ella, no le digas que está suprimida: es un caso del responsable de los datos (paso 2) |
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
decide el responsable de los datos (paso 2). Por radicado:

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
