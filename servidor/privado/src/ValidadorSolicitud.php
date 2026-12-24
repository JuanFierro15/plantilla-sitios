<?php

declare(strict_types=1);

namespace Pharos\Formulario;

final class ValidadorSolicitud
{
    public const FORMA_ID_SERVICIO = '/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/D';

    private const SERVICIOS_FIJOS = ['pqr', 'datos-personales'];

    private const PERMITIDAS_ARRIBA = [
        'nombre',
        'telefono',
        'servicio',
        'mensaje',
        'casillas',
        'documentos',
        'textos',
        'pagina',
        'sitio_web',
    ];

    private const PERMITIDAS_CASILLAS = ['terminos', 'datos', 'publicidad'];

    private const PERMITIDAS_DOCUMENTOS = ['terminos', 'datos-personales'];

    private const PERMITIDAS_TEXTOS = ['terminos', 'datos', 'publicidad'];

    private const MSG_TERMINOS = 'Marca la casilla de Términos y condiciones para continuar.';

    private const MSG_DATOS = 'Marca la casilla de tratamiento de datos para continuar.';

    private const MSG_RECARGA = 'Recarga la página: el documento cambió.';

    /**
     * @param array<string, mixed> $vigentes
     * @param list<string> $origenes
     */
    public function __construct(
        private readonly array $vigentes,
        private readonly array $origenes,
    ) {
    }

    /**
     * @param array<string, mixed> $datos
     * @return array{errores: array<string, string>, limpio: array<string, mixed>}
     */
    public function validar(array $datos): array
    {
        $errores = [];
        $limpio = [];

        foreach ($datos as $clave => $valor) {
            if (!in_array((string) $clave, self::PERMITIDAS_ARRIBA, true)) {
                $errores[(string) $clave] = 'Campo no permitido';
            }
        }

        $this->validarCasillas($datos, $errores, $limpio);
        $this->validarDocumentos($datos, $errores);
        $this->validarTextos($datos, $errores);
        $this->validarNombre($datos, $errores, $limpio);
        $this->validarTelefono($datos, $errores, $limpio);
        $this->validarServicio($datos, $errores, $limpio);
        $this->validarMensaje($datos, $errores, $limpio);
        $this->validarPagina($datos, $errores, $limpio);

        return ['errores' => $errores, 'limpio' => $limpio];
    }

    /**
     * @param array<string, mixed> $datos
     * @param array<string, string> $errores
     * @param array<string, mixed> $limpio
     */
    private function validarCasillas(array $datos, array &$errores, array &$limpio): void
    {
        $casillas = array_key_exists('casillas', $datos) ? $datos['casillas'] : null;
        if (!is_array($casillas)) {
            $errores['casillas.terminos'] = self::MSG_TERMINOS;
            $errores['casillas.datos'] = self::MSG_DATOS;
            $errores['casillas.publicidad'] = 'Indica si quieres recibir novedades y promociones.';

            return;
        }
        foreach ($casillas as $clave => $valor) {
            if (!in_array((string) $clave, self::PERMITIDAS_CASILLAS, true)) {
                $errores['casillas.' . $clave] = 'Campo no permitido';
            }
        }
        if (!array_key_exists('terminos', $casillas) || $casillas['terminos'] !== true) {
            $errores['casillas.terminos'] = self::MSG_TERMINOS;
        }
        if (!array_key_exists('datos', $casillas) || $casillas['datos'] !== true) {
            $errores['casillas.datos'] = self::MSG_DATOS;
        }
        if (!array_key_exists('publicidad', $casillas) || !is_bool($casillas['publicidad'])) {
            $errores['casillas.publicidad'] = 'Indica si quieres recibir novedades y promociones.';
        } else {
            $limpio['publicidad'] = $casillas['publicidad'];
        }
    }

    /**
     * @param array<string, mixed> $datos
     * @param array<string, string> $errores
     */
    private function validarDocumentos(array $datos, array &$errores): void
    {
        $documentos = array_key_exists('documentos', $datos) ? $datos['documentos'] : null;
        if (!is_array($documentos)) {
            $errores['documentos.terminos'] = 'Este campo es obligatorio.';
            $errores['documentos.datos-personales'] = 'Este campo es obligatorio.';

            return;
        }
        foreach ($documentos as $clave => $valor) {
            if (!in_array((string) $clave, self::PERMITIDAS_DOCUMENTOS, true)) {
                $errores['documentos.' . $clave] = 'Campo no permitido';
            }
        }
        foreach (self::PERMITIDAS_DOCUMENTOS as $documento) {
            $ruta = 'documentos.' . $documento;
            if (!array_key_exists($documento, $documentos)) {
                $errores[$ruta] = 'Este campo es obligatorio.';
                continue;
            }
            $valor = $documentos[$documento];
            $esperada = $this->vigentes['documentos'][$documento]['version'] ?? null;
            if (!is_int($valor) || $esperada === null || $valor !== $esperada) {
                $errores[$ruta] = self::MSG_RECARGA;
            }
        }
    }

    /**
     * @param array<string, mixed> $datos
     * @param array<string, string> $errores
     */
    private function validarTextos(array $datos, array &$errores): void
    {
        $textos = array_key_exists('textos', $datos) ? $datos['textos'] : null;
        if (!is_array($textos)) {
            $errores['textos.terminos'] = 'Este campo es obligatorio.';
            $errores['textos.datos'] = 'Este campo es obligatorio.';
            $errores['textos.publicidad'] = 'Este campo es obligatorio.';

            return;
        }
        foreach ($textos as $clave => $valor) {
            if (!in_array((string) $clave, self::PERMITIDAS_TEXTOS, true)) {
                $errores['textos.' . $clave] = 'Campo no permitido';
            }
        }
        foreach (self::PERMITIDAS_TEXTOS as $clave) {
            $ruta = 'textos.' . $clave;
            if (!array_key_exists($clave, $textos)) {
                $errores[$ruta] = 'Este campo es obligatorio.';
                continue;
            }
            $esperado = $this->vigentes['casillas'][$clave] ?? null;
            if (!is_string($textos[$clave]) || $esperado === null || $textos[$clave] !== $esperado) {
                $errores[$ruta] = self::MSG_RECARGA;
            }
        }
    }

    /**
     * @param array<string, mixed> $datos
     * @param array<string, string> $errores
     * @param array<string, mixed> $limpio
     */
    private function validarNombre(array $datos, array &$errores, array &$limpio): void
    {
        if (!array_key_exists('nombre', $datos)) {
            $errores['nombre'] = 'Escribe tu nombre.';

            return;
        }
        $valor = $datos['nombre'];
        if (!is_string($valor)) {
            $errores['nombre'] = 'Escribe tu nombre como texto.';

            return;
        }
        if ($this->tieneControl($valor, false)) {
            $errores['nombre'] = 'El nombre tiene caracteres no permitidos.';

            return;
        }
        $nombre = trim($valor);
        $largo = mb_strlen($nombre, 'UTF-8');
        if ($largo < 2 || $largo > 120) {
            $errores['nombre'] = 'El nombre debe tener entre 2 y 120 caracteres.';

            return;
        }
        $limpio['nombre'] = $nombre;
    }

    /**
     * @param array<string, mixed> $datos
     * @param array<string, string> $errores
     * @param array<string, mixed> $limpio
     */
    private function validarTelefono(array $datos, array &$errores, array &$limpio): void
    {
        if (!array_key_exists('telefono', $datos)) {
            $errores['telefono'] = 'Escribe tu teléfono.';

            return;
        }
        $valor = $datos['telefono'];
        if (!is_string($valor)) {
            $errores['telefono'] = 'Escribe tu teléfono como texto.';

            return;
        }
        $telefono = str_replace([' ', '-', '.', '(', ')'], '', $valor);
        if (preg_match('/^\+?[0-9]{7,15}$/D', $telefono) !== 1) {
            $errores['telefono'] = 'Escribe un teléfono válido, por ejemplo 300 000 0000.';

            return;
        }
        $limpio['telefono'] = $telefono;
    }

    /**
     * @param array<string, mixed> $datos
     * @param array<string, string> $errores
     * @param array<string, mixed> $limpio
     */
    private function validarServicio(array $datos, array &$errores, array &$limpio): void
    {
        if (!array_key_exists('servicio', $datos)) {
            $errores['servicio'] = 'Elige un servicio.';

            return;
        }
        $valor = $datos['servicio'];
        $servicios = $this->vigentes['servicios'] ?? null;
        $delCliente = is_string($valor)
            && preg_match(self::FORMA_ID_SERVICIO, $valor) === 1
            && is_array($servicios)
            && array_key_exists($valor, $servicios);
        if (!in_array($valor, self::SERVICIOS_FIJOS, true) && !$delCliente) {
            $errores['servicio'] = 'Elige un servicio válido.';

            return;
        }
        $limpio['servicio'] = $valor;
        if ($valor === 'pqr') {
            $limpio['tipo'] = 'pqr';
        } elseif ($valor === 'datos-personales') {
            $limpio['tipo'] = 'datos-personales';
        } else {
            $limpio['tipo'] = 'cotizacion';
        }
    }

    /**
     * @param array<string, mixed> $datos
     * @param array<string, string> $errores
     * @param array<string, mixed> $limpio
     */
    private function validarMensaje(array $datos, array &$errores, array &$limpio): void
    {
        $requiere = isset($limpio['servicio'])
            && in_array($limpio['servicio'], ['pqr', 'datos-personales'], true);
        $existe = array_key_exists('mensaje', $datos);
        $valor = $existe ? $datos['mensaje'] : null;
        if ($valor !== null && !is_string($valor)) {
            $errores['mensaje'] = 'Escribe tu mensaje como texto.';

            return;
        }
        $crudo = is_string($valor) ? $valor : '';
        if ($this->tieneControl($crudo, true)) {
            $errores['mensaje'] = 'El mensaje tiene caracteres no permitidos.';

            return;
        }
        $mensaje = trim($crudo);
        $largo = mb_strlen($mensaje, 'UTF-8');
        if ($largo > 2000) {
            $errores['mensaje'] = 'El mensaje no puede pasar de 2000 caracteres.';

            return;
        }
        if ($requiere && $largo < 10) {
            $errores['mensaje'] = 'Cuéntanos más: el mensaje debe tener al menos 10 caracteres.';

            return;
        }
        $limpio['mensaje'] = $mensaje === '' ? null : $mensaje;
    }

    /**
     * @param array<string, mixed> $datos
     * @param array<string, string> $errores
     * @param array<string, mixed> $limpio
     */
    private function validarPagina(array $datos, array &$errores, array &$limpio): void
    {
        if (!array_key_exists('pagina', $datos)) {
            $errores['pagina'] = 'Este campo es obligatorio.';

            return;
        }
        $valor = $datos['pagina'];
        if (!is_string($valor)) {
            $errores['pagina'] = 'La dirección de la página no es válida.';

            return;
        }
        if (mb_strlen($valor, 'UTF-8') > 500) {
            $errores['pagina'] = 'La dirección de la página no puede pasar de 500 caracteres.';

            return;
        }
        $valida = false;
        foreach ($this->origenes as $origen) {
            if (is_string($origen) && str_starts_with($valor, rtrim($origen, '/') . '/')) {
                $valida = true;
                break;
            }
        }
        if (!$valida) {
            $errores['pagina'] = 'La dirección de la página no es válida.';

            return;
        }
        $limpio['pagina'] = $valor;
    }

    private function tieneControl(string $texto, bool $permitirSaltosYTabs): bool
    {
        $patron = $permitirSaltosYTabs
            ? '/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\x{80}-\x{9F}]/u'
            : '/[\x00-\x1F\x7F\x{80}-\x{9F}]/u';

        return preg_match($patron, $texto) === 1;
    }
}
