<?php

declare(strict_types=1);

ini_set('display_errors', '0');

try {
    $privado = dirname(__DIR__, 2) . '/servidor-formulario';
    // Un require de un archivo que falta es un error fatal que no se puede
    // atrapar: hay que comprobarlo antes.
    foreach (['/vendor/autoload.php', '/arranque.php'] as $archivo) {
        if (!is_file($privado . $archivo)) {
            throw new RuntimeException('Instalación incompleta');
        }
    }
    require $privado . '/vendor/autoload.php';
    \Pharos\Formulario\PuntoEntrada::atender(static fn () => require $privado . '/arranque.php');
} catch (Throwable $excepcion) {
    // Solo llega aquí si no se pudo cargar PuntoEntrada o falló al emitir.
    error_log('solicitud: error interno en el arranque');
    http_response_code(500);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    echo '{"error":"interno"}';
}
