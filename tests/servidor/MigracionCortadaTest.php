<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PDOException;
use Pharos\Formulario\Migrador;
use PHPUnit\Framework\TestCase;

final class MigracionCortadaTest extends TestCase
{
    private const MIGRACION = '002_disparadores_consentimientos.sql';

    protected function setUp(): void
    {
        Soporte::limpiarBase();
        // La 005 lo quita: aquí se prueba la 002, que lo pone.
        $this->ponerCandadoTotal();
    }

    private function ponerCandadoTotal(): void
    {
        $admin = Soporte::pdoAdmin();
        $admin->exec('DROP TRIGGER IF EXISTS consentimientos_antes_delete');
        $admin->exec(
            'CREATE TRIGGER consentimientos_antes_delete BEFORE DELETE ON consentimientos FOR EACH ROW '
            . "SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consentimientos es solo de insercion'",
        );
    }

    protected function tearDown(): void
    {
        // Aunque la prueba falle a mitad, las demás necesitan los disparadores.
        // Se borran antes para no depender de que la migración sepa reintentarse.
        $admin = Soporte::pdoAdmin();
        $admin->exec('DROP TRIGGER IF EXISTS consentimientos_antes_update');
        $admin->exec('DROP TRIGGER IF EXISTS consentimientos_antes_delete');
        $this->quitarAnotacion();
        (new Migrador($admin, '/home/sitio/migraciones'))->aplicar();
        // La 002 vuelve a poner el candado que ya había quitado la 005.
        $admin->exec('DROP TRIGGER IF EXISTS consentimientos_antes_delete');
    }

    private function quitarAnotacion(): void
    {
        Soporte::pdoAdmin()
            ->prepare('DELETE FROM migraciones WHERE nombre = ?')
            ->execute([self::MIGRACION]);
    }

    public function testCorteTrasElPrimerDisparadorSeCompletaAlReintentar(): void
    {
        Soporte::pdoAdmin()->exec('DROP TRIGGER consentimientos_antes_delete');
        $this->quitarAnotacion();

        $this->afirmarQueElReintentoLaCompleta();
    }

    public function testCorteTrasElSegundoDisparadorSeCompletaAlReintentar(): void
    {
        // Los dos disparadores existen; solo falta la anotación.
        $this->quitarAnotacion();

        $this->afirmarQueElReintentoLaCompleta();
    }

    private function afirmarQueElReintentoLaCompleta(): void
    {
        $admin = Soporte::pdoAdmin();
        $migrador = new Migrador($admin, '/home/sitio/migraciones');
        $this->assertSame([self::MIGRACION], $migrador->aplicar());
        $this->assertSame([], $migrador->aplicar());

        $disparadores = array_column($admin->query('SHOW TRIGGERS')->fetchAll(), 'Trigger');
        sort($disparadores);
        $this->assertSame([
            'consentimientos_antes_delete',
            'consentimientos_antes_update',
            'consentimientos_borrar_vencidos',
            'solicitudes_fecha_supresion',
        ], $disparadores);
        $consulta = $admin->prepare('SELECT COUNT(*) FROM migraciones WHERE nombre = ?');
        $consulta->execute([self::MIGRACION]);
        $this->assertSame(1, (int) $consulta->fetchColumn());

        $respuesta = Soporte::peticion('POST', Soporte::payload());
        $this->assertSame(201, $respuesta['status'], $respuesta['cuerpo']);
        foreach (["UPDATE consentimientos SET ip = '10.0.0.1'", 'DELETE FROM consentimientos'] as $sentencia) {
            $error = null;
            try {
                Soporte::pdoSitio()->exec($sentencia);
            } catch (PDOException $excepcion) {
                $error = $excepcion;
            }
            $this->assertInstanceOf(PDOException::class, $error, $sentencia);
            $this->assertSame('45000', (string) $error->getCode(), $sentencia);
            $this->assertStringContainsString('consentimientos es solo de insercion', $error->getMessage());
        }
        $this->assertSame(1, Soporte::contar('consentimientos'));
    }
}
