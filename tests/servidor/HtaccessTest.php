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

    /** @var list<string> con las mayúsculas de public/_headers */
    private array $nombres = [];

    /** @var array<string, string> los del primer bloque de public/_headers: si un cliente los cambia, cambian aquí */
    private array $encabezados = [];

    protected function setUp(): void
    {
        // La forma de ese bloque la comprueba tests/plantilla.spec.ts.
        foreach (array_slice(file('/repo/public/_headers', FILE_IGNORE_NEW_LINES) ?: [], 1, 6) as $linea) {
            [$nombre, $valor] = explode(':', $linea, 2);
            $this->nombres[] = trim($nombre);
            $this->encabezados[strtolower(trim($nombre))] = trim($valor);
        }
        $this->assertCount(6, $this->encabezados);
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

    public function testLoQueDejaElHostingNoSePuedePedir(): void
    {
        mkdir($this->raiz . '/api');
        // Un hosting puede tenerlo activo: entonces error_log/algo entrega error_log.
        file_put_contents($this->raiz . '/.htaccess', "\nAcceptPathInfo On\n", FILE_APPEND);
        foreach (['', 'api/'] as $carpeta) {
            foreach (['error_log', 'php.ini', '.user.ini', 'core.7', 'core.12345', '.ftpquota'] as $archivo) {
                // Antes de que exista ya se niega: así lo comprueba la guía.
                $this->assertSame(403, $this->pedir($carpeta . $archivo)['status'], $carpeta . $archivo);
                file_put_contents("{$this->raiz}/{$carpeta}{$archivo}", 'privado');

                $respuesta = $this->pedir($carpeta . $archivo);

                $this->assertSame(403, $respuesta['status'], $carpeta . $archivo);
                $this->assertStringNotContainsString('privado', $respuesta['cuerpo'], $carpeta . $archivo);
                foreach (['/', '/x'] as $resto) {
                    $this->assertSame(403, $this->pedir($carpeta . $archivo . $resto)['status'], $carpeta . $archivo . $resto);
                }
            }
            // Con mod_speling, Apache serviría el archivo aunque cambien las mayúsculas.
            foreach (['ERROR_LOG', 'Php.ini', '.User.Ini', 'CORE.7', '.FTPQUOTA'] as $archivo) {
                $this->assertSame(403, $this->pedir($carpeta . $archivo)['status'], $carpeta . $archivo);
            }
            // Un nombre parecido sí se sirve.
            foreach (['mi_error_log.txt', 'core.js', 'core.7.js', 'encore.7'] as $archivo) {
                file_put_contents("{$this->raiz}/{$carpeta}{$archivo}", 'publico');
                $this->assertSame(200, $this->pedir($carpeta . $archivo)['status'], $carpeta . $archivo);
            }
        }
    }

    public function testPorHttpRedirigeAHttps(): void
    {
        file_put_contents("{$this->raiz}/v1.md", 'contenido');

        $respuesta = $this->pedir('v1.md', []);

        $this->assertSame(301, $respuesta['status']);
        $this->assertSame(["https://localhost/{$this->nombre}/v1.md"], $respuesta['cabeceras']['location'] ?? null);
        $this->assertEncabezados($respuesta['cabeceras'], 'redirección');
        // También lo que no se puede pedir: primero https y ahí el 403.
        $this->assertSame(301, $this->pedir('error_log', [])['status']);
    }

    public function testUnaPaginaQueNoExisteTambienLlevaLosEncabezados(): void
    {
        $respuesta = $this->pedir('no-existe');

        $this->assertSame(404, $respuesta['status']);
        $this->assertEncabezados($respuesta['cabeceras'], 'no-existe');
    }

    /**
     * Cada uno llega una sola vez y con su valor, aunque la petición traiga otro (pedir).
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
        // Un `Header echo` copiaría a la respuesta los que traiga la petición. Su
        // expresión regular distingue mayúsculas.
        foreach ($this->nombres as $nombre) {
            $cabeceras[] = "{$nombre}: ajeno-{$nombre}";
        }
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
