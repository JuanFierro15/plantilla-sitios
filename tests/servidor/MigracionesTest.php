<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PDOException;
use PHPUnit\Framework\TestCase;

final class MigracionesTest extends TestCase
{
    /**
     * @return array{codigo: int, salida: string}
     */
    private function correrMigrar(): array
    {
        $proceso = proc_open(
            ['php', '/home/sitio/servidor-formulario/migrar.php'],
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $tubos,
        );
        $this->assertIsResource($proceso);
        fclose($tubos[0]);
        $salida = (string) stream_get_contents($tubos[1]);
        $error = (string) stream_get_contents($tubos[2]);
        fclose($tubos[1]);
        fclose($tubos[2]);
        $codigo = proc_close($proceso);

        return ['codigo' => $codigo, 'salida' => $salida . $error];
    }

    public function testMigrarDosVecesNoAplicaNadaLaSegundaVez(): void
    {
        $pdo = Soporte::pdoAdmin();
        $antes = $pdo->query('SELECT nombre, aplicada_utc FROM migraciones ORDER BY nombre')->fetchAll();
        $this->assertNotEmpty($antes);

        $primera = $this->correrMigrar();
        $this->assertSame(0, $primera['codigo'], $primera['salida']);
        $segunda = $this->correrMigrar();
        $this->assertSame(0, $segunda['codigo'], $segunda['salida']);

        $despues = $pdo->query('SELECT nombre, aplicada_utc FROM migraciones ORDER BY nombre')->fetchAll();
        $this->assertSame($antes, $despues);
        $this->assertStringContainsString('Sin migraciones pendientes', $segunda['salida']);
    }

    public function testMigracionRotaDetieneLaCorridaYNoQuedaAnotada(): void
    {
        $ruta = dirname(__DIR__, 2) . '/servidor/migraciones/999_prueba_rota_temporal.sql';
        file_put_contents($ruta, "CREATE TABLE esto_no_es_sql_valido ((;\n");
        try {
            $resultado = $this->correrMigrar();
        } finally {
            if (is_file($ruta)) {
                unlink($ruta);
            }
        }
        $this->assertNotSame(0, $resultado['codigo']);
        $this->assertStringContainsString('999_prueba_rota_temporal.sql', $resultado['salida']);

        $consulta = Soporte::pdoAdmin()->prepare('SELECT COUNT(*) FROM migraciones WHERE nombre = ?');
        $consulta->execute(['999_prueba_rota_temporal.sql']);
        $this->assertSame(0, (int) $consulta->fetchColumn());
    }

    public function testConsentimientosEsSoloDeInsercionConElUsuarioDelSitio(): void
    {
        Soporte::limpiarBase();
        $radicado = 'PH-20261219-0001';
        $admin = Soporte::pdoAdmin();
        $insertarSolicitud = $admin->prepare(
            'INSERT INTO solicitudes (radicado, creada_utc, tipo, servicio) VALUES (?, ?, ?, ?)',
        );
        $insertarSolicitud->execute([$radicado, '2026-12-19 12:00:00', 'cotizacion', 'agora']);

        $sitio = Soporte::pdoSitio();
        $insertarConsentimiento = $sitio->prepare(
            'INSERT INTO consentimientos ('
            . 'radicado, creado_utc, ip, user_agent, pagina_url, '
            . 'terminos_version, terminos_huella, terminos_texto, '
            . 'datos_version, datos_huella, datos_texto, '
            . 'obligatorias_marcadas, publicidad, publicidad_texto, metodo'
            . ') VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        );
        $insertarConsentimiento->execute([
            $radicado,
            '2026-12-19 12:00:00',
            '127.0.0.1',
            'Agente',
            'https://pharos.example/',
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
        $this->assertSame(1, (int) $sitio->query('SELECT COUNT(*) FROM consentimientos')->fetchColumn());

        $lanzoUpdate = false;
        try {
            $sitio->exec("UPDATE consentimientos SET ip = '10.0.0.1'");
        } catch (PDOException $excepcion) {
            $lanzoUpdate = true;
            $this->assertSame('45000', (string) $excepcion->getCode());
            $this->assertStringContainsString('consentimientos es solo de insercion', $excepcion->getMessage());
        }
        $this->assertTrue($lanzoUpdate, 'El UPDATE debía fallar por el disparador');

        $lanzoDelete = false;
        try {
            $sitio->exec('DELETE FROM consentimientos');
        } catch (PDOException $excepcion) {
            $lanzoDelete = true;
            $this->assertSame('45000', (string) $excepcion->getCode());
            $this->assertStringContainsString('consentimientos es solo de insercion', $excepcion->getMessage());
        }
        $this->assertTrue($lanzoDelete, 'El DELETE debía fallar por el disparador');

        $this->assertSame(
            '127.0.0.1',
            $sitio->query('SELECT ip FROM consentimientos LIMIT 1')->fetchColumn(),
        );

        $lanzoDrop = false;
        try {
            $sitio->exec('DROP TRIGGER consentimientos_antes_update');
        } catch (PDOException $excepcion) {
            $lanzoDrop = true;
            $this->assertSame('42000', (string) $excepcion->getCode());
            $this->assertStringContainsString('TRIGGER', $excepcion->getMessage());
        }
        $this->assertTrue($lanzoDrop, 'El DROP TRIGGER debía fallar para el usuario del sitio');
    }
}
