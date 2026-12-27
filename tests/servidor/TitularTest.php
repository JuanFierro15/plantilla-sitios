<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use DateTimeImmutable;
use DateTimeZone;
use PDOException;
use Pharos\Formulario\ComandoTitular;
use Pharos\Formulario\Titular;
use PHPUnit\Framework\TestCase;
use RuntimeException;
use Throwable;

final class TitularTest extends TestCase
{
    protected function setUp(): void
    {
        Soporte::limpiarBase();
    }

    private function errorArgumentos(string $mensaje): string
    {
        return "Error: {$mensaje}\n"
            . 'Uso: php titular.php suprimir <radicado> --canal <canal> --atendio <nombre> [--detalle <texto>]'
            . ' | evento <tipo> [--radicado <radicado>] --canal <canal> --atendio <nombre> [--detalle <texto>]'
            . ' | buscar <telefono>'
            . ' | vencidas'
            . ' | borrar-vencida <radicado> --atendio <nombre> [--plazo <años>] [--detalle <texto>]'
            . ' | conservar <radicado> --hasta <AAAA-MM-DD> --atendio <nombre> --detalle <motivo>'
            . ' [--confirmar-anios <años>] [--corrige <AAAA-MM-DD>]'
            . ' | borrar-prueba <radicado> --atendio <nombre> [--plazo <años>] [--detalle <texto>]'
            . "\n";
    }

    private function insertarSolicitud(
        string $radicado,
        string $creadaUtc,
        ?string $telefono,
        string $tipo = 'cotizacion',
        string $servicio = 'agora',
        ?string $nombre = 'Ana Pérez',
        ?string $mensaje = 'Quiero una página para mi tienda.',
        string $estado = 'nueva',
        ?string $suprimidaUtc = null,
    ): void {
        $insercion = Soporte::pdoAdmin()->prepare(
            'INSERT INTO solicitudes '
            . '(radicado, creada_utc, tipo, servicio, nombre, telefono, mensaje, estado, suprimida_utc) '
            . 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
        );
        $insercion->execute([
            $radicado,
            $creadaUtc,
            $tipo,
            $servicio,
            $nombre,
            $telefono,
            $mensaje,
            $estado,
            $suprimidaUtc,
        ]);
    }

    private function insertarConsentimiento(string $radicado): void
    {
        $insercion = Soporte::pdoAdmin()->prepare(
            'INSERT INTO consentimientos ('
            . 'radicado, creado_utc, ip, user_agent, pagina_url, '
            . 'terminos_version, terminos_huella, terminos_texto, '
            . 'datos_version, datos_huella, datos_texto, '
            . 'obligatorias_marcadas, publicidad, publicidad_texto, metodo'
            . ') VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        );
        $insercion->execute([
            $radicado,
            '2026-12-19 12:00:00',
            '127.0.0.1',
            'Agente de prueba',
            'https://pharos.example/#contacto',
            1,
            str_repeat('a', 64),
            'Terminos',
            1,
            str_repeat('b', 64),
            'Datos',
            1,
            0,
            'Publicidad',
            'formulario web, casillas sin marcar por defecto',
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function solicitud(string $radicado): array
    {
        $consulta = Soporte::pdoAdmin()->prepare('SELECT * FROM solicitudes WHERE radicado = ?');
        $consulta->execute([$radicado]);
        $fila = $consulta->fetch();
        $this->assertIsArray($fila);

        return $fila;
    }

    /**
     * @return array<string, mixed>
     */
    private function consentimiento(string $radicado): array
    {
        $consulta = Soporte::pdoAdmin()->prepare('SELECT * FROM consentimientos WHERE radicado = ?');
        $consulta->execute([$radicado]);
        $filas = $consulta->fetchAll();
        $this->assertCount(1, $filas);

        return $filas[0];
    }

    /**
     * @return list<array<string, mixed>>
     */
    private function eventos(): array
    {
        return Soporte::pdoAdmin()
            ->query('SELECT radicado, tipo, fecha_utc, canal, atendido_por, detalle FROM eventos_titular ORDER BY id')
            ->fetchAll();
    }

    public function testSuprimirConRelojFijoBorraDatosYRegistraUnSoloEvento(): void
    {
        $this->insertarSolicitud(
            'PH-20261219-0001',
            '2026-12-19 12:00:00',
            '3000000000',
            nombre: 'Ana Pérez',
            mensaje: 'Mensaje secreto de Ana.',
        );
        $this->insertarSolicitud(
            'PH-20261219-0002',
            '2026-12-19 12:05:00',
            '3201112233',
            nombre: 'Otro Cliente',
            mensaje: 'Mensaje de otro cliente.',
        );
        $this->insertarConsentimiento('PH-20261219-0001');
        $this->insertarConsentimiento('PH-20261219-0002');
        $otraAntes = $this->solicitud('PH-20261219-0002');
        $consentimientoAntes = $this->consentimiento('PH-20261219-0001');
        $reloj = new RelojFijo(new DateTimeImmutable('2026-12-19 08:45:00', new DateTimeZone('America/Bogota')));
        $pdo = Soporte::pdoSitio();
        $pdo->exec('SET TIMESTAMP = ' . $reloj->ahora()->getTimestamp());
        $titular = new Titular($pdo, $reloj);

        $resultado = $titular->suprimir(
            'PH-20261219-0001',
            'whatsapp',
            'Juan Pérez',
            'Solicitud por WhatsApp',
        );

        $this->assertSame(0, $resultado->codigo);
        $this->assertSame('Solicitud PH-20261219-0001 suprimida.', $resultado->mensaje);
        $solicitud = $this->solicitud('PH-20261219-0001');
        $this->assertNull($solicitud['nombre']);
        $this->assertNull($solicitud['telefono']);
        $this->assertNull($solicitud['mensaje']);
        $this->assertSame('suprimida', $solicitud['estado']);
        $this->assertSame('2026-12-19 13:45:00', $solicitud['suprimida_utc']);
        $this->assertSame('PH-20261219-0001', $solicitud['radicado']);
        $this->assertSame('2026-12-19 12:00:00', $solicitud['creada_utc']);
        $this->assertSame('cotizacion', $solicitud['tipo']);
        $this->assertSame('agora', $solicitud['servicio']);

        $this->assertSame($consentimientoAntes, $this->consentimiento('PH-20261219-0001'));
        $this->assertSame($otraAntes, $this->solicitud('PH-20261219-0002'));
        $this->assertSame(
            [
                [
                    'radicado' => 'PH-20261219-0001',
                    'tipo' => 'supresion',
                    'fecha_utc' => '2026-12-19 13:45:00',
                    'canal' => 'whatsapp',
                    'atendido_por' => 'Juan Pérez',
                    'detalle' => 'Solicitud por WhatsApp',
                ],
            ],
            $this->eventos(),
        );
    }

    public function testSuprimirPorProcesoEscribeMensajeYSaleConCero(): void
    {
        $this->insertarSolicitud('PH-20261219-0001', '2026-12-19 12:00:00', '3000000000');
        $resultado = Soporte::ejecutarTitular([
            'suprimir',
            'PH-20261219-0001',
            '--canal',
            'telefono',
            '--atendio',
            'Miguel',
        ]);

        $this->assertSame(0, $resultado['codigo'], $resultado['error']);
        $this->assertSame("Solicitud PH-20261219-0001 suprimida.\n", $resultado['salida']);
        $this->assertSame('', $resultado['error']);
        $solicitud = $this->solicitud('PH-20261219-0001');
        $this->assertNull($solicitud['nombre']);
        $this->assertNull($solicitud['telefono']);
        $this->assertNull($solicitud['mensaje']);
        $this->assertSame('suprimida', $solicitud['estado']);
        $this->assertMatchesRegularExpression(
            '/^[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}$/',
            (string) $solicitud['suprimida_utc'],
        );
        $eventos = $this->eventos();
        $this->assertCount(1, $eventos);
        $this->assertSame('supresion', $eventos[0]['tipo']);
        $this->assertSame('telefono', $eventos[0]['canal']);
        $this->assertSame('Miguel', $eventos[0]['atendido_por']);
        $this->assertNull($eventos[0]['detalle']);
    }

    public function testRepetirSuprimirYEventoSobreSuprimidaSalenConCuatroSinInsertar(): void
    {
        $this->insertarSolicitud('PH-20261219-0001', '2026-12-19 12:00:00', '3000000000');
        $primera = Soporte::ejecutarTitular([
            'suprimir',
            'PH-20261219-0001',
            '--canal',
            'whatsapp',
            '--atendio',
            'Juan',
        ]);
        $this->assertSame(0, $primera['codigo'], $primera['error']);
        $despues = $this->solicitud('PH-20261219-0001');

        $repetida = Soporte::ejecutarTitular([
            'suprimir',
            'PH-20261219-0001',
            '--canal',
            'correo',
            '--atendio',
            'Miguel',
        ]);
        $this->assertSame(4, $repetida['codigo']);
        $this->assertSame('', $repetida['salida']);
        $this->assertNotSame('', trim($repetida['error']));
        $this->assertSame($despues, $this->solicitud('PH-20261219-0001'));
        $this->assertCount(1, $this->eventos());

        $evento = Soporte::ejecutarTitular([
            'evento',
            'revocacion',
            '--radicado',
            'PH-20261219-0001',
            '--canal',
            'correo',
            '--atendio',
            'Juan',
        ]);
        $this->assertSame(4, $evento['codigo']);
        $this->assertSame('', $evento['salida']);
        $this->assertNotSame('', trim($evento['error']));
        $this->assertSame($despues, $this->solicitud('PH-20261219-0001'));
        $this->assertCount(1, $this->eventos());
    }

    public function testRadicadoInexistenteSaleConTresYFormatoInvalidoConDos(): void
    {
        foreach (['PH-20261219-0001', 'PH-20261219-00001'] as $radicado) {
            $resultado = Soporte::ejecutarTitular([
                'suprimir',
                $radicado,
                '--canal',
                'whatsapp',
                '--atendio',
                'Juan',
            ]);
            $this->assertSame(3, $resultado['codigo'], $radicado);
            $this->assertSame('', $resultado['salida'], $radicado);
            $this->assertNotSame('', trim($resultado['error']), $radicado);
        }

        $evento = Soporte::ejecutarTitular([
            'evento',
            'revocacion',
            '--radicado',
            'PH-20261219-0001',
            '--canal',
            'correo',
            '--atendio',
            'Juan',
        ]);
        $this->assertSame(3, $evento['codigo']);
        $this->assertSame('', $evento['salida']);
        $this->assertNotSame('', trim($evento['error']));

        foreach (['PH-2026121-0001', 'ph-20261219-0001', 'PH-20261219-001'] as $invalido) {
            $resultado = Soporte::ejecutarTitular([
                'suprimir',
                $invalido,
                '--canal',
                'whatsapp',
                '--atendio',
                'Juan',
            ]);
            $this->assertSame(2, $resultado['codigo'], $invalido);
            $this->assertSame('', $resultado['salida'], $invalido);
            $this->assertStringContainsString('Uso:', $resultado['error'], $invalido);
        }
        $this->assertSame([], $this->eventos());
        $this->assertSame(
            0,
            (int) Soporte::pdoAdmin()->query('SELECT COUNT(*) FROM solicitudes')->fetchColumn(),
        );
    }

    public function testEventoCadaTipoConYSinDetalleYNoCambiaSolicitudNiConsentimiento(): void
    {
        $this->insertarSolicitud('PH-20261219-0001', '2026-12-19 12:00:00', '3000000000');
        $this->insertarConsentimiento('PH-20261219-0001');
        $solicitudAntes = $this->solicitud('PH-20261219-0001');
        $consentimientoAntes = $this->consentimiento('PH-20261219-0001');

        foreach (['revocacion', 'baja-publicidad', 'consulta', 'reclamo'] as $tipo) {
            $sinDetalle = Soporte::ejecutarTitular([
                'evento',
                $tipo,
                '--radicado',
                'PH-20261219-0001',
                '--canal',
                'correo',
                '--atendio',
                'Juan',
            ]);
            $this->assertSame(0, $sinDetalle['codigo'], "{$tipo}: {$sinDetalle['error']}");
            $this->assertSame("Evento {$tipo} registrado.\n", $sinDetalle['salida']);
            $this->assertSame('', $sinDetalle['error']);

            $conDetalle = Soporte::ejecutarTitular([
                'evento',
                $tipo,
                '--radicado',
                'PH-20261219-0001',
                '--canal',
                'telefono',
                '--atendio',
                'Miguel',
                '--detalle',
                "Detalle de {$tipo}",
            ]);
            $this->assertSame(0, $conDetalle['codigo'], "{$tipo}: {$conDetalle['error']}");
            $this->assertSame("Evento {$tipo} registrado.\n", $conDetalle['salida']);
            $this->assertSame($solicitudAntes, $this->solicitud('PH-20261219-0001'));
            $this->assertSame($consentimientoAntes, $this->consentimiento('PH-20261219-0001'));
        }

        $eventos = $this->eventos();
        $this->assertCount(8, $eventos);
        $this->assertSame(
            ['revocacion', 'revocacion', 'baja-publicidad', 'baja-publicidad', 'consulta', 'consulta', 'reclamo', 'reclamo'],
            array_column($eventos, 'tipo'),
        );
        $this->assertNull($eventos[0]['detalle']);
        $this->assertSame('Detalle de revocacion', $eventos[1]['detalle']);
        $this->assertSame('PH-20261219-0001', $eventos[0]['radicado']);

        foreach (['revocacion', 'baja-publicidad'] as $tipo) {
            $antes = count($this->eventos());
            $resultado = Soporte::ejecutarTitular([
                'evento',
                $tipo,
                '--canal',
                'whatsapp',
                '--atendio',
                'Juan',
            ]);
            $this->assertSame(2, $resultado['codigo'], $tipo);
            $this->assertSame('', $resultado['salida'], $tipo);
            $this->assertStringContainsString('Uso:', $resultado['error'], $tipo);
            $this->assertCount($antes, $this->eventos(), $tipo);
        }

        foreach (['consulta', 'reclamo'] as $tipo) {
            $resultado = Soporte::ejecutarTitular([
                'evento',
                $tipo,
                '--canal',
                'formulario',
                '--atendio',
                'Juan',
                '--detalle',
                'Sin radicado',
            ]);
            $this->assertSame(0, $resultado['codigo'], "{$tipo}: {$resultado['error']}");
            $this->assertSame("Evento {$tipo} registrado con el número " . Soporte::ultimoEvento() . ".\n", $resultado['salida']);
            $eventos = $this->eventos();
            $ultimo = $eventos[count($eventos) - 1];
            $this->assertSame($tipo, $ultimo['tipo']);
            $this->assertNull($ultimo['radicado']);
            $this->assertSame('Sin radicado', $ultimo['detalle']);
        }
        $this->assertCount(10, $this->eventos());
        $this->assertSame($solicitudAntes, $this->solicitud('PH-20261219-0001'));
        $this->assertSame($consentimientoAntes, $this->consentimiento('PH-20261219-0001'));
    }

    public function testEventoUsaElRelojInyectadoConvertidoAUtc(): void
    {
        $reloj = new RelojFijo(new DateTimeImmutable('2026-12-19 10:15:00', new DateTimeZone('America/Bogota')));
        $titular = new Titular(Soporte::pdoSitio(), $reloj);

        $resultado = $titular->registrarEvento('consulta', null, 'correo', 'Juan', 'Sin radicado');

        $this->assertSame(0, $resultado->codigo);
        $this->assertSame('Evento consulta registrado con el número ' . Soporte::ultimoEvento() . '.', $resultado->mensaje);
        $this->assertSame(
            [
                [
                    'radicado' => null,
                    'tipo' => 'consulta',
                    'fecha_utc' => '2026-12-19 15:15:00',
                    'canal' => 'correo',
                    'atendido_por' => 'Juan',
                    'detalle' => 'Sin radicado',
                ],
            ],
            $this->eventos(),
        );
    }

    public function testArgumentosInvalidosSalenConDosYUsoSinTocarLaBase(): void
    {
        $this->insertarSolicitud('PH-20261219-0001', '2026-12-19 12:00:00', '3000000000');
        $solicitudAntes = $this->solicitud('PH-20261219-0001');
        $casos = [
            [],
            ['desconocido'],
            ['suprimir'],
            ['suprimir', '--canal', 'whatsapp', '--atendio', 'Juan'],
            ['suprimir', 'PH-20261219-0001', '--atendio', 'Juan'],
            ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp'],
            ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp', '--atendio'],
            ['suprimir', 'PH-20261219-0001', '--canal', '--atendio', 'Juan'],
            ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp', '--canal', 'correo', '--atendio', 'Juan'],
            ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp', '--atendio', 'Juan', 'sobra'],
            ['suprimir', 'PH-20261219-0001', '--canal', 'fax', '--atendio', 'Juan'],
            ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp', '--atendio', ''],
            ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp', '--atendio', str_repeat('á', 61)],
            ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp', '--atendio', 'Juan '],
            ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp', '--atendio', ' Juan'],
            [
                'suprimir',
                'PH-20261219-0001',
                '--canal',
                'whatsapp',
                '--atendio',
                'Juan',
                '--detalle',
                str_repeat('é', 1001),
            ],
            [
                'suprimir',
                'PH-20261219-0001',
                '--canal',
                'whatsapp',
                '--atendio',
                'Juan',
                '--borrar-todo',
                'si',
            ],
            ['evento'],
            ['evento', 'supresion', '--canal', 'whatsapp', '--atendio', 'Juan'],
            [
                'evento',
                'revocacion',
                '--radicado',
                'PH-2026121-0001',
                '--canal',
                'whatsapp',
                '--atendio',
                'Juan',
            ],
            ['evento', 'revocacion', '--radicado', 'PH-20261219-0001', '--canal', 'whatsapp'],
            ['buscar'],
            ['buscar', '3000000000', 'sobra'],
        ];
        foreach ($casos as $argumentos) {
            $resultado = Soporte::ejecutarTitular($argumentos);
            $etiqueta = implode(' ', $argumentos);
            $this->assertSame(2, $resultado['codigo'], $etiqueta);
            $this->assertSame('', $resultado['salida'], $etiqueta);
            $this->assertNotSame('', trim($resultado['error']), $etiqueta);
            $this->assertSame(1, substr_count($resultado['error'], 'Uso:'), $etiqueta);
        }
        $this->assertSame($solicitudAntes, $this->solicitud('PH-20261219-0001'));
        $this->assertSame([], $this->eventos());

        $limite = Soporte::ejecutarTitular([
            'suprimir',
            'PH-20261219-0001',
            '--canal',
            'presencial',
            '--atendio',
            str_repeat('á', 60),
            '--detalle',
            str_repeat('é', 1000),
        ]);
        $this->assertSame(0, $limite['codigo'], $limite['error']);
        $eventos = $this->eventos();
        $this->assertCount(1, $eventos);
        $this->assertSame(str_repeat('á', 60), $eventos[0]['atendido_por']);
        $this->assertSame(str_repeat('é', 1000), $eventos[0]['detalle']);
    }

    public function testBuscarListaEnOrdenYFormatoDeHoraDeColombia(): void
    {
        $this->insertarSolicitud(
            'PH-20261219-0001',
            '2026-12-19 12:00:00',
            '3000000000',
            tipo: 'cotizacion',
            servicio: 'agora',
        );
        $this->insertarSolicitud(
            'PH-20261219-0002',
            '2026-12-20 04:30:00',
            '3000000000',
            tipo: 'pqr',
            servicio: 'pqr',
        );
        $this->insertarSolicitud(
            'PH-20261218-0001',
            '2026-12-18 15:00:00',
            '3201112233',
            tipo: 'cotizacion',
            servicio: 'faro',
        );

        $encontradas = Soporte::ejecutarTitular(['buscar', '300 000 0000']);
        $this->assertSame(0, $encontradas['codigo'], $encontradas['error']);
        $this->assertSame('', $encontradas['error']);
        $this->assertSame(
            "PH-20261219-0002  2026-12-19 23:30  pqr  pqr  nueva\n"
            . "PH-20261219-0001  2026-12-19 07:00  cotizacion  agora  nueva\n",
            $encontradas['salida'],
        );
        $conSeparadores = Soporte::ejecutarTitular(['buscar', '(300)-000.0000']);
        $this->assertSame(0, $conSeparadores['codigo']);
        $this->assertSame($encontradas['salida'], $conSeparadores['salida']);

        $sinResultados = Soporte::ejecutarTitular(['buscar', '3009999999']);
        $this->assertSame(0, $sinResultados['codigo']);
        $this->assertSame("Sin solicitudes para ese teléfono.\n", $sinResultados['salida']);
        $this->assertSame('', $sinResultados['error']);

        $invalido = Soporte::ejecutarTitular(['buscar', 'abc']);
        $this->assertSame(2, $invalido['codigo']);
        $this->assertSame('', $invalido['salida']);
        $this->assertStringContainsString('Uso:', $invalido['error']);

        $suprimir = Soporte::ejecutarTitular([
            'suprimir',
            'PH-20261219-0002',
            '--canal',
            'telefono',
            '--atendio',
            'Juan',
        ]);
        $this->assertSame(0, $suprimir['codigo'], $suprimir['error']);
        $despues = Soporte::ejecutarTitular(['buscar', '3000000000']);
        $this->assertSame(0, $despues['codigo']);
        $this->assertSame(
            "PH-20261219-0001  2026-12-19 07:00  cotizacion  agora  nueva\n",
            $despues['salida'],
        );
        $otro = Soporte::ejecutarTitular(['buscar', '320 111 2233']);
        $this->assertSame(0, $otro['codigo']);
        $this->assertSame(
            "PH-20261218-0001  2026-12-18 10:00  cotizacion  faro  nueva\n",
            $otro['salida'],
        );
    }

    public function testFueraDeLaTerminalNoHaceNada(): void
    {
        $this->insertarSolicitud('PH-20261219-0001', '2026-12-19 12:00:00', '3000000000');
        $antes = $this->solicitud('PH-20261219-0001');
        $reloj = new RelojFijo(RelojFijo::utc('2026-12-19 13:00:00'));
        $comando = new ComandoTitular(new Titular(Soporte::pdoSitio(), $reloj), 'PH');

        $resultado = $comando->ejecutar(
            'apache2handler',
            ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp', '--atendio', 'Juan'],
        );

        $this->assertSame(1, $resultado['codigo']);
        $this->assertSame('', $resultado['salida']);
        $this->assertSame('', $resultado['error']);
        $this->assertSame($antes, $this->solicitud('PH-20261219-0001'));
        $this->assertSame([], $this->eventos());
    }

    public function testFalloAlInsertarEventoDeshaceLaSupresionYSaleConUno(): void
    {
        $this->insertarSolicitud(
            'PH-20261219-0001',
            '2026-12-19 12:00:00',
            '3000000000',
            nombre: 'Ana Pérez',
            mensaje: 'Mensaje secreto de Ana.',
        );
        $antes = $this->solicitud('PH-20261219-0001');
        $admin = Soporte::pdoAdmin();
        $admin->exec('DROP TRIGGER IF EXISTS falla_evento_prueba');
        $admin->exec(
            "CREATE TRIGGER falla_evento_prueba BEFORE INSERT ON eventos_titular "
            . "FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falla de prueba'",
        );
        try {
            $resultado = Soporte::ejecutarTitular([
                'suprimir',
                'PH-20261219-0001',
                '--canal',
                'whatsapp',
                '--atendio',
                'Juan',
            ]);
        } finally {
            $admin->exec('DROP TRIGGER IF EXISTS falla_evento_prueba');
        }

        $this->assertSame(1, $resultado['codigo']);
        $this->assertSame('', $resultado['salida']);
        $this->assertSame("titular: error interno.\n", $resultado['error']);
        foreach (['Ana', '3000000000', 'Mensaje secreto'] as $dato) {
            $this->assertStringNotContainsString($dato, $resultado['error']);
        }
        $this->assertSame($antes, $this->solicitud('PH-20261219-0001'));
        $this->assertSame([], $this->eventos());
    }

    public function testEventoSinCanalYConCanalFaxSalenConDosYMensajeExacto(): void
    {
        $casos = [
            [['evento', 'consulta', '--atendio', 'Juan'], 'sin canal'],
            [['evento', 'consulta', '--canal', 'fax', '--atendio', 'Juan'], 'canal fax'],
        ];
        foreach ($casos as [$argumentos, $etiqueta]) {
            $resultado = Soporte::ejecutarTitular($argumentos);
            $this->assertSame(2, $resultado['codigo'], $etiqueta);
            $this->assertSame('', $resultado['salida'], $etiqueta);
            $this->assertSame(
                $this->errorArgumentos('El canal no es válido.'),
                $resultado['error'],
                $etiqueta,
            );
        }
        $this->assertSame([], $this->eventos());
    }

    public function testEventoDetalleDe1001SaleConDosYDe1000ConCero(): void
    {
        $demasiadoLargo = Soporte::ejecutarTitular([
            'evento',
            'consulta',
            '--canal',
            'whatsapp',
            '--atendio',
            'Juan',
            '--detalle',
            str_repeat('é', 1001),
        ]);
        $this->assertSame(2, $demasiadoLargo['codigo']);
        $this->assertSame('', $demasiadoLargo['salida']);
        $this->assertSame(
            $this->errorArgumentos('El detalle no puede pasar de 1000 caracteres.'),
            $demasiadoLargo['error'],
        );
        $this->assertSame([], $this->eventos());

        $justo = Soporte::ejecutarTitular([
            'evento',
            'consulta',
            '--canal',
            'whatsapp',
            '--atendio',
            'Juan',
            '--detalle',
            str_repeat('é', 1000),
        ]);
        $this->assertSame(0, $justo['codigo'], $justo['error']);
        $this->assertSame("Evento consulta registrado con el número " . Soporte::ultimoEvento() . ".\n", $justo['salida']);
        $this->assertSame('', $justo['error']);
        $eventos = $this->eventos();
        $this->assertCount(1, $eventos);
        $this->assertSame(str_repeat('é', 1000), $eventos[0]['detalle']);
    }

    public function testTitularSinArgumentosDiceQueFaltaElComando(): void
    {
        $resultado = Soporte::ejecutarTitular([]);
        $this->assertSame(2, $resultado['codigo']);
        $this->assertSame('', $resultado['salida']);
        $this->assertSame($this->errorArgumentos('Falta el comando.'), $resultado['error']);
        $this->assertStringNotContainsString('Comando desconocido.', $resultado['error']);
    }

    public function testSuprimirSinRadicadoConUnaOpcionDiceQueFaltaElRadicado(): void
    {
        $resultado = Soporte::ejecutarTitular([
            'suprimir',
            '--canal',
            'whatsapp',
            '--atendio',
            'Juan',
        ]);
        $this->assertSame(2, $resultado['codigo']);
        $this->assertSame('', $resultado['salida']);
        $this->assertSame($this->errorArgumentos('Falta el radicado.'), $resultado['error']);
    }

    public function testEventoSinTipoConUnaOpcionDiceQueFaltaElTipoDeEvento(): void
    {
        $resultado = Soporte::ejecutarTitular([
            'evento',
            '--canal',
            'whatsapp',
            '--atendio',
            'Juan',
        ]);
        $this->assertSame(2, $resultado['codigo']);
        $this->assertSame('', $resultado['salida']);
        $this->assertSame($this->errorArgumentos('Falta el tipo de evento.'), $resultado['error']);
    }

    public function testArgumentoSueltoDeMasDiceArgumentoInesperado(): void
    {
        $resultado = Soporte::ejecutarTitular([
            'suprimir',
            'PH-20261219-0001',
            '--canal',
            'whatsapp',
            '--atendio',
            'Juan',
            'sobra',
        ]);
        $this->assertSame(2, $resultado['codigo']);
        $this->assertSame('', $resultado['salida']);
        $this->assertSame($this->errorArgumentos('Argumento inesperado.'), $resultado['error']);
    }

    public function testOpcionSinValorAlFinalOSeguidaDeOtraOpcionFaltaElValor(): void
    {
        $casos = [
            [
                ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp', '--atendio'],
                'opción al final',
            ],
            [
                ['suprimir', 'PH-20261219-0001', '--canal', 'whatsapp', '--atendio', '--detalle', 'algo'],
                'opción seguida de otra opción',
            ],
        ];
        foreach ($casos as [$argumentos, $etiqueta]) {
            $resultado = Soporte::ejecutarTitular($argumentos);
            $this->assertSame(2, $resultado['codigo'], $etiqueta);
            $this->assertSame('', $resultado['salida'], $etiqueta);
            $this->assertSame(
                $this->errorArgumentos('Falta el valor de --atendio.'),
                $resultado['error'],
                $etiqueta,
            );
        }
        $this->assertSame([], $this->eventos());
    }

    public function testRadicadoConBasuraAntesODespuesSaleConDosYNoConTres(): void
    {
        foreach (['xPH-20261219-0001', 'PH-20261219-0001x'] as $radicado) {
            $suprimir = Soporte::ejecutarTitular([
                'suprimir',
                $radicado,
                '--canal',
                'whatsapp',
                '--atendio',
                'Juan',
            ]);
            $this->assertSame(2, $suprimir['codigo'], $radicado);
            $this->assertSame('', $suprimir['salida'], $radicado);
            $this->assertSame(
                $this->errorArgumentos('El radicado no tiene el formato válido.'),
                $suprimir['error'],
                $radicado,
            );

            $evento = Soporte::ejecutarTitular([
                'evento',
                'revocacion',
                '--radicado',
                $radicado,
                '--canal',
                'correo',
                '--atendio',
                'Juan',
            ]);
            $this->assertSame(2, $evento['codigo'], $radicado);
            $this->assertSame('', $evento['salida'], $radicado);
            $this->assertSame(
                $this->errorArgumentos('El radicado no tiene el formato válido.'),
                $evento['error'],
                $radicado,
            );
        }
        $this->assertSame([], $this->eventos());
    }

    public function testBuscarTelefonoConBasuraAntesODespuesSaleConDos(): void
    {
        foreach (['3000000000x', 'abc3000000000'] as $telefono) {
            $resultado = Soporte::ejecutarTitular(['buscar', $telefono]);
            $this->assertSame(2, $resultado['codigo'], $telefono);
            $this->assertSame('', $resultado['salida'], $telefono);
            $this->assertSame(
                $this->errorArgumentos('El teléfono no es válido.'),
                $resultado['error'],
                $telefono,
            );
        }
    }

    public function testAtendioConEspacioInternoSeAceptaYConTabulacionSeRechaza(): void
    {
        foreach (["\tJuan", "Juan\t"] as $invalido) {
            $resultado = Soporte::ejecutarTitular([
                'evento',
                'consulta',
                '--canal',
                'whatsapp',
                '--atendio',
                $invalido,
            ]);
            $etiqueta = json_encode($invalido, JSON_THROW_ON_ERROR);
            $this->assertSame(2, $resultado['codigo'], $etiqueta);
            $this->assertSame('', $resultado['salida'], $etiqueta);
            $this->assertSame(
                $this->errorArgumentos('Quien atiende no es válido.'),
                $resultado['error'],
                $etiqueta,
            );
        }
        $this->assertSame([], $this->eventos());

        $valido = Soporte::ejecutarTitular([
            'evento',
            'consulta',
            '--canal',
            'whatsapp',
            '--atendio',
            'Juan Pérez',
        ]);
        $this->assertSame(0, $valido['codigo'], $valido['error']);
        $this->assertSame("Evento consulta registrado con el número " . Soporte::ultimoEvento() . ".\n", $valido['salida']);
        $eventos = $this->eventos();
        $this->assertCount(1, $eventos);
        $this->assertSame('Juan Pérez', $eventos[0]['atendido_por']);
    }

    public function testBuscarConFechaMalFormadaEnLaBaseSaleConUnoYMensajeInterno(): void
    {
        $admin = Soporte::pdoAdmin();
        $admin->exec('ALTER TABLE solicitudes MODIFY creada_utc VARCHAR(40) NOT NULL');
        try {
            $insercion = $admin->prepare(
                'INSERT INTO solicitudes '
                . '(radicado, creada_utc, tipo, servicio, nombre, telefono, mensaje, estado, suprimida_utc) '
                . 'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
            );
            $insercion->execute([
                'PH-20261219-0001',
                'fecha-invalida',
                'cotizacion',
                'agora',
                'Ana Pérez',
                '3000000000',
                'Mensaje de prueba',
                'nueva',
                null,
            ]);

            $resultado = Soporte::ejecutarTitular(['buscar', '3000000000']);
            $this->assertSame(1, $resultado['codigo']);
            $this->assertSame('', $resultado['salida']);
            $this->assertSame("titular: error interno.\n", $resultado['error']);

            $titular = new Titular(
                Soporte::pdoSitio(),
                new RelojFijo(RelojFijo::utc('2026-12-19 13:00:00')),
            );
            $error = null;
            try {
                $titular->buscar('3000000000');
            } catch (Throwable $excepcion) {
                $error = $excepcion;
            }
            $this->assertInstanceOf(RuntimeException::class, $error);
            $this->assertSame('Fecha de solicitud no válida', $error->getMessage());
        } finally {
            $admin->exec('DELETE FROM solicitudes');
            $admin->exec('ALTER TABLE solicitudes MODIFY creada_utc DATETIME NOT NULL');
        }
    }

    public function testGuardiaDeTransaccionDeshaceCambiosSiFallaElInsertEnElMismoProceso(): void
    {
        $this->insertarSolicitud(
            'PH-20261219-0001',
            '2026-12-19 12:00:00',
            '3000000000',
            nombre: 'Ana Pérez',
            mensaje: 'Mensaje secreto de Ana.',
        );
        $admin = Soporte::pdoAdmin();
        $admin->exec('DROP TRIGGER IF EXISTS falla_evento_prueba');
        $admin->exec(
            "CREATE TRIGGER falla_evento_prueba BEFORE INSERT ON eventos_titular "
            . "FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'falla de prueba'",
        );
        $pdo = Soporte::pdoSitio();
        $reloj = new RelojFijo(new DateTimeImmutable('2026-12-19 08:45:00', new DateTimeZone('America/Bogota')));
        $titular = new Titular($pdo, $reloj);
        try {
            $errorSupresion = null;
            try {
                $titular->suprimir('PH-20261219-0001', 'whatsapp', 'Juan', null);
            } catch (Throwable $excepcion) {
                $errorSupresion = $excepcion;
            }
            $this->assertInstanceOf(PDOException::class, $errorSupresion);
            $this->assertSame('45000', (string) $errorSupresion->getCode());
            $this->assertStringContainsString('falla de prueba', $errorSupresion->getMessage());
            $this->assertFalse($pdo->inTransaction());
            $solicitud = $this->solicitud('PH-20261219-0001');
            $this->assertSame('nueva', $solicitud['estado']);
            $this->assertSame('Ana Pérez', $solicitud['nombre']);
            $this->assertSame([], $this->eventos());

            $errorEvento = null;
            try {
                $titular->registrarEvento('consulta', null, 'correo', 'Juan', null);
            } catch (Throwable $excepcion) {
                $errorEvento = $excepcion;
            }
            $this->assertInstanceOf(PDOException::class, $errorEvento);
            $this->assertSame('45000', (string) $errorEvento->getCode());
            $this->assertStringContainsString('falla de prueba', $errorEvento->getMessage());
            $this->assertFalse($pdo->inTransaction());
            $this->assertSame([], $this->eventos());
        } finally {
            $admin->exec('DROP TRIGGER IF EXISTS falla_evento_prueba');
        }
    }
}
