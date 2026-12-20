<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use PDO;

final class Conexion
{
    /**
     * @param array<string, mixed> $configuracion
     */
    public static function crear(array $configuracion): PDO
    {
        $dsn = sprintf(
            'mysql:host=%s;port=%d;dbname=%s;charset=%s',
            (string) $configuracion['host'],
            (int) $configuracion['puerto'],
            (string) $configuracion['nombre'],
            (string) ($configuracion['charset'] ?? 'utf8mb4'),
        );

        return new PDO(
            $dsn,
            (string) $configuracion['usuario'],
            (string) $configuracion['contrasena'],
            [
                PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_EMULATE_PREPARES => false,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            ],
        );
    }
}
