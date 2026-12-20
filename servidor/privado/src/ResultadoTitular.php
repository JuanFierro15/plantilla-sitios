<?php

declare(strict_types=1);

namespace Pharos\Formulario;

final class ResultadoTitular
{
    public function __construct(
        public readonly int $codigo,
        public readonly string $mensaje,
    ) {
    }
}
