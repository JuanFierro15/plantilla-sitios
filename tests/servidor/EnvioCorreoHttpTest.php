<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use DateTimeImmutable;
use Pharos\Formulario\Arranque;
use Pharos\Formulario\ControladorSolicitud;
use Pharos\Formulario\NotificadorCorreo;
use PHPUnit\Framework\TestCase;

final class EnvioCorreoHttpTest extends TestCase
{
    protected function setUp(): void
    {
        Soporte::limpiarBase();
        Soporte::limpiarCorreos();
    }

    public function testEnvioHttpValidoDejaUnCorreoConAsuntoYCuerpoExactos(): void
    {
        $respuesta = Soporte::peticion('POST', Soporte::payload(), [
            'User-Agent: Agente Prueba/1.0',
            'X-Forwarded-For: 203.0.113.99',
        ]);
        $this->assertSame(201, $respuesta['status'], $respuesta['cuerpo']);
        $radicado = (string) $respuesta['json']['radicado'];

        $correos = Soporte::correos();
        $this->assertCount(1, $correos);
        $this->assertSame("Solicitud {$radicado}: Ágora", $correos[0]['Subject']);
        $correo = Soporte::correo((string) $correos[0]['ID']);
        $this->assertSame('', $correo['HTML']);
        $this->assertTrue(mb_check_encoding((string) $correo['Text'], 'UTF-8'));

        $fecha = new DateTimeImmutable((string) $respuesta['json']['fecha']);
        $esperadas = [
            "Radicado: {$radicado}",
            'Fecha: ' . $fecha->format('d/m/Y H:i') . ' (hora de Colombia)',
            'Tipo: Cotización',
            'Servicio: Ágora',
            'Nombre: Ana Pérez',
            'Teléfono: 3000000000',
            'WhatsApp: https://wa.me/573000000000',
            'Mensaje:',
            'Quiero una página para mi tienda.',
        ];
        $lineas = preg_split('/\r\n|\n|\r/', rtrim((string) $correo['Text'], "\r\n"));
        $this->assertIsArray($lineas);
        $this->assertSame($esperadas, array_values($lineas));

        $config = Soporte::config();
        $this->assertSame(
            array_values((array) $config['correo']['destinatarios']),
            array_map(static fn (array $to): string => (string) $to['Address'], (array) $correo['To']),
        );

        $texto = (string) $correo['Text'];
        foreach (['127.0.0.1', '203.0.113.99', 'Agente Prueba/1.0', 'https://pharos.example/#contacto'] as $prohibido) {
            $this->assertStringNotContainsString($prohibido, $texto);
        }
    }

    public function testFalloDeCorreoSigueRespondiendo201YDejaLogSinDatosPersonales(): void
    {
        $config = Soporte::config();
        $config['correo']['host'] = '127.0.0.1';
        $config['correo']['puerto'] = 1;
        $config['correo']['seguridad'] = 'ninguna';
        $config['correo']['segundos_espera'] = 1;
        $controlador = new ControladorSolicitud(
            $config,
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorCorreo((array) $config['correo']),
        );
        $payload = Soporte::payload();
        $payload['nombre'] = 'NombreSecreto';
        $payload['telefono'] = '3000000000';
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
        $inicio = microtime(true);
        try {
            $respuesta = $controlador->manejar(
                $servidor,
                json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
            );
        } finally {
            $duracion = microtime(true) - $inicio;
            ini_set('error_log', $anterior === false ? '' : $anterior);
        }
        $this->assertLessThan(1 + 5, $duracion);
        $this->assertSame(201, $respuesta->estado, json_encode($respuesta->cuerpo));
        $radicado = (string) $respuesta->cuerpo['radicado'];
        $this->assertMatchesRegularExpression('/^PH-20261219-[0-9]{4}$/', $radicado);

        $pdo = Soporte::pdoAdmin();
        $consulta = $pdo->prepare('SELECT COUNT(*) FROM solicitudes WHERE radicado = ?');
        $consulta->execute([$radicado]);
        $this->assertSame(1, (int) $consulta->fetchColumn());
        $consulta = $pdo->prepare('SELECT COUNT(*) FROM consentimientos WHERE radicado = ?');
        $consulta->execute([$radicado]);
        $this->assertSame(1, (int) $consulta->fetchColumn());
        $this->assertSame([], Soporte::correos());

        $this->assertFileExists($rutaLog);
        $log = (string) file_get_contents($rutaLog);
        unlink($rutaLog);
        $this->assertNotSame('', trim($log));
        foreach (['NombreSecreto', '3000000000', 'MensajeSecretoLargo', '198.51.100.77', 'Agente Secreto'] as $dato) {
            $this->assertStringNotContainsString($dato, $log);
        }
    }

    public function testSinClaveCorreoElArranqueUsaNotificadorNulo(): void
    {
        $config = Soporte::config();
        unset($config['correo']);
        $controlador = Arranque::crearControlador(
            $config,
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
        );
        $servidor = [
            'REQUEST_METHOD' => 'POST',
            'CONTENT_TYPE' => 'application/json',
            'REMOTE_ADDR' => '127.0.0.1',
            'HTTP_USER_AGENT' => 'Agente',
        ];
        $respuesta = $controlador->manejar(
            $servidor,
            json_encode(Soporte::payload(), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
        );
        $this->assertSame(201, $respuesta->estado, json_encode($respuesta->cuerpo));
        $this->assertSame('PH-20261219-0001', $respuesta->cuerpo['radicado']);
        $this->assertSame([], Soporte::correos());
        $this->assertSame(
            1,
            (int) Soporte::pdoAdmin()->query('SELECT COUNT(*) FROM solicitudes')->fetchColumn(),
        );
    }
}
