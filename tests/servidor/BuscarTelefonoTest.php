<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PDO;
use PDOStatement;
use Pharos\Formulario\Titular;
use PHPUnit\Framework\TestCase;

final class BuscarTelefonoTest extends TestCase
{
    private const SIN_SOLICITUDES = "Sin solicitudes para ese teléfono.\n";

    /** El mismo celular en las cuatro formas en que se puede guardar. */
    private const CELULAR = [
        'PH-20261219-0001' => '3000000001',
        'PH-20261219-0002' => '573000000001',
        'PH-20261219-0003' => '+573000000001',
        'PH-20261219-0004' => '00573000000001',
    ];

    /** Números de otros países, o incompletos, que terminan igual que el celular. */
    private const PARECIDOS = [
        'PH-20261220-0001' => '+13000000001',
        'PH-20261220-0002' => '+523000000001',
        'PH-20261220-0003' => '+3000000001',
        'PH-20261220-0004' => '003000000001',
        'PH-20261220-0005' => '13000000001',
        'PH-20261220-0006' => '+273000000001',
        'PH-20261220-0007' => '0573000000001',
    ];

    private const SALIDA_CELULAR = "PH-20261219-0004  2026-12-19 07:04  cotizacion  agora  nueva\n"
        . "PH-20261219-0003  2026-12-19 07:03  cotizacion  agora  nueva\n"
        . "PH-20261219-0002  2026-12-19 07:02  cotizacion  agora  nueva\n"
        . "PH-20261219-0001  2026-12-19 07:01  cotizacion  agora  nueva\n";

    protected function setUp(): void
    {
        Soporte::limpiarBase();
    }

    /**
     * Guarda una solicitud por teléfono, con su consentimiento. El minuto sale
     * del radicado, para que el orden y la hora sean conocidos.
     *
     * @param array<string, string> $telefonos teléfono por radicado
     */
    private function guardar(array $telefonos): void
    {
        $pdo = Soporte::pdoAdmin();
        $solicitud = $pdo->prepare(
            'INSERT INTO solicitudes (radicado, creada_utc, tipo, servicio, nombre, telefono, mensaje) '
            . "VALUES (?, ?, 'cotizacion', 'agora', 'Ana Pérez', ?, 'Mensaje de prueba')",
        );
        $consentimiento = $pdo->prepare(
            'INSERT INTO consentimientos ('
            . 'radicado, creado_utc, ip, user_agent, pagina_url, '
            . 'terminos_version, terminos_huella, terminos_texto, '
            . 'datos_version, datos_huella, datos_texto, '
            . 'obligatorias_marcadas, publicidad, publicidad_texto, metodo'
            . ") VALUES (?, ?, '127.0.0.1', 'Agente de prueba', 'https://pharos.example/#contacto', "
            . "1, REPEAT('a', 64), 'Terminos', 1, REPEAT('b', 64), 'Datos', 1, 0, 'Publicidad', 'formulario web')",
        );
        foreach ($telefonos as $radicado => $telefono) {
            $fecha = '2026-12-19 12:' . substr($radicado, -2) . ':00';
            $solicitud->execute([$radicado, $fecha, $telefono]);
            $consentimiento->execute([$radicado, $fecha]);
        }
    }

    private function buscar(string $telefono): string
    {
        $resultado = Soporte::ejecutarTitular(['buscar', $telefono]);
        $this->assertSame(0, $resultado['codigo'], "{$telefono}: {$resultado['error']}");
        $this->assertSame('', $resultado['error'], $telefono);

        return $resultado['salida'];
    }

    /**
     * @return list<string>
     */
    private function radicados(string $salida): array
    {
        if ($salida === self::SIN_SOLICITUDES) {
            return [];
        }

        return array_map(
            static fn (string $linea): string => explode('  ', $linea)[0],
            explode("\n", rtrim($salida, "\n")),
        );
    }

    public function testCadaFormaDelCelularEncuentraLasCuatroGuardadas(): void
    {
        $this->guardar(self::CELULAR + self::PARECIDOS);
        foreach (['3000000001', '573000000001', '+573000000001', '00573000000001'] as $telefono) {
            $this->assertSame(self::SALIDA_CELULAR, $this->buscar($telefono), $telefono);
        }
    }

    public function testLosSeparadoresNoCambianElResultado(): void
    {
        $this->guardar(self::CELULAR + self::PARECIDOS);
        $escritos = [
            '300 000 0001',
            '300-000-0001',
            '(300) 000.0001',
            '+57 300 000 0001',
            '+57-300-000-0001',
            '(+57) 300 000 0001',
            '57 300 000 0001',
            '0057 300 000 0001',
        ];
        foreach ($escritos as $telefono) {
            $this->assertSame(self::SALIDA_CELULAR, $this->buscar($telefono), $telefono);
        }
    }

    public function testUnNumeroDeOtroPaisQueTerminaIgualSoloSeEncuentraASiMismo(): void
    {
        $this->guardar(self::CELULAR + self::PARECIDOS);
        foreach (self::PARECIDOS as $radicado => $telefono) {
            $this->assertSame([$radicado], $this->radicados($this->buscar($telefono)), $telefono);
        }
    }

    public function testNoSeMezclanCelularesColombianosDistintos(): void
    {
        $this->guardar([
            'PH-20261219-0001' => '3000000001',
            'PH-20261219-0002' => '+573000000002',
            'PH-20261219-0003' => '+573100000001',
            'PH-20261219-0004' => '30000000011',
            'PH-20261219-0005' => '300000001',
        ]);
        $esperados = [
            '+573000000001' => ['PH-20261219-0001'],
            '3000000002' => ['PH-20261219-0002'],
            '3100000001' => ['PH-20261219-0003'],
            '30000000011' => ['PH-20261219-0004'],
            '300000001' => ['PH-20261219-0005'],
        ];
        foreach ($esperados as $telefono => $radicados) {
            $this->assertSame($radicados, $this->radicados($this->buscar((string) $telefono)), (string) $telefono);
        }
    }

    public function testLoQueNoTieneLaFormaExactaDeCelularSeBuscaTalComoEsta(): void
    {
        $parejas = [
            '9 dígitos' => ['300000001', '+57300000001'],
            '11 dígitos' => ['30000000011', '+5730000000011'],
            '57 con un dígito de menos' => ['57300000000', '+57300000000'],
            '57 con un dígito de más' => ['5730000000011', '+5730000000011'],
            '57 repetido' => ['+57573000000001', '+573000000001'],
            'más y ceros a la vez' => ['+00573000000001', '00573000000001'],
            'fijo' => ['6010000001', '+576010000001'],
            'no empieza por 3' => ['2000000001', '+572000000001'],
        ];
        foreach ($parejas as $caso => [$uno, $otro]) {
            Soporte::limpiarBase();
            $this->guardar(['PH-20261219-0001' => $uno, 'PH-20261219-0002' => $otro]);
            $this->assertSame(['PH-20261219-0001'], $this->radicados($this->buscar($uno)), "{$caso}: {$uno}");
            $this->assertSame(['PH-20261219-0002'], $this->radicados($this->buscar($otro)), "{$caso}: {$otro}");
        }
    }

    public function testUnSaltoDeLineaAlFinalNoCuentaComoCelular(): void
    {
        $this->guardar(self::CELULAR);
        $titular = new Titular(Soporte::pdoSitio(), new RelojFijo(RelojFijo::utc('2026-12-19 13:00:00')));
        $this->assertSame([], $titular->buscar("3000000001\n"));
    }

    public function testUnaSolicitudSuprimidaNoApareceConNingunaForma(): void
    {
        $this->guardar([
            'PH-20261219-0001' => '3000000001',
            'PH-20261219-0002' => '+573000000001',
        ]);
        $suprimida = Soporte::ejecutarTitular(
            ['suprimir', 'PH-20261219-0002', '--canal', 'whatsapp', '--atendio', 'Juan'],
        );
        $this->assertSame(0, $suprimida['codigo'], $suprimida['error']);
        foreach (['3000000001', '573000000001', '+573000000001', '00573000000001'] as $telefono) {
            $this->assertSame(['PH-20261219-0001'], $this->radicados($this->buscar($telefono)), $telefono);
        }

        $ultima = Soporte::ejecutarTitular(
            ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp', '--atendio', 'Juan'],
        );
        $this->assertSame(0, $ultima['codigo'], $ultima['error']);
        $this->assertSame(self::SIN_SOLICITUDES, $this->buscar('+573000000001'));
    }

    public function testBuscarDosVecesDaLoMismoYNoEscribeEnLaBase(): void
    {
        $this->guardar(self::CELULAR + self::PARECIDOS);
        $foto = static function (): array {
            $pdo = Soporte::pdoAdmin();
            $filas = [];
            foreach (['solicitudes', 'consentimientos', 'eventos_titular'] as $tabla) {
                $filas[$tabla] = $pdo->query("SELECT * FROM {$tabla} ORDER BY id")->fetchAll();
            }

            return $filas;
        };
        $antes = $foto();
        $this->assertCount(11, $antes['solicitudes']);
        $this->assertSame(self::SALIDA_CELULAR, $this->buscar('3000000001'));
        $this->assertSame(self::SALIDA_CELULAR, $this->buscar('3000000001'));
        $this->assertSame($antes, $foto());
    }

    public function testLosLimitesDelFormatoSiguenIgual(): void
    {
        $this->guardar(['PH-20261219-0001' => '3000001', 'PH-20261219-0002' => '300000000000001']);
        $this->assertSame(['PH-20261219-0001'], $this->radicados($this->buscar('3000001')));
        $this->assertSame(['PH-20261219-0002'], $this->radicados($this->buscar('300000000000001')));
        foreach (['300001', '3000000000000001', '3000000001x', "3000000001' OR '1'='1"] as $telefono) {
            $resultado = Soporte::ejecutarTitular(['buscar', $telefono]);
            $this->assertSame(2, $resultado['codigo'], $telefono);
            $this->assertSame('', $resultado['salida'], $telefono);
            $this->assertStringStartsWith("Error: El teléfono no es válido.\n", $resultado['error'], $telefono);
        }
    }

    public function testElNumeroBuscadoNuncaVaDentroDelSql(): void
    {
        $this->guardar(self::CELULAR + self::PARECIDOS);
        $pdo = new PdoQueAnota();
        $titular = new Titular($pdo, new RelojFijo(RelojFijo::utc('2026-12-19 13:00:00')));

        $this->assertCount(4, $titular->buscar('+573000000001'));
        $this->assertCount(1, $titular->buscar('+13000000001'));

        $this->assertCount(2, $pdo->sentencias);
        foreach ($pdo->sentencias as $sql) {
            $this->assertDoesNotMatchRegularExpression('/[0-9]/', $sql);
        }
        $this->assertCount(2, $pdo->valores);
        $this->assertEqualsCanonicalizing(
            ['3000000001', '573000000001', '+573000000001', '00573000000001'],
            $pdo->valores[0],
        );
        $this->assertSame(['+13000000001'], $pdo->valores[1]);
    }

    public function testLaConsultaDeLaGuiaDevuelveLoMismoQueElComando(): void
    {
        $this->guardar(self::CELULAR + self::PARECIDOS);
        $guia = file_get_contents(__DIR__ . '/../../docs/operacion.md');
        $this->assertIsString($guia);
        $consultas = [];
        preg_match_all('/```sql\r?\n(.*?)```/s', $guia, $bloques);
        foreach ($bloques[1] as $bloque) {
            if (preg_match('/WHERE[^;]*s\.telefono/s', $bloque) === 1) {
                $consultas[] = $bloque;
            }
        }
        $this->assertCount(1, $consultas, 'la guía trae una sola consulta por teléfono');

        $deLaGuia = array_column(Soporte::pdoAdmin()->query($consultas[0])->fetchAll(), 'radicado');
        $this->assertSame(
            ['PH-20261219-0001', 'PH-20261219-0002', 'PH-20261219-0003', 'PH-20261219-0004'],
            $deLaGuia,
        );
        $delComando = $this->radicados($this->buscar('3000000001'));
        sort($delComando);
        $this->assertSame($deLaGuia, $delComando);
    }

    public function testLosEventosDeUnCasoSalenConCadaUnoDeSusRadicados(): void
    {
        $guia = file_get_contents(__DIR__ . '/../../docs/operacion.md');
        $this->assertIsString($guia);
        $conMarca = '/titular\.php (evento [^\n]*--detalle ")<marca>(: [^"\n<]*)<radicado> <radicado>"/';
        $this->assertSame(1, preg_match($conMarca, $guia, $comando));
        $marcas = ['En trámite', 'Espera su mensaje', 'Con el responsable', 'Cerrado'];
        preg_match_all('/^ *\| `([^`]+)` \| [^|\n]+ \| (sí|no)\b[^|\n]*\|\r?$/mu', $guia, $tabla);
        $this->assertSame($marcas, $tabla[1]);
        $this->assertSame(['sí', 'no', 'sí', 'no'], $tabla[2], 'cuáles frenan otro caso');
        preg_match_all('/```sql\r?\n([^`]*FROM eventos_titular[^`]*)```/', $guia, $consultas);
        $this->assertCount(2, $consultas[1], 'los eventos de un radicado y los casos de cada día');
        [$porRadicado, $deCadaDia] = $consultas[1];

        $radicados = array_slice(array_keys(self::CELULAR), 0, 3);
        foreach ($marcas as $marca) {
            $linea = $comando[1] . $marca . $comando[2] . implode(' ', $radicados) . '"';
            $resultado = Soporte::ejecutarTitular(str_getcsv($linea, ' ', '"', ''));
            $this->assertSame(0, $resultado['codigo'], $resultado['error']);
        }

        $ver = static fn (string $consulta): array => array_map(
            static fn (array $evento): string => explode(':', (string) $evento['detalle'])[0],
            Soporte::pdoAdmin()->query($consulta)->fetchAll(),
        );
        foreach ([...$radicados, 'PH-20261219-0004'] as $posicion => $radicado) {
            $vistas = $ver(str_replace('<radicado>', $radicado, $porRadicado));
            $this->assertSame($posicion < 3 ? $marcas : [], $vistas, $radicado);
        }
        $this->assertSame(array_reverse($marcas), $ver($deCadaDia), 'los casos de cada día');
    }
}

/** Conexión real que anota cada consulta preparada y los valores con que se ejecuta. */
final class PdoQueAnota extends PDO
{
    /** @var list<string> */
    public array $sentencias = [];

    /** @var list<array<int|string, mixed>|null> */
    public array $valores = [];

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
        $this->setAttribute(PDO::ATTR_STATEMENT_CLASS, [SentenciaQueAnota::class, [$this]]);
    }

    public function prepare(string $query, array $options = []): PDOStatement|false
    {
        $this->sentencias[] = $query;

        return parent::prepare($query, $options);
    }
}

final class SentenciaQueAnota extends PDOStatement
{
    protected function __construct(private PdoQueAnota $pdo)
    {
    }

    public function execute(?array $params = null): bool
    {
        $this->pdo->valores[] = $params;

        return parent::execute($params);
    }
}
