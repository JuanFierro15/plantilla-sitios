<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use PHPMailer\PHPMailer\PHPMailer;
use Pharos\Formulario\NotificadorCorreo;
use Pharos\Formulario\SolicitudGuardada;
use PHPUnit\Framework\TestCase;
use ReflectionMethod;

final class NotificadorCorreoTest extends TestCase
{
    protected function setUp(): void
    {
        Soporte::limpiarCorreos();
    }

    /**
     * @return array<string, mixed>
     */
    private function configuracion(): array
    {
        $config = Soporte::config();

        return (array) $config['correo'];
    }

    private function solicitud(
        string $radicado = 'PH-20261219-0001',
        string $tipo = 'cotizacion',
        string $servicio = 'agora',
        ?string $telefono = '3107740572',
        ?string $mensaje = 'Quiero una página para mi tienda.',
    ): SolicitudGuardada {
        $etiquetaServicio = Soporte::vigentes()['servicios'][$servicio] ?? null;

        return new SolicitudGuardada(
            $radicado,
            new DateTimeImmutable('2026-12-19 13:30:00', new DateTimeZone('UTC')),
            $tipo,
            $servicio,
            'Ana Pérez',
            $telefono,
            $mensaje,
            $etiquetaServicio,
        );
    }

    /**
     * @return array<string, mixed>
     */
    private function enviarYLeer(NotificadorCorreo $notificador, SolicitudGuardada $solicitud): array
    {
        $notificador->notificar($solicitud);
        $correos = Soporte::correos();
        $this->assertCount(1, $correos);

        return Soporte::correo((string) $correos[0]['ID']);
    }

    /**
     * @return list<string>
     */
    private function lineas(array $correo): array
    {
        $lineas = preg_split('/\r\n|\n|\r/', rtrim((string) $correo['Text'], "\r\n"));
        $this->assertIsArray($lineas);

        return array_values($lineas);
    }

    public function testEnvioExactoEnTextoPlanoUtf8(): void
    {
        $configuracion = $this->configuracion();
        $notificador = new NotificadorCorreo($configuracion);
        $correo = $this->enviarYLeer($notificador, $this->solicitud());

        $this->assertSame('Solicitud PH-20261219-0001: Ágora', $correo['Subject']);
        $this->assertSame('', $correo['HTML']);
        $this->assertTrue(mb_check_encoding((string) $correo['Text'], 'UTF-8'));
        $this->assertSame(
            [
                'Radicado: PH-20261219-0001',
                'Fecha: 19/12/2026 08:30 (hora de Colombia)',
                'Tipo: Cotización',
                'Servicio: Ágora',
                'Nombre: Ana Pérez',
                'Teléfono: 3107740572',
                'WhatsApp: https://wa.me/573107740572',
                'Mensaje:',
                'Quiero una página para mi tienda.',
            ],
            $this->lineas($correo),
        );
        $this->assertSame('Formulario Pharos Dev', $correo['From']['Name']);
        $this->assertSame('avisos@pharos.example', $correo['From']['Address']);
        $this->assertSame(
            ['contacto@pharos.example'],
            array_map(static fn (array $to): string => (string) $to['Address'], (array) $correo['To']),
        );
    }

    public function testUnCorreoIncluyeATodosLosDestinatarios(): void
    {
        $configuracion = $this->configuracion();
        $configuracion['destinatarios'] = ['contacto@pharos.example', 'avisos@pharos.example'];
        $notificador = new NotificadorCorreo($configuracion);
        $correo = $this->enviarYLeer($notificador, $this->solicitud());

        $this->assertSame(
            ['contacto@pharos.example', 'avisos@pharos.example'],
            array_map(static fn (array $to): string => (string) $to['Address'], (array) $correo['To']),
        );
    }

    public function testLineaWhatsAppSegunElTelefono(): void
    {
        $casos = [
            ['3107740572', 'WhatsApp: https://wa.me/573107740572'],
            ['+573107740572', 'WhatsApp: https://wa.me/573107740572'],
            ['6088712345', null],
            ['31077405', null],
            ['31077405720', null],
            [null, null],
        ];
        foreach ($casos as [$telefono, $esperada]) {
            Soporte::limpiarCorreos();
            $notificador = new NotificadorCorreo($this->configuracion());
            $correo = $this->enviarYLeer($notificador, $this->solicitud(telefono: $telefono));
            $lineas = $this->lineas($correo);
            $whatsapp = array_values(array_filter(
                $lineas,
                static fn (string $linea): bool => str_starts_with($linea, 'WhatsApp:'),
            ));
            $etiqueta = (string) json_encode($telefono);
            if ($esperada === null) {
                $this->assertSame([], $whatsapp, $etiqueta);
            } else {
                $this->assertSame([$esperada], $whatsapp, $etiqueta);
            }
        }
    }

    public function testSinMensajeEscribeSinMensaje(): void
    {
        foreach ([null, ''] as $mensaje) {
            Soporte::limpiarCorreos();
            $notificador = new NotificadorCorreo($this->configuracion());
            $correo = $this->enviarYLeer($notificador, $this->solicitud(mensaje: $mensaje));
            $lineas = $this->lineas($correo);
            $this->assertSame('Mensaje:', $lineas[count($lineas) - 2], json_encode($mensaje));
            $this->assertSame('(sin mensaje)', $lineas[count($lineas) - 1], json_encode($mensaje));
        }
    }

    public function testEtiquetasDeServicioYTipo(): void
    {
        $servicios = [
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
        foreach ($servicios as $servicio => $etiqueta) {
            Soporte::limpiarCorreos();
            $notificador = new NotificadorCorreo($this->configuracion());
            $correo = $this->enviarYLeer(
                $notificador,
                $this->solicitud(servicio: $servicio, tipo: 'cotizacion'),
            );
            $this->assertSame("Solicitud PH-20261219-0001: {$etiqueta}", $correo['Subject'], $servicio);
            $this->assertContains("Servicio: {$etiqueta}", $this->lineas($correo), $servicio);
        }

        $tipos = [
            'cotizacion' => 'Cotización',
            'pqr' => 'Petición, queja o reclamo',
            'datos-personales' => 'Datos personales',
        ];
        foreach ($tipos as $tipo => $etiqueta) {
            Soporte::limpiarCorreos();
            $notificador = new NotificadorCorreo($this->configuracion());
            $correo = $this->enviarYLeer(
                $notificador,
                $this->solicitud(tipo: $tipo, servicio: 'agora'),
            );
            $this->assertContains("Tipo: {$etiqueta}", $this->lineas($correo), $tipo);
        }

        Soporte::limpiarCorreos();
        $notificador = new NotificadorCorreo($this->configuracion());
        $correo = $this->enviarYLeer(
            $notificador,
            $this->solicitud(tipo: 'pqr', servicio: 'pqr'),
        );
        $this->assertSame('Solicitud PH-20261219-0001: Petición, queja o reclamo', $correo['Subject']);
        $this->assertContains('Tipo: Petición, queja o reclamo', $this->lineas($correo));
        $this->assertContains('Servicio: Petición, queja o reclamo', $this->lineas($correo));

        Soporte::limpiarCorreos();
        $notificador = new NotificadorCorreo($this->configuracion());
        $correo = $this->enviarYLeer(
            $notificador,
            $this->solicitud(tipo: 'datos-personales', servicio: 'datos-personales'),
        );
        $this->assertSame('Solicitud PH-20261219-0001: Mis datos personales', $correo['Subject']);
        $this->assertContains('Tipo: Datos personales', $this->lineas($correo));
        $this->assertContains('Servicio: Mis datos personales', $this->lineas($correo));
    }

    /**
     * @return void
     */
    public function testConfiguracionIncompletaLanzaExcepcionQueNombraLaClave(): void
    {
        $completa = $this->configuracion();
        $claves = [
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
        foreach ($claves as $clave) {
            $configuracion = $completa;
            unset($configuracion[$clave]);
            $error = null;
            try {
                new NotificadorCorreo($configuracion);
            } catch (InvalidArgumentException $excepcion) {
                $error = $excepcion;
            }
            $this->assertInstanceOf(InvalidArgumentException::class, $error, $clave);
            $this->assertStringContainsString($clave, $error->getMessage());
        }

        $casos = [
            [
                'seguridad',
                static function (array $configuracion): array {
                    $configuracion['seguridad'] = 'tls13';

                    return $configuracion;
                },
            ],
            [
                'destinatarios',
                static function (array $configuracion): array {
                    $configuracion['destinatarios'] = [];

                    return $configuracion;
                },
            ],
            [
                'destinatarios',
                static function (array $configuracion): array {
                    $configuracion['destinatarios'] = [''];

                    return $configuracion;
                },
            ],
            [
                'host',
                static function (array $configuracion): array {
                    $configuracion['host'] = '';

                    return $configuracion;
                },
            ],
        ];
        foreach ($casos as [$clave, $romper]) {
            $error = null;
            try {
                new NotificadorCorreo($romper($completa));
            } catch (InvalidArgumentException $excepcion) {
                $error = $excepcion;
            }
            $this->assertInstanceOf(InvalidArgumentException::class, $error, $clave);
            $this->assertStringContainsString($clave, $error->getMessage());
        }
    }

    public function testModosDeSeguridadYEsperaSeAplicanAlMailer(): void
    {
        $casos = [
            'smtps' => [PHPMailer::ENCRYPTION_SMTPS, true, true, 'avisos@pharos.example', 'otra-clave-1'],
            'starttls' => [PHPMailer::ENCRYPTION_STARTTLS, true, true, 'avisos@pharos.example', 'otra-clave-2'],
            'ninguna' => ['', false, false, '', ''],
        ];
        $metodo = new ReflectionMethod(NotificadorCorreo::class, 'crearMailer');
        $metodo->setAccessible(true);
        foreach ($casos as $seguridad => [$cifrado, $autenticacion, $autoTls, $usuario, $contrasena]) {
            $configuracion = $this->configuracion();
            $configuracion['seguridad'] = $seguridad;
            $configuracion['contrasena'] = $contrasena;
            $configuracion['segundos_espera'] = 7;
            $notificador = new NotificadorCorreo($configuracion);
            $mailer = $metodo->invoke($notificador);
            $this->assertInstanceOf(PHPMailer::class, $mailer);
            $this->assertSame($cifrado, $mailer->SMTPSecure, $seguridad);
            $this->assertSame($autenticacion, $mailer->SMTPAuth, $seguridad);
            $this->assertSame($autoTls, $mailer->SMTPAutoTLS, $seguridad);
            $this->assertSame(7, $mailer->Timeout, $seguridad);
            $this->assertSame(7, $mailer->getSMTPInstance()->Timelimit, $seguridad);
            $this->assertSame($usuario, $mailer->Username, $seguridad);
            $this->assertSame($contrasena, $mailer->Password, $seguridad);
        }
    }

    public function testWhatsAppConSignoMasMalPuestoNoGeneraLinea(): void
    {
        foreach (['3107740572+', 'x+573107740572', '+573107740572x'] as $telefono) {
            Soporte::limpiarCorreos();
            $notificador = new NotificadorCorreo($this->configuracion());
            $correo = $this->enviarYLeer($notificador, $this->solicitud(telefono: $telefono));
            $lineas = $this->lineas($correo);
            $whatsapp = array_values(array_filter(
                $lineas,
                static fn (string $linea): bool => str_starts_with($linea, 'WhatsApp:'),
            ));
            $this->assertSame([], $whatsapp, $telefono);
            $this->assertContains('Teléfono: ' . $telefono, $lineas, $telefono);
        }
    }

    public function testPuertoYEsperaFueraDeRangoLanzanExcepcionQueNombraLaClave(): void
    {
        $casos = [
            ['puerto', 0],
            ['puerto', 65536],
            ['puerto', '465'],
            ['segundos_espera', 0],
            ['segundos_espera', -1],
            ['segundos_espera', '10'],
        ];
        foreach ($casos as [$clave, $valor]) {
            $configuracion = $this->configuracion();
            $configuracion[$clave] = $valor;
            $error = null;
            try {
                new NotificadorCorreo($configuracion);
            } catch (InvalidArgumentException $excepcion) {
                $error = $excepcion;
            }
            $caso = $clave . '=' . var_export($valor, true);
            $this->assertInstanceOf(InvalidArgumentException::class, $error, $caso);
            $this->assertSame(
                "La clave '{$clave}' de la configuración de correo no es válida.",
                $error->getMessage(),
                $caso,
            );
        }

        foreach ([['puerto', 1], ['puerto', 65535], ['segundos_espera', 1]] as [$clave, $valor]) {
            $configuracion = $this->configuracion();
            $configuracion[$clave] = $valor;
            $this->assertInstanceOf(NotificadorCorreo::class, new NotificadorCorreo($configuracion));
        }
    }
}
