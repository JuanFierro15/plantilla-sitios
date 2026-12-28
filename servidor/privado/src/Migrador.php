<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use PDO;
use PDOException;
use RuntimeException;
use Throwable;

final class Migrador
{
    private const YA_EXISTE_EL_DISPARADOR = 1359;

    public function __construct(
        private readonly PDO $pdo,
        private readonly string $directorio,
    ) {
    }

    /**
     * @return list<string> nombres de las migraciones aplicadas en esta corrida
     */
    public function aplicar(): array
    {
        $this->pdo->exec(
            'CREATE TABLE IF NOT EXISTS migraciones ('
            . 'nombre VARCHAR(100) NOT NULL PRIMARY KEY, '
            . 'aplicada_utc DATETIME NOT NULL'
            . ') ENGINE=InnoDB DEFAULT CHARSET=utf8mb4',
        );

        $aplicadas = $this->pdo->query('SELECT nombre FROM migraciones')->fetchAll(PDO::FETCH_COLUMN);
        $archivos = glob(rtrim($this->directorio, '/\\') . '/*.sql');
        if ($archivos === false) {
            $archivos = [];
        }
        sort($archivos, SORT_STRING);

        $nuevas = [];
        foreach ($archivos as $archivo) {
            $nombre = basename($archivo);
            if (in_array($nombre, $aplicadas, true)) {
                continue;
            }
            $sql = file_get_contents($archivo);
            if ($sql === false) {
                throw new RuntimeException("No se pudo leer la migración {$nombre}");
            }
            try {
                foreach ($this->separarSentencias($sql) as $sentencia) {
                    $this->ejecutar($sentencia);
                }
                $insercion = $this->pdo->prepare(
                    'INSERT INTO migraciones (nombre, aplicada_utc) VALUES (?, ?)',
                );
                $insercion->execute([$nombre, gmdate('Y-m-d H:i:s')]);
            } catch (Throwable $excepcion) {
                throw new RuntimeException(
                    "Fallo la migración {$nombre}: " . $excepcion->getMessage(),
                    0,
                    $excepcion,
                );
            }
            $nuevas[] = $nombre;
        }

        return $nuevas;
    }

    /**
     * Un disparador que ya existe se queda como está: así una migración repetida o
     * cortada nunca lo quita. Ese error solo lo da CREATE TRIGGER.
     */
    private function ejecutar(string $sentencia): void
    {
        try {
            $this->pdo->exec($sentencia);
        } catch (PDOException $excepcion) {
            if (($excepcion->errorInfo[1] ?? null) !== self::YA_EXISTE_EL_DISPARADOR) {
                throw $excepcion;
            }
        }
    }

    /**
     * @return list<string>
     */
    private function separarSentencias(string $sql): array
    {
        $lineas = preg_split('/\r\n|\r|\n/', $sql);
        if ($lineas === false) {
            $lineas = [];
        }
        $sentencias = [];
        $actual = '';
        foreach ($lineas as $linea) {
            $recortada = trim($linea);
            if ($recortada === '' || str_starts_with($recortada, '--')) {
                continue;
            }
            $actual .= $linea . "\n";
            if (str_ends_with(rtrim($linea), ';')) {
                $sentencia = trim($actual);
                $sentencia = trim(substr($sentencia, 0, -1));
                if ($sentencia !== '') {
                    $sentencias[] = $sentencia;
                }
                $actual = '';
            }
        }
        $restante = trim($actual);
        if ($restante !== '') {
            $sentencias[] = $restante;
        }

        return $sentencias;
    }
}
