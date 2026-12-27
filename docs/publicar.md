# Publicar el sitio final en cPanel

Guía para el día de la publicación, y para cada versión que se suba después.
Los comandos se probaron en un Apache con la misma estructura de carpetas de
cPanel, con MySQL 8.0 y con MariaDB 10.6. Los nombres de los menús de cPanel
salen de su documentación y **no se han visto en el hosting real**: si uno
cambia, corrígelo aquí.

En los comandos, cambia:

| Marca | Por |
| --- | --- |
| `<dominio>` | el dominio, en minúsculas, sin `https://` ni `www`; si lleva tilde o ñ, como lo escribe el navegador al copiar la dirección, que empieza por `xn--` |
| `<usuario>` | el usuario de cPanel (es el nombre de la carpeta en `/home`) |
| `<paquete>` | el nombre del `.tar.gz` |

Lo marcado **(formulario)** se salta si el sitio no tiene formulario: ese
paquete trae solo `public_html/`. `npm run paquete` dice cuál armó.

Las claves van solo en `config.php`, en el servidor, y en tu gestor de
contraseñas. Nunca en el repositorio, en una issue ni en un chat.

## Qué queda en el servidor

```
/home/<usuario>/
├── public_html/        lo que ve todo el mundo
│   ├── .htaccess, index.html, legal/, _astro/ …
│   └── api/solicitud.php   (formulario)
├── servidor-formulario/   (formulario) lo privado: no se puede pedir por la web
│   ├── config.php      lo creas tú en el paso 6; el paquete nunca lo trae
│   ├── vigentes.json, migraciones/, src/, vendor/
│   └── migrar.php, titular.php
└── paquetes/           los .tar.gz subidos, para poder volver atrás
```

## Antes de ese día

- [ ] **(formulario)** El hosting respondió las preguntas sobre PHP 8.2,
      disparadores, dos usuarios de base de datos, SSH y correo.
- [ ] Los textos legales están aprobados: en cada archivo de
      `src/content/legal/`, `borrador: false`, sin marcas `[[…]]` y con la
      `vigencia` en la fecha de publicación o antes. Mientras falte uno, el
      paquete no se arma.
- [ ] Ese cambio está en `main` con el CI en verde.
- [ ] Docker Desktop abierto en tu computador.

## Conectarte por SSH

Con SSH, o con **Terminal** en cPanel si aparece. El puerto lo dice el hosting;
en HostGator compartido suele ser el 2222:

```bash
ssh -p 2222 <usuario>@<dominio>
```

Si el dominio todavía no apunta al hosting, usa la dirección del servidor que
sale en cPanel. Sin SSH ni Terminal solo se puede publicar un sitio sin
formulario, con el File Manager.

## Primero: que la cuenta sea de este sitio

**Hazlo antes de subir cualquier paquete, también al actualizar.** El paquete
siempre se extrae en `public_html` y en `servidor-formulario`: en una cuenta con
otro sitio, lo reemplazaría.

1. En **Domains**, mira la carpeta (**Document Root**) del dominio. Debe ser
   `public_html`. **Si es otra, para:** el dominio está agregado a una cuenta que
   ya tiene otro sitio, y esta guía no sirve ahí. En esa cuenta, la carpeta
   privada podría quedar dentro de la web. Mira también los demás dominios y
   subdominios: **si la carpeta de alguno está dentro de `public_html`, para,**
   porque al actualizar o retirar este sitio se quitaría.
2. Por SSH o en **Terminal**, con el dominio en la primera línea:

   ```bash
   dominio='<dominio>'
   cd ~
   ajeno=$(ls -A public_html 2>/dev/null | grep -vxE 'cgi-bin|\.well-known|\.ftpquota|\.htaccess|\.user\.ini|php\.ini|error_log')
   if grep -qsF -e "rel=\"canonical\" href=\"https://$dominio/\"" -e "rel=\"canonical\" href=\"https://www.$dominio/\"" public_html/index.html; then
     ajeno=''
   fi
   if [ ! -d public_html ]; then
     echo 'PARA: esta cuenta no tiene public_html'
   elif [ -n "$ajeno" ]; then
     echo 'PARA: public_html tiene archivos de otro sitio'
   elif [ ! -e servidor-formulario ]; then
     echo 'SIGUE: no hay servidor del formulario en esta cuenta'
   elif tr '"' "'" 2>/dev/null < servidor-formulario/config.php | sed -E 's,(^|[^:])(//|/?\*|#).*,\1,' | grep -qF -e "'https://$dominio'" -e "'https://$dominio/'" -e "'https://www.$dominio'" -e "'https://www.$dominio/'"; then
     echo 'SIGUE: servidor-formulario es de este sitio, es una actualización'
   else
     echo 'PARA: servidor-formulario es de otro sitio, o no tiene config.php'
   fi
   ```

   Sin SSH, mira lo mismo en **File Manager**: qué hay en `public_html`, de qué
   dominio es su `index.html` (la línea `canonical`) y qué dice `origenes` en
   `servidor-formulario/config.php`.

**Si dice PARA, no subas nada.** Solo hay dos casos en que puedes seguir, después
de comprobarlos con tus ojos:

- lo que hay en `public_html` es la página de ejemplo del hosting, que se quita
  en el paso 5.3;
- `servidor-formulario` la dejó a medias una publicación de este mismo sitio que
  no terminó el paso 6: no tiene `config.php`, o su `origenes` todavía tiene el dominio del
  ejemplo, `https://cliente.example`. Si tiene ese, pon `https://<dominio>` antes de seguir.

Si es el sitio anterior de este mismo cliente, mira [qué hacer](#si-dice-para).
En cualquier otro caso, el sitio necesita su propia cuenta de cPanel. Publicar
varios sitios en una misma cuenta está pendiente en la issue #34.

## 1. Dominio y SSL

1. El dominio apunta al hosting.
2. En **SSL/TLS Status**, el dominio tiene certificado. Si no, usa **Run
   AutoSSL** y espera.
3. Abre `https://<dominio>` en el navegador: debe cargar sin aviso de
   seguridad, aunque todavía muestre la página del hosting.

No sigas sin el paso 3. El sitio manda todo a `https` y le pide al navegador
que lo recuerde por un año: sin certificado, nadie podría entrar.

## 2. PHP (formulario)

1. En **MultiPHP Manager**, marca el dominio, escoge PHP 8.2 o superior y
   **Apply**.
2. Por SSH, comprueba la versión y las extensiones de la línea de comandos:

   ```bash
   php -v
   php -m | grep -E 'pdo_mysql|mbstring|openssl'
   ```

   Debe decir 8.2 o más y listar las tres. Si `php -v` muestra una versión
   vieja, usa `ea-php82` en lugar de `php` en todos los comandos de esta guía y
   de [operacion.md](operacion.md).

## 3. Base de datos y sus dos usuarios (formulario)

En **Manage My Databases** (cPanel le pone tu usuario como prefijo a cada
nombre: anótalos completos):

1. Crea la base `sitio`.
2. Crea el usuario `admin` con una clave generada por cPanel. Agrégalo a la
   base con **ALL PRIVILEGES**. Crea las tablas y los disparadores. **Después no lo borres
   ni le quites permisos:** la base corre los disparadores con los suyos, y sin él no se
   puede suprimir una solicitud ni borrar nada por plazo.
3. Crea el usuario `web` con otra clave. Agrégalo a la base y marca **solo**
   `SELECT`, `INSERT`, `UPDATE` y `DELETE`. Es el que usa la página.

No uses el mismo para las dos cosas: el usuario del sitio no debe poder quitar
los disparadores que protegen el registro de autorizaciones.

## 4. Correo de los avisos (formulario)

1. En **Email Accounts**, crea la cuenta que envía los avisos.
2. En **Connect Devices** de esa cuenta, anota el servidor de salida (SMTP) y
   el puerto con SSL (465).

## 5. Armar y subir el paquete

1. En tu computador, en `main` actualizado y sin cambios pendientes:

   ```powershell
   git switch main
   git pull
   npm ci
   $env:SITIO_URL = "https://<dominio>"
   npm run paquete
   ```

   Debe terminar en `Paquete listo: paquete/<paquete>`. Si se detiene, el
   mensaje dice qué falta y no queda ningún paquete a medias. En un sitio de
   muestra el comando es `npm run paquete -- --muestra`.

2. En **File Manager**, en la carpeta de inicio (`/home/<usuario>`, **no** en
   `public_html`), crea la carpeta `paquetes` y sube ahí el `.tar.gz`.
3. Si `public_html` trae una página de ejemplo del hosting (`index.php`,
   `default.html` o parecida), quítala: puede salir en vez de la nuestra. Antes
   ábrela en el **File Manager** y mira que sea la del hosting. Si no estás seguro,
   no la borres y pregúntale al soporte. Deja `cgi-bin` y `.well-known`.
4. Haz otra vez la comprobación de la cuenta si no es el mismo día. Por SSH, corre
   el bloque del paso 3 de [Subir una versión nueva](#subir-una-versión-nueva): es
   el mismo la primera vez. Si dice `PARA`, mira [qué hacer](#si-dice-para).

   En la lista deben salir `.htaccess`, `index.html`, `legal` y, con formulario,
   `api`.

   En un sitio sin formulario también se puede con **Extract** en el File Manager,
   con `/home/<usuario>` como destino. **Ahí nada te detiene si el paquete o la
   carpeta son de otro sitio:** antes de extraer, repite a mano la comprobación de la
   cuenta y mira que el nombre del paquete sea el de este negocio.

5. **(formulario)** Vuelve a **MultiPHP Manager** y aplica otra vez la versión de PHP. cPanel la
   guarda en `public_html/.htaccess`, y al extraer se reemplaza ese archivo.
   Hay que hacerlo **cada vez** que subas un paquete.

## 6. `config.php` (formulario)

Si `servidor-formulario/config.php` ya está lleno, salta este paso.

```bash
cd ~/servidor-formulario
[ -e config.php ] || cp config.ejemplo.php config.php
chmod 600 config.php
php -r 'echo bin2hex(random_bytes(32)), PHP_EOL;'
```

`600` significa que solo tu cuenta lo lee. El último comando escribe una sal
nueva. Edita `config.php` y cambia:

| Campo | Valor |
| --- | --- |
| `origenes` | `https://<dominio>`; si `www` también abre el sitio, agrega `https://www.<dominio>` |
| `sal_ip` | la sal que salió arriba; no se cambia después |
| `prefijo_radicado` | de 2 a 4 letras mayúsculas sin tilde que identifiquen al cliente; no se cambia después |
| `plazos_anios` | en `solicitudes`, los años que dice la sección 8 de la política de datos de este sitio, contados desde el último contacto (un entero de 1 a 20, sin comillas); en `reclamos`, los años para los reclamos y las solicitudes sobre datos personales, o `null` si no hay un plazo definido; en `prueba`, los años que esa sección 8 guarda la prueba de la autorización después de borrar los datos (un entero de 3 a 20: la base no la deja borrar antes de 3), o `null` si no se va a borrar |
| `base_datos` | nombre completo de la base, y usuario y clave de `web` |
| `base_datos_admin` | la misma base, y usuario y clave de `admin` |
| `correo` | `host`, `usuario` y `contrasena` del paso 4; `puerto` 465 y `seguridad` `smtps`; en `remitente`, la misma cuenta de `usuario` (con otra, el servidor de correo puede rechazar el aviso); en `destinatarios`, a quién le llegan los avisos |

El `host` de las dos bases se queda en `localhost`. Comprueba que no quedó un
error de escritura:

```bash
php -l ~/servidor-formulario/config.php
```

## 7. Crear las tablas (formulario)

```bash
cd ~
php servidor-formulario/migrar.php
```

Debe decir `Migraciones aplicadas: 001_tablas.sql,
002_disparadores_consentimientos.sql, 003_vencimiento.sql,
004_vencimiento_consentimientos.sql, 005_quitar_candado_total.sql`. Si lo repites, dice
`Sin migraciones pendientes.` Si dice eso y en las comprobaciones (paso 8) resulta que
falta o sobra un disparador, mira cómo arreglarlo en el paso 5 de
[servidor/README.md](../servidor/README.md).

**Si falla en la 002 o en la 004 con el error 1419** (`You do not have the SUPER
privilege and binary logging is enabled`), el hosting no deja crear
disparadores. Pide al soporte que encienda `log_bin_trust_function_creators` y
vuelve a correr el mismo comando: continúa donde quedó. **No publiques sin esas
migraciones**: la 002 no deja editar el registro de autorizaciones, y la 004 no deja
borrar una autorización antes de tiempo.

## 8. Comprobaciones

No borres la demo hasta que pasen todas.

- [ ] **Las carpetas no muestran la lista de sus archivos.** Debe dar `403`:

  ```bash
  curl -s -o /dev/null -w '%{http_code}\n' https://<dominio>/legal/
  ```

  **Si todo el sitio da `500`, también la portada,** mira **Errors** en cPanel.
  Si dice `Option Indexes not allowed here` u `Options not allowed here`, el
  hosting no acepta la línea `Options -Indexes` de nuestro `.htaccess`. Pide al
  soporte que la permita. Si no puede, bórrala de `public/.htaccess`, pide que
  apaguen ellos la lista de carpetas, sube un paquete nuevo y repite esta
  comprobación: no publiques mientras dé `200`. Para que el CI pase sin esa
  línea, quita también de `comprobarHtaccess`, en `tests/paquete/ayudas.ts`, lo que
  pide `/legal/`.

- [ ] **(formulario) La API responde.** Debe dar `405` y `{"error":"metodo"}`:

  ```bash
  curl -s -w ' %{http_code}\n' https://<dominio>/api/solicitud.php
  ```

  Si solo esto da `500`, revisa la versión de PHP (paso 5.5), los permisos y
  `config.php`. El motivo queda en el registro de errores de PHP (**Errors** en
  cPanel, o un archivo `error_log`), sin claves.

- [ ] **Lo privado no se ve.** Las tres primeras deben dar `403` o `404`, y la
  última, `403`:

  ```bash
  for ruta in servidor-formulario/config.php config.php paquetes/ api/error_log; do
    curl -s -o /dev/null -w "%{http_code} $ruta\n" "https://<dominio>/$ruta"
  done
  ```

  `api/error_log` es donde PHP puede anotar los errores, con radicados. Todavía
  no existe, y aun así debe dar `403`: lo niega nuestro `.htaccess`. Si da otra
  cosa, el servidor no está leyendo ese archivo o no tiene `mod_rewrite`:
  **retira el sitio**
  ([cómo](#retirar-el-sitio)) hasta resolverlo con el soporte.

- [ ] **`http` lleva a `https`.** Debe dar `301` y la dirección con `https`:

  ```bash
  curl -sI http://<dominio>/ | grep -iE '^(HTTP|location)'
  ```

- [ ] **Los documentos legales llegan en UTF-8.** Debe dar
  `text/markdown; charset=utf-8`:

  ```bash
  curl -sI https://<dominio>/legal/terminos/v1.md | grep -i '^content-type'
  ```

- [ ] **(formulario) La huella de los documentos.** Por SSH; todas las líneas
  deben decir `ok`, y debe salir una por cada documento con página:

  ```bash
  cd ~
  php -r '$v = json_decode(file_get_contents("servidor-formulario/vigentes.json"), true);
  foreach ($v["documentos"] as $d => $x) echo "$d $x[version] $x[huella]\n";' |
    grep -v '^aviso-privacidad ' |
    while read -r d v h; do
      p=$(curl -s "https://<dominio>/legal/$d/v$v.md" | sha256sum | cut -d' ' -f1)
      [ "$p" = "$h" ] && echo "ok $d v$v" || echo "NO COINCIDE $d v$v"
    done
  ```

  El aviso de privacidad no sale: va dentro de la página.

- [ ] **(formulario) Los plazos quedaron bien.** No borra nada:

  ```bash
  cd ~
  php servidor-formulario/titular.php vencidas
  ```

  La primera línea debe mostrar los años que pusiste en `plazos_anios`. Si falla, o dice
  `prueba no válida`, corrígelos (paso 6): van sin comillas. `sin definir` solo está bien donde
  dejaste `null` a propósito.

- [ ] **(formulario) Un envío real.** En la página, llena el formulario con datos de prueba
  tuyos. Debe salir el radicado y llegar el correo de aviso. Si el correo no
  llega, la solicitud se guardó igual: revisa `correo` en `config.php`.

- [ ] **(formulario) Quedó la prueba de la autorización.** En **phpMyAdmin**, con la base
  escogida, corre la consulta de
  [operacion.md](operacion.md#sacar-la-prueba-de-una-autorización) con ese
  radicado. Las huellas deben ser las de `vigentes.json`.

- [ ] **(formulario) Esa prueba no se puede cambiar.** En phpMyAdmin, con tu
  radicado:

  ```sql
  UPDATE consentimientos SET publicidad = publicidad WHERE radicado = '<radicado>';
  ```

  Debe fallar con `consentimientos es solo de insercion`. Si no falla, la
  migración 002 no quedó: vuelve al paso 7.

- [ ] **(formulario) Tampoco se puede borrar.** Antes de suprimirla, con el mismo radicado:

  ```sql
  DELETE FROM consentimientos WHERE radicado = '<radicado>';
  ```

  Debe fallar con `consentimientos es solo de insercion hasta que venza el plazo tras
  suprimir la solicitud`. Si no falla, o falla con otro mensaje, falta la migración 004 o la
  005: vuelve al paso 7. Si alcanzó a borrarla, repite estas comprobaciones con otro envío.

- [ ] **(formulario) Suprime esa solicitud de prueba:**

  ```bash
  php servidor-formulario/titular.php suprimir <radicado> --canal formulario --atendio "<tu nombre>" --detalle "Prueba de publicación"
  ```

- [ ] **La página se ve bien** en el celular y en el computador, y los enlaces
  del pie abren todos los documentos.

Al terminar, borra el proyecto de la demo en Cloudflare Pages y la carpeta `anterior-…` de la
carpeta de inicio, que dejó la extracción.

## Subir una versión nueva

Si el sitio está [retirado](#retirar-el-sitio), empieza por «Para ponerlo de nuevo».

1. Comprueba la cuenta (sección «Primero»), arma el paquete (paso 5.1) y súbelo a `paquetes/`, sin borrar el anterior.
2. Si el paquete trae migraciones nuevas, exporta antes la base desde
   phpMyAdmin (**Export**). Esa copia tiene datos personales: guárdala cifrada,
   fuera del repositorio, y bórrala cuando ya no haga falta.
3. Por SSH, guarda aparte lo publicado y extrae el paquete. Extraerlo encima no
   sirve: lo que el paquete nuevo ya no trae, como una página legal que se quitó,
   seguiría publicado.

   ```bash
   cd ~
   (
     set -e
     dominio='<dominio>'
     paquete='paquetes/<paquete>'
     para() { echo "PARA: $1. No se cambió nada."; exit 1; }
     de_este_sitio() {
       case "$(grep -o 'rel="canonical" href="[^"]*"' | cut -d '"' -f 4)" in
         "https://$dominio/" | "https://www.$dominio/") ;;
         *) return 1 ;;
       esac
     }
     tar -tzf "$paquete" > /dev/null
     tar -xzOf "$paquete" public_html/index.html | de_este_sitio || para "el paquete no es de $dominio"
     [ -d public_html ] || para 'esta cuenta no tiene public_html'
     if ! cat public_html/index.html 2>/dev/null | de_este_sitio; then
       ajeno=$(ls -A public_html | grep -vxE 'cgi-bin|\.well-known|\.ftpquota|\.htaccess|\.user\.ini|php\.ini|error_log') || true
       [ -z "$ajeno" ] || para "public_html tiene archivos que no son de $dominio"
     fi
     if [ -e servidor-formulario/config.php ]; then
       # Sin los comentarios: el ejemplo trae un dominio en uno.
       tr '"' "'" 2>/dev/null < servidor-formulario/config.php | sed -E 's,(^|[^:])(//|/?\*|#).*,\1,' |
         grep -qF -e "'https://$dominio'" -e "'https://$dominio/'" -e "'https://www.$dominio'" -e "'https://www.$dominio/'" || para "servidor-formulario/config.php no es de $dominio"
     fi
     dentro=$(find public_html -mindepth 1 -maxdepth 1 -name '?*.*' ! -type f)
     [ -z "$dentro" ] || para "$dentro parece la carpeta de otro dominio"
     anterior=$(mktemp -d "anterior-$(date +%Y%m%d)-XXXX")
     mkdir "$anterior/web" "$anterior/privado"
     find public_html -mindepth 1 -maxdepth 1 ! -name cgi-bin ! -name .well-known ! -name .user.ini ! -name php.ini ! -name index.html -exec mv -t "$anterior/web" {} +
     if [ -e public_html/index.html ]; then cp -p public_html/index.html "$anterior/web"; fi
     if [ -d servidor-formulario ]; then
       find servidor-formulario -mindepth 1 -maxdepth 1 ! -name config.php -exec mv -t "$anterior/privado" {} +
     fi
     # Primero la portada: dice de quién es la carpeta si esto se corta.
     tar -xpzf "$paquete" public_html/index.html
     tar -xpzf "$paquete" --exclude=public_html/index.html
     ls -A public_html
   )
   ```

   `config.php` y la base no se tocan. El sitio falla unos segundos. Si dice `PARA`,
   mira [qué hacer](#si-dice-para). Si el nombre del paquete está mal, sale un error y
   no cambia nada. Con cualquier otro error, corre el bloque otra vez con el paquete
   anterior; en la primera publicación, con el mismo.

   La `p` de `-xpzf` deja los permisos que trae el paquete. Con los que pone la
   cuenta por defecto, algunos hostings responden `403` o `500`.
4. **(formulario)** Aplica otra vez la versión de PHP (paso 5.5) y corre
   `php servidor-formulario/migrar.php`. Después compara
   `servidor-formulario/config.ejemplo.php` con tu `config.php`: agrega las claves que
   falten, como `plazos_anios`, con los valores de este sitio (paso 6), y comprueba con
   `php -l servidor-formulario/config.php` que no quedó un error de escritura. Corre también
   `php servidor-formulario/titular.php vencidas`: no borra nada, y falla si `solicitudes` o
   `reclamos` quedaron mal, por ejemplo entre comillas. Si lo que quedó mal es `prueba`, no
   falla: la primera línea dice `prueba no válida` o `prueba sin definir`.
5. Si habías puesto a mano algún archivo en `public_html`, cópialo de vuelta. Puede estar en
   `web`, dentro de cualquier carpeta `anterior-…`, o en cualquier `retirado-…`; si está en
   varias, usa la copia más nueva. Después repite las comprobaciones (paso 8), incluidos el
   envío de prueba y su supresión. Cuando pasen, borra todas las `anterior-…` y todas las
   `retirado-…`.

Lo público y lo privado van siempre juntos, del mismo paquete: si las versiones
de los documentos no coinciden, el servidor rechaza todos los envíos con
«Recarga la página: el documento cambió.».

## Volver atrás

Si el sitio está [retirado](#retirar-el-sitio), empieza por «Para ponerlo de nuevo».

**A la versión anterior.** Mira con `ls ~/paquetes` cómo se llama el paquete
anterior, corre con ese nombre el bloque de «Subir una versión nueva» (paso 3) y,
con formulario, aplica otra vez la versión de PHP (paso 5.5). Termina con el paso 5 de
«Subir una versión nueva».

Devuelve la página, la API y `vigentes.json` a la vez, y quita lo que solo tenía
la versión nueva. Si alguien alcanzó a aceptar un documento de esa versión, no
borres su paquete: es donde queda el texto que aceptó. **No restaures la base** desde una
copia: se perderían las solicitudes y autorizaciones que llegaron después.

Si la versión nueva traía un documento legal que ya rige, el sitio vuelve a
mostrar el anterior y las personas vuelven a aceptar ese. Úsalo solo mientras
arreglas la falla, y sube cuanto antes un paquete corregido.

**Si falla la primera publicación,** no hay versión anterior: retira el sitio
mientras se arregla. La demo sigue en su dirección.

## Retirar el sitio

Quita de la web todo lo publicado y lo deja guardado en otra carpeta:

```bash
cd ~
retirado=$(mktemp -d "retirado-$(date +%Y%m%d-%H%M%S)-XXXX")
find public_html -mindepth 1 -maxdepth 1 ! -name cgi-bin ! -name .well-known -exec mv -t "$retirado" {} +
rmdir --ignore-fail-on-non-empty "$retirado"
ls -A public_html
```

En la lista solo pueden quedar `cgi-bin` y `.well-known`. `config.php` y la base
siguen como estaban. **Para ponerlo de nuevo:**

1. Devuelve los ajustes de PHP que cPanel guarda en `public_html`, si los había al
   retirarlo:

   ```bash
   cd ~
   ultimo=$(ls -d retirado-* 2>/dev/null | tail -n 1)
   for ajuste in .user.ini php.ini; do
     if [ -n "$ultimo" ] && [ -f "$ultimo/$ajuste" ] && [ ! -e "public_html/$ajuste" ]; then cp -p "$ultimo/$ajuste" public_html/; fi
   done
   ```

2. Extrae el paquete, según cuál vayas a usar:
   - **Uno que ya está en `paquetes/` y sirve** (el que estaba publicado, si la falla no era
     suya, o uno anterior): comprueba la cuenta (sección «Primero») y corre con él el paso 3 de
     «Subir una versión nueva».
   - **Uno nuevo,** con una corrección o con otros cambios: sigue los pasos 1 a 3 de esa sección.
3. **(formulario)** Aplica otra vez la versión de PHP (paso 5.5). Si lo retiraste antes de
   terminar el paso 6, hazlo ahora. Después vuelve a la carpeta principal con `cd ~` y corre
   `php servidor-formulario/migrar.php` (paso 7): si no falta nada, dice
   `Sin migraciones pendientes.` Con un paquete nuevo, revisa también las claves de
   `config.php`, como en el paso 4 de «Subir una versión nueva».
4. Termina con el paso 5 de «Subir una versión nueva».

## Si dice PARA

El bloque se detuvo antes de cambiar nada, porque pondría un sitio encima de otro.
**No borres archivos ni cambies el dominio solo para que pase.**

| Dice | Qué hacer |
| --- | --- |
| `el paquete no es de …` | mira el dominio que escribiste, como lo pide la tabla del comienzo, y el nombre del paquete. Si los dos están bien, el paquete se armó con otro `SITIO_URL`: ármalo de nuevo (paso 5.1) |
| `esta cuenta no tiene public_html` | mira en **Domains** qué carpeta abre el dominio. Si es otra, esta guía no sirve ahí: repite la sección «Primero» |
| `public_html tiene archivos que no son de …` | en la primera publicación puede ser la página de ejemplo del hosting (paso 5.3). Si es un archivo que tú pusiste, como el de verificación de Google, sácalo de `public_html` y cópialo de vuelta al terminar. Si la última extracción se cortó y, fuera de los archivos del hosting, solo quedó `index.html`, está a medias: sácalo de `public_html` y corre el bloque otra vez. Si no, es otro sitio: no subas nada y repite la sección «Primero» |
| `servidor-formulario/config.php no es de …` | mira `origenes` en ese archivo. Si dice `https://cliente.example`, nadie lo ha llenado: pon `https://<dominio>`. Si dice `http://` con el dominio de este sitio, cámbialo por `https://`. Si dice otro dominio, es de otro sitio: no lo cambies y repite la sección «Primero» |
| `… parece la carpeta de otro dominio` | el bloque se la llevaría. Mira en **Domains** qué dominio la usa y para, como en la sección «Primero». Solo si es una carpeta de este mismo sitio, sácala de `public_html`: el paquete la trae otra vez |

**Si este mismo sitio cambia de dominio,** es normal que pare: la carpeta todavía
tiene el anterior. Comprueba en **Domains** que el dominio nuevo abre esta carpeta y que
ningún otro dominio abre una carpeta de adentro. Mira que su `index.html` y su
`config.php` son del dominio anterior de este cliente. Antes de retirarlo, ten el
certificado del dominio nuevo (paso 1.2) y el paquete en `paquetes/`. Después:

1. [Retira el sitio](#retirar-el-sitio) y devuelve los ajustes de PHP con el paso 1 de
   «Para ponerlo de nuevo».
2. **(formulario)** Pon el dominio nuevo en `origenes`.
3. Corre el bloque con el dominio nuevo y un paquete armado para él.
4. Termina con los pasos 4 y 5 de «Subir una versión nueva».

**Si lo que hay es el sitio anterior de este mismo cliente,** por ejemplo uno en
WordPress, y la cuenta es solo suya:

1. Comprueba en **Domains** que ningún otro dominio abre `public_html` ni una carpeta de
   adentro, y acuerda con el cliente el cambio.
2. Guarda fuera del hosting una copia de sus archivos y de su base. Puede tener datos
   personales: guárdala cifrada.
3. Deja listos el certificado (paso 1), el paquete en `paquetes/` (pasos 5.1 y 5.2) y, con
   formulario, la base y el correo (pasos 3 y 4). No cambies todavía la versión de PHP
   (paso 2.1): el sitio anterior usa la suya.
4. [Retira el sitio](#retirar-el-sitio): lo mueve a una carpeta `retirado-…`, sin borrarlo.
   Cámbiale el nombre a `sitio-anterior`, para no borrarla con las demás `retirado-…`. No
   borres esa carpeta ni la base vieja hasta que el cliente confirme que no las necesita.
5. Corre el bloque (paso 5.4). Es la primera publicación del sitio nuevo, así que no sigas con
   «Subir una versión nueva»:
   - **Con formulario:** aplica la versión de PHP (paso 5.5), comprueba la de la línea de
     comandos (paso 2.2) y sigue con los pasos 6, 7 y 8.
   - **Sin formulario:** ve al paso 8.
