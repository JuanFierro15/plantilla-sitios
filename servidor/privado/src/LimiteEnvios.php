<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeImmutable;
use DateTimeZone;
use PDO;
use PDOException;
use RuntimeException;
use Throwable;

final class LimiteEnvios
{
    private const SEGUNDOS_ESPERA_CANDADO = 5;

    private const MAXIMO_POR_LIMPIEZA = 100;

    public function __construct(
        private readonly PDO $pdo,
        private readonly string $salIp,
        private readonly int $limitePorHora,
    ) {
    }

    public function huella(string $ip): string
    {
        return hash('sha256', $ip . $this->salIp);
    }

    /**
     * Pone en fila los envíos de una misma IP: sin esto, varios a la vez leen la
     * misma cuenta y pasan todos.
     */
    public function bloquear(string $huella): void
    {
        $consulta = $this->pdo->prepare('SELECT GET_LOCK(?, ?)');
        $consulta->execute([$this->nombreCandado($huella), self::SEGUNDOS_ESPERA_CANDADO]);
        // 0 si venció la espera, NULL si hubo un error.
        if ((int) $consulta->fetchColumn() !== 1) {
            throw new RuntimeException('No se obtuvo el candado del limite de envios');
        }
    }

    public function liberar(string $huella): void
    {
        try {
            $consulta = $this->pdo->prepare('SELECT RELEASE_LOCK(?)');
            $consulta->execute([$this->nombreCandado($huella)]);
        } catch (PDOException) {
            // MySQL lo suelta al cerrar la conexión.
            error_log('solicitud: no se pudo soltar el candado del limite');
        }
    }

    /**
     * @return array{permitido: bool, espera: int}
     */
    public function estado(string $huella, DateTimeImmutable $ahora): array
    {
        $umbral = $ahora->modify('-3600 seconds')->format('Y-m-d H:i:s');
        $consulta = $this->pdo->prepare(
            'SELECT creado_utc FROM limite_envios '
            . 'WHERE ip_huella = ? AND creado_utc > ? '
            . 'ORDER BY creado_utc ASC, id ASC',
        );
        $consulta->execute([$huella, $umbral]);
        $filas = $consulta->fetchAll(PDO::FETCH_COLUMN);

        $cuenta = count($filas);
        if ($cuenta < $this->limitePorHora) {
            return ['permitido' => true, 'espera' => 0];
        }

        $indice = $cuenta - $this->limitePorHora;
        $fila = $filas[$indice] ?? $filas[$cuenta - 1];
        $vence = DateTimeImmutable::createFromFormat(
            'Y-m-d H:i:s',
            (string) $fila,
            new DateTimeZone('UTC'),
        );
        $epochVence = $vence instanceof DateTimeImmutable ? $vence->getTimestamp() : $ahora->getTimestamp();
        $espera = $epochVence + 3600 - $ahora->getTimestamp();
        if ($espera < 1) {
            $espera = 1;
        }

        return ['permitido' => false, 'espera' => $espera];
    }

    public function anotar(string $huella, DateTimeImmutable $ahora): void
    {
        $insercion = $this->pdo->prepare(
            'INSERT INTO limite_envios (ip_huella, creado_utc) VALUES (?, ?)',
        );
        $insercion->execute([$huella, $ahora->format('Y-m-d H:i:s')]);
    }

    /**
     * Borra lo anotado hace más de 24 horas. Se llama fuera de la transacción del
     * envío. Si falla no lanza: lo que quede lo borra el siguiente envío.
     */
    public function limpiar(DateTimeImmutable $ahora): void
    {
        try {
            $consulta = $this->pdo->prepare(
                'SELECT id FROM limite_envios WHERE creado_utc < ? '
                . 'ORDER BY id LIMIT ' . self::MAXIMO_POR_LIMPIEZA,
            );
            $consulta->execute([$ahora->modify('-24 hours')->format('Y-m-d H:i:s')]);
            $vencidas = $consulta->fetchAll(PDO::FETCH_COLUMN);
            if ($vencidas === []) {
                return;
            }

            $this->pdo->beginTransaction();
            // Una por una y por su clave: con IN o un rango, MySQL puede recorrer
            // toda la tabla y esperar las filas sin confirmar de otros envíos.
            $borrado = $this->pdo->prepare('DELETE FROM limite_envios WHERE id = ?');
            foreach ($vencidas as $id) {
                $borrado->execute([$id]);
            }
            $this->pdo->commit();
        } catch (Throwable) {
            try {
                $this->pdo->rollBack();
            } catch (PDOException) {
                // No había transacción, o la conexión se cayó y MySQL ya la deshizo.
            }
            error_log('solicitud: no se pudo limpiar el limite');
        }
    }

    private function nombreCandado(string $huella): string
    {
        // Los nombres de GET_LOCK son comunes a todo el servidor de MySQL: la
        // huella con sal no deja ver ni calcular de qué IP es cada candado.
        return 'limite_envios_' . substr($huella, 0, 40);
    }
}
