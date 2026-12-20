<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use Throwable;

final class PuntoEntrada
{
    /**
     * @param callable(): ControladorSolicitud $arranque
     */
    public static function atender(callable $arranque): void
    {
        try {
            $arranque()->atender();
        } catch (Throwable $excepcion) {
            // Sin mensaje ni traza: pueden llevar claves de la configuración.
            error_log('solicitud: error interno en el arranque');
            http_response_code(500);
            header('Content-Type: application/json; charset=utf-8');
            header('Cache-Control: no-store');
            echo '{"error":"interno"}';
        }
    }
}
