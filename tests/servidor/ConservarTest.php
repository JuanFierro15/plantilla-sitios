<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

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
     * @return array{codigo: int, salida: string, error: string}
     */
    private function conservar(string $hasta, string $radicado = self::A, mixed $plazos = ['solicitudes' => 3]): array
    {
        return $this->correr(
            ['conservar', $radicado, '--hasta', $hasta, '--atendio', 'Juan', '--detalle', 'Es cliente'],
            plazos: $plazos,
        );
    }

    /**
     * @return array<string, list<array<string, mixed>>>
     */
    private function foto(): array
    {
        $foto = [];
        foreach (['solicitudes', 'eventos_titular', 'conservar_solicitudes'] as $tabla) {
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

        $resultado = $this->conservar($fecha);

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
        ];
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
        $linea = strtr($linea, ['<radicado>' => $radicado, '<AAAA-MM-DD>' => '2027-06-14', '<años>' => '3', '<motivo>' => 'Es cliente']);
        $argumentos = str_getcsv(substr($linea, strlen($inicio)), ' ', '"', '');
        $resultado = $this->correr($argumentos, plazos: ['solicitudes' => 3, 'prueba' => 3]);
        $this->assertSame(0, $resultado['codigo'], $resultado['error']);

        return $resultado['salida'];
    }
}
