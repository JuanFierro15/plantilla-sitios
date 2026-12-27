<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use DateTimeImmutable;
use DateTimeZone;
use PDO;
use PDOException;
use Pharos\Formulario\ComandoTitular;
use Pharos\Formulario\Conexion;
use Pharos\Formulario\ControladorSolicitud;
use Pharos\Formulario\Migrador;
use Pharos\Formulario\NotificadorNulo;
use Pharos\Formulario\Titular;
use Pharos\Formulario\Vencimientos;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Los comandos de las vencidas con titular.php y su config.php, dos comandos a
 * la vez, y la migración 003 sobre una base que ya tenía datos.
 */
final class VencimientosProcesoTest extends TestCase
{
    private const MIGRACIONES = '/home/sitio/migraciones';

    private const MIGRACION = '003_vencimiento.sql';

    private const BASE = 'sitio_vencimiento';

    private const A = 'PH-20010101-0001';

    private const B = 'PH-20010101-0002';

    private const BORRAR_A = ['borrar-vencida', self::A, '--atendio', 'Juan', '--plazo', '7'];

    private const FALTA_MIGRAR = ['codigo' => 1, 'salida' => '', 'error' => "titular: falta correr migrar.php.\n"];

    /** @var list<string> */
    private array $carpetas = [];

    protected function setUp(): void
    {
        Soporte::limpiarBase();
        $this->solicitud(self::A, '3000000001');
        $this->solicitud(self::B, '3000000002');
    }

    protected function tearDown(): void
    {
        foreach ($this->carpetas as $carpeta) {
            exec('rm -rf ' . escapeshellarg($carpeta));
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

    private function solicitud(string $radicado, string $telefono, ?PDO $pdo = null): void
    {
        ($pdo ?? Soporte::pdoAdmin())->prepare(
            'INSERT INTO solicitudes (radicado, creada_utc, tipo, servicio, nombre, telefono, mensaje) '
            . "VALUES (?, '2001-01-01 15:00:00', 'cotizacion', 'agora', 'Ana Pérez', ?, 'Mensaje')",
        )->execute([$radicado, $telefono]);
    }

    /**
     * @return array<string, list<array<string, mixed>>>
     */
    private static function filas(PDO $pdo): array
    {
        $filas = [];
        foreach (['solicitudes', 'consentimientos', 'eventos_titular'] as $tabla) {
            $filas[$tabla] = $pdo->query("SELECT * FROM {$tabla} ORDER BY id")->fetchAll();
        }

        return $filas;
    }

    /**
     * Una copia de titular.php con otro config.php al lado.
     *
     * @param array<string, mixed> $cambios
     */
    private function instalar(array $cambios): string
    {
        $carpeta = sys_get_temp_dir() . '/titular-plazos-' . bin2hex(random_bytes(5));
        mkdir($carpeta . '/vendor', 0777, true);
        $this->carpetas[] = $carpeta;
        copy('/home/sitio/servidor-formulario/titular.php', $carpeta . '/titular.php');
        file_put_contents(
            $carpeta . '/vendor/autoload.php',
            "<?php\nreturn require '/home/sitio/servidor-formulario/vendor/autoload.php';\n",
        );
        file_put_contents(
            $carpeta . '/config.php',
            "<?php\n\nreturn " . var_export($cambios + Soporte::config(), true) . ";\n",
        );

        return $carpeta;
    }

    /**
     * @param list<string> $argumentos
     * @return array{proceso: resource, tubos: array<int, resource>}
     */
    private function iniciar(string $carpeta, array $argumentos): array
    {
        $proceso = proc_open(
            ['php', $carpeta . '/titular.php', ...$argumentos],
            [0 => ['file', '/dev/null', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $tubos,
        );
        $this->assertIsResource($proceso);

        return ['proceso' => $proceso, 'tubos' => $tubos];
    }

    /**
     * @param array{proceso: resource, tubos: array<int, resource>} $iniciado
     * @return array{codigo: int, salida: string, error: string}
     */
    private function terminar(array $iniciado): array
    {
        $salida = (string) stream_get_contents($iniciado['tubos'][1]);
        $error = (string) stream_get_contents($iniciado['tubos'][2]);

        return ['codigo' => proc_close($iniciado['proceso']), 'salida' => $salida, 'error' => $error];
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    private function correr(string $carpeta, array $argumentos): array
    {
        return $this->terminar($this->iniciar($carpeta, $argumentos));
    }

    public function testTitularPhpUsaLosPlazosDeSuConfig(): void
    {
        $carpeta = $this->instalar(['plazos_anios' => ['solicitudes' => 7, 'reclamos' => 3]]);

        $lista = $this->correr($carpeta, ['vencidas']);
        $this->assertSame(0, $lista['codigo'], $lista['error']);
        $this->assertSame(
            "Plazos: solicitudes 7 años; reclamos 3 años; prueba sin definir.\n"
            . "Se pueden borrar, después de mirarlas:\n"
            . self::A . "  llegó 2001-01-01  último contacto 2001-01-01  venció 2008-01-01  cotizacion  agora\n"
            . self::B . "  llegó 2001-01-01  último contacto 2001-01-01  venció 2008-01-01  cotizacion  agora\n",
            $lista['salida'],
        );
        $this->assertSame(
            ['codigo' => 0, 'salida' => 'Solicitud ' . self::A . " borrada por plazo (7 años).\n", 'error' => ''],
            $this->correr($carpeta, self::BORRAR_A),
        );
    }

    public function testSinUnPlazoValidoSoloSeDetienenLosDosComandosNuevos(): void
    {
        $noValidos = [
            [[], 'solicitudes'],
            [['plazos_anios' => ['solicitudes' => null, 'reclamos' => null]], 'solicitudes'],
            [['plazos_anios' => 7], 'solicitudes'],
            [['plazos_anios' => ['solicitudes' => 7, 'reclamos' => 21]], 'reclamos'],
        ];
        $cuerpo = json_encode(Soporte::payload(), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        foreach ($noValidos as $i => [$cambios, $clave]) {
            $carpeta = $this->instalar($cambios);
            $antes = self::filas(Soporte::pdoAdmin());
            $error = "titular: configuracion invalida: plazos_anios.{$clave}.\n";
            foreach ([['vencidas'], self::BORRAR_A] as $argumentos) {
                $this->assertSame(
                    ['codigo' => 1, 'salida' => '', 'error' => $error],
                    $this->correr($carpeta, $argumentos),
                );
            }
            $this->assertSame($antes, self::filas(Soporte::pdoAdmin()));

            $this->solicitud("PH-20010102-000{$i}", '3000000003');
            $suprimir = ['suprimir', "PH-20010102-000{$i}", '--canal', 'correo', '--atendio', 'Juan'];
            $this->assertSame(0, $this->correr($carpeta, $suprimir)['codigo']);
            $evento = ['evento', 'consulta', '--canal', 'correo', '--atendio', 'Juan'];
            $this->assertSame(0, $this->correr($carpeta, $evento)['codigo']);
            $buscar = $this->correr($carpeta, ['buscar', '3000000001']);
            $this->assertSame(self::A . "  2001-01-01 10:00  cotizacion  agora  nueva\n", $buscar['salida']);

            $controlador = new ControladorSolicitud(
                $cambios + Soporte::config(),
                new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
                new NotificadorNulo(),
            );
            $this->assertSame(201, $controlador->manejar(Soporte::servidorValido(), $cuerpo)->estado);
        }
    }

    public function testUnEventoQueEntraPrimeroFrenaElBorradoQueEsperaba(): void
    {
        $carpeta = $this->instalar(['plazos_anios' => ['solicitudes' => 7]]);
        $primera = Soporte::pdoSitio();
        $primera->beginTransaction();
        $primera->query("SELECT id FROM solicitudes WHERE radicado = '" . self::A . "' FOR UPDATE")->fetchAll();
        $hoy = gmdate('Y-m-d H:i:s');
        $primera->exec(
            'INSERT INTO eventos_titular (radicado, tipo, fecha_utc, canal, atendido_por) '
            . "VALUES ('" . self::A . "', 'consulta', '{$hoy}', 'correo', 'Miguel')",
        );

        $borrado = $this->iniciar($carpeta, self::BORRAR_A);
        try {
            $this->assertTrue($this->algunoEspera(), 'El borrado no esperó a la otra transacción');
            // Mientras tanto entran los envíos y se trabaja en las demás.
            $this->assertSame(201, Soporte::peticion('POST', Soporte::payload())['status']);
            $otra = $this->correr($carpeta, ['borrar-vencida', self::B, '--atendio', 'Juan', '--plazo', '7']);
            $this->assertSame(0, $otra['codigo'], $otra['error']);
            $this->assertTrue(proc_get_status($borrado['proceso'])['running']);
        } finally {
            $primera->commit();
            $resultado = $this->terminar($borrado);
        }

        $this->assertStringStartsWith('No se borró nada: ' . self::A . ' no ha vencido.', $resultado['error']);
        $filas = self::filas(Soporte::pdoAdmin());
        $this->assertSame('Ana Pérez', $filas['solicitudes'][0]['nombre']);
        $this->assertSame([self::A, self::B], array_column($filas['eventos_titular'], 'radicado'));
    }

    /**
     * `conservar` ya leyó la fecha de A y todavía no escribe cuando el borrado
     * de B va a alargarla.
     */
    #[DataProvider('fechasAnteriores')]
    public function testElBorradoDeOtraEsperaAQueConservarTermine(?string $anterior): void
    {
        $bogota = new DateTimeZone('America/Bogota');
        $contacto = new DateTimeImmutable('-5 years', $bogota);
        $alargada = $contacto->setTime(0, 0)->modify('+7 years')->modify('+1 day')->format('Y-m-d');
        $pedida = (new DateTimeImmutable('+30 days', $bogota))->format('Y-m-d');
        $admin = Soporte::pdoAdmin();
        $admin->prepare("UPDATE solicitudes SET telefono = '3000000001', creada_utc = ?")
            ->execute([$contacto->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s')]);
        $admin->exec("UPDATE solicitudes SET tipo = 'pqr' WHERE radicado = '" . self::B . "'");
        if ($anterior !== null) {
            $admin->prepare('INSERT INTO conservar_solicitudes (radicado, hasta) VALUES (?, ?)')
                ->execute([self::A, (new DateTimeImmutable($anterior, $bogota))->format('Y-m-d')]);
        }
        $carpeta = $this->instalar(['plazos_anios' => ['solicitudes' => 7, 'reclamos' => 3]]);
        $admin->exec(
            'CREATE TRIGGER prueba_pausa BEFORE INSERT ON conservar_solicitudes FOR EACH ROW '
            . "SET @pausa = IF(NEW.hasta = '{$pedida}', SLEEP(5), 0)",
        );
        $iniciados = [];
        try {
            $iniciados[] = $this->iniciar(
                $carpeta,
                ['conservar', self::A, '--hasta', $pedida, '--atendio', 'Juan', '--detalle', 'Es cliente'],
            );
            $this->assertTrue(
                $this->aparece("information_schema.processlist WHERE state = 'User sleep'"),
                'conservar no llegó a la pausa',
            );
            $iniciados[] = $this->iniciar($carpeta, ['borrar-vencida', self::B, '--atendio', 'Juan', '--plazo', '3']);
            $this->assertTrue($this->algunoEspera(), 'El borrado no esperó a conservar');
            $this->assertTrue(proc_get_status($iniciados[0]['proceso'])['running']);
        } finally {
            // Aunque falle algo, ninguno sigue corriendo en la prueba siguiente.
            $terminados = array_map($this->terminar(...), $iniciados);
            $admin->exec('DROP TRIGGER prueba_pausa');
        }
        [$conservada, $borrada] = $terminados;

        $this->assertSame(
            ['codigo' => 0, 'salida' => 'Solicitud ' . self::A . ": se conserva hasta {$pedida}.\n", 'error' => ''],
            $conservada,
        );
        $this->assertSame(
            ['codigo' => 0, 'salida' => 'Solicitud ' . self::B . " borrada por plazo (3 años).\n", 'error' => ''],
            $borrada,
        );
        // Los eventos quedan en el orden en que pasaron: primero la fecha pedida.
        $this->assertSame(
            [[self::A, 'conservacion'], [self::A, 'conservacion'], [self::B, 'vencimiento']],
            array_map(
                static fn (array $evento): array => [$evento['radicado'], $evento['tipo']],
                self::filas($admin)['eventos_titular'],
            ),
        );
        $this->assertSame(
            [['radicado' => self::A, 'hasta' => $alargada]],
            $admin->query('SELECT * FROM conservar_solicitudes')->fetchAll(),
        );
    }

    /**
     * A tiene una fecha mal escrita y el borrado de B necesita otra. En los dos
     * órdenes el segundo espera al primero, y la fecha del borrado no se pierde.
     */
    #[DataProvider('ordenes')]
    public function testCorregirYBorrarOtraALaVezNoPierdeLaFecha(bool $primeroCorregir): void
    {
        $bogota = new DateTimeZone('America/Bogota');
        $contacto = new DateTimeImmutable('-5 years', $bogota);
        $alargada = $contacto->setTime(0, 0)->modify('+7 years')->modify('+1 day')->format('Y-m-d');
        $buena = (new DateTimeImmutable('+30 days', $bogota))->format('Y-m-d');
        $mala = (new DateTimeImmutable('+10 years', $bogota))->format('Y-m-d');
        $admin = Soporte::pdoAdmin();
        $admin->prepare("UPDATE solicitudes SET telefono = '3000000001', creada_utc = ?")
            ->execute([$contacto->setTimezone(new DateTimeZone('UTC'))->format('Y-m-d H:i:s')]);
        $admin->exec("UPDATE solicitudes SET tipo = 'pqr' WHERE radicado = '" . self::B . "'");
        $carpeta = $this->instalar(['plazos_anios' => ['solicitudes' => 7, 'reclamos' => 3]]);
        $quien = ['--atendio', 'Juan', '--detalle', 'Es cliente'];
        $escrita = $this->correr($carpeta, ['conservar', self::A, '--hasta', $mala, ...$quien, '--confirmar-anios', '10']);
        $this->assertSame(0, $escrita['codigo'], $escrita['error']);

        $corregir = fn (string $hasta): array => ['conservar', self::A, '--hasta', $hasta, '--corrige', $mala, ...$quien];
        $ordenes = [$corregir($buena), ['borrar-vencida', self::B, '--atendio', 'Juan', '--plazo', '3']];
        // El primero se detiene con la solicitud A bloqueada y sin terminar.
        $admin->exec($primeroCorregir
            ? 'CREATE TRIGGER prueba_pausa BEFORE UPDATE ON conservar_solicitudes FOR EACH ROW '
                . "SET @pausa = IF(NEW.hasta = '{$buena}', SLEEP(5), 0)"
            : 'CREATE TRIGGER prueba_pausa BEFORE INSERT ON eventos_titular FOR EACH ROW '
                . "SET @pausa = IF(NEW.detalle LIKE '%, por otra borrada: %', SLEEP(5), 0)");
        $iniciados = [];
        try {
            $iniciados[] = $this->iniciar($carpeta, $ordenes[$primeroCorregir ? 0 : 1]);
            $this->assertTrue(
                $this->aparece("information_schema.processlist WHERE state = 'User sleep'"),
                'El primero no llegó a la pausa',
            );
            $iniciados[] = $this->iniciar($carpeta, $ordenes[$primeroCorregir ? 1 : 0]);
            $this->assertTrue($this->algunoEspera(), 'El segundo no esperó al primero');
            $this->assertTrue(proc_get_status($iniciados[0]['proceso'])['running']);
        } finally {
            $terminados = array_map($this->terminar(...), $iniciados);
            $admin->exec('DROP TRIGGER prueba_pausa');
        }
        [$corregida, $borrada] = $primeroCorregir ? $terminados : array_reverse($terminados);

        $this->assertSame(
            ['codigo' => 0, 'salida' => 'Solicitud ' . self::B . " borrada por plazo (3 años).\n", 'error' => ''],
            $borrada,
        );
        $guardada = fn (): mixed => $admin->query('SELECT radicado, hasta FROM conservar_solicitudes')->fetchAll();
        if ($primeroCorregir) {
            $this->assertSame(0, $corregida['codigo'], $corregida['error']);
            $this->assertSame([['radicado' => self::A, 'hasta' => $alargada]], $guardada());

            return;
        }
        $this->assertSame(
            [
                'codigo' => 5,
                'salida' => '',
                'error' => 'No se cambió nada: ' . self::A . " debe conservarse hasta {$alargada}, por otro evento: "
                    . "se borró otra solicitud de la misma persona\n",
            ],
            $corregida,
        );
        $this->assertSame([['radicado' => self::A, 'hasta' => $mala]], $guardada());
        $this->assertSame(0, $this->correr($carpeta, $corregir($alargada))['codigo']);
        $this->assertSame([['radicado' => self::A, 'hasta' => $alargada]], $guardada());
    }

    /**
     * @return array<string, array{bool}>
     */
    public static function ordenes(): array
    {
        return ['primero la corrección' => [true], 'primero el borrado' => [false]];
    }

    /**
     * @return array<string, array{string|null}>
     */
    public static function fechasAnteriores(): array
    {
        return ['sin fecha anterior' => [null], 'con una menor' => ['+10 days']];
    }

    private function algunoEspera(): bool
    {
        return $this->aparece("information_schema.innodb_trx WHERE trx_state = 'LOCK WAIT'");
    }

    private function aparece(string $desde): bool
    {
        $root = self::root();
        for ($intento = 0; $intento < 100; $intento += 1) {
            $esperan = $root->query("SELECT COUNT(*) FROM {$desde}")->fetchColumn();
            if ((int) $esperan > 0) {
                return true;
            }
            usleep(100_000);
        }

        return false;
    }

    public function testConLaBaseAnteriorSoloFaltanLosTresComandosNuevos(): void
    {
        $carpeta = $this->instalar(['plazos_anios' => ['solicitudes' => 7]]);
        $admin = Soporte::pdoAdmin();
        try {
            $admin->exec('DROP TABLE conservar_solicitudes');
            $admin->exec(
                'ALTER TABLE eventos_titular MODIFY tipo '
                . "ENUM('revocacion', 'baja-publicidad', 'supresion', 'consulta', 'reclamo') NOT NULL",
            );
            $antes = self::filas($admin);

            $this->assertSame(self::FALTA_MIGRAR, $this->correr($carpeta, ['vencidas']));
            $this->assertSame(self::FALTA_MIGRAR, $this->correr($carpeta, self::BORRAR_A));
            $conservar = ['conservar', self::A, '--hasta', gmdate('Y-m-d', strtotime('+30 days')), '--atendio', 'Juan', '--detalle', 'Es cliente'];
            $this->assertSame(self::FALTA_MIGRAR, $this->correr($carpeta, $conservar));
            $this->assertSame($antes, self::filas($admin));

            $this->assertSame(201, Soporte::peticion('POST', Soporte::payload())['status']);
            $suprimir = ['suprimir', self::A, '--canal', 'correo', '--atendio', 'Juan'];
            $this->assertSame(0, $this->correr($carpeta, $suprimir)['codigo']);
            $evento = ['evento', 'baja-publicidad', '--radicado', self::B, '--canal', 'correo', '--atendio', 'Juan'];
            $this->assertSame(0, $this->correr($carpeta, $evento)['codigo']);
            $this->assertStringContainsString(self::B, $this->correr($carpeta, ['buscar', '3000000002'])['salida']);
        } finally {
            $admin->prepare('DELETE FROM migraciones WHERE nombre = ?')->execute([self::MIGRACION]);
            (new Migrador($admin, self::MIGRACIONES))->aplicar();
        }
    }

    public function testOtraTablaQueFaltaSigueSiendoUnErrorInterno(): void
    {
        $carpeta = $this->instalar(['plazos_anios' => ['solicitudes' => 7]]);
        $admin = Soporte::pdoAdmin();
        $admin->exec('RENAME TABLE eventos_titular TO eventos_guardados');
        try {
            $resultado = $this->correr($carpeta, ['vencidas']);
        } finally {
            $admin->exec('RENAME TABLE eventos_guardados TO eventos_titular');
        }

        $this->assertSame(['codigo' => 1, 'salida' => '', 'error' => "titular: error interno.\n"], $resultado);
    }

    public function testNoPoderLeerLaTablaNuevaNoSeConfundeConQueFalte(): void
    {
        $root = self::root();
        $root->exec("DROP USER IF EXISTS 'sitio_corto'@'%'");
        $root->exec("CREATE USER 'sitio_corto'@'%' IDENTIFIED BY 'clave_corta_pruebas'");
        try {
            // UPDATE deja bloquear la solicitud: `conservar` llega hasta la tabla nueva.
            $root->exec("GRANT SELECT, UPDATE ON sitio.solicitudes TO 'sitio_corto'@'%'");
            $root->exec("GRANT SELECT ON sitio.eventos_titular TO 'sitio_corto'@'%'");
            $pdo = Conexion::crear(
                ['usuario' => 'sitio_corto', 'contrasena' => 'clave_corta_pruebas'] + Soporte::config()['base_datos'],
            );
            $reloj = new RelojFijo(RelojFijo::utc('2026-06-15 15:00:00'));
            $vencimientos = new Vencimientos($pdo, $reloj, 'PH', ['solicitudes' => 7]);
            $comando = new ComandoTitular(new Titular($pdo, $reloj), 'PH', $vencimientos);
            $conservar = ['conservar', self::A, '--hasta', '2027-06-14', '--atendio', 'Juan', '--detalle', 'Es cliente'];
            $errores = ['vencidas' => null, 'conservar' => null];
            foreach ([['vencidas'], $conservar] as $argumentos) {
                try {
                    $comando->ejecutar('cli', $argumentos);
                } catch (PDOException $excepcion) {
                    $errores[$argumentos[0]] = $excepcion;
                }
            }
        } finally {
            $root->exec("DROP USER 'sitio_corto'@'%'");
        }

        foreach ($errores as $nombre => $error) {
            $this->assertSame('42000', $error?->getCode(), $nombre);
            $this->assertStringContainsString('conservar_solicitudes', $error->getMessage(), $nombre);
        }
    }

    // --- La migración 003 ---

    /**
     * @return array<string, array{string, int}>
     */
    public static function bases(): array
    {
        $casos = [];
        foreach (['utf8mb4', 'latin1'] as $juego) {
            foreach ([0, 1, 2] as $hechas) {
                $casos["{$juego}, cortada tras {$hechas} sentencias"] = [$juego, $hechas];
            }
        }

        return $casos;
    }

    #[DataProvider('bases')]
    public function testLaMigracionSeCompletaSinCambiarNadaDeLoGuardado(string $juego, int $hechas): void
    {
        self::root()->exec('CREATE DATABASE ' . self::BASE . " CHARACTER SET {$juego}");
        $pdo = self::root(self::BASE);
        $anteriores = sys_get_temp_dir() . '/migraciones-' . bin2hex(random_bytes(5));
        mkdir($anteriores);
        $this->carpetas[] = $anteriores;
        foreach (['001_tablas.sql', '002_disparadores_consentimientos.sql'] as $archivo) {
            copy(self::MIGRACIONES . "/{$archivo}", "{$anteriores}/{$archivo}");
        }
        (new Migrador($pdo, $anteriores))->aplicar();
        // Sin las que llegaron después: aquí se prueba solo la 003.
        $hastaLa003 = "{$anteriores}/con-003";
        mkdir($hastaLa003);
        foreach (['001_tablas.sql', '002_disparadores_consentimientos.sql', self::MIGRACION] as $archivo) {
            copy(self::MIGRACIONES . "/{$archivo}", "{$hastaLa003}/{$archivo}");
        }
        $this->solicitud(self::A, '3000000001', $pdo);
        $this->solicitud(self::B, '3000000002', $pdo);
        $pdo->exec(
            'INSERT INTO consentimientos (radicado, creado_utc, ip, user_agent, pagina_url, terminos_version, '
            . 'terminos_huella, terminos_texto, datos_version, datos_huella, datos_texto, obligatorias_marcadas, '
            . "publicidad, publicidad_texto, metodo) VALUES ('" . self::A . "', '2001-01-01 15:00:00', '127.0.0.1', "
            . "'Agente', 'https://pharos.example/', 1, 'a', 'Términos', 1, 'b', 'Datos', 1, 0, 'Publicidad', 'web')",
        );
        foreach (['revocacion', 'baja-publicidad', 'supresion', 'consulta', 'reclamo'] as $tipo) {
            $pdo->exec(
                'INSERT INTO eventos_titular (radicado, tipo, fecha_utc, canal, atendido_por, detalle) '
                . "VALUES ('" . self::A . "', '{$tipo}', '2001-01-02 15:00:00', 'correo', 'Juan', 'Llamó')",
            );
        }
        $filas = self::filas($pdo);
        $disparadores = $pdo->query('SHOW TRIGGERS')->fetchAll();
        $this->assertCount(2, $disparadores);

        // Lo que alcanzó a hacer antes de cortarse, sin quedar anotada.
        $sentencias = $this->sentencias();
        $this->assertCount(2, $sentencias);
        foreach (array_slice($sentencias, 0, $hechas) as $sentencia) {
            $pdo->exec($sentencia);
        }

        $migrador = new Migrador($pdo, $hastaLa003);
        $this->assertSame([self::MIGRACION], $migrador->aplicar());
        $this->assertSame([], $migrador->aplicar());
        $this->afirmarEsquema($pdo);
        $this->assertSame($filas, self::filas($pdo));
        $this->assertSame($disparadores, $pdo->query('SHOW TRIGGERS')->fetchAll());

        // Repetida con datos nuevos, tampoco los pierde.
        $pdo->exec("INSERT INTO conservar_solicitudes (radicado, hasta) VALUES ('" . self::A . "', '2030-01-01')");
        foreach (['vencimiento', 'conservacion'] as $tipo) {
            $pdo->exec(
                'INSERT INTO eventos_titular (radicado, tipo, fecha_utc, canal, atendido_por) '
                . "VALUES ('" . self::A . "', '{$tipo}', '2026-01-02 15:00:00', 'interno', 'Juan')",
            );
        }
        $filas = self::filas($pdo);
        $this->assertSame(['vencimiento', 'conservacion'], array_slice(array_column($filas['eventos_titular'], 'tipo'), 5));
        $pdo->prepare('DELETE FROM migraciones WHERE nombre = ?')->execute([self::MIGRACION]);
        $this->assertSame([self::MIGRACION], $migrador->aplicar());
        $this->afirmarEsquema($pdo);
        $this->assertSame($filas, self::filas($pdo));
        $this->assertSame(
            [['radicado' => self::A, 'hasta' => '2030-01-01']],
            $pdo->query('SELECT * FROM conservar_solicitudes')->fetchAll(),
        );

        foreach ([[self::A, '23000', 'Duplicate'], ['PH-20010101-0009', '23000', 'fk_conservar_radicado']] as [$radicado, $codigo, $texto]) {
            $error = null;
            try {
                $pdo->exec("INSERT INTO conservar_solicitudes (radicado, hasta) VALUES ('{$radicado}', '2030-01-01')");
            } catch (PDOException $excepcion) {
                $error = $excepcion;
            }
            $this->assertSame($codigo, $error?->getCode(), $radicado);
            $this->assertStringContainsString($texto, $error->getMessage());
        }
    }

    /**
     * @return list<string>
     */
    private function sentencias(): array
    {
        $sql = (string) preg_replace('/^--.*$/m', '', (string) file_get_contents(self::MIGRACIONES . '/' . self::MIGRACION));

        return array_values(array_filter(array_map(trim(...), preg_split('/;\s*$/m', $sql) ?: [])));
    }

    private function afirmarEsquema(PDO $pdo): void
    {
        $columnas = $pdo->query(
            "SELECT CONCAT(table_name, '.', column_name) AS columna, column_type AS tipo, "
            . 'is_nullable AS nula, character_set_name AS juego '
            . "FROM information_schema.columns WHERE table_schema = DATABASE() AND (table_name = 'conservar_solicitudes' "
            . "OR (table_name = 'eventos_titular' AND column_name = 'tipo')) ORDER BY 1",
        )->fetchAll();
        $this->assertSame(
            [
                ['columna' => 'conservar_solicitudes.hasta', 'tipo' => 'date', 'nula' => 'NO', 'juego' => null],
                ['columna' => 'conservar_solicitudes.radicado', 'tipo' => 'varchar(20)', 'nula' => 'NO', 'juego' => 'utf8mb4'],
                [
                    'columna' => 'eventos_titular.tipo',
                    'tipo' => "enum('revocacion','baja-publicidad','supresion','consulta','reclamo','vencimiento','conservacion')",
                    'nula' => 'NO',
                    'juego' => 'utf8mb4',
                ],
            ],
            $columnas,
        );
    }
}
