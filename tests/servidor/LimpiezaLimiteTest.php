<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Closure;
use PDO;
use PDOException;
use Pharos\Formulario\LimiteEnvios;
use Pharos\Formulario\NotificadorNulo;
use Pharos\Formulario\ProcesadorSolicitud;
use Pharos\Formulario\Respuesta;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use RuntimeException;

final class LimpiezaLimiteTest extends TestCase
{
    private const HTACCESS = '/home/sitio/public_html/.htaccess';

    private const LINEA_LOG = 'solicitud: no se pudo limpiar el limite';

    private const TRAMPA = 'http://spam.example';

    private const IP = '203.0.113.55';

    private const AHORA = '2026-12-19 12:00:00';

    // Un segundo más de 24 horas antes de AHORA.
    private const VENCIDA = '2026-12-18 11:59:59';

    private string $log;

    protected function setUp(): void
    {
        $this->quitarDisparadores();
        Soporte::limpiarBase();
        $this->log = sys_get_temp_dir() . '/limpieza-' . bin2hex(random_bytes(6)) . '.log';
        file_put_contents(self::HTACCESS, "php_value error_log {$this->log}\n");
    }

    protected function tearDown(): void
    {
        if (is_file(self::HTACCESS)) {
            unlink(self::HTACCESS);
        }
        if (is_file($this->log)) {
            unlink($this->log);
        }
        $this->cerrarConexiones();
        $this->quitarDisparadores();
    }

    /**
     * @return array<string, array{int}> filas vencidas antes de cada ronda
     */
    public static function tablasPrevias(): array
    {
        return ['tabla vacía' => [0], 'con vencidas' => [20]];
    }

    #[DataProvider('tablasPrevias')]
    public function testDieciseisTrampasSimultaneasDeIpDistintasSeCuentanTodas(int $vencidas): void
    {
        for ($ronda = 1; $ronda <= 4; $ronda += 1) {
            Soporte::limpiarBase();
            $this->insertarVencidasReales($vencidas);

            $respuestas = $this->enviarDesdeIpDistintas(array_fill(0, 16, $this->datos(self::TRAMPA)));

            $this->assertSame([422 => 16], $this->contarEstados($respuestas), "Ronda {$ronda}");
            foreach ($respuestas as $respuesta) {
                $this->assertSame(['error' => 'rechazado'], $respuesta['json']);
            }
            $this->assertSame([], Soporte::leerLog($this->log), "Ronda {$ronda}");
            $this->assertDieciseisIpAnotadas();
            $this->assertSame(0, $this->contarVencidasReales());
            $this->assertSame(0, Soporte::contar('solicitudes'));
            $this->assertSame(0, Soporte::contar('consentimientos'));
        }
    }

    public function testOchoValidosYOchoTrampasSimultaneosNoSeEstorban(): void
    {
        for ($ronda = 1; $ronda <= 3; $ronda += 1) {
            Soporte::limpiarBase();
            $this->insertarVencidasReales(20);
            $cuerpos = [];
            for ($i = 0; $i < 8; $i += 1) {
                $cuerpos[] = $this->datos('');
                $cuerpos[] = $this->datos(self::TRAMPA);
            }

            $respuestas = $this->enviarDesdeIpDistintas($cuerpos);

            foreach ($respuestas as $i => $respuesta) {
                $this->assertSame($i % 2 === 0 ? 201 : 422, $respuesta['status'], "Ronda {$ronda}, envío {$i}");
            }
            $this->assertSame([], Soporte::leerLog($this->log), "Ronda {$ronda}");
            $this->assertDieciseisIpAnotadas();
            $this->assertSame(0, $this->contarVencidasReales());
            $this->assertSame(8, Soporte::contar('solicitudes'));
            $this->assertSame(8, Soporte::contar('consentimientos'));
        }
    }

    /**
     * @return array<string, array{int, string, int}> vencidas, campo trampa y estado esperado
     */
    public static function enviosConOtraTransaccionAbierta(): array
    {
        return [
            '1 vencida, envío válido' => [1, '', 201],
            '1 vencida, campo trampa' => [1, self::TRAMPA, 422],
            '100 vencidas, envío válido' => [100, '', 201],
            '100 vencidas, campo trampa' => [100, self::TRAMPA, 422],
        ];
    }

    #[DataProvider('enviosConOtraTransaccionAbierta')]
    public function testLaFilaSinConfirmarDeOtraIpNoFrenaLaLimpieza(int $vencidas, string $trampa, int $estado): void
    {
        // La fila ajena queda antes de la última vencida: un DELETE por rango de id la pisaría.
        $this->insertar(array_fill(0, $vencidas - 1, self::VENCIDA));
        $otra = Soporte::pdoSitio();
        $otra->beginTransaction();
        $otra->prepare('INSERT INTO limite_envios (ip_huella, creado_utc) VALUES (?, ?)')
            ->execute([str_repeat('f', 64), self::AHORA]);
        $this->insertar([self::VENCIDA]);
        $pdo = Soporte::pdoSitio();
        // Si esperara la fila ajena, que falle a los 5 segundos y no a los 50.
        $pdo->exec('SET SESSION innodb_lock_wait_timeout = 5');

        $inicio = microtime(true);
        $captura = $this->procesarConLog($pdo, $trampa);
        $duracion = microtime(true) - $inicio;

        $this->assertSame($estado, $captura['resultado']->estado);
        $this->assertSame([], $captura['lineas']);
        $this->assertLessThan(3.0, $duracion);
        $this->assertSame([self::AHORA], $this->fechas());
        $otra->commit();
        $this->assertSame([self::AHORA, self::AHORA], $this->fechas());
    }

    /**
     * @return array<string, array{string, int}> campo trampa y estado esperado
     */
    public static function envios(): array
    {
        return ['envío válido' => ['', 201], 'campo trampa' => [self::TRAMPA, 422]];
    }

    #[DataProvider('envios')]
    public function testBorraSoloLasFilasDeMasDe24Horas(string $trampa, int $estado): void
    {
        $this->insertar([
            '2026-12-18 12:00:00',
            '2026-12-18 11:59:59',
            '2026-12-18 12:00:01',
            '2026-12-01 00:00:00',
            '2026-12-19 11:59:59',
            '2026-12-18 11:59:59',
        ]);

        $respuesta = $this->procesador(Soporte::pdoSitio())->procesar($this->datos($trampa), self::IP, 'Agente');

        $this->assertSame($estado, $respuesta->estado);
        $this->assertSame(
            ['2026-12-18 12:00:00', '2026-12-18 12:00:01', '2026-12-19 11:59:59', '2026-12-19 12:00:00'],
            $this->fechas(),
        );
    }

    public function testCadaEnvioBorraComoMaximoCienEmpezandoPorElMenorId(): void
    {
        // Al revés que el id: ni la fecha ni la huella dan el mismo orden.
        $fechas = [];
        for ($i = 0; $i < 101; $i += 1) {
            $fechas[] = RelojFijo::utc('2026-12-17 12:00:00')->modify("-{$i} minutes")->format('Y-m-d H:i:s');
        }
        $this->insertar($fechas);
        $procesador = $this->procesador(Soporte::pdoSitio());

        $this->assertSame(201, $procesador->procesar($this->datos(''), self::IP, 'Agente')->estado);
        $this->assertSame([101, 102], $this->ids());

        $this->assertSame(201, $procesador->procesar($this->datos(''), self::IP, 'Agente')->estado);
        $this->assertSame([102, 103], $this->ids());
    }

    public function testElRechazoPorLimiteNoLimpia(): void
    {
        $this->insertar([self::VENCIDA]);
        $huella = $this->limite(Soporte::pdoSitio())->huella(self::IP);
        $this->insertar(array_fill(0, 5, self::AHORA), $huella);

        $respuesta = $this->procesador(Soporte::pdoSitio())->procesar($this->datos(''), self::IP, 'Agente');

        $this->assertSame(429, $respuesta->estado);
        $this->assertSame([1, 2, 3, 4, 5, 6], $this->ids());
    }

    public function testUnEnvioConErroresDeValidacionNoLimpia(): void
    {
        $this->insertar([self::VENCIDA]);
        $datos = $this->datos('');
        $datos['nombre'] = '';

        $respuesta = $this->procesador(Soporte::pdoSitio())->procesar($datos, self::IP, 'Agente');

        $this->assertSame(422, $respuesta->estado);
        $this->assertSame('validacion', $respuesta->cuerpo['error']);
        $this->assertSame([1], $this->ids());
    }

    public function testSinFilasVencidasNoAbreUnaTransaccion(): void
    {
        $this->insertar(['2026-12-18 12:00:00']);
        $pdo = new PdoDeLimpieza();
        $limite = $this->limite($pdo);

        $limite->limpiar(RelojFijo::utc(self::AHORA));
        $this->assertSame(0, $pdo->transacciones);

        $this->insertar([self::VENCIDA]);
        $limite->limpiar(RelojFijo::utc(self::AHORA));
        $this->assertSame(1, $pdo->transacciones);
        $this->assertFalse($pdo->inTransaction());
        $this->assertSame([1], $this->ids());
    }

    #[DataProvider('envios')]
    public function testSiLaLimpiezaFallaElEnvioRespondeIgualYQuedaContado(string $trampa, int $estado): void
    {
        $this->insertar([self::VENCIDA]);
        $this->fallarAlBorrar();
        $pdo = Soporte::pdoSitio();

        $captura = $this->procesarConLog($pdo, $trampa);

        $this->assertSame($estado, $captura['resultado']->estado);
        $this->assertSame([self::LINEA_LOG], $captura['lineas']);
        $this->assertFalse($pdo->inTransaction());
        $this->assertSame([self::VENCIDA, self::AHORA], $this->fechas());
        $this->assertSame($trampa === '' ? 1 : 0, Soporte::contar('solicitudes'));
    }

    public function testUnaExcepcionQueNoEsDeLaBaseTampocoFrenaElEnvio(): void
    {
        $this->insertar([self::VENCIDA]);
        $pdo = new PdoDeLimpieza();
        $pdo->alConfirmar = static function () use ($pdo): void {
            if ($pdo->transacciones === 1) {
                throw new RuntimeException('fallo al confirmar la limpieza');
            }
        };

        $captura = $this->procesarConLog($pdo, '');

        $this->assertSame(201, $captura['resultado']->estado);
        $this->assertSame([self::LINEA_LOG], $captura['lineas']);
        $this->assertFalse($pdo->inTransaction());
        $this->assertSame([self::VENCIDA, self::AHORA], $this->fechas());
    }

    public function testPorHttpLaLimpiezaFallidaDejaUnaLineaEnElLogDeLaPeticion(): void
    {
        $this->insertarVencidasReales(1);
        $this->fallarAlBorrar();

        $valido = Soporte::peticion('POST', $this->datos(''));
        $this->assertSame(201, $valido['status']);
        $this->assertSame([self::LINEA_LOG], Soporte::leerLog($this->log));

        $trampa = $this->enviarDesdeIpDistintas([$this->datos(self::TRAMPA)]);
        $this->assertSame([422 => 1], $this->contarEstados($trampa));
        $this->assertSame([self::LINEA_LOG], Soporte::leerLog($this->log));

        $this->assertSame(1, $this->contarVencidasReales());
        $this->assertSame(3, Soporte::contar('limite_envios'));
    }

    public function testSiFallaElSegundoBorradoNoSeBorraNinguna(): void
    {
        $this->insertar([self::VENCIDA, self::VENCIDA]);
        $this->fallarAlBorrar(2);
        $pdo = Soporte::pdoSitio();
        $limite = $this->limite($pdo);

        $captura = Soporte::capturarLog(static fn () => $limite->limpiar(RelojFijo::utc(self::AHORA)));

        $this->assertSame([self::LINEA_LOG], $captura['lineas']);
        $this->assertFalse($pdo->inTransaction());
        $this->assertSame([1, 2], $this->ids());

        $this->quitarDisparadores();
        $limite->limpiar(RelojFijo::utc(self::AHORA));
        $this->assertSame([], $this->ids());
    }

    public function testSiFallaLaLecturaNoLanzaYDejaUnaLinea(): void
    {
        $this->insertar([self::VENCIDA]);
        $pdo = new PdoDeLimpieza();
        $limite = $this->limite($pdo);
        $pdo->matar();

        $captura = Soporte::capturarLog(static fn () => $limite->limpiar(RelojFijo::utc(self::AHORA)));

        $this->assertSame([self::LINEA_LOG], $captura['lineas']);
        $this->assertSame(0, $pdo->transacciones);
        $this->assertSame([1], $this->ids());
    }

    public function testSiLaConexionSeCaeAMitadDeLaLimpiezaNoLanzaYDejaUnaLinea(): void
    {
        $this->insertar([self::VENCIDA]);
        $pdo = new PdoDeLimpieza();
        $pdo->alAbrirTransaccion = static fn () => $pdo->matar();
        $limite = $this->limite($pdo);

        $captura = Soporte::capturarLog(static fn () => $limite->limpiar(RelojFijo::utc(self::AHORA)));

        $this->assertSame([self::LINEA_LOG], $captura['lineas']);
        $this->assertSame(1, $pdo->transacciones);
        $this->assertSame([1], $this->ids());
    }

    #[DataProvider('envios')]
    public function testUnaRafagaDeUnaIpConVencidasPreviasDejaPasarCinco(string $trampa, int $estado): void
    {
        $this->insertarVencidasReales(20);

        $respuestas = Soporte::peticionesSimultaneas(
            array_fill(0, 10, $this->datos($trampa)),
            [],
            array_fill(0, 10, '127.0.1.1'),
        );

        $this->assertSame([$estado => 5, 429 => 5], $this->contarEstados($respuestas));
        $this->assertSame([], Soporte::leerLog($this->log));
        $this->assertSame(0, $this->contarVencidasReales());
        $this->assertSame(5, Soporte::contar('limite_envios'));
        $this->assertSame($trampa === '' ? 5 : 0, Soporte::contar('solicitudes'));
    }

    #[DataProvider('envios')]
    public function testSiFallaLaTransaccionDelEnvioNoQuedaContadoPeroSiLimpia(string $trampa): void
    {
        $this->insertar([self::VENCIDA]);
        $original = new PDOException('fallo al confirmar el envío');
        $pdo = new PdoDeLimpieza();
        $pdo->alConfirmar = static function () use ($pdo, $original): void {
            // La primera transacción es la limpieza; la segunda, el envío.
            if ($pdo->transacciones === 2) {
                throw $original;
            }
        };

        try {
            $this->procesador($pdo)->procesar($this->datos($trampa), self::IP, 'Agente');
            $this->fail('procesar() no lanzó');
        } catch (PDOException $excepcion) {
            $this->assertSame($original, $excepcion);
        }

        $this->assertFalse($pdo->inTransaction());
        $this->assertSame([], $this->ids());
        $this->assertSame(0, Soporte::contar('solicitudes'));
        $this->assertSame(0, Soporte::contar('consentimientos'));
    }

    /**
     * @return array<string, array{int}> filas vencidas antes de cada ronda
     */
    public static function tablasSoloConVencidas(): array
    {
        return ['100 vencidas' => [100], '101 vencidas' => [101], '250 vencidas' => [250]];
    }

    #[DataProvider('tablasSoloConVencidas')]
    public function testDieciseisEnviosQueBorranLasMismasFilasNoSeInterbloquean(int $vencidas): void
    {
        // Que el tiempo medido no incluya lo que Apache tarda en crear procesos.
        $this->assertSame([400 => 16], $this->contarEstados($this->enviarDesdeIpDistintas(array_fill(0, 16, '{'))));

        for ($ronda = 1; $ronda <= 5; $ronda += 1) {
            Soporte::limpiarBase();
            $this->insertarVencidasReales($vencidas);

            $inicio = microtime(true);
            $respuestas = $this->enviarDesdeIpDistintas(array_fill(0, 16, $this->datos(self::TRAMPA)));
            $duracion = microtime(true) - $inicio;

            $this->assertSame([422 => 16], $this->contarEstados($respuestas), "Ronda {$ronda}");
            $this->assertSame([], Soporte::leerLog($this->log), "Ronda {$ronda}");
            // Una espera de bloqueo dura hasta 50 segundos; el margen es para un equipo cargado.
            $this->assertLessThan(5.0, $duracion, "Ronda {$ronda}");
            $this->assertDieciseisIpAnotadas();
            // Un envío que lee tarde ya ve las siguientes, así que pueden quedar menos.
            $this->assertLessThanOrEqual($vencidas - 100, $this->contarVencidasReales());
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function datos(string $trampa): array
    {
        $datos = Soporte::payload();
        $datos['sitio_web'] = $trampa;

        return $datos;
    }

    private function limite(PDO $pdo): LimiteEnvios
    {
        return new LimiteEnvios($pdo, (string) Soporte::config()['sal_ip'], 5);
    }

    private function procesador(PDO $pdo): ProcesadorSolicitud
    {
        return new ProcesadorSolicitud(
            $pdo,
            Soporte::config(),
            Soporte::vigentes(),
            new RelojFijo(RelojFijo::utc(self::AHORA)),
            new NotificadorNulo(),
        );
    }

    /**
     * @return array{resultado: Respuesta, lineas: list<string>}
     */
    private function procesarConLog(PDO $pdo, string $trampa): array
    {
        $procesador = $this->procesador($pdo);
        $datos = $this->datos($trampa);

        return Soporte::capturarLog(
            static fn (): Respuesta => $procesador->procesar($datos, self::IP, 'Agente'),
        );
    }

    /**
     * @param list<array<string, mixed>|string> $cuerpos
     * @return list<array{status: int, cabeceras: array<string, string>, cuerpo: string, json: mixed}>
     */
    private function enviarDesdeIpDistintas(array $cuerpos): array
    {
        $origenes = [];
        for ($i = 1; $i <= count($cuerpos); $i += 1) {
            $origenes[] = "127.0.1.{$i}";
        }

        return Soporte::peticionesSimultaneas($cuerpos, [], $origenes);
    }

    /**
     * Sin huella, cada fila lleva una distinta y menor que la anterior.
     *
     * @param list<string> $fechas
     */
    private function insertar(array $fechas, ?string $huella = null): void
    {
        $pdo = Soporte::pdoAdmin();
        $pdo->beginTransaction();
        $insercion = $pdo->prepare('INSERT INTO limite_envios (ip_huella, creado_utc) VALUES (?, ?)');
        foreach ($fechas as $i => $fecha) {
            $insercion->execute([$huella ?? sprintf('%064d', 1000 - $i), $fecha]);
        }
        $pdo->commit();
    }

    /**
     * Vencidas para las peticiones por HTTP, que usan el reloj del sistema.
     */
    private function insertarVencidasReales(int $cuantas): void
    {
        $this->insertar(array_fill(0, $cuantas, gmdate('Y-m-d H:i:s', time() - 25 * 3600)));
    }

    private function contarVencidasReales(): int
    {
        return (int) Soporte::pdoAdmin()
            ->query('SELECT COUNT(*) FROM limite_envios WHERE creado_utc < UTC_TIMESTAMP() - INTERVAL 24 HOUR')
            ->fetchColumn();
    }

    private function assertDieciseisIpAnotadas(): void
    {
        $fila = Soporte::pdoAdmin()->query(
            'SELECT COUNT(*) AS filas, COUNT(DISTINCT ip_huella) AS ips FROM limite_envios '
            . 'WHERE creado_utc > UTC_TIMESTAMP() - INTERVAL 1 HOUR',
        )->fetch();
        $this->assertSame(['filas' => 16, 'ips' => 16], $fila);
    }

    /**
     * @return list<int>
     */
    private function ids(): array
    {
        return Soporte::pdoAdmin()->query('SELECT id FROM limite_envios ORDER BY id')->fetchAll(PDO::FETCH_COLUMN);
    }

    /**
     * @return list<string>
     */
    private function fechas(): array
    {
        return Soporte::pdoAdmin()
            ->query('SELECT creado_utc FROM limite_envios ORDER BY id')
            ->fetchAll(PDO::FETCH_COLUMN);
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
     * Con un id, falla solo al borrar esa fila.
     */
    private function fallarAlBorrar(?int $id = null): void
    {
        $senal = "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'fallo de prueba'";
        Soporte::pdoAdmin()->exec(
            'CREATE TRIGGER prueba_limpieza BEFORE DELETE ON limite_envios FOR EACH ROW '
            . ($id === null ? $senal : "IF OLD.id = {$id} THEN {$senal}; END IF"),
        );
    }

    /**
     * Si una prueba falla con una transacción abierta, la siguiente se quedaría
     * esperando para vaciar la tabla.
     */
    private function cerrarConexiones(): void
    {
        $pdo = Soporte::pdoSitio();
        $abiertas = $pdo->query(
            'SELECT id FROM information_schema.processlist WHERE user = SUBSTRING_INDEX(CURRENT_USER(), \'@\', 1) '
            . 'AND id <> CONNECTION_ID()',
        )->fetchAll(PDO::FETCH_COLUMN);
        foreach ($abiertas as $id) {
            try {
                $pdo->exec("KILL {$id}");
            } catch (PDOException $excepcion) {
                // 1094: ya se había cerrado sola.
                if (($excepcion->errorInfo[1] ?? null) !== 1094) {
                    throw $excepcion;
                }
            }
        }
    }

    private function quitarDisparadores(): void
    {
        Soporte::pdoAdmin()->exec('DROP TRIGGER IF EXISTS prueba_limpieza');
    }
}

/**
 * Conexión del sitio que cuenta sus transacciones y deja provocar fallos en ellas.
 */
final class PdoDeLimpieza extends PDO
{
    public int $transacciones = 0;

    public ?Closure $alAbrirTransaccion = null;

    public ?Closure $alConfirmar = null;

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
     * Cierra esta conexión desde otra y espera a que desaparezca.
     */
    public function matar(): void
    {
        $id = (int) $this->query('SELECT CONNECTION_ID()')->fetchColumn();
        $verdugo = Soporte::pdoSitio();
        $verdugo->exec("KILL {$id}");
        $limite = microtime(true) + 5.0;
        do {
            $viva = $verdugo->query("SELECT COUNT(*) FROM information_schema.processlist WHERE id = {$id}");
            if ((int) $viva->fetchColumn() === 0) {
                return;
            }
        } while (microtime(true) < $limite);
        throw new RuntimeException('La conexión no se cerró');
    }

    public function beginTransaction(): bool
    {
        $abierta = parent::beginTransaction();
        $this->transacciones += 1;
        if ($this->alAbrirTransaccion !== null) {
            ($this->alAbrirTransaccion)();
        }

        return $abierta;
    }

    public function commit(): bool
    {
        if ($this->alConfirmar !== null) {
            ($this->alConfirmar)();
        }

        return parent::commit();
    }
}
