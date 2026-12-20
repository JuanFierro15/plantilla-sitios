<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Closure;
use Pharos\Formulario\ControladorSolicitud;
use Pharos\Formulario\NotificadorNulo;
use Pharos\Formulario\Respuesta;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class ConfiguracionTest extends TestCase
{
    /**
     * Pide con GET: si la configuración pasa, responde 405 sin tocar la base.
     *
     * @param Closure(array<string, mixed>): array<string, mixed> $cambiar
     * @return array{resultado: Respuesta, lineas: list<string>}
     */
    private function pedir(Closure $cambiar): array
    {
        $controlador = new ControladorSolicitud(
            $cambiar(Soporte::config()),
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorNulo(),
        );

        return Soporte::capturarLog(
            static fn (): Respuesta => $controlador->manejar(['REQUEST_METHOD' => 'GET'], ''),
        );
    }

    /**
     * @return array<string, array{string, Closure}>
     */
    public static function invalidas(): array
    {
        $poner = static fn (string $clave, mixed $valor): Closure =>
            static function (array $c) use ($clave, $valor): array {
                $c[$clave] = $valor;

                return $c;
            };
        $quitar = static fn (string $clave): Closure =>
            static function (array $c) use ($clave): array {
                unset($c[$clave]);

                return $c;
            };

        return [
            'origenes vacío' => ['origenes', $poner('origenes', [])],
            'origenes texto suelto' => ['origenes', $poner('origenes', 'https://pharos.example')],
            'origenes sin clave' => ['origenes', $quitar('origenes')],
            'origen barra sola' => ['origenes', $poner('origenes', ['/'])],
            'origen vacío' => ['origenes', $poner('origenes', [''])],
            'origen sin esquema' => ['origenes', $poner('origenes', ['//otro.example'])],
            'origen con ruta' => ['origenes', $poner('origenes', ['https://pharos.example/ruta'])],
            'origen con ?@' => ['origenes', $poner('origenes', ['https://pharos.example?@otro.example'])],
            'origen con barra invertida' => ['origenes', $poner('origenes', ['https:\\\\pharos.example'])],
            'origen con espacio final' => ['origenes', $poner('origenes', ['https://pharos.example '])],
            'origen no texto' => ['origenes', $poner('origenes', [5])],
            'segundo origen malo' => ['origenes', $poner('origenes', ['https://pharos.example', '/'])],
            'límite cero' => ['limite_por_hora', $poner('limite_por_hora', 0)],
            'límite negativo' => ['limite_por_hora', $poner('limite_por_hora', -1)],
            'límite texto' => ['limite_por_hora', $poner('limite_por_hora', '5')],
            'límite sin clave' => ['limite_por_hora', $quitar('limite_por_hora')],
            'sal vacía' => ['sal_ip', $poner('sal_ip', '')],
            'sal de 15' => ['sal_ip', $poner('sal_ip', str_repeat('s', 15))],
            'sal del ejemplo' => ['sal_ip', $poner('sal_ip', 'cambia-esta-sal-por-una-cadena-larga-y-aleatoria')],
            'sal no texto' => ['sal_ip', $poner('sal_ip', 1234567890123456)],
            'sal sin clave' => ['sal_ip', $quitar('sal_ip')],
        ];
    }

    #[DataProvider('invalidas')]
    public function testConfiguracionInvalidaRespondeInternoYNombraLaClave(string $clave, Closure $cambiar): void
    {
        $envio = $this->pedir($cambiar);

        $this->assertSame(500, $envio['resultado']->estado);
        $this->assertSame(['error' => 'interno'], $envio['resultado']->cuerpo);
        $this->assertSame(
            ["solicitud: configuracion invalida: La clave '{$clave}' de la configuración no es válida."],
            $envio['lineas'],
        );
    }

    public function testValoresLimiteValidosPasan(): void
    {
        $envio = $this->pedir(static function (array $c): array {
            $c['origenes'] = ['https://pharos.example:8443/', 'http://localhost:4321'];
            $c['limite_por_hora'] = 1;
            $c['sal_ip'] = str_repeat('s', 16);

            return $c;
        });

        $this->assertSame(405, $envio['resultado']->estado);
        $this->assertSame([], $envio['lineas']);
    }
}
