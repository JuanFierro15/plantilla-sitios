<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * Corre comandos de docs/publicar.md sobre cuentas de cPanel de mentira: el que
 * evita reemplazar otro sitio, el que crea config.php, el que compara las
 * huellas, el que sube una versión nueva o vuelve atrás, y los que retiran el
 * sitio y devuelven sus ajustes.
 */
final class GuiaPublicarTest extends TestCase
{
    private const NUESTRA = '<link rel="canonical" href="https://cliente.com/">';

    private const CONFIG = "<?php return ['origenes' => ['https://cliente.com']];";

    private const PUBLICO = 'PARA: public_html tiene archivos de otro sitio';

    private const SIN_RAIZ = 'PARA: esta cuenta no tiene public_html';

    private const PRIVADO = 'PARA: servidor-formulario es de otro sitio, o no tiene config.php';

    private const PRIMERA = 'SIGUE: no hay servidor del formulario en esta cuenta';

    private const ACTUALIZACION = 'SIGUE: servidor-formulario es de este sitio, es una actualización';

    private const ACTUALIZAR = '/```bash\n((?:(?!```).)*?mktemp -d "anterior-.*?)```/s';

    private const RETIRAR = '/```bash\n((?:(?!```).)*?mktemp -d "retirado-.*?)```/s';

    private const DEVOLVER = '/```bash\n((?:(?!```).)*?for ajuste .*?)```/s';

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
                [
                    'public_html/.htaccess' => '',
                    'public_html/.user.ini' => '',
                    'public_html/php.ini' => '',
                    'public_html/error_log' => '',
                    'public_html/.ftpquota' => '',
                    'public_html/cgi-bin/x' => '',
                    'public_html/.well-known/x' => '',
                ],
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
            'este sitio, origen con barra final' => [
                ['public_html/index.html' => self::NUESTRA, $privado => $config('https://cliente.com/')],
                self::ACTUALIZACION,
            ],
            'este sitio, origen con www' => [
                ['public_html/index.html' => self::NUESTRA, $privado => $config('https://www.cliente.com')],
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
            'servidor de este sitio, con comillas dobles' => [
                ['public_html/index.html' => self::NUESTRA, $privado => '<?php return ["origenes" => ["https://cliente.com"]];'],
                self::ACTUALIZACION,
            ],
            'servidor con el config.php del ejemplo' => [
                ['public_html/index.html' => self::NUESTRA, $privado => (string) file_get_contents(__DIR__ . '/../../servidor/privado/config.ejemplo.php')],
                self::PRIVADO,
            ],
            'servidor con este dominio solo en comentarios' => [
                ['public_html/index.html' => self::NUESTRA, $privado => "<?php\n/**\n * 'https://cliente.com'\n */\n# 'https://cliente.com'\nreturn ['origenes' => ['https://otro.com']]; // 'https://cliente.com'\n/* 'https://cliente.com' */"],
                self::PRIVADO,
            ],
            'servidor con http' => [['public_html/index.html' => self::NUESTRA, $privado => $config('http://cliente.com')], self::PRIVADO],
            'servidor sin config.php' => [['servidor-formulario/migrar.php' => ''], self::PRIVADO],
        ];
    }

    /**
     * @param array<string, string> $archivos
     */
    #[DataProvider('cuentas')]
    public function testElPrimerPasoDistingueEsteSitioDeOtro(array $archivos, string $esperado): void
    {
        $this->escribir($archivos);

        $this->assertSame([$esperado], $this->correr('/```bash\n(\s+dominio=.*?)```/s'));
    }

    public function testElPrimerPasoSeDetieneEnUnaCuentaSinPublicHtml(): void
    {
        $this->escribir(['servidor-formulario/config.php' => "<?php return ['origenes' => ['https://cliente.com']];"]);
        rmdir($this->cuenta . '/public_html');

        $this->assertSame([self::SIN_RAIZ], $this->correr('/```bash\n(\s+dominio=.*?)```/s'));
    }

    public function testCrearConfigPhpNoReemplazaElQueYaEstaLleno(): void
    {
        $crear = '/```bash\n(cd ~\/servidor-formulario\n.*?)```/s';
        $this->escribir(['servidor-formulario/config.ejemplo.php' => 'ejemplo']);
        foreach (['ejemplo', 'clave'] as $contenido) {
            $this->escribir($contenido === 'clave' ? ['servidor-formulario/config.php' => 'clave'] : []);

            $salida = $this->correr($crear);

            $this->assertMatchesRegularExpression('/^[0-9a-f]{64}$/', $salida[0]);
            $this->assertSame($contenido, file_get_contents($this->cuenta . '/servidor-formulario/config.php'));
            $this->assertSame(0600, fileperms($this->cuenta . '/servidor-formulario/config.php') & 0777);
        }
    }

    public function testLasHuellasSeComparanConLaVersionDeCadaDocumento(): void
    {
        $documentos = [];
        foreach (['terminos' => 2, 'cookies' => 1, 'reembolso' => 1] as $documento => $version) {
            $documentos[$documento] = ['version' => $version, 'huella' => hash('sha256', "{$documento} v{$version}")];
        }
        $this->escribir([
            'servidor-formulario/vigentes.json' => json_encode([
                'documentos' => $documentos + ['aviso-privacidad' => ['version' => 1, 'huella' => 'x']],
            ], JSON_THROW_ON_ERROR),
            'web/legal/terminos/v1.md' => 'terminos v1',
            'web/legal/terminos/v2.md' => 'terminos v2',
            'web/legal/cookies/v1.md' => 'cambiado',
            // En lugar de internet, lee la carpeta web/.
            'curl' => "#!/bin/sh\ncat \"\$HOME/web/\${2#https://cliente.com/}\" 2>/dev/null || printf 'No existe'\n",
        ]);
        chmod($this->cuenta . '/curl', 0755);

        $this->assertSame(
            ['ok terminos v2', 'NO COINCIDE cookies v1', 'NO COINCIDE reembolso v1'],
            $this->correr('/```bash\n(\s*cd ~\n\s*php -r (?:(?!```).)*?sha256sum.*?)```/s'),
        );
    }

    public function testLaGuiaSiempreExtraeConLosPermisosDelPaquete(): void
    {
        // Como root, tar los pone igual: aquí no se nota si falta la p.
        preg_match_all('/tar -x\S*/', (string) file_get_contents(__DIR__ . '/../../docs/publicar.md'), $extraer);
        // La primera solo lee la portada: no escribe en la cuenta.
        $this->assertSame(['tar -xzOf', 'tar -xpzf', 'tar -xpzf'], $extraer[0]);
    }

    public function testActualizarYVolverAtrasSoloDejanLoQueTraeElPaquete(): void
    {
        $propios = [
            'public_html/.user.ini' => 'del hosting',
            'public_html/.well-known/x' => 'del hosting',
            'public_html/cgi-bin/x' => 'del hosting',
            'public_html/php.ini' => 'del hosting',
            'servidor-formulario/config.php' => self::CONFIG,
        ];
        $viejo = [
            'public_html/.htaccess' => 'viejo',
            'public_html/index.html' => self::NUESTRA . 'viejo',
            'public_html/legal/reembolso/index.html' => 'viejo',
            'servidor-formulario/migrar.php' => 'viejo',
        ];
        $nuevo = [
            'public_html/.htaccess' => 'nuevo',
            'public_html/index.html' => self::NUESTRA . 'nuevo',
            'public_html/legal/terminos/v2.md' => 'nuevo',
            'servidor-formulario/migraciones/003_nueva.sql' => 'nuevo',
            'servidor-formulario/migrar.php' => 'nuevo',
        ];
        $this->empaquetar('viejo.tar.gz', $viejo);
        $this->empaquetar('nuevo.tar.gz', $nuevo);
        $this->escribir($propios + $viejo);

        foreach (['nuevo' => $nuevo, 'viejo' => $viejo] as $version => $archivos) {
            $this->correr(self::ACTUALIZAR, "{$version}.tar.gz");

            $esperados = $propios + $archivos;
            ksort($esperados);
            $this->assertSame($esperados, $this->publicados(), $version);
        }
        // Lo que se quitó queda guardado, y solo lo lee la cuenta.
        $anteriores = glob($this->cuenta . '/anterior-*') ?: [];
        $this->assertCount(2, $anteriores);
        foreach ($anteriores as $anterior) {
            $this->assertSame(0700, fileperms($anterior) & 0777);
            $this->assertFileExists($anterior . '/web/index.html');
            $this->assertFileExists($anterior . '/privado/migrar.php');
        }
    }

    /**
     * Recorre todas las combinaciones de hasta tres pasos y termina como manda la guía.
     * El paquete nuevo se extrae con «Subir una versión nueva», y el viejo, con «Volver
     * atrás». Con el sitio retirado, los ajustes vuelven solo si esa sección lo manda.
     */
    public function testLoPuestoAManoNoSePierdeEnNingunRecorrido(): void
    {
        $guia = (string) preg_replace('/\s+/', ' ', (string) file_get_contents(__DIR__ . '/../../docs/publicar.md'));
        $cierre = 'cópialo de vuelta\. Puede estar en `web`, dentro de cualquier carpeta `anterior-…`, o en cualquier `retirado-…`; si está en varias, usa la copia más nueva\.'
            . '[^#]* Cuando pasen, borra todas las `anterior-…` y todas las `retirado-…`\.';
        $remite = 'Termina con el paso 5 de «Subir una versión nueva»\.';
        $retirado = 'Si el sitio está \[retirado\]\(#retirar-el-sitio\), empieza por «Para ponerlo de nuevo»\.';
        $devuelve = [
            'nuevo' => preg_match("/## Subir una versión nueva {$retirado} 1\. /u", $guia) === 1,
            'viejo' => preg_match("/## Volver atrás {$retirado} \*\*A la versión anterior\./u", $guia) === 1,
        ];
        $this->assertMatchesRegularExpression("/## Subir una versión nueva .* 5\. [^#]*{$cierre} [^#]*## Volver atrás (?:{$retirado} )?[^#]*{$remite} [^#]*## Retirar el sitio .* 1\. Devuelve los ajustes [^#]* 2\. Extrae [^#]*comprueba la cuenta [^#]* 4\. {$remite}/u", $guia);

        $this->empaquetar('viejo.tar.gz', ['public_html/index.html' => self::NUESTRA . 'viejo']);
        $this->empaquetar('nuevo.tar.gz', ['public_html/index.html' => self::NUESTRA . 'nuevo']);
        $recorridos = [[]];
        for ($i = 0, $anteriores = [[]]; $i < 3; $i++) {
            $siguientes = [];
            foreach ($anteriores as $recorrido) {
                foreach (['retirar', 'viejo', 'nuevo', 'terminar', 'a medias'] as $paso) {
                    // Solo se termina, o se empieza a terminar, con el sitio puesto.
                    if (in_array($paso, ['retirar', 'viejo', 'nuevo'], true) || in_array(end($recorrido), ['viejo', 'nuevo'], true)) {
                        $siguientes[] = [...$recorrido, $paso];
                    }
                }
            }
            $anteriores = $siguientes;
            array_push($recorridos, ...$siguientes);
        }
        $this->assertCount(1 + 3 + 13 + 51, $recorridos);

        foreach ($recorridos as $recorrido) {
            exec('cd ' . escapeshellarg($this->cuenta) . ' && rm -rf public_html anterior-* retirado-*');
            $this->escribir([
                'public_html/index.html' => self::NUESTRA . 'viejo',
                'public_html/.user.ini' => 'ajuste',
                'public_html/php.ini' => 'ajuste',
                'public_html/google123.html' => 'a mano',
            ]);
            $mano = 'a mano';
            $anterior = '';
            foreach ([...$recorrido, 'viejo', 'terminar'] as $i => $paso) {
                if ($paso === 'retirar') {
                    $this->correr(self::RETIRAR);
                } elseif ($paso === 'terminar') {
                    $this->copiarDeVuelta();
                    exec('cd ' . escapeshellarg($this->cuenta) . ' && rm -rf anterior-* retirado-*');
                } elseif ($paso === 'a medias') {
                    // Lo copia y lo edita, pero no llega a borrar las carpetas.
                    $this->copiarDeVuelta();
                    $mano = "a mano, editado en el paso {$i}";
                    $this->escribir(['public_html/google123.html' => $mano]);
                    touch($this->cuenta . '/public_html/google123.html', time() + 60 * ($i + 1));
                } else {
                    if ($anterior === 'retirar' && $devuelve[$paso]) {
                        $this->correr(self::DEVOLVER);
                    }
                    $this->correr(self::ACTUALIZAR, "{$paso}.tar.gz");
                }
                $anterior = $paso;
            }
            $this->assertSame([
                'public_html/.user.ini' => 'ajuste',
                'public_html/google123.html' => $mano,
                'public_html/index.html' => self::NUESTRA . 'viejo',
                'public_html/php.ini' => 'ajuste',
            ], $this->publicados(), implode(', ', $recorrido));
        }
    }

    public function testActualizarUnSitioSinFormulario(): void
    {
        $this->empaquetar('nuevo.tar.gz', ['public_html/index.html' => self::NUESTRA . 'nuevo']);
        $this->escribir(['public_html/index.html' => self::NUESTRA . 'viejo', 'public_html/otra.html' => 'viejo']);

        $this->assertSame(['index.html'], $this->correr(self::ACTUALIZAR, 'nuevo.tar.gz'));
        $this->assertSame(['public_html/index.html' => self::NUESTRA . 'nuevo'], $this->publicados());
    }

    public function testActualizarConUnPaqueteQueNoSirveNoCambiaNada(): void
    {
        $archivos = ['public_html/index.html' => self::NUESTRA, 'servidor-formulario/config.php' => self::CONFIG];
        $this->escribir($archivos + ['paquetes/cortado.tar.gz' => 'esto no es un paquete']);

        foreach (['no-existe.tar.gz', 'cortado.tar.gz'] as $paquete) {
            $salida = implode("\n", $this->correr(self::ACTUALIZAR, $paquete, codigo: 2));

            $this->assertStringContainsString('tar: ', $salida, $paquete);
            $this->assertSame($archivos, $this->publicados(), $paquete);
            $this->assertSame([], glob($this->cuenta . '/anterior-*'), $paquete);
        }
    }

    /**
     * @return array<string, array{array<string, string>}>
     */
    public static function carpetasDeEsteSitio(): array
    {
        $config = 'servidor-formulario/config.php';

        return [
            'vacía' => [[]],
            'recién creada por el hosting' => [[
                'public_html/.ftpquota' => '',
                'public_html/.htaccess' => '',
                'public_html/.user.ini' => '',
                'public_html/.well-known/x' => '',
                'public_html/cgi-bin/x' => '',
                'public_html/error_log' => '',
                'public_html/php.ini' => '',
            ]],
            'el sitio, sin formulario' => [['public_html/index.html' => self::NUESTRA, 'public_html/legal/x' => '']],
            'el sitio, con www y barra final' => [[
                'public_html/index.html' => '<link rel="canonical" href="https://www.cliente.com/">',
                $config => "<?php return ['origenes' => ['https://www.cliente.com/']];",
            ]],
            'origen con barra final' => [[
                'public_html/index.html' => self::NUESTRA,
                $config => "<?php return ['origenes' => ['https://cliente.com/']];",
            ]],
            'origen con www' => [[
                'public_html/index.html' => self::NUESTRA,
                $config => "<?php return ['origenes' => ['https://www.cliente.com']];",
            ]],
            'config.php con varios orígenes y comillas dobles' => [[
                'public_html/index.html' => self::NUESTRA,
                $config => '<?php return ["origenes" => ["https://otro.com", "https://cliente.com"]];',
            ]],
            'config.php del ejemplo, ya lleno' => [[
                'public_html/index.html' => self::NUESTRA,
                $config => str_replace("    'https://cliente.example',", "    'https://cliente.com',// 'https://otro.com'", (string) file_get_contents(__DIR__ . '/../../servidor/privado/config.ejemplo.php')),
            ]],
            'retirado' => [[$config => self::CONFIG, 'public_html/cgi-bin/x' => '', 'retirado-20270105-090000-aaaa/index.html' => self::NUESTRA]],
            'primera publicación sin config.php' => [['public_html/index.html' => self::NUESTRA, 'servidor-formulario/migrar.php' => '']],
        ];
    }

    /**
     * @param array<string, string> $archivos
     */
    #[DataProvider('carpetasDeEsteSitio')]
    public function testElFrenoDejaPublicarEnLaCarpetaDeEsteSitio(array $archivos): void
    {
        $nueva = self::NUESTRA . 'nueva';
        $this->empaquetar('nuevo.tar.gz', ['public_html/index.html' => $nueva, 'servidor-formulario/migrar.php' => 'nuevo']);
        $this->prepararCarpeta($archivos);

        $this->assertContains('index.html', $this->correr(self::ACTUALIZAR, 'nuevo.tar.gz'));

        $publicados = $this->publicados();
        $this->assertSame([$nueva, 'nuevo'], [$publicados['public_html/index.html'], $publicados['servidor-formulario/migrar.php']]);
        $config = 'servidor-formulario/config.php';
        $this->assertSame($archivos[$config] ?? null, $publicados[$config] ?? null);
    }

    /**
     * @return array<string, array{array<string, string>, string}>
     */
    public static function carpetasDeOtroSitio(): array
    {
        $publico = 'PARA: public_html tiene archivos que no son de cliente.com. No se cambió nada.';
        $privado = 'PARA: servidor-formulario/config.php no es de cliente.com. No se cambió nada.';
        $portada = static fn (string $html): array => [['public_html/index.html' => $html], $publico];
        $canonical = static fn (string $direccion): string => "<link rel=\"canonical\" href=\"{$direccion}\">";
        // Con public_html vacía: solo lo dice config.php.
        $config = static fn (string $texto): array => [['servidor-formulario/config.php' => $texto], $privado];

        return [
            'otro sitio' => $portada($canonical('https://otro.com/')),
            'otro que empieza igual' => $portada($canonical('https://cliente.com.co/')),
            'otro que termina igual' => $portada($canonical('https://micliente.com/')),
            'un subdominio' => $portada($canonical('https://tienda.cliente.com/')),
            'el punto no vale por otra letra' => $portada($canonical('https://clienteXcom/')),
            'otro que enlaza a este' => $portada($canonical('https://otro.com/') . '<a href="https://cliente.com/">'),
            'portada sin canonical' => $portada('<title>Bienvenido a tu hosting</title>'),
            'portada con dos canonical' => $portada(self::NUESTRA . $canonical('https://otro.com/')),
            'portada con dos canonical, el otro primero' => $portada($canonical('https://otro.com/') . "\n" . self::NUESTRA),
            'portada con http' => $portada($canonical('http://cliente.com/')),
            'portada vacía' => $portada(''),
            'sin index.html' => [['public_html/index.php' => '<?php', 'public_html/wp-content/x' => ''], $publico],
            'sin index.html, con el servidor de este' => [
                ['public_html/index.php' => '<?php', 'servidor-formulario/config.php' => self::CONFIG],
                $publico,
            ],
            'retirado, de otro' => $config("<?php return ['origenes' => ['https://otro.com']];"),
            'servidor de otro que empieza igual' => $config("<?php return ['origenes' => ['https://cliente.com.co']];"),
            'servidor de otro que termina igual' => $config("<?php return ['origenes' => ['https://micliente.com']];"),
            'servidor del ejemplo, sin llenar' => $config((string) file_get_contents(__DIR__ . '/../../servidor/privado/config.ejemplo.php')),
            'servidor vacío' => $config(''),
            // Como root todo se lee: por eso es una carpeta.
            'servidor que no se puede leer' => [['servidor-formulario/config.php/x' => ''], $privado],
            'servidor con http' => $config("<?php return ['origenes' => ['http://cliente.com']];"),
            'servidor de otro, con este en una línea de comentario' => $config("<?php return [\n    // Antes: 'https://cliente.com'.\n    'origenes' => ['https://otro.com'],\n];"),
            'servidor de otro, con este al final de la línea' => $config("<?php return ['origenes' => [\n    'https://otro.com', // 'https://cliente.com'\n]];"),
            'servidor de otro, con este después de un numeral' => $config("<?php return ['origenes' => [\n    'https://otro.com',\n    # 'https://cliente.com',\n]];"),
            'servidor de otro, con este entre barras y asteriscos' => $config("<?php return ['origenes' => ['https://otro.com', /* 'https://cliente.com' */]];"),
            'servidor de otro, con este en un comentario de varias líneas' => $config("<?php\n/**\n * 'https://cliente.com'\n */\nreturn ['origenes' => ['https://otro.com']];"),
            'servidor de otro, con esta portada' => [
                ['public_html/index.html' => self::NUESTRA, 'servidor-formulario/config.php' => "<?php return ['origenes' => ['https://otro.com']];"],
                $privado,
            ],
            'otro dominio dentro de public_html' => [
                ['public_html/index.html' => self::NUESTRA, 'public_html/otro.com/index.html' => $canonical('https://otro.com/')],
                'PARA: public_html/otro.com parece la carpeta de otro dominio. No se cambió nada.',
            ],
        ];
    }

    /**
     * @param array<string, string> $archivos
     */
    #[DataProvider('carpetasDeOtroSitio')]
    public function testElFrenoNoCambiaNadaEnLaCarpetaDeOtroSitio(array $archivos, string $motivo): void
    {
        $this->empaquetar('nuevo.tar.gz', ['public_html/index.html' => self::NUESTRA, 'servidor-formulario/migrar.php' => 'nuevo']);
        $this->prepararCarpeta($archivos);

        $this->afirmarQuePara($motivo, 'nuevo.tar.gz');
    }

    public function testElFrenoSigueElEnlaceDeOtroDominioDentroDePublicHtml(): void
    {
        $this->empaquetar('nuevo.tar.gz', ['public_html/index.html' => self::NUESTRA]);
        $this->prepararCarpeta(['public_html/index.html' => self::NUESTRA, 'otro/index.html' => 'otro']);
        symlink('../otro', $this->cuenta . '/public_html/otro.com');

        $this->afirmarQuePara('PARA: public_html/otro.com parece la carpeta de otro dominio. No se cambió nada.', 'nuevo.tar.gz');
    }

    /**
     * @return array<string, array{string, string}>
     */
    public static function paquetesQueNoSonDeEseDominio(): array
    {
        $canonical = static fn (string $direccion): string => "<link rel=\"canonical\" href=\"{$direccion}\">";

        return [
            'de otro' => [$canonical('https://otro.com/'), 'cliente.com'],
            'de otro que empieza igual' => [$canonical('https://cliente.com.co/'), 'cliente.com'],
            'de otro que termina igual' => [$canonical('https://micliente.com/'), 'cliente.com'],
            'sin canonical' => ['<title>Sin dueño</title>', 'cliente.com'],
            'con dos canonical' => [self::NUESTRA . $canonical('https://otro.com/'), 'cliente.com'],
            'con http' => [$canonical('http://cliente.com/'), 'cliente.com'],
            'el dominio con mayúsculas' => [self::NUESTRA, 'Cliente.com'],
            'el dominio con https' => [self::NUESTRA, 'https://cliente.com'],
            'el dominio sin cambiar' => [self::NUESTRA, '<dominio>'],
            'el dominio vacío' => [self::NUESTRA, ''],
        ];
    }

    #[DataProvider('paquetesQueNoSonDeEseDominio')]
    public function testElFrenoNoExtraeUnPaqueteQueNoEsDelDominio(string $portada, string $dominio): void
    {
        $this->empaquetar('ajeno.tar.gz', ['public_html/index.html' => $portada]);
        // Vacía: solo lo puede detener el paquete.
        $this->prepararCarpeta([]);

        $this->afirmarQuePara("PARA: el paquete no es de {$dominio}. No se cambió nada.", 'ajeno.tar.gz', $dominio);
    }

    public function testElFrenoParaSiElPaqueteNoTraePortadaONoSePuedeLeer(): void
    {
        $this->empaquetar('sin-portada.tar.gz', ['public_html/legal/x' => '']);
        $this->prepararCarpeta(['public_html/index.html' => self::NUESTRA]);
        $antes = $this->foto();

        $salida = $this->correr(self::ACTUALIZAR, 'sin-portada.tar.gz', codigo: 1);
        $this->assertSame('PARA: el paquete no es de cliente.com. No se cambió nada.', end($salida));
        $this->assertSame($antes, $this->foto());

        // Una portada que no se puede leer. Como root todo se lee: por eso es una carpeta.
        $this->empaquetar('nuevo.tar.gz', ['public_html/index.html' => self::NUESTRA]);
        $this->prepararCarpeta(['public_html/index.html/x' => '']);
        $this->afirmarQuePara('PARA: public_html tiene archivos que no son de cliente.com. No se cambió nada.', 'nuevo.tar.gz');
    }

    public function testSinPublicHtmlNoCreaNada(): void
    {
        $this->empaquetar('nuevo.tar.gz', ['public_html/index.html' => self::NUESTRA]);

        $this->afirmarQuePara('PARA: esta cuenta no tiene public_html. No se cambió nada.', 'nuevo.tar.gz');
    }

    /** El corte justo al escribir la portada: para, y sigue con lo que dice la guía. */
    public function testUnaPortadaCortadaSeSacaYSeRepite(): void
    {
        $nueva = self::NUESTRA . 'nueva';
        $config = 'servidor-formulario/config.php';
        $this->empaquetar('nuevo.tar.gz', ['public_html/index.html' => $nueva]);
        $this->prepararCarpeta(['public_html/index.html' => substr(self::NUESTRA, 0, -5), 'public_html/.user.ini' => 'ajuste', $config => self::CONFIG]);
        $this->afirmarQuePara('PARA: public_html tiene archivos que no son de cliente.com. No se cambió nada.', 'nuevo.tar.gz');

        unlink($this->cuenta . '/public_html/index.html');
        $this->assertSame(['.user.ini', 'index.html'], $this->correr(self::ACTUALIZAR, 'nuevo.tar.gz'));
        $this->assertSame(['public_html/.user.ini' => 'ajuste', 'public_html/index.html' => $nueva, $config => self::CONFIG], $this->publicados());
    }

    /** Un cambio de dominio a propósito: para, y sigue con lo que dice la guía. */
    public function testUnSitioQueCambiaDeDominioSeRetiraPrimero(): void
    {
        $nueva = '<link rel="canonical" href="https://nuevo.com/">';
        $config = 'servidor-formulario/config.php';
        $this->empaquetar('nuevo.tar.gz', ['public_html/index.html' => $nueva]);
        $this->prepararCarpeta(['public_html/index.html' => self::NUESTRA, $config => self::CONFIG]);
        $this->afirmarQuePara('PARA: public_html tiene archivos que no son de nuevo.com. No se cambió nada.', 'nuevo.tar.gz', 'nuevo.com');

        $this->escribir(['public_html/.user.ini' => 'ajuste']);
        $this->correr(self::RETIRAR);
        $this->correr(self::DEVOLVER);
        $this->afirmarQuePara("PARA: {$config} no es de nuevo.com. No se cambió nada.", 'nuevo.tar.gz', 'nuevo.com');

        $otro = str_replace('cliente.com', 'nuevo.com', self::CONFIG);
        $this->escribir([$config => $otro]);
        $this->assertSame(['.user.ini', 'index.html'], $this->correr(self::ACTUALIZAR, 'nuevo.tar.gz', 'nuevo.com'));
        $this->assertSame(['public_html/.user.ini' => 'ajuste', 'public_html/index.html' => $nueva, $config => $otro], $this->publicados());
    }

    /**
     * Se corta en cada orden que cambia algo. La carpeta sigue diciendo de quién es: otro
     * sitio no entra, y el mismo bloque termina el trabajo.
     */
    public function testSiSeCortaLaCarpetaSigueSiendoDeEsteSitioYSePuedeRepetir(): void
    {
        $nuevo = ['public_html/index.html' => self::NUESTRA . 'nuevo', 'public_html/legal/x' => 'nuevo', 'servidor-formulario/migrar.php' => 'nuevo'];
        $this->empaquetar('nuevo.tar.gz', $nuevo);
        $this->empaquetar('otro.tar.gz', ['public_html/index.html' => '<link rel="canonical" href="https://otro.com/">']);
        $sitio = ['public_html/index.html' => self::NUESTRA . 'viejo', 'public_html/vieja.html' => 'viejo', 'servidor-formulario/migrar.php' => 'viejo'];
        $config = ['servidor-formulario/config.php' => self::CONFIG];

        foreach (['primera vez' => [], 'sin formulario' => array_slice($sitio, 0, 2), 'con formulario' => $sitio + $config] as $caso => $archivos) {
            $cortes = 0;
            // mktemp, mkdir, mv, cp y los dos tar que escriben.
            for ($corte = 1; $corte <= 8; $corte++) {
                $this->prepararCarpeta($archivos);
                if (!$this->cortar('nuevo.tar.gz', $corte)) {
                    break;
                }
                $cortes++;
                $detalle = "{$caso}, corte {$corte}";
                if ($this->publicados() !== []) {
                    $antes = $this->foto();
                    $salida = $this->correr(self::ACTUALIZAR, 'otro.tar.gz', 'otro.com', 1);
                    $this->assertStringStartsWith('PARA: ', (string) end($salida), $detalle);
                    $this->assertSame($antes, $this->foto(), $detalle);
                }

                $this->correr(self::ACTUALIZAR, 'nuevo.tar.gz');

                $esperados = $nuevo + ($archivos === $sitio + $config ? $config : []);
                ksort($esperados);
                $this->assertSame($esperados, $this->publicados(), $detalle);
            }
            $this->assertSame(['primera vez' => 5, 'sin formulario' => 6, 'con formulario' => 7][$caso], $cortes, $caso);
        }
    }

    public function testSiFallaALaMitadDeExtraerLaPortadaYaDiceDeQuienEs(): void
    {
        $nuevo = ['public_html/index.html' => self::NUESTRA . 'nuevo', 'public_html/legal/x' => 'nuevo'];
        $this->empaquetar('nuevo.tar.gz', $nuevo);
        $this->prepararCarpeta([
            // Al extraer todo, anota lo que sacó, pierde una parte y falla, como con el disco lleno.
            'tar' => <<<'SH'
                #!/bin/sh
                case "$* " in
                    -xpzf*.gz\ public_html/index.html\ | -t* | -xz*) exec /bin/tar "$@" ;;
                esac
                /bin/tar -v "$@" > "$HOME/extraidos"
                rm -r public_html/legal
                exit 2
                SH,
        ]);
        chmod($this->cuenta . '/tar', 0755);

        $this->correr(self::ACTUALIZAR, 'nuevo.tar.gz', codigo: 2);

        $this->assertSame(['public_html/index.html' => self::NUESTRA . 'nuevo'], $this->publicados());
        // Ni siquiera la vuelve a escribir: tar borra el archivo antes de ponerlo.
        $this->assertSame(['public_html/legal/x'], file($this->cuenta . '/extraidos', FILE_IGNORE_NEW_LINES));
        unlink($this->cuenta . '/tar');
        $this->correr(self::ACTUALIZAR, 'nuevo.tar.gz');
        $this->assertSame($nuevo, $this->publicados());
    }

    public function testRetirarElSitioDosVecesNoDejaNadaPublicado(): void
    {
        foreach (['uno', 'dos'] as $version) {
            $this->escribir([
                'public_html/.htaccess' => $version,
                'public_html/index.html' => $version,
                'public_html/api/solicitud.php' => $version,
                'public_html/cgi-bin/x' => '',
                'public_html/.well-known/x' => '',
            ]);

            $this->assertSame(['.well-known', 'cgi-bin'], $this->correr(self::RETIRAR));
        }

        $retirados = array_map('file_get_contents', glob($this->cuenta . '/retirado-*/api/solicitud.php') ?: []);
        sort($retirados);
        $this->assertSame(['dos', 'uno'], $retirados);
    }

    public function testAlPonerloDeNuevoVuelvenSoloLosAjustesDelUltimoRetiro(): void
    {
        $this->escribir(['public_html/index.html' => 'nuevo']);
        $this->assertSame([], $this->correr(self::DEVOLVER));
        $this->assertSame(['public_html/index.html' => 'nuevo'], $this->publicados());

        // El último retiro es el de la hora más nueva en el nombre, aunque no sea el
        // archivo más nuevo. Ya no tenía php.ini, y el de antes no vuelve.
        $this->escribir([
            'retirado-20270105-090000-zzzz/.user.ini' => 'viejo',
            'retirado-20270105-090000-zzzz/php.ini' => 'viejo',
            'retirado-20270105-100000-aaaa/.user.ini' => 'último',
        ]);
        touch($this->cuenta . '/retirado-20270105-100000-aaaa/.user.ini', time() - 60);
        touch($this->cuenta . '/retirado-20270105-100000-aaaa', time() - 60);
        $this->assertSame([], $this->correr(self::DEVOLVER));
        $this->assertSame(
            ['public_html/.user.ini' => 'último', 'public_html/index.html' => 'nuevo'],
            $this->publicados(),
        );

        // Uno que ya está en public_html no se cambia.
        $this->escribir(['public_html/.user.ini' => 'de ahora']);
        $this->assertSame([], $this->correr(self::DEVOLVER));
        $this->assertSame('de ahora', file_get_contents($this->cuenta . '/public_html/.user.ini'));
    }

    public function testRetirarYPonerloDeNuevoDosVecesElMismoDia(): void
    {
        $sitio = ['public_html/index.html' => self::NUESTRA, 'servidor-formulario/migrar.php' => 'sitio'];
        $this->empaquetar('sitio.tar.gz', $sitio);
        $this->escribir($sitio + [
            'public_html/.user.ini' => 'ajuste',
            'public_html/php.ini' => 'ajuste',
            'servidor-formulario/config.php' => self::CONFIG,
            // El mismo comando, con la hora que diga el archivo ahora.
            'date' => "#!/bin/sh\nexec /bin/date -d \"$(cat \"\$HOME/ahora\")\" \"\$@\"\n",
        ]);
        chmod($this->cuenta . '/date', 0755);

        foreach (['09:59:59' => ['.user.ini', 'php.ini'], '10:00:00' => ['.user.ini']] as $hora => $ajustes) {
            $this->escribir(['ahora' => "2027-01-05 {$hora}"]);
            // Repetir el comando por error no deja una carpeta vacía como el último retiro.
            $this->correr(self::RETIRAR);
            $this->correr(self::RETIRAR);
            $this->assertSame(['servidor-formulario/config.php', 'servidor-formulario/migrar.php'], array_keys($this->publicados()));

            $this->correr(self::DEVOLVER);
            $this->correr(self::ACTUALIZAR, 'sitio.tar.gz');

            $esperados = $sitio + ['servidor-formulario/config.php' => self::CONFIG];
            foreach ($ajustes as $ajuste) {
                $esperados["public_html/{$ajuste}"] = 'ajuste';
            }
            ksort($esperados);
            $this->assertSame($esperados, $this->publicados(), $hora);
            // Entre los dos retiros se deja de usar php.ini.
            @unlink($this->cuenta . '/public_html/php.ini');
        }
        $retirados = array_map('basename', glob($this->cuenta . '/retirado-*') ?: []);
        $this->assertCount(2, $retirados);
        $this->assertMatchesRegularExpression('/^retirado-20270105-095959-\w{4}$/', $retirados[0]);
        $this->assertMatchesRegularExpression('/^retirado-20270105-100000-\w{4}$/', $retirados[1]);
    }

    /** Como en el paso 5 de «Subir una versión nueva»: de todas las carpetas, la copia más nueva. */
    private function copiarDeVuelta(): void
    {
        $copias = [
            ...(glob($this->cuenta . '/anterior-*/web/google123.html') ?: []),
            ...(glob($this->cuenta . '/retirado-*/google123.html') ?: []),
        ];
        usort($copias, static fn (string $a, string $b): int => filemtime($b) <=> filemtime($a));
        $this->assertNotSame([], $copias);
        exec('cp -p ' . escapeshellarg($copias[0]) . ' ' . escapeshellarg($this->cuenta . '/public_html/google123.html'));
    }

    /**
     * Deja en la cuenta solo los paquetes y estos archivos, con `public_html`.
     *
     * @param array<string, string> $archivos
     */
    private function prepararCarpeta(array $archivos): void
    {
        exec('cd ' . escapeshellarg($this->cuenta) . ' && find . -mindepth 1 -maxdepth 1 ! -name paquetes -exec rm -rf {} +');
        // PHP recuerda lo que había en cada ruta, y lo borró otro programa.
        clearstatcache(true);
        mkdir($this->cuenta . '/public_html');
        $this->escribir($archivos);
    }

    private function afirmarQuePara(string $motivo, string $paquete, string $dominio = 'cliente.com'): void
    {
        $antes = $this->foto();
        // Es lo único que sale: una lista de archivos parecería un éxito.
        $this->assertSame([$motivo], $this->correr(self::ACTUALIZAR, $paquete, $dominio, 1));
        $this->assertSame($antes, $this->foto());
    }

    /**
     * @return list<string> todo lo que hay en la cuenta, con su fecha y su contenido
     */
    private function foto(): array
    {
        exec('cd ' . escapeshellarg($this->cuenta) . " && find . -printf '%p %y %m %T@ %l\\n' | LC_ALL=C sort && find . -type f -exec sha256sum {} + | LC_ALL=C sort", $foto);

        return $foto;
    }

    /**
     * Corre el bloque y lo mata justo antes de la orden número `$corte` de las que cambian
     * algo. Da false si el bloque tiene menos.
     */
    private function cortar(string $paquete, int $corte): bool
    {
        $guia = str_replace("\r\n", "\n", (string) file_get_contents(__DIR__ . '/../../docs/publicar.md'));
        $this->assertSame(1, preg_match(self::ACTUALIZAR, $guia, $bloque));
        $comando = str_replace(['<dominio>', '<paquete>'], ['cliente.com', $paquete], $bloque[1]);
        // DEBUG corre antes de cada orden simple; -T lo lleva a los paréntesis.
        $trampa = 'n=0; contar() { case "$1" in mkdir*|"find public_html"*mv*|"find servidor"*|cp*|"tar -xp"*|anterior=*) n=$((n + 1)); [ "$n" -ne ' . $corte . ' ] || kill -9 "$BASHPID" ;; esac; }; set -T; trap \'contar "$BASH_COMMAND"\' DEBUG' . "\n";
        exec('HOME=' . escapeshellarg($this->cuenta) . ' bash -c ' . escapeshellarg($trampa . $comando) . ' 2>&1', $salida, $codigo);
        $this->assertContains($codigo, [0, 137], implode("\n", $salida));

        return $codigo === 137;
    }

    /**
     * @param array<string, string> $archivos
     */
    private function escribir(array $archivos): void
    {
        foreach ($archivos as $archivo => $contenido) {
            $ruta = "{$this->cuenta}/{$archivo}";
            @mkdir(dirname($ruta), 0755, true);
            file_put_contents($ruta, $contenido);
        }
    }

    /**
     * @param array<string, string> $archivos
     */
    private function empaquetar(string $nombre, array $archivos): void
    {
        $this->escribir($archivos);
        @mkdir($this->cuenta . '/paquetes');
        exec(
            'cd ' . escapeshellarg($this->cuenta) . ' && tar -czf paquetes/' . $nombre . ' '
            . implode(' ', array_map('escapeshellarg', array_keys($archivos))) . ' 2>&1',
            $salida,
            $codigo,
        );
        $this->assertSame(0, $codigo, implode("\n", $salida));
        exec('rm -rf ' . escapeshellarg($this->cuenta . '/public_html') . ' ' . escapeshellarg($this->cuenta . '/servidor-formulario'));
    }

    /**
     * @return array<string, string> lo que hay en las dos carpetas, por ruta
     */
    private function publicados(): array
    {
        exec('cd ' . escapeshellarg($this->cuenta) . ' && find public_html servidor-formulario -type f 2>/dev/null', $rutas);
        $archivos = [];
        foreach ($rutas as $ruta) {
            $archivos[$ruta] = (string) file_get_contents("{$this->cuenta}/{$ruta}");
        }
        ksort($archivos);

        return $archivos;
    }

    /**
     * Corre un comando de la guía en la cuenta. Lo que salga por error también
     * cuenta: quien publica lo ve.
     *
     * @return list<string>
     */
    private function correr(string $patron, string $paquete = '', string $dominio = 'cliente.com', int $codigo = 0): array
    {
        $guia = str_replace("\r\n", "\n", (string) file_get_contents(__DIR__ . '/../../docs/publicar.md'));
        $this->assertSame(1, preg_match($patron, $guia, $bloque));
        $comando = str_replace(['<dominio>', '<paquete>'], [$dominio, $paquete], $bloque[1]);
        exec('HOME=' . escapeshellarg($this->cuenta) . ' PATH="$HOME:$PATH" bash -c ' . escapeshellarg($comando) . ' 2>&1', $salida, $termino);
        $this->assertSame($codigo, $termino, implode("\n", $salida));

        return $salida;
    }
}
