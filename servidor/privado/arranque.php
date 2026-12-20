<?php

declare(strict_types=1);

use Pharos\Formulario\Arranque;
use Pharos\Formulario\RelojSistema;

require __DIR__ . '/vendor/autoload.php';

// Un require de un archivo que falta es un error fatal que no se puede atrapar.
if (!is_file(__DIR__ . '/config.php')) {
    throw new RuntimeException('Falta config.php');
}
$config = require __DIR__ . '/config.php';

return Arranque::crearControlador($config, new RelojSistema());
