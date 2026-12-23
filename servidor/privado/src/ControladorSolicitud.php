<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use Closure;
use JsonException;
use RuntimeException;
use stdClass;
use Throwable;

final class ControladorSolicitud
{
    private const MAXIMO_CUERPO = 16384;

    // Lo que cabe en las columnas INT UNSIGNED de la tabla consentimientos.
    private const VERSION_MAXIMA = 4294967295;

    // Esquema y dominio (con puerto opcional), sin ruta: solo se admite la barra final.
    private const FORMA_ORIGEN = '#^https?://[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*(:[0-9]{1,5})?/?$#D';

    private const LARGO_MINIMO_SAL = 16;

    private const SAL_EJEMPLO = 'cambia-esta-sal-por-una-cadena-larga-y-aleatoria';

    /**
     * @param array<string, mixed> $config
     */
    public function __construct(
        private readonly array $config,
        private readonly Reloj $reloj,
        private readonly Notificador $notificador,
    ) {
    }

    public function atender(): void
    {
        $leer = static function (int $maximo): string {
            $cuerpo = file_get_contents('php://input', false, null, 0, $maximo);

            return $cuerpo === false ? '' : $cuerpo;
        };
        $this->emitir($this->manejar($_SERVER, $leer));
    }

    /**
     * @param array<string, mixed> $servidor
     * @param string|Closure(int): string $cuerpo el cuerpo, o la función que lo
     *        lee hasta un máximo de bytes; solo se llama si pasan los controles
     */
    public function manejar(array $servidor, string|Closure $cuerpo): Respuesta
    {
        try {
            $this->comprobarConfiguracion();
            $metodo = $servidor['REQUEST_METHOD'] ?? '';
            if ($metodo !== 'POST') {
                return new Respuesta(405, ['error' => 'metodo'], ['Allow' => 'POST']);
            }

            if (array_key_exists('HTTP_ORIGIN', $servidor)) {
                $origen = $servidor['HTTP_ORIGIN'];
                $permitidos = array_map(
                    static fn (string $permitido): string => rtrim($permitido, '/'),
                    $this->config['origenes'],
                );
                if (!is_string($origen) || !in_array($origen, $permitidos, true)) {
                    return new Respuesta(403, ['error' => 'origen']);
                }
            }

            $tipo = $servidor['CONTENT_TYPE'] ?? $servidor['HTTP_CONTENT_TYPE'] ?? '';
            $partes = explode(';', is_string($tipo) ? $tipo : '');
            if (strtolower(trim($partes[0])) !== 'application/json') {
                return new Respuesta(415, ['error' => 'tipo']);
            }

            $declarado = $servidor['CONTENT_LENGTH'] ?? null;
            if (is_numeric($declarado) && (int) $declarado > self::MAXIMO_CUERPO) {
                return new Respuesta(413, ['error' => 'tamano']);
            }
            // Un byte de más basta para saber que se pasó sin leer el resto.
            if ($cuerpo instanceof Closure) {
                $cuerpo = $cuerpo(self::MAXIMO_CUERPO + 1);
            }
            if (strlen($cuerpo) > self::MAXIMO_CUERPO) {
                return new Respuesta(413, ['error' => 'tamano']);
            }

            try {
                $decodificado = json_decode($cuerpo, false, 512, JSON_THROW_ON_ERROR);
            } catch (JsonException $excepcion) {
                return new Respuesta(400, ['error' => 'json']);
            }
            if (!$decodificado instanceof stdClass) {
                return new Respuesta(400, ['error' => 'json']);
            }
            $datos = json_decode($cuerpo, true);
            if (!is_array($datos)) {
                return new Respuesta(400, ['error' => 'json']);
            }

            $pdo = Conexion::crear($this->config['base_datos']);
            $vigentes = $this->leerVigentes();
            $procesador = new ProcesadorSolicitud(
                $pdo,
                $this->config,
                $vigentes,
                $this->reloj,
                $this->notificador,
            );
            $ip = is_string($servidor['REMOTE_ADDR'] ?? null) ? $servidor['REMOTE_ADDR'] : '';
            $agente = is_string($servidor['HTTP_USER_AGENT'] ?? null)
                ? $servidor['HTTP_USER_AGENT']
                : '';

            return $procesador->procesar($datos, $ip, $agente);
        } catch (ConfiguracionInvalida $excepcion) {
            error_log('solicitud: configuracion invalida: ' . $excepcion->getMessage());

            return new Respuesta(500, ['error' => 'interno']);
        } catch (Throwable $excepcion) {
            error_log('solicitud: error interno');

            return new Respuesta(500, ['error' => 'interno']);
        }
    }

    /**
     * Un valor mal puesto en config.php no debe abrir el formulario a otro
     * dominio, dejar la huella de la IP sin sal ni bloquear a todos.
     */
    private function comprobarConfiguracion(): void
    {
        $origenes = $this->config['origenes'] ?? null;
        if (!is_array($origenes) || $origenes === []) {
            throw new ConfiguracionInvalida('origenes');
        }
        foreach ($origenes as $origen) {
            if (!is_string($origen) || preg_match(self::FORMA_ORIGEN, $origen) !== 1) {
                throw new ConfiguracionInvalida('origenes');
            }
        }
        $limite = $this->config['limite_por_hora'] ?? null;
        if (!is_int($limite) || $limite < 1) {
            throw new ConfiguracionInvalida('limite_por_hora');
        }
        $sal = $this->config['sal_ip'] ?? null;
        if (!is_string($sal) || strlen($sal) < self::LARGO_MINIMO_SAL || $sal === self::SAL_EJEMPLO) {
            throw new ConfiguracionInvalida('sal_ip');
        }
        if (!PrefijoRadicado::esValido($this->config['prefijo_radicado'] ?? null)) {
            throw new ConfiguracionInvalida('prefijo_radicado');
        }
    }

    /**
     * @return array<string, mixed>
     */
    private function leerVigentes(): array
    {
        $ruta = (string) ($this->config['vigentes'] ?? '');
        $contenido = $ruta !== '' ? file_get_contents($ruta) : false;
        if ($contenido === false) {
            throw new RuntimeException('No se pudo leer vigentes.json');
        }
        $vigentes = json_decode($contenido, true, 512, JSON_THROW_ON_ERROR);
        if (
            !is_array($vigentes)
            || !isset($vigentes['documentos'], $vigentes['casillas'])
            || !is_array($vigentes['documentos'])
            || !is_array($vigentes['casillas'])
        ) {
            throw new RuntimeException('vigentes.json no tiene la forma esperada');
        }
        foreach (['terminos', 'datos-personales'] as $nombre) {
            $documento = $vigentes['documentos'][$nombre] ?? null;
            $version = $documento['version'] ?? null;
            $huella = $documento['huella'] ?? null;
            if (
                !is_int($version)
                || $version < 1
                || $version > self::VERSION_MAXIMA
                || !is_string($huella)
                || preg_match('/^[0-9a-f]{64}$/D', $huella) !== 1
            ) {
                throw new RuntimeException("vigentes.json: documento {$nombre} incompleto");
            }
        }
        foreach (['terminos', 'datos', 'publicidad'] as $nombre) {
            $texto = $vigentes['casillas'][$nombre] ?? null;
            if (
                !is_string($texto)
                || preg_match('/^[\s\x{FEFF}]*$/Du', $texto) === 1
                || mb_strlen($texto, 'UTF-8') > 300
            ) {
                throw new RuntimeException("vigentes.json: casilla {$nombre} incompleta");
            }
        }
        $servicios = $vigentes['servicios'] ?? null;
        if (!is_array($servicios) || array_is_list($servicios)) {
            throw new RuntimeException('vigentes.json: servicios incompletos');
        }
        foreach ($servicios as $id => $etiqueta) {
            if (
                !is_string($id)
                || strlen($id) > 30
                || preg_match(ValidadorSolicitud::FORMA_ID_SERVICIO, $id) !== 1
                || $id === 'pqr'
                || $id === 'datos-personales'
            ) {
                throw new RuntimeException('vigentes.json: servicio con id no válido');
            }
            if (
                !is_string($etiqueta)
                || $etiqueta === ''
                || !mb_check_encoding($etiqueta, 'UTF-8')
                || mb_strlen($etiqueta, 'UTF-8') > 100
                || preg_match('/[\x00-\x1F\x7F\x{80}-\x{9F}\x{2028}\x{2029}]/u', $etiqueta) === 1
                || preg_match('/^[\s\x{FEFF}]|[\s\x{FEFF}]$/u', $etiqueta) === 1
            ) {
                throw new RuntimeException("vigentes.json: etiqueta del servicio {$id} no válida");
            }
        }

        return $vigentes;
    }

    private function emitir(Respuesta $respuesta): void
    {
        http_response_code($respuesta->estado);
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        foreach ($respuesta->cabeceras as $nombre => $valor) {
            header($nombre . ': ' . $valor);
        }
        echo json_encode(
            $respuesta->cuerpo,
            JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES,
        );
    }
}
