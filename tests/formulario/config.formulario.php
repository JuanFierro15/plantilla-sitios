<?php

declare(strict_types=1);

$puerto = getenv('FORMULARIO_PUERTO');
if ($puerto === false || $puerto === '') {
    $puerto = '8088';
}

return [
    'origenes' => [
        'http://localhost:' . $puerto,
    ],
    'limite_por_hora' => 1000,
    'sal_ip' => 'sal-de-pruebas-formulario-sitio-1234567890',
    'prefijo_radicado' => 'SW',
    'vigentes' => __DIR__ . '/vigentes.json',
    'base_datos' => [
        'host' => 'db',
        'puerto' => 3306,
        'nombre' => 'sitio',
        'usuario' => 'sitio_web',
        'contrasena' => 'clave_sitio_pruebas',
        'charset' => 'utf8mb4',
    ],
    'base_datos_admin' => [
        'host' => 'db',
        'puerto' => 3306,
        'nombre' => 'sitio',
        'usuario' => 'sitio_admin',
        'contrasena' => 'clave_admin_pruebas',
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
