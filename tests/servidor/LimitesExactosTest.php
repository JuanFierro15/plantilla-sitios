<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PDO;
use PHPUnit\Framework\TestCase;

final class LimitesExactosTest extends TestCase
{
    protected function setUp(): void
    {
        Soporte::limpiarBase();
    }

    public function testTelefonoDelFormularioDe7YDe15CifrasSeGuardaNormalizado(): void
    {
        foreach (['123-45 67', '+(123) 456.789-012 345'] as $telefono) {
            $payload = Soporte::payload();
            $payload['telefono'] = $telefono;
            $respuesta = Soporte::peticion('POST', $payload);
            $this->assertSame(201, $respuesta['status'], $respuesta['cuerpo']);
        }
        $this->assertSame(
            ['1234567', '+123456789012345'],
            Soporte::pdoAdmin()
                ->query('SELECT telefono FROM solicitudes ORDER BY id')
                ->fetchAll(PDO::FETCH_COLUMN),
        );
    }

    public function testBuscarAceptaTelefonosDe7YDe15Cifras(): void
    {
        foreach (['1234567', '123456789012345'] as $telefono) {
            $resultado = Soporte::ejecutarTitular(['buscar', $telefono]);
            $this->assertSame(0, $resultado['codigo'], $resultado['error']);
            $this->assertSame("Sin solicitudes para ese teléfono.\n", $resultado['salida']);
        }
    }

    public function testBuscarRechazaTelefonosDe6YDe16Cifras(): void
    {
        foreach (['123456', '1234567890123456'] as $telefono) {
            $resultado = Soporte::ejecutarTitular(['buscar', $telefono]);
            $this->assertSame(2, $resultado['codigo'], $telefono);
            $this->assertSame('', $resultado['salida'], $telefono);
            $this->assertStringStartsWith("Error: El teléfono no es válido.\n", $resultado['error'], $telefono);
        }
    }

    public function testAtendioDeUnCaracterSeAcepta(): void
    {
        $resultado = Soporte::ejecutarTitular([
            'evento',
            'consulta',
            '--canal',
            'whatsapp',
            '--atendio',
            'J',
        ]);
        $this->assertSame(0, $resultado['codigo'], $resultado['error']);
        $this->assertSame("Evento consulta registrado con el número " . Soporte::ultimoEvento() . ".\n", $resultado['salida']);
        $this->assertSame(
            'J',
            Soporte::pdoAdmin()->query('SELECT atendido_por FROM eventos_titular')->fetchColumn(),
        );
    }
}
