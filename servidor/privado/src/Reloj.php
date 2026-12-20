<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeImmutable;

interface Reloj
{
    public function ahora(): DateTimeImmutable;
}
