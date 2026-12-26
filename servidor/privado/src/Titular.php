<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeImmutable;
use DateTimeZone;
use PDO;
use RuntimeException;
use Throwable;

final class Titular
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly Reloj $reloj,
    ) {
    }

    public function suprimir(
        string $radicado,
        string $canal,
        string $atendio,
        ?string $detalle,
    ): ResultadoTitular {
        $ahora = $this->ahoraUtc();
        $this->pdo->beginTransaction();
        try {
            $consulta = $this->pdo->prepare(
                'SELECT estado FROM solicitudes WHERE radicado = ? FOR UPDATE',
            );
            $consulta->execute([$radicado]);
            $estado = $consulta->fetchColumn();
            if ($estado === false) {
                $this->pdo->rollBack();

                return new ResultadoTitular(3, "No existe la solicitud {$radicado}.");
            }
            if ($estado === 'suprimida') {
                $this->pdo->rollBack();

                return new ResultadoTitular(4, "La solicitud {$radicado} ya estaba suprimida.");
            }

            $actualizacion = $this->pdo->prepare(
                'UPDATE solicitudes '
                . 'SET nombre = NULL, telefono = NULL, mensaje = NULL, '
                . 'estado = ?, suprimida_utc = ? '
                . 'WHERE radicado = ?',
            );
            $actualizacion->execute(['suprimida', $ahora, $radicado]);
            $this->insertarEvento('supresion', $radicado, $ahora, $canal, $atendio, $detalle);
            $this->pdo->commit();

            return new ResultadoTitular(0, "Solicitud {$radicado} suprimida.");
        } catch (Throwable $excepcion) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $excepcion;
        }
    }

    public function registrarEvento(
        string $tipo,
        ?string $radicado,
        string $canal,
        string $atendio,
        ?string $detalle,
    ): ResultadoTitular {
        $ahora = $this->ahoraUtc();
        $this->pdo->beginTransaction();
        try {
            if ($radicado !== null) {
                $consulta = $this->pdo->prepare(
                    'SELECT estado FROM solicitudes WHERE radicado = ? FOR UPDATE',
                );
                $consulta->execute([$radicado]);
                $estado = $consulta->fetchColumn();
                if ($estado === false) {
                    $this->pdo->rollBack();

                    return new ResultadoTitular(3, "No existe la solicitud {$radicado}.");
                }
                if ($estado === 'suprimida') {
                    $this->pdo->rollBack();

                    return new ResultadoTitular(4, "La solicitud {$radicado} ya estaba suprimida.");
                }
            }
            $this->insertarEvento($tipo, $radicado, $ahora, $canal, $atendio, $detalle);
            $numero = $this->pdo->lastInsertId();
            $this->pdo->commit();

            // Solo un caso tiene número: la constancia de un radicado no abre ninguno.
            $caso = $radicado === null ? " con el número {$numero}" : '';

            return new ResultadoTitular(0, "Evento {$tipo} registrado{$caso}.");
        } catch (Throwable $excepcion) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $excepcion;
        }
    }

    /**
     * Encuentra un celular colombiano aunque se haya guardado de otra forma
     * (con +57 o sin él). Cualquier otro número se busca tal como está.
     *
     * @return list<array{radicado: string, fecha: string, tipo: string, servicio: string, estado: string}>
     */
    public function buscar(string $telefono): array
    {
        $formas = self::formasGuardadas($telefono);
        $consulta = $this->pdo->prepare(
            'SELECT radicado, creada_utc, tipo, servicio, estado '
            . 'FROM solicitudes WHERE telefono IN (' . implode(', ', array_fill(0, count($formas), '?')) . ') '
            . 'ORDER BY creada_utc DESC, id DESC',
        );
        $consulta->execute($formas);
        $resultado = [];
        foreach ($consulta->fetchAll() as $fila) {
            $fecha = DateTimeImmutable::createFromFormat(
                'Y-m-d H:i:s',
                (string) $fila['creada_utc'],
                new DateTimeZone('UTC'),
            );
            if ($fecha === false) {
                throw new RuntimeException('Fecha de solicitud no válida');
            }
            $resultado[] = [
                'radicado' => (string) $fila['radicado'],
                'fecha' => $fecha
                    ->setTimezone(new DateTimeZone('America/Bogota'))
                    ->format('Y-m-d H:i'),
                'tipo' => (string) $fila['tipo'],
                'servicio' => (string) $fila['servicio'],
                'estado' => (string) $fila['estado'],
            ];
        }

        return $resultado;
    }

    /**
     * No compara los últimos dígitos: un número de otro país puede terminar
     * igual, y se mostrarían los datos de otra persona.
     *
     * @return list<string>
     */
    private static function formasGuardadas(string $telefono): array
    {
        if (preg_match('/^(?:(?:\+|00)?57)?(3[0-9]{9})$/D', $telefono, $partes) !== 1) {
            return [$telefono];
        }
        $celular = $partes[1];

        return [$celular, '57' . $celular, '+57' . $celular, '0057' . $celular];
    }

    private function insertarEvento(
        string $tipo,
        ?string $radicado,
        string $fechaUtc,
        string $canal,
        string $atendio,
        ?string $detalle,
    ): void {
        $insercion = $this->pdo->prepare(
            'INSERT INTO eventos_titular '
            . '(radicado, tipo, fecha_utc, canal, atendido_por, detalle) '
            . 'VALUES (?, ?, ?, ?, ?, ?)',
        );
        $insercion->execute([$radicado, $tipo, $fechaUtc, $canal, $atendio, $detalle]);
    }

    private function ahoraUtc(): string
    {
        return $this->reloj->ahora()
            ->setTimezone(new DateTimeZone('UTC'))
            ->format('Y-m-d H:i:s');
    }
}
