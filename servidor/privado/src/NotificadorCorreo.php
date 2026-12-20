<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeZone;
use InvalidArgumentException;
use PHPMailer\PHPMailer\PHPMailer;

final class NotificadorCorreo implements Notificador
{
    private const ETIQUETAS_SERVICIO = [
        'faro' => 'Faro',
        'agora' => 'Ágora',
        'hermes' => 'Hermes',
        'dedalo' => 'Dédalo',
        'atenea' => 'Atenea',
        'argos' => 'Argos',
        'menu-qr' => 'Menú digital con QR',
        'seccion-adicional' => 'Sección adicional',
        'asesoria' => 'Asesoría',
        'pqr' => 'Petición, queja o reclamo',
        'datos-personales' => 'Mis datos personales',
    ];

    private const ETIQUETAS_TIPO = [
        'cotizacion' => 'Cotización',
        'pqr' => 'Petición, queja o reclamo',
        'datos-personales' => 'Datos personales',
    ];

    private const CLAVES = [
        'host',
        'puerto',
        'seguridad',
        'usuario',
        'contrasena',
        'remitente',
        'nombre_remitente',
        'destinatarios',
        'segundos_espera',
    ];

    /**
     * @var array{
     *     host: string,
     *     puerto: int,
     *     seguridad: string,
     *     usuario: string,
     *     contrasena: string,
     *     remitente: string,
     *     nombre_remitente: string,
     *     destinatarios: list<string>,
     *     segundos_espera: int
     * }
     */
    private readonly array $configuracion;

    /**
     * @param array<string, mixed> $configuracion
     */
    public function __construct(array $configuracion)
    {
        foreach (self::CLAVES as $clave) {
            if (!array_key_exists($clave, $configuracion)) {
                throw new InvalidArgumentException("Falta la clave '{$clave}' en la configuración de correo.");
            }
        }
        $host = $configuracion['host'];
        if (!is_string($host) || trim($host) === '') {
            throw new InvalidArgumentException("La clave 'host' de la configuración de correo no es válida.");
        }
        $seguridad = $configuracion['seguridad'];
        if (!is_string($seguridad) || !in_array($seguridad, ['smtps', 'starttls', 'ninguna'], true)) {
            throw new InvalidArgumentException("La clave 'seguridad' de la configuración de correo no es válida.");
        }
        $puerto = $configuracion['puerto'];
        if (!is_int($puerto) || $puerto < 1 || $puerto > 65535) {
            throw new InvalidArgumentException("La clave 'puerto' de la configuración de correo no es válida.");
        }
        // Con 0, PHPMailer espera sin límite: un servidor de correo colgado
        // dejaría colgado el envío del formulario.
        $espera = $configuracion['segundos_espera'];
        if (!is_int($espera) || $espera < 1) {
            throw new InvalidArgumentException("La clave 'segundos_espera' de la configuración de correo no es válida.");
        }
        $destinatarios = $configuracion['destinatarios'];
        if (!is_array($destinatarios) || $destinatarios === []) {
            throw new InvalidArgumentException("La clave 'destinatarios' de la configuración de correo no puede estar vacía.");
        }
        $lista = [];
        foreach ($destinatarios as $destinatario) {
            if (!is_string($destinatario) || trim($destinatario) === '') {
                throw new InvalidArgumentException("La clave 'destinatarios' de la configuración de correo no es válida.");
            }
            $lista[] = $destinatario;
        }

        $this->configuracion = [
            'host' => $host,
            'puerto' => $puerto,
            'seguridad' => $seguridad,
            'usuario' => (string) $configuracion['usuario'],
            'contrasena' => (string) $configuracion['contrasena'],
            'remitente' => (string) $configuracion['remitente'],
            'nombre_remitente' => (string) $configuracion['nombre_remitente'],
            'destinatarios' => $lista,
            'segundos_espera' => $espera,
        ];
    }

    public function notificar(SolicitudGuardada $solicitud): void
    {
        $correo = $this->crearMailer();
        $correo->Subject = $this->asunto($solicitud);
        $correo->Body = $this->cuerpo($solicitud);
        $correo->isHTML(false);
        $correo->send();
    }

    private function crearMailer(): PHPMailer
    {
        $configuracion = $this->configuracion;
        $correo = new PHPMailer(true);
        $correo->isSMTP();
        $correo->CharSet = 'UTF-8';
        $correo->Encoding = PHPMailer::ENCODING_8BIT;
        $correo->Host = $configuracion['host'];
        $correo->Port = $configuracion['puerto'];
        $correo->Timeout = $configuracion['segundos_espera'];
        $smtp = $correo->getSMTPInstance();
        $smtp->Timeout = $configuracion['segundos_espera'];
        $smtp->Timelimit = $configuracion['segundos_espera'];

        if ($configuracion['seguridad'] === 'smtps') {
            $correo->SMTPSecure = PHPMailer::ENCRYPTION_SMTPS;
            $correo->SMTPAuth = true;
            $correo->Username = $configuracion['usuario'];
            $correo->Password = $configuracion['contrasena'];
        } elseif ($configuracion['seguridad'] === 'starttls') {
            $correo->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
            $correo->SMTPAuth = true;
            $correo->Username = $configuracion['usuario'];
            $correo->Password = $configuracion['contrasena'];
        } else {
            $correo->SMTPSecure = '';
            $correo->SMTPAuth = false;
            $correo->SMTPAutoTLS = false;
        }

        $correo->setFrom($configuracion['remitente'], $configuracion['nombre_remitente']);
        foreach ($configuracion['destinatarios'] as $destinatario) {
            $correo->addAddress($destinatario);
        }

        return $correo;
    }

    private function asunto(SolicitudGuardada $solicitud): string
    {
        $servicio = self::ETIQUETAS_SERVICIO[$solicitud->servicio] ?? $solicitud->servicio;

        return "Solicitud {$solicitud->radicado}: {$servicio}";
    }

    private function cuerpo(SolicitudGuardada $solicitud): string
    {
        $fecha = $solicitud->fecha
            ->setTimezone(new DateTimeZone('America/Bogota'))
            ->format('d/m/Y H:i');
        $tipo = self::ETIQUETAS_TIPO[$solicitud->tipo] ?? $solicitud->tipo;
        $servicio = self::ETIQUETAS_SERVICIO[$solicitud->servicio] ?? $solicitud->servicio;
        $lineas = [
            'Radicado: ' . $solicitud->radicado,
            'Fecha: ' . $fecha . ' (hora de Colombia)',
            'Tipo: ' . $tipo,
            'Servicio: ' . $servicio,
            'Nombre: ' . ($solicitud->nombre ?? ''),
            'Teléfono: ' . ($solicitud->telefono ?? ''),
        ];
        $whatsapp = $this->urlWhatsApp($solicitud->telefono);
        if ($whatsapp !== null) {
            $lineas[] = 'WhatsApp: ' . $whatsapp;
        }
        $lineas[] = 'Mensaje:';
        $lineas[] = ($solicitud->mensaje === null || $solicitud->mensaje === '')
            ? '(sin mensaje)'
            : $solicitud->mensaje;

        return implode("\n", $lineas);
    }

    private function urlWhatsApp(?string $telefono): ?string
    {
        if ($telefono === null) {
            return null;
        }
        if (preg_match('/^3[0-9]{9}$/D', $telefono) === 1) {
            return 'https://wa.me/57' . $telefono;
        }
        if (preg_match('/^\+[0-9]+$/D', $telefono) === 1) {
            return 'https://wa.me/' . substr($telefono, 1);
        }

        return null;
    }
}
