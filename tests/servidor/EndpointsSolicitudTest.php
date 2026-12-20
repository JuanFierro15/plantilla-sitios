<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Pharos\Formulario\ControladorSolicitud;
use Pharos\Formulario\NotificadorNulo;
use PHPUnit\Framework\TestCase;

final class EndpointsSolicitudTest extends TestCase
{
    private const MSG_TERMINOS = 'Marca la casilla de Términos y condiciones para continuar.';
    private const MSG_DATOS = 'Marca la casilla de tratamiento de datos para continuar.';
    private const MSG_RECARGA = 'Recarga la página: el documento cambió.';
    private const METODO = 'formulario web, casillas sin marcar por defecto';

    protected function setUp(): void
    {
        Soporte::limpiarBase();
    }

    /**
     * @param array{status: int, cabeceras: array<string, string>, cuerpo: string, json: mixed} $respuesta
     */
    private function afirmarCabecerasJson(array $respuesta): void
    {
        $this->assertSame('application/json; charset=utf-8', $respuesta['cabeceras']['content-type'] ?? null);
        $this->assertSame('no-store', $respuesta['cabeceras']['cache-control'] ?? null);
    }

    private function contar(string $tabla): int
    {
        return (int) Soporte::pdoAdmin()->query("SELECT COUNT(*) FROM {$tabla}")->fetchColumn();
    }

    public function testEnvioValidoGuardaSolicitudYConsentimientoConIpReal(): void
    {
        $payload = Soporte::payload();
        $respuesta = Soporte::peticion('POST', $payload, [
            'User-Agent: Agente Prueba/1.0',
            'X-Forwarded-For: 203.0.113.99',
        ]);
        $this->afirmarCabecerasJson($respuesta);
        $this->assertSame(201, $respuesta['status'], $respuesta['cuerpo']);
        $this->assertMatchesRegularExpression('/^PH-[0-9]{8}-0001$/', $respuesta['json']['radicado']);
        $this->assertMatchesRegularExpression(
            '/^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}-05:00$/',
            $respuesta['json']['fecha'],
        );
        $radicado = $respuesta['json']['radicado'];

        $pdo = Soporte::pdoAdmin();
        $solicitud = $pdo->query("SELECT * FROM solicitudes WHERE radicado = '{$radicado}'")->fetch();
        $this->assertIsArray($solicitud);
        $this->assertSame('cotizacion', $solicitud['tipo']);
        $this->assertSame('agora', $solicitud['servicio']);
        $this->assertSame('Ana Pérez', $solicitud['nombre']);
        $this->assertSame('3107740572', $solicitud['telefono']);
        $this->assertSame('Quiero una página para mi tienda.', $solicitud['mensaje']);
        $this->assertSame('nueva', $solicitud['estado']);
        $this->assertNull($solicitud['suprimida_utc']);

        $vigentes = Soporte::vigentes();
        $consentimiento = $pdo->query("SELECT * FROM consentimientos WHERE radicado = '{$radicado}'")->fetch();
        $this->assertIsArray($consentimiento);
        $this->assertSame('127.0.0.1', $consentimiento['ip']);
        $this->assertNotSame('203.0.113.99', $consentimiento['ip']);
        $this->assertSame('Agente Prueba/1.0', $consentimiento['user_agent']);
        $this->assertSame($payload['pagina'], $consentimiento['pagina_url']);
        $this->assertSame($vigentes['documentos']['terminos']['version'], (int) $consentimiento['terminos_version']);
        $this->assertSame($vigentes['documentos']['terminos']['huella'], $consentimiento['terminos_huella']);
        $this->assertSame($vigentes['casillas']['terminos'], $consentimiento['terminos_texto']);
        $this->assertSame($vigentes['documentos']['datos-personales']['version'], (int) $consentimiento['datos_version']);
        $this->assertSame($vigentes['documentos']['datos-personales']['huella'], $consentimiento['datos_huella']);
        $this->assertSame($vigentes['casillas']['datos'], $consentimiento['datos_texto']);
        $this->assertSame(1, (int) $consentimiento['obligatorias_marcadas']);
        $this->assertSame(0, (int) $consentimiento['publicidad']);
        $this->assertSame($vigentes['casillas']['publicidad'], $consentimiento['publicidad_texto']);
        $this->assertSame(self::METODO, $consentimiento['metodo']);
        $this->assertSame(1, $this->contar('solicitudes'));
        $this->assertSame(1, $this->contar('consentimientos'));
    }

    public function testConsentimientoNoTomaHuellaDelCuerpoYRecortaUserAgent(): void
    {
        $payload = Soporte::payload();
        $payload['documentos']['terminos_huella'] = str_repeat('f', 64);
        $respuesta = Soporte::peticion('POST', $payload, [
            'User-Agent: ' . str_repeat('u', 510),
        ]);
        $this->assertSame(422, $respuesta['status']);
        $this->assertSame('Campo no permitido', $respuesta['json']['campos']['documentos.terminos_huella'] ?? null);

        $payload = Soporte::payload();
        $respuesta = Soporte::peticion('POST', $payload, [
            'User-Agent: ' . str_repeat('u', 510),
        ]);
        $this->assertSame(201, $respuesta['status'], $respuesta['cuerpo']);
        $radicado = $respuesta['json']['radicado'];
        $consentimiento = Soporte::pdoAdmin()
            ->query("SELECT user_agent, terminos_huella FROM consentimientos WHERE radicado = '{$radicado}'")
            ->fetch();
        $this->assertIsArray($consentimiento);
        $this->assertSame(str_repeat('u', 500), $consentimiento['user_agent']);
        $this->assertSame(Soporte::vigentes()['documentos']['terminos']['huella'], $consentimiento['terminos_huella']);
    }

    public function testPublicidadTrueGuarda1YFalseGuarda0(): void
    {
        $falso = Soporte::payload();
        $falso['casillas']['publicidad'] = false;
        $r1 = Soporte::peticion('POST', $falso);
        $this->assertSame(201, $r1['status'], $r1['cuerpo']);

        $verdadero = Soporte::payload();
        $verdadero['casillas']['publicidad'] = true;
        $r2 = Soporte::peticion('POST', $verdadero);
        $this->assertSame(201, $r2['status'], $r2['cuerpo']);

        $filas = Soporte::pdoAdmin()
            ->query('SELECT radicado, publicidad FROM consentimientos ORDER BY id')
            ->fetchAll();
        $this->assertCount(2, $filas);
        $this->assertSame(0, (int) $filas[0]['publicidad']);
        $this->assertSame(1, (int) $filas[1]['publicidad']);
        $this->assertSame($r1['json']['radicado'], $filas[0]['radicado']);
        $this->assertSame($r2['json']['radicado'], $filas[1]['radicado']);
    }

    public function testCasillasObligatoriasFaltantes(): void
    {
        $sinTerminos = Soporte::payload();
        unset($sinTerminos['casillas']['terminos']);
        $r1 = Soporte::peticion('POST', $sinTerminos);
        $this->assertSame(422, $r1['status']);
        $this->assertSame(self::MSG_TERMINOS, $r1['json']['campos']['casillas.terminos'] ?? null);
        $this->assertArrayNotHasKey('casillas.datos', $r1['json']['campos']);

        $sinDatos = Soporte::payload();
        unset($sinDatos['casillas']['datos']);
        $r2 = Soporte::peticion('POST', $sinDatos);
        $this->assertSame(422, $r2['status']);
        $this->assertSame(self::MSG_DATOS, $r2['json']['campos']['casillas.datos'] ?? null);
        $this->assertArrayNotHasKey('casillas.terminos', $r2['json']['campos']);

        $sinNinguna = Soporte::payload();
        unset($sinNinguna['casillas']['terminos'], $sinNinguna['casillas']['datos']);
        $r3 = Soporte::peticion('POST', $sinNinguna);
        $this->assertSame(422, $r3['status']);
        $this->assertSame(self::MSG_TERMINOS, $r3['json']['campos']['casillas.terminos'] ?? null);
        $this->assertSame(self::MSG_DATOS, $r3['json']['campos']['casillas.datos'] ?? null);

        $sinCasillas = Soporte::payload();
        unset($sinCasillas['casillas']);
        $r4 = Soporte::peticion('POST', $sinCasillas);
        $this->assertSame(422, $r4['status']);
        $this->assertSame(self::MSG_TERMINOS, $r4['json']['campos']['casillas.terminos'] ?? null);
        $this->assertSame(self::MSG_DATOS, $r4['json']['campos']['casillas.datos'] ?? null);

        $this->assertSame(0, $this->contar('solicitudes'));
        $this->assertSame(0, $this->contar('consentimientos'));
        $this->assertSame(0, $this->contar('limite_envios'));
    }

    public function testValoresNoBooleanosEnCasillasObligatoriasFallan(): void
    {
        $valores = [false, 'true', 'false', 1, '0', '', null];
        foreach (['terminos' => self::MSG_TERMINOS, 'datos' => self::MSG_DATOS] as $casilla => $mensaje) {
            foreach ($valores as $valor) {
                $payload = Soporte::payload();
                $payload['casillas'][$casilla] = $valor;
                $respuesta = Soporte::peticion('POST', $payload);
                $this->assertSame(
                    422,
                    $respuesta['status'],
                    "casillas.{$casilla} = " . json_encode($valor),
                );
                $this->assertSame($mensaje, $respuesta['json']['campos']["casillas.{$casilla}"] ?? null);
            }
        }
        $this->assertSame(0, $this->contar('solicitudes'));
        $this->assertSame(0, $this->contar('consentimientos'));
        $this->assertSame(0, $this->contar('limite_envios'));
    }

    public function testPublicidadDebeSerBooleano(): void
    {
        foreach (['true', 'false', 1, 0, '0', '', null] as $valor) {
            $payload = Soporte::payload();
            $payload['casillas']['publicidad'] = $valor;
            $respuesta = Soporte::peticion('POST', $payload);
            $this->assertSame(422, $respuesta['status'], 'publicidad = ' . json_encode($valor));
            $this->assertArrayHasKey('casillas.publicidad', $respuesta['json']['campos'] ?? []);
        }
        $sinPublicidad = Soporte::payload();
        unset($sinPublicidad['casillas']['publicidad']);
        $respuesta = Soporte::peticion('POST', $sinPublicidad);
        $this->assertSame(422, $respuesta['status']);
        $this->assertArrayHasKey('casillas.publicidad', $respuesta['json']['campos'] ?? []);
        $this->assertSame(0, $this->contar('limite_envios'));
    }

    public function testClavesNoPermitidasEnTodosLosNiveles(): void
    {
        $payload = Soporte::payload();
        $payload['extra'] = 'x';
        $payload['casillas']['extra'] = 'x';
        $payload['documentos']['extra'] = 'x';
        $payload['textos']['extra'] = 'x';
        $respuesta = Soporte::peticion('POST', $payload);
        $this->assertSame(422, $respuesta['status']);
        foreach (['extra', 'casillas.extra', 'documentos.extra', 'textos.extra'] as $ruta) {
            $this->assertSame('Campo no permitido', $respuesta['json']['campos'][$ruta] ?? null, $ruta);
        }
        $this->assertSame(0, $this->contar('solicitudes'));
    }

    public function testDosFallasDevuelvenLasDosRutasALaVez(): void
    {
        $payload = Soporte::payload();
        $payload['nombre'] = 'A';
        unset($payload['casillas']['datos']);
        unset($payload['textos']['publicidad']);
        $respuesta = Soporte::peticion('POST', $payload);
        $this->assertSame(422, $respuesta['status']);
        $campos = $respuesta['json']['campos'] ?? [];
        $this->assertArrayHasKey('nombre', $campos);
        $this->assertSame(self::MSG_DATOS, $campos['casillas.datos'] ?? null);
        $this->assertArrayHasKey('textos.publicidad', $campos);
    }

    public function testLimitesDeNombre(): void
    {
        $payload = Soporte::payload();
        $payload['nombre'] = str_repeat('á', 120);
        $r1 = Soporte::peticion('POST', $payload);
        $this->assertSame(201, $r1['status'], $r1['cuerpo']);

        $payload['nombre'] = str_repeat('á', 121);
        $r2 = Soporte::peticion('POST', $payload);
        $this->assertSame(422, $r2['status']);
        $this->assertArrayHasKey('nombre', $r2['json']['campos'] ?? []);

        $payload['nombre'] = 'Án';
        $r3 = Soporte::peticion('POST', $payload);
        $this->assertSame(201, $r3['status'], $r3['cuerpo']);

        $payload['nombre'] = 'A';
        $r4 = Soporte::peticion('POST', $payload);
        $this->assertSame(422, $r4['status']);
        $this->assertArrayHasKey('nombre', $r4['json']['campos'] ?? []);

        $payload['nombre'] = "Ana\x07";
        $r5 = Soporte::peticion('POST', $payload);
        $this->assertSame(422, $r5['status']);
        $this->assertArrayHasKey('nombre', $r5['json']['campos'] ?? []);

        $this->assertSame(2, $this->contar('solicitudes'));
    }

    public function testLimitesDeMensajeYServiciosQueLoExigen(): void
    {
        $payload = Soporte::payload();
        $payload['mensaje'] = str_repeat('m', 2000);
        $r1 = Soporte::peticion('POST', $payload);
        $this->assertSame(201, $r1['status'], $r1['cuerpo']);

        $payload['mensaje'] = str_repeat('m', 2001);
        $r2 = Soporte::peticion('POST', $payload);
        $this->assertSame(422, $r2['status']);
        $this->assertArrayHasKey('mensaje', $r2['json']['campos'] ?? []);

        foreach (['pqr', 'datos-personales'] as $servicio) {
            $payload['servicio'] = $servicio;
            $payload['mensaje'] = '';
            $vacio = Soporte::peticion('POST', $payload);
            $this->assertSame(422, $vacio['status'], $servicio);
            $this->assertArrayHasKey('mensaje', $vacio['json']['campos'] ?? []);

            $payload['mensaje'] = '123456789';
            $corto = Soporte::peticion('POST', $payload);
            $this->assertSame(422, $corto['status'], $servicio);
            $this->assertArrayHasKey('mensaje', $corto['json']['campos'] ?? []);

            $payload['mensaje'] = '1234567890';
            $justo = Soporte::peticion('POST', $payload);
            $this->assertSame(201, $justo['status'], $justo['cuerpo']);
            $radicado = $justo['json']['radicado'];
            $tipo = Soporte::pdoAdmin()
                ->query("SELECT tipo FROM solicitudes WHERE radicado = '{$radicado}'")
                ->fetchColumn();
            $this->assertSame($servicio, $tipo);
        }
        $this->assertSame(3, $this->contar('solicitudes'));
    }

    public function testMensajeOpcionalVacioOAusenteSeGuardaNull(): void
    {
        $payload = Soporte::payload();
        unset($payload['mensaje']);
        $r1 = Soporte::peticion('POST', $payload);
        $this->assertSame(201, $r1['status'], $r1['cuerpo']);

        $payload['mensaje'] = '   ';
        $r2 = Soporte::peticion('POST', $payload);
        $this->assertSame(201, $r2['status'], $r2['cuerpo']);

        $valores = Soporte::pdoAdmin()->query('SELECT mensaje FROM solicitudes ORDER BY id')->fetchAll();
        $this->assertSame([['mensaje' => null], ['mensaje' => null]], $valores);
    }

    public function testTelefonoSeNormalizaYValidaLimites(): void
    {
        $payload = Soporte::payload();
        $payload['telefono'] = '310 774 0572';
        $r1 = Soporte::peticion('POST', $payload);
        $this->assertSame(201, $r1['status'], $r1['cuerpo']);

        $payload['telefono'] = '+57 (310) 774-0572';
        $r2 = Soporte::peticion('POST', $payload);
        $this->assertSame(201, $r2['status'], $r2['cuerpo']);

        $guardados = Soporte::pdoAdmin()
            ->query('SELECT telefono FROM solicitudes ORDER BY id')
            ->fetchAll(\PDO::FETCH_COLUMN);
        $this->assertSame(['3107740572', '+573107740572'], $guardados);

        foreach (['123456', '1234567890123456', '310ABC0572', '310+7740572', '310 774'] as $invalido) {
            $payload['telefono'] = $invalido;
            $respuesta = Soporte::peticion('POST', $payload);
            $this->assertSame(422, $respuesta['status'], $invalido);
            $this->assertArrayHasKey('telefono', $respuesta['json']['campos'] ?? [], $invalido);
        }
        $this->assertSame(2, $this->contar('solicitudes'));
    }

    public function testServicioInvalidoFallayDatosPersonalesUsaSuTipo(): void
    {
        $payload = Soporte::payload();
        $payload['servicio'] = 'inventado';
        $invalido = Soporte::peticion('POST', $payload);
        $this->assertSame(422, $invalido['status']);
        $this->assertArrayHasKey('servicio', $invalido['json']['campos'] ?? []);

        $payload = Soporte::payload();
        $payload['servicio'] = 'datos-personales';
        $payload['mensaje'] = 'Quiero ejercer mis derechos.';
        $valido = Soporte::peticion('POST', $payload);
        $this->assertSame(201, $valido['status'], $valido['cuerpo']);
        $radicado = $valido['json']['radicado'];
        $tipo = Soporte::pdoAdmin()
            ->query("SELECT tipo FROM solicitudes WHERE radicado = '{$radicado}'")
            ->fetchColumn();
        $this->assertSame('datos-personales', $tipo);
    }

    public function testTodosLosServiciosValidosYSusTipos(): void
    {
        $esperados = [
            'faro' => 'cotizacion',
            'agora' => 'cotizacion',
            'hermes' => 'cotizacion',
            'dedalo' => 'cotizacion',
            'atenea' => 'cotizacion',
            'argos' => 'cotizacion',
            'menu-qr' => 'cotizacion',
            'seccion-adicional' => 'cotizacion',
            'asesoria' => 'cotizacion',
            'pqr' => 'pqr',
            'datos-personales' => 'datos-personales',
        ];
        foreach ($esperados as $servicio => $tipoEsperado) {
            Soporte::limpiarBase();
            $payload = Soporte::payload();
            $payload['servicio'] = $servicio;
            $payload['mensaje'] = 'Mensaje suficientemente largo.';
            $respuesta = Soporte::peticion('POST', $payload);
            $this->assertSame(201, $respuesta['status'], "{$servicio}: {$respuesta['cuerpo']}");
            $radicado = $respuesta['json']['radicado'];
            $tipo = Soporte::pdoAdmin()
                ->query("SELECT tipo FROM solicitudes WHERE radicado = '{$radicado}'")
                ->fetchColumn();
            $this->assertSame($tipoEsperado, $tipo, $servicio);
        }
    }

    public function testDocumentosYTextosDebenCoincidirConVigentes(): void
    {
        $payload = Soporte::payload();
        $payload['documentos']['terminos'] = 2;
        $r1 = Soporte::peticion('POST', $payload);
        $this->assertSame(422, $r1['status']);
        $this->assertSame(self::MSG_RECARGA, $r1['json']['campos']['documentos.terminos'] ?? null);

        $payload = Soporte::payload();
        $payload['documentos']['datos-personales'] = 2;
        $r2 = Soporte::peticion('POST', $payload);
        $this->assertSame(422, $r2['status']);
        $this->assertSame(self::MSG_RECARGA, $r2['json']['campos']['documentos.datos-personales'] ?? null);

        $sinDocumentos = Soporte::payload();
        unset($sinDocumentos['documentos']);
        $rSinDocs = Soporte::peticion('POST', $sinDocumentos);
        $this->assertSame(422, $rSinDocs['status']);
        $this->assertArrayHasKey('documentos.terminos', $rSinDocs['json']['campos'] ?? []);
        $this->assertArrayHasKey('documentos.datos-personales', $rSinDocs['json']['campos'] ?? []);

        $sinTextos = Soporte::payload();
        unset($sinTextos['textos']);
        $rSinTextos = Soporte::peticion('POST', $sinTextos);
        $this->assertSame(422, $rSinTextos['status']);
        foreach (['terminos', 'datos', 'publicidad'] as $claveTexto) {
            $this->assertArrayHasKey("textos.{$claveTexto}", $rSinTextos['json']['campos'] ?? []);
        }

        $variantes = [
            'terminos' => Soporte::payload()['textos']['terminos'] . ' x',
            'datos' => ' ' . Soporte::payload()['textos']['datos'],
            'publicidad' => Soporte::payload()['textos']['publicidad'] . ' ',
        ];
        foreach ($variantes as $clave => $texto) {
            $payload = Soporte::payload();
            $payload['textos'][$clave] = $texto;
            $respuesta = Soporte::peticion('POST', $payload);
            $this->assertSame(422, $respuesta['status'], $clave);
            $this->assertSame(
                self::MSG_RECARGA,
                $respuesta['json']['campos']["textos.{$clave}"] ?? null,
                $clave,
            );
        }
        $this->assertSame(0, $this->contar('solicitudes'));
    }

    public function testPaginaAceptaSoloOrigenConfiguradoConBarra(): void
    {
        $payload = Soporte::payload();
        $payload['pagina'] = 'https://pharos.example/';
        $r1 = Soporte::peticion('POST', $payload);
        $this->assertSame(201, $r1['status'], $r1['cuerpo']);

        $payload['pagina'] = str_pad('https://pharos.example/', 500, 'a');
        $this->assertSame(500, strlen($payload['pagina']));
        $r2 = Soporte::peticion('POST', $payload);
        $this->assertSame(201, $r2['status'], $r2['cuerpo']);

        $invalidas = [
            'https://pharos.example.evil.co/',
            'https://pharos.example@evil.co/',
            'http://pharos.example/',
            'pharos.example/',
            'https://pharos.example',
            str_pad('https://pharos.example/', 501, 'a'),
        ];
        foreach ($invalidas as $pagina) {
            $payload = Soporte::payload();
            $payload['pagina'] = $pagina;
            $respuesta = Soporte::peticion('POST', $payload);
            $this->assertSame(422, $respuesta['status'], $pagina);
            $this->assertArrayHasKey('pagina', $respuesta['json']['campos'] ?? [], $pagina);
        }
        $this->assertSame(2, $this->contar('solicitudes'));
    }

    public function testRespuestasFueraDeLaValidacion(): void
    {
        $get = Soporte::peticion('GET');
        $this->assertSame(405, $get['status']);
        $this->assertSame('POST', $get['cabeceras']['allow'] ?? null);
        $this->afirmarCabecerasJson($get);

        $origen = Soporte::peticion('POST', Soporte::payload(), ['Origin: https://evil.co']);
        $this->assertSame(403, $origen['status']);
        $this->assertSame(['error' => 'origen'], $origen['json']);
        $this->afirmarCabecerasJson($origen);

        $tipo = Soporte::peticion('POST', Soporte::payload(), ['Content-Type: text/plain']);
        $this->assertSame(415, $tipo['status']);
        $this->afirmarCabecerasJson($tipo);

        $origenPermitido = Soporte::peticion(
            'POST',
            Soporte::payload(),
            ['Origin: https://pharos.example'],
        );
        $this->assertSame(201, $origenPermitido['status'], $origenPermitido['cuerpo']);
        $this->afirmarCabecerasJson($origenPermitido);

        $tipoMayusculas = Soporte::peticion(
            'POST',
            Soporte::payload(),
            ['Content-Type: application/json; charset=UTF-8'],
        );
        $this->assertSame(201, $tipoMayusculas['status'], $tipoMayusculas['cuerpo']);
        $this->afirmarCabecerasJson($tipoMayusculas);

        $json = json_encode(Soporte::payload(), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        $justo = $json . str_repeat(' ', 16384 - strlen($json));
        $this->assertSame(16384, strlen($justo));
        $limiteJusto = Soporte::peticion('POST', $justo);
        $this->assertSame(201, $limiteJusto['status'], $limiteJusto['cuerpo']);

        $grande = $json . str_repeat(' ', 16385 - strlen($json));
        $this->assertSame(16385, strlen($grande));
        $demasiado = Soporte::peticion('POST', $grande);
        $this->assertSame(413, $demasiado['status']);
        $this->afirmarCabecerasJson($demasiado);

        foreach (['[]', '"hola"', '{roto', ''] as $cuerpo) {
            $mal = Soporte::peticion('POST', $cuerpo);
            $this->assertSame(400, $mal['status'], $cuerpo);
            $this->assertSame(['error' => 'json'], $mal['json'], $cuerpo);
            $this->afirmarCabecerasJson($mal);
        }
    }

    public function testRadicadosSecuencialesYSimultaneos(): void
    {
        $r1 = Soporte::peticion('POST', Soporte::payload());
        $r2 = Soporte::peticion('POST', Soporte::payload());
        $this->assertSame(201, $r1['status'], $r1['cuerpo']);
        $this->assertSame(201, $r2['status'], $r2['cuerpo']);
        $this->assertNotSame($r1['json']['radicado'], $r2['json']['radicado']);
        $this->assertMatchesRegularExpression('/-0001$/', $r1['json']['radicado']);
        $this->assertMatchesRegularExpression('/-0002$/', $r2['json']['radicado']);

        Soporte::limpiarBase();
        $cuerpos = array_fill(0, 5, Soporte::payload());
        $respuestas = Soporte::peticionesSimultaneas($cuerpos);
        $radicados = [];
        foreach ($respuestas as $respuesta) {
            $this->assertSame(201, $respuesta['status'], $respuesta['cuerpo']);
            $this->afirmarCabecerasJson($respuesta);
            $radicados[] = $respuesta['json']['radicado'];
        }
        $this->assertCount(5, array_unique($radicados));
        $prefijos = array_map(static fn (string $r): string => substr($r, 0, 12), $radicados);
        $this->assertCount(1, array_unique($prefijos));
        $consecutivos = array_map(static fn (string $r): string => substr($r, -4), $radicados);
        sort($consecutivos);
        $this->assertSame(['0001', '0002', '0003', '0004', '0005'], $consecutivos);
        $this->assertSame(5, $this->contar('solicitudes'));
        $this->assertSame(5, $this->contar('consentimientos'));
    }

    public function testLimiteHttpElSextoEnvioRecibe429ConRetryAfter(): void
    {
        for ($i = 1; $i <= 5; $i += 1) {
            $respuesta = Soporte::peticion('POST', Soporte::payload());
            $this->assertSame(201, $respuesta['status'], "Envío {$i}: " . $respuesta['cuerpo']);
        }
        $sexto = Soporte::peticion('POST', Soporte::payload());
        $this->assertSame(429, $sexto['status']);
        $this->assertSame(['error' => 'limite'], $sexto['json']);
        $this->afirmarCabecerasJson($sexto);
        $this->assertMatchesRegularExpression('/^[1-9][0-9]*$/', $sexto['cabeceras']['retry-after'] ?? '');
        $this->assertSame(5, $this->contar('solicitudes'));
        $this->assertSame(5, $this->contar('consentimientos'));
        $this->assertSame(5, $this->contar('limite_envios'));
    }

    public function testCampoTrampaPorHttpNoGuardaSolicitudNiConsentimientoPeroCuenta(): void
    {
        $payload = Soporte::payload();
        $payload['sitio_web'] = 'http://spam.example';
        $respuesta = Soporte::peticion('POST', $payload);
        $this->assertSame(422, $respuesta['status']);
        $this->assertSame('{"error":"rechazado"}', $respuesta['cuerpo']);
        $this->assertSame(0, $this->contar('solicitudes'));
        $this->assertSame(0, $this->contar('consentimientos'));
        $this->assertSame(1, $this->contar('limite_envios'));
    }

    public function testErrorDeBaseResponde500SinDetallesYLogSinDatosPersonales(): void
    {
        $config = Soporte::config();
        $config['base_datos']['contrasena'] = 'clave-equivocada';
        $controlador = new ControladorSolicitud(
            $config,
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorNulo(),
        );
        $payload = Soporte::payload();
        $payload['nombre'] = 'NombreSecreto';
        $payload['telefono'] = '3107740572';
        $payload['mensaje'] = 'MensajeSecretoLargo';
        $servidor = [
            'REQUEST_METHOD' => 'POST',
            'CONTENT_TYPE' => 'application/json',
            'REMOTE_ADDR' => '198.51.100.77',
            'HTTP_USER_AGENT' => 'Agente Secreto',
        ];
        $rutaLog = sys_get_temp_dir() . '/pharos-log-' . bin2hex(random_bytes(4)) . '.log';
        $anterior = ini_get('error_log');
        ini_set('error_log', $rutaLog);
        try {
            $respuesta = $controlador->manejar(
                $servidor,
                json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            );
        } finally {
            ini_set('error_log', $anterior === false ? '' : $anterior);
        }
        $this->assertSame(500, $respuesta->estado);
        $this->assertSame(['error' => 'interno'], $respuesta->cuerpo);
        $cuerpo = json_encode($respuesta->cuerpo);
        $this->assertIsString($cuerpo);
        $this->assertStringNotContainsString('SQLSTATE', $cuerpo);
        $this->assertStringNotContainsString('Access denied', $cuerpo);
        $this->assertFileExists($rutaLog);
        $log = (string) file_get_contents($rutaLog);
        unlink($rutaLog);
        $this->assertNotSame('', trim($log));
        foreach (['NombreSecreto', '3107740572', 'MensajeSecretoLargo', '198.51.100.77', 'Agente Secreto'] as $dato) {
            $this->assertStringNotContainsString($dato, $log);
        }
    }

    public function testDocumentosPresentesSinUnaClaveRespondenObligatorio(): void
    {
        foreach (['terminos' => 'datos-personales', 'datos-personales' => 'terminos'] as $ausente => $presente) {
            $payload = Soporte::payload();
            unset($payload['documentos'][$ausente]);
            $respuesta = Soporte::peticion('POST', $payload);
            $this->assertSame(422, $respuesta['status'], $ausente);
            $this->assertSame(
                'Este campo es obligatorio.',
                $respuesta['json']['campos']["documentos.{$ausente}"] ?? null,
                $ausente,
            );
            $this->assertArrayNotHasKey("documentos.{$presente}", $respuesta['json']['campos'] ?? [], $ausente);
        }
        $this->assertSame(0, $this->contar('solicitudes'));
    }

    public function testTextosPresentesSinUnaClaveRespondenObligatorio(): void
    {
        foreach (['terminos', 'datos', 'publicidad'] as $ausente) {
            $payload = Soporte::payload();
            unset($payload['textos'][$ausente]);
            $respuesta = Soporte::peticion('POST', $payload);
            $this->assertSame(422, $respuesta['status'], $ausente);
            $this->assertSame(
                'Este campo es obligatorio.',
                $respuesta['json']['campos']["textos.{$ausente}"] ?? null,
                $ausente,
            );
            foreach (array_diff(['terminos', 'datos', 'publicidad'], [$ausente]) as $otro) {
                $this->assertArrayNotHasKey("textos.{$otro}", $respuesta['json']['campos'] ?? [], $ausente);
            }
        }
        $this->assertSame(0, $this->contar('solicitudes'));
    }

    public function testCamposObligatoriosAusentesConMensajeExacto(): void
    {
        $esperados = [
            'nombre' => 'Escribe tu nombre.',
            'telefono' => 'Escribe tu teléfono.',
            'servicio' => 'Elige un servicio.',
            'pagina' => 'Este campo es obligatorio.',
        ];
        foreach ($esperados as $campo => $mensaje) {
            $payload = Soporte::payload();
            unset($payload[$campo]);
            $respuesta = Soporte::peticion('POST', $payload);
            $this->assertSame(422, $respuesta['status'], $campo);
            $this->assertSame($mensaje, $respuesta['json']['campos'][$campo] ?? null, $campo);
        }
        $this->assertSame(0, $this->contar('solicitudes'));
        $this->assertSame(0, $this->contar('consentimientos'));
        $this->assertSame(0, $this->contar('limite_envios'));
    }

    public function testCamposConValorQueNoEsCadenaResponden422ConSuRuta(): void
    {
        $valores = [5, true, ['x'], ['clave' => 'valor']];
        $esperados = [
            'nombre' => 'Escribe tu nombre como texto.',
            'telefono' => 'Escribe tu teléfono como texto.',
            'servicio' => 'Elige un servicio válido.',
            'mensaje' => 'Escribe tu mensaje como texto.',
            'pagina' => 'La dirección de la página no es válida.',
        ];
        foreach ($esperados as $campo => $mensaje) {
            foreach ($valores as $valor) {
                $payload = Soporte::payload();
                $payload[$campo] = $valor;
                $respuesta = Soporte::peticion('POST', $payload);
                $etiqueta = "{$campo} = " . json_encode($valor);
                $this->assertSame(422, $respuesta['status'], $etiqueta);
                $this->assertSame(
                    $mensaje,
                    $respuesta['json']['campos'][$campo] ?? null,
                    $etiqueta,
                );
            }
        }
        $this->assertSame(0, $this->contar('solicitudes'));
    }

    public function testMensajeRechazaCaracteresDeControlYPermiteSaltosYTabulaciones(): void
    {
        $invalidos = [];
        for ($codigo = 0x00; $codigo <= 0x08; $codigo += 1) {
            $invalidos[] = chr($codigo);
        }
        foreach ([0x0B, 0x0C, 0x1F, 0x7F] as $codigo) {
            $invalidos[] = chr($codigo);
        }
        for ($codigo = 0x0E; $codigo <= 0x1E; $codigo += 1) {
            $invalidos[] = chr($codigo);
        }
        foreach ($invalidos as $control) {
            $payload = Soporte::payload();
            $payload['mensaje'] = "Mensaje válido{$control}con control.";
            $respuesta = Soporte::peticion('POST', $payload);
            $codigo = '0x' . str_pad(strtoupper(dechex(ord($control))), 2, '0', STR_PAD_LEFT);
            $this->assertSame(422, $respuesta['status'], $codigo);
            $this->assertSame(
                'El mensaje tiene caracteres no permitidos.',
                $respuesta['json']['campos']['mensaje'] ?? null,
                $codigo,
            );
        }
        $this->assertSame(0, $this->contar('solicitudes'));

        foreach (["Linea uno\nLinea dos", "Linea uno\r\nLinea dos", "Linea uno\tcon tab"] as $permitido) {
            $payload = Soporte::payload();
            $payload['mensaje'] = $permitido;
            $respuesta = Soporte::peticion('POST', $payload);
            $this->assertSame(201, $respuesta['status'], json_encode($permitido));
        }
        $this->assertSame(3, $this->contar('solicitudes'));
    }
}
