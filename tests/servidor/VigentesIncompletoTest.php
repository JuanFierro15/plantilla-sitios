<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Closure;
use Pharos\Formulario\ControladorSolicitud;
use Pharos\Formulario\NotificadorNulo;
use Pharos\Formulario\Respuesta;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class VigentesIncompletoTest extends TestCase
{
    private string $ruta;

    protected function setUp(): void
    {
        Soporte::limpiarBase();
        $this->ruta = sys_get_temp_dir() . '/pharos-vigentes-' . bin2hex(random_bytes(4)) . '.json';
    }

    protected function tearDown(): void
    {
        if (is_file($this->ruta)) {
            unlink($this->ruta);
        }
    }

    /**
     * @param array<string, mixed> $vigentes
     * @return array{resultado: Respuesta, lineas: list<string>}
     */
    private function enviarCon(array $vigentes, array $cambios = []): array
    {
        file_put_contents($this->ruta, json_encode($vigentes, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR));
        $config = Soporte::config();
        $config['vigentes'] = $this->ruta;
        $controlador = new ControladorSolicitud(
            $config,
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorNulo(),
        );
        $payload = array_merge(Soporte::payload(), $cambios);
        $cuerpo = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        return Soporte::capturarLog(
            static fn (): Respuesta => $controlador->manejar(Soporte::servidorValido(), $cuerpo),
        );
    }

    /**
     * @return array<string, array{Closure}>
     */
    public static function incompletos(): array
    {
        $casos = [];
        foreach (['terminos', 'datos-personales'] as $doc) {
            $casos["sin {$doc}"] = [static function (array &$v) use ($doc): void {
                unset($v['documentos'][$doc]);
            }];
            $casos["{$doc} sin huella"] = [static function (array &$v) use ($doc): void {
                unset($v['documentos'][$doc]['huella']);
            }];
            $casos["{$doc} sin version"] = [static function (array &$v) use ($doc): void {
                unset($v['documentos'][$doc]['version']);
            }];
            $huellas = [
                '63 caracteres' => str_repeat('a', 63),
                '65 caracteres' => str_repeat('a', 65),
                'mayúscula' => str_repeat('A', 64),
                'no hexadecimal' => str_repeat('g', 64),
                'con salto final' => str_repeat('a', 64) . "\n",
            ];
            foreach ($huellas as $nombre => $huella) {
                $casos["{$doc} huella {$nombre}"] = [static function (array &$v) use ($doc, $huella): void {
                    $v['documentos'][$doc]['huella'] = $huella;
                }];
            }
            foreach (['0' => 0, 'texto' => '1'] as $nombre => $version) {
                $casos["{$doc} version {$nombre}"] = [static function (array &$v) use ($doc, $version): void {
                    $v['documentos'][$doc]['version'] = $version;
                }];
            }
        }
        foreach (['terminos', 'datos', 'publicidad'] as $casilla) {
            $casos["sin casilla {$casilla}"] = [static function (array &$v) use ($casilla): void {
                unset($v['casillas'][$casilla]);
            }];
            foreach (['vacía' => '', 'numérica' => 7] as $nombre => $valor) {
                $casos["casilla {$casilla} {$nombre}"] = [static function (array &$v) use ($casilla, $valor): void {
                    $v['casillas'][$casilla] = $valor;
                }];
            }
        }

        return $casos;
    }

    #[DataProvider('incompletos')]
    public function testVigentesIncompletoDa500YNoGuardaNada(Closure $romper): void
    {
        $vigentes = Soporte::vigentes();
        $romper($vigentes);

        $envio = $this->enviarCon($vigentes);

        $this->assertSame(500, $envio['resultado']->estado, json_encode($envio['resultado']->cuerpo));
        $this->assertSame(['error' => 'interno'], $envio['resultado']->cuerpo);
        $this->assertSame(['solicitud: error interno'], $envio['lineas']);
        $this->assertSame(0, Soporte::contar('solicitudes'));
        $this->assertSame(0, Soporte::contar('consentimientos'));
    }

    public function testHuellaDe65CaracteresSeRechazaAntesDeValidarElEnvio(): void
    {
        $invalido = ['nombre' => ''];
        $this->assertSame(422, $this->enviarCon(Soporte::vigentes(), $invalido)['resultado']->estado);

        // Con un envío inválido no se llega a la base, que también la rechazaría.
        foreach (['terminos', 'datos-personales'] as $doc) {
            foreach (['z' . str_repeat('a', 64), str_repeat('a', 64) . 'z'] as $huella) {
                $vigentes = Soporte::vigentes();
                $vigentes['documentos'][$doc]['huella'] = $huella;

                $envio = $this->enviarCon($vigentes, $invalido);

                $this->assertSame(500, $envio['resultado']->estado, "{$doc}: {$huella}");
                $this->assertSame(['error' => 'interno'], $envio['resultado']->cuerpo);
            }
        }
    }

    public function testDocumentosYCasillasDeMasSeAceptan(): void
    {
        $vigentes = Soporte::vigentes();
        $vigentes['documentos']['otro-documento'] = ['version' => 0];
        $vigentes['casillas']['otra'] = '';

        $envio = $this->enviarCon($vigentes);

        $this->assertSame(201, $envio['resultado']->estado, json_encode($envio['resultado']->cuerpo));
        $this->assertSame(1, Soporte::contar('solicitudes'));
        $this->assertSame(1, Soporte::contar('consentimientos'));
    }
}
