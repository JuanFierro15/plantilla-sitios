<?php

declare(strict_types=1);

namespace Pharos\Formulario;

interface Notificador
{
    public function notificar(SolicitudGuardada $solicitud): void;
}
