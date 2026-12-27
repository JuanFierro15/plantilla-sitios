<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeImmutable;
use InvalidArgumentException;
use PDOException;

final class ComandoTitular
{
    private const USO = 'Uso: php titular.php suprimir <radicado> --canal <canal> --atendio <nombre> [--detalle <texto>]'
        . ' | evento <tipo> [--radicado <radicado>] --canal <canal> --atendio <nombre> [--detalle <texto>]'
        . ' | buscar <telefono>'
        . ' | vencidas'
        . ' | borrar-vencida <radicado> --atendio <nombre> [--plazo <años>] [--detalle <texto>]'
        . ' | conservar <radicado> --hasta <AAAA-MM-DD> --atendio <nombre> --detalle <motivo>'
        . ' [--confirmar-anios <años>] [--corrige <AAAA-MM-DD>]'
        . ' | borrar-prueba <radicado> --atendio <nombre> [--plazo <años>] [--detalle <texto>]';

    private const CANALES = ['whatsapp', 'telefono', 'correo', 'formulario', 'presencial'];

    private const TIPOS_EVENTO = ['revocacion', 'baja-publicidad', 'consulta', 'reclamo'];

    public function __construct(
        private readonly Titular $titular,
        private readonly string $prefijoRadicado,
        private readonly ?Vencimientos $vencimientos = null,
    ) {
        if (!PrefijoRadicado::esValido($prefijoRadicado)) {
            throw new InvalidArgumentException('prefijo_radicado');
        }
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    public function ejecutar(string $sapi, array $argumentos): array
    {
        if ($sapi !== 'cli') {
            return ['codigo' => 1, 'salida' => '', 'error' => ''];
        }
        $argumentos = array_values($argumentos);
        if ($argumentos === []) {
            return $this->errorArgumentos('Falta el comando.');
        }
        $comando = array_shift($argumentos);
        if ($comando === 'suprimir') {
            return $this->suprimir($argumentos);
        }
        if ($comando === 'evento') {
            return $this->evento($argumentos);
        }
        if ($comando === 'buscar') {
            return $this->buscar($argumentos);
        }
        if ($comando === 'vencidas') {
            return $this->vencidas($argumentos);
        }
        if ($comando === 'borrar-vencida') {
            return $this->borrarPorPlazo($argumentos, static fn (Vencimientos $v): callable => $v->borrar(...));
        }
        if ($comando === 'borrar-prueba') {
            return $this->borrarPorPlazo($argumentos, static fn (Vencimientos $v): callable => $v->borrarPrueba(...));
        }
        if ($comando === 'conservar') {
            return $this->conservar($argumentos);
        }

        return $this->errorArgumentos('Comando desconocido.');
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    private function suprimir(array $argumentos): array
    {
        if ($argumentos === [] || str_starts_with($argumentos[0], '--')) {
            return $this->errorArgumentos('Falta el radicado.');
        }
        $radicado = array_shift($argumentos);
        if (!$this->radicadoValido($radicado)) {
            return $this->errorArgumentos('El radicado no tiene el formato válido.');
        }
        $opciones = $this->leerOpciones($argumentos, ['canal', 'atendio', 'detalle']);
        if (is_string($opciones)) {
            return $this->errorArgumentos($opciones);
        }
        $canal = $opciones['canal'] ?? null;
        $atendio = $opciones['atendio'] ?? null;
        if ($canal === null || !in_array($canal, self::CANALES, true)) {
            return $this->errorArgumentos('El canal no es válido.');
        }
        if ($atendio === null || !$this->atendioValido($atendio)) {
            return $this->errorArgumentos('Quien atiende no es válido.');
        }
        $detalle = $opciones['detalle'] ?? null;
        if ($detalle !== null && mb_strlen($detalle, 'UTF-8') > 1000) {
            return $this->errorArgumentos('El detalle no puede pasar de 1000 caracteres.');
        }
        $resultado = $this->titular->suprimir($radicado, $canal, $atendio, $detalle);

        return $this->desdeResultado($resultado);
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    private function evento(array $argumentos): array
    {
        if ($argumentos === [] || str_starts_with($argumentos[0], '--')) {
            return $this->errorArgumentos('Falta el tipo de evento.');
        }
        $tipo = array_shift($argumentos);
        if (!in_array($tipo, self::TIPOS_EVENTO, true)) {
            return $this->errorArgumentos('El tipo de evento no es válido.');
        }
        $opciones = $this->leerOpciones($argumentos, ['radicado', 'canal', 'atendio', 'detalle']);
        if (is_string($opciones)) {
            return $this->errorArgumentos($opciones);
        }
        $canal = $opciones['canal'] ?? null;
        $atendio = $opciones['atendio'] ?? null;
        if ($canal === null || !in_array($canal, self::CANALES, true)) {
            return $this->errorArgumentos('El canal no es válido.');
        }
        if ($atendio === null || !$this->atendioValido($atendio)) {
            return $this->errorArgumentos('Quien atiende no es válido.');
        }
        $radicado = $opciones['radicado'] ?? null;
        $requiereRadicado = $tipo === 'revocacion' || $tipo === 'baja-publicidad';
        if ($radicado === null && $requiereRadicado) {
            return $this->errorArgumentos('Falta el radicado.');
        }
        if ($radicado !== null && !$this->radicadoValido($radicado)) {
            return $this->errorArgumentos('El radicado no tiene el formato válido.');
        }
        $detalle = $opciones['detalle'] ?? null;
        if ($detalle !== null && mb_strlen($detalle, 'UTF-8') > 1000) {
            return $this->errorArgumentos('El detalle no puede pasar de 1000 caracteres.');
        }
        $resultado = $this->titular->registrarEvento($tipo, $radicado, $canal, $atendio, $detalle);

        return $this->desdeResultado($resultado);
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    private function buscar(array $argumentos): array
    {
        if (count($argumentos) !== 1) {
            return $this->errorArgumentos('Buscar espera un solo teléfono.');
        }
        $telefono = str_replace([' ', '-', '.', '(', ')'], '', $argumentos[0]);
        if (preg_match('/^\+?[0-9]{7,15}$/D', $telefono) !== 1) {
            return $this->errorArgumentos('El teléfono no es válido.');
        }
        $filas = $this->titular->buscar($telefono);
        if ($filas === []) {
            return [
                'codigo' => 0,
                'salida' => "Sin solicitudes para ese teléfono.\n",
                'error' => '',
            ];
        }
        $lineas = [];
        foreach ($filas as $fila) {
            $lineas[] = implode('  ', [
                $fila['radicado'],
                $fila['fecha'],
                $fila['tipo'],
                $fila['servicio'],
                $fila['estado'],
            ]);
        }

        return [
            'codigo' => 0,
            'salida' => implode("\n", $lineas) . "\n",
            'error' => '',
        ];
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    private function vencidas(array $argumentos): array
    {
        $opciones = $this->leerOpciones($argumentos, []);
        if (is_string($opciones)) {
            return $this->errorArgumentos($opciones);
        }

        return $this->conVencimientos(static function (Vencimientos $vencimientos): ResultadoTitular {
            $plazos = $vencimientos->plazos();
            $reclamos = $plazos['reclamos'] === null ? 'sin definir' : Vencimientos::anios($plazos['reclamos']);
            $grupos = [
                'Se pueden borrar, después de mirarlas:' => [],
                'Esperan, por un caso abierto:' => [],
                'Esperan, por un reclamo sin plazo de la misma persona:' => [],
                'Reclamos sin plazo, no se borran:' => [],
            ];
            foreach ($vencimientos->evaluar() as $solicitud) {
                if (!$solicitud['vencida'] || $solicitud['conservada'] !== null) {
                    continue;
                }
                $grupo = match (true) {
                    $solicitud['sinPlazo'] => 'Reclamos sin plazo, no se borran:',
                    $solicitud['casos'] !== [] => 'Esperan, por un caso abierto:',
                    $solicitud['reclamosSinPlazo'] !== [] => 'Esperan, por un reclamo sin plazo de la misma persona:',
                    default => 'Se pueden borrar, después de mirarlas:',
                };
                $campos = [
                    $solicitud['radicado'],
                    "llegó {$solicitud['llego']}",
                    "último contacto {$solicitud['ultimo']}",
                    "venció {$solicitud['vence']}",
                    $solicitud['tipo'],
                    $solicitud['servicio'],
                ];
                if ($solicitud['casos'] !== []) {
                    $campos[] = 'casos ' . implode(', ', $solicitud['casos']);
                }
                if (!$solicitud['sinPlazo'] && $solicitud['reclamosSinPlazo'] !== []) {
                    $campos[] = 'reclamos ' . implode(', ', $solicitud['reclamosSinPlazo']);
                }
                $grupos[$grupo][] = implode('  ', $campos);
            }

            $lineas = self::conTitulos($grupos);
            [$prueba, $pruebas] = self::pruebasVencidas($vencimientos);

            return new ResultadoTitular(0, implode("\n", [
                'Plazos: solicitudes ' . Vencimientos::anios($plazos['solicitudes'])
                    . "; reclamos {$reclamos}; prueba {$prueba}.",
                ...($lineas === [] ? ['Ninguna solicitud ha vencido.'] : $lineas),
                ...$pruebas,
            ]));
        });
    }

    /**
     * El plazo de la prueba, para la primera línea de `vencidas`, y sus grupos.
     * Un problema con las pruebas no quita la lista de solicitudes.
     *
     * @return array{string, list<string>}
     */
    private static function pruebasVencidas(Vencimientos $vencimientos): array
    {
        try {
            $plazo = $vencimientos->plazoPrueba();
        } catch (InvalidArgumentException) {
            return ['no válida (de 3 a 20)', []];
        }
        if ($plazo === null) {
            return ['sin definir', []];
        }
        try {
            $pruebas = $vencimientos->evaluarPruebas($plazo);
        } catch (PDOException $excepcion) {
            if (!self::faltaTabla($excepcion, 'conservar_pruebas')) {
                throw $excepcion;
            }

            return [Vencimientos::anios($plazo), ['Pruebas de autorización: falta correr migrar.php.']];
        }

        $borrables = 'Pruebas de autorización que ya se pueden borrar:';
        $esperan = 'Pruebas que esperan, por un caso abierto:';
        $grupos = [$borrables => [], $esperan => []];
        foreach ($pruebas as $prueba) {
            if (
                !$prueba['tienePrueba'] || !$prueba['vencida'] || !$prueba['permitida']
                || $prueba['conservada'] !== null
            ) {
                continue;
            }
            $linea = "{$prueba['radicado']}  datos borrados {$prueba['borrados']}  venció {$prueba['vence']}";
            if ($prueba['casos'] === []) {
                $grupos[$borrables][] = $linea;
            } else {
                $grupos[$esperan][] = $linea . '  casos ' . implode(', ', $prueba['casos']);
            }
        }

        return [Vencimientos::anios($plazo), self::conTitulos($grupos)];
    }

    /**
     * @param array<string, list<string>> $grupos
     * @return list<string> cada título con sus líneas, sin los grupos vacíos
     */
    private static function conTitulos(array $grupos): array
    {
        $lineas = [];
        foreach (array_filter($grupos) as $titulo => $filas) {
            array_push($lineas, $titulo, ...$filas);
        }

        return $lineas;
    }

    /**
     * `borrar-vencida` y `borrar-prueba` reciben lo mismo.
     *
     * @param list<string> $argumentos
     * @param callable(Vencimientos): callable $metodo el que borra, de ese Vencimientos
     * @return array{codigo: int, salida: string, error: string}
     */
    private function borrarPorPlazo(array $argumentos, callable $metodo): array
    {
        if ($argumentos === [] || str_starts_with($argumentos[0], '--')) {
            return $this->errorArgumentos('Falta el radicado.');
        }
        $radicado = array_shift($argumentos);
        if (!$this->radicadoValido($radicado)) {
            return $this->errorArgumentos('El radicado no tiene el formato válido.');
        }
        $opciones = $this->leerOpciones($argumentos, ['atendio', 'plazo', 'detalle']);
        if (is_string($opciones)) {
            return $this->errorArgumentos($opciones);
        }
        $atendio = $opciones['atendio'] ?? null;
        if ($atendio === null || !$this->atendioValido($atendio)) {
            return $this->errorArgumentos('Quien atiende no es válido.');
        }
        $plazo = $opciones['plazo'] ?? null;
        if ($plazo !== null && !self::aniosValidos($plazo)) {
            return $this->errorArgumentos('El plazo no es válido.');
        }
        // El evento agrega antes el plazo y una fecha: caben en los 1000 de la columna.
        $detalle = $opciones['detalle'] ?? null;
        if ($detalle !== null && mb_strlen($detalle, 'UTF-8') > 900) {
            return $this->errorArgumentos('El detalle no puede pasar de 900 caracteres.');
        }

        return $this->conVencimientos(
            static fn (Vencimientos $vencimientos): ResultadoTitular => $metodo($vencimientos)(
                $radicado,
                $atendio,
                $plazo === null ? null : (int) $plazo,
                $detalle,
            ),
        );
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    private function conservar(array $argumentos): array
    {
        if ($argumentos === [] || str_starts_with($argumentos[0], '--')) {
            return $this->errorArgumentos('Falta el radicado.');
        }
        $radicado = array_shift($argumentos);
        if (!$this->radicadoValido($radicado)) {
            return $this->errorArgumentos('El radicado no tiene el formato válido.');
        }
        $opciones = $this->leerOpciones($argumentos, ['hasta', 'atendio', 'detalle', 'confirmar-anios', 'corrige']);
        if (is_string($opciones)) {
            return $this->errorArgumentos($opciones);
        }
        $hasta = $opciones['hasta'] ?? '';
        $mala = $opciones['corrige'] ?? null;
        if (!self::fechaValida($hasta) || ($mala !== null && !self::fechaValida($mala))) {
            return $this->errorArgumentos('La fecha no es válida: va como AAAA-MM-DD.');
        }
        $anios = $opciones['confirmar-anios'] ?? null;
        if ($anios !== null && !self::aniosValidos($anios)) {
            return $this->errorArgumentos('Los años no son válidos: van de 1 a 20.');
        }
        $atendio = $opciones['atendio'] ?? null;
        if ($atendio === null || !$this->atendioValido($atendio)) {
            return $this->errorArgumentos('Quien atiende no es válido.');
        }
        $detalle = trim($opciones['detalle'] ?? '');
        if ($detalle === '') {
            return $this->errorArgumentos('Falta el motivo, en --detalle.');
        }
        if (mb_strlen($detalle, 'UTF-8') > 900) {
            return $this->errorArgumentos('El detalle no puede pasar de 900 caracteres.');
        }

        return $this->conVencimientos(
            static fn (Vencimientos $vencimientos): ResultadoTitular => $vencimientos->conservar(
                $radicado,
                $hasta,
                $atendio,
                $detalle,
                $anios === null ? null : (int) $anios,
                $mala,
            ),
        );
    }

    /**
     * @param callable(Vencimientos): ResultadoTitular $accion
     * @return array{codigo: int, salida: string, error: string}
     */
    private function conVencimientos(callable $accion): array
    {
        try {
            if ($this->vencimientos === null) {
                throw new InvalidArgumentException('plazos_anios.solicitudes');
            }
            $resultado = $accion($this->vencimientos);
        } catch (InvalidArgumentException $excepcion) {
            $resultado = new ResultadoTitular(
                1,
                "titular: configuracion invalida: {$excepcion->getMessage()}.",
            );
        } catch (PDOException $excepcion) {
            if (
                !self::faltaTabla($excepcion, 'conservar_solicitudes')
                && !self::faltaTabla($excepcion, 'conservar_pruebas')
            ) {
                throw $excepcion;
            }
            $resultado = new ResultadoTitular(1, Vencimientos::FALTA_MIGRAR);
        }

        return $this->desdeResultado($resultado);
    }

    private static function faltaTabla(PDOException $excepcion, string $tabla): bool
    {
        return $excepcion->getCode() === '42S02' && str_contains($excepcion->getMessage(), $tabla);
    }

    /**
     * @param list<string> $argumentos
     * @param list<string> $permitidas
     * @return array<string, string>|string
     */
    private function leerOpciones(array $argumentos, array $permitidas): array|string
    {
        $valores = [];
        $total = count($argumentos);
        for ($i = 0; $i < $total; $i += 1) {
            $token = $argumentos[$i];
            if (!str_starts_with($token, '--')) {
                return 'Argumento inesperado.';
            }
            $nombre = substr($token, 2);
            if (!in_array($nombre, $permitidas, true)) {
                return "La opción --{$nombre} no existe.";
            }
            if (array_key_exists($nombre, $valores)) {
                return "La opción --{$nombre} está repetida.";
            }
            if ($i + 1 >= $total || str_starts_with($argumentos[$i + 1], '--')) {
                return "Falta el valor de --{$nombre}.";
            }
            $valores[$nombre] = $argumentos[$i + 1];
            $i += 1;
        }

        return $valores;
    }

    private static function fechaValida(string $valor): bool
    {
        $fecha = DateTimeImmutable::createFromFormat('!Y-m-d', $valor);

        // Un 31 de febrero se lee como 3 de marzo.
        return $fecha !== false && $fecha->format('Y-m-d') === $valor;
    }

    private static function aniosValidos(string $valor): bool
    {
        return preg_match('/^(?:[1-9]|1[0-9]|20)$/D', $valor) === 1;
    }

    private function radicadoValido(string $radicado): bool
    {
        return preg_match(
            '/^' . preg_quote($this->prefijoRadicado, '/') . '-[0-9]{8}-[0-9]{4,}$/D',
            $radicado,
        ) === 1;
    }

    private function atendioValido(string $atendio): bool
    {
        $largo = mb_strlen($atendio, 'UTF-8');

        return $largo >= 1
            && $largo <= 60
            && preg_match('/^\s|\s$/u', $atendio) !== 1;
    }

    /**
     * @return array{codigo: int, salida: string, error: string}
     */
    private function desdeResultado(ResultadoTitular $resultado): array
    {
        if ($resultado->codigo === 0) {
            return [
                'codigo' => 0,
                'salida' => $resultado->mensaje . "\n",
                'error' => '',
            ];
        }

        return [
            'codigo' => $resultado->codigo,
            'salida' => '',
            'error' => $resultado->mensaje . "\n",
        ];
    }

    /**
     * @return array{codigo: int, salida: string, error: string}
     */
    private function errorArgumentos(string $mensaje): array
    {
        return [
            'codigo' => 2,
            'salida' => '',
            'error' => 'Error: ' . $mensaje . "\n" . self::USO . "\n",
        ];
    }
}
