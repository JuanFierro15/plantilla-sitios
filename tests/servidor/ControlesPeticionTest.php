<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Closure;
use Pharos\Formulario\ControladorSolicitud;
use Pharos\Formulario\NotificadorNulo;
use Pharos\Formulario\Respuesta;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

final class ControlesPeticionTest extends TestCase
{
    /** @var list<int> máximos con los que se llamó a la función que lee */
    private array $lecturas = [];

    protected function setUp(): void
    {
        Soporte::limpiarBase();
        $this->lecturas = [];
    }

    /**
     * @param array<string, mixed>|null $config
     */
    private function controlador(?array $config = null): ControladorSolicitud
    {
        return new ControladorSolicitud(
            $config ?? Soporte::config(),
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorNulo(),
        );
    }

    private function lector(string $cuerpo): Closure
    {
        return function (int $maximo) use ($cuerpo): string {
            $this->lecturas[] = $maximo;

            return substr($cuerpo, 0, $maximo);
        };
    }

    private function cuerpoDe(int $bytes): string
    {
        $json = json_encode(Soporte::payload(), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        return $json . str_repeat(' ', $bytes - strlen($json));
    }

    /**
     * @return array<string, array{array<string, string>, int, string}>
     */
    public static function rechazosPrevios(): array
    {
        // El CONTENT_LENGTH enorme comprueba además que esto va antes del tamaño.
        return [
            'método' => [['REQUEST_METHOD' => 'GET', 'CONTENT_LENGTH' => '99999'], 405, 'metodo'],
            'origen' => [['HTTP_ORIGIN' => 'https://evil.co', 'CONTENT_LENGTH' => '99999'], 403, 'origen'],
            'tipo' => [['CONTENT_TYPE' => 'text/plain', 'CONTENT_LENGTH' => '99999'], 415, 'tipo'],
        ];
    }

    /**
     * @param array<string, string> $cambios
     */
    #[DataProvider('rechazosPrevios')]
    public function testLosControlesPreviosNoLeenElCuerpo(array $cambios, int $estado, string $error): void
    {
        $respuesta = $this->controlador()->manejar(
            array_merge(Soporte::servidorValido(), $cambios),
            $this->lector($this->cuerpoDe(1000)),
        );
        $this->assertSame($estado, $respuesta->estado);
        $this->assertSame(['error' => $error], $respuesta->cuerpo);
        $this->assertSame([], $this->lecturas);
    }

    private function enviar(?string $contentLength, int $bytes): Respuesta
    {
        $servidor = Soporte::servidorValido();
        if ($contentLength !== null) {
            $servidor['CONTENT_LENGTH'] = $contentLength;
        }

        return $this->controlador()->manejar($servidor, $this->lector($this->cuerpoDe($bytes)));
    }

    public function testContentLengthDe16385Da413SinLeer(): void
    {
        $respuesta = $this->enviar('16385', 1000);
        $this->assertSame(413, $respuesta->estado);
        $this->assertSame(['error' => 'tamano'], $respuesta->cuerpo);
        $this->assertSame([], $this->lecturas);
        $this->assertSame(0, Soporte::contar('solicitudes'));
    }

    public function testContentLengthDe16384SeLeeConMaximo16385YSeProcesa(): void
    {
        $respuesta = $this->enviar('16384', 16384);
        $this->assertSame(201, $respuesta->estado, json_encode($respuesta->cuerpo));
        $this->assertSame([16385], $this->lecturas);
        $this->assertSame(1, Soporte::contar('solicitudes'));
    }

    public function testContentLengthQueNoEsNumeroSeIgnora(): void
    {
        $respuesta = $this->enviar('20000abc', 1000);
        $this->assertSame(201, $respuesta->estado, json_encode($respuesta->cuerpo));
        $this->assertSame([16385], $this->lecturas);
    }

    public function testSinContentLengthElLimiteSeAplicaALoLeido(): void
    {
        $demasiado = $this->enviar(null, 16385);
        $this->assertSame(413, $demasiado->estado);
        $this->assertSame(['error' => 'tamano'], $demasiado->cuerpo);
        $this->assertSame(0, Soporte::contar('solicitudes'));

        $justo = $this->enviar(null, 16384);
        $this->assertSame(201, $justo->estado, json_encode($justo->cuerpo));
        $this->assertSame([16385, 16385], $this->lecturas);
    }

    public function testPorHttpUnContentLengthGrandeYUnCuerpoPorPartesDe16385Dan413(): void
    {
        $grande = Soporte::peticion('POST', $this->cuerpoDe(1024 * 1024));
        $this->assertSame(413, $grande['status']);
        $this->assertSame(['error' => 'tamano'], $grande['json']);

        $porPartes = Soporte::peticion('POST', $this->cuerpoDe(16385), ['Transfer-Encoding: chunked']);
        $this->assertSame(413, $porPartes['status']);
        $this->assertSame(['error' => 'tamano'], $porPartes['json']);

        $justo = Soporte::peticion('POST', $this->cuerpoDe(16384), ['Transfer-Encoding: chunked']);
        $this->assertSame(201, $justo['status'], $justo['cuerpo']);
    }

    public function testOrigenConfiguradoConBarraFinalAceptaElOrigenSinBarra(): void
    {
        $config = Soporte::config();
        $config['origenes'] = ['https://otro.example/', 'https://pharos.example/'];
        $controlador = $this->controlador($config);
        $cuerpo = json_encode(Soporte::payload(), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        $respuesta = $controlador->manejar(
            Soporte::servidorValido() + ['HTTP_ORIGIN' => 'https://pharos.example'],
            $cuerpo,
        );
        $this->assertSame(201, $respuesta->estado, json_encode($respuesta->cuerpo));

        foreach (['https://pharos.example/', 'https://pharos.example.otro'] as $origen) {
            $rechazo = $controlador->manejar(
                Soporte::servidorValido() + ['HTTP_ORIGIN' => $origen],
                $cuerpo,
            );
            $this->assertSame(403, $rechazo->estado, $origen);
            $this->assertSame(['error' => 'origen'], $rechazo->cuerpo, $origen);
        }
        $this->assertSame(1, Soporte::contar('solicitudes'));
    }
}
