<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PHPUnit\Framework\TestCase;

/**
 * Sirve public/.htaccess con Apache, dentro de una carpeta temporal del
 * contenedor, como quedará en el hosting.
 */
final class HtaccessTest extends TestCase
{
    private const ORIGEN = '/repo/public/.htaccess';

    private const LEGALES = '/repo/src/content/legal';

    private string $nombre;

    private string $raiz = '';

    /** @var array<string, string> los de public/_headers: si un cliente los cambia, cambian aquí */
    private array $encabezados = [];

    protected function setUp(): void
    {
        $this->encabezados = $this->leerEncabezados();
        $this->nombre = 'prueba-' . bin2hex(random_bytes(6));
        $this->raiz = '/home/sitio/public_html/' . $this->nombre;
        mkdir($this->raiz, 0755, true);
        copy(self::ORIGEN, $this->raiz . '/.htaccess');
    }

    protected function tearDown(): void
    {
        // Vacía si setUp falló antes de crearla: esa falla es la que hay que ver.
        if ($this->raiz !== '') {
            exec('rm -rf ' . escapeshellarg($this->raiz));
        }
    }

    public function testLosDocumentosLegalesLleganEnUtf8YConLosMismosBytes(): void
    {
        $rutas = glob(self::LEGALES . '/*/v*.md') ?: [];
        $this->assertNotEmpty($rutas);
        foreach ($rutas as $ruta) {
            $relativa = substr($ruta, strlen(self::LEGALES) + 1);
            @mkdir($this->raiz . '/' . dirname($relativa), 0755, true);
            copy($ruta, $this->raiz . '/' . $relativa);

            $respuesta = $this->pedir($relativa);

            $this->assertSame(200, $respuesta['status'], $relativa);
            $this->assertSame(['text/markdown; charset=utf-8'], $respuesta['cabeceras']['content-type'] ?? null, $relativa);
            $this->assertSame(hash_file('sha256', $ruta), hash('sha256', $respuesta['cuerpo']), $relativa);
            $this->assertEncabezados($respuesta['cabeceras'], $relativa);
        }
    }

    public function testLosDemasArchivosConservanSuTipoYSusEncabezados(): void
    {
        foreach (['index.html' => 'text/html', 'robots.txt' => 'text/plain', 'og.png' => 'image/png'] as $archivo => $tipo) {
            file_put_contents("{$this->raiz}/{$archivo}", 'contenido');

            $respuesta = $this->pedir($archivo);

            $this->assertSame(200, $respuesta['status'], $archivo);
            $this->assertSame([$tipo], $respuesta['cabeceras']['content-type'] ?? null, $archivo);
            $this->assertEncabezados($respuesta['cabeceras'], $archivo);
        }
    }

    public function testPorHttpRedirigeAHttps(): void
    {
        file_put_contents("{$this->raiz}/v1.md", 'contenido');

        $respuesta = $this->pedir('v1.md', []);

        $this->assertSame(301, $respuesta['status']);
        $this->assertSame(["https://localhost/{$this->nombre}/v1.md"], $respuesta['cabeceras']['location'] ?? null);
    }

    /**
     * Los de la única regla de _headers, que vale para todo el sitio. Con otra
     * ruta, o sin sangría, Cloudflare deja páginas sin esos encabezados.
     *
     * @return array<string, string>
     */
    private function leerEncabezados(): array
    {
        $lineas = preg_split('/\R/', (string) file_get_contents('/repo/public/_headers')) ?: [];
        // Cloudflare se salta las líneas vacías y los comentarios.
        $lineas = array_values(preg_grep('/^\s*(#|$)/', $lineas, PREG_GREP_INVERT) ?: []);
        $this->assertSame('/*', array_shift($lineas), '_headers empieza por la regla de todo el sitio');
        $encabezados = [];
        foreach ($lineas as $linea) {
            $this->assertSame(1, preg_match('/^[ \t]+([A-Za-z-]+):[ \t]*(\S.*?)[ \t]*$/D', $linea, $partes), "_headers: no es un encabezado de esa regla: {$linea}");
            $nombre = strtolower($partes[1]);
            $this->assertArrayNotHasKey($nombre, $encabezados, "_headers repite {$nombre}");
            $encabezados[$nombre] = $partes[2];
        }
        $this->assertCount(6, $encabezados);

        return $encabezados;
    }

    /**
     * Cada uno llega una sola vez y con su valor.
     *
     * @param array<string, list<string>> $cabeceras
     */
    private function assertEncabezados(array $cabeceras, string $archivo): void
    {
        foreach ($this->encabezados as $nombre => $valor) {
            $this->assertSame([$valor], $cabeceras[$nombre] ?? [], "{$archivo}: {$nombre}");
        }
    }

    /**
     * @param list<string> $cabeceras por defecto, como si el proxy del hosting ya hubiera recibido HTTPS
     * @return array{status: int, cabeceras: array<string, list<string>>, cuerpo: string}
     */
    private function pedir(string $ruta, array $cabeceras = ['X-Forwarded-Proto: https']): array
    {
        $ch = curl_init("http://localhost/{$this->nombre}/{$ruta}");
        $recibidas = [];
        curl_setopt_array($ch, [
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_TIMEOUT => 20,
            CURLOPT_HTTPHEADER => $cabeceras,
            CURLOPT_HEADERFUNCTION => static function ($ch, string $linea) use (&$recibidas): int {
                $partes = explode(':', $linea, 2);
                if (count($partes) === 2) {
                    $recibidas[strtolower(trim($partes[0]))][] = trim($partes[1]);
                }

                return strlen($linea);
            },
        ]);
        $cuerpo = curl_exec($ch);
        $this->assertIsString($cuerpo, curl_error($ch));
        $estado = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);

        return ['status' => $estado, 'cabeceras' => $recibidas, 'cuerpo' => $cuerpo];
    }
}
