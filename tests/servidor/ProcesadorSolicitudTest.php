<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Pharos\Formulario\Notificador;
use Pharos\Formulario\NotificadorNulo;
use Pharos\Formulario\ProcesadorSolicitud;
use Pharos\Formulario\Reloj;
use PHPUnit\Framework\TestCase;

final class ProcesadorSolicitudTest extends TestCase
{
    protected function setUp(): void
    {
        Soporte::limpiarBase();
    }

    /**
     * @param array<string, mixed>|null $config
     */
    private function crearProcesador(Reloj $reloj, Notificador $notificador, ?array $config = null): ProcesadorSolicitud
    {
        $configReal = $config ?? Soporte::config();

        return new ProcesadorSolicitud(
            Soporte::pdoSitio(),
            $configReal,
            Soporte::vigentes(),
            $reloj,
            $notificador,
        );
    }

    public function testRadicadoYFechaCambianDeDiaEnHoraDeColombia(): void
    {
        $reloj = new RelojFijo(RelojFijo::utc('2026-12-20 04:59:59'));
        $procesador = $this->crearProcesador($reloj, new NotificadorNulo());

        $primera = $procesador->procesar(Soporte::payload(), '10.0.0.1', 'Agente');
        $this->assertSame(201, $primera->estado);
        $this->assertSame('PH-20261219-0001', $primera->cuerpo['radicado']);
        $this->assertSame('2026-12-19T23:59:59-05:00', $primera->cuerpo['fecha']);

        $reloj->fijar(RelojFijo::utc('2026-12-20 05:00:00'));
        $segunda = $procesador->procesar(Soporte::payload(), '10.0.0.1', 'Agente');
        $this->assertSame(201, $segunda->estado);
        $this->assertSame('PH-20261220-0001', $segunda->cuerpo['radicado']);
        $this->assertSame('2026-12-20T00:00:00-05:00', $segunda->cuerpo['fecha']);

        $fechas = Soporte::pdoAdmin()
            ->query('SELECT radicado, creada_utc FROM solicitudes ORDER BY id')
            ->fetchAll();
        $this->assertSame(
            [
                ['radicado' => 'PH-20261219-0001', 'creada_utc' => '2026-12-20 04:59:59'],
                ['radicado' => 'PH-20261220-0001', 'creada_utc' => '2026-12-20 05:00:00'],
            ],
            $fechas,
        );
    }

    public function testLimitePorHoraConVentanaMovilExactaYOtraIp(): void
    {
        $reloj = new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00'));
        $procesador = $this->crearProcesador($reloj, new NotificadorNulo());

        for ($i = 1; $i <= 5; $i += 1) {
            $respuesta = $procesador->procesar(Soporte::payload(), '192.0.2.10', 'Agente');
            $this->assertSame(201, $respuesta->estado, "Envío {$i}");
        }

        $otraIp = $procesador->procesar(Soporte::payload(), '192.0.2.11', 'Agente');
        $this->assertSame(201, $otraIp->estado);

        $reloj->fijar(RelojFijo::utc('2026-12-19 12:01:40'));
        $bloqueadoAntes = $procesador->procesar(Soporte::payload(), '192.0.2.10', 'Agente');
        $this->assertSame(429, $bloqueadoAntes->estado);
        $this->assertSame(['error' => 'limite'], $bloqueadoAntes->cuerpo);
        $this->assertSame('3500', $bloqueadoAntes->cabeceras['Retry-After'] ?? null);

        $reloj->fijar(RelojFijo::utc('2026-12-19 12:59:59'));
        $bloqueado = $procesador->procesar(Soporte::payload(), '192.0.2.10', 'Agente');
        $this->assertSame(429, $bloqueado->estado);
        $this->assertSame(['error' => 'limite'], $bloqueado->cuerpo);
        $this->assertSame('1', $bloqueado->cabeceras['Retry-After'] ?? null);

        $reloj->fijar(RelojFijo::utc('2026-12-19 13:00:00'));
        $pasa = $procesador->procesar(Soporte::payload(), '192.0.2.10', 'Agente');
        $this->assertSame(201, $pasa->estado);
    }

    public function testCampoTrampaCuentaParaElLimiteYNoGuardaSolicitudNiConsentimiento(): void
    {
        $reloj = new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00'));
        $procesador = $this->crearProcesador($reloj, new NotificadorNulo());

        for ($i = 1; $i <= 4; $i += 1) {
            $this->assertSame(201, $procesador->procesar(Soporte::payload(), '192.0.2.20', 'Agente')->estado);
        }
        $datos = Soporte::payload();
        $datos['sitio_web'] = 'http://spam.example';
        $trampa = $procesador->procesar($datos, '192.0.2.20', 'Agente');
        $this->assertSame(422, $trampa->estado);
        $this->assertSame(['error' => 'rechazado'], $trampa->cuerpo);

        $pdo = Soporte::pdoAdmin();
        $this->assertSame(4, (int) $pdo->query('SELECT COUNT(*) FROM solicitudes')->fetchColumn());
        $this->assertSame(4, (int) $pdo->query('SELECT COUNT(*) FROM consentimientos')->fetchColumn());
        $this->assertSame(5, (int) $pdo->query('SELECT COUNT(*) FROM limite_envios')->fetchColumn());

        $bloqueado = $procesador->procesar(Soporte::payload(), '192.0.2.20', 'Agente');
        $this->assertSame(429, $bloqueado->estado);
    }

    public function testLimiteEnviosNoGuardaLaIpEnClaro(): void
    {
        $reloj = new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00'));
        $procesador = $this->crearProcesador($reloj, new NotificadorNulo());
        $procesador->procesar(Soporte::payload(), '203.0.113.55', 'Agente');

        $esperada = 'cde0cd12d9e75e2e183f1b04b78e0fc53512731a3acb23aa7ba44a6bb5d4af68';
        $filas = Soporte::pdoAdmin()->query('SELECT ip_huella FROM limite_envios')->fetchAll();
        $this->assertCount(1, $filas);
        $this->assertSame($esperada, $filas[0]['ip_huella']);
        $this->assertStringNotContainsString('203.0.113.55', $filas[0]['ip_huella']);
    }

    public function testBorraFilasDeMasDe24HorasAlAnotarUnEnvio(): void
    {
        $reloj = new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00'));
        $pdo = Soporte::pdoAdmin();
        $insertar = $pdo->prepare('INSERT INTO limite_envios (ip_huella, creado_utc) VALUES (?, ?)');
        $insertar->execute([str_repeat('1', 64), '2026-12-18 11:59:59']);
        $insertar->execute([str_repeat('2', 64), '2026-12-18 12:00:00']);

        $procesador = $this->crearProcesador($reloj, new NotificadorNulo());
        $this->assertSame(201, $procesador->procesar(Soporte::payload(), '192.0.2.30', 'Agente')->estado);

        $restantes = $pdo->query('SELECT ip_huella FROM limite_envios ORDER BY id')->fetchAll();
        $huellas = array_column($restantes, 'ip_huella');
        $this->assertNotContains(str_repeat('1', 64), $huellas);
        $this->assertContains(str_repeat('2', 64), $huellas);
    }

    public function testNotificadorRecibeLosDatosDeLaSolicitudGuardada(): void
    {
        $reloj = new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00'));
        $notificador = new NotificadorRegistro();
        $procesador = $this->crearProcesador($reloj, $notificador);
        $respuesta = $procesador->procesar(Soporte::payload(), '192.0.2.40', 'Agente');

        $this->assertSame(201, $respuesta->estado);
        $this->assertCount(1, $notificador->recibidas);
        $enviada = $notificador->recibidas[0];
        $this->assertSame($respuesta->cuerpo['radicado'], $enviada->radicado);
        $this->assertSame('2026-12-19T07:00:00-05:00', $enviada->fecha->format('Y-m-d\TH:i:sP'));
        $this->assertSame('cotizacion', $enviada->tipo);
        $this->assertSame('agora', $enviada->servicio);
        $this->assertSame('Ana Pérez', $enviada->nombre);
        $this->assertSame('3000000000', $enviada->telefono);
        $this->assertSame('Quiero una página para mi tienda.', $enviada->mensaje);
    }

    public function testNotificadorQueFallaNoCambiaEl201NiElRegistro(): void
    {
        $reloj = new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00'));
        $procesador = $this->crearProcesador($reloj, new NotificadorQueFalla());
        $rutaLog = sys_get_temp_dir() . '/pharos-log-' . bin2hex(random_bytes(4)) . '.log';
        $anterior = ini_get('error_log');
        ini_set('error_log', $rutaLog);
        try {
            $respuesta = $procesador->procesar(Soporte::payload(), '192.0.2.50', 'Agente');
        } finally {
            ini_set('error_log', $anterior === false ? '' : $anterior);
        }
        $this->assertSame(201, $respuesta->estado);
        $radicado = $respuesta->cuerpo['radicado'];
        $this->assertMatchesRegularExpression('/^PH-20261219-[0-9]{4}$/', $radicado);

        $pdo = Soporte::pdoAdmin();
        $this->assertSame(
            1,
            (int) $pdo->query("SELECT COUNT(*) FROM solicitudes WHERE radicado = '{$radicado}'")->fetchColumn(),
        );
        $this->assertSame(
            1,
            (int) $pdo->query("SELECT COUNT(*) FROM consentimientos WHERE radicado = '{$radicado}'")->fetchColumn(),
        );
        $this->assertFileExists($rutaLog);
        $log = (string) file_get_contents($rutaLog);
        unlink($rutaLog);
        $this->assertNotSame('', trim($log));
        $this->assertStringNotContainsString('Ana', $log);
        $this->assertStringNotContainsString('3000000000', $log);
        $this->assertStringNotContainsString('Quiero una página', $log);
        $this->assertStringNotContainsString('192.0.2.50', $log);
    }
}
