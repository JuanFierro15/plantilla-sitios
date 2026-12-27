<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeImmutable;
use DateTimeZone;
use InvalidArgumentException;
use PDO;
use PDOException;
use RuntimeException;
use Throwable;

/**
 * Decide qué solicitudes ya pasaron el plazo de la política de datos, y qué
 * pruebas de autorización pasaron el suyo. La lista y el borrado usan la misma
 * función: evaluar() y evaluarPruebas().
 */
final class Vencimientos
{
    public const FALTA_MIGRAR = 'titular: falta correr migrar.php.';

    private const RECLAMOS = ['pqr', 'datos-personales'];

    private const PLAZO_MAXIMO = 20;

    /** Marca en el evento la fecha que puso conservarLasDemas(). */
    private const POR_OTRA = ', por otra borrada';

    /** Los años que exige el disparador de la migración 004. */
    private const PLAZO_MINIMO_PRUEBA = 3;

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
     * Años que se guarda la prueba después de borrar los datos; null sin definir.
     */
    public function plazoPrueba(): ?int
    {
        $prueba = is_array($this->plazos) ? $this->plazos['prueba'] ?? null : null;
        if ($prueba !== null && !self::plazoValido($prueba, self::PLAZO_MINIMO_PRUEBA)) {
            throw new InvalidArgumentException('plazos_anios.prueba');
        }

        return $prueba;
    }

    /**
     * Todas las solicitudes sin suprimir, por fecha de vencimiento y radicado.
     * La llave es el radicado en mayúsculas; las fechas son de Bogotá.
     *
     * @return array<string, array{
     *     radicado: string, persona: string, tipo: string, servicio: string, llego: string,
     *     ultimo: string, vence: string, plazo: int, vencida: bool,
     *     sinPlazo: bool, conservada: string|null, casos: list<int>, reclamosSinPlazo: list<string>
     * }>
     */
    public function evaluar(): array
    {
        $plazos = $this->plazos();
        $hoy = self::fechaBogota($this->titular->ahoraUtc());

        $filas = $this->pdo
            ->query('SELECT radicado, creada_utc, tipo, servicio, telefono, estado FROM solicitudes ORDER BY id')
            ->fetchAll();
        $existentes = [];
        $personas = [];
        $ultimos = [];
        $reclamosSinPlazo = [];
        foreach ($filas as $fila) {
            $radicado = strtoupper($fila['radicado']);
            $existentes[$radicado] = true;
            if ($fila['estado'] === 'suprimida') {
                continue;
            }
            $persona = self::persona($radicado, $fila['telefono']);
            $personas[$radicado] = $persona;
            $ultimos[$persona] = max($ultimos[$persona] ?? '', $fila['creada_utc']);
            if ($plazos['reclamos'] === null && in_array($fila['tipo'], self::RECLAMOS, true)) {
                $reclamosSinPlazo[$persona][] = $fila['radicado'];
            }
        }

        $eventos = $this->pdo->query(
            "SELECT radicado, fecha_utc, detalle FROM eventos_titular WHERE tipo NOT IN ('conservacion', 'vencimiento')",
        );
        foreach ($eventos as $evento) {
            foreach ($this->nombrados($evento) as $radicado) {
                if (isset($personas[$radicado])) {
                    $persona = $personas[$radicado];
                    $ultimos[$persona] = max($ultimos[$persona], $evento['fecha_utc']);
                }
            }
        }

        $conservadas = $this->conservadas('conservar_solicitudes', $hoy);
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
            $vence = self::vence($ultimo, $plazo);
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
                'reclamosSinPlazo' => $reclamosSinPlazo[$persona] ?? [],
            ];
        }
        uasort($resultado, self::porVencimiento(...));

        return $resultado;
    }

    /**
     * Todas las solicitudes suprimidas, por fecha de vencimiento de la prueba y
     * radicado. La llave es el radicado en mayúsculas; las fechas son de Bogotá.
     *
     * @param int $plazo el de plazoPrueba()
     * @return array<string, array{
     *     radicado: string, tienePrueba: bool, borrados: string|null, vence: string|null,
     *     vencida: bool, permitida: bool, conservada: string|null, casos: list<int>
     * }>
     */
    public function evaluarPruebas(int $plazo): array
    {
        $hoy = self::fechaBogota($this->titular->ahoraUtc());

        // `permitida` es la condición del disparador consentimientos_borrar_vencidos
        // (migración 004), con el reloj de la base: si cambia una, cambia la otra.
        $filas = $this->pdo->query(
            'SELECT s.radicado, s.estado, s.suprimida_utc, '
            . 'EXISTS (SELECT 1 FROM consentimientos c WHERE c.radicado = s.radicado) AS tiene_prueba, '
            . 's.suprimida_utc <= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 3 YEAR) AS permitida '
            . 'FROM solicitudes s',
        )->fetchAll();
        $existentes = [];
        $suprimidas = [];
        foreach ($filas as $fila) {
            $radicado = strtoupper($fila['radicado']);
            $existentes[$radicado] = true;
            if ($fila['estado'] === 'suprimida') {
                $suprimidas[$radicado] = $radicado;
            }
        }

        $conservadas = $this->conservadas('conservar_pruebas', $hoy);
        // Sin teléfono, cada suprimida cuenta como una persona distinta.
        $casos = $this->casosPorPersona($existentes, $suprimidas);

        $resultado = [];
        foreach ($filas as $fila) {
            $radicado = strtoupper($fila['radicado']);
            if (!isset($suprimidas[$radicado])) {
                continue;
            }
            $borrados = $fila['suprimida_utc'] === null ? null : self::fechaBogota($fila['suprimida_utc']);
            $vence = $borrados === null ? null : self::vence($borrados, $plazo);
            $resultado[$radicado] = [
                'radicado' => $fila['radicado'],
                'tienePrueba' => (bool) $fila['tiene_prueba'],
                'borrados' => $borrados,
                'vence' => $vence,
                'vencida' => $vence !== null && $hoy > $vence,
                'permitida' => (bool) $fila['permitida'],
                'conservada' => $conservadas[$radicado] ?? null,
                'casos' => $casos[$radicado] ?? [],
            ];
        }
        uasort($resultado, self::porVencimiento(...));

        return $resultado;
    }

    public function borrar(string $radicado, string $atendio, ?int $plazo, ?string $detalle): ResultadoTitular
    {
        $this->plazos();

        return $this->conBloqueo(
            $radicado,
            fn (string $estado): ResultadoTitular => $estado === 'suprimida'
                ? Titular::yaSuprimida($radicado)
                : $this->borrarBloqueada($radicado, $atendio, $plazo, $detalle),
        );
    }

    public function borrarPrueba(string $radicado, string $atendio, ?int $plazo, ?string $detalle): ResultadoTitular
    {
        $prueba = $this->plazoPrueba() ?? throw new InvalidArgumentException('plazos_anios.prueba');

        return $this->conBloqueo(
            $radicado,
            fn (string $estado): ResultadoTitular => $estado === 'suprimida'
                ? $this->borrarPruebaBloqueada($radicado, $atendio, $prueba, $plazo, $detalle)
                : new ResultadoTitular(5, "No se borró nada: los datos de {$radicado} no se han borrado."),
        );
    }

    /**
     * No sale en la lista ni se borra antes de esa fecha. Solo se puede alargar,
     * salvo que se corrija una mal escrita: $mala es la guardada, y la nueva no
     * puede quedar antes de otra que siga valiendo.
     * Si ya está suprimida, lo que se conserva es la prueba de la autorización.
     */
    public function conservar(
        string $radicado,
        string $hasta,
        string $atendio,
        string $motivo,
        ?int $aniosConfirmados = null,
        ?string $mala = null,
    ): ResultadoTitular {
        $ahora = $this->titular->ahoraUtc();
        $hoy = self::fechaBogota($ahora);
        $maxima = (new DateTimeImmutable($hoy))->modify('+' . self::PLAZO_MAXIMO . ' years')->format('Y-m-d');
        if ($hasta <= $hoy || $hasta > $maxima) {
            return new ResultadoTitular(5, "No se cambió nada: la fecha va después de hoy ({$hoy}) y hasta {$maxima}.");
        }

        if ($mala !== null && $hasta >= $mala) {
            return new ResultadoTitular(5, 'No se cambió nada: para alargar la fecha no hace falta --corrige.');
        }

        return $this->conBloqueo($radicado, function (string $estado) use ($radicado, $hasta, $atendio, $motivo, $ahora, $hoy, $aniosConfirmados, $mala) {
            $suprimida = $estado === 'suprimida';
            $tabla = $suprimida ? 'conservar_pruebas' : 'conservar_solicitudes';
            // Primero la tabla: si falta, se dice eso aunque tampoco haya prueba.
            // Nadie cambia la fecha entre leerla y escribirla: por la llave foránea, el
            // borrado de otra solicitud espera a que se suelte esta. Con FOR UPDATE, dos
            // `conservar` de solicitudes sin fecha anterior podrían bloquearse entre sí.
            // En `conservar_pruebas` solo escribe este comando, con la solicitud bloqueada.
            $anterior = $this->valor("SELECT hasta FROM {$tabla} WHERE radicado = ?", $radicado);
            if ($suprimida && $this->valor('SELECT 1 FROM consentimientos WHERE radicado = ? LIMIT 1', $radicado) === false) {
                return new ResultadoTitular(4, "{$radicado} ya está suprimida y no tiene prueba que conservar.");
            }
            $cual = $suprimida ? "la prueba de {$radicado}" : $radicado;
            $rechazo = match (true) {
                $mala !== null => $this->rechazoDeCorreccion($radicado, $cual, $suprimida, $anterior, $hasta, $mala),
                $anterior !== false && $anterior >= $hasta => "{$cual} ya se conserva hasta {$anterior}.",
                default => null,
            } ?? $this->faltaConfirmar($hasta, $hoy, $suprimida, $aniosConfirmados);
            if ($rechazo !== null) {
                return new ResultadoTitular(5, "No se cambió nada: {$rechazo}");
            }
            if ($mala === null) {
                $this->anotarConservacion($radicado, $hasta, $tabla);
            } else {
                $this->pdo->prepare("UPDATE {$tabla} SET hasta = ? WHERE radicado = ?")->execute([$hasta, $radicado]);
            }
            // fechaQueSigueValiendo() lee lo que va antes de los dos puntos.
            $this->titular->insertarEvento(
                'conservacion',
                $radicado,
                $ahora,
                'interno',
                $atendio,
                ($suprimida ? 'Prueba, hasta' : 'Hasta') . " {$hasta}"
                    . ($mala === null ? '' : " en vez de {$mala}") . ": {$motivo}",
            );

            return new ResultadoTitular(0, $suprimida
                ? "{$radicado} ya está suprimida: sus datos no se recuperan. "
                    . "Se conserva la prueba de la autorización hasta {$hasta}."
                : "Solicitud {$radicado}: se conserva hasta {$hasta}.");
        });
    }

    private function rechazoDeCorreccion(
        string $radicado,
        string $cual,
        bool $suprimida,
        string|false $guardada,
        string $hasta,
        string $mala,
    ): ?string {
        if ($guardada !== $mala) {
            $deLosDatos = $suprimida
                && $this->valor('SELECT hasta FROM conservar_solicitudes WHERE radicado = ?', $radicado) === $mala;

            return match (true) {
                $deLosDatos => "los datos de {$radicado} ya se borraron, y esa fecha ya no los conserva.",
                $guardada === false => "{$cual} no tiene una fecha para conservarse.",
                default => "la fecha guardada de {$cual} es {$guardada}, no {$mala}.",
            };
        }
        [$otra, $motivo] = $this->fechaQueSigueValiendo($radicado, $suprimida, $mala);

        return $otra > $hasta ? "{$cual} debe conservarse hasta {$otra}, por otro evento: {$motivo}" : null;
    }

    /**
     * La más lejana de las que se anotaron, sin contar $mala, con su motivo. Una
     * corrección anula las iguales a la que corrige escritas antes, pero no las de
     * conservarLasDemas(): esas no las escribió nadie.
     *
     * @return array{string, string} vacías si no hay ninguna
     */
    private function fechaQueSigueValiendo(string $radicado, bool $prueba, string $mala): array
    {
        $eventos = $this->pdo->prepare(
            "SELECT detalle FROM eventos_titular WHERE radicado = ? AND tipo = 'conservacion' ORDER BY id",
        );
        $eventos->execute([$radicado]);
        // Sin la opción `m`: un motivo con varias líneas no se lee como otra fecha.
        $formato = '/^' . ($prueba ? 'Prueba, hasta' : 'Hasta')
            . ' (\d{4}-\d{2}-\d{2})(?:(' . self::POR_OTRA . ')| en vez de (\d{4}-\d{2}-\d{2}))?: (.*)$/Ds';
        $escritas = [];
        $porOtra = [];
        foreach ($eventos->fetchAll(PDO::FETCH_COLUMN) as $detalle) {
            if (preg_match($formato, (string) $detalle, $partes) !== 1) {
                continue;
            }
            [, $fecha, $esPorOtra, $corregida, $motivo] = $partes;
            unset($escritas[$corregida]);
            if ($esPorOtra === '') {
                $escritas[$fecha] ??= $motivo;
            } else {
                $porOtra[$fecha] = $motivo;
            }
        }
        unset($escritas[$mala]);
        $valen = $porOtra + $escritas;
        if ($valen === []) {
            return ['', ''];
        }
        $ultima = max(array_keys($valen));

        return [$ultima, $valen[$ultima]];
    }

    /**
     * Una fecha a más de un año del plazo más largo puede ser un error al escribirla.
     * Un plazo que falta o no es válido cuenta como 0: conservar no los necesita.
     */
    private function faltaConfirmar(string $hasta, string $hoy, bool $suprimida, ?int $confirmados): ?string
    {
        $plazos = is_array($this->plazos) ? $this->plazos : [];
        $mayor = 0;
        foreach ($suprimida ? ['prueba' => self::PLAZO_MINIMO_PRUEBA] : ['solicitudes' => 1, 'reclamos' => 1] as $clave => $minimo) {
            $plazo = $plazos[$clave] ?? null;
            $mayor = self::plazoValido($plazo, $minimo) ? max($mayor, $plazo) : $mayor;
        }
        $desde = new DateTimeImmutable($hoy);
        $anios = $desde->diff(new DateTimeImmutable($hasta))->y;
        if ($hasta <= $desde->modify('+' . ($mayor + 1) . ' years')->format('Y-m-d') || $confirmados === $anios) {
            return null;
        }

        return "{$hasta} queda a " . self::anios($anios) . " de hoy ({$hoy}). "
            . "Si la fecha es esa, repite el comando con --confirmar-anios {$anios}.";
    }

    private function valor(string $consulta, string $radicado): mixed
    {
        $sentencia = $this->pdo->prepare($consulta);
        $sentencia->execute([$radicado]);

        return $sentencia->fetchColumn();
    }

    /**
     * Primero se bloquea: lo que se lea después ya trae lo que otro comando
     * alcanzó a anotar sobre esta solicitud.
     *
     * @param callable(string): ResultadoTitular $accion recibe el estado de la solicitud
     */
    private function conBloqueo(string $radicado, callable $accion): ResultadoTitular
    {
        $this->pdo->beginTransaction();
        try {
            $estado = $this->titular->bloquearEstado($radicado);
            $resultado = $estado === null ? Titular::noExiste($radicado) : $accion($estado);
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
            $solicitud['casos'] !== [] => self::casosAbiertos($solicitud['casos']),
            // Borrarla quitaría su fecha, y sin plazo no hay hasta cuándo conservar el reclamo.
            $solicitud['reclamosSinPlazo'] !== [] => 'la misma persona tiene un reclamo sin plazo definido ('
                . implode(', ', $solicitud['reclamosSinPlazo'])
                . '). Se quedan todas hasta que ese plazo esté en la política y en config.php.',
            $plazo !== null && $plazo !== $solicitud['plazo'] => self::otroPlazo($plazo, $solicitud['plazo']),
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
                . self::repetirConPlazo($solicitud['plazo']),
            );
        }

        $this->conservarLasDemas($solicitud['persona'], $solicitudes, $atendio);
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

    private function borrarPruebaBloqueada(
        string $radicado,
        string $atendio,
        int $plazoPrueba,
        ?int $plazo,
        ?string $detalle,
    ): ResultadoTitular {
        $prueba = $this->evaluarPruebas($plazoPrueba)[$radicado];
        if (!$prueba['tienePrueba']) {
            return new ResultadoTitular(4, "{$radicado} ya no tiene prueba de la autorización.");
        }
        $anios = self::anios($plazoPrueba);
        $rechazo = match (true) {
            $prueba['borrados'] === null => "{$radicado} no tiene la fecha en que se borraron sus datos.",
            !$prueba['vencida'] => "la prueba de {$radicado} no ha vencido. Datos borrados: {$prueba['borrados']}. "
                . "Plazo: {$anios}. Vence: {$prueba['vence']}.",
            $prueba['conservada'] !== null => "la prueba de {$radicado} se conserva hasta {$prueba['conservada']}.",
            $prueba['casos'] !== [] => self::casosAbiertos($prueba['casos']),
            !$prueba['permitida'] => "la base todavía no deja borrar la prueba de {$radicado}. "
                . 'Revisa la fecha del servidor o vuelve a intentarlo mañana.',
            $plazo !== null && $plazo !== $plazoPrueba => self::otroPlazo($plazo, $plazoPrueba),
            default => null,
        };
        if ($rechazo !== null) {
            return new ResultadoTitular(5, "No se borró nada: {$rechazo}");
        }
        if ($plazo === null) {
            $hoy = self::fechaBogota($this->titular->ahoraUtc());
            $datos = $this->conservadas('conservar_solicitudes', $hoy)[$radicado] ?? null;

            return new ResultadoTitular(
                0,
                "Todavía no se borró nada. {$radicado}: datos borrados {$prueba['borrados']}, "
                . "plazo {$anios}, venció {$prueba['vence']}.\n"
                . ($datos === null ? '' : "Sus datos tenían una fecha para conservarse hasta {$datos}: "
                    . "confirma que ya no haga falta.\n")
                . self::repetirConPlazo($plazoPrueba),
            );
        }

        try {
            $this->pdo->prepare('DELETE FROM consentimientos WHERE radicado = ?')->execute([$radicado]);
        } catch (PDOException $excepcion) {
            // El candado que quita la 005. El de la 004 dice más después de ese texto.
            if (!str_ends_with($excepcion->getMessage(), 'consentimientos es solo de insercion')) {
                throw $excepcion;
            }

            return new ResultadoTitular(1, self::FALTA_MIGRAR);
        }
        $this->titular->insertarEvento(
            'vencimiento',
            $radicado,
            $this->titular->ahoraUtc(),
            'interno',
            $atendio,
            rtrim("Prueba de la autorización, plazo de {$anios}: datos borrados el {$prueba['borrados']}. {$detalle}"),
        );

        return new ResultadoTitular(0, "Prueba de la autorización de {$radicado} borrada por plazo ({$anios}).");
    }

    /**
     * @param list<int> $casos
     */
    private static function casosAbiertos(array $casos): string
    {
        return 'hay casos abiertos (' . implode(', ', $casos) . ').';
    }

    private static function otroPlazo(int $escrito, int $plazo): string
    {
        return "escribiste {$escrito} y config.php dice {$plazo}. Compara los dos con la sección 8 de la política.";
    }

    private static function repetirConPlazo(int $plazo): string
    {
        return 'Compara ese plazo con la sección 8 de la política. '
            . "Si es el mismo, repite el comando con --plazo {$plazo}.";
    }

    /**
     * Al borrar una, sus fechas dejan de contar para la persona. Las demás que
     * tienen un plazo más largo se conservan hasta el día en que ya habrán
     * vencido, para que no se puedan borrar antes. Una fecha mayor que ya
     * estuviera se respeta.
     *
     * @param array<string, array<string, mixed>> $solicitudes
     */
    private function conservarLasDemas(string $persona, array $solicitudes, string $atendio): void
    {
        $ahora = $this->titular->ahoraUtc();
        foreach ($solicitudes as $solicitud) {
            if ($solicitud['persona'] === $persona && !$solicitud['vencida']) {
                $hasta = (new DateTimeImmutable($solicitud['vence']))->modify('+1 day')->format('Y-m-d');
                $this->anotarConservacion($solicitud['radicado'], $hasta, 'conservar_solicitudes');
                // También si la tabla ya tenía una más lejana: si esa se corrige, vale esta.
                $this->titular->insertarEvento(
                    'conservacion',
                    $solicitud['radicado'],
                    $ahora,
                    'interno',
                    $atendio,
                    "Hasta {$hasta}" . self::POR_OTRA . ': se borró otra solicitud de la misma persona',
                );
            }
        }
    }

    /**
     * Las que tienen en esa tabla una fecha posterior a hoy, por radicado en mayúsculas.
     *
     * @return array<string, string>
     */
    private function conservadas(string $tabla, string $hoy): array
    {
        $conservadas = [];
        foreach ($this->pdo->query("SELECT radicado, hasta FROM {$tabla}") as $fila) {
            if ($fila['hasta'] > $hoy) {
                $conservadas[strtoupper($fila['radicado'])] = $fila['hasta'];
            }
        }

        return $conservadas;
    }

    private function anotarConservacion(string $radicado, string $hasta, string $tabla): void
    {
        $this->pdo->prepare(
            "INSERT INTO {$tabla} (radicado, hasta) VALUES (?, ?) "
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

    private static function plazoValido(mixed $valor, int $minimo = 1): bool
    {
        return is_int($valor) && $valor >= $minimo && $valor <= self::PLAZO_MAXIMO;
    }

    private static function vence(string $fecha, int $plazo): string
    {
        // Un 29 de febrero pasa al 1 de marzo.
        return (new DateTimeImmutable($fecha))->modify("+{$plazo} years")->format('Y-m-d');
    }

    /**
     * @param array<string, mixed> $a
     * @param array<string, mixed> $b
     */
    private static function porVencimiento(array $a, array $b): int
    {
        return [$a['vence'], $a['radicado']] <=> [$b['vence'], $b['radicado']];
    }

    private static function fechaBogota(string $fechaUtc): string
    {
        return (new DateTimeImmutable($fechaUtc, new DateTimeZone('UTC')))
            ->setTimezone(new DateTimeZone('America/Bogota'))
            ->format('Y-m-d');
    }
}
