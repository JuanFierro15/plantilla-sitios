<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use RuntimeException;

final class ConfiguracionInvalida extends RuntimeException
{
    public function __construct(string $clave)
    {
        parent::__construct("La clave '{$clave}' de la configuración no es válida.");
    }
}
