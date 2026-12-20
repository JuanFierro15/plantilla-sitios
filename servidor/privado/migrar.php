<?php

declare(strict_types=1);

use Pharos\Formulario\Conexion;
use Pharos\Formulario\Migrador;

if (PHP_SAPI !== 'cli') {
    exit(1);
}

require __DIR__ . '/vendor/autoload.php';

try {
    $config = require __DIR__ . '/config.php';
    $pdo = Conexion::crear($config['base_datos_admin']);
    $candidatos = [dirname(__DIR__) . '/migraciones', __DIR__ . '/migraciones'];
    $directorio = null;
    foreach ($candidatos as $candidato) {
        if (is_dir($candidato)) {
            $directorio = $candidato;
            break;
        }
    }
    if ($directorio === null) {
        throw new RuntimeException('No se encontró la carpeta de migraciones');
    }
    $migrador = new Migrador($pdo, $directorio);
    $aplicadas = $migrador->aplicar();
    if ($aplicadas === []) {
        fwrite(STDOUT, "Sin migraciones pendientes.\n");
    } else {
        fwrite(STDOUT, 'Migraciones aplicadas: ' . implode(', ', $aplicadas) . "\n");
    }
    exit(0);
} catch (Throwable $excepcion) {
    fwrite(STDERR, 'migrar: ' . $excepcion->getMessage() . "\n");
    exit(1);
}
