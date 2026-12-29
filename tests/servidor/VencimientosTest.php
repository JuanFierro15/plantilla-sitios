<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PDO;
use PDOException;
use Pharos\Formulario\ComandoTitular;
use Pharos\Formulario\Conexion;
use Pharos\Formulario\Titular;
use Pharos\Formulario\Vencimientos;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use RuntimeException;
use Throwable;

/**
 * La regla de las solicitudes vencidas y lo que responden `vencidas` y
 * `borrar-vencida`. Lo que necesita correr titular.php o cambiar las tablas
 * está en VencimientosProcesoTest.
 */
final class VencimientosTest extends TestCase
{
    private const AHORA = '2026-06-15 15:00:00';

    private const VIEJA = '2019-01-01 15:00:00';

    private const RECIENTE = '2025-05-20 15:00:00';

    private const A = 'PH-20190101-0001';

    private const B = 'PH-20190101-0002';

    private const C = 'PH-20190101-0003';

    private const D = 'PH-20190101-0004';

    private const FORMAS = ['3000000001', '573000000001', '+573000000001', '00573000000001'];

    private const BORRABLES = 'Se pueden borrar, después de mirarlas:';

    private const ESPERAN = 'Esperan, por un caso abierto:';

    private const POR_RECLAMO = 'Esperan, por un reclamo sin plazo de la misma persona:';

    private const RECLAMOS = 'Reclamos sin plazo, no se borran:';

    protected function setUp(): void
    {
        Soporte::limpiarBase();
    }

    private function solicitud(
        string $radicado,
        string $creadaUtc = self::VIEJA,
        ?string $telefono = '3000000001',
        string $tipo = 'cotizacion',
        string $servicio = 'agora',
        string $estado = 'nueva',
    ): void {
        Soporte::pdoAdmin()->prepare(
            'INSERT INTO solicitudes (radicado, creada_utc, tipo, servicio, nombre, telefono, mensaje, estado) '
            . 'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        )->execute([$radicado, $creadaUtc, $tipo, $servicio, 'Ana Pérez', $telefono, 'Mensaje secreto', $estado]);
    }

    private function evento(
        ?string $detalle,
        ?string $radicado = null,
        string $fechaUtc = self::VIEJA,
        string $tipo = 'consulta',
        ?int $id = null,
    ): int {
        $pdo = Soporte::pdoAdmin();
        $pdo->prepare(
            'INSERT INTO eventos_titular (id, radicado, tipo, fecha_utc, canal, atendido_por, detalle) '
            . "VALUES (?, ?, ?, ?, 'correo', 'Miguel', ?)",
        )->execute([$id, $radicado, $tipo, $fechaUtc, $detalle]);

        return (int) $pdo->lastInsertId();
    }

    private function conservar(string $radicado, string $hasta): void
    {
        Soporte::pdoAdmin()
            ->prepare('INSERT INTO conservar_solicitudes (radicado, hasta) VALUES (?, ?)')
            ->execute([$radicado, $hasta]);
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    private function correr(
        array $argumentos,
        mixed $plazos = ['solicitudes' => 7, 'reclamos' => null],
        string $ahoraUtc = self::AHORA,
        ?PDO $pdo = null,
    ): array {
        $pdo ??= Soporte::pdoSitio();
        $reloj = new RelojFijo(RelojFijo::utc($ahoraUtc));
        $comando = new ComandoTitular(
            new Titular($pdo, $reloj),
            'PH',
            new Vencimientos($pdo, $reloj, 'PH', $plazos),
        );

        return $comando->ejecutar('cli', $argumentos);
    }

    /**
     * @return array{codigo: int, salida: string, error: string}
     */
    private function borrar(
        string $radicado,
        ?string $plazo = '7',
        mixed $plazos = ['solicitudes' => 7, 'reclamos' => null],
        string $ahoraUtc = self::AHORA,
    ): array {
        $argumentos = ['borrar-vencida', $radicado, '--atendio', 'Juan'];

        return $this->correr($plazo === null ? $argumentos : [...$argumentos, '--plazo', $plazo], $plazos, $ahoraUtc);
    }

    /**
     * Los radicados que muestra `vencidas`, por grupo.
     *
     * @return array<string, list<string>>
     */
    private function grupos(
        mixed $plazos = ['solicitudes' => 7, 'reclamos' => null],
        string $ahoraUtc = self::AHORA,
    ): array {
        $resultado = $this->correr(['vencidas'], $plazos, $ahoraUtc);
        $this->assertSame(0, $resultado['codigo'], $resultado['error']);
        $lineas = explode("\n", rtrim($resultado['salida'], "\n"));
        $this->assertStringStartsWith('Plazos: ', array_shift($lineas));
        if ($lineas === ['Ninguna solicitud ha vencido.']) {
            return [];
        }
        $grupos = [];
        $titulo = '';
        foreach ($lineas as $linea) {
            if (str_ends_with($linea, ':')) {
                $titulo = $linea;
            } else {
                $grupos[$titulo][] = explode('  ', $linea)[0];
            }
        }

        return $grupos;
    }

    /**
     * Todo lo que hay en la base, para comprobar que algo no cambia nada.
     *
     * @return array<string, list<array<string, mixed>>>
     */
    private function foto(): array
    {
        $pdo = Soporte::pdoAdmin();
        $foto = [];
        foreach (['solicitudes', 'consentimientos', 'eventos_titular', 'conservar_solicitudes'] as $tabla) {
            $foto[$tabla] = $pdo->query("SELECT * FROM {$tabla} ORDER BY 1")->fetchAll();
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

    private function noHaVencido(string $radicado, string $ultimo, string $vence): string
    {
        return "No se borró nada: {$radicado} no ha vencido. Último contacto: {$ultimo}. Plazo: 7 años. Vence: {$vence}.";
    }

    private function porReclamo(string ...$radicados): string
    {
        return 'No se borró nada: la misma persona tiene un reclamo sin plazo definido (' . implode(', ', $radicados)
            . '). Se quedan todas hasta que ese plazo esté en la política y en config.php.';
    }

    // --- Los plazos de config.php ---

    /**
     * @return array<string, array{mixed}>
     */
    public static function plazosNoValidos(): array
    {
        return [
            'null' => [null],
            'texto' => ['2'],
            'cero' => [0],
            'negativo' => [-1],
            'veintiuno' => [21],
            'veinticuatro' => [24],
            'decimal' => [2.5],
            'true' => [true],
        ];
    }

    #[DataProvider('plazosNoValidos')]
    public function testUnPlazoNoValidoDetieneLosDosComandos(mixed $valor): void
    {
        $this->solicitud(self::A);
        $antes = $this->foto();
        $casos = [['solicitudes', ['solicitudes' => $valor, 'reclamos' => 5]]];
        if ($valor !== null) {
            $casos[] = ['reclamos', ['solicitudes' => 7, 'reclamos' => $valor]];
        }

        foreach ($casos as [$clave, $plazos]) {
            $mensaje = "titular: configuracion invalida: plazos_anios.{$clave}.";
            $this->afirmarRechazo($mensaje, $this->correr(['vencidas'], $plazos), 1);
            $this->afirmarRechazo($mensaje, $this->borrar(self::A, '7', $plazos), 1);
            // Se comprueba antes de mirar la base: aquí el radicado no existe.
            $this->afirmarRechazo($mensaje, $this->borrar(self::B, '7', $plazos), 1);
        }
        $this->assertSame($antes, $this->foto());
    }

    public function testSinPlazosOConOtraCosaEnSuLugarNoSeBorra(): void
    {
        $this->solicitud(self::A);
        $antes = $this->foto();
        $mensaje = 'titular: configuracion invalida: plazos_anios.solicitudes.';

        foreach ([null, 7, 'siete', [], [7, 7], ['reclamos' => 5], (object) ['solicitudes' => 7]] as $plazos) {
            $this->afirmarRechazo($mensaje, $this->correr(['vencidas'], $plazos), 1);
            $this->afirmarRechazo($mensaje, $this->borrar(self::A, '7', $plazos), 1);
        }

        // Quien arma el comando sin los plazos conserva los tres de siempre.
        $titular = new Titular(Soporte::pdoSitio(), new RelojFijo(RelojFijo::utc(self::AHORA)));
        $comando = new ComandoTitular($titular, 'PH');
        $this->afirmarRechazo($mensaje, $comando->ejecutar('cli', ['vencidas']), 1);
        $this->afirmarRechazo($mensaje, $comando->ejecutar('cli', ['borrar-vencida', self::A, '--atendio', 'Juan']), 1);
        $this->assertSame(0, $comando->ejecutar('cli', ['buscar', '3000000001'])['codigo']);
        $this->assertSame($antes, $this->foto());
    }

    public function testLosPlazosDeUnoYDeVeinteFuncionanEnLasDosClaves(): void
    {
        $this->solicitud(self::A, '2005-01-01 15:00:00', '3000000001');
        $this->solicitud(self::B, '2005-01-01 15:00:00', '3000000002', 'pqr', 'pqr');

        foreach ([1 => '1 año', 20 => '20 años'] as $plazo => $texto) {
            $plazos = ['solicitudes' => $plazo, 'reclamos' => $plazo];
            $salida = $this->correr(['vencidas'], $plazos)['salida'];
            $this->assertStringStartsWith("Plazos: solicitudes {$texto}; reclamos {$texto}; prueba sin definir.\n", $salida);
            $this->assertSame([self::BORRABLES => [self::A, self::B]], $this->grupos($plazos));
        }
        $this->assertSame(
            ['codigo' => 0, 'salida' => 'Solicitud ' . self::A . " borrada por plazo (20 años).\n", 'error' => ''],
            $this->borrar(self::A, '20', ['solicitudes' => 20]),
        );
        $this->assertSame(
            ['codigo' => 0, 'salida' => 'Solicitud ' . self::B . " borrada por plazo (1 año).\n", 'error' => ''],
            $this->borrar(self::B, '1', ['solicitudes' => 20, 'reclamos' => 1]),
        );
    }

    public function testElEjemploTraeLosPlazosSinDefinir(): void
    {
        $ejemplo = require dirname(__DIR__, 2) . '/servidor/privado/config.ejemplo.php';

        $this->assertSame(['solicitudes' => null, 'reclamos' => null, 'prueba' => null], $ejemplo['plazos_anios'] ?? null);
    }

    // --- Cuándo vence ---

    /**
     * @return array<string, array{string, string, int, string, string, bool}>
     */
    public static function fechas(): array
    {
        return [
            'el día antes' => ['2019-03-10 15:00:00', '2026-03-09 15:00:00', 7, '2019-03-10', '2026-03-10', false],
            'el mismo día' => ['2019-03-10 15:00:00', '2026-03-10 23:00:00', 7, '2019-03-10', '2026-03-10', false],
            'el día después' => ['2019-03-10 15:00:00', '2026-03-11 15:00:00', 7, '2019-03-10', '2026-03-10', true],
            '29 de febrero, el 1 de marzo' => ['2024-02-29 15:00:00', '2025-03-01 15:00:00', 1, '2024-02-29', '2025-03-01', false],
            '29 de febrero, el 2 de marzo' => ['2024-02-29 15:00:00', '2025-03-02 15:00:00', 1, '2024-02-29', '2025-03-01', true],
            '29 de febrero a otro bisiesto, ese día' => ['2020-02-29 15:00:00', '2024-02-29 15:00:00', 4, '2020-02-29', '2024-02-29', false],
            '29 de febrero a otro bisiesto, después' => ['2020-02-29 15:00:00', '2024-03-01 15:00:00', 4, '2020-02-29', '2024-02-29', true],
            'contacto a las 03:00 UTC' => ['2019-03-11 03:00:00', '2026-03-11 15:00:00', 7, '2019-03-10', '2026-03-10', true],
            'reloj a las 03:00 UTC' => ['2019-03-10 15:00:00', '2026-03-11 03:00:00', 7, '2019-03-10', '2026-03-10', false],
            'reloj un segundo antes de la medianoche de Bogotá' => ['2019-03-10 15:00:00', '2026-03-11 04:59:59', 7, '2019-03-10', '2026-03-10', false],
            'reloj en la medianoche de Bogotá' => ['2019-03-10 15:00:00', '2026-03-11 05:00:00', 7, '2019-03-10', '2026-03-10', true],
        ];
    }

    #[DataProvider('fechas')]
    public function testVenceElDiaDespuesDeCumplirElPlazoEnFechasDeBogota(
        string $creadaUtc,
        string $ahoraUtc,
        int $plazo,
        string $ultimo,
        string $vence,
        bool $vencida,
    ): void {
        $this->solicitud(self::A, $creadaUtc);
        $plazos = ['solicitudes' => $plazo];
        $anios = [1 => '1 año', 4 => '4 años', 7 => '7 años'][$plazo];

        $lista = $this->correr(['vencidas'], $plazos, $ahoraUtc)['salida'];
        $borrado = $this->borrar(self::A, (string) $plazo, $plazos, $ahoraUtc);

        if ($vencida) {
            $this->assertStringContainsString(
                "\n" . self::A . "  llegó {$ultimo}  último contacto {$ultimo}  venció {$vence}  cotizacion  agora\n",
                $lista,
            );
            $this->assertSame(0, $borrado['codigo'], $borrado['error']);
        } else {
            $this->assertSame("Plazos: solicitudes {$anios}; reclamos sin definir; prueba sin definir.\nNinguna solicitud ha vencido.\n", $lista);
            $this->afirmarRechazo(
                'No se borró nada: ' . self::A . " no ha vencido. Último contacto: {$ultimo}. Plazo: {$anios}. Vence: {$vence}.",
                $borrado,
            );
        }
    }

    // --- El último contacto es de la persona ---

    public function testUnaSolicitudRecienteDeLaMismaPersonaFrenaLasViejas(): void
    {
        $viejas = [];
        $persona = 0;
        foreach (self::FORMAS as $formaVieja) {
            foreach (self::FORMAS as $formaReciente) {
                foreach ([true, false] as $viejaPrimero) {
                    $persona += 1;
                    $sufijo = sprintf('%02d', $persona);
                    $vieja = [self::VIEJA, substr($formaVieja, 0, -2) . $sufijo];
                    $reciente = [self::RECIENTE, substr($formaReciente, 0, -2) . $sufijo];
                    foreach ($viejaPrimero ? [$vieja, $reciente] : [$reciente, $vieja] as $i => $datos) {
                        $this->solicitud("PH-20190101-{$sufijo}0{$i}", ...$datos);
                    }
                    $viejas[] = "PH-20190101-{$sufijo}0" . ($viejaPrimero ? 0 : 1);
                }
            }
        }

        $this->assertSame([], $this->grupos());
        $this->assertCount(32, $viejas);
        foreach ($viejas as $radicado) {
            $this->afirmarRechazo($this->noHaVencido($radicado, '2025-05-20', '2032-05-20'), $this->borrar($radicado));
        }
    }

    public function testCuentaLaSegundaYLaUltimaDeVariasSolicitudes(): void
    {
        foreach ([self::A, self::B, self::C] as $reciente) {
            Soporte::limpiarBase();
            foreach ([self::A, self::B, self::C] as $radicado) {
                $this->solicitud($radicado, $radicado === $reciente ? self::RECIENTE : self::VIEJA);
            }

            $this->assertSame([], $this->grupos(), $reciente);
        }
    }

    /**
     * @return array<string, array{string}>
     */
    public static function tiposQueCuentan(): array
    {
        $tipos = ['revocacion', 'baja-publicidad', 'supresion', 'consulta', 'reclamo'];

        return array_combine($tipos, array_map(static fn (string $tipo): array => [$tipo], $tipos));
    }

    #[DataProvider('tiposQueCuentan')]
    public function testUnEventoDeCualquieraDeSusSolicitudesEsUnContacto(string $tipo): void
    {
        $this->solicitud(self::D, telefono: '3000000009');
        // Un caso ya cerrado, para que sus anotaciones no frenen a nadie.
        $this->evento('Llamó.', id: 99);
        $radicados = [];
        foreach (['columna', 'detalle'] as $i => $fuente) {
            foreach ([0, 1, 2] as $nombrada) {
                $persona = "PH-20190102-0{$i}{$nombrada}";
                foreach ([0, 1, 2] as $numero) {
                    $this->solicitud("{$persona}{$numero}", telefono: "30000001{$i}{$nombrada}");
                    $radicados[] = "{$persona}{$numero}";
                }
                if ($fuente === 'columna') {
                    $this->evento(null, "{$persona}{$nombrada}", self::RECIENTE, $tipo);
                } else {
                    // Un detalle puede nombrar varios: cuentan todos, no solo el primero.
                    $detalle = "Sigue, caso 99: PH-20180101-0009, {$persona}{$nombrada}.";
                    $this->evento($detalle, null, self::RECIENTE, $tipo);
                }
            }
        }
        $this->evento('Cerrado, caso 99: listo.');

        $this->assertSame([self::BORRABLES => [self::D]], $this->grupos());
        $this->assertCount(18, $radicados);
        foreach ($radicados as $radicado) {
            $this->afirmarRechazo($this->noHaVencido($radicado, '2025-05-20', '2032-05-20'), $this->borrar($radicado));
        }
    }

    public function testElContactoEsElMasRecienteAunqueSeAnoteDePrimero(): void
    {
        $this->solicitud(self::A);
        $this->evento(null, self::A, '2019-03-10 15:00:00');
        $this->evento(null, self::A, '2019-02-10 15:00:00');

        $this->assertStringContainsString(
            '  último contacto 2019-03-10  venció 2026-03-10  ',
            $this->correr(['vencidas'])['salida'],
        );
    }

    public function testNombrarOtraAlBorrarNoEsUnContacto(): void
    {
        foreach ([self::A, self::B, self::C] as $i => $radicado) {
            $this->solicitud($radicado, telefono: "300000000{$i}");
        }
        $detalle = 'Siguen ' . self::A . ' y ' . self::C . '.';
        $borrada = $this->correr(
            ['borrar-vencida', self::B, '--atendio', 'Juan', '--plazo', '7', '--detalle', $detalle],
        );

        $this->assertSame(0, $borrada['codigo'], $borrada['error']);
        $this->assertStringEndsWith($detalle, $this->foto()['eventos_titular'][0]['detalle']);
        $this->assertSame([self::BORRABLES => [self::A, self::C]], $this->grupos());
        $this->assertSame(0, $this->borrar(self::A)['codigo']);
        $this->assertSame(0, $this->borrar(self::C)['codigo']);
    }

    public function testUnaConservacionNoEsUnContacto(): void
    {
        $this->solicitud(self::A);
        $this->evento('Se conserva ' . self::A, self::A, self::RECIENTE, 'conservacion');

        $this->assertSame([self::BORRABLES => [self::A]], $this->grupos());
        $this->assertSame(0, $this->borrar(self::A)['codigo']);
    }

    public function testUnaSuprimidaNoCuentaNiSale(): void
    {
        $this->solicitud(self::A);
        $this->solicitud(self::B, self::RECIENTE, estado: 'suprimida');
        $this->evento(null, self::B, self::RECIENTE);

        $this->assertSame([self::BORRABLES => [self::A]], $this->grupos());
    }

    public function testSinTelefonoCuentaSoloEseRadicado(): void
    {
        foreach ([null, ''] as $telefono) {
            Soporte::limpiarBase();
            $this->solicitud(self::A, telefono: $telefono);
            $this->solicitud(self::B, self::RECIENTE, $telefono);
            $this->solicitud(self::C, telefono: $telefono);
            $this->evento('Llamó por ' . self::C, null, self::RECIENTE);

            $this->assertSame([self::BORRABLES => [self::A]], $this->grupos());
            $this->assertSame(5, $this->borrar(self::C)['codigo']);
            $this->assertSame(0, $this->borrar(self::A)['codigo']);
        }
    }

    public function testUnNumeroDeOtroPaisQueTerminaIgualEsOtraPersona(): void
    {
        $this->solicitud(self::A, telefono: '3000000001');
        $this->solicitud(self::B, self::RECIENTE, '+13000000001');
        // Y dos veces el mismo número de otro país sí es la misma persona.
        $this->solicitud(self::C, telefono: '+13000000001');

        $this->assertSame([self::BORRABLES => [self::A]], $this->grupos());
    }

    /**
     * @return array<string, array{string, bool}>
     */
    public static function detalles(): array
    {
        return [
            'solo' => ['PH-20190101-0001', true],
            'entre paréntesis' => ['Llamó (PH-20190101-0001).', true],
            'en minúsculas' => ['llamó por ph-20190101-0001', true],
            'de segundo' => ['PH-20180101-0001 PH-20190101-0001', true],
            'más largo' => ['PH-20190101-00012', false],
            'más corto' => ['PH-20190101-001', false],
            'con la fecha corta' => ['PH-2019011-0001', false],
            'pegado a una letra' => ['XPH-20190101-0001', false],
            'pegado a una letra con tilde' => ['éPH-20190101-0001', false],
            'pegado a un número' => ['1PH-20190101-0001', false],
            'pegado a un guion' => ['-PH-20190101-0001', false],
            'de otro sitio' => ['SW-20190101-0001', false],
        ];
    }

    #[DataProvider('detalles')]
    public function testUnRadicadoSeReconoceEnteroEnElDetalle(string $detalle, bool $nombrado): void
    {
        $this->solicitud(self::A);
        $this->evento($detalle, null, self::RECIENTE);
        // Cerrado, para que no frene por ser un caso abierto.
        $this->evento('Cerrado, caso 1: listo.');

        $this->assertSame($nombrado ? [] : [self::BORRABLES => [self::A]], $this->grupos());
    }

    public function testUnRadicadoQueEmpiezaIgualQueOtroNoSeConfunde(): void
    {
        $this->solicitud('PH-20190101-0001', telefono: '3000000001');
        $this->solicitud('PH-20190101-00012', telefono: '3000000002');
        $this->evento('PH-20190101-00012', self::C, self::RECIENTE);

        $this->assertSame([self::BORRABLES => ['PH-20190101-0001']], $this->grupos());
    }

    public function testLasMinusculasEnLaBaseNoCambianElResultado(): void
    {
        foreach ([self::A, self::B, self::C] as $i => $radicado) {
            $this->solicitud(strtolower($radicado), telefono: "300000000{$i}");
        }
        $this->evento(null, strtolower(self::B), self::RECIENTE);
        $this->conservar(strtolower(self::C), '2030-01-01');

        $this->assertSame([self::BORRABLES => [strtolower(self::A)]], $this->grupos());
        $this->assertSame(5, $this->borrar(self::B)['codigo']);
        $this->assertSame(5, $this->borrar(self::C)['codigo']);
        $this->assertSame(0, $this->borrar(self::A)['codigo']);
    }

    public function testUnDetalleQueNoSePuedeLeerDetieneElBorrado(): void
    {
        $this->solicitud(self::A);
        $this->evento('Llamó por ' . self::A, null, self::RECIENTE);
        $antes = $this->foto();
        $pdo = Conexion::crear(['charset' => 'latin1'] + Soporte::config()['base_datos']);

        $error = null;
        try {
            $this->correr(['borrar-vencida', self::A, '--atendio', 'Juan', '--plazo', '7'], pdo: $pdo);
        } catch (Throwable $excepcion) {
            $error = $excepcion;
        }

        $this->assertInstanceOf(RuntimeException::class, $error);
        $this->assertSame('Detalle de evento no válido', $error->getMessage());
        $this->assertFalse($pdo->inTransaction());
        $this->assertSame($antes, $this->foto());
    }

    // --- Casos abiertos ---

    public function testUnCasoAbiertoFrenaTodasLasDeLaPersonaQueNombra(): void
    {
        foreach (self::FORMAS as $forma) {
            foreach ([self::A, self::B] as $nombrada) {
                Soporte::limpiarBase();
                $this->solicitud(self::A, telefono: '3000000001');
                $this->solicitud(self::B, telefono: $forma);
                $this->solicitud(self::C, telefono: '3000000002');
                $this->evento("Pide sus datos. {$nombrada}");

                $this->assertSame(
                    [self::BORRABLES => [self::C], self::ESPERAN => [self::A, self::B]],
                    $this->grupos(),
                    "{$forma}, nombra {$nombrada}",
                );
                foreach ([self::A, self::B] as $radicado) {
                    $this->afirmarRechazo('No se borró nada: hay casos abiertos (1).', $this->borrar($radicado));
                }
                $this->assertSame(0, $this->borrar(self::C)['codigo']);
            }
        }
    }

    public function testUnCasoTocaLoQueNombraCualquieraDeSusAnotaciones(): void
    {
        $anotaciones = [
            'en el detalle de la segunda' => ['Sigue, caso 1: era por ' . self::A, null],
            'en la columna de la segunda' => ['Sigue, caso 1: ya se sabe de quién es', self::A],
        ];
        foreach ($anotaciones as $etiqueta => [$detalle, $columna]) {
            Soporte::limpiarBase();
            $this->solicitud(self::A, telefono: '3000000001');
            $this->solicitud(self::B, telefono: '3000000002');
            $this->evento('Pide sus datos y no dice el radicado.');
            $this->evento($detalle, $columna);
            $this->evento('Sigue, caso 1: se le escribió.');

            $this->assertSame(
                [self::BORRABLES => [self::B], self::ESPERAN => [self::A]],
                $this->grupos(),
                $etiqueta,
            );
        }
    }

    public function testUnCasoQueNoNombraNingunaQueExistaFrenaTodas(): void
    {
        foreach ([null, 'Llamó.', 'Pide lo de PH-20190101-0009', 'Pide lo de PH-20190101-01'] as $detalle) {
            Soporte::limpiarBase();
            $this->solicitud(self::A, telefono: '3000000001');
            $this->solicitud(self::B, telefono: null);
            $this->solicitud(self::C, telefono: '573000000001');
            $this->evento($detalle);

            $this->assertSame([self::ESPERAN => [self::A, self::B, self::C]], $this->grupos(), (string) $detalle);
            foreach ([self::A, self::B, self::C] as $radicado) {
                // Con dos solicitudes de la misma persona, el caso sale una sola vez.
                $this->afirmarRechazo('No se borró nada: hay casos abiertos (1).', $this->borrar($radicado));
            }
        }
    }

    public function testUnCasoQueSoloNombraUnaSuprimidaNoFrenaLasDemas(): void
    {
        $this->solicitud(self::A);
        $this->solicitud(self::B, telefono: null, estado: 'suprimida');
        $this->evento('Pide la constancia de ' . self::B);

        $this->assertSame([self::BORRABLES => [self::A]], $this->grupos());
    }

    public function testUnCasoCerradoNoFrenaYReabiertoSi(): void
    {
        $this->solicitud(self::A);
        $this->evento('Pide sus datos. ' . self::A);
        $this->evento('Cerrado, caso 1: se le respondió.');
        $this->assertSame([self::BORRABLES => [self::A]], $this->grupos());

        $this->evento('Abierto, caso 1: volvió a escribir.');
        $this->assertSame([self::ESPERAN => [self::A]], $this->grupos());
    }

    public function testElCasoUnoYElOnceNoSeConfunden(): void
    {
        $this->solicitud(self::A, telefono: '3000000001');
        $this->solicitud(self::B, telefono: '3000000002');
        $this->evento('Pide sus datos. ' . self::A, id: 1);
        $this->evento('Pide sus datos. ' . self::B, id: 11);
        $this->evento('Sigue, caso 11: es por ' . self::B);

        $this->afirmarRechazo('No se borró nada: hay casos abiertos (1).', $this->borrar(self::A));
        $this->afirmarRechazo('No se borró nada: hay casos abiertos (11).', $this->borrar(self::B));

        $this->evento('Cerrado, caso 11: listo.');
        $this->assertSame([self::BORRABLES => [self::B], self::ESPERAN => [self::A]], $this->grupos());
        $this->evento('Abierto, caso 11: volvió.');
        $this->evento('Cerrado, caso 1: listo.');
        $this->assertSame([self::BORRABLES => [self::A], self::ESPERAN => [self::B]], $this->grupos());
    }

    public function testLosCasosAbiertosSonLosDeLaConsultaDeLaGuia(): void
    {
        $guia = str_replace("\r\n", "\n", (string) file_get_contents(dirname(__DIR__, 2) . '/docs/operacion.md'));
        preg_match_all('/```sql\n(.*?)```/s', $guia, $bloques);
        $consultas = array_values(array_filter(
            $bloques[1],
            static fn (string $sql): bool => str_contains($sql, 'FROM eventos_titular'),
        ));

        $this->solicitud(self::A);
        $this->evento('Pide sus datos. ' . self::A);
        $this->evento(null, tipo: 'reclamo');
        $this->evento('Constancia', self::A);
        $this->evento('Pide otra cosa: dice que tiene el caso 1');
        $this->evento('Cerrado, caso 4: listo.');
        $this->evento('Cerrado, caso 2: listo.');
        $this->evento('Abierto, caso 2: volvió.');
        $this->evento('Cerrado de una vez, sin caso');
        $this->evento('Sigue, caso 99: ese no existe');
        $this->evento('Pregunta: por lo suyo, caso 1');
        $this->evento('Sigue, caso 10: nota');
        $this->evento('Sigue, caso 1: Cerrado no está');
        $this->evento('Llamó, caso 3 veces: pide sus datos');

        $abiertos = array_map(intval(...), array_column(Soporte::pdoSitio()->query($consultas[1])->fetchAll(), 'caso'));

        $this->assertSame([1, 2, 10, 13], $abiertos);
        $this->afirmarRechazo('No se borró nada: hay casos abiertos (1, 2, 10, 13).', $this->borrar(self::A));
    }

    // --- La lista ---

    public function testLaListaMuestraLosPlazosYLosGruposEnOrden(): void
    {
        $this->solicitud('PH-20190301-0001', '2019-03-01 15:00:00', '3000000001', servicio: 'web');
        $this->solicitud('PH-20190101-0003', self::VIEJA, '3000000003');
        $this->solicitud('PH-20190101-0002', self::VIEJA, '3000000002');
        $this->solicitud('PH-20181201-0001', '2018-12-01 15:00:00', '3000000004');
        $this->solicitud('PH-20190102-0001', '2019-01-02 15:00:00', '3000000005');
        $this->solicitud('PH-20190103-0001', '2019-01-03 15:00:00', '3000000006', 'pqr', 'pqr');
        $this->solicitud('PH-20190104-0001', '2019-01-04 15:00:00', '3000000007', 'datos-personales', 'datos-personales');
        $this->solicitud('PH-20250101-0001', self::RECIENTE, '3000000008');
        $this->solicitud('PH-20190105-0001', '2019-01-05 15:00:00', '3000000006');
        $this->solicitud('PH-20190106-0001', '2019-01-06 15:00:00', '3000000007');
        $this->evento(null, 'PH-20181201-0001', '2019-03-10 15:00:00');
        $this->evento('Pide PH-20190102-0001', id: 12);
        $this->evento('Pide PH-20190102-0001 y PH-20190104-0001', id: 15);
        $antes = $this->foto();

        $resultado = $this->correr(['vencidas']);

        $this->assertSame(
            [
                'codigo' => 0,
                'salida' => <<<'TEXTO'
                    Plazos: solicitudes 7 años; reclamos sin definir; prueba sin definir.
                    Se pueden borrar, después de mirarlas:
                    PH-20190101-0002  llegó 2019-01-01  último contacto 2019-01-01  venció 2026-01-01  cotizacion  agora
                    PH-20190101-0003  llegó 2019-01-01  último contacto 2019-01-01  venció 2026-01-01  cotizacion  agora
                    PH-20190301-0001  llegó 2019-03-01  último contacto 2019-03-01  venció 2026-03-01  cotizacion  web
                    PH-20181201-0001  llegó 2018-12-01  último contacto 2019-03-10  venció 2026-03-10  cotizacion  agora
                    Esperan, por un caso abierto:
                    PH-20190102-0001  llegó 2019-01-02  último contacto 2019-01-02  venció 2026-01-02  cotizacion  agora  casos 12, 15
                    PH-20190106-0001  llegó 2019-01-06  último contacto 2019-01-06  venció 2026-01-06  cotizacion  agora  casos 15  reclamos PH-20190104-0001
                    Esperan, por un reclamo sin plazo de la misma persona:
                    PH-20190105-0001  llegó 2019-01-05  último contacto 2019-01-05  venció 2026-01-05  cotizacion  agora  reclamos PH-20190103-0001
                    Reclamos sin plazo, no se borran:
                    PH-20190103-0001  llegó 2019-01-03  último contacto 2019-01-05  venció 2026-01-05  pqr  pqr
                    PH-20190104-0001  llegó 2019-01-04  último contacto 2019-01-06  venció 2026-01-06  datos-personales  datos-personales  casos 15

                    TEXTO,
                'error' => '',
            ],
            $resultado,
        );
        $this->assertDoesNotMatchRegularExpression('/Ana|30000000|secreto/', $resultado['salida']);
        $this->assertSame($antes, $this->foto());
    }

    public function testSinNingunaVencidaLoDice(): void
    {
        foreach ([[], [self::A]] as $radicados) {
            foreach ($radicados as $radicado) {
                $this->solicitud($radicado, self::RECIENTE);
            }
            $this->assertSame(
                [
                    'codigo' => 0,
                    'salida' => "Plazos: solicitudes 7 años; reclamos 5 años; prueba sin definir.\nNinguna solicitud ha vencido.\n",
                    'error' => '',
                ],
                $this->correr(['vencidas'], ['solicitudes' => 7, 'reclamos' => 5]),
            );
        }
    }

    // --- Reclamos y conservadas ---

    #[DataProvider('tiposDeReclamo')]
    public function testUnReclamoSoloSeBorraConSuPropioPlazo(string $tipo): void
    {
        $this->solicitud(self::A, tipo: $tipo, servicio: $tipo);
        $antes = $this->foto();
        $sinPlazo = 'No se borró nada: ' . self::A . " es de tipo {$tipo} y no tiene plazo definido.";

        foreach ([['solicitudes' => 7], ['solicitudes' => 7, 'reclamos' => null]] as $plazos) {
            $this->assertSame([self::RECLAMOS => [self::A]], $this->grupos($plazos));
            $this->afirmarRechazo($sinPlazo, $this->borrar(self::A, '7', $plazos));
        }
        // Aparte solo salen cuando pasa el plazo de las solicitudes.
        $this->assertSame([], $this->grupos(['solicitudes' => 8]));

        $this->assertSame([], $this->grupos(['solicitudes' => 7, 'reclamos' => 8]));
        $this->assertSame([self::BORRABLES => [self::A]], $this->grupos(['solicitudes' => 8, 'reclamos' => 5]));
        $this->afirmarRechazo(
            'No se borró nada: escribiste 8 y config.php dice 5. Compara los dos con la sección 8 de la política.',
            $this->borrar(self::A, '8', ['solicitudes' => 8, 'reclamos' => 5]),
        );
        $this->assertSame($antes, $this->foto());
        $this->assertSame(
            ['codigo' => 0, 'salida' => 'Solicitud ' . self::A . " borrada por plazo (5 años).\n", 'error' => ''],
            $this->borrar(self::A, '5', ['solicitudes' => 8, 'reclamos' => 5]),
        );
    }

    /**
     * @return array<string, array{string}>
     */
    public static function tiposDeReclamo(): array
    {
        return ['pqr' => ['pqr'], 'datos personales' => ['datos-personales']];
    }

    /**
     * Borrar la cotización quitaría el contacto de 2022, y el reclamo de 2018
     * vencería cuatro años antes cuando se definiera su plazo.
     */
    #[DataProvider('tiposDeReclamo')]
    public function testUnReclamoSinPlazoFrenaLasOtrasDeSuPersona(string $tipo): void
    {
        $this->solicitud(self::A, '2018-01-01 15:00:00', '+573000000001', $tipo);
        $this->solicitud(self::B, '2022-01-01 15:00:00');
        $antes = $this->foto();

        foreach ([['solicitudes' => 3], ['solicitudes' => 3, 'reclamos' => null]] as $plazos) {
            $this->assertSame([self::POR_RECLAMO => [self::B], self::RECLAMOS => [self::A]], $this->grupos($plazos));
            // También sin --plazo, y antes de mirar si es el de config.php.
            foreach ([null, '3', '4'] as $plazo) {
                $this->afirmarRechazo($this->porReclamo(self::A), $this->borrar(self::B, $plazo, $plazos));
            }
        }
        $this->assertSame($antes, $this->foto());

        // Con el plazo definido, el reclamo cuenta desde 2022 y la otra se borra como siempre.
        $plazos = ['solicitudes' => 3, 'reclamos' => 10];
        $en2029 = '2029-06-15 15:00:00';
        $this->afirmarRechazo(
            'No se borró nada: ' . self::A . ' no ha vencido. Último contacto: 2022-01-01. Plazo: 10 años. Vence: 2032-01-01.',
            $this->borrar(self::A, '10', $plazos, $en2029),
        );
        $this->assertSame([self::BORRABLES => [self::B]], $this->grupos($plazos, $en2029));
        $this->assertSame(0, $this->borrar(self::B, '3', $plazos, $en2029)['codigo']);
        $this->assertSame([['radicado' => self::A, 'hasta' => '2032-01-02']], $this->foto()['conservar_solicitudes']);
    }

    public function testVariosReclamosSinPlazoFrenanAunqueEstenConservadosONoSeanLosPrimeros(): void
    {
        $this->solicitud(self::A);
        $this->solicitud(self::B, telefono: '573000000001', tipo: 'pqr');
        $this->solicitud(self::C);
        $this->solicitud(self::D, telefono: '00573000000001', tipo: 'datos-personales');
        $this->conservar(self::B, '2030-01-01');
        $this->conservar(self::D, '2030-01-01');
        // De otra persona, con el reclamo más nuevo: también la frena.
        [$otra, $reclamo] = ['PH-20190101-0005', 'PH-20190101-0006'];
        $this->solicitud($otra, telefono: '3000000002');
        $this->solicitud($reclamo, '2019-03-01 15:00:00', '3000000002', 'pqr');

        $this->assertSame(
            [self::POR_RECLAMO => [self::A, self::C, $otra], self::RECLAMOS => [$reclamo]],
            $this->grupos(),
        );
        // La lista los nombra todos, en cada una de las dos que esperan por ellos.
        $this->assertSame(
            2,
            substr_count($this->correr(['vencidas'])['salida'], '  reclamos ' . self::B . ', ' . self::D . "\n"),
        );
        $this->afirmarRechazo($this->porReclamo($reclamo), $this->borrar($otra));
        foreach ([self::A, self::C] as $radicado) {
            $this->afirmarRechazo($this->porReclamo(self::B, self::D), $this->borrar($radicado));
        }
    }

    public function testUnReclamoDeOtraPersonaOYaSuprimidoNoFrena(): void
    {
        $this->solicitud(self::A);
        $this->solicitud(self::B, telefono: null, tipo: 'pqr', estado: 'suprimida');
        $this->solicitud(self::C, telefono: '+13000000001', tipo: 'pqr');
        $this->solicitud(self::D, telefono: null, tipo: 'pqr');
        $this->solicitud('PH-20190101-0005', telefono: null);
        // Suprimida a mano, sin quitarle el teléfono: es de la misma persona y tampoco frena.
        $this->solicitud('PH-20190101-0006', telefono: '3000000001', tipo: 'pqr', estado: 'suprimida');

        $this->assertSame(
            [self::BORRABLES => [self::A, 'PH-20190101-0005'], self::RECLAMOS => [self::C, self::D]],
            $this->grupos(),
        );
        $this->assertSame(0, $this->borrar(self::A)['codigo']);
        $this->assertSame(0, $this->borrar('PH-20190101-0005')['codigo']);
    }

    public function testUnaConservadaNoSaleNiSeBorraHastaEseDia(): void
    {
        $this->solicitud(self::A, telefono: '3000000001');
        $this->solicitud(self::B, telefono: '3000000002');
        $this->solicitud(self::C, telefono: '3000000003', tipo: 'pqr');
        $this->conservar(self::A, '2026-06-16');
        $this->conservar(self::C, '2026-06-16');

        $this->assertSame([self::BORRABLES => [self::B]], $this->grupos());
        $this->afirmarRechazo('No se borró nada: ' . self::A . ' se conserva hasta 2026-06-16.', $this->borrar(self::A));
        // A las 04:59 UTC del 16 todavía es 15 en Bogotá; a las 05:00 ya es ese día.
        $this->assertSame([self::BORRABLES => [self::B]], $this->grupos(ahoraUtc: '2026-06-16 04:59:59'));
        $todas = [self::BORRABLES => [self::A, self::B], self::RECLAMOS => [self::C]];
        $this->assertSame($todas, $this->grupos(ahoraUtc: '2026-06-16 05:00:00'));
        $this->assertSame($todas, $this->grupos(ahoraUtc: '2026-07-01 15:00:00'));
        $this->assertSame(0, $this->borrar(self::A, ahoraUtc: '2026-06-16 05:00:00')['codigo']);
    }

    // --- El borrado ---

    public function testSoloSeBorranLasQueLaListaMuestraParaBorrar(): void
    {
        foreach ([null, 5] as $reclamos) {
            Soporte::limpiarBase();
            $plazos = ['solicitudes' => 7, 'reclamos' => $reclamos];
            $this->solicitud('PH-20190101-0001', telefono: '3000000001');
            $this->solicitud('PH-20190101-0002', telefono: '573000000001');
            $this->solicitud('PH-20190101-0003', self::RECIENTE, '3000000002');
            $this->solicitud('PH-20190101-0004', telefono: '+573000000002');
            $this->solicitud('PH-20190101-0005', telefono: null, estado: 'suprimida');
            $this->solicitud('PH-20190101-0006', telefono: '3000000003');
            $this->solicitud('PH-20190101-0007', telefono: '3000000004', tipo: 'pqr');
            $this->solicitud('PH-20190101-0008', telefono: '3000000005', tipo: 'datos-personales');
            $this->solicitud('PH-20190101-0009', telefono: '3000000006');
            $this->solicitud('PH-20190101-0010', telefono: '3000000006', tipo: 'pqr');
            $this->solicitud('PH-20190101-0011', telefono: '+13000000001');
            $this->solicitud('PH-20190101-0012', telefono: null);
            $this->solicitud('PH-20190101-0013', '2020-12-01 15:00:00', '3000000007', 'pqr');
            $this->solicitud('PH-20190101-0014', telefono: '3000000008', tipo: 'pqr');
            $this->solicitud('PH-20190101-0015', telefono: '573000000008');
            $this->conservar('PH-20190101-0006', '2030-01-01');
            $this->evento('Pide lo de PH-20190101-0009');

            $borrables = $this->grupos($plazos)[self::BORRABLES];
            $radicados = array_column($this->foto()['solicitudes'], 'radicado');
            $this->assertCount(15, $radicados);
            $borradas = [];
            foreach ($radicados as $radicado) {
                $numero = (int) substr($radicado, -4);
                $plazo = $reclamos !== null && in_array($numero, [7, 8, 10, 13, 14], true) ? '5' : '7';
                if ($this->borrar($radicado, $plazo, $plazos)['codigo'] === 0) {
                    $borradas[] = $radicado;
                }
            }

            sort($borrables);
            $this->assertSame($borrables, $borradas);
            $esperadas = $reclamos === null ? [1, 2, 11, 12] : [1, 2, 7, 8, 11, 12, 13, 14, 15];
            $this->assertSame(
                array_map(static fn (int $numero): string => sprintf('PH-20190101-%04d', $numero), $esperadas),
                $borradas,
            );
            $vencimientos = array_filter(
                $this->foto()['eventos_titular'],
                static fn (array $evento): bool => $evento['tipo'] === 'vencimiento',
            );
            $this->assertSame($borradas, array_values(array_column($vencimientos, 'radicado')));
        }
    }

    /**
     * @return array<string, array{array{solicitudes: int, reclamos: int}, string, string, string}>
     */
    public static function plazosDistintos(): array
    {
        return [
            'reclamos más corto' => [['solicitudes' => 7, 'reclamos' => 2], 'pqr', 'cotizacion', '2030-01-01'],
            'reclamos más largo' => [['solicitudes' => 7, 'reclamos' => 10], 'cotizacion', 'pqr', '2033-01-01'],
        ];
    }

    /**
     * @param array{solicitudes: int, reclamos: int} $plazos
     */
    #[DataProvider('plazosDistintos')]
    public function testBorrarUnaNoAdelantaLasDeMayorPlazoDeLaMismaPersona(
        array $plazos,
        string $tipoCorto,
        string $tipoLargo,
        string $vence,
    ): void {
        $corto = (string) min($plazos);
        $largo = (string) max($plazos);
        $unDiaMas = substr($vence, 0, -1) . '2';
        // El último contacto (2023) es de la que vence primero; las otras son de 2010.
        $this->solicitud(self::A, '2023-01-01 15:00:00', tipo: $tipoCorto);
        foreach ([self::B, self::C, self::D] as $radicado) {
            $this->solicitud($radicado, '2010-01-01 15:00:00', '573000000001', $tipoLargo);
        }
        $this->solicitud('PH-20190101-0005', '2010-01-01 15:00:00', '3000000002', $tipoLargo);
        // Vigente y de otra persona: no se anota.
        $this->solicitud('PH-20190101-0006', '2026-06-01 15:00:00', '3000000003', $tipoLargo);
        $this->conservar(self::C, '2027-01-01');
        $this->conservar(self::D, '2040-01-01');
        $ahora = $corto === '7' ? '2030-06-15 15:00:00' : self::AHORA;
        $antes = $this->foto();

        $this->assertSame([self::BORRABLES => ['PH-20190101-0005', self::A]], $this->grupos($plazos, $ahora));
        // Sin confirmar el plazo no se anota nada.
        $this->assertSame(0, $this->borrar(self::A, null, $plazos, $ahora)['codigo']);
        $this->assertSame($antes, $this->foto());
        $this->assertSame(0, $this->borrar(self::A, $corto, $plazos, $ahora)['codigo']);

        $this->assertSame(
            [
                ['radicado' => self::B, 'hasta' => $unDiaMas],
                ['radicado' => self::C, 'hasta' => $unDiaMas],
                ['radicado' => self::D, 'hasta' => '2040-01-01'],
            ],
            $this->foto()['conservar_solicitudes'],
        );
        $this->assertSame(array_slice($antes['solicitudes'], 1), array_slice($this->foto()['solicitudes'], 1));
        foreach ([$ahora, "{$vence} 15:00:00"] as $momento) {
            $this->assertSame([self::BORRABLES => ['PH-20190101-0005']], $this->grupos($plazos, $momento));
            $this->afirmarRechazo(
                'No se borró nada: ' . self::B . " se conserva hasta {$unDiaMas}.",
                $this->borrar(self::B, $largo, $plazos, $momento),
            );
        }
        // El día después de vencer, contado desde el contacto de 2023, ya se puede.
        $this->assertSame(0, $this->borrar(self::B, $largo, $plazos, "{$unDiaMas} 15:00:00")['codigo']);
    }

    public function testSinPlazoOConOtroNoSeBorraYConElMismoSi(): void
    {
        $this->solicitud(self::A);
        $this->evento(null, self::A, '2019-03-10 15:00:00');
        $antes = $this->foto();

        $this->assertSame(
            [
                'codigo' => 0,
                'salida' => 'Todavía no se borró nada. ' . self::A
                    . ": último contacto 2019-03-10, plazo 7 años, venció 2026-03-10.\n"
                    . 'Compara ese plazo con la sección 8 de la política. '
                    . "Si es el mismo, repite el comando con --plazo 7.\n",
                'error' => '',
            ],
            $this->borrar(self::A, null),
        );
        foreach (['1', '3', '6', '8', '20'] as $otro) {
            $this->afirmarRechazo(
                "No se borró nada: escribiste {$otro} y config.php dice 7. Compara los dos con la sección 8 de la política.",
                $this->borrar(self::A, $otro),
            );
        }
        $this->assertSame($antes, $this->foto());

        $this->assertSame(
            ['codigo' => 0, 'salida' => 'Solicitud ' . self::A . " borrada por plazo (7 años).\n", 'error' => ''],
            $this->borrar(self::A),
        );
    }

    public function testBorrarQuitaLosDatosYDejaUnSoloEvento(): void
    {
        $this->solicitud(self::A);
        $this->solicitud(self::B);
        Soporte::pdoAdmin()->exec(
            'INSERT INTO consentimientos (radicado, creado_utc, ip, user_agent, pagina_url, terminos_version, '
            . 'terminos_huella, terminos_texto, datos_version, datos_huella, datos_texto, obligatorias_marcadas, '
            . "publicidad, publicidad_texto, metodo) VALUES ('" . self::A . "', '" . self::VIEJA . "', '127.0.0.1', "
            . "'Agente', 'https://pharos.example/', 1, 'a', 'Términos', 1, 'b', 'Datos', 1, 0, 'Publicidad', 'web')",
        );
        $antes = $this->foto();
        $pdo = Soporte::pdoSitio();
        $pdo->exec('SET TIMESTAMP = ' . RelojFijo::utc(self::AHORA)->getTimestamp());

        $resultado = $this->correr(
            ['borrar-vencida', self::A, '--atendio', 'Juan Pérez', '--plazo', '7', '--detalle', 'Revisión de junio'],
            pdo: $pdo,
        );

        $this->assertSame(0, $resultado['codigo'], $resultado['error']);
        $esperada = $antes;
        $esperada['solicitudes'][0] = [
            'nombre' => null,
            'telefono' => null,
            'mensaje' => null,
            'estado' => 'suprimida',
            'suprimida_utc' => self::AHORA,
        ] + $antes['solicitudes'][0];
        $evento = [
            'id' => 1,
            'radicado' => self::A,
            'tipo' => 'vencimiento',
            'fecha_utc' => self::AHORA,
            'canal' => 'interno',
            'atendido_por' => 'Juan Pérez',
            'detalle' => 'Plazo de 7 años: último contacto 2019-01-01. Revisión de junio',
        ];
        $esperada['eventos_titular'] = [$evento];
        $this->assertEquals($esperada, $this->foto());

        $despues = $this->foto();
        $this->afirmarRechazo('La solicitud ' . self::A . ' ya estaba suprimida.', $this->borrar(self::A), 4);
        $this->assertSame($despues, $this->foto());

        // La otra de la misma persona no queda como si hubiera habido un contacto.
        $this->assertSame([self::BORRABLES => [self::B]], $this->grupos());
        $this->assertSame(0, $this->borrar(self::B)['codigo']);
        $this->assertSame(
            'Plazo de 7 años: último contacto 2019-01-01.',
            $this->foto()['eventos_titular'][1]['detalle'],
        );
    }

    public function testSiFallaElEventoLaSolicitudQuedaComoEstaba(): void
    {
        $this->solicitud(self::A);
        $antes = $this->foto();
        $admin = Soporte::pdoAdmin();
        $pdo = Soporte::pdoSitio();
        $admin->exec('DROP TRIGGER IF EXISTS falla_evento_prueba');
        $admin->exec(
            'CREATE TRIGGER falla_evento_prueba BEFORE INSERT ON eventos_titular '
            . "FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falla de prueba'",
        );
        $error = null;
        try {
            $this->correr(['borrar-vencida', self::A, '--atendio', 'Juan', '--plazo', '7'], pdo: $pdo);
        } catch (PDOException $excepcion) {
            $error = $excepcion;
        } finally {
            $admin->exec('DROP TRIGGER IF EXISTS falla_evento_prueba');
        }

        $this->assertSame('45000', $error?->getCode());
        $this->assertFalse($pdo->inTransaction());
        $this->assertSame($antes, $this->foto());
    }

    public function testCadaRechazoTieneSuMensajeYSuTurno(): void
    {
        $this->solicitud(self::A, self::RECIENTE, '3000000001', 'pqr');
        $this->solicitud(self::B, self::RECIENTE, '3000000002');
        $this->solicitud(self::C, telefono: '3000000003');
        $this->solicitud(self::D, telefono: '3000000004');
        $this->solicitud('PH-20190101-0005', telefono: null, estado: 'suprimida');
        // B, C y D tienen además un reclamo sin plazo: se dice después de lo suyo.
        $this->solicitud('PH-20190101-0007', telefono: '3000000002', tipo: 'pqr');
        $this->solicitud('PH-20190101-0008', telefono: '3000000003', tipo: 'pqr');
        $this->solicitud('PH-20190101-0009', telefono: '3000000004', tipo: 'pqr');
        foreach ([self::A, self::B, self::C] as $radicado) {
            $this->conservar($radicado, '2030-01-01');
        }
        // Dos casos que no nombran a nadie: frenan todas.
        $this->evento('Llamó.', id: 12);
        $this->evento('Llamó.', id: 15);
        $antes = $this->foto();
        $rechazos = [
            'PH-20190101-0006' => [3, 'No existe la solicitud PH-20190101-0006.'],
            'PH-20190101-0005' => [4, 'La solicitud PH-20190101-0005 ya estaba suprimida.'],
            self::A => [5, 'No se borró nada: ' . self::A . ' es de tipo pqr y no tiene plazo definido.'],
            self::B => [5, $this->noHaVencido(self::B, '2025-05-20', '2032-05-20')],
            self::C => [5, 'No se borró nada: ' . self::C . ' se conserva hasta 2030-01-01.'],
            self::D => [5, 'No se borró nada: hay casos abiertos (12, 15).'],
        ];

        foreach ($rechazos as $radicado => [$codigo, $mensaje]) {
            // El plazo se mira de último: ninguno llega ahí.
            foreach ([null, '3', '7'] as $plazo) {
                $this->afirmarRechazo($mensaje, $this->borrar($radicado, $plazo), $codigo);
            }
        }
        $this->assertSame($antes, $this->foto());
    }

    public function testUnRechazoNoDejaLaTransaccionAbierta(): void
    {
        $this->solicitud(self::A, self::RECIENTE);
        foreach ([self::A => 5, self::B => 3] as $radicado => $codigo) {
            $pdo = Soporte::pdoSitio();
            $resultado = $this->correr(['borrar-vencida', $radicado, '--atendio', 'Juan'], pdo: $pdo);
            $this->assertSame($codigo, $resultado['codigo']);
            $this->assertFalse($pdo->inTransaction());
        }
        foreach ([['suprimir', self::B], ['evento', 'consulta', '--radicado', self::B]] as $argumentos) {
            $pdo = Soporte::pdoSitio();
            $resultado = $this->correr([...$argumentos, '--canal', 'correo', '--atendio', 'Juan'], pdo: $pdo);
            $this->assertSame(3, $resultado['codigo']);
            $this->assertFalse($pdo->inTransaction());
        }
    }

    // --- Los argumentos ---

    /**
     * @return array<string, array{list<string>, string}>
     */
    public static function argumentosNoValidos(): array
    {
        $borrar = ['borrar-vencida', self::A];
        $completo = [...$borrar, '--atendio', 'Juan'];
        $casos = [
            'vencidas con algo más' => [['vencidas', '7'], 'Argumento inesperado.'],
            'vencidas con una opción' => [['vencidas', '--plazo', '7'], 'La opción --plazo no existe.'],
            'sin nada' => [['borrar-vencida'], 'Falta el radicado.'],
            'sin radicado' => [['borrar-vencida', '--atendio', 'Juan'], 'Falta el radicado.'],
            'radicado de otro sitio' => [['borrar-vencida', 'SW-20190101-0001', '--atendio', 'Juan'], 'El radicado no tiene el formato válido.'],
            'sin quien atiende' => [$borrar, 'Quien atiende no es válido.'],
            'quien atiende con espacio' => [[...$borrar, '--atendio', ' Juan'], 'Quien atiende no es válido.'],
            'con canal' => [[...$completo, '--canal', 'correo'], 'La opción --canal no existe.'],
            'opción repetida' => [[...$completo, '--plazo', '7', '--plazo', '7'], 'La opción --plazo está repetida.'],
            'opción sin valor' => [[...$completo, '--plazo'], 'Falta el valor de --plazo.'],
            'argumento suelto' => [[...$completo, '7'], 'Argumento inesperado.'],
            'detalle largo' => [[...$completo, '--detalle', str_repeat('ñ', 901)], 'El detalle no puede pasar de 900 caracteres.'],
        ];
        foreach (['', '0', '-1', '21', '30', '100', '07', '7.0', '+7', ' 7', '7 ', "7\n", 'siete'] as $plazo) {
            $casos['plazo ' . json_encode($plazo)] = [[...$completo, '--plazo', $plazo], 'El plazo no es válido.'];
        }

        return $casos;
    }

    /**
     * @param list<string> $argumentos
     */
    #[DataProvider('argumentosNoValidos')]
    public function testLosArgumentosNoValidosSalenConDosYNoCambianNada(array $argumentos, string $mensaje): void
    {
        $this->solicitud(self::A);
        $antes = $this->foto();

        $resultado = $this->correr($argumentos);

        $this->assertSame(2, $resultado['codigo']);
        $this->assertSame('', $resultado['salida']);
        $this->assertStringStartsWith("Error: {$mensaje}\nUso: php titular.php suprimir ", $resultado['error']);
        $this->assertStringEndsWith(
            ' | buscar <telefono> | vencidas'
            . ' | borrar-vencida <radicado> --atendio <nombre> [--plazo <años>] [--detalle <texto>]'
            . ' | conservar <radicado> --hasta <AAAA-MM-DD> --atendio <nombre> --detalle <motivo>'
            . ' [--confirmar-anios <años>] [--corrige <AAAA-MM-DD>]'
            . " | borrar-prueba <radicado> --atendio <nombre> [--plazo <años>] [--detalle <texto>]\n",
            $resultado['error'],
        );
        $this->assertSame($antes, $this->foto());
    }

    public function testTodosLosPlazosDeUnoAVeinteSeAceptan(): void
    {
        for ($plazo = 1; $plazo <= 20; $plazo += 1) {
            $radicado = sprintf('PH-20000101-%04d', $plazo);
            $this->solicitud($radicado, '2000-01-01 15:00:00', null);
            $this->assertSame(0, $this->borrar($radicado, (string) $plazo, ['solicitudes' => $plazo])['codigo'], $radicado);
        }
    }

    public function testUnDetalleDe900CaracteresCabeEnElEvento(): void
    {
        $this->solicitud(self::A, '2000-01-01 15:00:00');
        $detalle = str_repeat('ñ', 900);

        $resultado = $this->correr(
            ['borrar-vencida', self::A, '--atendio', 'Juan', '--plazo', '20', '--detalle', $detalle],
            ['solicitudes' => 20],
        );

        $this->assertSame(0, $resultado['codigo'], $resultado['error']);
        $this->assertSame(
            "Plazo de 20 años: último contacto 2000-01-01. {$detalle}",
            $this->foto()['eventos_titular'][0]['detalle'],
        );
    }

    public function testSuprimirYEventoNoAceptanLoDelBorradoPorPlazo(): void
    {
        $this->solicitud(self::A);
        $antes = $this->foto();
        $casos = [
            [['suprimir', self::A, '--canal', 'interno', '--atendio', 'Juan'], 'El canal no es válido.'],
            [['evento', 'consulta', '--canal', 'interno', '--atendio', 'Juan'], 'El canal no es válido.'],
            [['evento', 'vencimiento', '--radicado', self::A, '--canal', 'correo', '--atendio', 'Juan'], 'El tipo de evento no es válido.'],
            [['evento', 'conservacion', '--radicado', self::A, '--canal', 'correo', '--atendio', 'Juan'], 'El tipo de evento no es válido.'],
        ];
        foreach ($casos as [$argumentos, $mensaje]) {
            $resultado = $this->correr($argumentos);
            $this->assertSame(2, $resultado['codigo']);
            $this->assertStringStartsWith("Error: {$mensaje}\nUso: ", $resultado['error']);
        }
        $this->assertSame($antes, $this->foto());
    }
}
