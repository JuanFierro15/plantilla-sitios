<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Closure;
use Pharos\Formulario\ComandoTitular;
use Pharos\Formulario\ControladorSolicitud;
use Pharos\Formulario\NotificadorNulo;
use Pharos\Formulario\RegistroSolicitudes;
use Pharos\Formulario\Respuesta;
use Pharos\Formulario\Titular;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use RuntimeException;

final class PrefijoRadicadoTest extends TestCase
{
    /** @var list<string> */
    private array $carpetas = [];

    protected function setUp(): void
    {
        Soporte::limpiarBase();
    }

    protected function tearDown(): void
    {
        foreach ($this->carpetas as $carpeta) {
            if (is_dir($carpeta)) {
                exec('rm -rf ' . escapeshellarg($carpeta));
            }
        }
        $this->carpetas = [];
    }

    /**
     * @param array<string, mixed> $cambios
     * @return array{resultado: Respuesta, lineas: list<string>}
     */
    private function enviarCon(array $cambios, ?ControladorSolicitud $controlador = null): array
    {
        if ($controlador === null) {
            $config = array_merge(Soporte::config(), $cambios);
            $controlador = new ControladorSolicitud(
                $config,
                new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
                new NotificadorNulo(),
            );
        }
        $cuerpo = json_encode(Soporte::payload(), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        return Soporte::capturarLog(
            static fn (): Respuesta => $controlador->manejar(Soporte::servidorValido(), $cuerpo),
        );
    }

    public function testRadicadosConPrefijoConfiguradoYSusLimites(): void
    {
        $envio = $this->enviarCon(['prefijo_radicado' => 'PH']);
        $this->assertSame(201, $envio['resultado']->estado, json_encode($envio['resultado']->cuerpo));
        $this->assertSame('PH-20261219-0001', $envio['resultado']->cuerpo['radicado']);

        Soporte::limpiarBase();
        $config = array_merge(Soporte::config(), ['prefijo_radicado' => 'SW']);
        $controlador = new ControladorSolicitud(
            $config,
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorNulo(),
        );
        $primero = $this->enviarCon([], $controlador);
        $segundo = $this->enviarCon([], $controlador);
        $this->assertSame(201, $primero['resultado']->estado, json_encode($primero['resultado']->cuerpo));
        $this->assertSame(201, $segundo['resultado']->estado, json_encode($segundo['resultado']->cuerpo));
        $this->assertSame('SW-20261219-0001', $primero['resultado']->cuerpo['radicado']);
        $this->assertSame('SW-20261219-0002', $segundo['resultado']->cuerpo['radicado']);
        $filas = Soporte::pdoAdmin()->query('SELECT radicado FROM solicitudes ORDER BY id')->fetchAll();
        $this->assertSame(
            [['radicado' => 'SW-20261219-0001'], ['radicado' => 'SW-20261219-0002']],
            $filas,
        );

        Soporte::limpiarBase();
        $cuatro = $this->enviarCon(['prefijo_radicado' => 'ABCD']);
        $this->assertSame(201, $cuatro['resultado']->estado, json_encode($cuatro['resultado']->cuerpo));
        $radicado = (string) $cuatro['resultado']->cuerpo['radicado'];
        $this->assertSame('ABCD-20261219-0001', $radicado);
        $guardado = Soporte::pdoAdmin()->query('SELECT radicado FROM solicitudes')->fetchColumn();
        $this->assertSame($radicado, $guardado);
    }

    /**
     * @return array<string, array{Closure}>
     */
    public static function prefijosInvalidos(): array
    {
        $poner = static fn (mixed $valor): Closure =>
            static function (array $config) use ($valor): array {
                $config['prefijo_radicado'] = $valor;

                return $config;
            };

        return [
            'ausente' => [static function (array $config): array {
                unset($config['prefijo_radicado']);

                return $config;
            }],
            'A' => [$poner('A')],
            'ABCDE' => [$poner('ABCDE')],
            'sw minúscula' => [$poner('sw')],
            'S1 con número' => [$poner('S1')],
            'SÑ con tilde' => [$poner('SÑ')],
            'SW con espacio final' => [$poner('SW ')],
            'SW con salto de línea final' => [$poner("SW\n")],
            'SW con guion' => [$poner('SW-')],
            'número' => [$poner(5)],
            'arreglo' => [$poner(['SW'])],
        ];
    }

    #[DataProvider('prefijosInvalidos')]
    public function testPrefijoInvalidoDa500SinGuardarYNombraLaClave(Closure $cambiar): void
    {
        $config = $cambiar(Soporte::config());
        $controlador = new ControladorSolicitud(
            $config,
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorNulo(),
        );
        $cuerpo = json_encode(Soporte::payload(), JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

        $envio = Soporte::capturarLog(
            static fn (): Respuesta => $controlador->manejar(Soporte::servidorValido(), $cuerpo),
        );

        $this->assertSame(500, $envio['resultado']->estado);
        $this->assertSame(['error' => 'interno'], $envio['resultado']->cuerpo);
        $this->assertSame(
            ["solicitud: configuracion invalida: La clave 'prefijo_radicado' de la configuración no es válida."],
            $envio['lineas'],
        );
        $this->assertSame(0, Soporte::contar('solicitudes'));
        $this->assertSame(0, Soporte::contar('consentimientos'));
    }

    /**
     * @param Closure(array<string, mixed>): array<string, mixed>|null $cambiar
     */
    private function crearEjecutable(?Closure $cambiar = null): string
    {
        $carpeta = sys_get_temp_dir() . '/titular-prefijo-' . bin2hex(random_bytes(5));
        mkdir($carpeta . '/vendor', 0777, true);
        $this->carpetas[] = $carpeta;
        copy('/home/sitio/servidor-formulario/titular.php', $carpeta . '/titular.php');
        file_put_contents(
            $carpeta . '/vendor/autoload.php',
            "<?php\nreturn require '/home/sitio/servidor-formulario/vendor/autoload.php';\n",
        );
        $config = Soporte::config();
        if ($cambiar !== null) {
            $config = $cambiar($config);
        }
        file_put_contents(
            $carpeta . '/config.php',
            "<?php\n\nreturn " . var_export($config, true) . ";\n",
        );

        return $carpeta;
    }

    /**
     * @param list<string> $argumentos
     * @return array{codigo: int, salida: string, error: string}
     */
    private function ejecutarEn(string $carpeta, array $argumentos): array
    {
        $proceso = proc_open(
            array_merge(['php', $carpeta . '/titular.php'], $argumentos),
            [0 => ['pipe', 'r'], 1 => ['pipe', 'w'], 2 => ['pipe', 'w']],
            $tubos,
        );
        if (!is_resource($proceso)) {
            throw new RuntimeException('No se pudo iniciar titular.php');
        }
        fclose($tubos[0]);
        $salida = (string) stream_get_contents($tubos[1]);
        $error = (string) stream_get_contents($tubos[2]);
        fclose($tubos[1]);
        fclose($tubos[2]);
        $codigo = proc_close($proceso);

        return ['codigo' => $codigo, 'salida' => $salida, 'error' => $error];
    }

    private function insertarSolicitud(string $radicado): void
    {
        $insercion = Soporte::pdoAdmin()->prepare(
            'INSERT INTO solicitudes '
            . '(radicado, creada_utc, tipo, servicio, nombre, telefono, mensaje, estado) '
            . 'VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        );
        $insercion->execute([
            $radicado,
            '2026-12-19 12:00:00',
            'cotizacion',
            'agora',
            'Ana Pérez',
            '3000000000',
            'Quiero una página para mi tienda.',
            'nueva',
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function fila(string $radicado): array
    {
        $consulta = Soporte::pdoAdmin()->prepare('SELECT * FROM solicitudes WHERE radicado = ?');
        $consulta->execute([$radicado]);
        $fila = $consulta->fetch();
        $this->assertIsArray($fila);

        return $fila;
    }

    /**
     * @return array<string, list<array<string, mixed>>>
     */
    private function instantaneas(): array
    {
        $pdo = Soporte::pdoAdmin();
        $tablas = ['solicitudes', 'consentimientos', 'eventos_titular', 'limite_envios', 'consecutivos', 'migraciones'];
        $resultado = [];
        foreach ($tablas as $tabla) {
            $resultado[$tabla] = $pdo->query("SELECT * FROM {$tabla} ORDER BY 1")->fetchAll();
        }

        return $resultado;
    }

    private function errorDeFormato(): string
    {
        return "Error: El radicado no tiene el formato válido.\n"
            . 'Uso: php titular.php suprimir <radicado> --canal <canal> --atendio <nombre> [--detalle <texto>]'
            . ' | evento <tipo> [--radicado <radicado>] --canal <canal> --atendio <nombre> [--detalle <texto>]'
            . ' | buscar <telefono>'
            . ' | vencidas'
            . ' | borrar-vencida <radicado> --atendio <nombre> [--plazo <años>] [--detalle <texto>]'
            . ' | conservar <radicado> --hasta <AAAA-MM-DD> --atendio <nombre> --detalle <motivo>'
            . ' [--confirmar-anios <años>] [--corrige <AAAA-MM-DD>]'
            . ' | borrar-prueba <radicado> --atendio <nombre> [--plazo <años>] [--detalle <texto>]'
            . "\n";
    }

    public function testComandoConPrefijoInvalidoNoSeConstruye(): void
    {
        $titular = new Titular(Soporte::pdoSitio(), new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')));
        foreach (['', 'S', 'sw', 'SWXYZ', 'S1', 'SW-'] as $prefijo) {
            try {
                new ComandoTitular($titular, $prefijo);
                $this->fail("Se construyó con el prefijo '{$prefijo}'");
            } catch (\InvalidArgumentException $excepcion) {
                $this->assertSame('prefijo_radicado', $excepcion->getMessage(), $prefijo);
            }
        }
    }

    public function testRegistroConPrefijoInvalidoNoSeConstruye(): void
    {
        foreach (['', 'S', 'sw', 'SWXYZ', 'S1', 'SW-'] as $prefijo) {
            try {
                new RegistroSolicitudes(Soporte::pdoSitio(), $prefijo);
                $this->fail("Se construyó con el prefijo '{$prefijo}'");
            } catch (\InvalidArgumentException $excepcion) {
                $this->assertSame('prefijo_radicado', $excepcion->getMessage(), $prefijo);
            }
        }
        $this->assertSame(0, Soporte::contar('consecutivos'));
    }

    public function testComandoRechazaRadicadoConGuionInicial(): void
    {
        $reloj = new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00'));
        $comando = new ComandoTitular(new Titular(Soporte::pdoSitio(), $reloj), 'SW');
        $resultado = $comando->ejecutar('cli', [
            'suprimir',
            '-20261219-0001',
            '--canal',
            'whatsapp',
            '--atendio',
            'Juan',
        ]);

        $this->assertSame(2, $resultado['codigo']);
        $this->assertSame('', $resultado['salida']);
        $this->assertSame($this->errorDeFormato(), $resultado['error']);
        $this->assertSame(0, Soporte::contar('eventos_titular'));
        $this->assertSame(0, Soporte::contar('solicitudes'));
    }

    public function testTitularAceptaSuPrefijoYRechazaOtrosConElErrorDeFormato(): void
    {
        $this->insertarSolicitud('SW-20261219-0001');
        $this->insertarSolicitud('PH-20261219-0001');
        $this->insertarSolicitud('sw-20261220-0001');
        $carpeta = $this->crearEjecutable(static function (array $config): array {
            $config['prefijo_radicado'] = 'SW';

            return $config;
        });
        $errorFormato = $this->errorDeFormato();

        foreach (['PH-20261219-0001', 'sw-20261220-0001'] as $radicado) {
            $antes = $this->fila($radicado);
            $resultado = $this->ejecutarEn($carpeta, [
                'suprimir',
                $radicado,
                '--canal',
                'whatsapp',
                '--atendio',
                'Juan',
            ]);
            $this->assertSame(2, $resultado['codigo'], $radicado);
            $this->assertSame('', $resultado['salida'], $radicado);
            $this->assertSame($errorFormato, $resultado['error'], $radicado);
            $this->assertSame($antes, $this->fila($radicado), $radicado);
            $this->assertSame(0, Soporte::contar('eventos_titular'), $radicado);
        }

        foreach (["SW-20261219-0001\n", 'SW-202612190-0001', 'SW-2026121A-0001'] as $radicado) {
            $resultado = $this->ejecutarEn($carpeta, [
                'suprimir',
                $radicado,
                '--canal',
                'whatsapp',
                '--atendio',
                'Juan',
            ]);
            $this->assertSame(2, $resultado['codigo'], json_encode($radicado));
            $this->assertSame('', $resultado['salida'], json_encode($radicado));
            $this->assertSame($errorFormato, $resultado['error'], json_encode($radicado));
            $this->assertSame(0, Soporte::contar('eventos_titular'), json_encode($radicado));
        }

        $aceptado = $this->ejecutarEn($carpeta, [
            'suprimir',
            'SW-20261219-0001',
            '--canal',
            'whatsapp',
            '--atendio',
            'Juan',
        ]);
        $this->assertSame(0, $aceptado['codigo'], $aceptado['error']);
        $this->assertSame("Solicitud SW-20261219-0001 suprimida.\n", $aceptado['salida']);
        $this->assertSame('', $aceptado['error']);
        $fila = $this->fila('SW-20261219-0001');
        $this->assertSame('suprimida', $fila['estado']);
        $this->assertNull($fila['nombre']);
        $this->assertNull($fila['telefono']);
        $this->assertNull($fila['mensaje']);
        $eventos = Soporte::pdoAdmin()
            ->query('SELECT radicado, tipo FROM eventos_titular')
            ->fetchAll();
        $this->assertSame([['radicado' => 'SW-20261219-0001', 'tipo' => 'supresion']], $eventos);
        $this->assertSame('nueva', $this->fila('PH-20261219-0001')['estado']);
        $this->assertSame('nueva', $this->fila('sw-20261220-0001')['estado']);

        $this->insertarSolicitud('SW-20261221-0001');
        $this->insertarSolicitud('PH-20261221-0001');
        $eventoRechazado = $this->ejecutarEn($carpeta, [
            'evento',
            'baja-publicidad',
            '--radicado',
            'PH-20261221-0001',
            '--canal',
            'correo',
            '--atendio',
            'Juan',
        ]);
        $this->assertSame(2, $eventoRechazado['codigo']);
        $this->assertSame('', $eventoRechazado['salida']);
        $this->assertSame($errorFormato, $eventoRechazado['error']);
        $this->assertSame(1, Soporte::contar('eventos_titular'));
        $eventoAceptado = $this->ejecutarEn($carpeta, [
            'evento',
            'baja-publicidad',
            '--radicado',
            'SW-20261221-0001',
            '--canal',
            'correo',
            '--atendio',
            'Juan',
        ]);
        $this->assertSame(0, $eventoAceptado['codigo'], $eventoAceptado['error']);
        $this->assertSame("Evento baja-publicidad registrado.\n", $eventoAceptado['salida']);
        $this->assertSame('', $eventoAceptado['error']);
        $this->assertSame(2, Soporte::contar('eventos_titular'));
        $this->assertSame('nueva', $this->fila('PH-20261221-0001')['estado']);
    }

    #[DataProvider('prefijosInvalidos')]
    public function testTitularConPrefijoInvalidoSaleConUnoSinTocarLaBaseNiFiltrarConfiguracion(Closure $cambiar): void
    {
        $this->insertarSolicitud('SW-20261219-0001');
        $antes = $this->instantaneas();
        $carpeta = $this->crearEjecutable(static function (array $config) use ($cambiar): array {
            $config = $cambiar($config);
            $config['sal_ip'] = 'TRAMPA-sal-que-no-debe-salir-1234567890';
            $config['base_datos']['contrasena'] = 'TRAMPA-clave-sitio-que-no-debe-salir';
            $config['base_datos_admin']['contrasena'] = 'TRAMPA-clave-admin-que-no-debe-salir';
            $config['correo']['contrasena'] = 'TRAMPA-clave-correo-que-no-debe-salir';

            return $config;
        });

        $resultado = $this->ejecutarEn($carpeta, ['buscar', '3000000000']);

        $this->assertSame(1, $resultado['codigo']);
        $this->assertSame('', $resultado['salida']);
        $lineas = array_values(array_filter(explode("\n", $resultado['error']), static fn (string $l): bool => $l !== ''));
        $this->assertCount(1, $lineas);
        $this->assertSame('titular: configuracion invalida: prefijo_radicado.', $lineas[0]);
        $this->assertStringNotContainsString('TRAMPA', $resultado['error']);
        $this->assertStringNotContainsString('sal-de-pruebas', $resultado['error']);
        $this->assertStringNotContainsString('pharos.example', $resultado['error']);
        $this->assertSame($antes, $this->instantaneas());
    }
}
