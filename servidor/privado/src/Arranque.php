<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use InvalidArgumentException;

final class Arranque
{
    /**
     * @param array<string, mixed> $config
     */
    public static function crearControlador(array $config, Reloj $reloj): ControladorSolicitud
    {
        $notificador = new NotificadorNulo();
        if (array_key_exists('correo', $config)) {
            // El aviso es secundario: una configuración mal hecha no puede
            // hacer que se pierdan solicitudes.
            try {
                $notificador = new NotificadorCorreo((array) $config['correo']);
            } catch (InvalidArgumentException $excepcion) {
                error_log('solicitud: configuracion de correo invalida: ' . $excepcion->getMessage());
            }
        }

        return new ControladorSolicitud($config, $reloj, $notificador);
    }
}
