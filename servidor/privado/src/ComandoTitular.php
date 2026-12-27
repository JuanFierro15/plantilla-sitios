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
        . ' | conservar <radicado> --hasta <AAAA-MM-DD> --atendio <nombre> --detalle <motivo>';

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
            return $this->borrarVencida($argumentos);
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
                'Reclamos sin plazo, no se borran:' => [],
            ];
            foreach ($vencimientos->evaluar() as $solicitud) {
                if (!$solicitud['vencida'] || $solicitud['conservada'] !== null) {
                    continue;
                }
                $grupo = match (true) {
                    $solicitud['sinPlazo'] => 'Reclamos sin plazo, no se borran:',
                    $solicitud['casos'] !== [] => 'Esperan, por un caso abierto:',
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
                $grupos[$grupo][] = implode('  ', $campos);
            }

            $lineas = [];
            foreach (array_filter($grupos) as $titulo => $solicitudes) {
                array_push($lineas, $titulo, ...$solicitudes);
            }

            return new ResultadoTitular(0, implode("\n", [
                'Plazos: solicitudes ' . Vencimientos::anios($plazos['solicitudes']) . "; reclamos {$reclamos}.",
                ...($lineas === [] ? ['Ninguna solicitud ha vencido.'] : $lineas),
            ]));
        });
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    private function borrarVencida(array $argumentos): array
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
        if ($plazo !== null && preg_match('/^(?:[1-9]|1[0-9]|20)$/D', $plazo) !== 1) {
            return $this->errorArgumentos('El plazo no es válido.');
        }
        // El evento agrega antes el plazo y el último contacto: caben en los 1000 de la columna.
        $detalle = $opciones['detalle'] ?? null;
        if ($detalle !== null && mb_strlen($detalle, 'UTF-8') > 900) {
            return $this->errorArgumentos('El detalle no puede pasar de 900 caracteres.');
        }

        return $this->conVencimientos(
            static fn (Vencimientos $vencimientos): ResultadoTitular => $vencimientos->borrar(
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
        $opciones = $this->leerOpciones($argumentos, ['hasta', 'atendio', 'detalle']);
        if (is_string($opciones)) {
            return $this->errorArgumentos($opciones);
        }
        $hasta = $opciones['hasta'] ?? '';
        $fecha = DateTimeImmutable::createFromFormat('!Y-m-d', $hasta);
        // Un 31 de febrero se lee como 3 de marzo.
        if ($fecha === false || $fecha->format('Y-m-d') !== $hasta) {
            return $this->errorArgumentos('La fecha no es válida: va como AAAA-MM-DD.');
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
            if ($excepcion->getCode() !== '42S02' || !str_contains($excepcion->getMessage(), 'conservar_solicitudes')) {
                throw $excepcion;
            }
            $resultado = new ResultadoTitular(1, 'titular: falta correr migrar.php.');
        }

        return $this->desdeResultado($resultado);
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
