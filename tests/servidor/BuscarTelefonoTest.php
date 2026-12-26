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

    public function testLosEventosDeUnRadicadoSalenConSuNumeroYElDelCaso(): void
    {
        [$porRadicado] = $this->consultasDeLaGuia();
        [$uno, $dos, $tres] = array_keys(self::CELULAR);
        $caso = $this->anotar("En trámite: pide borrar sus datos. {$uno} {$dos}");
        $otro = $this->anotar("Con el responsable: el nombre no coincide. {$uno}");
        $cierre = $this->anotar("Cerrado, caso {$caso}: se borraron sus datos. {$uno} {$dos}");
        $this->guardar(self::CELULAR);
        $constancia = Soporte::ejecutarTitular(
            ['evento', 'consulta', '--radicado', $uno, '--canal', 'correo', '--atendio', 'Juan', '--detalle', 'Se le enviaron sus datos'],
        );

        $ver = static fn (string $radicado): array => array_column(
            Soporte::pdoAdmin()->query(str_replace('<radicado>', $radicado, $porRadicado))->fetchAll(),
            'detalle',
            'id',
        );
        // La constancia no abre un caso: responde sin número.
        $this->assertSame("Evento consulta registrado.\n", $constancia['salida'], $constancia['error']);
        $this->assertSame(
            [
                $caso => "En trámite: pide borrar sus datos. {$uno} {$dos}",
                $otro => "Con el responsable: el nombre no coincide. {$uno}",
                $cierre => "Cerrado, caso {$caso}: se borraron sus datos. {$uno} {$dos}",
                Soporte::ultimoEvento() => 'Se le enviaron sus datos',
            ],
            $ver($uno),
        );
        $this->assertSame([$caso, $cierre], array_keys($ver($dos)));
        $this->assertSame([], $ver($tres));
    }

    public function testLaConsultaDeCadaDiaMuestraSoloLosCasosSinCerrar(): void
    {
        [$uno, $dos] = array_keys(self::CELULAR);
        $this->assertSame([], $this->casosAbiertos());

        // Dos sin radicado el mismo día, con las mismas palabras.
        $primero = $this->anotar('Espera su mensaje: pide borrar sus datos.', 'correo');
        $segundo = $this->anotar('Espera su mensaje: pide borrar sus datos.', 'correo');
        $this->anotar("Cerrado, caso {$primero}: se borraron sus datos.");
        $this->assertSame([$segundo => 'Espera su mensaje'], $this->casosAbiertos());

        // Uno que pasa por tres marcas sigue siendo uno, con la fecha, el tipo y el canal del comienzo.
        Soporte::pdoAdmin()->exec("UPDATE eventos_titular SET fecha_utc = '2026-12-19 03:30:00', tipo = 'consulta' WHERE id = {$segundo}");
        $this->anotar("En trámite, caso {$segundo}: escribió desde su teléfono. {$uno}");
        $ultima = $this->anotar("Con el responsable, caso {$segundo}: el nombre no coincide. {$uno}", 'whatsapp', 'Miguel');
        Soporte::pdoAdmin()->exec("UPDATE eventos_titular SET fecha_utc = '2026-12-22 04:59:59' WHERE id = {$ultima}");
        $this->assertSame(
            [[
                'caso' => $segundo,
                'entro' => '2026-12-18 22:30:00',
                'vence' => '2026-12-29',
                'tipo' => 'consulta',
                'canal' => 'correo',
                'atendido_por' => 'Miguel',
                'primero' => 'Espera su mensaje: pide borrar sus datos.',
                'ultimo' => "Con el responsable, caso {$segundo}: el nombre no coincide. {$uno}",
                'desde' => '2026-12-21 23:59:59',
            ]],
            Soporte::pdoAdmin()->query($this->consultasDeLaGuia()[1])->fetchAll(),
        );
        $this->anotar("Cerrado, caso {$segundo}: el responsable decidió que sí, vuelve al trato normal. {$uno}");
        $this->assertSame([], $this->casosAbiertos());

        // Dos del mismo radicado: cerrar uno no cierra el otro. El más viejo va primero.
        $casos = [];
        foreach (["En trámite: pide borrar. {$dos}", "En trámite: pide corregir. {$dos}", "Con el responsable: pide borrar. {$dos}"] as $detalle) {
            $casos[] = $this->anotar($detalle);
        }
        $this->anotar("Cerrado, caso {$casos[1]}: se corrigió el teléfono. {$dos}");
        $this->assertSame([$casos[0] => 'En trámite', $casos[2] => 'Con el responsable'], $this->casosAbiertos());
        // Si se cerró por error, la última marca lo abre otra vez.
        $this->anotar("Con el responsable, caso {$casos[1]}: no era ese. {$dos}");
        $this->assertSame($casos, array_keys($this->casosAbiertos()));
    }

    public function testCerrarUnCasoNoCierraOtroCuyoNumeroSeParece(): void
    {
        $crear = Soporte::pdoAdmin()->prepare(
            'INSERT INTO eventos_titular (id, tipo, fecha_utc, canal, atendido_por, detalle) '
            . "VALUES (?, 'reclamo', '2026-12-19 12:00:00', 'correo', 'Juan', 'Espera su mensaje: pide borrar sus datos.')",
        );
        $abiertos = [4, 14, 41, 141, 410];
        foreach ($abiertos as $numero) {
            $crear->execute([$numero]);
        }
        foreach ([14, 41, 4] as $cerrado) {
            $this->anotar("Cerrado, caso {$cerrado}: se borraron sus datos.");
            $abiertos = array_values(array_diff($abiertos, [$cerrado]));
            $this->assertSame($abiertos, array_keys($this->casosAbiertos()), "al cerrar el {$cerrado}");
        }
    }

    public function testUnCasoMalAnotadoSigueALaVista(): void
    {
        $caso = $this->anotar('Espera su mensaje: pide borrar sus datos.');
        foreach (["Cerrado caso {$caso}: listo.", "Cerrado, caso: {$caso}", 'Cerrado: listo.', 'Cerrado, caso 999999: listo.'] as $detalle) {
            $this->anotar($detalle);
            $this->assertSame([$caso], array_keys($this->casosAbiertos()), $detalle);
        }
        $this->anotar("Cerrado, caso {$caso}: se borraron sus datos.");
        $this->assertSame([], $this->casosAbiertos());
        // Abrirlo otra vez con un error: sale como un caso aparte.
        $abiertos = [];
        foreach (["En trámite, caso {$caso} escribió otra vez", "En trámite, caso {$caso} : escribió otra vez", 'En trámite, caso <número>: escribió otra vez'] as $detalle) {
            $abiertos[] = $this->anotar($detalle);
            $this->assertSame($abiertos, array_keys($this->casosAbiertos()), $detalle);
        }
        $sinMarca = $this->anotar('pide borrar sus datos');
        $sinDetalle = Soporte::ejecutarTitular(['evento', 'consulta', '--canal', 'correo', '--atendio', 'Juan']);
        $this->assertSame([...$abiertos, $sinMarca, self::numero($sinDetalle['salida'])], array_keys($this->casosAbiertos()));
    }

    public function testLasConstanciasYLaBajaDePublicidadNoSonCasos(): void
    {
        $guia = (string) file_get_contents(__DIR__ . '/../../docs/operacion.md');
        $this->assertSame(1, preg_match('/titular\.php (evento reclamo [^\n]*"Cerrado: baja de publicidad[^\n]*)/', $guia, $baja));
        $this->guardar(self::CELULAR);
        $radicado = array_key_first(self::CELULAR);
        foreach ([$baja[1], "evento consulta --radicado {$radicado} --canal whatsapp --atendio Juan --detalle \"Se le enviaron sus datos\""] as $linea) {
            $resultado = Soporte::ejecutarTitular(str_getcsv(rtrim($linea), ' ', '"', ''));
            $this->assertSame(0, $resultado['codigo'], $resultado['error']);
        }
        $this->assertSame([], $this->casosAbiertos());
    }

    public function testLosEjemplosDeLaGuiaAbrenSiguenYCierranUnCaso(): void
    {
        $guia = (string) file_get_contents(__DIR__ . '/../../docs/operacion.md');
        $this->assertSame(1, preg_match('/titular\.php (evento reclamo [^\n]*--atendio )("[^"]*" --detalle "Abierto: [^\n]*")/u', $guia, $abrir));
        $this->assertSame(1, preg_match('/`--detalle ("Abierto, caso <número>: [^`\n]*")`/u', $guia, $seguir));
        $this->assertSame(1, preg_match('/titular\.php evento reclamo --canal whatsapp --atendio ("[^"]*" --detalle "Cerrado, caso <número>: [^\n]*")/u', $guia, $cerrar));
        $correr = static fn (string $resto): array => Soporte::ejecutarTitular(str_getcsv($abrir[1] . $resto, ' ', '"', ''));
        $caso = self::numero($correr($abrir[2])['salida']);
        $this->assertSame([$caso => 'Abierto'], $this->casosAbiertos());
        $this->assertSame(0, $correr('Juan --detalle ' . str_replace('<número>', (string) $caso, $seguir[1]))['codigo']);
        $this->assertSame([$caso => 'Abierto'], $this->casosAbiertos());
        $this->assertSame(0, $correr(str_replace('<número>', (string) $caso, $cerrar[1]))['codigo']);
        $this->assertSame([], $this->casosAbiertos());
    }

    /** Contra el plazo de ley contado día por día. Sin festivos, que solo lo alargan. */
    public function testLaFechaEnQueVenceNuncaPasaDelPlazoDeLey(): void
    {
        $crear = Soporte::pdoAdmin()->prepare(
            'INSERT INTO eventos_titular (tipo, fecha_utc, canal, atendido_por, detalle) VALUES (?, ?, ?, ?, ?)',
        );
        $leyes = [];
        foreach (['consulta' => 10, 'reclamo' => 15] as $tipo => $habiles) {
            // Dos semanas seguidas, a las 11 de la noche de Colombia: en UTC ya es el otro día.
            for ($dia = 0; $dia < 14; $dia++) {
                $llega = new \DateTimeImmutable('2027-03-01 23:00:00 +' . $dia . ' days', new \DateTimeZone('America/Bogota'));
                $crear->execute([$tipo, $llega->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s'), 'correo', 'Juan', 'Abierto: pide.']);
                $ley = $llega;
                for ($cuenta = $llega->format('N') < 6 ? 1 : 0; $cuenta < $habiles;) {
                    $ley = $ley->modify('+1 day');
                    $cuenta += $ley->format('N') < 6 ? 1 : 0;
                }
                $leyes[] = [$llega->format('Y-m-d'), $ley->format('Y-m-d')];
            }
        }
        $casos = Soporte::pdoAdmin()->query($this->consultasDeLaGuia()[1])->fetchAll();
        $this->assertCount(28, $casos);
        $margen = [];
        foreach ($casos as $i => $caso) {
            [$llega, $ley] = $leyes[$i];
            $this->assertLessThanOrEqual($ley, $caso['vence'], "{$caso['tipo']} del {$llega}");
            $margen[$caso['tipo']][] = (int) (new \DateTimeImmutable($caso['vence']))->diff(new \DateTimeImmutable($ley))->days;
        }
        // Y no sobra: algún día de la semana cae justo.
        $this->assertSame(['consulta' => 0, 'reclamo' => 0], array_map(min(...), $margen));
    }

    /** Anota como la guía y devuelve el número que respondió el comando. */
    private function anotar(string $detalle, string $canal = 'whatsapp', string $atendio = 'Juan'): int
    {
        $resultado = Soporte::ejecutarTitular(['evento', 'reclamo', '--canal', $canal, '--atendio', $atendio, '--detalle', $detalle]);
        $this->assertSame(0, $resultado['codigo'], $resultado['error']);

        return self::numero($resultado['salida']);
    }

    private static function numero(string $salida): int
    {
        self::assertSame(1, preg_match('/^Evento [a-z]+ registrado con el número (\d+)\.\n$/', $salida, $partes), $salida);

        return (int) $partes[1];
    }

    /**
     * @return array{string, string} los eventos de un radicado y los casos sin cerrar
     */
    private function consultasDeLaGuia(): array
    {
        $guia = (string) file_get_contents(__DIR__ . '/../../docs/operacion.md');
        preg_match_all('/```sql\r?\n([^`]*FROM eventos_titular[^`]*)```/', $guia, $consultas);
        $this->assertCount(2, $consultas[1]);

        return $consultas[1];
    }

    /**
     * @return array<int, string> la última marca de cada caso, en el orden en que sale
     */
    private function casosAbiertos(): array
    {
        $casos = [];
        foreach (Soporte::pdoAdmin()->query($this->consultasDeLaGuia()[1])->fetchAll() as $caso) {
            $casos[(int) $caso['caso']] = preg_split('/[,:]/', (string) $caso['ultimo'])[0];
        }

        return $casos;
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
