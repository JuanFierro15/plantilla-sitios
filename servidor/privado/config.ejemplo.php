<?php

declare(strict_types=1);

// Copia este archivo como config.php en el servidor y cambia los valores.
// Este archivo de ejemplo no tiene claves reales.

return [
    // Sin barra final: 'https://cliente.example', no 'https://cliente.example/'.
    'origenes' => [
        'https://cliente.example',
    ],
    // Entero de 1 en adelante: envíos por hora desde una misma IP.
    'limite_por_hora' => 5,
    // Cambia la sal por una de 16 caracteres o más: con esta de ejemplo, o
    // con una más corta, el formulario responde error interno.
    'sal_ip' => 'cambia-esta-sal-por-una-cadena-larga-y-aleatoria',
    // 2 a 4 letras mayúsculas sin tilde; identifica las solicitudes de este
    // sitio; no se cambia después de publicar, porque los radicados anteriores
    // dejarían de reconocerse.
    'prefijo_radicado' => 'SW',
    // Años que se guarda una solicitud, contados desde el último contacto:
    // enteros de 1 a 20. En 'solicitudes' va la cifra de la sección 8 de la
    // política de datos de este sitio; con null no se borra nada por plazo.
    // 'reclamos' son las de tipo pqr y datos-personales: con null no se borran
    // por plazo, ni las otras solicitudes de quien tenga uno: solo se listan aparte.
    // 'prueba' son los años que se guarda la prueba de la autorización después
    // de borrar los datos, según esa misma sección 8: entero de 3 a 20, porque
    // la base no la deja borrar antes de 3; con null no se borra. Un config.php
    // que ya existía no trae estas claves: se agregan a mano y se comprueba con
    // php -l config.php.
    'plazos_anios' => [
        'solicitudes' => null,
        'reclamos' => null,
        'prueba' => null,
    ],
    'vigentes' => __DIR__ . '/vigentes.json',
    'base_datos' => [
        'host' => 'localhost',
        'puerto' => 3306,
        'nombre' => 'sitio',
        'usuario' => 'sitio_web',
        'contrasena' => 'cambia-esta-clave-del-usuario-del-sitio',
        'charset' => 'utf8mb4',
    ],
    'base_datos_admin' => [
        'host' => 'localhost',
        'puerto' => 3306,
        'nombre' => 'sitio',
        'usuario' => 'sitio_admin',
        'contrasena' => 'cambia-esta-clave-del-usuario-admin',
        'charset' => 'utf8mb4',
    ],
    'correo' => [
        'host' => 'mail.cliente.example',
        'puerto' => 465,
        'seguridad' => 'smtps',        // 'smtps' (465), 'starttls' (587) o 'ninguna' (solo pruebas)
        'usuario' => 'avisos@cliente.example',
        'contrasena' => 'cambia-esta-clave',
        'remitente' => 'avisos@cliente.example',
        'nombre_remitente' => 'Formulario del sitio',
        'destinatarios' => ['contacto@cliente.example'],
        'segundos_espera' => 10,
    ],
];
