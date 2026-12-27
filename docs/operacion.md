# Operación: datos personales y documentos legales

Cómo atender a quien pregunta por sus datos, cómo probar una autorización y
cómo cambiar un documento legal. Los plazos y lo que se conserva los fija la
política de tratamiento de datos (secciones 5, 6 y 8): si cambia, manda ella.

En un sitio sin formulario el servidor no guarda datos de nadie. De esta guía
aplican los plazos para responder, a quien escriba por WhatsApp o por correo, y
[Publicar una versión nueva de un documento legal](#publicar-una-versión-nueva-de-un-documento-legal).

Las solicitudes viejas, y más adelante la prueba de su autorización, se borran
[una vez al mes](#una-vez-al-mes-borrar-lo-que-venció).

Los comandos se corren por SSH en la carpeta de inicio del hosting
(`/home/<usuario>`), y las consultas SQL, en **phpMyAdmin** con la base
escogida. Cambia `<radicado>` por el de la solicitud. Las dos cosas dejan ver datos
personales: no copies resultados en issues, en el repositorio ni en chats que no sean con el
titular.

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
aunque pida algo más. Si no dio el número, pídeselo.

**Nada se muestra, corrige, borra ni entrega el mismo día que llega, ni sin que lo revise
el responsable de los datos:** quien decide sobre ellos en el negocio o, si nadie más lo
hace, el dueño. Si atiende otra persona, lo revisan juntos.

**Quien recibe el mensaje,** el mismo día:

1. **Busca.** Mira el teléfono guardado en la solicitud que pide (consulta del paso 3) y
   búscalo como en el paso 1. Si no da un radicado o está suprimida, busca el número que dé
   o, si no, el número desde el que escribe.
2. **Anota el caso** con los radicados que salgan, sin `--radicado` y sin datos personales.
   Anota también el radicado que dio la persona, aunque esa solicitud ya esté suprimida: así
   no se borra la prueba de su autorización mientras el caso siga abierto.
   Si no hay ningún radicado, anota el caso igual. Cambia el canal y lo que pide, y di si es por otra
   persona, si avisa una muerte o si dice que no la hizo. Si quiere saber qué datos tenemos,
   o la prueba, es `consulta` aunque pida algo más, porque vence antes:

   ```bash
   php servidor-formulario/titular.php evento reclamo --canal whatsapp --atendio "Nombre de quien atiende" --detalle "Abierto: pide borrar sus datos. <radicado> <radicado>"
   ```

   **El número que responde al abrirlo es el del caso.** Lo que pase después se anota con
   ese mismo comando, ese número y los radicados:
   `--detalle "Abierto, caso <número>: llegó otro radicado. <radicado>"`.
   Una petición nueva es un caso nuevo.
3. **Manda esta respuesta,** siempre la misma, con la fecha que da la consulta de cada día
   (paso 4); si lo anotaste tarde, réstale esos días. Fuera de la baja de publicidad, no
   contestes nada más por tu cuenta:

   > Recibimos tu petición y te respondemos a más tardar el [fecha de `vence`]. Para cuidar
   > los datos, necesitamos que nos escribas por WhatsApp al [número] desde el teléfono que
   > dejaste en el formulario, con tu nombre y tu apellido. Si no puedes escribir desde ahí o
   > pides por otra persona, dínoslo aquí mismo, con el radicado o ese teléfono. Cómo
   > tratamos los datos: https://[dominio]/legal/datos-personales/

4. **Cuéntaselo al responsable,** si eres otra persona: el número del caso y cuándo vence.
   Los datos no van por chat.

**Revísalo desde el día hábil siguiente,** cuando vuelva a escribir o, si no escribe, a los
3 días hábiles. Busca otra vez (paso 1) y ten a la vista los chats y correos, todas las
solicitudes con ese teléfono y los eventos de cada una (paso 4). Se hace lo que pide solo si
se cumple todo:

1. lo pidió o lo confirmó por WhatsApp **desde el teléfono guardado** en cada solicitud que
   se va a mostrar, corregir o borrar;
2. pide por sus propios datos;
3. el **primer** nombre y apellido que dio es el guardado en esas solicitudes;
4. nada de lo anotado o escrito sobre ese teléfono, en este caso o en otro, lo pone en duda:
   otro nombre dado desde ahí, un aviso de que el titular murió, «yo no la hice».

**Si se cumple todo,** hazlo enseguida (paso 3) y responde en ese chat. Si antes llega algo
más, revisa la lista otra vez.

**Si falta algo,** no se muestra, cambia ni borra nada. El responsable decide por escrito qué
prueba pedir (en un reclamo, en los 5 días siguientes) y qué responder, sin decir qué falló
ni si hay solicitud. **Si con la prueba queda seguro, se hace** y se anota qué lo convenció:
esa duda ya no cuenta. Si no hay ninguna solicitud, se responde igual. Puede
escribir o llamar al teléfono guardado si está seguro de cuál es, sin contar qué datos
tenemos. Si tiene dudas, le pregunta al abogado.

**Si el responsable no está, el caso lo espera.** Quien atiende pide la prueba que falte y
avisa la prórroga. Si ni así alcanza, revisa la lista con el abogado: si se cumple entera,
hace lo que pide; si no, no muestra, cambia ni borra nada, y responde que no se pudo
confirmar. Si atiendes tú solo, antes de irte avisa las prórrogas que hagan falta, y mira los
mensajes y los casos al menos una vez por semana.

**Si va a vencer,** avísale antes a la persona, con el motivo, y anota en el caso la fecha
nueva. `vence` no cambia: repítela en cada anotación que siga.

**Cuando ya tenga la respuesta final,** o pasen 2 meses sin que mande la prueba, anota
`Cerrado` con el nombre de quienes lo revisaron, qué pasó y qué se decidió:

```bash
php servidor-formulario/titular.php evento reclamo --canal whatsapp --atendio "Nombre de quien lo revisó" --detalle "Cerrado, caso <número>: se cumplió todo y se borraron sus datos. <radicado> <radicado>"
```

Mira después la consulta de cada día: debe faltar solo ese caso.

**El teléfono es el mismo** solo si:

- es un celular colombiano: escribe desde `+57 3…` y el guardado es ese celular, con `57`
  o `0057` delante o sin él; o
- el guardado empieza por `+` o por `00` y el código del país, y es igual, con todos sus
  dígitos.

**El nombre es el mismo** si son iguales un nombre y un apellido, sin mirar tildes; si no se
guardó apellido, todo lo guardado. No se compara con una solicitud que envió después de
pedir. Si no dio un radicado, se hace lo que pide solo en las que tengan ese nombre, y se
le dice en cuáles, sin mencionar las otras. Que haya otra con otro nombre no es una duda.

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

Deja la constancia con cada radicado de ese mismo teléfono (paso 2). `publicidad` no se
cambia, porque es la prueba de lo que escogió ese día:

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
el mismo paso. **No se puede deshacer.** Antes mira si es o fue cliente.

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
- Si le quedan otras solicitudes, comprueba que el caso también las nombra y, si falta alguna,
  anótala con el número del caso (paso 2). Así su plazo cuenta desde este contacto; si no,
  contaría desde uno más viejo y se podrían borrar antes de tiempo.
- La prueba de la autorización se conserva unos años más, sin nombre ni teléfono.
  Díselo en la respuesta, con el motivo y los años que dice la sección 8 de la política.
- Después de responderle, borra también su conversación y su contacto de WhatsApp, y el
  correo de aviso de esa solicitud: tienen los mismos datos y el comando no los toca. Si
  queda otra solicitud con ese teléfono, anota antes en ella las dudas de ese chat, con
  `evento reclamo --radicado <otro>`; si queda un caso abierto, borra el chat al cerrarlo.

Los canales son `whatsapp`, `telefono`, `correo`, `formulario` y `presencial`.

| Respuesta del comando | Qué hacer |
| --- | --- |
| `No existe la solicitud …` | revisa el radicado |
| `La solicitud … ya estaba suprimida.` | si acabas de borrarla, ya quedó; si alguien pregunta por ella, no le digas que está suprimida: revísalo como en el paso 2 |
| `Error: …` y el uso | falta un dato o está mal escrito; no se guardó nada |
| `titular: error interno.` | no se pudo usar la base: revisa `config.php`, y mira en **Manage My Databases** que siga existiendo el usuario que creó las tablas (el de `base_datos_admin`): sin él, la base no deja suprimir ni borrar |

### 4. Ver todo lo que se ha hecho

```sql
SELECT id, radicado, tipo,
       DATE_SUB(fecha_utc, INTERVAL 5 HOUR) AS fecha_colombia,
       canal, atendido_por, detalle
FROM eventos_titular
WHERE radicado = '<radicado>' OR detalle LIKE '%<radicado>%'
ORDER BY id;
```

**Cada día hábil, mira los casos sin cerrar:** los que llevan 3 días hábiles sin respuesta
(`desde`) y los que están por vencer. `vence` cuenta por lo bajo, sin festivos: si lo anotaste
el día que llegó, nunca cae después del plazo de ley.

```sql
SELECT c.id AS caso,
       DATE_SUB(c.fecha_utc, INTERVAL 5 HOUR) AS entro,
       DATE(DATE_ADD(DATE_SUB(c.fecha_utc, INTERVAL 5 HOUR),
                     INTERVAL IF(c.tipo = 'consulta', 11, 18) DAY)) AS vence,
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

## Una vez al mes: borrar lo que venció

La sección 8 de la política dice cuántos años se guarda una solicitud desde el último
contacto, y cuántos más se guarda la prueba de su autorización después de borrar los datos.
Nada se borra solo: el sitio dice cuáles pasaron su plazo, y una persona mira cada
una. Pon un recordatorio mensual.

**1. Saca la lista.** No cambia nada:

```bash
php servidor-formulario/titular.php vencidas
```

- **Se pueden borrar, después de mirarlas:** sigue con el paso 2.
- **Esperan, por un caso abierto:** primero se cierra el caso, como en
  [Atender una consulta o un reclamo](#atender-una-consulta-o-un-reclamo).
- **Esperan, por un reclamo sin plazo de la misma persona:** tampoco se borran, hasta que los
  reclamos tengan plazo: cuéntaselo al responsable de los datos. No suprimas el reclamo para poder
  borrarlas.
- **Reclamos sin plazo, no se borran:** cuéntaselo al responsable de los datos.
- **Pruebas de autorización que ya se pueden borrar:** sigue con el paso 6.
- **Pruebas que esperan, por un caso abierto:** igual, primero se cierra el caso.

La primera línea muestra los plazos de `config.php`. Si dice `prueba sin definir` o `prueba no
válida`, las pruebas no salen: escribe en `plazos_anios` los años de la sección 8.

Mira también los casos sin cerrar, con la consulta de cada día de
[Ver todo lo que se ha hecho](#4-ver-todo-lo-que-se-ha-hecho). Un caso que solo nombra
solicitudes suprimidas no frena las otras de esa persona: si hay uno así, no borres nada hasta
que se cierre. Antes de cerrarlo, si a esa persona le quedan otras, nómbralas en el caso.

**2. Mira cada una.** El sitio solo sabe de los formularios y de lo que anotaste: no ve
WhatsApp, el correo ni quién es cliente. Saca el nombre y el teléfono en phpMyAdmin; no los
copies a un archivo ni a una nota:

```sql
SELECT nombre, telefono FROM solicitudes WHERE radicado = '<radicado>';
```

Busca los dos en WhatsApp, en el correo y en la lista de clientes. Busca también el teléfono
con `buscar` (paso 1 de la sección anterior, con `set +o history` antes): así ves si tiene
otras solicitudes.

**Si tiene otras, decide por todas antes de borrar la primera,** también por las que no están en
la lista. Al borrar una se pierde su teléfono, y si las demás lo tienen escrito de otra forma, ya
nada dice que eran de la misma persona.

1. Mira que sean suyas, con la consulta de arriba. Si el nombre es otro y no está claro,
   pregúntale al responsable.
2. Si alguna tiene un caso abierto, no borres ninguna hasta cerrarlo. Tampoco si alguna es un
   reclamo (tipo `pqr` o `datos-personales`) y la lista dice que los reclamos no tienen plazo:
   cuéntaselo al responsable, y se quedan todas hasta que el plazo esté en la política y en
   `config.php`. El comando tampoco las borra, pero solo reconoce las que tienen el mismo teléfono.
3. Busca la última vez que se supo de esa persona: la más reciente entre las fechas en que
   llegaron todas, el `último contacto` de las que están en la lista,
   [los eventos](#4-ver-todo-lo-que-se-ha-hecho) de cada una, que `buscar` no muestra, WhatsApp,
   el correo y las llamadas. Los eventos `conservacion` y `vencimiento` no cuentan: no
   son un contacto suyo.
4. Con esa fecha, pasa cada una por la tabla, y conserva primero las que haya que conservar.

| Qué encuentras | Qué haces |
| --- | --- |
| Escribió o llamó después de `último contacto`, o tiene otras solicitudes | consérvala hasta el día siguiente a la última vez que se supo de ella más los años de su tipo de solicitud |
| Es cliente | consérvala un año, y vuelve a mirar entonces |
| Fue cliente | consérvala hasta el día siguiente al fin de la relación más los años de un cliente |
| Nada de eso | bórrala |
| No estás seguro | no la borres: pregúntale al responsable |

Los años están en la sección 8; si los reclamos tienen un plazo propio, usa ese para ellos. Si
se cumplen varias filas, vale la fecha más lejana. Si la fecha que sale es hoy o ya pasó, esa
fila no cuenta: si no queda ninguna otra, bórrala, o déjala como está si no salió en la lista.

**3. Para conservarla,** con la fecha que salió de la tabla. El motivo va sin datos
personales, como `Es cliente` o `Escribió por WhatsApp`. Revisa la fecha antes: este
comando solo la alarga. Si la persona tiene varias, repítelo con cada una que haya que conservar,
esté o no en la lista:

```bash
php servidor-formulario/titular.php conservar <radicado> --hasta <AAAA-MM-DD> --atendio "Nombre de quien lo revisó" --detalle "<motivo>"
```

Si la fecha queda lejos, no cambia nada y pide confirmar los años, porque puede ser un error. Mira
bien la fecha. Si es esa, por ejemplo la de alguien que fue cliente, repite el comando con el
`--confirmar-anios` que muestra. Si ya guardaste una mal escrita, sigue
[Corregir una fecha mal escrita](#corregir-una-fecha-mal-escrita).

**4. Para borrarla,** corre primero el comando así, que solo muestra las fechas y el plazo:

```bash
php servidor-formulario/titular.php borrar-vencida <radicado> --atendio "Nombre de quien lo revisó"
```

Abre la política publicada y compara ese plazo con el de la sección 8. Si es el mismo,
escríbelo. **No se puede deshacer:**

```bash
php servidor-formulario/titular.php borrar-vencida <radicado> --atendio "Nombre de quien lo revisó" --plazo <años>
```

Si no es el mismo, no borres nada y corrige `plazos_anios` en `config.php`.

**5. Borra lo que el comando no toca:** el correo de aviso de esa solicitud y, si con ese
teléfono no queda ninguna otra solicitud, el chat y el contacto de WhatsApp, también en la lista
de difusión. No los borres si son de un cliente, o de alguien que lo fue y todavía está en el
plazo de un cliente de la sección 8.

La prueba de la autorización sigue guardada, sin nombre ni teléfono, hasta que venza su propio
plazo.

**6. Mira cada prueba que ya se puede borrar.** La solicitud ya no tiene nombre ni teléfono:
solo queda el radicado, y con él decides.

- Mira sus eventos con la primera consulta de
  [Ver todo lo que se ha hecho](#4-ver-todo-lo-que-se-ha-hecho). **Si hay alguno de hace menos de
  un año que no sea `conservacion` ni `vencimiento`, la prueba hace falta,** aunque el caso ya esté
  cerrado: alguien volvió a escribir por esa solicitud después de borrados sus datos, y todavía
  puede quejarse ante la Superintendencia de Industria y Comercio (SIC). Ese año es por
  prudencia: no es un plazo de la ley.
- Pregúntale al responsable de los datos si hay un proceso, o un reclamo ante la SIC, en el que
  haga falta.

Si hace falta, o no estás seguro, consérvala un año desde hoy con el comando del paso 3 y vuelve
a mirar entonces. El motivo va igual, sin datos personales: `Hay un reclamo ante la SIC` o
`Volvió a escribir hace menos de un año`.

Si no hace falta, corre primero el comando así, que solo muestra las fechas y el plazo:

```bash
php servidor-formulario/titular.php borrar-prueba <radicado> --atendio "Nombre de quien lo revisó"
```

Si dice que sus datos tenían una fecha para conservarse, confirma por qué en sus eventos: puede
que la prueba todavía haga falta.

Compara ese plazo con el que da la sección 8 para la prueba. Si es el mismo, escríbelo. **No se
puede deshacer:**

```bash
php servidor-formulario/titular.php borrar-prueba <radicado> --atendio "Nombre de quien lo revisó" --plazo <años>
```

Si no es el mismo, no borres nada y corrige `prueba` en `plazos_anios`. Los 3 años son lo mínimo
que exige la base; cuántos pone este sitio lo dice su política.

| Respuesta del comando | Qué hacer |
| --- | --- |
| `No se borró nada: …` | dice el motivo; si es la fecha, todavía no le toca. Si se conserva hasta una fecha mal escrita, [corrígela](#corregir-una-fecha-mal-escrita) |
| `No se cambió nada: …` | la fecha ya pasó o es hoy (mira debajo de la tabla del paso 2), pasa de 20 años (usa la fecha máxima que muestra), queda lejos y hay que confirmar los años (paso 3), o ya se conserva hasta esa fecha o por más tiempo |
| `titular: configuracion invalida: plazos_anios.solicitudes.` | falta en `config.php`: copia los años de la sección 8, sin comillas, y comprueba con `php -l servidor-formulario/config.php` |
| `titular: configuracion invalida: plazos_anios.reclamos.` | si la política no dice cuántos años, va `null`; compruébalo igual |
| `titular: configuracion invalida: plazos_anios.prueba.` | copia los años que da la sección 8 para la prueba: un entero de 3 a 20, sin comillas; compruébalo igual |
| `No se borró nada: la base todavía no deja borrar la prueba …` | vuelve a intentarlo mañana; si sigue igual, avísale a quien mantiene el sitio: la fecha del servidor puede estar mal |
| `… ya no tiene prueba de la autorización.` | ya se había borrado |
| `… ya está suprimida y no tiene prueba que conservar.` | no queda nada que conservar |
| `titular: falta correr migrar.php.` | corre `php servidor-formulario/migrar.php`; si dice `Sin migraciones pendientes.`, avísale a quien mantiene el sitio |

## Corregir una fecha mal escrita

Con una fecha más lejana de lo debido, los datos se guardan de más. Corrígela apenas lo notes.

**1. Vuelve a calcular la fecha buena, con lo que se sabe hoy.** No es la que querías escribir ese
día: después pudo pasar algo que la alargue, y un `conservar` que no cambió nada no deja rastro.

- **Una solicitud:** con el paso 2 de [Una vez al mes](#una-vez-al-mes-borrar-lo-que-venció).
- **La prueba de una autorización,** si sus datos ya se borraron: con el paso 6. Mira sus eventos y
  pregúntale al responsable. Si no estás seguro, un año desde hoy.

Si ya no hay que conservarla, usa la fecha de mañana: desde ese día se puede borrar, si ya venció.

**2. Corrígela,** con la fecha mala tal como quedó guardada. El motivo dice por qué se conserva, sin
datos personales:

```bash
php servidor-formulario/titular.php conservar <radicado> --hasta <fecha buena> --corrige <fecha mala> --atendio "Nombre de quien lo revisó" --detalle "<motivo>"
```

| Respuesta del comando | Qué hacer |
| --- | --- |
| `… la fecha guardada de … es …, no ….` | si la que muestra es la mala, ponla en `--corrige`; si no, revisa el radicado |
| `… debe conservarse hasta …, por otro evento: …` | hay otra razón para guardarla, y es la que muestra: pon esa fecha en `--hasta`. Solo si esa razón también es un error, corrige después esa fecha con otro comando igual, que la lleve en `--corrige`. Si dice `se borró otra solicitud de la misma persona`, no se puede acortar: usa esa fecha o, si ya es la guardada, déjala |
| `… queda a … años de hoy …` | si es la fecha buena, o la de otro evento que hay que poner antes, repite el comando con el `--confirmar-anios` que muestra |
| `… los datos de … ya se borraron, …` | no hay nada que corregir |
| `… no tiene una fecha para conservarse.` | revisa el radicado: esa no se conserva |
| `… para alargar la fecha no hace falta --corrige.` | la nueva es igual o más lejana: revisa las dos, y si está bien, quita `--corrige` |

## Sacar la prueba de una autorización

Entrégala solo después de revisar el caso (paso 2). Por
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

Si no sale nada con un radicado que existe, mira
[sus eventos](#4-ver-todo-lo-que-se-ha-hecho): la prueba pudo borrarse al vencer su plazo.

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

Si buscaste por teléfono, revisa cada radicado como en el paso 2 y quita los que no
cumplan. Entrega el resultado de la consulta junto con esos dos `.md`. Mira también
sus eventos: una autorización revocada después sigue probando que existió, pero ya no
permite usar los datos.

La tabla `consentimientos` no se edita nunca, y una prueba solo se borra cuando pasaron 3 años o
más desde que se borraron los datos de esa solicitud. La base rechaza lo demás: al editar responde
`consentimientos es solo de insercion` y, al borrar antes de tiempo, `consentimientos es solo de
insercion hasta que venza el plazo tras suprimir la solicitud`. Si al borrar también sale el mensaje
corto, falta una migración: corre `php servidor-formulario/migrar.php`. No quites esos
disparadores, y borra siempre con `borrar-prueba`: además respeta el plazo de la política y deja
la constancia.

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
