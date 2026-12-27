<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PDO;
use PDOException;
use Pharos\Formulario\ComandoTitular;
use Pharos\Formulario\Titular;
use Pharos\Formulario\Vencimientos;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * El comando `conservar`, y los comandos de la guía mensual de docs/operacion.md.
 */
final class ConservarTest extends TestCase
{
    /** En Bogotá todavía es 14 de junio. */
    private const AHORA = '2026-06-15 04:59:59';

    private const A = 'PH-20190101-0001';

    private const B = 'PH-20190101-0002';

    private const P = 'PH-20190101-0003';

    protected function setUp(): void
    {
        Soporte::limpiarBase();
        $this->solicitud(self::A, '3000000001');
        $this->solicitud(self::B, '3000000002');
    }

    private function solicitud(string $radicado, string $telefono, string $tipo = 'cotizacion', string $creadaUtc = '2019-01-01 15:00:00'): void
    {
        Soporte::pdoAdmin()->prepare(
            'INSERT INTO solicitudes (radicado, creada_utc, tipo, servicio, nombre, telefono, mensaje) '
            . "VALUES (?, ?, ?, 'agora', 'Ana Pérez', ?, 'Mensaje secreto')",
        )->execute([$radicado, $creadaUtc, $tipo, $telefono]);
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    private function correr(array $argumentos, string $ahoraUtc = self::AHORA, mixed $plazos = ['solicitudes' => 3]): array
    {
        $pdo = Soporte::pdoSitio();
        $reloj = new RelojFijo(RelojFijo::utc($ahoraUtc));
        $vencimientos = new Vencimientos($pdo, $reloj, 'PH', $plazos);

        return (new ComandoTitular(new Titular($pdo, $reloj), 'PH', $vencimientos))->ejecutar('cli', $argumentos);
    }

    /**
     * @param list<string> $mas
     * @return array{codigo: int, salida: string, error: string}
     */
    private function conservar(
        string $hasta,
        string $radicado = self::A,
        mixed $plazos = ['solicitudes' => 3],
        array $mas = [],
        string $motivo = 'Es cliente',
    ): array {
        return $this->correr(
            ['conservar', $radicado, '--hasta', $hasta, '--atendio', 'Juan', '--detalle', $motivo, ...$mas],
            plazos: $plazos,
        );
    }

    /** Con un plazo de 20 años ninguna fecha pide confirmar. */
    private const SIN_CONFIRMAR = ['solicitudes' => 20, 'prueba' => 20];

    private function anotar(string $hasta, string $motivo = 'Es cliente', string $radicado = self::A): void
    {
        $resultado = $this->conservar($hasta, $radicado, self::SIN_CONFIRMAR, motivo: $motivo);
        $this->assertSame(0, $resultado['codigo'], $resultado['error']);
    }

    /**
     * @return array{codigo: int, salida: string, error: string}
     */
    private function corregir(string $buena, string $mala, string $radicado = self::A): array
    {
        return $this->conservar($buena, $radicado, self::SIN_CONFIRMAR, ['--corrige', $mala], 'Estaba mal escrita');
    }

    private function afirmarCorregida(string $buena, string $mala, string $radicado = self::A): void
    {
        $resultado = $this->corregir($buena, $mala, $radicado);
        $this->assertSame(0, $resultado['codigo'], $resultado['error']);
    }

    private function afirmarRechazo(string $mensaje, callable $accion): void
    {
        $antes = $this->foto();
        $this->assertSame(['codigo' => 5, 'salida' => '', 'error' => "No se cambió nada: {$mensaje}\n"], $accion());
        $this->assertSame($antes, $this->foto());
    }

    /**
     * @return list<string>
     */
    private function detalles(string $radicado = self::A): array
    {
        $eventos = Soporte::pdoAdmin()->prepare('SELECT detalle FROM eventos_titular WHERE radicado = ? ORDER BY id');
        $eventos->execute([$radicado]);

        return $eventos->fetchAll(PDO::FETCH_COLUMN);
    }

    private function hasta(string $radicado = self::A, string $tabla = 'conservar_solicitudes'): string|false
    {
        $fila = Soporte::pdoAdmin()->prepare("SELECT hasta FROM {$tabla} WHERE radicado = ?");
        $fila->execute([$radicado]);

        return $fila->fetchColumn();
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

    public function testConservarLaSacaDeLaListaHastaEseDiaYDejaElMotivo(): void
    {
        $antes = $this->foto();

        $resultado = $this->conservar('2026-06-17');

        $this->assertSame(
            ['codigo' => 0, 'salida' => 'Solicitud ' . self::A . ": se conserva hasta 2026-06-17.\n", 'error' => ''],
            $resultado,
        );
        $despues = $this->foto();
        $this->assertSame($antes['solicitudes'], $despues['solicitudes']);
        $this->assertSame([['radicado' => self::A, 'hasta' => '2026-06-17']], $despues['conservar_solicitudes']);
        $this->assertCount(1, $despues['eventos_titular']);
        unset($despues['eventos_titular'][0]['id']);
        $this->assertSame([
            'radicado' => self::A,
            'tipo' => 'conservacion',
            'fecha_utc' => self::AHORA,
            'canal' => 'interno',
            'atendido_por' => 'Juan',
            'detalle' => 'Hasta 2026-06-17: Es cliente',
        ], $despues['eventos_titular'][0]);

        $lista = $this->correr(['vencidas'])['salida'];
        $this->assertStringNotContainsString(self::A, $lista);
        $this->assertStringContainsString(self::B, $lista);
        $borrar = ['borrar-vencida', self::A, '--atendio', 'Juan', '--plazo', '3'];
        $this->assertSame(5, $this->correr($borrar, '2026-06-17 04:59:59')['codigo']);
        // Conservarla no es un contacto: ese día vuelve a la lista y se puede borrar.
        $this->assertStringContainsString(self::A, $this->correr(['vencidas'], '2026-06-17 05:00:00')['salida']);
        $this->assertSame(0, $this->correr($borrar, '2026-06-17 05:00:00')['codigo']);
    }

    public function testSoloSePuedeAlargar(): void
    {
        $this->assertSame(0, $this->conservar('2027-01-10')['codigo']);
        $antes = $this->foto();

        foreach (['2027-01-10', '2027-01-09'] as $fecha) {
            $this->assertSame(
                ['codigo' => 5, 'salida' => '', 'error' => 'No se cambió nada: ' . self::A . " ya se conserva hasta 2027-01-10.\n"],
                $this->conservar($fecha),
            );
        }
        $this->assertSame($antes, $this->foto());

        $this->assertSame(0, $this->conservar('2027-01-11')['codigo']);
        $this->assertSame([['radicado' => self::A, 'hasta' => '2027-01-11']], $this->foto()['conservar_solicitudes']);
    }

    public function testNoAcortaLaFechaQueDejoElBorradoDeOtraDeLaMismaPersona(): void
    {
        $plazos = ['solicitudes' => 7, 'reclamos' => 2];
        $this->solicitud('PH-20230101-0001', '573000000001', 'pqr', '2023-01-01 15:00:00');
        $borrado = $this->correr(
            ['borrar-vencida', 'PH-20230101-0001', '--atendio', 'Juan', '--plazo', '2'],
            plazos: $plazos,
        );
        $this->assertSame(0, $borrado['codigo'], $borrado['error']);
        $antes = $this->foto();
        $this->assertSame([['radicado' => self::A, 'hasta' => '2030-01-02']], $antes['conservar_solicitudes']);

        $this->assertSame(5, $this->conservar('2027-01-01', plazos: $plazos)['codigo']);
        $this->assertSame($antes, $this->foto());
    }

    /**
     * @return array<string, array{string, bool}>
     */
    public static function fechas(): array
    {
        return [
            'ayer' => ['2026-06-13', false],
            'hoy en Bogotá' => ['2026-06-14', false],
            'mañana en Bogotá, hoy en UTC' => ['2026-06-15', true],
            'veinte años' => ['2046-06-14', true],
            'veinte años y un día' => ['2046-06-15', false],
        ];
    }

    #[DataProvider('fechas')]
    public function testLaFechaVaDespuesDeHoyYHastaVeinteAnios(string $fecha, bool $sirve): void
    {
        $antes = $this->foto();

        // Solo esa fila queda lejos y dentro del tope: las demás van sin confirmar.
        $resultado = $this->conservar($fecha, mas: $fecha === '2046-06-14' ? ['--confirmar-anios', '20'] : []);

        if ($sirve) {
            $this->assertSame(0, $resultado['codigo'], $resultado['error']);
            $this->assertSame([['radicado' => self::A, 'hasta' => $fecha]], $this->foto()['conservar_solicitudes']);

            return;
        }
        $this->assertSame(
            "No se cambió nada: la fecha va después de hoy (2026-06-14) y hasta 2046-06-14.\n",
            $resultado['error'],
        );
        $this->assertSame(5, $resultado['codigo']);
        $this->assertSame($antes, $this->foto());
    }

    public function testUnaQueNoExisteOYaSuprimidaNoSeConserva(): void
    {
        $this->correr(['suprimir', self::B, '--canal', 'correo', '--atendio', 'Juan']);
        $antes = $this->foto();

        $noExiste = $this->conservar('2027-01-01', 'PH-20190101-0009');
        $suprimida = $this->conservar('2027-01-01', self::B);

        $this->assertSame([3, 4], [$noExiste['codigo'], $suprimida['codigo']]);
        $this->assertSame("No existe la solicitud PH-20190101-0009.\n", $noExiste['error']);
        $this->assertSame(self::B . " ya está suprimida y no tiene prueba que conservar.\n", $suprimida['error']);
        $this->assertSame($antes, $this->foto());
    }

    public function testSeConservaAunqueFaltenLosPlazos(): void
    {
        $this->assertSame(0, $this->conservar('2027-01-01', plazos: null)['codigo']);
    }

    public function testSiFallaElEventoNoQuedaLaFecha(): void
    {
        $antes = $this->foto();
        $admin = Soporte::pdoAdmin();
        $admin->exec(
            'CREATE TRIGGER prueba_falla BEFORE INSERT ON eventos_titular FOR EACH ROW '
            . "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falla a propósito'",
        );
        try {
            $this->conservar('2027-01-01');
            $this->fail('El evento debía fallar');
        } catch (PDOException $excepcion) {
            $this->assertSame('45000', $excepcion->getCode());
        } finally {
            $admin->exec('DROP TRIGGER prueba_falla');
        }
        $this->assertSame($antes, $this->foto());
    }

    /**
     * @return array<string, array{list<string>, string}>
     */
    public static function argumentosNoValidos(): array
    {
        $fecha = 'La fecha no es válida: va como AAAA-MM-DD.';
        $quien = ['--atendio', 'Juan'];
        $motivo = ['--detalle', 'Es cliente'];
        $casos = [
            'sin nada' => [[], 'Falta el radicado.'],
            'sin radicado' => [['--hasta', '2027-01-01'], 'Falta el radicado.'],
            'radicado de otro sitio' => [['SW-20190101-0001'], 'El radicado no tiene el formato válido.'],
            'sin fecha' => [[self::A, ...$quien, ...$motivo], $fecha],
            'sin quien atiende' => [[self::A, '--hasta', '2027-01-01', ...$motivo], 'Quien atiende no es válido.'],
            'quien atiende con espacio' => [[self::A, '--hasta', '2027-01-01', '--atendio', ' Juan', ...$motivo], 'Quien atiende no es válido.'],
            'sin motivo' => [[self::A, '--hasta', '2027-01-01', ...$quien], 'Falta el motivo, en --detalle.'],
            'motivo en blanco' => [[self::A, '--hasta', '2027-01-01', ...$quien, '--detalle', '  '], 'Falta el motivo, en --detalle.'],
            'motivo largo' => [
                [self::A, '--hasta', '2027-01-01', ...$quien, '--detalle', str_repeat('ñ', 901)],
                'El detalle no puede pasar de 900 caracteres.',
            ],
            'con plazo' => [[self::A, '--plazo', '3'], 'La opción --plazo no existe.'],
            'confirmar sin valor' => [[self::A, '--confirmar-anios', ...$quien], 'Falta el valor de --confirmar-anios.'],
            'corrige sin valor' => [[self::A, '--hasta', '2027-01-01', '--corrige'], 'Falta el valor de --corrige.'],
            'confirmar repetida' => [
                [self::A, '--confirmar-anios', '3', '--confirmar-anios', '3'],
                'La opción --confirmar-anios está repetida.',
            ],
        ];
        $base = [self::A, '--hasta', '2027-01-01', ...$quien, ...$motivo];
        foreach (['0', '21', '011', '1.5', '-3', '3 ', "3\n", 'tres'] as $valor) {
            $casos['años ' . json_encode($valor)] = [[...$base, '--confirmar-anios', $valor], 'Los años no son válidos: van de 1 a 20.'];
        }
        foreach (['2037-02-29', '2037-6-14', "2037-06-14\n"] as $valor) {
            $casos['corrige ' . json_encode($valor)] = [[...$base, '--corrige', $valor], $fecha];
        }
        foreach (['', '2027-02-29', '2027-1-1', '01-01-2027', '2027-01-01 ', "2027-01-01\n", '2027-01-01 10:00', 'mañana'] as $valor) {
            $casos['fecha ' . json_encode($valor)] = [[self::A, '--hasta', $valor, ...$quien, ...$motivo], $fecha];
        }

        return $casos;
    }

    /**
     * @param list<string> $argumentos
     */
    #[DataProvider('argumentosNoValidos')]
    public function testLosArgumentosNoValidosNoCambianNada(array $argumentos, string $mensaje): void
    {
        $antes = $this->foto();

        $resultado = $this->correr(['conservar', ...$argumentos]);

        $this->assertSame(2, $resultado['codigo']);
        $this->assertStringStartsWith("Error: {$mensaje}\nUso: ", $resultado['error']);
        $this->assertSame($antes, $this->foto());
    }

    public function testUnMotivoDe900CaracteresCabeEnElEvento(): void
    {
        $motivo = str_repeat('ñ', 900);
        $this->correr(['conservar', self::A, '--hasta', '2027-01-01', '--atendio', 'Juan', '--detalle', $motivo]);

        $this->assertSame("Hasta 2027-01-01: {$motivo}", $this->foto()['eventos_titular'][0]['detalle'] ?? null);
    }

    /**
     * @return array<string, array{string, mixed, string, int}> radicado, plazos, el último día sin confirmar y los años del siguiente
     */
    public static function limites(): array
    {
        return [
            'reclamos mayor' => [self::A, ['solicitudes' => 2, 'reclamos' => 5], '2032-06-14', 6],
            'reclamos menor' => [self::A, ['solicitudes' => 2, 'reclamos' => 1], '2029-06-14', 3],
            'reclamos en null' => [self::A, ['solicitudes' => 2, 'reclamos' => null], '2029-06-14', 3],
            'solicitudes no válida' => [self::A, ['solicitudes' => '7', 'reclamos' => 5], '2032-06-14', 6],
            'reclamos no válida' => [self::A, ['solicitudes' => 2, 'reclamos' => '9'], '2029-06-14', 3],
            'sin plazos' => [self::A, null, '2027-06-14', 1],
            'prueba, sin contar solicitudes' => [self::P, ['solicitudes' => 10, 'prueba' => 3], '2030-06-14', 4],
            'prueba en null' => [self::P, ['solicitudes' => 10, 'prueba' => null], '2027-06-14', 1],
            'prueba no válida' => [self::P, ['solicitudes' => 10, 'prueba' => 2], '2027-06-14', 1],
        ];
    }

    #[DataProvider('limites')]
    public function testUnaFechaLejanaPideConfirmarLosAnios(string $radicado, mixed $plazos, string $limite, int $anios): void
    {
        $this->pruebaVencida(self::P);
        $tabla = $radicado === self::P ? 'conservar_pruebas' : 'conservar_solicitudes';
        $this->assertSame(0, $this->conservar($limite, $radicado, $plazos)['codigo']);
        $siguiente = substr($limite, 0, 8) . '15';
        $mensaje = "{$siguiente} queda a {$anios} año" . ($anios === 1 ? '' : 's') . ' de hoy (2026-06-14). '
            . "Si la fecha es esa, repite el comando con --confirmar-anios {$anios}.";

        $this->afirmarRechazo($mensaje, fn () => $this->conservar($siguiente, $radicado, $plazos));
        foreach (array_filter([$anios - 1, $anios + 1]) as $otros) {
            $this->afirmarRechazo(
                $mensaje,
                fn () => $this->conservar($siguiente, $radicado, $plazos, ['--confirmar-anios', (string) $otros]),
            );
        }
        $this->assertSame($limite, $this->hasta($radicado, $tabla));

        $confirmada = fn () => $this->conservar($siguiente, $radicado, $plazos, ['--confirmar-anios', (string) $anios]);
        $this->assertSame(0, $confirmada()['codigo']);
        $this->assertSame($siguiente, $this->hasta($radicado, $tabla));
        $this->assertCount(2, $this->detalles($radicado));

        $cual = $radicado === self::P ? 'la prueba de ' . self::P : $radicado;
        $this->afirmarRechazo("{$cual} ya se conserva hasta {$siguiente}.", $confirmada);
    }

    /**
     * @return array<string, array{string, string, int}> ahora, fecha y años completos
     */
    public static function aniversarios(): array
    {
        return [
            'el día antes' => ['2026-06-14 17:00:00', '2037-06-13', 10],
            'el mismo día' => ['2026-06-14 17:00:00', '2037-06-14', 11],
            '29 de febrero, dos días después del límite' => ['2028-02-29 17:00:00', '2029-03-02', 1],
            '29 de febrero, un día antes de los dos años' => ['2028-02-29 17:00:00', '2030-02-28', 1],
            '29 de febrero, dos años' => ['2028-02-29 17:00:00', '2030-03-01', 2],
        ];
    }

    #[DataProvider('aniversarios')]
    public function testLosAniosSonLosCompletos(string $ahora, string $fecha, int $anios): void
    {
        $argumentos = ['conservar', self::A, '--hasta', $fecha, '--atendio', 'Juan', '--detalle', 'Es cliente'];

        $sinConfirmar = $this->correr($argumentos, $ahora, null);

        $this->assertSame(5, $sinConfirmar['codigo']);
        $this->assertStringEndsWith("--confirmar-anios {$anios}.\n", $sinConfirmar['error']);
        $this->assertSame(0, $this->correr([...$argumentos, '--confirmar-anios', (string) $anios], $ahora, null)['codigo']);
    }

    public function testEl29DeFebreroElLimiteEsElPrimeroDeMarzo(): void
    {
        $argumentos = ['conservar', self::A, '--hasta', '2029-03-01', '--atendio', 'Juan', '--detalle', 'Es cliente'];

        $this->assertSame(0, $this->correr($argumentos, '2028-02-29 17:00:00', null)['codigo']);
    }

    public function testConUnaFechaLejanaGuardadaSoloSeConfirmaUnaMayor(): void
    {
        $this->anotar('2037-06-14');

        foreach (['2036-06-14', '2037-06-14'] as $fecha) {
            $this->afirmarRechazo(self::A . ' ya se conserva hasta 2037-06-14.', fn () => $this->conservar($fecha));
        }
        $this->afirmarRechazo(
            '2038-06-14 queda a 12 años de hoy (2026-06-14). Si la fecha es esa, repite el comando con --confirmar-anios 12.',
            fn () => $this->conservar('2038-06-14'),
        );
    }

    public function testConfirmarSobraEnUnaFechaCercana(): void
    {
        $this->assertSame(0, $this->conservar('2027-01-01', mas: ['--confirmar-anios', '11'])['codigo']);
        $this->assertSame(['Hasta 2027-01-01: Es cliente'], $this->detalles());
    }

    public function testCorregirCambiaSoloEsaFechaYAnotaLasDos(): void
    {
        $this->anotar('2037-06-14');
        $this->anotar('2037-06-14', radicado: self::B);
        $antes = $this->foto();

        $resultado = $this->corregir('2027-06-14', '2037-06-14');

        $this->assertSame(
            ['codigo' => 0, 'salida' => 'Solicitud ' . self::A . ": se conserva hasta 2027-06-14.\n", 'error' => ''],
            $resultado,
        );
        $despues = $this->foto();
        $evento = array_pop($despues['eventos_titular']);
        unset($evento['id']);
        $this->assertSame([
            'radicado' => self::A,
            'tipo' => 'conservacion',
            'fecha_utc' => self::AHORA,
            'canal' => 'interno',
            'atendido_por' => 'Juan',
            'detalle' => 'Hasta 2027-06-14 en vez de 2037-06-14: Estaba mal escrita',
        ], $evento);
        $antes['conservar_solicitudes'][0]['hasta'] = '2027-06-14';
        $this->assertSame($antes, $despues);

        // Ese día vuelve a la lista.
        $this->assertStringNotContainsString(self::A, $this->correr(['vencidas'], '2027-06-13 17:00:00')['salida']);
        $this->assertStringContainsString(self::A, $this->correr(['vencidas'], '2027-06-14 17:00:00')['salida']);
        // Repetirla no cambia nada, y otra vez se puede alargar.
        $this->afirmarRechazo(
            'la fecha guardada de ' . self::A . ' es 2027-06-14, no 2037-06-14.',
            fn () => $this->corregir('2027-06-14', '2037-06-14'),
        );
        $this->assertSame(0, $this->conservar('2028-01-01')['codigo']);
    }

    public function testCorregirLaFechaDeUnaPrueba(): void
    {
        $this->pruebaVencida(self::P);
        // La de los datos, de antes de suprimirla, ya no cuenta.
        $this->eventoDeConservar('Hasta 2030-01-01: Es cliente', self::P);
        $this->anotar('2037-06-14', radicado: self::P);

        $resultado = $this->corregir('2027-06-14', '2037-06-14', self::P);

        $this->assertSame(0, $resultado['codigo'], $resultado['error']);
        $this->assertStringContainsString('Se conserva la prueba de la autorización hasta 2027-06-14.', $resultado['salida']);
        $this->assertSame('2027-06-14', $this->hasta(self::P, 'conservar_pruebas'));
        $this->assertSame(0, Soporte::contar('conservar_solicitudes'));
        $this->assertSame(
            'Prueba, hasta 2027-06-14 en vez de 2037-06-14: Estaba mal escrita',
            $this->detalles(self::P)[2],
        );
    }

    public function testSeCorrigeDosVecesLaMismaFechaMala(): void
    {
        foreach (['2027-06-14', '2028-06-14'] as $buena) {
            $this->anotar('2037-06-14');
            $this->afirmarCorregida($buena, '2037-06-14');
            $this->assertSame($buena, $this->hasta());
        }
    }

    public function testDosFechasMalasSeguidasSeCorrigenUnaPorUna(): void
    {
        $this->anotar('2037-06-14', 'Primera');
        $this->anotar('2038-06-14', 'Segunda');

        $this->afirmarRechazo(
            self::A . ' debe conservarse hasta 2037-06-14, por otro evento: Primera',
            fn () => $this->corregir('2027-06-14', '2038-06-14'),
        );
        $this->afirmarCorregida('2037-06-14', '2038-06-14');
        $this->afirmarCorregida('2027-06-14', '2037-06-14');
        $this->assertSame('2027-06-14', $this->hasta());
    }

    public function testUnaFechaCorregidaQueSeVuelveAPonerCuenta(): void
    {
        $this->anotar('2037-06-14', 'Un error');
        $this->afirmarCorregida('2027-06-14', '2037-06-14');
        $this->anotar('2037-06-14', 'Hay un proceso');
        $this->anotar('2040-06-14', 'Otro error');

        $this->afirmarRechazo(
            self::A . ' debe conservarse hasta 2037-06-14, por otro evento: Hay un proceso',
            fn () => $this->corregir('2030-06-14', '2040-06-14'),
        );
        $this->afirmarCorregida('2037-06-14', '2040-06-14');
    }

    public function testNoBajaDeLaMasLejanaDeLasOtrasFechas(): void
    {
        // La más lejana no es la última que se anotó.
        $this->eventoDeConservar('Hasta 2030-01-01: Un reclamo', self::A);
        $this->eventoDeConservar('Hasta 2029-01-01: Es cliente', self::A);
        $this->anotar('2037-06-14');

        $this->afirmarRechazo(
            self::A . ' debe conservarse hasta 2030-01-01, por otro evento: Un reclamo',
            fn () => $this->corregir('2029-12-31', '2037-06-14'),
        );
        $this->afirmarCorregida('2030-01-01', '2037-06-14');
    }

    /**
     * @return array<string, array{string, string, string}> detalle, tipo y radicado
     */
    public static function eventosQueNoSonUnaFecha(): array
    {
        return [
            'el motivo nombra una fecha' => ['Hasta 2027-01-01: Hasta 2040-01-01: es cliente', 'conservacion', self::A],
            'otra línea del motivo' => ["Hasta 2027-01-01: x\nHasta 2040-01-01: y", 'conservacion', self::A],
            'otra línea del motivo de la prueba' => ["Prueba, hasta 2027-01-01: x\nHasta 2040-01-01: y", 'conservacion', self::A],
            'sin dos puntos' => ['Hasta 2040-01-01', 'conservacion', self::A],
            'otro texto antes' => ['Se dijo Hasta 2040-01-01: x', 'conservacion', self::A],
            'la de la prueba' => ['Prueba, hasta 2040-01-01: x', 'conservacion', self::A],
            'otro tipo de evento' => ['Hasta 2040-01-01: x', 'reclamo', self::A],
            'otra solicitud' => ['Hasta 2040-01-01: x', 'conservacion', self::B],
        ];
    }

    #[DataProvider('eventosQueNoSonUnaFecha')]
    public function testSoloCuentaLaFechaQueEscribioElComando(string $detalle, string $tipo, string $radicado): void
    {
        $this->eventoDeConservar($detalle, $radicado, $tipo);
        $this->anotar('2037-06-14');

        $this->afirmarCorregida('2027-06-14', '2037-06-14');
    }

    public function testUnMotivoNoAnulaOtraFecha(): void
    {
        $this->eventoDeConservar('Hasta 2030-01-01: Hay un reclamo', self::A);
        $this->eventoDeConservar("Hasta 2027-01-01: x\nHasta 2027-01-01 en vez de 2030-01-01: y", self::A);
        $this->anotar('2037-06-14', 'Hasta 2027-01-01 en vez de 2030-01-01: y');

        $this->afirmarRechazo(
            self::A . ' debe conservarse hasta 2030-01-01, por otro evento: Hay un reclamo',
            fn () => $this->corregir('2027-06-14', '2037-06-14'),
        );
    }

    public function testUnaFechaConMotivoDeVariasLineasTambienCuenta(): void
    {
        $this->anotar('2030-01-01', "Hay un reclamo\nante la SIC");
        $this->anotar('2037-06-14');

        $this->afirmarRechazo(
            self::A . " debe conservarse hasta 2030-01-01, por otro evento: Hay un reclamo\nante la SIC",
            fn () => $this->corregir('2027-06-14', '2037-06-14'),
        );
    }

    public function testMuestraElPrimerMotivoDeLaFechaYNoElDeUnaCorreccion(): void
    {
        $this->anotar('2029-05-01', 'Hay un reclamo ante la SIC');
        $this->anotar('2037-06-14');
        $this->afirmarCorregida('2029-05-01', '2037-06-14');
        $this->anotar('2040-06-14');

        $this->afirmarRechazo(
            self::A . ' debe conservarse hasta 2029-05-01, por otro evento: Hay un reclamo ante la SIC',
            fn () => $this->corregir('2027-06-14', '2040-06-14'),
        );
    }

    /**
     * El borrado de otra solicitud de la persona necesita B hasta 2030-01-02.
     *
     * @return array<string, array{string, string, bool}> la mala, la buena y si se puede
     */
    public static function fechasDelBorrado(): array
    {
        return [
            'un día antes' => ['2037-06-14', '2030-01-01', false],
            'la misma' => ['2037-06-14', '2030-01-02', true],
            'la mala es igual a la del borrado' => ['2030-01-02', '2027-06-14', false],
        ];
    }

    #[DataProvider('fechasDelBorrado')]
    public function testLaFechaDelBorradoDeOtraNoSePierde(string $mala, string $buena, bool $sirve): void
    {
        $radicado = 'PH-20190101-0005';
        $this->solicitud($radicado, '3000000001', 'pqr');
        $this->anotar($mala, 'Un error', $radicado);
        $borrar = ['borrar-vencida', self::A, '--atendio', 'Juan', '--plazo', '3'];
        $this->assertSame(0, $this->correr($borrar, plazos: ['solicitudes' => 3, 'reclamos' => 11])['codigo']);
        $this->assertSame($mala, $this->hasta($radicado));

        if ($sirve) {
            $this->afirmarCorregida($buena, $mala, $radicado);

            return;
        }
        $this->afirmarRechazo(
            "{$radicado} debe conservarse hasta 2030-01-02, por otro evento: se borró otra solicitud de la misma persona",
            fn () => $this->corregir($buena, $mala, $radicado),
        );
    }

    public function testLoQueNoSePuedeCorregirNoCambiaNada(): void
    {
        $this->afirmarRechazo(
            self::A . ' no tiene una fecha para conservarse.',
            fn () => $this->corregir('2027-06-14', '2037-06-14'),
        );
        $this->anotar('2037-06-14');
        foreach (['2037-06-14', '2037-06-15'] as $buena) {
            $this->afirmarRechazo(
                'para alargar la fecha no hace falta --corrige.',
                fn () => $this->corregir($buena, '2037-06-14'),
            );
        }
        $this->afirmarRechazo(
            'la fecha guardada de ' . self::A . ' es 2037-06-14, no 2037-06-15.',
            fn () => $this->corregir('2027-06-14', '2037-06-15'),
        );
        $this->afirmarRechazo(
            'la fecha va después de hoy (2026-06-14) y hasta 2046-06-14.',
            fn () => $this->corregir('2026-06-14', '2037-06-14'),
        );
        $this->afirmarCorregida('2026-06-15', '2037-06-14');
    }

    public function testUnaCorreccionLejanaTambienSeConfirma(): void
    {
        $this->anotar('2045-06-14');
        $corregir = fn (string ...$mas) => $this->conservar('2037-06-14', mas: ['--corrige', '2045-06-14', ...$mas]);

        $this->afirmarRechazo(
            '2037-06-14 queda a 11 años de hoy (2026-06-14). Si la fecha es esa, repite el comando con --confirmar-anios 11.',
            $corregir,
        );
        $this->assertSame(0, $corregir('--confirmar-anios', '11')['codigo']);
        $this->assertSame('2037-06-14', $this->hasta());
    }

    public function testSiYaSeBorraronLosDatosSuFechaNoSeCorrige(): void
    {
        $this->pruebaVencida(self::P);
        Soporte::pdoAdmin()->exec("INSERT INTO conservar_solicitudes VALUES ('" . self::P . "', '2037-06-14')");
        $mensaje = 'los datos de ' . self::P . ' ya se borraron, y esa fecha ya no los conserva.';

        $this->afirmarRechazo($mensaje, fn () => $this->corregir('2027-06-14', '2037-06-14', self::P));
        $this->afirmarRechazo(
            'la prueba de ' . self::P . ' no tiene una fecha para conservarse.',
            fn () => $this->corregir('2027-06-14', '2038-06-14', self::P),
        );

        $this->anotar('2029-06-14', radicado: self::P);
        $this->afirmarRechazo($mensaje, fn () => $this->corregir('2027-06-14', '2037-06-14', self::P));
        $this->assertSame('2029-06-14', $this->hasta(self::P, 'conservar_pruebas'));
    }

    public function testSiFallaElEventoDeLaCorreccionNoCambiaLaFecha(): void
    {
        $this->anotar('2037-06-14');
        $antes = $this->foto();
        $this->conEventosQueFallan(fn () => $this->corregir('2027-06-14', '2037-06-14'));
        $this->assertSame($antes, $this->foto());
    }

    public function testBorrarUnaAnotaLasOtrasQueConserva(): void
    {
        $plazos = ['solicitudes' => 3, 'reclamos' => 11];
        $otras = ['PH-20190101-0005', 'PH-20190101-0006'];
        foreach ($otras as $otra) {
            $this->solicitud($otra, '3000000001', 'pqr');
        }
        $this->solicitud('PH-20190101-0007', '3000000001');
        $this->solicitud('PH-20190101-0008', '3000000002', 'pqr');
        $this->anotar('2037-06-14', radicado: $otras[1]);
        $borrar = ['borrar-vencida', self::A, '--atendio', 'Miguel', '--plazo', '3'];
        $antes = $this->foto();

        $falla = "BEFORE INSERT ON eventos_titular FOR EACH ROW IF NEW.radicado = '{$otras[1]}' THEN ";
        $this->conEventosQueFallan(fn () => $this->correr($borrar, plazos: $plazos), $falla);
        $this->assertSame($antes, $this->foto());

        $this->assertSame(0, $this->correr($borrar, plazos: $plazos)['codigo']);
        $eventos = array_slice($this->foto()['eventos_titular'], count($antes['eventos_titular']));
        $this->assertSame([...$otras, self::A], array_column($eventos, 'radicado'));
        foreach (array_slice($eventos, 0, 2) as $i => $evento) {
            unset($evento['id']);
            $this->assertSame([
                'radicado' => $otras[$i],
                'tipo' => 'conservacion',
                'fecha_utc' => self::AHORA,
                'canal' => 'interno',
                'atendido_por' => 'Miguel',
                'detalle' => 'Hasta 2030-01-02, por otra borrada: se borró otra solicitud de la misma persona',
            ], $evento);
        }
        $this->assertSame(['2030-01-02', '2037-06-14'], array_map($this->hasta(...), $otras));
        // El evento no es un contacto: las dos vencen el mismo día que antes.
        $this->assertStringContainsString(
            'Último contacto: 2019-01-01. Plazo: 11 años. Vence: 2030-01-01.',
            $this->correr(['borrar-vencida', $otras[0], '--atendio', 'Juan'], plazos: $plazos)['error'],
        );
    }

    private function eventoDeConservar(string $detalle, string $radicado, string $tipo = 'conservacion'): void
    {
        Soporte::pdoAdmin()->prepare(
            'INSERT INTO eventos_titular (radicado, tipo, fecha_utc, canal, atendido_por, detalle) '
            . "VALUES (?, ?, '2026-01-01 15:00:00', 'interno', 'Juan', ?)",
        )->execute([$radicado, $tipo, $detalle]);
    }

    private function conEventosQueFallan(callable $accion, ?string $cuando = null): void
    {
        $admin = Soporte::pdoAdmin();
        $admin->exec(
            'CREATE TRIGGER prueba_falla ' . ($cuando ?? 'BEFORE INSERT ON eventos_titular FOR EACH ROW ')
            . "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falla a propósito'" . ($cuando === null ? '' : '; END IF'),
        );
        try {
            $accion();
            $this->fail('El evento debía fallar');
        } catch (PDOException $excepcion) {
            $this->assertSame('45000', $excepcion->getCode());
        } finally {
            $admin->exec('DROP TRIGGER prueba_falla');
        }
    }

    public function testLosComandosDeLaGuiaMensualFuncionanEnSuOrden(): void
    {
        $guia = str_replace("\r\n", "\n", (string) file_get_contents(__DIR__ . '/../../docs/operacion.md'));
        $this->assertSame(1, preg_match('/^## Una vez al mes: .*?(?=^## )/msu', $guia, $seccion));
        preg_match_all('/^```(bash|sql)\n(.*?)\n```$/ms', $seccion[0], $bloques, PREG_SET_ORDER);
        $this->assertSame(['bash', 'sql', 'bash', 'bash', 'bash', 'bash', 'bash'], array_column($bloques, 1));
        [$vencidas, $sql, $conservar, $mirar, $borrar, $mirarPrueba, $borrarPrueba] = array_column($bloques, 2);
        $this->pruebaVencida(self::P);

        $lista = $this->comandoDeLaGuia($vencidas);
        $this->assertStringContainsString("Se pueden borrar, después de mirarlas:\n" . self::A, $lista);
        $this->assertStringContainsString("Pruebas de autorización que ya se pueden borrar:\n" . self::P, $lista);
        $this->assertSame(
            [['nombre' => 'Ana Pérez', 'telefono' => '3000000001']],
            Soporte::pdoAdmin()->query(str_replace('<radicado>', self::A, $sql))->fetchAll(),
        );
        $this->assertStringContainsString('se conserva hasta 2027-06-14', $this->comandoDeLaGuia($conservar, self::B));
        $antes = $this->foto();
        $this->assertStringContainsString('Todavía no se borró nada.', $this->comandoDeLaGuia($mirar));
        $this->assertSame($antes, $this->foto());
        $this->assertSame('Solicitud ' . self::A . " borrada por plazo (3 años).\n", $this->comandoDeLaGuia($borrar));
        $this->assertStringContainsString('Todavía no se borró nada.', $this->comandoDeLaGuia($mirarPrueba, self::P));
        $this->assertSame(1, Soporte::contar('consentimientos'));
        $this->assertSame(
            'Prueba de la autorización de ' . self::P . " borrada por plazo (3 años).\n",
            $this->comandoDeLaGuia($borrarPrueba, self::P),
        );
        $this->assertSame(
            "Plazos: solicitudes 3 años; reclamos sin definir; prueba 3 años.\nNinguna solicitud ha vencido.\n",
            $this->comandoDeLaGuia($vencidas),
        );

        // El comando del paso 3 sirve igual para una prueba.
        $this->pruebaVencida('PH-20190101-0004');
        $this->assertStringContainsString(
            'Se conserva la prueba de la autorización hasta 2027-06-14.',
            $this->comandoDeLaGuia($conservar, 'PH-20190101-0004'),
        );
    }

    public function testElComandoDeLaGuiaParaCorregirFunciona(): void
    {
        $guia = str_replace("\r\n", "\n", (string) file_get_contents(__DIR__ . '/../../docs/operacion.md'));
        $this->assertSame(1, preg_match('/^## Corregir una fecha mal escrita\n.*?(?=^## )/msu', $guia, $seccion));
        preg_match_all('/^```(bash|sql)\n(.*?)\n```$/ms', $seccion[0], $bloques, PREG_SET_ORDER);
        $this->assertCount(1, $bloques);
        $this->pruebaVencida(self::P);
        foreach ([self::A => 'conservar_solicitudes', self::P => 'conservar_pruebas'] as $radicado => $tabla) {
            $this->anotar('2037-06-14', radicado: $radicado);

            $this->comandoDeLaGuia($bloques[0][2], $radicado);

            $this->assertSame('2027-06-14', $this->hasta($radicado, $tabla));
        }
    }

    private function pruebaVencida(string $radicado): void
    {
        $admin = Soporte::pdoAdmin();
        $admin->exec(
            'INSERT INTO solicitudes (radicado, creada_utc, tipo, servicio, estado, suprimida_utc) '
            . "VALUES ('{$radicado}', '2019-01-01 15:00:00', 'cotizacion', 'agora', 'suprimida', '2020-01-01 15:00:00')",
        );
        $admin->exec(
            'INSERT INTO consentimientos (radicado, creado_utc, ip, user_agent, pagina_url, terminos_version, '
            . 'terminos_huella, terminos_texto, datos_version, datos_huella, datos_texto, obligatorias_marcadas, '
            . "publicidad, publicidad_texto, metodo) VALUES ('{$radicado}', '2019-01-01 15:00:00', '127.0.0.1', "
            . "'Agente', 'https://pharos.example/', 1, 'a', 'Términos', 1, 'b', 'Datos', 1, 0, 'Publicidad', 'web')",
        );
    }

    private function comandoDeLaGuia(string $linea, string $radicado = self::A): string
    {
        $inicio = 'php servidor-formulario/titular.php ';
        $this->assertStringStartsWith($inicio, $linea);
        $linea = strtr($linea, ['<radicado>' => $radicado, '<AAAA-MM-DD>' => '2027-06-14', '<fecha buena>' => '2027-06-14', '<fecha mala>' => '2037-06-14', '<años>' => '3', '<motivo>' => 'Es cliente']);
        $argumentos = str_getcsv(substr($linea, strlen($inicio)), ' ', '"', '');
        $resultado = $this->correr($argumentos, plazos: ['solicitudes' => 3, 'prueba' => 3]);
        $this->assertSame(0, $resultado['codigo'], $resultado['error']);

        return $resultado['salida'];
    }
}
