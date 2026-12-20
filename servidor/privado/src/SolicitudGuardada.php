<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeImmutable;

final class SolicitudGuardada
{
    public function __construct(
        public readonly string $radicado,
        public readonly DateTimeImmutable $fecha,
        public readonly string $tipo,
        public readonly string $servicio,
        public readonly ?string $nombre,
        public readonly ?string $telefono,
        public readonly ?string $mensaje,
        public readonly ?string $etiquetaServicio = null,
    ) {
    }
}
