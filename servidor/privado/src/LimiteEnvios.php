<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeImmutable;
use DateTimeZone;
use PDO;

final class LimiteEnvios
{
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

        $limite = $ahora->modify('-24 hours')->format('Y-m-d H:i:s');
        $limpieza = $this->pdo->prepare(
            'DELETE FROM limite_envios WHERE creado_utc < ?',
        );
        $limpieza->execute([$limite]);
    }
}
