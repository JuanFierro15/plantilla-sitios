<?php

declare(strict_types=1);

namespace Pharos\Formulario;

final class NotificadorNulo implements Notificador
{
    public function notificar(SolicitudGuardada $solicitud): void
    {
    }
}
