<?php

declare(strict_types=1);

return [
    'origenes' => [
        'https://pharos.example',
    ],
    'limite_por_hora' => 5,
    'sal_ip' => 'sal-de-pruebas-pharos-1234567890',
    'vigentes' => __DIR__ . '/vigentes.json',
    'base_datos' => [
        'host' => 'db',
        'puerto' => 3306,
        'nombre' => 'pharos',
        'usuario' => 'pharos_sitio',
        'contrasena' => 'clave_sitio_pruebas',
        'charset' => 'utf8mb4',
    ],
    'base_datos_admin' => [
        'host' => 'db',
        'puerto' => 3306,
        'nombre' => 'pharos',
        'usuario' => 'pharos_admin',
        'contrasena' => 'clave_admin_pruebas',
        'charset' => 'utf8mb4',
    ],
    'correo' => [
        'host' => 'correo',
        'puerto' => 1025,
        'seguridad' => 'ninguna',
        'usuario' => 'avisos@pharos.example',
        'contrasena' => 'cambia-esta-clave',
        'remitente' => 'avisos@pharos.example',
        'nombre_remitente' => 'Formulario Pharos Dev',
        'destinatarios' => ['contacto@pharos.example'],
        'segundos_espera' => 3,
    ],
];
