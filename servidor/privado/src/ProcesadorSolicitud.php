<?php

declare(strict_types=1);

namespace Pharos\Formulario;

use DateTimeZone;
use PDO;
use PDOException;
use Throwable;

final class ProcesadorSolicitud
{
    private const METODO = 'formulario web, casillas sin marcar por defecto';

    private readonly LimiteEnvios $limite;

    private readonly ValidadorSolicitud $validador;

    private readonly RegistroSolicitudes $registro;

    /**
     * @param array<string, mixed> $config
     * @param array<string, mixed> $vigentes
     */
    public function __construct(
        private readonly PDO $pdo,
        array $config,
        private readonly array $vigentes,
        private readonly Reloj $reloj,
        private readonly Notificador $notificador,
    ) {
        $this->limite = new LimiteEnvios(
            $this->pdo,
            (string) $config['sal_ip'],
            (int) $config['limite_por_hora'],
        );
        $this->validador = new ValidadorSolicitud(
            $this->vigentes,
            array_values((array) $config['origenes']),
        );
        $this->registro = new RegistroSolicitudes(
            $this->pdo,
            (string) $config['prefijo_radicado'],
        );
    }

    /**
     * @param array<string, mixed> $datos
     */
    public function procesar(array $datos, string $ip, string $userAgent): Respuesta
    {
        $huella = $this->limite->huella($ip);
        $this->limite->bloquear($huella);
        try {
            $resultado = $this->registrar($datos, $huella, $ip, $userAgent);
        } finally {
            $this->limite->liberar($huella);
        }
        if ($resultado instanceof Respuesta) {
            return $resultado;
        }

        // Ya sin el candado: un correo lento no frena los demás envíos.
        try {
            $this->notificador->notificar($resultado);
        } catch (Throwable $excepcion) {
            error_log('solicitud: fallo el aviso de la solicitud ' . $resultado->radicado);
        }

        return new Respuesta(201, [
            'radicado' => $resultado->radicado,
            'fecha' => $resultado->fecha->format('Y-m-d\TH:i:sP'),
        ]);
    }

    /**
     * Cuenta, valida y guarda. Se llama con el candado de la IP tomado.
     *
     * @param array<string, mixed> $datos
     * @return Respuesta|SolicitudGuardada la respuesta si no se guardó nada que avisar
     */
    private function registrar(
        array $datos,
        string $huella,
        string $ip,
        string $userAgent,
    ): Respuesta|SolicitudGuardada {
        $ahora = $this->reloj->ahora()->setTimezone(new DateTimeZone('UTC'));
        $estado = $this->limite->estado($huella, $ahora);
        if (!$estado['permitido']) {
            return new Respuesta(
                429,
                ['error' => 'limite'],
                ['Retry-After' => (string) $estado['espera']],
            );
        }

        // limpiar() va solo en los envíos que se anotan: los que fallan la validación
        // no cuentan para el límite y podrían repetirla sin tope.
        if (array_key_exists('sitio_web', $datos) && $datos['sitio_web'] !== '') {
            $this->limite->limpiar($ahora);
            $this->pdo->beginTransaction();
            try {
                $this->limite->anotar($huella, $ahora);
                $this->pdo->commit();
            } catch (Throwable $excepcion) {
                $this->deshacer();
                throw $excepcion;
            }

            return new Respuesta(422, ['error' => 'rechazado']);
        }

        $validacion = $this->validador->validar($datos);
        if ($validacion['errores'] !== []) {
            return new Respuesta(
                422,
                ['error' => 'validacion', 'campos' => $validacion['errores']],
            );
        }

        $limpio = $validacion['limpio'];
        $fechaBogota = $ahora->setTimezone(new DateTimeZone('America/Bogota'));
        $creadoUtc = $ahora->format('Y-m-d H:i:s');

        $this->limite->limpiar($ahora);
        $this->pdo->beginTransaction();
        try {
            $radicado = $this->registro->siguienteRadicado($fechaBogota);
            $this->registro->guardarSolicitud([
                'radicado' => $radicado,
                'creada_utc' => $creadoUtc,
                'tipo' => $limpio['tipo'],
                'servicio' => $limpio['servicio'],
                'nombre' => $limpio['nombre'],
                'telefono' => $limpio['telefono'],
                'mensaje' => $limpio['mensaje'],
            ]);
            $this->registro->guardarConsentimiento([
                'radicado' => $radicado,
                'creado_utc' => $creadoUtc,
                'ip' => $ip,
                'user_agent' => mb_substr($userAgent, 0, 500, 'UTF-8'),
                'pagina_url' => $limpio['pagina'],
                'terminos_version' => (int) $this->vigentes['documentos']['terminos']['version'],
                'terminos_huella' => (string) $this->vigentes['documentos']['terminos']['huella'],
                'terminos_texto' => (string) $this->vigentes['casillas']['terminos'],
                'datos_version' => (int) $this->vigentes['documentos']['datos-personales']['version'],
                'datos_huella' => (string) $this->vigentes['documentos']['datos-personales']['huella'],
                'datos_texto' => (string) $this->vigentes['casillas']['datos'],
                'obligatorias_marcadas' => 1,
                'publicidad' => $limpio['publicidad'] ? 1 : 0,
                'publicidad_texto' => (string) $this->vigentes['casillas']['publicidad'],
                'metodo' => self::METODO,
            ]);
            $this->limite->anotar($huella, $ahora);
            $this->pdo->commit();
        } catch (Throwable $excepcion) {
            $this->deshacer();
            throw $excepcion;
        }

        $etiquetaServicio = $this->vigentes['servicios'][$limpio['servicio']] ?? null;

        return new SolicitudGuardada(
            $radicado,
            $fechaBogota,
            $limpio['tipo'],
            $limpio['servicio'],
            $limpio['nombre'],
            $limpio['telefono'],
            $limpio['mensaje'],
            $etiquetaServicio,
        );
    }

    private function deshacer(): void
    {
        try {
            $this->pdo->rollBack();
        } catch (PDOException) {
            // Con la conexión caída MySQL ya deshace, y debe salir el error original.
        }
    }
}
