<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeImmutable;
use DateTimeZone;

final class RelojSistema implements Reloj
{
    public function ahora(): DateTimeImmutable
    {
        return new DateTimeImmutable('now', new DateTimeZone('UTC'));
    }
}
