<?php

declare(strict_types=1);

namespace Pharos\Formulario;

final class Respuesta
{
    /**
     * @param array<string, mixed> $cuerpo
     * @param array<string, string> $cabeceras
     */
    public function __construct(
        public readonly int $estado,
        public readonly array $cuerpo,
        public readonly array $cabeceras = [],
    ) {
    }
}
