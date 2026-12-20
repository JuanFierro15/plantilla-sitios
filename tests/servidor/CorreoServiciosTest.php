<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use DateTimeImmutable;
use DateTimeZone;
use Pharos\Formulario\ControladorSolicitud;
use Pharos\Formulario\NotificadorCorreo;
use Pharos\Formulario\Respuesta;
use Pharos\Formulario\SolicitudGuardada;
use PHPUnit\Framework\TestCase;

final class CorreoServiciosTest extends TestCase
{
    private string $ruta;

    protected function setUp(): void
    {
        Soporte::limpiarBase();
        Soporte::limpiarCorreos();
        $this->ruta = sys_get_temp_dir() . '/pharos-correo-servicios-' . bin2hex(random_bytes(4)) . '.json';
    }

    protected function tearDown(): void
    {
        if (is_file($this->ruta)) {
            unlink($this->ruta);
        }
    }

    /**
     * @param array<string, string> $servicios
     */
    private function escribirVigentes(array $servicios): void
    {
        $vigentes = Soporte::vigentes();
        $vigentes['servicios'] = $servicios;
        file_put_contents(
            $this->ruta,
            json_encode($vigentes, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
        );
    }

    /**
     * @return list<string>
     */
    private function lineasDelCorreo(array $correo): array
    {
        $lineas = preg_split('/\r\n|\n|\r/', rtrim((string) $correo['Text'], "\r\n"));
        $this->assertIsArray($lineas);

        return array_values($lineas);
    }

    private function correoUnico(): array
    {
        $correos = Soporte::correos();
        $this->assertCount(1, $correos);

        return Soporte::correo((string) $correos[0]['ID']);
    }

    public function testAvisoDirectoUsaLaEtiquetaRecibidaYLasFijasParaPqrYDatos(): void
    {
        $config = Soporte::config();
        $notificador = new NotificadorCorreo((array) $config['correo']);
        $fecha = new DateTimeImmutable('2026-12-19 13:30:00', new DateTimeZone('UTC'));

        $solicitud = new SolicitudGuardada(
            'SW-20261219-0001',
            $fecha,
            'cotizacion',
            'corte',
            'Ana Pérez',
            '3107740572',
            'Quiero corte.',
            'Corte & barba <premium>',
        );
        $notificador->notificar($solicitud);
        $correo = $this->correoUnico();
        $this->assertSame('Solicitud SW-20261219-0001: Corte & barba <premium>', $correo['Subject']);
        $this->assertContains('Servicio: Corte & barba <premium>', $this->lineasDelCorreo($correo));

        Soporte::limpiarCorreos();
        $pqr = new SolicitudGuardada(
            'SW-20261219-0002',
            $fecha,
            'pqr',
            'pqr',
            'Ana Pérez',
            '3107740572',
            'Mensaje de prueba largo.',
        );
        $notificador->notificar($pqr);
        $correo = $this->correoUnico();
        $this->assertSame('Solicitud SW-20261219-0002: Petición, queja o reclamo', $correo['Subject']);
        $this->assertContains('Servicio: Petición, queja o reclamo', $this->lineasDelCorreo($correo));

        Soporte::limpiarCorreos();
        $datos = new SolicitudGuardada(
            'SW-20261219-0003',
            $fecha,
            'datos-personales',
            'datos-personales',
            'Ana Pérez',
            '3107740572',
            'Mensaje de prueba largo.',
        );
        $notificador->notificar($datos);
        $correo = $this->correoUnico();
        $this->assertSame('Solicitud SW-20261219-0003: Mis datos personales', $correo['Subject']);
        $this->assertContains('Servicio: Mis datos personales', $this->lineasDelCorreo($correo));

        Soporte::limpiarCorreos();
        $sinEtiqueta = new SolicitudGuardada(
            'SW-20261219-0004',
            $fecha,
            'cotizacion',
            'corte',
            'Ana Pérez',
            '3107740572',
            'Quiero corte.',
        );
        $notificador->notificar($sinEtiqueta);
        $correo = $this->correoUnico();
        $this->assertSame('Solicitud SW-20261219-0004: corte', $correo['Subject']);
        $this->assertContains('Servicio: corte', $this->lineasDelCorreo($correo));
    }

    public function testEnvioValidoLlegaAMailpitConLaEtiquetaDelClienteYPqrYDatos(): void
    {
        $this->escribirVigentes([
            'corte' => 'Corte & barba <premium>',
            'barba' => 'Arreglo de barba',
        ]);
        $config = Soporte::config();
        $config['vigentes'] = $this->ruta;
        $notificador = new NotificadorCorreo((array) $config['correo']);
        $controlador = new ControladorSolicitud(
            $config,
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            $notificador,
        );

        $casos = [
            ['corte', 'cotizacion', 'Corte & barba <premium>'],
            ['pqr', 'pqr', 'Petición, queja o reclamo'],
            ['datos-personales', 'datos-personales', 'Mis datos personales'],
        ];
        foreach ($casos as [$servicio, $tipo, $etiqueta]) {
            Soporte::limpiarBase();
            Soporte::limpiarCorreos();
            $payload = Soporte::payload();
            $payload['servicio'] = $servicio;
            $cuerpo = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

            $respuesta = $controlador->manejar(Soporte::servidorValido(), $cuerpo);
            $this->assertInstanceOf(Respuesta::class, $respuesta);
            $this->assertSame(201, $respuesta->estado, $servicio . ': ' . json_encode($respuesta->cuerpo));
            $radicado = (string) $respuesta->cuerpo['radicado'];
            $fila = Soporte::pdoAdmin()
                ->query("SELECT tipo, servicio FROM solicitudes WHERE radicado = '{$radicado}'")
                ->fetch();
            $this->assertIsArray($fila);
            $this->assertSame($tipo, $fila['tipo'], $servicio);
            $this->assertSame($servicio, $fila['servicio'], $servicio);

            $correo = $this->correoUnico();
            $this->assertSame("Solicitud {$radicado}: {$etiqueta}", $correo['Subject'], $servicio);
            $this->assertContains("Servicio: {$etiqueta}", $this->lineasDelCorreo($correo), $servicio);
        }
    }
}
