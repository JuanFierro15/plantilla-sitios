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

/**
 * La prueba de la autorización cuando vence: lo que muestran `vencidas` y
 * `borrar-prueba`, y `conservar` sobre una solicitud ya suprimida. Lo que
 * decide la base está en CandadoTest.
 */
final class PruebasVencidasTest extends TestCase
{
    private const AHORA = '2026-06-15 15:00:00';

    private const VIEJA = '2022-03-10 15:00:00';

    private const A = 'PH-20190101-0001';

    private const B = 'PH-20190101-0002';

    private const C = 'PH-20190101-0003';

    private const D = 'PH-20190101-0004';

    private const BORRABLES = 'Pruebas de autorización que ya se pueden borrar:';

    private const ESPERAN = 'Pruebas que esperan, por un caso abierto:';

    private const PLAZOS = ['solicitudes' => 5, 'prueba' => 3];

    private const FALTA_MIGRAR = ['codigo' => 1, 'salida' => '', 'error' => "titular: falta correr migrar.php.\n"];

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
    }

    private function solicitud(string $radicado, string $estado = 'nueva', ?string $suprimidaUtc = null, bool $prueba = true): void
    {
        $datos = $estado === 'suprimida' ? [null, null, null] : ['Ana Pérez', '3000000001', 'Mensaje secreto'];
        Soporte::pdoAdmin()->prepare(
            'INSERT INTO solicitudes (radicado, creada_utc, tipo, servicio, nombre, telefono, mensaje, estado, suprimida_utc) '
            . "VALUES (?, '2026-01-01 15:00:00', 'cotizacion', 'agora', ?, ?, ?, ?, ?)",
        )->execute([$radicado, ...$datos, $estado, $suprimidaUtc]);
        if ($prueba) {
            Soporte::pdoAdmin()->prepare(
                'INSERT INTO consentimientos (radicado, creado_utc, ip, user_agent, pagina_url, terminos_version, '
                . 'terminos_huella, terminos_texto, datos_version, datos_huella, datos_texto, obligatorias_marcadas, '
                . "publicidad, publicidad_texto, metodo) VALUES (?, '2019-01-01 15:00:00', '203.0.113.7', 'Agente', "
                . "'https://pharos.example/', 1, 'a', 'Acepto los términos', 1, 'b', 'Autorizo', 1, 0, 'Publicidad', 'web')",
            )->execute([$radicado]);
        }
    }

    private function suprimida(string $radicado, ?string $utc = self::VIEJA, bool $prueba = true): void
    {
        $this->solicitud($radicado, 'suprimida', $utc, $prueba);
    }

    private function evento(?string $detalle, ?string $radicado = null, ?int $id = null): void
    {
        Soporte::pdoAdmin()->prepare(
            'INSERT INTO eventos_titular (id, radicado, tipo, fecha_utc, canal, atendido_por, detalle) '
            . "VALUES (?, ?, 'consulta', '2020-01-01 15:00:00', 'correo', 'Miguel', ?)",
        )->execute([$id, $radicado, $detalle]);
    }

    private function fechaEn(string $tabla, string $radicado, string $hasta): void
    {
        Soporte::pdoAdmin()
            ->prepare("INSERT INTO {$tabla} (radicado, hasta) VALUES (?, ?)")
            ->execute([$radicado, $hasta]);
    }

    /**
     * @param list<string> $argumentos
     * @param string|null $baseUtc el reloj de la base, si no es el mismo de PHP
     * @return array{codigo: int, salida: string, error: string}
     */
    private function correr(
        array $argumentos,
        mixed $plazos = self::PLAZOS,
        string $ahoraUtc = self::AHORA,
        ?string $baseUtc = null,
        ?PDO $pdo = null,
    ): array {
        $pdo ??= Soporte::pdoSitio();
        $pdo->exec('SET TIMESTAMP = ' . RelojFijo::utc($baseUtc ?? $ahoraUtc)->getTimestamp());
        $reloj = new RelojFijo(RelojFijo::utc($ahoraUtc));
        $comando = new ComandoTitular(new Titular($pdo, $reloj), 'PH', new Vencimientos($pdo, $reloj, 'PH', $plazos));

        return $comando->ejecutar('cli', $argumentos);
    }

    /**
     * @return array{codigo: int, salida: string, error: string}
     */
    private function borrar(
        string $radicado,
        ?string $plazo = '3',
        mixed $plazos = self::PLAZOS,
        string $ahoraUtc = self::AHORA,
        ?string $baseUtc = null,
    ): array {
        $argumentos = ['borrar-prueba', $radicado, '--atendio', 'Juan'];

        return $this->correr($plazo === null ? $argumentos : [...$argumentos, '--plazo', $plazo], $plazos, $ahoraUtc, $baseUtc);
    }

    /**
     * @return array{codigo: int, salida: string, error: string}
     */
    private function conservar(string $radicado, string $hasta): array
    {
        return $this->correr(['conservar', $radicado, '--hasta', $hasta, '--atendio', 'Juan', '--detalle', 'Hay un proceso']);
    }

    /**
     * Los radicados de cada grupo de pruebas que muestra `vencidas`.
     *
     * @return array<string, list<string>>
     */
    private function grupos(mixed $plazos = self::PLAZOS, string $ahoraUtc = self::AHORA, ?string $baseUtc = null): array
    {
        $resultado = $this->correr(['vencidas'], $plazos, $ahoraUtc, $baseUtc);
        $this->assertSame(0, $resultado['codigo'], $resultado['error']);
        $grupos = [];
        $titulo = null;
        foreach (explode("\n", rtrim($resultado['salida'], "\n")) as $linea) {
            if (str_starts_with($linea, 'Pruebas ')) {
                $titulo = $linea;
            } elseif ($titulo !== null) {
                $grupos[$titulo][] = explode('  ', $linea)[0];
            }
        }

        return $grupos;
    }

    /**
     * @return array<string, list<array<string, mixed>>>
     */
    private function foto(): array
    {
        $foto = [];
        foreach (['solicitudes', 'consentimientos', 'eventos_titular', 'conservar_solicitudes', 'conservar_pruebas'] as $tabla) {
            $foto[$tabla] = Soporte::pdoAdmin()->query("SELECT * FROM {$tabla} ORDER BY 1")->fetchAll();
        }

        return $foto;
    }

    /**
     * @param array{codigo: int, salida: string, error: string} $resultado
     */
    private function afirmarRechazo(string $mensaje, array $resultado, int $codigo = 5): void
    {
        $this->assertSame(['codigo' => $codigo, 'salida' => '', 'error' => "{$mensaje}\n"], $resultado);
    }

    /**
     * @param array{codigo: int, salida: string, error: string} $resultado
     */
    private function afirmarSalida(string $mensaje, array $resultado): void
    {
        $this->assertSame(['codigo' => 0, 'salida' => "{$mensaje}\n", 'error' => ''], $resultado);
    }

    private static function faltaEnLaBase(string $radicado): string
    {
        return "No se borró nada: la base todavía no deja borrar la prueba de {$radicado}. "
            . 'Revisa la fecha del servidor o vuelve a intentarlo mañana.';
    }

    private static function noHaVencido(string $radicado, string $borrados, string $anios, string $vence): string
    {
        return "No se borró nada: la prueba de {$radicado} no ha vencido. Datos borrados: {$borrados}. Plazo: {$anios}. Vence: {$vence}.";
    }

    // --- El plazo de config.php ---

    /**
     * @return array<string, array{mixed, string}>
     */
    public static function plazosNoValidos(): array
    {
        $noValida = 'prueba no válida (de 3 a 20)';
        $casos = [
            'sin la clave' => [['solicitudes' => 5], 'prueba sin definir'],
            'null' => [['solicitudes' => 5, 'prueba' => null], 'prueba sin definir'],
        ];
        foreach (['cero' => 0, 'dos' => 2, 'texto' => '3', 'veintiuno' => 21, 'decimal' => 3.5, 'true' => true, 'lista' => [3]] as $nombre => $valor) {
            $casos[$nombre] = [['solicitudes' => 5, 'prueba' => $valor], $noValida];
        }

        return $casos;
    }

    #[DataProvider('plazosNoValidos')]
    public function testSinUnPlazoValidoNoSeBorraYLoDemasSigue(mixed $plazos, string $texto): void
    {
        $this->suprimida(self::A);
        $this->solicitud(self::B);
        Soporte::pdoAdmin()->exec("UPDATE solicitudes SET creada_utc = '2019-01-01 15:00:00' WHERE radicado = '" . self::B . "'");
        $antes = $this->foto();
        $mensaje = 'titular: configuracion invalida: plazos_anios.prueba.';

        $this->afirmarRechazo($mensaje, $this->borrar(self::A, '3', $plazos), 1);
        // Se comprueba antes de mirar la base: este radicado no existe.
        $this->afirmarRechazo($mensaje, $this->borrar(self::D, null, $plazos), 1);
        $this->afirmarSalida(
            "Plazos: solicitudes 5 años; reclamos sin definir; {$texto}.\n"
            . "Se pueden borrar, después de mirarlas:\n"
            . self::B . '  llegó 2019-01-01  último contacto 2019-01-01  venció 2024-01-01  cotizacion  agora',
            $this->correr(['vencidas'], $plazos),
        );
        $this->assertSame($antes, $this->foto());

        $quien = ['--atendio', 'Juan'];
        foreach ([
            ['conservar', self::A, '--hasta', '2027-01-01', ...$quien, '--detalle', 'Hay un proceso'],
            ['evento', 'consulta', '--radicado', self::B, '--canal', 'correo', ...$quien],
            ['buscar', '3000000001'],
            ['suprimir', self::B, '--canal', 'correo', ...$quien],
        ] as $argumentos) {
            $this->assertSame(0, $this->correr($argumentos, $plazos)['codigo'], $argumentos[0]);
        }
        $this->solicitud(self::C);
        $this->assertSame(0, $this->correr(['borrar-vencida', self::C, ...$quien, '--plazo', '5'], $plazos, '2037-01-01 15:00:00')['codigo']);
    }

    public function testSinPlazosBorrarPruebaNombraElSuyo(): void
    {
        foreach ([null, 3, [], (object) ['prueba' => 3]] as $plazos) {
            $this->afirmarRechazo('titular: configuracion invalida: plazos_anios.prueba.', $this->borrar(self::A, '3', $plazos), 1);
        }
    }

    public function testUnConfigSinLaClaveNoDaAvisosDePhp(): void
    {
        $avisos = [];
        set_error_handler(static function (int $nivel, string $aviso) use (&$avisos): bool {
            $avisos[] = $aviso;

            return true;
        });
        try {
            $this->correr(['vencidas'], ['solicitudes' => 5]);
            $this->borrar(self::A, '3', ['solicitudes' => 5]);
        } finally {
            restore_error_handler();
        }

        $this->assertSame([], $avisos);
    }

    public function testBorrarPruebaNoDependeDeLosOtrosPlazos(): void
    {
        foreach ([['prueba' => 3], ['solicitudes' => 'x', 'reclamos' => 99, 'prueba' => 3]] as $plazos) {
            Soporte::limpiarBase();
            $this->suprimida(self::A);
            $this->assertSame(0, $this->borrar(self::A, '3', $plazos)['codigo']);
        }
    }

    // --- Cuándo vence ---

    /**
     * @return array<string, array{int, string, string, string, string, bool}>
     */
    public static function fechas(): array
    {
        $casos = [];
        foreach ([3 => '2009-03-10', 5 => '2011-03-10', 20 => '2026-03-10'] as $plazo => $vence) {
            $dia = (int) substr($vence, 0, 4);
            $casos["{$plazo} años, el día antes"] = [$plazo, '2006-03-10 15:00:00', "{$dia}-03-09 23:00:00", '2006-03-10', $vence, false];
            $casos["{$plazo} años, el mismo día"] = [$plazo, '2006-03-10 15:00:00', "{$dia}-03-10 23:00:00", '2006-03-10', $vence, false];
            $casos["{$plazo} años, el día siguiente"] = [$plazo, '2006-03-10 15:00:00', "{$dia}-03-11 15:00:00", '2006-03-10', $vence, true];
        }

        return $casos + [
            'suprimida a las 03:00 UTC' => [3, '2020-03-11 03:00:00', '2023-03-11 05:00:00', '2020-03-10', '2023-03-10', true],
            'vista a las 04:59 UTC' => [3, '2020-03-10 03:00:00', '2023-03-10 04:59:59', '2020-03-09', '2023-03-09', false],
            'suprimida el 29 de febrero, el 1 de marzo' => [3, '2020-02-29 15:00:00', '2023-03-01 23:00:00', '2020-02-29', '2023-03-01', false],
            'suprimida el 29 de febrero, el 2 de marzo' => [3, '2020-02-29 15:00:00', '2023-03-02 15:00:00', '2020-02-29', '2023-03-01', true],
        ];
    }

    #[DataProvider('fechas')]
    public function testVenceAlDiaSiguienteEnFechasDeBogota(
        int $plazo,
        string $suprimidaUtc,
        string $ahoraUtc,
        string $borrados,
        string $vence,
        bool $vencida,
    ): void {
        $this->suprimida(self::A, $suprimidaUtc);
        $plazos = ['solicitudes' => 20, 'prueba' => $plazo];
        $lista = $this->correr(['vencidas'], $plazos, $ahoraUtc)['salida'];
        $borrado = $this->borrar(self::A, (string) $plazo, $plazos, $ahoraUtc);

        $inicio = "Plazos: solicitudes 20 años; reclamos sin definir; prueba {$plazo} años.\nNinguna solicitud ha vencido.\n";
        if ($vencida) {
            $this->assertSame($inicio . self::BORRABLES . "\n" . self::A . "  datos borrados {$borrados}  venció {$vence}\n", $lista);
            $this->afirmarSalida('Prueba de la autorización de ' . self::A . " borrada por plazo ({$plazo} años).", $borrado);
        } else {
            $this->assertSame($inicio, $lista);
            $this->afirmarRechazo(self::noHaVencido(self::A, $borrados, "{$plazo} años", $vence), $borrado);
        }
    }

    /**
     * @return array<string, array{string, string, string}>
     */
    public static function relojes(): array
    {
        return [
            // 3 años antes de ese momento es el 28 de febrero, pero a las 14:00.
            'suprimida un 28 de febrero y vista un 29' => ['2029-02-28 20:00:00', '2032-02-29 14:00:00', '2032-02-29 14:00:00'],
            'el reloj de PHP adelantado un año' => ['2024-01-10 15:00:00', '2027-06-15 15:00:00', '2026-06-15 15:00:00'],
        ];
    }

    #[DataProvider('relojes')]
    public function testLoQueLaBaseNoDejaBorrarNoSeOfreceYSeDice(string $suprimidaUtc, string $ahoraUtc, string $baseUtc): void
    {
        $this->suprimida(self::A, $suprimidaUtc);
        $this->suprimida(self::B, '2020-01-01 15:00:00');
        $antes = $this->foto();
        $mensaje = self::faltaEnLaBase(self::A);

        $this->assertSame([self::BORRABLES => [self::B]], $this->grupos(self::PLAZOS, $ahoraUtc, $baseUtc));
        // Va antes que el plazo escrito.
        foreach (['3', '5', null] as $plazo) {
            $this->afirmarRechazo($mensaje, $this->borrar(self::A, $plazo, self::PLAZOS, $ahoraUtc, $baseUtc));
        }
        $this->assertSame($antes, $this->foto());

        // Con un caso abierto tampoco sale, porque cerrarlo no bastaría.
        $this->evento('Pide lo de ' . self::A);
        $this->assertSame([self::BORRABLES => [self::B]], $this->grupos(self::PLAZOS, $ahoraUtc, $baseUtc));
    }

    public function testALosTresAniosJustosDeLaBaseSeOfreceYSeBorra(): void
    {
        $this->suprimida(self::A, '2023-06-15 15:00:00');
        // El reloj de PHP va dos días adelantado: solo decide el de la base.
        $ahora = '2026-06-17 15:00:00';

        $this->assertSame([], $this->grupos(self::PLAZOS, $ahora, '2026-06-15 14:59:59'));
        $this->afirmarRechazo(self::faltaEnLaBase(self::A), $this->borrar(self::A, '3', self::PLAZOS, $ahora, '2026-06-15 14:59:59'));
        $this->assertSame([self::BORRABLES => [self::A]], $this->grupos(self::PLAZOS, $ahora, '2026-06-15 15:00:00'));
        $this->assertSame(0, $this->borrar(self::A, '3', self::PLAZOS, $ahora, '2026-06-15 15:00:00')['codigo']);
    }

    // --- Casos abiertos ---

    public function testUnCasoFrenaSoloLaPruebaQueNombra(): void
    {
        $anotaciones = [
            'en el detalle de la primera' => [['Pide lo de ' . self::A, null]],
            'en el detalle de otra' => [['Llamó.', null], ['Sigue, caso 1: era por ' . strtolower(self::A), null], ['Sigue, caso 1: nota', null]],
            'en la columna de otra' => [['Llamó.', null], ['Sigue, caso 1: ya se sabe', self::A]],
        ];
        foreach ($anotaciones as $nombre => $eventos) {
            Soporte::limpiarBase();
            $this->suprimida(self::A);
            $this->suprimida(self::B);
            foreach ($eventos as $evento) {
                $this->evento(...$evento);
            }

            $this->assertSame([self::BORRABLES => [self::B], self::ESPERAN => [self::A]], $this->grupos(), $nombre);
            $this->afirmarRechazo('No se borró nada: hay casos abiertos (1).', $this->borrar(self::A));
            $this->assertSame(0, $this->borrar(self::B)['codigo']);

            $this->evento('Cerrado, caso 1: listo.');
            $this->assertSame([self::BORRABLES => [self::A]], $this->grupos(), $nombre);
        }
    }

    public function testUnCasoQueNombraOtraSolicitudNoFrenaLasPruebas(): void
    {
        $this->suprimida(self::A);
        $this->solicitud(self::B);
        $this->evento('Pide lo de ' . self::B);

        $this->assertSame([self::BORRABLES => [self::A]], $this->grupos());
        $this->assertSame(0, $this->borrar(self::A)['codigo']);
    }

    public function testUnCasoQueNoNombraNingunaQueExistaFrenaTodasLasPruebas(): void
    {
        foreach ([null, 'Llamó.', 'Pide lo de PH-20190101-0009'] as $detalle) {
            Soporte::limpiarBase();
            $this->suprimida(self::A);
            $this->suprimida(self::B);
            $this->evento($detalle);

            $this->assertSame([self::ESPERAN => [self::A, self::B]], $this->grupos(), (string) $detalle);
            $this->afirmarRechazo('No se borró nada: hay casos abiertos (1).', $this->borrar(self::B));
        }
    }

    // --- La lista ---

    public function testLaListaMuestraLosDosGruposDespuesDeLasSolicitudes(): void
    {
        $this->solicitud('PH-20190110-0001');
        Soporte::pdoAdmin()->exec("UPDATE solicitudes SET creada_utc = '2019-01-10 15:00:00'");
        $this->suprimida('PH-20190101-0002', '2022-03-10 15:00:00');
        $this->suprimida('PH-20190101-0001', '2022-03-10 23:00:00');
        $this->suprimida('PH-20190103-0001', '2021-05-01 15:00:00');
        $this->suprimida('PH-20190102-0002', '2022-01-03 15:00:00');
        $this->suprimida('PH-20190102-0001', '2022-01-02 15:00:00');
        // Ninguna de estas sale: sin fecha, sin prueba, sin vencer y conservada.
        $this->suprimida('PH-20190104-0001', null);
        $this->suprimida('PH-20190104-0002', prueba: false);
        $this->suprimida('PH-20190104-0003', '2025-01-01 15:00:00');
        $this->suprimida('PH-20190104-0004');
        $this->fechaEn('conservar_pruebas', 'PH-20190104-0004', '2027-01-01');
        $this->evento('Pide PH-20190102-0001', id: 12);
        $this->evento('Pide PH-20190102-0001 y PH-20190102-0002', id: 15);
        $antes = $this->foto();

        $resultado = $this->correr(['vencidas']);

        $this->afirmarSalida(<<<'TEXTO'
            Plazos: solicitudes 5 años; reclamos sin definir; prueba 3 años.
            Se pueden borrar, después de mirarlas:
            PH-20190110-0001  llegó 2019-01-10  último contacto 2019-01-10  venció 2024-01-10  cotizacion  agora
            Pruebas de autorización que ya se pueden borrar:
            PH-20190103-0001  datos borrados 2021-05-01  venció 2024-05-01
            PH-20190101-0001  datos borrados 2022-03-10  venció 2025-03-10
            PH-20190101-0002  datos borrados 2022-03-10  venció 2025-03-10
            Pruebas que esperan, por un caso abierto:
            PH-20190102-0001  datos borrados 2022-01-02  venció 2025-01-02  casos 12, 15
            PH-20190102-0002  datos borrados 2022-01-03  venció 2025-01-03  casos 15
            TEXTO, $resultado);
        $this->assertDoesNotMatchRegularExpression('/Ana|3000000001|secreto|203\.0|Acepto|Autorizo/', $resultado['salida']);
        $this->assertSame($antes, $this->foto());
    }

    public function testSoloSeBorranLasQueLaListaOfrece(): void
    {
        $this->suprimida('PH-20190101-0001');
        $this->suprimida('PH-20190101-0002', '2023-06-14 15:00:00');
        $this->suprimida('PH-20190101-0003', '2023-06-15 14:00:00');
        $this->suprimida('PH-20190101-0004', null);
        $this->suprimida('PH-20190101-0005', prueba: false);
        $this->suprimida('PH-20190101-0006');
        $this->suprimida('PH-20190101-0007');
        $this->suprimida('PH-20190101-0008');
        $this->suprimida('PH-20190101-0009');
        $this->suprimida('PH-20190101-0010', '2025-01-01 15:00:00');
        $this->solicitud('PH-20190101-0011');
        $this->solicitud('PH-20190101-0012', 'nueva', self::VIEJA);
        $this->suprimida('ph-20190101-0013');
        $this->fechaEn('conservar_pruebas', 'PH-20190101-0006', '2026-06-16');
        $this->fechaEn('conservar_pruebas', 'PH-20190101-0007', '2026-06-15');
        $this->fechaEn('conservar_solicitudes', 'PH-20190101-0008', '2030-01-01');
        $this->evento('Pide lo de PH-20190101-0009');

        $ofrecidas = array_map(strtoupper(...), $this->grupos()[self::BORRABLES]);
        $borradas = [];
        for ($numero = 1; $numero <= 13; $numero += 1) {
            $radicado = sprintf('PH-20190101-%04d', $numero);
            $antes = $this->foto();
            if ($this->borrar($radicado)['codigo'] === 0) {
                $borradas[] = $radicado;
            } else {
                $this->assertSame($antes, $this->foto(), $radicado);
            }
        }

        sort($ofrecidas);
        $this->assertSame($ofrecidas, $borradas);
        $this->assertSame([1, 2, 7, 8, 13], array_map(static fn (string $r): int => (int) substr($r, -4), $borradas));
    }

    // --- El borrado ---

    public function testSinPlazoSoloMuestraConOtroNoBorraYConElMismoSi(): void
    {
        $this->suprimida(self::A);
        $this->suprimida(self::B);
        $this->evento('Constancia', self::A);
        $antes = $this->foto();

        $vista = 'Todavía no se borró nada. ' . self::A . ": datos borrados 2022-03-10, plazo 3 años, venció 2025-03-10.\n%s"
            . 'Compara ese plazo con la sección 8 de la política. Si es el mismo, repite el comando con --plazo 3.';
        $this->afirmarSalida(sprintf($vista, ''), $this->borrar(self::A, null));
        foreach (['1', '2', '5', '20'] as $otro) {
            $this->afirmarRechazo(
                "No se borró nada: escribiste {$otro} y config.php dice 3. Compara los dos con la sección 8 de la política.",
                $this->borrar(self::A, $otro),
            );
        }
        $this->assertSame($antes, $this->foto());

        // La fecha de los datos se menciona solo si es posterior a hoy.
        $this->fechaEn('conservar_solicitudes', self::A, '2026-06-15');
        $this->afirmarSalida(sprintf($vista, ''), $this->borrar(self::A, null));
        Soporte::pdoAdmin()->exec("UPDATE conservar_solicitudes SET hasta = '2026-06-16'");
        $this->afirmarSalida(
            sprintf($vista, "Sus datos tenían una fecha para conservarse hasta 2026-06-16: confirma que ya no haga falta.\n"),
            $this->borrar(self::A, null),
        );
        $antes = $this->foto();

        $resultado = $this->correr(
            ['borrar-prueba', self::A, '--atendio', 'Juan Pérez', '--plazo', '3', '--detalle', 'Revisión de junio'],
        );

        $this->afirmarSalida('Prueba de la autorización de ' . self::A . ' borrada por plazo (3 años).', $resultado);
        $esperada = $antes;
        unset($esperada['consentimientos'][0]);
        $esperada['consentimientos'] = array_values($esperada['consentimientos']);
        $esperada['eventos_titular'][] = [
            'id' => 2,
            'radicado' => self::A,
            'tipo' => 'vencimiento',
            'fecha_utc' => self::AHORA,
            'canal' => 'interno',
            'atendido_por' => 'Juan Pérez',
            'detalle' => 'Prueba de la autorización, plazo de 3 años: datos borrados el 2022-03-10. Revisión de junio',
        ];
        $this->assertSame($esperada, $this->foto());

        foreach (['3', null] as $plazo) {
            $this->afirmarRechazo(self::A . ' ya no tiene prueba de la autorización.', $this->borrar(self::A, $plazo), 4);
        }
        $this->assertSame($esperada, $this->foto());

        $this->assertSame(0, $this->borrar(self::B)['codigo']);
        $this->assertSame(
            'Prueba de la autorización, plazo de 3 años: datos borrados el 2022-03-10.',
            $this->foto()['eventos_titular'][2]['detalle'],
        );
    }

    public function testNombrarUnaSolicitudAlBorrarUnaPruebaNoEsUnContacto(): void
    {
        $this->suprimida(self::A);
        $this->solicitud(self::B);
        Soporte::pdoAdmin()->exec("UPDATE solicitudes SET creada_utc = '2019-01-01 15:00:00' WHERE radicado = '" . self::B . "'");
        $detalle = 'Sigue ' . self::B . '.';
        $borrada = $this->correr(['borrar-prueba', self::A, '--atendio', 'Juan', '--plazo', '3', '--detalle', $detalle]);
        $this->assertSame(0, $borrada['codigo'], $borrada['error']);
        $this->assertStringEndsWith($detalle, $this->foto()['eventos_titular'][0]['detalle']);

        $otra = $this->correr(['borrar-vencida', self::B, '--atendio', 'Juan', '--plazo', '5']);

        $this->assertSame(0, $otra['codigo'], $otra['error']);
        $this->assertSame(
            'Plazo de 5 años: último contacto 2019-01-01.',
            $this->foto()['eventos_titular'][1]['detalle'],
        );
    }

    public function testSiFallaElEventoLaPruebaSigueYNoSeCulpaALasMigraciones(): void
    {
        $this->suprimida(self::A);
        $antes = $this->foto();
        $admin = Soporte::pdoAdmin();
        $pdo = Soporte::pdoSitio();
        $admin->exec(
            'CREATE TRIGGER falla_evento_prueba BEFORE INSERT ON eventos_titular '
            . "FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falla de prueba'",
        );
        $error = null;
        try {
            $this->correr(['borrar-prueba', self::A, '--atendio', 'Juan', '--plazo', '3'], pdo: $pdo);
        } catch (PDOException $excepcion) {
            $error = $excepcion;
        } finally {
            $admin->exec('DROP TRIGGER falla_evento_prueba');
        }

        $this->assertStringContainsString('falla de prueba', (string) $error?->getMessage());
        $this->assertFalse($pdo->inTransaction());
        $this->assertSame($antes, $this->foto());
    }

    public function testCadaRechazoTieneSuMensajeYSuTurno(): void
    {
        $reciente = '2025-01-01 15:00:00';
        $this->solicitud(self::A);
        $this->suprimida(self::B, null, false);
        $this->suprimida(self::C, null);
        $this->suprimida(self::D, $reciente);
        $this->suprimida('PH-20190101-0005');
        $this->suprimida('PH-20190101-0006');
        foreach ([self::A, self::B, self::C, self::D, 'PH-20190101-0005'] as $radicado) {
            $this->fechaEn('conservar_pruebas', $radicado, '2030-01-01');
        }
        // Dos casos que no nombran a nadie: frenan todas.
        $this->evento('Llamó.', id: 12);
        $this->evento('Llamó.', id: 15);
        $antes = $this->foto();
        $rechazos = [
            'PH-20190101-0009' => [3, 'No existe la solicitud PH-20190101-0009.'],
            self::A => [5, 'No se borró nada: los datos de ' . self::A . ' no se han borrado.'],
            self::B => [4, self::B . ' ya no tiene prueba de la autorización.'],
            self::C => [5, 'No se borró nada: ' . self::C . ' no tiene la fecha en que se borraron sus datos.'],
            self::D => [5, self::noHaVencido(self::D, '2025-01-01', '3 años', '2028-01-01')],
            'PH-20190101-0005' => [5, 'No se borró nada: la prueba de PH-20190101-0005 se conserva hasta 2030-01-01.'],
            'PH-20190101-0006' => [5, 'No se borró nada: hay casos abiertos (12, 15).'],
        ];

        // Con el reloj de la base atrasado, ese rechazo también espera su turno.
        foreach ([self::AHORA, '2020-01-01 15:00:00'] as $baseUtc) {
            foreach ($rechazos as $radicado => [$codigo, $mensaje]) {
                foreach ([null, '3', '5'] as $plazo) {
                    $this->afirmarRechazo($mensaje, $this->borrar($radicado, $plazo, baseUtc: $baseUtc), $codigo);
                }
            }
        }
        $this->assertSame($antes, $this->foto());
    }

    // --- conservar sobre una suprimida ---

    public function testConservarUnaSuprimidaGuardaLaFechaDeSuPrueba(): void
    {
        $this->suprimida(self::A);
        $this->suprimida(self::B);
        // La de los datos, menor o mayor, no cuenta para la prueba.
        $this->fechaEn('conservar_solicitudes', self::A, '2026-07-01');
        $this->fechaEn('conservar_solicitudes', self::B, '2040-01-01');
        $antes = $this->foto();

        foreach ([self::A, self::B] as $i => $radicado) {
            $this->afirmarSalida(
                "{$radicado} ya está suprimida: sus datos no se recuperan. Se conserva la prueba de la autorización hasta 2027-01-10.",
                $this->conservar($radicado, '2027-01-10'),
            );
            $evento = $this->foto()['eventos_titular'][$i];
            unset($evento['id']);
            $this->assertSame([
                'radicado' => $radicado,
                'tipo' => 'conservacion',
                'fecha_utc' => self::AHORA,
                'canal' => 'interno',
                'atendido_por' => 'Juan',
                'detalle' => 'Prueba, hasta 2027-01-10: Hay un proceso',
            ], $evento);
        }
        $despues = $this->foto();
        $this->assertSame(
            [['radicado' => self::A, 'hasta' => '2027-01-10'], ['radicado' => self::B, 'hasta' => '2027-01-10']],
            $despues['conservar_pruebas'],
        );
        foreach (['solicitudes', 'consentimientos', 'conservar_solicitudes'] as $tabla) {
            $this->assertSame($antes[$tabla], $despues[$tabla]);
        }

        // Solo se alarga.
        foreach (['2027-01-10', '2027-01-09'] as $fecha) {
            $this->afirmarRechazo(
                'No se cambió nada: la prueba de ' . self::A . ' ya se conserva hasta 2027-01-10.',
                $this->conservar(self::A, $fecha),
            );
        }
        $this->assertSame($despues, $this->foto());
        $this->assertSame(0, $this->conservar(self::A, '2027-01-11')['codigo']);

        // Frena hasta el día anterior a esa fecha; ese día ya no.
        $conservada = 'No se borró nada: la prueba de ' . self::A . ' se conserva hasta 2027-01-11.';
        $this->afirmarRechazo($conservada, $this->borrar(self::A, ahoraUtc: '2027-01-11 04:59:59'));
        $this->assertSame([self::BORRABLES => [self::B]], $this->grupos(ahoraUtc: '2027-01-11 04:59:59'));
        $this->assertSame([self::BORRABLES => [self::A, self::B]], $this->grupos(ahoraUtc: '2027-01-11 05:00:00'));
        $this->assertSame(0, $this->borrar(self::A, ahoraUtc: '2027-01-11 05:00:00')['codigo']);
    }

    public function testConservarSinPruebaOConUnaFechaQueNoSirveNoCambiaNada(): void
    {
        $this->suprimida(self::A);
        $this->suprimida(self::B, prueba: false);
        $this->fechaEn('conservar_pruebas', self::B, '2030-01-01');
        $antes = $this->foto();

        foreach (['2027-01-01', '2031-01-01'] as $fecha) {
            $this->afirmarRechazo(
                self::B . ' ya está suprimida y no tiene prueba que conservar.',
                $this->conservar(self::B, $fecha),
                4,
            );
        }
        foreach (['2026-06-15', '2046-06-16'] as $fecha) {
            $this->afirmarRechazo(
                'No se cambió nada: la fecha va después de hoy (2026-06-15) y hasta 2046-06-15.',
                $this->conservar(self::A, $fecha),
            );
        }
        $this->assertSame($antes, $this->foto());
    }

    public function testConservarUnaSinSuprimirNoTocaLaTablaDeLasPruebas(): void
    {
        $this->solicitud(self::A);
        $this->fechaEn('conservar_pruebas', self::A, '2030-01-01');

        $this->afirmarSalida('Solicitud ' . self::A . ': se conserva hasta 2027-01-01.', $this->conservar(self::A, '2027-01-01'));
        $foto = $this->foto();
        $this->assertSame([['radicado' => self::A, 'hasta' => '2027-01-01']], $foto['conservar_solicitudes']);
        $this->assertSame([['radicado' => self::A, 'hasta' => '2030-01-01']], $foto['conservar_pruebas']);
        $this->assertSame('Hasta 2027-01-01: Hay un proceso', $foto['eventos_titular'][0]['detalle']);
    }

    // --- Dos comandos a la vez, con titular.php ---

    public function testUnConservarQueEntraPrimeroFrenaElBorradoQueEsperaba(): void
    {
        $this->suprimida(self::A, '2001-01-01 15:00:00');
        $this->suprimida(self::B, '2001-01-01 15:00:00');
        $primera = Soporte::pdoSitio();
        $primera->beginTransaction();
        $primera->query("SELECT id FROM solicitudes WHERE radicado = '" . self::A . "' FOR UPDATE")->fetchAll();
        $primera->exec("INSERT INTO conservar_pruebas (radicado, hasta) VALUES ('" . self::A . "', '2099-01-01')");

        $borrado = $this->iniciar(['borrar-prueba', self::A, '--atendio', 'Juan', '--plazo', '3']);
        try {
            $this->assertTrue($this->algunoEspera(), 'El borrado no esperó a la otra transacción');
            // Mientras tanto entran los envíos y se trabaja en las demás.
            $this->assertSame(201, Soporte::peticion('POST', Soporte::payload())['status']);
            $otra = $this->terminar($this->iniciar(['borrar-prueba', self::B, '--atendio', 'Juan', '--plazo', '3']));
            $this->assertSame(0, $otra['codigo'], $otra['error']);
            $this->assertTrue(proc_get_status($borrado['proceso'])['running']);
        } finally {
            $primera->commit();
            $resultado = $this->terminar($borrado);
        }

        $this->afirmarRechazo('No se borró nada: la prueba de ' . self::A . ' se conserva hasta 2099-01-01.', $resultado);
        $this->assertContains(self::A, array_column($this->foto()['consentimientos'], 'radicado'));
    }

    /** `borrar-prueba` ya borró la prueba y todavía no termina cuando llega `conservar`. */
    public function testUnBorradoQueEntraPrimeroDejaSinPruebaAlConservarQueEsperaba(): void
    {
        $this->suprimida(self::A, '2001-01-01 15:00:00');
        $admin = Soporte::pdoAdmin();
        $admin->exec("CREATE TRIGGER prueba_pausa BEFORE INSERT ON eventos_titular FOR EACH ROW SET @pausa = IF(NEW.tipo = 'vencimiento', SLEEP(5), 0)");
        $hasta = gmdate('Y-m-d', strtotime('+30 days'));
        $iniciados = [];
        try {
            $iniciados[] = $this->iniciar(['borrar-prueba', self::A, '--atendio', 'Juan', '--plazo', '3']);
            $this->assertTrue(
                $this->aparece("information_schema.processlist WHERE state = 'User sleep'"),
                'borrar-prueba no llegó a la pausa',
            );
            $iniciados[] = $this->iniciar(['conservar', self::A, '--hasta', $hasta, '--atendio', 'Juan', '--detalle', 'Hay un proceso']);
            $this->assertTrue($this->algunoEspera(), 'conservar no esperó al borrado');
            $this->assertTrue(proc_get_status($iniciados[0]['proceso'])['running']);
        } finally {
            // Aunque falle algo, ninguno sigue corriendo en la prueba siguiente.
            $terminados = array_map($this->terminar(...), $iniciados);
            $admin->exec('DROP TRIGGER prueba_pausa');
        }
        [$borrado, $conservar] = $terminados;

        $this->assertSame(0, $borrado['codigo'], $borrado['error']);
        $this->afirmarRechazo(self::A . ' ya está suprimida y no tiene prueba que conservar.', $conservar, 4);
        $foto = $this->foto();
        $this->assertSame([], $foto['consentimientos']);
        $this->assertSame([], $foto['conservar_pruebas']);
        $this->assertSame(['vencimiento'], array_column($foto['eventos_titular'], 'tipo'));
    }

    /**
     * titular.php con otro config.php al lado.
     *
     * @param list<string> $argumentos
     * @return array{proceso: resource, tubos: array<int, resource>}
     */
    private function iniciar(array $argumentos): array
    {
        if ($this->carpeta === null) {
            $this->carpeta = sys_get_temp_dir() . '/titular-pruebas-' . bin2hex(random_bytes(5));
            mkdir($this->carpeta . '/vendor', 0777, true);
            copy('/home/sitio/servidor-formulario/titular.php', $this->carpeta . '/titular.php');
            file_put_contents(
                $this->carpeta . '/vendor/autoload.php',
                "<?php\nreturn require '/home/sitio/servidor-formulario/vendor/autoload.php';\n",
            );
            $config = ['plazos_anios' => self::PLAZOS] + Soporte::config();
            file_put_contents($this->carpeta . '/config.php', "<?php\n\nreturn " . var_export($config, true) . ";\n");
        }
        $proceso = proc_open(
            ['php', $this->carpeta . '/titular.php', ...$argumentos],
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

    private static function root(): PDO
    {
        return Conexion::crear(['usuario' => 'root', 'contrasena' => 'root_pruebas'] + Soporte::config()['base_datos']);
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

    // --- Sin las migraciones, o con otro problema en la base ---

    /** Deja la base como estaba antes de la 005 y, si se pide, también de la 004. */
    private function sinMigrar(bool $tampocoLa004): void
    {
        $admin = Soporte::pdoAdmin();
        if ($tampocoLa004) {
            $admin->exec('DROP TABLE conservar_pruebas');
            $admin->exec('DROP TRIGGER solicitudes_fecha_supresion');
            $admin->exec('DROP TRIGGER consentimientos_borrar_vencidos');
        }
        $admin->exec(
            'CREATE TRIGGER consentimientos_antes_delete BEFORE DELETE ON consentimientos FOR EACH ROW '
            . "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consentimientos es solo de insercion'",
        );
    }

    private function migrar(): void
    {
        $admin = Soporte::pdoAdmin();
        $admin->exec("DELETE FROM migraciones WHERE nombre LIKE '004%' OR nombre LIKE '005%'");
        (new Migrador($admin, '/home/sitio/migraciones'))->aplicar();
    }

    /**
     * El reloj de la base puede retroceder entre que se comprueba la fecha y se borra. El
     * candado de la 004 frena entonces el borrado, y no es que falte una migración.
     */
    public function testElCandadoDeLos3AniosNoSeConfundeConUnaMigracionQueFalta(): void
    {
        $this->suprimida(self::A);
        $antes = $this->foto();
        $admin = Soporte::pdoAdmin();
        $admin->exec(
            'CREATE TRIGGER prueba_reloj BEFORE DELETE ON consentimientos FOR EACH ROW SIGNAL SQLSTATE '
            . "'45000' SET MESSAGE_TEXT = 'consentimientos es solo de insercion hasta que venza el plazo tras suprimir la solicitud'",
        );
        $mensaje = null;
        try {
            $this->borrar(self::A);
        } catch (PDOException $excepcion) {
            $mensaje = $excepcion->getMessage();
        } finally {
            $admin->exec('DROP TRIGGER prueba_reloj');
        }

        $this->assertStringContainsString('hasta que venza el plazo', (string) $mensaje);
        $this->assertSame($antes, $this->foto());
    }

    public function testSinLa004SoloFaltaLoDeLasPruebas(): void
    {
        $this->suprimida(self::A);
        $this->suprimida(self::B, prueba: false);
        $this->solicitud(self::C);
        $this->solicitud(self::D);
        Soporte::pdoAdmin()->exec("UPDATE solicitudes SET creada_utc = '2019-01-01 15:00:00', telefono = '3000000002' WHERE radicado = '" . self::C . "'");
        $solicitudes = "Se pueden borrar, después de mirarlas:\n"
            . self::C . '  llegó 2019-01-01  último contacto 2019-01-01  venció 2024-01-01  cotizacion  agora';
        try {
            $this->sinMigrar(true);

            $this->afirmarSalida(
                "Plazos: solicitudes 5 años; reclamos sin definir; prueba 3 años.\n{$solicitudes}\n"
                . 'Pruebas de autorización: falta correr migrar.php.',
                $this->correr(['vencidas']),
            );
            $this->afirmarSalida(
                "Plazos: solicitudes 5 años; reclamos sin definir; prueba sin definir.\n{$solicitudes}",
                $this->correr(['vencidas'], ['solicitudes' => 5]),
            );
            // También la que no tiene prueba: sin la tabla no se comprueba nada más.
            foreach ([self::A, self::B] as $radicado) {
                $this->assertSame(self::FALTA_MIGRAR, $this->borrar($radicado, null));
                $this->assertSame(self::FALTA_MIGRAR, $this->conservar($radicado, '2027-01-01'));
            }

            $this->assertSame(201, Soporte::peticion('POST', Soporte::payload())['status']);
            $quien = ['--canal', 'correo', '--atendio', 'Juan'];
            $this->assertSame(0, $this->correr(['evento', 'reclamo', '--radicado', self::D, ...$quien])['codigo']);
            $this->assertSame(0, $this->correr(['suprimir', self::D, ...$quien])['codigo']);
            $this->assertSame(0, $this->conservar(self::C, '2026-06-16')['codigo']);
            $vencida = ['borrar-vencida', self::C, '--atendio', 'Juan', '--plazo', '5'];
            $this->assertSame(0, $this->correr($vencida, ahoraUtc: '2026-06-16 15:00:00')['codigo']);
            // Antes de la 004, la fecha la pone titular.php.
            $this->assertSame(
                [self::VIEJA, self::VIEJA, '2026-06-16 15:00:00', self::AHORA],
                Soporte::pdoAdmin()->query('SELECT suprimida_utc FROM solicitudes ORDER BY id LIMIT 4')->fetchAll(PDO::FETCH_COLUMN),
            );
        } finally {
            $this->migrar();
        }
        $this->assertSame(0, $this->borrar(self::A)['codigo']);
    }

    public function testConLa004YSinLa005BorrarPruebaTambienLoDice(): void
    {
        $this->suprimida(self::A);
        $antes = $this->foto();
        $pdo = Soporte::pdoSitio();
        try {
            $this->sinMigrar(false);
            $resultado = $this->correr(['borrar-prueba', self::A, '--atendio', 'Juan', '--plazo', '3'], pdo: $pdo);
        } finally {
            $this->migrar();
        }

        $this->assertSame(self::FALTA_MIGRAR, $resultado);
        $this->assertFalse($pdo->inTransaction());
        $this->assertSame($antes, $this->foto());
    }

    public function testSiYaNoExisteElUsuarioQueMigroNoSeCulpaALasMigraciones(): void
    {
        $this->suprimida(self::A);
        $antes = $this->foto();
        $root = self::root();
        $definicion = (string) $root->query('SHOW CREATE TRIGGER consentimientos_borrar_vencidos')->fetch()['SQL Original Statement'];
        $sinUsuario = preg_replace('/DEFINER=\S+/', "DEFINER='ya_no_existe'@'%'", $definicion, 1, $cambios);
        $this->assertSame(1, $cambios);
        try {
            $root->exec('DROP TRIGGER consentimientos_borrar_vencidos');
            $root->exec($sinUsuario);
            $resultado = $this->terminar($this->iniciar(['borrar-prueba', self::A, '--atendio', 'Juan', '--plazo', '3']));
        } finally {
            // Migrar no cambia uno que ya está, aunque esté dañado.
            $root->exec('DROP TRIGGER IF EXISTS consentimientos_borrar_vencidos');
            $this->migrar();
        }

        $this->afirmarRechazo('titular: error interno.', $resultado, 1);
        $this->assertSame($antes, $this->foto());
    }

    public function testOtroErrorAlLeerLasPruebasNoSeConfundeConQueFalteLaTabla(): void
    {
        $admin = Soporte::pdoAdmin();
        $admin->exec('RENAME TABLE consentimientos TO consentimientos_guardados');
        try {
            $falta = $this->errorDeVencidas(Soporte::pdoSitio());
        } finally {
            $admin->exec('RENAME TABLE consentimientos_guardados TO consentimientos');
        }
        $this->assertSame('42S02', $falta?->getCode());

        $root = self::root();
        $root->exec("DROP USER IF EXISTS 'sitio_corto'@'%'");
        $root->exec("CREATE USER 'sitio_corto'@'%' IDENTIFIED BY 'clave_corta_pruebas'");
        try {
            foreach (['solicitudes', 'consentimientos', 'eventos_titular', 'conservar_solicitudes'] as $tabla) {
                $root->exec("GRANT SELECT ON sitio.{$tabla} TO 'sitio_corto'@'%'");
            }
            $sinPermiso = $this->errorDeVencidas(Conexion::crear(
                ['usuario' => 'sitio_corto', 'contrasena' => 'clave_corta_pruebas'] + Soporte::config()['base_datos'],
            ));
        } finally {
            $root->exec("DROP USER 'sitio_corto'@'%'");
        }
        $this->assertSame('42000', $sinPermiso?->getCode());
        $this->assertStringContainsString('conservar_pruebas', $sinPermiso->getMessage());
    }

    private function errorDeVencidas(PDO $pdo): ?PDOException
    {
        try {
            $this->correr(['vencidas'], pdo: $pdo);
        } catch (PDOException $excepcion) {
            return $excepcion;
        }

        return null;
    }

    // --- Los argumentos ---

    /**
     * @return array<string, array{list<string>, string}>
     */
    public static function argumentosNoValidos(): array
    {
        $completo = [self::A, '--atendio', 'Juan'];
        $casos = [
            'sin nada' => [[], 'Falta el radicado.'],
            'sin radicado' => [['--atendio', 'Juan'], 'Falta el radicado.'],
            'radicado de otro sitio' => [['SW-20190101-0001', '--atendio', 'Juan'], 'El radicado no tiene el formato válido.'],
            'sin quien atiende' => [[self::A], 'Quien atiende no es válido.'],
            'con canal' => [[...$completo, '--canal', 'correo'], 'La opción --canal no existe.'],
            'opción repetida' => [[...$completo, '--plazo', '3', '--plazo', '3'], 'La opción --plazo está repetida.'],
            'opción sin valor' => [[...$completo, '--plazo'], 'Falta el valor de --plazo.'],
            'argumento suelto' => [[...$completo, '3'], 'Argumento inesperado.'],
            'detalle largo' => [[...$completo, '--detalle', str_repeat('ñ', 901)], 'El detalle no puede pasar de 900 caracteres.'],
        ];
        foreach (['0', '21', '03', "3\n", 'tres'] as $plazo) {
            $casos['plazo ' . json_encode($plazo)] = [[...$completo, '--plazo', $plazo], 'El plazo no es válido.'];
        }

        return $casos;
    }

    /**
     * @param list<string> $argumentos
     */
    #[DataProvider('argumentosNoValidos')]
    public function testLosArgumentosNoValidosNoCambianNada(array $argumentos, string $mensaje): void
    {
        $this->suprimida(self::A);
        $antes = $this->foto();

        $resultado = $this->correr(['borrar-prueba', ...$argumentos]);

        $this->assertSame([2, ''], [$resultado['codigo'], $resultado['salida']]);
        $this->assertStringStartsWith("Error: {$mensaje}\nUso: ", $resultado['error']);
        $this->assertSame($antes, $this->foto());
    }

    public function testUnDetalleDe900CaracteresCabeEnElEvento(): void
    {
        $this->suprimida(self::A, '2001-01-01 15:00:00');
        $detalle = str_repeat('ñ', 900);

        $resultado = $this->correr(
            ['borrar-prueba', self::A, '--atendio', 'Juan', '--plazo', '20', '--detalle', $detalle],
            ['prueba' => 20],
        );

        $this->assertSame(0, $resultado['codigo'], $resultado['error']);
        $this->assertSame(
            "Prueba de la autorización, plazo de 20 años: datos borrados el 2001-01-01. {$detalle}",
            $this->foto()['eventos_titular'][0]['detalle'],
        );
    }
}
