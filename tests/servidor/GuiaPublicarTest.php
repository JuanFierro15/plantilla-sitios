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
        $this->assertSame(['tar -xpzf', 'tar -xpzf'], $extraer[0]);
    }

    public function testActualizarYVolverAtrasSoloDejanLoQueTraeElPaquete(): void
    {
        $propios = [
            'public_html/.user.ini' => 'del hosting',
            'public_html/.well-known/x' => 'del hosting',
            'public_html/cgi-bin/x' => 'del hosting',
            'public_html/php.ini' => 'del hosting',
            'servidor-formulario/config.php' => 'clave',
        ];
        $viejo = [
            'public_html/.htaccess' => 'viejo',
            'public_html/index.html' => 'viejo',
            'public_html/legal/reembolso/index.html' => 'viejo',
            'servidor-formulario/migrar.php' => 'viejo',
        ];
        $nuevo = [
            'public_html/.htaccess' => 'nuevo',
            'public_html/index.html' => 'nuevo',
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

        $this->empaquetar('viejo.tar.gz', ['public_html/index.html' => 'viejo']);
        $this->empaquetar('nuevo.tar.gz', ['public_html/index.html' => 'nuevo']);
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
                'public_html/index.html' => 'viejo',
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
                'public_html/index.html' => 'viejo',
                'public_html/php.ini' => 'ajuste',
            ], $this->publicados(), implode(', ', $recorrido));
        }
    }

    public function testActualizarUnSitioSinFormulario(): void
    {
        $this->empaquetar('nuevo.tar.gz', ['public_html/index.html' => 'nuevo']);
        $this->escribir(['public_html/index.html' => 'viejo', 'public_html/otra.html' => 'viejo']);

        $this->assertSame(['index.html'], $this->correr(self::ACTUALIZAR, 'nuevo.tar.gz'));
        $this->assertSame(['public_html/index.html' => 'nuevo'], $this->publicados());
    }

    public function testActualizarConUnPaqueteQueNoSirveNoCambiaNada(): void
    {
        $archivos = ['public_html/index.html' => 'viejo', 'servidor-formulario/config.php' => 'clave'];
        $this->escribir($archivos + ['paquetes/cortado.tar.gz' => 'esto no es un paquete']);

        foreach (['no-existe.tar.gz', 'cortado.tar.gz'] as $paquete) {
            $salida = implode("\n", $this->correr(self::ACTUALIZAR, $paquete));

            $this->assertStringContainsString('tar: ', $salida, $paquete);
            $this->assertSame($archivos, $this->publicados(), $paquete);
            $this->assertSame([], glob($this->cuenta . '/anterior-*'), $paquete);
        }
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
        $sitio = ['public_html/index.html' => 'sitio', 'servidor-formulario/migrar.php' => 'sitio'];
        $this->empaquetar('sitio.tar.gz', $sitio);
        $this->escribir($sitio + [
            'public_html/.user.ini' => 'ajuste',
            'public_html/php.ini' => 'ajuste',
            'servidor-formulario/config.php' => 'clave',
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

            $esperados = $sitio + ['servidor-formulario/config.php' => 'clave'];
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
    private function correr(string $patron, string $paquete = ''): array
    {
        $guia = str_replace("\r\n", "\n", (string) file_get_contents(__DIR__ . '/../../docs/publicar.md'));
        $this->assertSame(1, preg_match($patron, $guia, $bloque));
        $comando = str_replace(['<dominio>', '<paquete>'], ['cliente.com', $paquete], $bloque[1]);
        exec('HOME=' . escapeshellarg($this->cuenta) . ' PATH="$HOME:$PATH" bash -c ' . escapeshellarg($comando) . ' 2>&1', $salida, $codigo);
        $this->assertSame(0, $codigo, implode("\n", $salida));

        return $salida;
    }
}
