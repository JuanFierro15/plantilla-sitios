<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Pharos\Formulario\ControladorSolicitud;
use Pharos\Formulario\NotificadorNulo;
use Pharos\Formulario\Respuesta;
use PHPUnit\Framework\TestCase;

final class TextosYConfiguracionTest extends TestCase
{
    protected function setUp(): void
    {
        Soporte::limpiarBase();
    }

    public function testMensajeDePublicidadSinCanalEnSusDosCasos(): void
    {
        $esperado = 'Indica si quieres recibir novedades y promociones.';

        $sinCasillas = Soporte::payload();
        unset($sinCasillas['casillas']);
        $respuesta = Soporte::peticion('POST', $sinCasillas);
        $this->assertSame(422, $respuesta['status']);
        $this->assertSame($esperado, $respuesta['json']['campos']['casillas.publicidad'] ?? null);

        foreach (['true', 1, 0, '0', '', null, ['x']] as $valor) {
            $payload = Soporte::payload();
            $payload['casillas']['publicidad'] = $valor;
            $respuesta = Soporte::peticion('POST', $payload);
            $etiqueta = json_encode($valor);
            $this->assertSame(422, $respuesta['status'], $etiqueta);
            $this->assertSame(
                $esperado,
                $respuesta['json']['campos']['casillas.publicidad'] ?? null,
                $etiqueta,
            );
        }

        $sinPublicidad = Soporte::payload();
        unset($sinPublicidad['casillas']['publicidad']);
        $respuesta = Soporte::peticion('POST', $sinPublicidad);
        $this->assertSame(422, $respuesta['status']);
        $this->assertSame($esperado, $respuesta['json']['campos']['casillas.publicidad'] ?? null);
        $this->assertSame(0, Soporte::contar('solicitudes'));
        $this->assertSame(0, Soporte::contar('consentimientos'));
        $this->assertSame(0, Soporte::contar('limite_envios'));
    }

    public function testConfiguracionDeEjemploTraeElPrefijoConSuComentario(): void
    {
        $ruta = dirname(__DIR__, 2) . '/servidor/privado/config.ejemplo.php';
        $this->assertFileExists($ruta);
        $contenido = (string) file_get_contents($ruta);
        $this->assertStringContainsString('prefijo_radicado', $contenido);
        $sinMarcas = (string) preg_replace('/\s*\/\/\s*/', ' ', $contenido);
        $plano = (string) preg_replace('/\s+/', ' ', $sinMarcas);
        $this->assertStringContainsString(
            '2 a 4 letras mayúsculas sin tilde; identifica las solicitudes de este sitio; '
            . 'no se cambia después de publicar, porque los radicados anteriores dejarían de reconocerse.',
            $plano,
        );
        $config = require $ruta;
        $this->assertIsArray($config);
        $this->assertSame('SW', $config['prefijo_radicado'] ?? null);
    }

    public function testConfiguracionDeEjemploSoloRechazaLaSalDeEjemplo(): void
    {
        $ejemplo = require dirname(__DIR__, 2) . '/servidor/privado/config.ejemplo.php';
        $this->assertIsArray($ejemplo);
        $pruebas = Soporte::config();
        $ejemplo['base_datos'] = $pruebas['base_datos'];
        $ejemplo['base_datos_admin'] = $pruebas['base_datos_admin'];
        $ejemplo['vigentes'] = $pruebas['vigentes'];
        $payload = Soporte::payload();
        $payload['pagina'] = 'https://cliente.example/';
        $cuerpo = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $controlador = new ControladorSolicitud(
            $ejemplo,
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorNulo(),
        );

        $rechazo = Soporte::capturarLog(
            static fn (): Respuesta => $controlador->manejar(Soporte::servidorValido(), $cuerpo),
        );
        $this->assertSame(500, $rechazo['resultado']->estado);
        $this->assertSame(['error' => 'interno'], $rechazo['resultado']->cuerpo);
        $this->assertSame(
            ["solicitud: configuracion invalida: La clave 'sal_ip' de la configuración no es válida."],
            $rechazo['lineas'],
        );
        $this->assertSame(0, Soporte::contar('solicitudes'));

        $ejemplo['sal_ip'] = str_repeat('s', 16);
        $controlador = new ControladorSolicitud(
            $ejemplo,
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorNulo(),
        );
        $aceptado = Soporte::capturarLog(
            static fn (): Respuesta => $controlador->manejar(Soporte::servidorValido(), $cuerpo),
        );
        $this->assertSame(201, $aceptado['resultado']->estado, json_encode($aceptado['resultado']->cuerpo));
        $this->assertSame([], $aceptado['lineas']);
        $this->assertSame('SW-20261219-0001', $aceptado['resultado']->cuerpo['radicado']);
        $this->assertSame(1, Soporte::contar('solicitudes'));
    }
}
