<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Pharos\Formulario\ControladorSolicitud;
use Pharos\Formulario\NotificadorNulo;
use Pharos\Formulario\Respuesta;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use RuntimeException;
use stdClass;

/**
 * Pasa por el servidor la lista de casos que comparte con
 * contrato-vigentes.spec.ts: una diferencia entre los dos validadores hace
 * fallar una de las dos pruebas.
 */
final class ContratoVigentesTest extends TestCase
{
    private const DOCUMENTOS = ['terminos', 'datos-personales'];

    private const CASILLAS = ['terminos', 'datos', 'publicidad'];

    private const POSICIONES = ['primera' => 0, 'segunda' => 1, 'última' => 2];

    private string $ruta;

    protected function setUp(): void
    {
        Soporte::limpiarBase();
        $this->ruta = sys_get_temp_dir() . '/sitio-contrato-' . bin2hex(random_bytes(4)) . '.json';
    }

    protected function tearDown(): void
    {
        if (is_file($this->ruta)) {
            unlink($this->ruta);
        }
    }

    // Sin decodificar como arreglo, para que {} y [] sigan siendo distintos.
    private static function contrato(): stdClass
    {
        $contenido = file_get_contents(__DIR__ . '/fixtures/contrato-vigentes.json');
        if ($contenido === false) {
            throw new RuntimeException('No se pudo leer contrato-vigentes.json');
        }

        return json_decode($contenido, false, 512, JSON_THROW_ON_ERROR);
    }

    public function testElContratoTieneExactamenteLasCincoSeccionesYNingunaListaVacia(): void
    {
        $secciones = (array) self::contrato();
        ksort($secciones);
        $this->assertSame(['casillas', 'etiquetas', 'ids', 'servicios', 'versiones'], array_keys($secciones));
        foreach ($secciones as $nombre => $seccion) {
            $grupos = (array) $seccion;
            ksort($grupos);
            $this->assertSame(['invalidos', 'validos'], array_keys($grupos), $nombre);
            $this->assertNotEmpty($grupos['validos'], $nombre);
            $this->assertNotEmpty($grupos['invalidos'], $nombre);
        }
    }

    /**
     * @param array<string, mixed> $vigentes
     * @param array<string, mixed> $payload
     * @return array{resultado: Respuesta, lineas: list<string>}
     */
    private function enviar(array $vigentes, array $payload): array
    {
        file_put_contents($this->ruta, json_encode($vigentes, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
        $config = Soporte::config();
        $config['vigentes'] = $this->ruta;
        $controlador = new ControladorSolicitud(
            $config,
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorNulo(),
        );
        $cuerpo = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        return Soporte::capturarLog(
            static fn (): Respuesta => $controlador->manejar(Soporte::servidorValido(), $cuerpo),
        );
    }

    /**
     * @return array<string, mixed>
     */
    private static function payloadInvalido(): array
    {
        return array_merge(Soporte::payload(), ['nombre' => '', 'telefono' => 'x']);
    }

    /**
     * @param array<string, mixed> $vigentes
     * @param array<string, mixed> $payload
     */
    private function afirmarAceptado(array $vigentes, array $payload): void
    {
        $envio = $this->enviar($vigentes, $payload);

        $this->assertSame(201, $envio['resultado']->estado, json_encode($envio['resultado']->cuerpo));
        $this->assertSame([], $envio['lineas']);
        $this->assertSame(1, Soporte::contar('solicitudes'));
        $this->assertSame(1, Soporte::contar('consentimientos'));
    }

    /**
     * El rechazo por vigentes.json sale antes de validar el envío: da igual
     * que este sea válido o no.
     *
     * @param array<string, mixed> $vigentes
     * @param array<string, mixed> $payloadValido
     */
    private function afirmarRechazado(array $vigentes, array $payloadValido): void
    {
        $envios = ['envío válido' => $payloadValido, 'envío inválido' => self::payloadInvalido()];
        foreach ($envios as $nombre => $payload) {
            $envio = $this->enviar($vigentes, $payload);

            $this->assertSame(500, $envio['resultado']->estado, $nombre);
            $this->assertSame(['error' => 'interno'], $envio['resultado']->cuerpo, $nombre);
            $this->assertSame(['solicitud: error interno'], $envio['lineas'], $nombre);
            $this->assertSame(0, Soporte::contar('solicitudes'), $nombre);
            $this->assertSame(0, Soporte::contar('consentimientos'), $nombre);
        }
    }

    public function testElEnvioInvalidoDeLaPruebaDa422ConVigentesBuenos(): void
    {
        $envio = $this->enviar(Soporte::vigentes(), self::payloadInvalido());

        $this->assertSame(422, $envio['resultado']->estado);
        $this->assertSame(0, Soporte::contar('solicitudes'));
    }

    /**
     * @param list<string|int> $variantes
     * @return iterable<string, array{string|int, mixed}>
     */
    private static function casos(string $seccion, string $grupo, array $variantes): iterable
    {
        foreach (self::contrato()->{$seccion}->{$grupo} as $entrada) {
            foreach ($variantes as $nombre => $variante) {
                $etiqueta = is_string($nombre) ? $nombre : $variante;
                yield "{$entrada->caso}, {$etiqueta}" => [$variante, $entrada->valor];
            }
        }
    }

    public static function versionesValidas(): iterable
    {
        return self::casos('versiones', 'validos', self::DOCUMENTOS);
    }

    public static function versionesInvalidas(): iterable
    {
        return self::casos('versiones', 'invalidos', self::DOCUMENTOS);
    }

    /**
     * @return array{array<string, mixed>, array<string, mixed>}
     */
    private static function conVersion(string $documento, mixed $version): array
    {
        $vigentes = Soporte::vigentes();
        $vigentes['documentos'][$documento]['version'] = $version;
        $payload = Soporte::payload();
        $payload['documentos'][$documento] = $version;

        return [$vigentes, $payload];
    }

    #[DataProvider('versionesValidas')]
    public function testVersionValidaSeGuardaConEseNumero(string $documento, mixed $version): void
    {
        $this->afirmarAceptado(...self::conVersion($documento, $version));

        $columna = $documento === 'terminos' ? 'terminos_version' : 'datos_version';
        $guardada = Soporte::pdoAdmin()->query("SELECT {$columna} FROM consentimientos")->fetchColumn();
        $this->assertSame($version, (int) $guardada);
    }

    #[DataProvider('versionesInvalidas')]
    public function testVersionInvalidaDa500YNoGuardaNada(string $documento, mixed $version): void
    {
        $this->afirmarRechazado(...self::conVersion($documento, $version));
    }

    public static function casillasValidas(): iterable
    {
        return self::casos('casillas', 'validos', self::CASILLAS);
    }

    public static function casillasInvalidas(): iterable
    {
        return self::casos('casillas', 'invalidos', self::CASILLAS);
    }

    /**
     * @return array{array<string, mixed>, array<string, mixed>}
     */
    private static function conCasilla(string $clave, mixed $texto): array
    {
        $vigentes = Soporte::vigentes();
        $vigentes['casillas'][$clave] = $texto;
        $payload = Soporte::payload();
        $payload['textos'][$clave] = $texto;

        return [$vigentes, $payload];
    }

    #[DataProvider('casillasValidas')]
    public function testCasillaValidaSeGuardaConEseTexto(string $clave, mixed $texto): void
    {
        $this->afirmarAceptado(...self::conCasilla($clave, $texto));

        $guardado = Soporte::pdoAdmin()->query("SELECT {$clave}_texto FROM consentimientos")->fetchColumn();
        $this->assertSame($texto, $guardado);
    }

    #[DataProvider('casillasInvalidas')]
    public function testCasillaInvalidaDa500YNoGuardaNada(string $clave, mixed $texto): void
    {
        $this->afirmarRechazado(...self::conCasilla($clave, $texto));
    }

    public static function serviciosValidos(): iterable
    {
        return self::casos('servicios', 'validos', ['lista completa']);
    }

    public static function serviciosInvalidos(): iterable
    {
        return self::casos('servicios', 'invalidos', ['lista completa']);
    }

    #[DataProvider('serviciosValidos')]
    public function testServiciosValidosSeAceptan(string $variante, mixed $servicios): void
    {
        $vigentes = Soporte::vigentes();
        $vigentes['servicios'] = $servicios;
        $payload = Soporte::payload();
        $payload['servicio'] = array_key_first((array) $servicios);

        $this->afirmarAceptado($vigentes, $payload);
    }

    #[DataProvider('serviciosInvalidos')]
    public function testServiciosInvalidosDan500YNoGuardanNada(string $variante, mixed $servicios): void
    {
        $vigentes = Soporte::vigentes();
        $vigentes['servicios'] = $servicios;
        // 'pqr' es un servicio fijo: el envío es válido sin importar la lista.
        $payload = array_merge(Soporte::payload(), ['servicio' => 'pqr']);

        $this->afirmarRechazado($vigentes, $payload);
    }

    public static function idsValidos(): iterable
    {
        return self::casos('ids', 'validos', self::POSICIONES);
    }

    public static function idsInvalidos(): iterable
    {
        return self::casos('ids', 'invalidos', self::POSICIONES);
    }

    /**
     * Tres servicios válidos con la entrada pedida cambiada por la que se prueba.
     *
     * @return array<string, mixed>
     */
    private static function vigentesConEntrada(int $indice, string $id, mixed $etiqueta): array
    {
        $entradas = [['uno', 'Uno'], ['dos', 'Dos'], ['tres', 'Tres']];
        $entradas[$indice] = [$id, $etiqueta];
        $vigentes = Soporte::vigentes();
        $vigentes['servicios'] = array_column($entradas, 1, 0);

        return $vigentes;
    }

    #[DataProvider('idsValidos')]
    public function testIdValidoSeGuarda(int $indice, mixed $id): void
    {
        $payload = array_merge(Soporte::payload(), ['servicio' => $id]);

        $this->afirmarAceptado(self::vigentesConEntrada($indice, $id, 'Etiqueta'), $payload);

        $guardado = Soporte::pdoAdmin()->query('SELECT servicio FROM solicitudes')->fetchColumn();
        $this->assertSame($id, $guardado);
    }

    #[DataProvider('idsInvalidos')]
    public function testIdInvalidoDa500YNoGuardaNada(int $indice, mixed $id): void
    {
        $payload = array_merge(Soporte::payload(), ['servicio' => 'pqr']);

        $this->afirmarRechazado(self::vigentesConEntrada($indice, $id, 'Etiqueta'), $payload);
    }

    public static function etiquetasValidas(): iterable
    {
        return self::casos('etiquetas', 'validos', self::POSICIONES);
    }

    public static function etiquetasInvalidas(): iterable
    {
        return self::casos('etiquetas', 'invalidos', self::POSICIONES);
    }

    #[DataProvider('etiquetasValidas')]
    public function testEtiquetaValidaSeAcepta(int $indice, mixed $etiqueta): void
    {
        $payload = array_merge(Soporte::payload(), ['servicio' => 'objetivo']);

        $this->afirmarAceptado(self::vigentesConEntrada($indice, 'objetivo', $etiqueta), $payload);
    }

    #[DataProvider('etiquetasInvalidas')]
    public function testEtiquetaInvalidaDa500YNoGuardaNada(int $indice, mixed $etiqueta): void
    {
        $payload = array_merge(Soporte::payload(), ['servicio' => 'pqr']);

        $this->afirmarRechazado(self::vigentesConEntrada($indice, 'objetivo', $etiqueta), $payload);
    }
}
