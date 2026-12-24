<?php

declare(strict_types=1);

// scripts/probar-cuenta.mjs cambia cada __MARCA__ por el valor del sitio.
return [
    'origenes' => [
        '__ORIGEN__',
    ],
    'limite_por_hora' => 5,
    'sal_ip' => 'sal-de-pruebas-cuenta-__BASE__-1234567890',
    'prefijo_radicado' => '__PREFIJO__',
    'vigentes' => __DIR__ . '/vigentes.json',
    'base_datos' => [
        'host' => 'db',
        'puerto' => 3306,
        'nombre' => '__BASE__',
        'usuario' => '__USUARIO_WEB__',
        'contrasena' => '__CLAVE_WEB__',
        'charset' => 'utf8mb4',
    ],
    'base_datos_admin' => [
        'host' => 'db',
        'puerto' => 3306,
        'nombre' => '__BASE__',
        'usuario' => '__USUARIO_ADMIN__',
        'contrasena' => '__CLAVE_ADMIN__',
        'charset' => 'utf8mb4',
    ],
    'correo' => [
        'host' => 'correo',
        'puerto' => 1025,
        'seguridad' => 'ninguna',
        'usuario' => 'avisos@cliente.example',
        'contrasena' => 'cambia-esta-clave',
        'remitente' => 'avisos@cliente.example',
        'nombre_remitente' => 'Formulario del sitio',
        'destinatarios' => ['contacto@cliente.example'],
        'segundos_espera' => 3,
    ],
];
