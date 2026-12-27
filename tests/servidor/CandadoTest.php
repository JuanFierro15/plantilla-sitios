<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PDO;
use PDOException;
use Pharos\Formulario\ComandoTitular;
use Pharos\Formulario\Conexion;
use Pharos\Formulario\Migrador;
use Pharos\Formulario\Titular;
use Pharos\Formulario\Vencimientos;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use RuntimeException;

/**
 * Los disparadores de las migraciones 002, 004 y 005: qué deja borrar la base, quién
 * pone la fecha de supresión, y que no falte ninguno mientras se aplican o se repiten.
 */
final class CandadoTest extends TestCase
{
    private const MIGRACIONES = '/home/sitio/migraciones';

    private const M002 = '002_disparadores_consentimientos.sql';

    private const M004 = '004_vencimiento_consentimientos.sql';

    private const M005 = '005_quitar_candado_total.sql';

    private const BASE = 'sitio_candado';

    private const AHORA = '2026-06-15 15:00:00';

    private const HACE_TRES = '2023-06-15 15:00:00';

    private const A = 'PH-20190101-0001';

    private const B = 'PH-20190101-0002';

    private const C = 'PH-20190101-0003';

    private const SIN_VENCER = 'consentimientos es solo de insercion hasta que venza el plazo tras suprimir la solicitud';

    private ?string $carpeta = null;

    protected function setUp(): void
    {
        Soporte::limpiarBase();
    }

    protected function tearDown(): void
    {
        if ($this->carpeta !== null) {
            exec('rm -rf ' . escapeshellarg($this->carpeta));
        }
        self::root()->exec('DROP DATABASE IF EXISTS ' . self::BASE);
    }

    private static function root(?string $base = null): PDO
    {
        return Conexion::crear([
            'nombre' => $base ?? 'sitio',
            'usuario' => 'root',
            'contrasena' => 'root_pruebas',
        ] + Soporte::config()['base_datos']);
    }

    /** Fija el reloj de la base en esta conexión. */
    private static function enMomento(PDO $pdo, string $utc = self::AHORA): PDO
    {
        $pdo->exec('SET TIMESTAMP = ' . RelojFijo::utc($utc)->getTimestamp());

        return $pdo;
    }

    private static function solicitud(PDO $pdo, string $radicado, string $estado = 'nueva', ?string $suprimidaUtc = null): void
    {
        $pdo->prepare(
            'INSERT INTO solicitudes (radicado, creada_utc, tipo, servicio, nombre, telefono, mensaje, estado, suprimida_utc) '
            . "VALUES (?, '2019-01-01 15:00:00', 'cotizacion', 'agora', 'Ana Pérez', '3000000001', 'Mensaje', ?, ?)",
        )->execute([$radicado, $estado, $suprimidaUtc]);
        $pdo->prepare(
            'INSERT INTO consentimientos (radicado, creado_utc, ip, user_agent, pagina_url, terminos_version, '
            . 'terminos_huella, terminos_texto, datos_version, datos_huella, datos_texto, obligatorias_marcadas, '
            . "publicidad, publicidad_texto, metodo) VALUES (?, '2019-01-01 15:00:00', '127.0.0.1', "
            . "'Agente', 'https://pharos.example/', 1, 'a', 'Términos', 1, 'b', 'Datos', 1, 0, 'Publicidad', 'web')",
        )->execute([$radicado]);
    }

    private static function fecha(string $radicado): ?string
    {
        return Soporte::pdoAdmin()
            ->query("SELECT suprimida_utc FROM solicitudes WHERE radicado = '{$radicado}'")
            ->fetchColumn();
    }

    /**
     * @return list<string>
     */
    private static function conPrueba(?PDO $pdo = null): array
    {
        return ($pdo ?? Soporte::pdoAdmin())
            ->query('SELECT radicado FROM consentimientos ORDER BY radicado')
            ->fetchAll(PDO::FETCH_COLUMN);
    }

    private function afirmarQueLaBaseLoRechaza(PDO $pdo, string $sentencia, string $mensaje, string $caso = ''): void
    {
        $error = null;
        try {
            $pdo->exec($sentencia);
        } catch (PDOException $excepcion) {
            $error = $excepcion;
        }
        $this->assertNotNull($error, "{$sentencia} {$caso}");
        $this->assertSame('45000', $error->getCode(), $error->getMessage());
        $this->assertStringEndsWith($mensaje, $error->getMessage(), $caso);
    }

    // --- Lo que deja borrar la base ---

    /**
     * @return array<string, array{string, string|null, bool}>
     */
    public static function solicitudes(): array
    {
        return [
            'sin suprimir' => ['nueva', null, false],
            'atendida' => ['atendida', null, false],
            'sin suprimir, con una fecha vieja' => ['nueva', '2001-01-01 15:00:00', false],
            'suprimida sin fecha' => ['suprimida', null, false],
            'suprimida hoy' => ['suprimida', self::AHORA, false],
            'suprimida hace 3 años menos un segundo' => ['suprimida', '2023-06-15 15:00:01', false],
            'suprimida hace 3 años justos' => ['suprimida', self::HACE_TRES, true],
            'suprimida hace 20 años' => ['suprimida', '2006-06-15 15:00:00', true],
        ];
    }

    #[DataProvider('solicitudes')]
    public function testSoloSeBorraLaPruebaTresAniosDespuesDeSuprimir(string $estado, ?string $suprimidaUtc, bool $seBorra): void
    {
        foreach (['web' => Soporte::pdoSitio(), 'admin' => Soporte::pdoAdmin()] as $usuario => $pdo) {
            Soporte::limpiarBase();
            self::enMomento($pdo);
            self::solicitud($pdo, self::A, $estado, $suprimidaUtc);
            // Que otra ya haya vencido no cambia nada para esta.
            self::solicitud($pdo, self::B, 'suprimida', '2001-01-01 15:00:00');
            $borrar = "DELETE FROM consentimientos WHERE radicado = '" . self::A . "'";

            if ($seBorra) {
                $this->assertSame(1, $pdo->exec($borrar), $usuario);
            } else {
                $this->afirmarQueLaBaseLoRechaza($pdo, $borrar, self::SIN_VENCER, $usuario);
            }
            $this->assertSame($seBorra ? [self::B] : [self::A, self::B], self::conPrueba(), $usuario);
        }
    }

    public function testUnaSolaSinVencerFrenaElBorradoDeVarias(): void
    {
        $pdo = self::enMomento(Soporte::pdoSitio());
        self::solicitud($pdo, self::A, 'suprimida', self::HACE_TRES);
        self::solicitud($pdo, self::B, 'suprimida', self::HACE_TRES);
        self::solicitud($pdo, self::C, 'suprimida', '2023-06-15 15:00:01');

        $this->afirmarQueLaBaseLoRechaza($pdo, 'DELETE FROM consentimientos', self::SIN_VENCER);
        $this->assertSame([self::A, self::B, self::C], self::conPrueba());

        $this->assertSame(3, self::enMomento($pdo, '2026-06-15 15:00:01')->exec('DELETE FROM consentimientos'));
    }

    public function testNuncaSeEditaTampocoUnaVencida(): void
    {
        self::solicitud(Soporte::pdoAdmin(), self::A);
        self::solicitud(Soporte::pdoAdmin(), self::B, 'suprimida', '2001-01-01 15:00:00');
        foreach ([Soporte::pdoSitio(), Soporte::pdoAdmin()] as $pdo) {
            foreach ([self::A, self::B] as $radicado) {
                $this->afirmarQueLaBaseLoRechaza(
                    $pdo,
                    "UPDATE consentimientos SET publicidad = 1 WHERE radicado = '{$radicado}'",
                    'consentimientos es solo de insercion',
                );
            }
        }
    }

    // --- La fecha de supresión ---

    public function testLaFechaLaPoneLaBaseYNoCambiaMientrasSigaSuprimida(): void
    {
        $pdo = self::enMomento(Soporte::pdoSitio());
        self::solicitud($pdo, self::A);
        $cambiar = static fn (string $cambio): int|false => $pdo->exec(
            "UPDATE solicitudes SET {$cambio} WHERE radicado = '" . self::A . "'",
        );

        // Una fecha sin suprimir no se guarda.
        $cambiar("suprimida_utc = '2001-01-01 15:00:00', mensaje = 'Otro'");
        $this->assertNull(self::fecha(self::A));

        $cambiar("estado = 'suprimida', suprimida_utc = '2001-01-01 15:00:00'");
        $this->assertSame(self::AHORA, self::fecha(self::A));

        self::enMomento($pdo, '2027-01-01 10:00:00');
        foreach (["suprimida_utc = '2001-01-01 15:00:00'", 'suprimida_utc = NULL', "mensaje = 'Otro más'"] as $cambio) {
            $cambiar($cambio);
            $this->assertSame(self::AHORA, self::fecha(self::A), $cambio);
        }

        foreach (['nueva' => '2028-01-01 10:00:00', 'atendida' => '2028-01-02 10:00:00'] as $estado => $otra) {
            $cambiar("estado = '{$estado}'");
            $this->assertNull(self::fecha(self::A));
            // Suprimida otra vez, cuenta la segunda fecha.
            self::enMomento($pdo, $otra);
            $cambiar("estado = 'suprimida'");
            $this->assertSame($otra, self::fecha(self::A));
        }
    }

    public function testUnaFechaQueYaEstabaMalNoCuentaAlSuprimir(): void
    {
        $pdo = self::enMomento(Soporte::pdoSitio());
        // Puestas con INSERT, que no pasa por el disparador.
        self::solicitud($pdo, self::A, 'nueva', '2001-01-01 15:00:00');
        self::solicitud($pdo, self::B, 'suprimida', null);

        $pdo->exec("UPDATE solicitudes SET estado = 'suprimida' WHERE radicado = '" . self::A . "'");
        $pdo->exec("UPDATE solicitudes SET mensaje = NULL WHERE radicado = '" . self::B . "'");

        $this->assertSame([self::AHORA, self::AHORA], [self::fecha(self::A), self::fecha(self::B)]);
    }

    public function testSuprimirYBorrarVencidaSiguenIgualConLaFechaDeLaBase(): void
    {
        $pdo = self::enMomento(Soporte::pdoSitio());
        self::solicitud($pdo, self::A);
        self::solicitud($pdo, self::B);
        // El reloj de PHP va un año adelantado: la fecha que queda es la de la base.
        $reloj = new RelojFijo(RelojFijo::utc('2027-06-15 15:00:00'));
        $comando = new ComandoTitular(new Titular($pdo, $reloj), 'PH', new Vencimientos($pdo, $reloj, 'PH', ['solicitudes' => 3]));

        $suprimir = $comando->ejecutar('cli', ['suprimir', self::A, '--canal', 'correo', '--atendio', 'Juan']);
        $vencida = $comando->ejecutar('cli', ['borrar-vencida', self::B, '--atendio', 'Juan', '--plazo', '3']);

        $this->assertSame('Solicitud ' . self::A . " suprimida.\n", $suprimir['salida']);
        $this->assertSame('Solicitud ' . self::B . " borrada por plazo (3 años).\n", $vencida['salida']);
        foreach (Soporte::pdoAdmin()->query('SELECT * FROM solicitudes')->fetchAll() as $fila) {
            $this->assertSame([null, null, null], [$fila['nombre'], $fila['telefono'], $fila['mensaje']]);
            $this->assertSame(['suprimida', self::AHORA], [$fila['estado'], $fila['suprimida_utc']]);
        }
        $this->assertSame([self::A, self::B], self::conPrueba());
    }

    // --- Las migraciones, sobre una base que ya tenía datos ---

    /**
     * @return array<string, array{string, int}>
     */
    public static function cortes(): array
    {
        $casos = [];
        foreach (['utf8mb4', 'latin1'] as $juego) {
            foreach (range(0, 3) as $hechas) {
                $casos["{$juego}, cortada tras {$hechas} sentencias"] = [$juego, $hechas];
            }
        }

        return $casos;
    }

    #[DataProvider('cortes')]
    public function testNuncaQuedaSinCandadoNiCambiaLoGuardado(string $juego, int $hechas): void
    {
        $pdo = self::enMomento($this->migrada($juego, '001_tablas.sql', self::M002, '003_vencimiento.sql'));
        $migrador = new Migrador($pdo, $this->carpeta);
        self::solicitud($pdo, self::A);
        self::solicitud($pdo, self::B, 'suprimida', '2023-06-15 15:00:01');
        self::solicitud($pdo, self::C, 'suprimida', self::HACE_TRES);
        $pdo->exec(
            'INSERT INTO eventos_titular (radicado, tipo, fecha_utc, canal, atendido_por, detalle) '
            . "VALUES ('" . self::A . "', 'conservacion', '2026-01-02 15:00:00', 'interno', 'Juan', 'Señal')",
        );
        $pdo->exec("INSERT INTO conservar_solicitudes (radicado, hasta) VALUES ('" . self::A . "', '2030-01-01')");
        $filas = self::filas($pdo);

        $sentencias = self::sentencias(self::M004);
        $this->assertCount(3, $sentencias);
        $this->afirmarCandadoTotal($pdo, 'antes de la 004');
        foreach (array_slice($sentencias, 0, $hechas) as $i => $sentencia) {
            $pdo->exec($sentencia);
            $this->afirmarCandadoTotal($pdo, 'tras la sentencia ' . ($i + 1));
        }

        $this->agregar(self::M004);
        $vigilado = $this->vigilado(despues: fn (string $sql) => $this->afirmarCandadoTotal($pdo, "al completar: {$sql}"));
        $this->assertSame([self::M004], (new Migrador($vigilado, $this->carpeta))->aplicar());
        $this->afirmarCandadoTotal($pdo, 'con la 005 pendiente');
        $this->agregar(self::M005);
        $this->assertSame([self::M005], $migrador->aplicar());
        $this->assertSame([], $migrador->aplicar());

        foreach ([self::A, self::B] as $radicado) {
            $this->afirmarQueLaBaseLoRechaza($pdo, "DELETE FROM consentimientos WHERE radicado = '{$radicado}'", self::SIN_VENCER);
        }
        $this->afirmarQueLaBaseLoRechaza($pdo, 'UPDATE consentimientos SET publicidad = 1', 'consentimientos es solo de insercion');
        $this->assertSame($filas, self::filas($pdo));
        $disparadores = array_column($pdo->query('SHOW TRIGGERS')->fetchAll(), 'Trigger');
        sort($disparadores);
        $this->assertSame(
            ['consentimientos_antes_update', 'consentimientos_borrar_vencidos', 'solicitudes_fecha_supresion'],
            $disparadores,
        );
        $this->afirmarTablaDeConservadas($pdo);
        $this->assertSame(1, $pdo->exec("DELETE FROM consentimientos WHERE radicado = '" . self::C . "'"));
        $pdo->exec("UPDATE solicitudes SET estado = 'suprimida' WHERE radicado = '" . self::A . "'");
        $this->assertSame(
            self::AHORA,
            $pdo->query("SELECT suprimida_utc FROM solicitudes WHERE radicado = '" . self::A . "'")->fetchColumn(),
        );
    }

    // --- Repetir las migraciones, con los disparadores ya puestos ---

    /**
     * @return array<string, array{string, bool, int}>
     */
    public static function repeticiones(): array
    {
        $casos = [];
        foreach ([self::M002 => 2, self::M004 => 3] as $migracion => $sentencias) {
            foreach (['sin' => false, 'con' => true] as $texto => $conLa005) {
                foreach (range(0, $sentencias) as $hechas) {
                    $casos["{$migracion}, {$texto} la 005, cortada tras {$hechas}"] = [$migracion, $conLa005, $hechas];
                }
            }
        }

        return $casos;
    }

    #[DataProvider('repeticiones')]
    public function testRepetirUnaMigracionNuncaQuitaUnDisparador(string $migracion, bool $conLa005, int $hechas): void
    {
        $this->assertCount($migracion === self::M002 ? 2 : 3, self::sentencias($migracion));
        $pdo = $this->migrada('utf8mb4', '001_tablas.sql', self::M002, '003_vencimiento.sql', self::M004, ...($conLa005 ? [self::M005] : []));
        $antes = self::disparadores($pdo);
        $this->assertCount($conLa005 ? 3 : 4, $antes);
        $siguen = fn (string $sql) => $this->afirmarQueSiguen($antes, $pdo, "tras {$sql}");

        // Falla una sola vez: la sentencia que sigue a las hechas o, tras la última, la anotación.
        $llamadas = 0;
        $cortado = $this->vigilado(
            antes: function (string $sql) use (&$llamadas, $hechas): void {
                if (str_contains($sql, 'EXISTS migraciones ')) {
                    return;
                }
                $llamadas += 1;
                if ($llamadas === $hechas + 1) {
                    $error = new PDOException('SQLSTATE[HY000]: General error: 1419 simulado');
                    $error->errorInfo = ['HY000', 1419, 'simulado'];
                    throw $error;
                }
            },
            despues: $siguen,
        );
        self::olvidar($pdo, $migracion);
        $mensaje = '';
        try {
            (new Migrador($cortado, $this->carpeta))->aplicar();
        } catch (RuntimeException $excepcion) {
            $mensaje = $excepcion->getMessage();
        }
        $this->assertStringContainsString($migracion, $mensaje);
        $this->assertStringContainsString('1419 simulado', $mensaje);
        $this->assertNotContains($migracion, self::anotadas($pdo));
        $this->afirmarQueSiguen($antes, $pdo, 'tras el corte');

        foreach (['la primera', 'la segunda'] as $vez) {
            self::olvidar($pdo, $migracion);
            $this->assertSame([$migracion], (new Migrador($this->vigilado(despues: $siguen), $this->carpeta))->aplicar(), $vez);
            $this->afirmarQueSiguen($antes, $pdo, $vez);
        }
    }

    /**
     * @return array<string, array{list<string>, bool}>
     */
    public static function faltantes(): array
    {
        $todos = ['consentimientos_antes_update', 'consentimientos_borrar_vencidos', 'solicitudes_fecha_supresion'];
        $casos = [];
        foreach (['' => false, ', y sobra el total' => true] as $texto => $sobraElTotal) {
            $casos["ninguno{$texto}"] = [[], $sobraElTotal];
            $casos["los tres{$texto}"] = [$todos, $sobraElTotal];
            foreach ($todos as $uno) {
                $casos["{$uno}{$texto}"] = [[$uno], $sobraElTotal];
            }
        }

        return $casos;
    }

    /**
     * Lo que dice servidor/README.md para reponer un disparador.
     *
     * @param list<string> $faltan
     */
    #[DataProvider('faltantes')]
    public function testOlvidarLasTresPoneLosQueFaltanYNoTocaLosDemas(array $faltan, bool $sobraElTotal): void
    {
        $pdo = $this->migrada('utf8mb4', '001_tablas.sql', self::M002, '003_vencimiento.sql', self::M004, self::M005);
        $todos = self::disparadores($pdo);
        foreach ($faltan as $disparador) {
            $pdo->exec("DROP TRIGGER {$disparador}");
        }
        $quedan = self::disparadores($pdo);
        $this->assertCount(3 - count($faltan), $quedan);
        if ($sobraElTotal) {
            $pdo->exec(self::sentencias(self::M002)[1]);
            $this->assertArrayHasKey('consentimientos_antes_delete', self::disparadores($pdo));
        }

        self::olvidar($pdo, self::M002, self::M004, self::M005);
        $vigilado = $this->vigilado(despues: function (string $sql) use ($quedan, $pdo, $sobraElTotal): void {
            $this->afirmarQueSiguen($quedan, $pdo, "tras {$sql}");
            if ($sobraElTotal) {
                $deBorrado = ['consentimientos_antes_delete' => 1, 'consentimientos_borrar_vencidos' => 1];
                $this->assertNotEmpty(array_intersect_key(self::disparadores($pdo), $deBorrado), "sin candado tras {$sql}");
            }
        });
        $this->assertSame([self::M002, self::M004, self::M005], (new Migrador($vigilado, $this->carpeta))->aplicar());

        $final = self::disparadores($pdo);
        $this->afirmarQueSiguen($quedan, $pdo, 'al final');
        $sinFecha = static fn (array $disparador): array => ['Created' => null] + $disparador;
        $this->assertSame(array_map($sinFecha, $todos), array_map($sinFecha, $final));
    }

    #[DataProvider('conDisparadores')]
    public function testElArchivoCorridoAManoSeDetieneEnElPrimerDisparador(string $migracion): void
    {
        $pdo = $this->migrada('utf8mb4', '001_tablas.sql', self::M002, '003_vencimiento.sql', self::M004, self::M005);
        $antes = self::disparadores($pdo);
        $error = null;
        try {
            foreach (self::sentencias($migracion) as $sentencia) {
                $pdo->exec($sentencia);
            }
        } catch (PDOException $excepcion) {
            $error = $excepcion;
        }

        $this->assertSame(1359, $error?->errorInfo[1]);
        $this->assertSame($antes, self::disparadores($pdo));
    }

    /**
     * @return array<string, array{string}>
     */
    public static function conDisparadores(): array
    {
        return ['la 002' => [self::M002], 'la 004' => [self::M004]];
    }

    /**
     * @return array<string, array{string, string}>
     */
    public static function otrosErrores(): array
    {
        return [
            'una tabla que ya existe' => ['CREATE TABLE solicitudes (id INT)', '1050'],
            'un disparador sobre una tabla que no existe' => [
                'CREATE TRIGGER otro BEFORE DELETE ON no_existe FOR EACH ROW SET @a = 1',
                '1146',
            ],
        ];
    }

    #[DataProvider('otrosErrores')]
    public function testCualquierOtroErrorDetieneLaMigracion(string $sentencia, string $codigo): void
    {
        $pdo = $this->migrada('utf8mb4', '001_tablas.sql');
        file_put_contents("{$this->carpeta}/002_falla.sql", "{$sentencia};\nCREATE TABLE no_debe_existir (id INT);\n");
        $mensaje = '';
        try {
            (new Migrador($pdo, $this->carpeta))->aplicar();
        } catch (RuntimeException $excepcion) {
            $mensaje = $excepcion->getMessage();
        }

        $this->assertStringContainsString('Fallo la migración 002_falla.sql: ', $mensaje);
        $this->assertStringContainsString($codigo, $mensaje);
        $this->assertSame(['001_tablas.sql'], self::anotadas($pdo));
        $this->assertSame([], $pdo->query("SHOW TABLES LIKE 'no_debe_existir'")->fetchAll());
    }

    /** Una base aparte con esas migraciones aplicadas, que quedan en la carpeta. */
    private function migrada(string $juego, string ...$archivos): PDO
    {
        self::root()->exec('CREATE DATABASE ' . self::BASE . " CHARACTER SET {$juego}");
        $pdo = self::root(self::BASE);
        $this->carpeta = sys_get_temp_dir() . '/migraciones-' . bin2hex(random_bytes(5));
        mkdir($this->carpeta);
        $this->agregar(...$archivos);
        $this->assertSame($archivos, (new Migrador($pdo, $this->carpeta))->aplicar());

        return $pdo;
    }

    /**
     * Otra conexión a esa base, que avisa antes y después de cada sentencia. También
     * avisa después de una que falló.
     *
     * @param (callable(string): void)|null $antes
     * @param (callable(string): void)|null $despues
     */
    private function vigilado(?callable $antes = null, ?callable $despues = null): PDO
    {
        $config = Soporte::config()['base_datos'];
        $pdo = new class ("mysql:host={$config['host']};port={$config['puerto']};dbname=" . self::BASE . ';charset=utf8mb4', 'root', 'root_pruebas', [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_EMULATE_PREPARES => false,
        ]) extends PDO {
            public ?\Closure $antes = null;

            public ?\Closure $despues = null;

            public function exec(string $statement): int|false
            {
                ($this->antes)($statement);
                try {
                    return parent::exec($statement);
                } finally {
                    ($this->despues)($statement);
                }
            }

            public function prepare(string $query, array $options = []): \PDOStatement|false
            {
                ($this->antes)($query);

                return parent::prepare($query, $options);
            }
        };
        $nada = static function (string $sql): void {
        };
        $pdo->antes = ($antes ?? $nada)(...);
        $pdo->despues = ($despues ?? $nada)(...);

        return $pdo;
    }

    /**
     * Con la fecha en que se creó cada uno: quitarlo y volver a ponerlo se nota.
     *
     * @return array<string, array<string, mixed>>
     */
    private static function disparadores(PDO $pdo): array
    {
        $disparadores = array_column($pdo->query('SHOW TRIGGERS')->fetchAll(), null, 'Trigger');
        ksort($disparadores);

        return $disparadores;
    }

    /**
     * @param array<string, array<string, mixed>> $antes
     */
    private function afirmarQueSiguen(array $antes, PDO $pdo, string $momento): void
    {
        $this->assertSame($antes, array_intersect_key(self::disparadores($pdo), $antes), $momento);
    }

    private static function olvidar(PDO $pdo, string ...$migraciones): void
    {
        foreach ($migraciones as $migracion) {
            $pdo->prepare('DELETE FROM migraciones WHERE nombre = ?')->execute([$migracion]);
        }
    }

    /**
     * @return list<string>
     */
    private static function anotadas(PDO $pdo): array
    {
        return $pdo->query('SELECT nombre FROM migraciones ORDER BY nombre')->fetchAll(PDO::FETCH_COLUMN);
    }

    private function agregar(string ...$archivos): void
    {
        foreach ($archivos as $archivo) {
            copy(self::MIGRACIONES . "/{$archivo}", "{$this->carpeta}/{$archivo}");
        }
    }

    /** Hasta la 005 no se borra ninguna, tampoco la que ya venció. */
    private function afirmarCandadoTotal(PDO $pdo, string $momento): void
    {
        foreach ([self::A, self::B, self::C] as $radicado) {
            $this->afirmarQueLaBaseLoRechaza(
                $pdo,
                "DELETE FROM consentimientos WHERE radicado = '{$radicado}'",
                'consentimientos es solo de insercion',
                "{$momento}, {$radicado}",
            );
        }
    }

    /**
     * @return array<string, list<array<string, mixed>>>
     */
    private static function filas(PDO $pdo): array
    {
        $filas = [];
        foreach (['solicitudes', 'consentimientos', 'eventos_titular', 'conservar_solicitudes'] as $tabla) {
            $filas[$tabla] = $pdo->query("SELECT * FROM {$tabla} ORDER BY 1")->fetchAll();
        }

        return $filas;
    }

    /**
     * @return list<string>
     */
    private static function sentencias(string $migracion): array
    {
        $sql = (string) preg_replace('/^--.*$/m', '', (string) file_get_contents(self::MIGRACIONES . "/{$migracion}"));

        return array_values(array_filter(array_map(trim(...), preg_split('/;\s*$/m', $sql) ?: [])));
    }

    private function afirmarTablaDeConservadas(PDO $pdo): void
    {
        $columnas = $pdo->query(
            'SELECT column_name AS columna, column_type AS tipo, is_nullable AS nula, character_set_name AS juego '
            . "FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = 'conservar_pruebas' ORDER BY 1",
        )->fetchAll();
        $this->assertSame([
            ['columna' => 'hasta', 'tipo' => 'date', 'nula' => 'NO', 'juego' => null],
            ['columna' => 'radicado', 'tipo' => 'varchar(20)', 'nula' => 'NO', 'juego' => 'utf8mb4'],
        ], $columnas);
        $guardar = "INSERT INTO conservar_pruebas (radicado, hasta) VALUES ('%s', '2030-01-01')";
        $pdo->exec(sprintf($guardar, self::A));
        foreach ([self::A => 'Duplicate', 'PH-20190101-0009' => 'fk_conservar_prueba_radicado'] as $radicado => $texto) {
            $error = null;
            try {
                $pdo->exec(sprintf($guardar, $radicado));
            } catch (PDOException $excepcion) {
                $error = $excepcion;
            }
            $this->assertSame('23000', $error?->getCode(), $radicado);
            $this->assertStringContainsString($texto, $error->getMessage());
        }
    }
}
