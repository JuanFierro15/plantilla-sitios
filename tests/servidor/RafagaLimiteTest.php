<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Closure;
use DateTimeImmutable;
use PDO;
use PDOException;
use PDOStatement;
use Pharos\Formulario\LimiteEnvios;
use Pharos\Formulario\Notificador;
use Pharos\Formulario\NotificadorNulo;
use Pharos\Formulario\ProcesadorSolicitud;
use Pharos\Formulario\Reloj;
use Pharos\Formulario\Respuesta;
use Pharos\Formulario\SolicitudGuardada;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use RuntimeException;

final class RafagaLimiteTest extends TestCase
{
    private const IP = '203.0.113.55';

    // 'limite_envios_' y los primeros 40 caracteres de la huella de IP con la sal de pruebas.
    private const CANDADO_IP = 'limite_envios_cde0cd12d9e75e2e183f1b04b78e0fc53512731a';

    private const LINEA_LOG = 'solicitud: no se pudo soltar el candado del limite';

    protected function setUp(): void
    {
        $this->quitarDisparadores();
        Soporte::limpiarBase();
        Soporte::limpiarCorreos();
    }

    protected function tearDown(): void
    {
        $this->quitarDisparadores();
    }

    public function testDiezEnviosSimultaneosDeUnaIpGuardanSoloCinco(): void
    {
        $respuestas = Soporte::peticionesSimultaneas(array_fill(0, 10, Soporte::payload()));

        $this->assertSame([201 => 5, 429 => 5], $this->contarEstados($respuestas));
        $this->assertRechazosPorLimite($respuestas);
        $this->assertSame(5, Soporte::contar('solicitudes'));
        $this->assertSame(5, Soporte::contar('consentimientos'));
        $this->assertSame(5, Soporte::contar('limite_envios'));
        $this->assertCount(5, Soporte::correos());
    }

    public function testConCuatroEnviosPreviosUnaRafagaDejaPasarSoloUno(): void
    {
        for ($i = 1; $i <= 4; $i += 1) {
            $this->assertSame(201, Soporte::peticion('POST', Soporte::payload())['status'], "Envío {$i}");
        }

        $respuestas = Soporte::peticionesSimultaneas(array_fill(0, 5, Soporte::payload()));

        $this->assertSame([201 => 1, 429 => 4], $this->contarEstados($respuestas));
        $this->assertRechazosPorLimite($respuestas);
        $this->assertSame(5, Soporte::contar('solicitudes'));
        $this->assertSame(5, Soporte::contar('limite_envios'));
    }

    public function testDosRafagasSeguidasCompartenElMismoLimite(): void
    {
        $primera = Soporte::peticionesSimultaneas(array_fill(0, 3, Soporte::payload()));
        $segunda = Soporte::peticionesSimultaneas(array_fill(0, 5, Soporte::payload()));

        $this->assertSame([201 => 3], $this->contarEstados($primera));
        $this->assertSame([201 => 2, 429 => 3], $this->contarEstados($segunda));
        $this->assertRechazosPorLimite($segunda);
        $this->assertSame(5, Soporte::contar('solicitudes'));
        $this->assertSame(5, Soporte::contar('limite_envios'));
    }

    public function testRafagaConCampoTrampaCuentaSoloCincoYNoGuardaSolicitudes(): void
    {
        $datos = Soporte::payload();
        $datos['sitio_web'] = 'http://spam.example';

        $respuestas = Soporte::peticionesSimultaneas(array_fill(0, 10, $datos));

        $this->assertSame([422 => 5, 429 => 5], $this->contarEstados($respuestas));
        foreach ($respuestas as $respuesta) {
            if ($respuesta['status'] === 422) {
                $this->assertSame(['error' => 'rechazado'], $respuesta['json']);
            }
        }
        $this->assertRechazosPorLimite($respuestas);
        $this->assertSame(5, Soporte::contar('limite_envios'));
        $this->assertSame(0, Soporte::contar('solicitudes'));
        $this->assertSame(0, Soporte::contar('consentimientos'));
    }

    public function testElCandadoDeUnaIpNoFrenaAOtra(): void
    {
        $otra = Soporte::pdoSitio();
        $limite = $this->limite($otra);
        $limite->bloquear($limite->huella(self::IP));

        $inicio = microtime(true);
        $respuesta = $this->procesador(Soporte::pdoSitio())
            ->procesar(Soporte::payload(), '203.0.113.56', 'Agente');

        $this->assertSame(201, $respuesta->estado);
        $this->assertLessThan(3.0, microtime(true) - $inicio);
    }

    public function testSiElCandadoNoSeSueltaEnCincoSegundosElEnvioResponde500SinGuardarNada(): void
    {
        // La IP con la que el servidor ve a esta prueba.
        $this->assertSame(201, Soporte::peticion('POST', Soporte::payload())['status']);
        $ip = (string) Soporte::pdoAdmin()->query('SELECT ip FROM consentimientos')->fetchColumn();
        Soporte::limpiarBase();
        Soporte::limpiarCorreos();

        $otra = Soporte::pdoSitio();
        $limite = $this->limite($otra);
        $huella = $limite->huella($ip);
        $limite->bloquear($huella);
        $candado = 'limite_envios_' . substr($huella, 0, 40);

        $inicio = microtime(true);
        $respuesta = Soporte::peticion('POST', Soporte::payload());
        $duracion = microtime(true) - $inicio;

        $this->assertSame(500, $respuesta['status']);
        $this->assertSame(['error' => 'interno'], $respuesta['json']);
        $this->assertGreaterThanOrEqual(4.9, $duracion);
        // Margen para el resto de la petición en un equipo lento.
        $this->assertLessThan(8.0, $duracion);
        $this->assertSame(0, Soporte::contar('solicitudes'));
        $this->assertSame(0, Soporte::contar('consentimientos'));
        $this->assertSame(0, Soporte::contar('limite_envios'));
        $this->assertSame(0, Soporte::contar('consecutivos'));
        $this->assertCount(0, Soporte::correos());
        $this->assertSame($this->idConexion($otra), $this->duenoDelCandado($candado));

        $limite->liberar($huella);
        $this->assertSame(201, Soporte::peticion('POST', Soporte::payload())['status']);
    }

    public function testSiElCandadoDevuelveNullLanzaSinNombrarLaHuella(): void
    {
        $pdo = new PdoDePrueba();
        $pdo->candadoNulo = true;
        $limite = $this->limite($pdo);
        $huella = $limite->huella(self::IP);

        try {
            $limite->bloquear($huella);
            $this->fail('bloquear() no lanzó');
        } catch (RuntimeException $excepcion) {
            $this->assertSame(RuntimeException::class, $excepcion::class);
            $this->assertSame('No se obtuvo el candado del limite de envios', $excepcion->getMessage());
        }
    }

    public function testElCandadoQuedaLibreDespuesDeUn201(): void
    {
        $primera = Soporte::pdoSitio();

        $respuesta = $this->procesador($primera)->procesar(Soporte::payload(), self::IP, 'Agente');

        $this->assertSame(201, $respuesta->estado);
        $this->assertOtraConexionEnviaSinEsperar(201);
    }

    public function testElCandadoQuedaLibreDespuesDeUn429(): void
    {
        for ($i = 1; $i <= 5; $i += 1) {
            $this->procesador(Soporte::pdoSitio())->procesar(Soporte::payload(), self::IP, 'Agente');
        }
        $primera = Soporte::pdoSitio();

        $respuesta = $this->procesador($primera)->procesar(Soporte::payload(), self::IP, 'Agente');

        $this->assertSame(429, $respuesta->estado);
        $this->assertOtraConexionEnviaSinEsperar(429);
    }

    public function testElCandadoQuedaLibreDespuesDelCampoTrampa(): void
    {
        $primera = Soporte::pdoSitio();
        $datos = Soporte::payload();
        $datos['sitio_web'] = 'http://spam.example';

        $respuesta = $this->procesador($primera)->procesar($datos, self::IP, 'Agente');

        $this->assertSame(422, $respuesta->estado);
        $this->assertSame(['error' => 'rechazado'], $respuesta->cuerpo);
        $this->assertOtraConexionEnviaSinEsperar(201);
    }

    public function testElCandadoQuedaLibreDespuesDeUnErrorDeValidacion(): void
    {
        $primera = Soporte::pdoSitio();
        $datos = Soporte::payload();
        $datos['nombre'] = '';

        $respuesta = $this->procesador($primera)->procesar($datos, self::IP, 'Agente');

        $this->assertSame(422, $respuesta->estado);
        $this->assertSame('validacion', $respuesta->cuerpo['error']);
        $this->assertOtraConexionEnviaSinEsperar(201);
    }

    /**
     * @return array<string, array{string, string}> tabla que falla y campo trampa
     */
    public static function transaccionesQueFallan(): array
    {
        return [
            'envío válido' => ['consentimientos', ''],
            'campo trampa' => ['limite_envios', 'http://spam.example'],
        ];
    }

    #[DataProvider('transaccionesQueFallan')]
    public function testUnaExcepcionDeLaBaseDeshaceYSueltaElCandado(string $tabla, string $trampa): void
    {
        Soporte::pdoAdmin()->exec(
            "CREATE TRIGGER prueba_falla BEFORE INSERT ON {$tabla} FOR EACH ROW "
            . "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fallo de prueba'",
        );
        $primera = Soporte::pdoSitio();
        $datos = Soporte::payload();
        $datos['sitio_web'] = $trampa;

        try {
            $this->procesador($primera)->procesar($datos, self::IP, 'Agente');
            $this->fail('procesar() no lanzó');
        } catch (PDOException $excepcion) {
            $this->assertSame('45000', $excepcion->getCode());
            $this->assertStringContainsString('fallo de prueba', $excepcion->getMessage());
        }

        $this->assertFalse($primera->inTransaction());
        $this->assertSame(0, Soporte::contar('solicitudes'));
        $this->quitarDisparadores();
        $this->assertOtraConexionEnviaSinEsperar(201);
    }

    public function testElRelojSeLeeConElCandadoYaTomado(): void
    {
        $pdo = Soporte::pdoSitio();
        $reloj = new RelojQueMiraElCandado(self::CANDADO_IP);

        $this->procesador($pdo, null, $reloj)->procesar(Soporte::payload(), self::IP, 'Agente');

        $this->assertSame([$this->idConexion($pdo)], $reloj->duenos);
    }

    public function testElCandadoYaEstaLibreAlLlamarAlNotificador(): void
    {
        $notificador = new NotificadorQueReenvia(
            fn (): Respuesta => $this->procesador(Soporte::pdoSitio())
                ->procesar(Soporte::payload(), self::IP, 'Agente'),
        );

        $respuesta = $this->procesador(Soporte::pdoSitio(), $notificador)
            ->procesar(Soporte::payload(), self::IP, 'Agente');

        $this->assertSame(201, $respuesta->estado);
        $this->assertSame(201, $notificador->segunda?->estado);
    }

    public function testLiberarConLaConexionCaidaNoLanzaYDejaUnaLineaSinDatos(): void
    {
        $pdo = Soporte::pdoSitio();
        $limite = $this->limite($pdo);
        $huella = $limite->huella(self::IP);
        $limite->bloquear($huella);
        PdoDePrueba::matar($pdo);

        $captura = Soporte::capturarLog(static fn () => $limite->liberar($huella));

        $this->assertSame([self::LINEA_LOG], $captura['lineas']);
    }

    public function testSiFallaSoltarElCandadoUnEnvioGuardadoRespondeIgual201(): void
    {
        $pdo = new PdoDePrueba();
        $pdo->despuesDeConfirmar = static fn () => PdoDePrueba::matar($pdo);
        $procesador = $this->procesador($pdo);

        $captura = Soporte::capturarLog(
            static fn (): Respuesta => $procesador->procesar(Soporte::payload(), self::IP, 'Agente'),
        );

        $this->assertSame(201, $captura['resultado']->estado);
        $this->assertSame([self::LINEA_LOG], $captura['lineas']);
        $this->assertSame(1, Soporte::contar('solicitudes'));
    }

    /**
     * @return array<string, array{string}> campo trampa de cada transacción
     */
    public static function camposTrampa(): array
    {
        return [
            'envío válido' => [''],
            'campo trampa' => ['http://spam.example'],
        ];
    }

    #[DataProvider('camposTrampa')]
    public function testConLaConexionCaidaSaleLaExcepcionDeLaTransaccion(string $trampa): void
    {
        $original = new RuntimeException('fallo en la transacción');
        $pdo = new PdoDePrueba();
        $pdo->antesDeConfirmar = static function () use ($pdo, $original): never {
            PdoDePrueba::matar($pdo);
            throw $original;
        };
        $procesador = $this->procesador($pdo);
        $datos = Soporte::payload();
        $datos['sitio_web'] = $trampa;

        $captura = Soporte::capturarLog(static function () use ($procesador, $datos): ?\Throwable {
            try {
                $procesador->procesar($datos, self::IP, 'Agente');
            } catch (\Throwable $excepcion) {
                return $excepcion;
            }

            return null;
        });

        $this->assertSame($original, $captura['resultado']);
        $this->assertSame([self::LINEA_LOG], $captura['lineas']);
        $this->assertSame(0, Soporte::contar('limite_envios'));
    }

    public function testElNombreDelCandadoUsaLaHuellaConSalYNoLaIp(): void
    {
        $pdo = Soporte::pdoSitio();
        $limite = $this->limite($pdo);

        $limite->bloquear($limite->huella(self::IP));

        $this->assertSame($this->idConexion($pdo), $this->duenoDelCandado(self::CANDADO_IP));
        $this->assertLessThanOrEqual(64, strlen(self::CANDADO_IP));
        $this->assertStringNotContainsString(self::IP, self::CANDADO_IP);
        $this->assertStringNotContainsString(substr(hash('sha256', self::IP), 0, 40), self::CANDADO_IP);
    }

    public function testOtraIpYOtraSalTienenOtroCandado(): void
    {
        $primera = $this->limite(Soporte::pdoSitio());
        $primera->bloquear($primera->huella(self::IP));
        $otraIp = $this->limite(Soporte::pdoSitio());
        $otraSal = new LimiteEnvios(Soporte::pdoSitio(), 'otra-sal-de-pruebas-0987654321', 5);

        $inicio = microtime(true);
        $otraIp->bloquear($otraIp->huella('203.0.113.56'));
        $otraSal->bloquear($otraSal->huella(self::IP));

        $this->assertLessThan(3.0, microtime(true) - $inicio);
    }

    private function limite(PDO $pdo): LimiteEnvios
    {
        return new LimiteEnvios($pdo, (string) Soporte::config()['sal_ip'], 5);
    }

    private function procesador(PDO $pdo, ?Notificador $notificador = null, ?Reloj $reloj = null): ProcesadorSolicitud
    {
        return new ProcesadorSolicitud(
            $pdo,
            Soporte::config(),
            Soporte::vigentes(),
            $reloj ?? new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            $notificador ?? new NotificadorNulo(),
        );
    }

    private function assertOtraConexionEnviaSinEsperar(int $estado): void
    {
        $inicio = microtime(true);
        $respuesta = $this->procesador(Soporte::pdoSitio())->procesar(Soporte::payload(), self::IP, 'Agente');

        $this->assertSame($estado, $respuesta->estado);
        $this->assertLessThan(3.0, microtime(true) - $inicio);
    }

    /**
     * @param list<array{status: int}> $respuestas
     * @return array<int, int> cuántas respuestas hubo de cada estado
     */
    private function contarEstados(array $respuestas): array
    {
        $cuenta = array_count_values(array_column($respuestas, 'status'));
        ksort($cuenta);

        return $cuenta;
    }

    /**
     * @param list<array{status: int, cabeceras: array<string, string>, json: mixed}> $respuestas
     */
    private function assertRechazosPorLimite(array $respuestas): void
    {
        foreach ($respuestas as $respuesta) {
            if ($respuesta['status'] !== 429) {
                continue;
            }
            $this->assertSame(['error' => 'limite'], $respuesta['json']);
            // La hora completa, menos lo poco que tarde la ráfaga.
            $espera = (int) ($respuesta['cabeceras']['retry-after'] ?? 0);
            $this->assertGreaterThan(3500, $espera);
            $this->assertLessThanOrEqual(3600, $espera);
        }
    }

    private function idConexion(PDO $pdo): int
    {
        return (int) $pdo->query('SELECT CONNECTION_ID()')->fetchColumn();
    }

    private function duenoDelCandado(string $nombre): int
    {
        $consulta = Soporte::pdoSitio()->prepare('SELECT IS_USED_LOCK(?)');
        $consulta->execute([$nombre]);

        return (int) $consulta->fetchColumn();
    }

    private function quitarDisparadores(): void
    {
        Soporte::pdoAdmin()->exec('DROP TRIGGER IF EXISTS prueba_falla');
    }
}

/**
 * Conexión del sitio con puntos para provocar fallos.
 */
final class PdoDePrueba extends PDO
{
    public bool $candadoNulo = false;

    public ?Closure $antesDeConfirmar = null;

    public ?Closure $despuesDeConfirmar = null;

    public function __construct()
    {
        $base = Soporte::config()['base_datos'];
        parent::__construct(
            "mysql:host={$base['host']};port={$base['puerto']};dbname={$base['nombre']};charset={$base['charset']}",
            $base['usuario'],
            $base['contrasena'],
            [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_EMULATE_PREPARES => false,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            ],
        );
    }

    /**
     * Cierra la conexión desde otra del mismo usuario y espera a que desaparezca.
     */
    public static function matar(PDO $victima): void
    {
        $id = (int) $victima->query('SELECT CONNECTION_ID()')->fetchColumn();
        $verdugo = Soporte::pdoSitio();
        $verdugo->exec("KILL {$id}");
        for ($i = 0; $i < 100; $i += 1) {
            $viva = $verdugo->query("SELECT COUNT(*) FROM information_schema.processlist WHERE id = {$id}");
            if ((int) $viva->fetchColumn() === 0) {
                return;
            }
            usleep(20000);
        }
        throw new RuntimeException('La conexión no se cerró');
    }

    public function prepare(string $query, array $options = []): PDOStatement|false
    {
        if ($this->candadoNulo && $query === 'SELECT GET_LOCK(?, ?)') {
            // MySQL devuelve NULL cuando GET_LOCK falla; aquí se imita.
            $query = 'SELECT IF(LENGTH(?) > 0, NULL, ?)';
        }

        return parent::prepare($query, $options);
    }

    public function commit(): bool
    {
        if ($this->antesDeConfirmar !== null) {
            ($this->antesDeConfirmar)();
        }
        $confirmado = parent::commit();
        if ($this->despuesDeConfirmar !== null) {
            ($this->despuesDeConfirmar)();
        }

        return $confirmado;
    }
}

final class RelojQueMiraElCandado implements Reloj
{
    /** @var list<int> la conexión que tenía el candado en cada lectura */
    public array $duenos = [];

    public function __construct(private readonly string $candado)
    {
    }

    public function ahora(): DateTimeImmutable
    {
        $consulta = Soporte::pdoSitio()->prepare('SELECT IS_USED_LOCK(?)');
        $consulta->execute([$this->candado]);
        $this->duenos[] = (int) $consulta->fetchColumn();

        return RelojFijo::utc('2026-12-19 12:00:00');
    }
}

/**
 * Al recibir el aviso procesa otro envío, una sola vez.
 */
final class NotificadorQueReenvia implements Notificador
{
    public ?Respuesta $segunda = null;

    private bool $reenviado = false;

    public function __construct(private readonly Closure $reenviar)
    {
    }

    public function notificar(SolicitudGuardada $solicitud): void
    {
        if ($this->reenviado) {
            return;
        }
        $this->reenviado = true;
        $this->segunda = ($this->reenviar)();
    }
}
