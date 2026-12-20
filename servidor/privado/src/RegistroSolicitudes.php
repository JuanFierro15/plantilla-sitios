<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeImmutable;
use InvalidArgumentException;
use PDO;

final class RegistroSolicitudes
{
    public function __construct(
        private readonly PDO $pdo,
        private readonly string $prefijo,
    ) {
        if (!PrefijoRadicado::esValido($prefijo)) {
            throw new InvalidArgumentException('prefijo_radicado');
        }
    }

    public function siguienteRadicado(DateTimeImmutable $fechaBogota): string
    {
        $fecha = $fechaBogota->format('Y-m-d');
        $insercion = $this->pdo->prepare(
            'INSERT INTO consecutivos (fecha, ultimo) '
            . 'VALUES (?, LAST_INSERT_ID(1)) '
            . 'ON DUPLICATE KEY UPDATE ultimo = LAST_INSERT_ID(ultimo + 1)',
        );
        $insercion->execute([$fecha]);

        $consulta = $this->pdo->prepare('SELECT LAST_INSERT_ID()');
        $consulta->execute();
        $ultimo = (int) $consulta->fetchColumn();

        return sprintf('%s-%s-%04d', $this->prefijo, $fechaBogota->format('Ymd'), $ultimo);
    }

    /**
     * @param array<string, mixed> $solicitud
     */
    public function guardarSolicitud(array $solicitud): void
    {
        $insercion = $this->pdo->prepare(
            'INSERT INTO solicitudes '
            . '(radicado, creada_utc, tipo, servicio, nombre, telefono, mensaje, estado) '
            . 'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        );
        $insercion->execute([
            $solicitud['radicado'],
            $solicitud['creada_utc'],
            $solicitud['tipo'],
            $solicitud['servicio'],
            $solicitud['nombre'],
            $solicitud['telefono'],
            $solicitud['mensaje'],
            'nueva',
        ]);
    }

    /**
     * @param array<string, mixed> $consentimiento
     */
    public function guardarConsentimiento(array $consentimiento): void
    {
        $insercion = $this->pdo->prepare(
            'INSERT INTO consentimientos ('
            . 'radicado, creado_utc, ip, user_agent, pagina_url, '
            . 'terminos_version, terminos_huella, terminos_texto, '
            . 'datos_version, datos_huella, datos_texto, '
            . 'obligatorias_marcadas, publicidad, publicidad_texto, metodo'
            . ') VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        );
        $insercion->execute([
            $consentimiento['radicado'],
            $consentimiento['creado_utc'],
            $consentimiento['ip'],
            $consentimiento['user_agent'],
            $consentimiento['pagina_url'],
            $consentimiento['terminos_version'],
            $consentimiento['terminos_huella'],
            $consentimiento['terminos_texto'],
            $consentimiento['datos_version'],
            $consentimiento['datos_huella'],
            $consentimiento['datos_texto'],
            $consentimiento['obligatorias_marcadas'],
            $consentimiento['publicidad'],
            $consentimiento['publicidad_texto'],
            $consentimiento['metodo'],
        ]);
    }
}
