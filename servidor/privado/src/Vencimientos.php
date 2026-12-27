<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use PDO;
use RuntimeException;
use Throwable;

/**
 * Decide qué solicitudes ya pasaron el plazo de la política de datos. La lista
 * y el borrado usan la misma función: evaluar().
 */
final class Vencimientos
{
    private const RECLAMOS = ['pqr', 'datos-personales'];

    private const PLAZO_MAXIMO = 20;

    private readonly Titular $titular;

    /**
     * @param mixed $plazos `plazos_anios` tal como está en config.php
     */
    public function __construct(
        private readonly PDO $pdo,
        Reloj $reloj,
        private readonly string $prefijo,
        private readonly mixed $plazos,
    ) {
        $this->titular = new Titular($pdo, $reloj);
    }

    /**
     * @return array{solicitudes: int, reclamos: int|null}
     */
    public function plazos(): array
    {
        $plazos = is_array($this->plazos) ? $this->plazos : [];
        $solicitudes = $plazos['solicitudes'] ?? null;
        if (!self::plazoValido($solicitudes)) {
            throw new InvalidArgumentException('plazos_anios.solicitudes');
        }
        $reclamos = $plazos['reclamos'] ?? null;
        if ($reclamos !== null && !self::plazoValido($reclamos)) {
            throw new InvalidArgumentException('plazos_anios.reclamos');
        }

        return ['solicitudes' => $solicitudes, 'reclamos' => $reclamos];
    }

    /**
     * Todas las solicitudes sin suprimir, por fecha de vencimiento y radicado.
     * La llave es el radicado en mayúsculas; las fechas son de Bogotá.
     *
     * @return array<string, array{
     *     radicado: string, persona: string, tipo: string, servicio: string, llego: string,
     *     ultimo: string, vence: string, plazo: int, vencida: bool,
     *     sinPlazo: bool, conservada: string|null, casos: list<int>
     * }>
     */
    public function evaluar(): array
    {
        $plazos = $this->plazos();
        $hoy = self::fechaBogota($this->titular->ahoraUtc());

        $filas = $this->pdo
            ->query('SELECT radicado, creada_utc, tipo, servicio, telefono, estado FROM solicitudes')
            ->fetchAll();
        $existentes = [];
        $personas = [];
        $ultimos = [];
        foreach ($filas as $fila) {
            $radicado = strtoupper($fila['radicado']);
            $existentes[$radicado] = true;
            if ($fila['estado'] === 'suprimida') {
                continue;
            }
            $persona = self::persona($radicado, $fila['telefono']);
            $personas[$radicado] = $persona;
            $ultimos[$persona] = max($ultimos[$persona] ?? '', $fila['creada_utc']);
        }

        $eventos = $this->pdo->query(
            "SELECT radicado, fecha_utc, detalle FROM eventos_titular WHERE tipo <> 'conservacion'",
        );
        foreach ($eventos as $evento) {
            foreach ($this->nombrados($evento) as $radicado) {
                if (isset($personas[$radicado])) {
                    $persona = $personas[$radicado];
                    $ultimos[$persona] = max($ultimos[$persona], $evento['fecha_utc']);
                }
            }
        }

        $conservadas = [];
        foreach ($this->pdo->query('SELECT radicado, hasta FROM conservar_solicitudes') as $fila) {
            if ($fila['hasta'] > $hoy) {
                $conservadas[strtoupper($fila['radicado'])] = $fila['hasta'];
            }
        }

        $casos = $this->casosPorPersona($existentes, $personas);

        $resultado = [];
        foreach ($filas as $fila) {
            $radicado = strtoupper($fila['radicado']);
            if (!isset($personas[$radicado])) {
                continue;
            }
            $persona = $personas[$radicado];
            $esReclamo = in_array($fila['tipo'], self::RECLAMOS, true);
            $plazo = $esReclamo ? $plazos['reclamos'] ?? $plazos['solicitudes'] : $plazos['solicitudes'];
            $ultimo = self::fechaBogota($ultimos[$persona]);
            // Un 29 de febrero pasa al 1 de marzo.
            $vence = (new DateTimeImmutable($ultimo))->modify("+{$plazo} years")->format('Y-m-d');
            $resultado[$radicado] = [
                'radicado' => $fila['radicado'],
                'persona' => $persona,
                'tipo' => $fila['tipo'],
                'servicio' => $fila['servicio'],
                'llego' => self::fechaBogota($fila['creada_utc']),
                'ultimo' => $ultimo,
                'vence' => $vence,
                'plazo' => $plazo,
                'vencida' => $hoy > $vence,
                'sinPlazo' => $esReclamo && $plazos['reclamos'] === null,
                'conservada' => $conservadas[$radicado] ?? null,
                'casos' => $casos[$persona] ?? [],
            ];
        }
        uasort(
            $resultado,
            static fn (array $a, array $b): int => [$a['vence'], $a['radicado']] <=> [$b['vence'], $b['radicado']],
        );

        return $resultado;
    }

    public function borrar(string $radicado, string $atendio, ?int $plazo, ?string $detalle): ResultadoTitular
    {
        $this->plazos();

        return $this->conBloqueo(
            $radicado,
            fn (): ResultadoTitular => $this->borrarBloqueada($radicado, $atendio, $plazo, $detalle),
        );
    }

    /**
     * No sale en la lista ni se borra antes de esa fecha. Solo se puede
     * alargar: puede haberla puesto conservarLasDemas(), y ya no se sabría por qué.
     */
    public function conservar(string $radicado, string $hasta, string $atendio, string $motivo): ResultadoTitular
    {
        $ahora = $this->titular->ahoraUtc();
        $hoy = self::fechaBogota($ahora);
        $maxima = (new DateTimeImmutable($hoy))->modify('+' . self::PLAZO_MAXIMO . ' years')->format('Y-m-d');
        if ($hasta <= $hoy || $hasta > $maxima) {
            return new ResultadoTitular(5, "No se cambió nada: la fecha va después de hoy ({$hoy}) y hasta {$maxima}.");
        }

        return $this->conBloqueo($radicado, function () use ($radicado, $hasta, $atendio, $motivo, $ahora) {
            // Nadie cambia la fecha entre leerla y escribirla: por la llave foránea, el
            // borrado de otra solicitud espera a que se suelte esta. Con FOR UPDATE, dos
            // `conservar` de solicitudes sin fecha anterior podrían bloquearse entre sí.
            $consulta = $this->pdo->prepare('SELECT hasta FROM conservar_solicitudes WHERE radicado = ?');
            $consulta->execute([$radicado]);
            $anterior = $consulta->fetchColumn();
            if ($anterior !== false && $anterior >= $hasta) {
                return new ResultadoTitular(5, "No se cambió nada: {$radicado} ya se conserva hasta {$anterior}.");
            }
            $this->anotarConservacion($radicado, $hasta);
            $this->titular->insertarEvento(
                'conservacion',
                $radicado,
                $ahora,
                'interno',
                $atendio,
                "Hasta {$hasta}: {$motivo}",
            );

            return new ResultadoTitular(0, "Solicitud {$radicado}: se conserva hasta {$hasta}.");
        });
    }

    /**
     * Primero se bloquea: lo que se lea después ya trae lo que otro comando
     * alcanzó a anotar sobre esta solicitud.
     *
     * @param callable(): ResultadoTitular $accion
     */
    private function conBloqueo(string $radicado, callable $accion): ResultadoTitular
    {
        $this->pdo->beginTransaction();
        try {
            $resultado = $this->titular->bloquear($radicado) ?? $accion();
            $this->pdo->commit();

            return $resultado;
        } catch (Throwable $excepcion) {
            if ($this->pdo->inTransaction()) {
                $this->pdo->rollBack();
            }
            throw $excepcion;
        }
    }

    public static function anios(int $plazo): string
    {
        return $plazo === 1 ? '1 año' : "{$plazo} años";
    }

    private function borrarBloqueada(
        string $radicado,
        string $atendio,
        ?int $plazo,
        ?string $detalle,
    ): ResultadoTitular {
        $solicitudes = $this->evaluar();
        $solicitud = $solicitudes[$radicado];
        $anios = self::anios($solicitud['plazo']);
        $rechazo = match (true) {
            $solicitud['sinPlazo'] => "{$radicado} es de tipo {$solicitud['tipo']} y no tiene plazo definido.",
            !$solicitud['vencida'] => "{$radicado} no ha vencido. Último contacto: {$solicitud['ultimo']}. "
                . "Plazo: {$anios}. Vence: {$solicitud['vence']}.",
            $solicitud['conservada'] !== null => "{$radicado} se conserva hasta {$solicitud['conservada']}.",
            $solicitud['casos'] !== [] => 'hay casos abiertos (' . implode(', ', $solicitud['casos']) . ').',
            $plazo !== null && $plazo !== $solicitud['plazo'] => "escribiste {$plazo} y config.php dice "
                . "{$solicitud['plazo']}. Compara los dos con la sección 8 de la política.",
            default => null,
        };
        if ($rechazo !== null) {
            return new ResultadoTitular(5, "No se borró nada: {$rechazo}");
        }
        if ($plazo === null) {
            return new ResultadoTitular(
                0,
                "Todavía no se borró nada. {$radicado}: último contacto {$solicitud['ultimo']}, "
                . "plazo {$anios}, venció {$solicitud['vence']}.\n"
                . 'Compara ese plazo con la sección 8 de la política. '
                . "Si es el mismo, repite el comando con --plazo {$solicitud['plazo']}.",
            );
        }

        $this->conservarLasDemas($solicitud['persona'], $solicitudes);
        $this->titular->borrarDatos(
            'vencimiento',
            $radicado,
            $this->titular->ahoraUtc(),
            'interno',
            $atendio,
            rtrim("Plazo de {$anios}: último contacto {$solicitud['ultimo']}. {$detalle}"),
        );

        return new ResultadoTitular(0, "Solicitud {$radicado} borrada por plazo ({$anios}).");
    }

    /**
     * Al borrar una, sus fechas dejan de contar para la persona. Las demás que
     * tienen un plazo más largo se conservan hasta el día en que ya habrán
     * vencido, para que no se puedan borrar antes. Una fecha mayor que ya
     * estuviera se respeta.
     *
     * @param array<string, array<string, mixed>> $solicitudes
     */
    private function conservarLasDemas(string $persona, array $solicitudes): void
    {
        foreach ($solicitudes as $solicitud) {
            if ($solicitud['persona'] === $persona && !$solicitud['vencida']) {
                $hasta = (new DateTimeImmutable($solicitud['vence']))->modify('+1 day')->format('Y-m-d');
                $this->anotarConservacion($solicitud['radicado'], $hasta);
            }
        }
    }

    private function anotarConservacion(string $radicado, string $hasta): void
    {
        $this->pdo->prepare(
            'INSERT INTO conservar_solicitudes (radicado, hasta) VALUES (?, ?) '
            . 'ON DUPLICATE KEY UPDATE hasta = GREATEST(hasta, ?)',
        )->execute([$radicado, $hasta, $hasta]);
    }

    /**
     * Los casos abiertos son los de la consulta de cada día de
     * docs/operacion.md: si cambia una, cambia la otra.
     *
     * @param array<string, true> $existentes
     * @param array<string, string> $personas
     * @return array<string, list<int>>
     */
    private function casosPorPersona(array $existentes, array $personas): array
    {
        $anotaciones = $this->pdo->query(
            "SELECT c.id AS caso, e.radicado, e.detalle
            FROM eventos_titular c
            JOIN eventos_titular u ON u.id = (
              SELECT MAX(x.id) FROM eventos_titular x
              WHERE x.id = c.id
                 OR SUBSTRING_INDEX(x.detalle, ':', 1) LIKE CONCAT('%, caso ', c.id)
            )
            JOIN eventos_titular e ON e.id = c.id
              OR SUBSTRING_INDEX(e.detalle, ':', 1) LIKE CONCAT('%, caso ', c.id)
            WHERE c.radicado IS NULL
              AND SUBSTRING_INDEX(IFNULL(c.detalle, ''), ':', 1) NOT REGEXP ', caso [0-9]+$'
              AND IFNULL(u.detalle, '') NOT LIKE 'Cerrado%'
            ORDER BY c.id",
        );
        $nombradosPorCaso = [];
        foreach ($anotaciones as $anotacion) {
            $nombradosPorCaso[$anotacion['caso']] = array_merge(
                $nombradosPorCaso[$anotacion['caso']] ?? [],
                $this->nombrados($anotacion),
            );
        }

        $casos = [];
        foreach ($nombradosPorCaso as $caso => $nombrados) {
            $conocidos = array_intersect_key(array_flip($nombrados), $existentes);
            // Si no se sabe de quién es el caso, puede ser de cualquiera.
            $tocadas = $conocidos === [] ? $personas : array_intersect_key($personas, $conocidos);
            foreach (array_unique($tocadas) as $persona) {
                $casos[$persona][] = $caso;
            }
        }

        return $casos;
    }

    /**
     * Los radicados de la columna y del detalle de un evento, en mayúsculas.
     *
     * @param array<string, mixed> $evento
     * @return list<string>
     */
    private function nombrados(array $evento): array
    {
        // El consecutivo se toma con todos sus dígitos: 0001 no es 00012.
        $leidos = preg_match_all(
            '/(?<![\p{L}\p{N}-])' . $this->prefijo . '-[0-9]{8}-[0-9]{4,}/iu',
            $evento['detalle'] ?? '',
            $partes,
        );
        if ($leidos === false) {
            // Sin leer el detalle no se sabe si hubo contacto: mejor no borrar.
            throw new RuntimeException('Detalle de evento no válido');
        }

        return array_map('strtoupper', [$evento['radicado'] ?? '', ...$partes[0]]);
    }

    /**
     * Sin teléfono no se sabe de quién es: cuenta solo esa solicitud.
     */
    private static function persona(string $radicado, ?string $telefono): string
    {
        return $telefono === null || $telefono === ''
            ? $radicado
            : 'tel:' . Titular::formasGuardadas($telefono)[0];
    }

    private static function plazoValido(mixed $valor): bool
    {
        return is_int($valor) && $valor >= 1 && $valor <= self::PLAZO_MAXIMO;
    }

    private static function fechaBogota(string $fechaUtc): string
    {
        return (new DateTimeImmutable($fechaUtc, new DateTimeZone('UTC')))
            ->setTimezone(new DateTimeZone('America/Bogota'))
            ->format('Y-m-d');
    }
}
