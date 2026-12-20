<?php

declare(strict_types=1);

use Pharos\Formulario\ComandoTitular;
use Pharos\Formulario\Conexion;
use Pharos\Formulario\RelojSistema;
use Pharos\Formulario\Titular;

if (PHP_SAPI !== 'cli') {
    exit(1);
}

require __DIR__ . '/vendor/autoload.php';

try {
    $config = require __DIR__ . '/config.php';
    $pdo = Conexion::crear($config['base_datos']);
    $titular = new Titular($pdo, new RelojSistema());
    $resultado = (new ComandoTitular($titular))->ejecutar(
        PHP_SAPI,
        array_values(array_slice($argv ?? [], 1)),
    );
} catch (Throwable $excepcion) {
    fwrite(STDERR, "titular: error interno.\n");
    exit(1);
}

if ($resultado['salida'] !== '') {
    fwrite(STDOUT, $resultado['salida']);
}
if ($resultado['error'] !== '') {
    fwrite(STDERR, $resultado['error']);
}
exit($resultado['codigo']);
