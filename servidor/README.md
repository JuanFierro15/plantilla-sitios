# Servidor del formulario

Las rutas de este documento son desde la raíz del repositorio.

El formulario envía los datos a `servidor/publico/solicitud.php`, que usa el
código privado de `servidor/privado/` para guardar la solicitud y el
consentimiento en MySQL y avisar por correo.

Para publicar en cPanel sigue [docs/publicar.md](../docs/publicar.md):
`npm run paquete` hace los pasos 2 y 4 de abajo. Esto es lo que queda instalado y
por qué, y sirve para un hosting distinto:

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
     consentimientos: solo se pueden insertar. La siguiente
     (`003_vencimiento.sql`) agrega lo que usa el borrado por plazo: dos tipos
     de evento y la tabla `conservar_solicitudes`. Las dos últimas permiten
     borrar un consentimiento cuando vence. `004_vencimiento_consentimientos.sql`
     agrega la tabla `conservar_pruebas`, un disparador que pone
     `suprimida_utc` con el reloj de la base y otro que solo deja borrar un
     consentimiento 3 años o más después de esa fecha;
     `005_quitar_candado_total.sql` quita el disparador de la 002 que nunca
     dejaba borrar. Va aparte para que siempre haya uno puesto, también si
     la 002 o la 004 se corta o se repite. Los disparadores corren con los
     permisos del usuario que los creó: no lo borres ni le quites permisos. Para
     crear disparadores, MySQL pide el privilegio `TRIGGER` y, si el registro
     binario está activado, además `SUPER` o
     `log_bin_trust_function_creators = 1`; el usuario del sitio no debe tener
     permisos para crear ni borrar disparadores.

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
   - `limite_por_hora`: envíos permitidos por hora desde una misma IP. Los
     envíos simultáneos de una IP se atienden uno por uno, así que una ráfaga
     tampoco pasa el límite. El que espere más de 5 segundos responde error
     interno y no se guarda. Los registros del límite con más de 24 horas los
     borran los envíos siguientes que cuentan para el límite, hasta 100 cada uno.
   - `sal_ip`: sal larga y aleatoria de 16 caracteres o más; no uses la del
     ejemplo. Con la sal de ejemplo o una más corta, el formulario responde
     error interno.
   - `prefijo_radicado`: de 2 a 4 letras mayúsculas sin tilde (por ejemplo
     `SW`). Identifica las solicitudes de este sitio y forma los radicados
     `<PREFIJO>-AAAAMMDD-NNNN`. No se cambia después de publicar, porque los
     radicados anteriores dejarían de reconocerse (incluido `titular.php`).
   - `plazos_anios`: los años que se guarda una solicitud, contados desde el
     último contacto. Son enteros de 1 a 20, sin comillas. `solicitudes` se
     copia de la sección 8 de la política de datos de ese sitio; con `null` no
     se borra nada por plazo. `reclamos` es para los tipos `pqr` y
     `datos-personales`; con `null` no se borran por plazo, ni las otras
     solicitudes de quien tenga uno: solo se listan aparte. `prueba` son los años
     que se guarda el consentimiento después de borrar los datos, según esa
     misma sección 8: un entero de 3 a 20, porque la base no lo deja borrar
     antes de 3; con `null` no se borra. Un `config.php` que ya existía no trae
     estas claves: agrégalas y comprueba el archivo con `php -l config.php`.
     Solo las usan `vencidas`, `borrar-vencida` y `borrar-prueba`, que solo
     necesita `prueba`.
   - `vigentes`: ruta al archivo `vigentes.json` (por ejemplo
     `__DIR__ . '/vigentes.json'`).
   - `base_datos`: conexión MySQL con el usuario del sitio (`sitio_web`).
   - `base_datos_admin`: conexión MySQL con el usuario de administración
     (`sitio_admin`), que usan las migraciones.
   - `correo`: servidor SMTP, remitente y destinatarios del aviso. Si falta o
     está mal configurado, la solicitud se guarda igual pero no se envía el
     aviso.

4. **Publicar y subir `vigentes.json`.** Compila el sitio final con
   `npm run build:final` (con `SITIO_URL` definida) y sube el contenido de
   `dist/` a `public_html` en el hosting compartido. Cada vez que recompiles el
   sitio, sube `vigentes.json` a la ruta de la clave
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

   Al terminar quedan tres disparadores: `consentimientos_antes_update`,
   `consentimientos_borrar_vencidos` y `solicitudes_fecha_supresion`. Para
   verlos, corre `SHOW TRIGGERS;` en phpMyAdmin, con la base escogida.

   **Si falta alguno o sobra `consentimientos_antes_delete`,** por ejemplo
   porque se restauró una copia sin ellos, borra en la tabla `migraciones` las
   filas de la 002, la 004 y la 005, y corre `php migrar.php`: pone los que
   faltan, quita el que sobra y no toca los demás. Borra siempre las tres: la 002
   sola vuelve a poner `consentimientos_antes_delete`, que nunca deja borrar, y
   la 005 sola lo quita aunque sea el único que impide hacerlo. No corras los
   archivos a mano: si los disparadores ya están, la 002 y la 004 se detienen con
   el error 1359 (ya existe) y todo sigue igual, pero si falta alguno pueden
   dejarlos a medias.

   **Si están los tres pero fallan** porque se borró el usuario que los creó,
   vuelve a crearlo con el mismo nombre y los mismos permisos. Si ya no se puede
   usar ese nombre, crea primero otro usuario de administración, ponlo en
   `base_datos_admin` y comprueba que `php migrar.php` responde `Sin migraciones
   pendientes.` Comprueba también que ese usuario puede crear disparadores: entra
   con `mysql -u <usuario> -p <base>` y corre

   ```sql
   CREATE TRIGGER prueba_permiso BEFORE DELETE ON migraciones FOR EACH ROW SET @prueba = 1;
   DROP TRIGGER prueba_permiso;
   ```

   Si alguna falla, no sigas: le falta el permiso `TRIGGER` o es el error 1419.
   Solo cuando las dos pasen, quita los tres con `DROP TRIGGER` y haz enseguida
   lo de arriba: mientras tanto, nada impide editar ni borrar.

   Para suprimir datos, registrar eventos, buscar solicitudes por teléfono y
   borrar lo que pasó su plazo, `php titular.php` se corre desde la misma
   carpeta y solo funciona en la línea de comandos. Los comandos que acepta su
   ayuda son:

   ```bash
   php titular.php suprimir <radicado> --canal <canal> --atendio <nombre> [--detalle <texto>]
   php titular.php evento <tipo> [--radicado <radicado>] --canal <canal> --atendio <nombre> [--detalle <texto>]
   php titular.php buscar <telefono>
   php titular.php vencidas
   php titular.php borrar-vencida <radicado> --atendio <nombre> [--plazo <años>] [--detalle <texto>]
   php titular.php conservar <radicado> --hasta <AAAA-MM-DD> --atendio <nombre> --detalle <motivo> [--confirmar-anios <años>] [--corrige <AAAA-MM-DD>]
   php titular.php borrar-prueba <radicado> --atendio <nombre> [--plazo <años>] [--detalle <texto>]
   ```

   Los canales válidos son `whatsapp`, `telefono`, `correo`, `formulario` y
   `presencial`; los tipos de evento son `revocacion`, `baja-publicidad`,
   `consulta` y `reclamo` (`revocacion` y `baja-publicidad` exigen
   `--radicado`). `suprimir` borra nombre, teléfono y mensaje de la solicitud,
   la marca como `suprimida` y registra el evento; el radicado debe tener el
   prefijo configurado en `prefijo_radicado`. Si `prefijo_radicado` falta o no
   es válido, `titular.php` sale con código 1 sin tocar la base.

   Un celular colombiano se busca una sola vez: `buscar` lo encuentra guardado
   sin código, con `+57`, con `57` y con `0057`. Un fijo o un número de otro
   país se busca siempre cinco veces, aunque la primera ya muestre algo: con
   `+` y el código del país, con el código y sin el `+`, con `00` y el código, sin
   el código, y como se marca allá mismo (un fijo, solo con sus 7 dígitos; un
   número de otro país, con el `0` inicial).

   Antes del primer `buscar` corre `set +o history`: sin eso, el teléfono queda en
   el historial de la terminal del hosting.

   `buscar` puede mostrar solicitudes de otras personas: sin su código, un
   número de otro país se ve igual que un celular colombiano, y esa búsqueda
   muestra también los guardados con `+57`. **Sin confirmar que quien pide es el
   titular, no muestres, corrijas, suprimas ni entregues nada.** Cómo se confirma y
   quién decide lo demás está en
   [docs/operacion.md](../docs/operacion.md#2-confirmar-que-es-el-titular), y
   suprimir no se puede deshacer.

   `vencidas` lista las solicitudes que ya pasaron el plazo de `plazos_anios` y
   no cambia nada. Cuenta desde el último contacto de la persona, en cualquiera
   de sus solicitudes. Muestra aparte las que esperan por un caso abierto o por
   un reclamo sin plazo de la misma persona, y esos reclamos. Deja fuera las que
   tienen en `conservar_solicitudes` una fecha posterior a hoy. Al final lista
   las pruebas de autorización que pasaron el plazo de `prueba`, y las que
   esperan por un caso abierto.

   `borrar-vencida` borra una. Hace las mismas comprobaciones que la lista, y
   si alguna falla dice cuál y no borra nada. Sin `--plazo` solo muestra las
   fechas: compara ese plazo con la sección 8 de la política y, si es el mismo,
   repite el comando con `--plazo`. Borra los mismos datos que `suprimir`,
   tampoco se puede deshacer, y registra un evento `vencimiento` con el canal
   `interno`. Si a la misma persona le queda otra solicitud con un plazo más
   largo, la anota en `conservar_solicitudes` hasta que venza y deja en ella un
   evento `conservacion`. Ninguna solicitud se borra sola.

   `conservar` saca una solicitud de la lista hasta la fecha que se le dé, a lo
   más 20 años, y registra un evento `conservacion`. Es para quien es cliente o
   siguió escribiendo. En una solicitud ya suprimida conserva la prueba de la
   autorización, en `conservar_pruebas`. Si la fecha pasa de hoy más el plazo
   más largo de `plazos_anios` y un año, no cambia nada hasta que se repite con
   `--confirmar-anios`: para una solicitud cuenta el mayor entre `solicitudes`
   y `reclamos`, y para una prueba, `prueba`.

   Solo alarga: una fecha anterior a la que ya tiene no cambia nada. Para
   acortar una mal escrita, `--corrige` lleva la fecha guardada. No deja bajar
   de otra que siga valiendo, según los eventos `conservacion` de esa solicitud:
   una corrección anula las iguales a la que corrige escritas antes, pero no las
   que puso `borrar-vencida`. Las que este puso antes de dejar evento no se
   pueden comprobar.

   `borrar-prueba` borra el consentimiento de una solicitud suprimida cuando
   pasó el plazo de `prueba`, contado desde que se borraron sus datos. Funciona
   como `borrar-vencida`: sin `--plazo` solo muestra, no se puede deshacer y
   registra un evento `vencimiento`. No borra si la prueba se conserva, si hay un
   caso abierto que nombra ese radicado o ninguno que exista, o si el disparador
   de la base todavía no lo deja. Cuándo usar cada uno está en
   [docs/operacion.md](../docs/operacion.md#una-vez-al-mes-borrar-lo-que-venció).

   Si uno de los cuatro dice `titular: falta correr migrar.php.`, falta la
   migración 003, la 004 o la 005.

6. **Pruebas.** `npm run test:servidor` corre las pruebas PHPUnit del servidor
   contra MySQL 8.0 y Mailpit en Docker. Necesita Docker instalado y no usa tu
   PHP local. El hosting puede traer MariaDB: para probar con ella, define
   `BASE_DATOS_IMAGEN` como `mariadb:10.6` antes del comando.
