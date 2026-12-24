<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Corre el primer comando de docs/publicar.md, el que evita reemplazar el sitio
 * de otro cliente, sobre cuentas de cPanel de mentira.
 */
final class GuiaPublicarTest extends TestCase
{
    private const NUESTRA = '<link rel="canonical" href="https://cliente.com/">';

    private const PUBLICO = 'PARA: public_html tiene archivos de otro sitio';

    private const PRIVADO = 'PARA: servidor-formulario es de otro sitio, o no tiene config.php';

    private const PRIMERA = 'SIGUE: no hay servidor del formulario en esta cuenta';

    private const ACTUALIZACION = 'SIGUE: servidor-formulario es de este sitio, es una actualización';

    private string $cuenta;

    protected function setUp(): void
    {
        $this->cuenta = sys_get_temp_dir() . '/cuenta-' . bin2hex(random_bytes(6));
        mkdir($this->cuenta . '/public_html', 0755, true);
    }

    protected function tearDown(): void
    {
        exec('rm -rf ' . escapeshellarg($this->cuenta));
    }

    /**
     * @return array<string, array{array<string, string>, string}>
     */
    public static function cuentas(): array
    {
        $config = static fn (string $origen): string => "<?php return ['origenes' => ['{$origen}']];";
        $privado = 'servidor-formulario/config.php';

        return [
            'vacía' => [[], self::PRIMERA],
            'recién creada por el hosting' => [
                ['public_html/.htaccess' => '', 'public_html/cgi-bin/x' => '', 'public_html/.well-known/x' => ''],
                self::PRIMERA,
            ],
            'este sitio, sin formulario' => [['public_html/index.html' => self::NUESTRA], self::PRIMERA],
            'este sitio, con www' => [
                ['public_html/index.html' => '<link rel="canonical" href="https://www.cliente.com/">'],
                self::PRIMERA,
            ],
            'este sitio, con formulario' => [
                ['public_html/index.html' => self::NUESTRA, $privado => $config('https://cliente.com')],
                self::ACTUALIZACION,
            ],
            'este sitio, origen con www y barra final' => [
                ['public_html/index.html' => self::NUESTRA, $privado => $config('https://www.cliente.com/')],
                self::ACTUALIZACION,
            ],
            'otro sitio de la agencia' => [
                ['public_html/index.html' => '<link rel="canonical" href="https://otro.com/">'],
                self::PUBLICO,
            ],
            'otro sitio que enlaza a este' => [
                ['public_html/index.html' => '<link rel="canonical" href="https://otro.com/"><a href="https://cliente.com/">'],
                self::PUBLICO,
            ],
            'otro dominio que empieza igual' => [
                ['public_html/index.html' => '<link rel="canonical" href="https://cliente.com.co/">'],
                self::PUBLICO,
            ],
            'otro sitio sin index.html' => [['public_html/index.php' => '<?php'], self::PUBLICO],
            'servidor de otro sitio' => [[$privado => $config('https://otro.com')], self::PRIVADO],
            'servidor de un dominio que termina igual' => [
                ['public_html/index.html' => self::NUESTRA, $privado => $config('https://micliente.com')],
                self::PRIVADO,
            ],
            'servidor de un dominio que empieza igual' => [
                ['public_html/index.html' => self::NUESTRA, $privado => $config('https://cliente.com.co')],
                self::PRIVADO,
            ],
            'servidor sin config.php' => [['servidor-formulario/migrar.php' => ''], self::PRIVADO],
        ];
    }

    /**
     * @param array<string, string> $archivos
     */
    #[DataProvider('cuentas')]
    public function testElPrimerPasoDistingueEsteSitioDeOtro(array $archivos, string $esperado): void
    {
        foreach ($archivos as $archivo => $contenido) {
            $ruta = "{$this->cuenta}/{$archivo}";
            @mkdir(dirname($ruta), 0755, true);
            file_put_contents($ruta, $contenido);
        }

        $guia = str_replace("\r\n", "\n", (string) file_get_contents(__DIR__ . '/../../docs/publicar.md'));
        $this->assertSame(1, preg_match('/```bash\n(\s+dominio=.*?)```/s', $guia, $bloque));
        $comando = str_replace('<dominio>', 'cliente.com', $bloque[1]);
        exec('HOME=' . escapeshellarg($this->cuenta) . ' bash -c ' . escapeshellarg($comando) . ' 2>/dev/null', $salida);

        $this->assertSame([$esperado], $salida);
    }
}
