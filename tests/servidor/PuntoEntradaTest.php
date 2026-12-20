<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PHPUnit\Framework\TestCase;
use RuntimeException;

/**
 * Sirve por Apache una copia de solicitud.php dentro de un árbol temporal (solo
 * existe en el contenedor) para poder romper el arranque sin tocar el real.
 */
final class PuntoEntradaTest extends TestCase
{
    private const AUTOLOAD_REAL = '/home/sitio/servidor-formulario/vendor/autoload.php';
    private const LINEA = 'solicitud: error interno en el arranque';
    private const TRAMPA = 'TRAMPA-clave-secreta-de-la-configuracion';

    private string $nombre;
    private string $raiz;
    private string $log;

    protected function setUp(): void
    {
        Soporte::limpiarBase();
        $this->nombre = 'prueba-' . bin2hex(random_bytes(6));
        $this->raiz = '/home/sitio/public_html/' . $this->nombre;
        $this->log = sys_get_temp_dir() . '/' . $this->nombre . '.log';
        mkdir($this->raiz . '/publico/api', 0755, true);
        mkdir($this->raiz . '/servidor-formulario/vendor', 0755, true);
        copy(
            '/home/sitio/public_html/api/solicitud.php',
            $this->raiz . '/publico/api/solicitud.php',
        );
        $this->htaccess();
    }

    protected function tearDown(): void
    {
        exec('rm -rf ' . escapeshellarg($this->raiz));
        if (is_file($this->log)) {
            unlink($this->log);
        }
    }

    private function htaccess(string $extra = ''): void
    {
        file_put_contents($this->raiz . '/.htaccess', "php_value error_log {$this->log}\n{$extra}");
    }

    private function privado(string $archivo, string $php): void
    {
        file_put_contents($this->raiz . '/servidor-formulario/' . $archivo, "<?php\n{$php}\n");
    }

    private function autoloadReal(): void
    {
        $this->privado('vendor/autoload.php', "require '" . self::AUTOLOAD_REAL . "';");
    }

    /**
     * @param list<string> $cabeceras
     * @return array{status: int, cabeceras: array<string, string>, cuerpo: string}
     */
    private function pedir(string $ruta, string $cuerpo = '{}', array $cabeceras = []): array
    {
        $ch = curl_init("http://localhost/{$this->nombre}/{$ruta}");
        $recibidas = [];
        curl_setopt_array($ch, [
            CURLOPT_CUSTOMREQUEST => 'POST',
            CURLOPT_POSTFIELDS => $cuerpo,
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_HTTPHEADER => array_merge(['Content-Type: application/json', 'Expect:'], $cabeceras),
            CURLOPT_HEADERFUNCTION => static function ($ch, string $linea) use (&$recibidas): int {
                $partes = explode(':', $linea, 2);
                if (count($partes) === 2) {
                    $recibidas[strtolower(trim($partes[0]))] = trim($partes[1]);
                }

                return strlen($linea);
            },
        ]);
        $respuesta = curl_exec($ch);
        if ($respuesta === false) {
            throw new RuntimeException('Error de curl: ' . curl_error($ch));
        }
        $estado = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        return ['status' => $estado, 'cabeceras' => $recibidas, 'cuerpo' => (string) $respuesta];
    }

    private function afirmarErrorDeArranque(string $ruta): void
    {
        $respuesta = $this->pedir($ruta);
        $this->assertSame(500, $respuesta['status'], $respuesta['cuerpo']);
        $this->assertSame('application/json; charset=utf-8', $respuesta['cabeceras']['content-type'] ?? null);
        $this->assertSame('no-store', $respuesta['cabeceras']['cache-control'] ?? null);
        $this->assertSame('{"error":"interno"}', $respuesta['cuerpo']);
        $this->assertSame([self::LINEA], Soporte::leerLog($this->log));
    }

    public function testElPuntoDeEntradaRespondeJsonYNoEscribeElMensajeDeLaExcepcion(): void
    {
        // Sin el try/catch de solicitud.php: solo responde la clase.
        file_put_contents(
            $this->raiz . '/publico/api/directo.php',
            "<?php\nrequire '" . self::AUTOLOAD_REAL . "';\n"
            . "\\Pharos\\Formulario\\PuntoEntrada::atender(static function () {\n"
            . "    throw new RuntimeException('" . self::TRAMPA . "');\n});\n",
        );
        $this->afirmarErrorDeArranque('publico/api/directo.php');
    }

    public function testArranqueQueLanzaRespondeJsonSinElMensaje(): void
    {
        $this->autoloadReal();
        $this->privado('arranque.php', "throw new RuntimeException('" . self::TRAMPA . "');");
        $this->afirmarErrorDeArranque('publico/api/solicitud.php');
    }

    public function testSinAutoloadRespondeJson(): void
    {
        $this->privado('arranque.php', 'return null;');
        $this->afirmarErrorDeArranque('publico/api/solicitud.php');
    }

    public function testSinArranqueRespondeJson(): void
    {
        $this->autoloadReal();
        $this->afirmarErrorDeArranque('publico/api/solicitud.php');
    }

    public function testSinLaClaseDelPuntoDeEntradaSolicitudRespondeJsonPorSuCuenta(): void
    {
        $this->privado('vendor/autoload.php', '');
        $this->privado('arranque.php', 'return null;');
        $this->afirmarErrorDeArranque('publico/api/solicitud.php');
    }

    public function testSinConfigElArranqueRealRespondeJson(): void
    {
        $this->autoloadReal();
        copy(
            '/home/sitio/servidor-formulario/arranque.php',
            $this->raiz . '/servidor-formulario/arranque.php',
        );
        $this->afirmarErrorDeArranque('publico/api/solicitud.php');
    }

    public function testAtenderNoCargaEnMemoriaUnCuerpoGrandeSinContentLength(): void
    {
        $this->htaccess("php_value memory_limit 6M\n");
        $this->autoloadReal();
        $this->privado('arranque.php', "return require '/home/sitio/servidor-formulario/arranque.php';");

        // Leer los 7 MB enteros agotaría los 6 MB de memoria.
        $respuesta = $this->pedir(
            'publico/api/solicitud.php',
            str_repeat(' ', 7 * 1024 * 1024),
            ['Transfer-Encoding: chunked'],
        );

        $this->assertSame(413, $respuesta['status'], $respuesta['cuerpo']);
        $this->assertSame('{"error":"tamano"}', $respuesta['cuerpo']);
        $this->assertSame([], Soporte::leerLog($this->log));
    }
}
