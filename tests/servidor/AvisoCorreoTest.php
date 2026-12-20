<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Closure;
use Error;
use Pharos\Formulario\Arranque;
use Pharos\Formulario\ProcesadorSolicitud;
use Pharos\Formulario\Respuesta;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use stdClass;

final class AvisoCorreoTest extends TestCase
{
    private const TRAMPA = 'TRAMPA-contrasena-del-correo';

    protected function setUp(): void
    {
        Soporte::limpiarBase();
        Soporte::limpiarCorreos();
    }

    /**
     * @return array<string, array{Closure, string}>
     */
    public static function correosMalConfigurados(): array
    {
        return [
            'sin host' => [
                static function (array &$correo): void {
                    unset($correo['host']);
                },
                "Falta la clave 'host' en la configuración de correo.",
            ],
            'seguridad desconocida' => [
                static function (array &$correo): void {
                    $correo['seguridad'] = 'tls13';
                },
                "La clave 'seguridad' de la configuración de correo no es válida.",
            ],
            'sin destinatarios' => [
                static function (array &$correo): void {
                    $correo['destinatarios'] = [];
                },
                "La clave 'destinatarios' de la configuración de correo no puede estar vacía.",
            ],
        ];
    }

    #[DataProvider('correosMalConfigurados')]
    public function testCorreoMalConfiguradoNoHacePerderLaSolicitud(Closure $romper, string $mensaje): void
    {
        $config = Soporte::config();
        $config['correo']['contrasena'] = self::TRAMPA;
        $romper($config['correo']);
        $cuerpo = json_encode(Soporte::payload(), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        $envio = Soporte::capturarLog(static function () use ($config, $cuerpo): Respuesta {
            $controlador = Arranque::crearControlador(
                $config,
                new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            );

            return $controlador->manejar(Soporte::servidorValido(), $cuerpo);
        });

        $this->assertSame(201, $envio['resultado']->estado, json_encode($envio['resultado']->cuerpo));
        $this->assertSame('PH-20261219-0001', $envio['resultado']->cuerpo['radicado']);
        $this->assertSame(1, Soporte::contar('solicitudes'));
        $this->assertSame(1, Soporte::contar('consentimientos'));
        $this->assertSame([], Soporte::correos());
        // La lista exacta también descarta que la contraseña llegue al log.
        $this->assertSame(
            ["solicitud: configuracion de correo invalida: {$mensaje}"],
            $envio['lineas'],
        );
    }

    public function testOtraExcepcionAlCrearElNotificadorSigueSubiendo(): void
    {
        $config = Soporte::config();
        $config['correo']['usuario'] = new stdClass();

        $this->expectException(Error::class);
        $this->expectExceptionMessage('Object of class stdClass could not be converted to string');
        Arranque::crearControlador($config, new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')));
    }

    public function testElLogDelAvisoFallidoLlevaSoloElRadicado(): void
    {
        $procesador = new ProcesadorSolicitud(
            Soporte::pdoSitio(),
            Soporte::config(),
            Soporte::vigentes(),
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorQueFalla(),
        );

        foreach (['PH-20261219-0001', 'PH-20261219-0002'] as $radicado) {
            $envio = Soporte::capturarLog(
                static fn (): Respuesta => $procesador->procesar(Soporte::payload(), '198.51.100.77', 'Agente'),
            );
            $this->assertSame($radicado, $envio['resultado']->cuerpo['radicado']);
            $this->assertSame(["solicitud: fallo el aviso de la solicitud {$radicado}"], $envio['lineas']);
        }
    }
}
