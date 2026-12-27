<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use DateTimeImmutable;
use PDO;
use Pharos\Formulario\Conexion;
use Pharos\Formulario\Notificador;
use Pharos\Formulario\Reloj;
use Pharos\Formulario\SolicitudGuardada;
use RuntimeException;

final class Soporte
{
    public const URL = 'http://localhost/api/solicitud.php';

    /**
     * @return array<string, mixed>
     */
    public static function config(): array
    {
        return require '/home/sitio/servidor-formulario/config.php';
    }

    /**
     * @return array<string, mixed>
     */
    public static function vigentes(): array
    {
        $ruta = __DIR__ . '/fixtures/vigentes.json';
        $contenido = file_get_contents($ruta);
        if ($contenido === false) {
            throw new RuntimeException("No se pudo leer {$ruta}");
        }

        return json_decode($contenido, true, 512, JSON_THROW_ON_ERROR);
    }

    public static function pdoAdmin(): PDO
    {
        $config = self::config();

        return Conexion::crear($config['base_datos_admin']);
    }

    public static function pdoSitio(): PDO
    {
        $config = self::config();

        return Conexion::crear($config['base_datos']);
    }

    public static function ultimoEvento(): int
    {
        return (int) self::pdoAdmin()->query('SELECT MAX(id) FROM eventos_titular')->fetchColumn();
    }

    public static function limpiarBase(): void
    {
        $pdo = self::pdoAdmin();
        $pdo->exec('SET FOREIGN_KEY_CHECKS = 0');
        $pdo->exec('TRUNCATE TABLE consentimientos');
        $pdo->exec('TRUNCATE TABLE solicitudes');
        $pdo->exec('TRUNCATE TABLE limite_envios');
        $pdo->exec('TRUNCATE TABLE consecutivos');
        $pdo->exec('TRUNCATE TABLE eventos_titular');
        $pdo->exec('TRUNCATE TABLE conservar_solicitudes');
        $pdo->exec('TRUNCATE TABLE conservar_pruebas');
        $pdo->exec('SET FOREIGN_KEY_CHECKS = 1');
    }

    /**
     * @return array<string, mixed>
     */
    public static function payload(): array
    {
        $vigentes = self::vigentes();

        return [
            'nombre' => 'Ana Pérez',
            'telefono' => '300 000 0000',
            'servicio' => 'agora',
            'mensaje' => 'Quiero una página para mi tienda.',
            'casillas' => [
                'terminos' => true,
                'datos' => true,
                'publicidad' => false,
            ],
            'documentos' => [
                'terminos' => $vigentes['documentos']['terminos']['version'],
                'datos-personales' => $vigentes['documentos']['datos-personales']['version'],
            ],
            'textos' => [
                'terminos' => $vigentes['casillas']['terminos'],
                'datos' => $vigentes['casillas']['datos'],
                'publicidad' => $vigentes['casillas']['publicidad'],
            ],
            'pagina' => 'https://pharos.example/#contacto',
            'sitio_web' => '',
        ];
    }

    /**
     * @param array<string, mixed>|string|null $cuerpo
     * @param list<string> $cabeceras
     * @return array{status: int, cabeceras: array<string, string>, cuerpo: string, json: mixed}
     */
    public static function peticion(string $metodo, array|string|null $cuerpo = null, array $cabeceras = []): array
    {
        $ch = curl_init(self::URL);
        $opciones = [
            CURLOPT_CUSTOMREQUEST => $metodo,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_HEADER => true,
            CURLOPT_HTTPHEADER => self::armarCabeceras($cabeceras),
        ];
        if ($cuerpo !== null) {
            $opciones[CURLOPT_POSTFIELDS] = is_array($cuerpo)
                ? json_encode($cuerpo, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)
                : $cuerpo;
        }
        curl_setopt_array($ch, $opciones);
        $contenido = curl_exec($ch);
        if ($contenido === false) {
            $error = curl_error($ch);
            curl_close($ch);
            throw new RuntimeException("Error de curl: {$error}");
        }
        $tamanoCabecera = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
        curl_close($ch);

        return self::parsear((string) $contenido, $tamanoCabecera);
    }

    /**
     * @param list<array<string, mixed>|string> $cuerpos
     * @param list<string> $cabeceras
     * @param list<string>|null $origenes la IP de origen de cada petición (127.0.1.x)
     * @return list<array{status: int, cabeceras: array<string, string>, cuerpo: string, json: mixed}>
     */
    public static function peticionesSimultaneas(
        array $cuerpos,
        array $cabeceras = [],
        ?array $origenes = null,
    ): array {
        $multi = curl_multi_init();
        $manejadores = [];
        foreach ($cuerpos as $indice => $cuerpo) {
            $ch = curl_init(self::URL);
            curl_setopt_array($ch, [
                CURLOPT_CUSTOMREQUEST => 'POST',
                CURLOPT_RETURNTRANSFER => true,
                CURLOPT_HEADER => true,
                CURLOPT_HTTPHEADER => self::armarCabeceras($cabeceras),
                CURLOPT_POSTFIELDS => is_array($cuerpo)
                    ? json_encode($cuerpo, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)
                    : $cuerpo,
            ]);
            if ($origenes !== null) {
                // Con localhost, curl podría ir por IPv6 y no usar esa dirección.
                curl_setopt($ch, CURLOPT_URL, str_replace('//localhost/', '//127.0.0.1/', self::URL));
                curl_setopt($ch, CURLOPT_INTERFACE, $origenes[$indice]);
            }
            curl_multi_add_handle($multi, $ch);
            $manejadores[] = $ch;
        }
        do {
            $estado = curl_multi_exec($multi, $activos);
            if ($activos > 0) {
                curl_multi_select($multi, 1.0);
            }
        } while ($activos > 0 && $estado === CURLM_OK);

        $respuestas = [];
        foreach ($manejadores as $ch) {
            $contenido = curl_multi_getcontent($ch);
            $tamanoCabecera = (int) curl_getinfo($ch, CURLINFO_HEADER_SIZE);
            $respuestas[] = self::parsear((string) $contenido, $tamanoCabecera);
            curl_multi_remove_handle($multi, $ch);
            curl_close($ch);
        }
        curl_multi_close($multi);

        return $respuestas;
    }

    public static function limpiarCorreos(): void
    {
        $respuesta = self::httpCorreo('DELETE', '/api/v1/messages');
        if ($respuesta['status'] < 200 || $respuesta['status'] >= 300) {
            throw new RuntimeException('Mailpit no vació los correos: ' . $respuesta['cuerpo']);
        }
    }

    /**
     * @return list<array<string, mixed>>
     */
    public static function correos(): array
    {
        $respuesta = self::httpCorreo('GET', '/api/v1/messages');
        if ($respuesta['status'] !== 200) {
            throw new RuntimeException('Mailpit no listó los correos: ' . $respuesta['cuerpo']);
        }
        $datos = json_decode($respuesta['cuerpo'], true, 512, JSON_THROW_ON_ERROR);
        if (!is_array($datos) || !isset($datos['messages']) || !is_array($datos['messages'])) {
            throw new RuntimeException('Respuesta inesperada de Mailpit');
        }

        return array_values($datos['messages']);
    }

    /**
     * @return array<string, mixed>
     */
    public static function correo(string $id): array
    {
        $respuesta = self::httpCorreo('GET', '/api/v1/message/' . rawurlencode($id));
        if ($respuesta['status'] !== 200) {
            throw new RuntimeException('Mailpit no devolvió el correo: ' . $respuesta['cuerpo']);
        }
        $datos = json_decode($respuesta['cuerpo'], true, 512, JSON_THROW_ON_ERROR);
        if (!is_array($datos)) {
            throw new RuntimeException('Respuesta inesperada de Mailpit');
        }

        return $datos;
    }

    /**
     * Corre la acción con error_log apuntando a un archivo y devuelve las
     * líneas escritas, sin la fecha que les antepone PHP.
     *
     * @return array{resultado: mixed, lineas: list<string>}
     */
    public static function capturarLog(callable $accion): array
    {
        $ruta = sys_get_temp_dir() . '/pharos-log-' . bin2hex(random_bytes(4)) . '.log';
        $anterior = ini_get('error_log');
        ini_set('error_log', $ruta);
        try {
            $resultado = $accion();
        } finally {
            ini_set('error_log', $anterior === false ? '' : $anterior);
        }

        return ['resultado' => $resultado, 'lineas' => self::leerLog($ruta)];
    }

    /**
     * @return list<string> las líneas del log sin fecha; el archivo se borra
     */
    public static function leerLog(string $ruta): array
    {
        if (!is_file($ruta)) {
            return [];
        }
        $contenido = (string) file_get_contents($ruta);
        unlink($ruta);
        $lineas = [];
        foreach (preg_split('/\r\n|\n|\r/', rtrim($contenido, "\r\n")) ?: [] as $linea) {
            $lineas[] = (string) preg_replace('/^\[[^\]]*\] /', '', $linea);
        }

        return $lineas;
    }

    /**
     * @return array<string, string> $_SERVER mínimo de un envío válido
     */
    public static function servidorValido(): array
    {
        return [
            'REQUEST_METHOD' => 'POST',
            'CONTENT_TYPE' => 'application/json',
            'REMOTE_ADDR' => '127.0.0.1',
            'HTTP_USER_AGENT' => 'Agente',
        ];
    }

    public static function contar(string $tabla): int
    {
        return (int) self::pdoAdmin()->query("SELECT COUNT(*) FROM {$tabla}")->fetchColumn();
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    public static function ejecutarTitular(array $argumentos): array
    {
        $proceso = proc_open(
            array_merge(['php', '/home/sitio/servidor-formulario/titular.php'], $argumentos),
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $tubos,
        );
        if (!is_resource($proceso)) {
            throw new RuntimeException('No se pudo iniciar titular.php');
        }
        fclose($tubos[0]);
        $salida = (string) stream_get_contents($tubos[1]);
        $error = (string) stream_get_contents($tubos[2]);
        fclose($tubos[1]);
        fclose($tubos[2]);
        $codigo = proc_close($proceso);

        return ['codigo' => $codigo, 'salida' => $salida, 'error' => $error];
    }

    /**
     * @return array{status: int, cuerpo: string}
     */
    private static function httpCorreo(string $metodo, string $ruta): array
    {
        $conexion = curl_init('http://correo:8025' . $ruta);
        curl_setopt_array($conexion, [
            CURLOPT_CUSTOMREQUEST => $metodo,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 5,
            CURLOPT_HTTPHEADER => ['Expect:'],
        ]);
        $cuerpo = curl_exec($conexion);
        if ($cuerpo === false) {
            $error = curl_error($conexion);
            curl_close($conexion);
            throw new RuntimeException("Error de curl contra Mailpit: {$error}");
        }
        $estado = (int) curl_getinfo($conexion, CURLINFO_HTTP_CODE);
        curl_close($conexion);

        return ['status' => $estado, 'cuerpo' => (string) $cuerpo];
    }

    /**
     * @param list<string> $cabeceras
     * @return list<string>
     */
    private static function armarCabeceras(array $cabeceras): array
    {
        $tieneTipo = false;
        foreach ($cabeceras as $cabecera) {
            if (stripos($cabecera, 'Content-Type:') === 0) {
                $tieneTipo = true;
            }
        }
        $resultado = $tieneTipo ? $cabeceras : array_merge(['Content-Type: application/json'], $cabeceras);
        $resultado[] = 'Expect:';

        return $resultado;
    }

    /**
     * @return array{status: int, cabeceras: array<string, string>, cuerpo: string, json: mixed}
     */
    private static function parsear(string $contenido, int $tamanoCabecera): array
    {
        $cabeceraBruta = substr($contenido, 0, $tamanoCabecera);
        $cuerpo = substr($contenido, $tamanoCabecera);
        $lineas = preg_split('/\r\n|\n|\r/', trim($cabeceraBruta)) ?: [];
        $estado = 0;
        $cabeceras = [];
        foreach ($lineas as $linea) {
            if (preg_match('#^HTTP/\S+\s+(\d{3})#', $linea, $coincidencia) === 1) {
                $estado = (int) $coincidencia[1];
                $cabeceras = [];
                continue;
            }
            $posicion = strpos($linea, ':');
            if ($posicion === false) {
                continue;
            }
            $nombre = strtolower(trim(substr($linea, 0, $posicion)));
            $valor = trim(substr($linea, $posicion + 1));
            $cabeceras[$nombre] = $valor;
        }

        return [
            'status' => $estado,
            'cabeceras' => $cabeceras,
            'cuerpo' => $cuerpo,
            'json' => json_decode($cuerpo, true),
        ];
    }
}

final class RelojFijo implements Reloj
{
    public function __construct(private DateTimeImmutable $momento)
    {
    }

    public function ahora(): DateTimeImmutable
    {
        return $this->momento;
    }

    public function fijar(DateTimeImmutable $momento): void
    {
        $this->momento = $momento;
    }

    public static function utc(string $fecha): DateTimeImmutable
    {
        return new DateTimeImmutable($fecha, new \DateTimeZone('UTC'));
    }
}

final class NotificadorRegistro implements Notificador
{
    /** @var list<SolicitudGuardada> */
    public array $recibidas = [];

    public function notificar(SolicitudGuardada $solicitud): void
    {
        $this->recibidas[] = $solicitud;
    }
}

final class NotificadorQueFalla implements Notificador
{
    public function notificar(SolicitudGuardada $solicitud): void
    {
        throw new RuntimeException(
            'fallo de aviso para Ana Pérez al 3000000000: Quiero una página para mi tienda.',
        );
    }
}
