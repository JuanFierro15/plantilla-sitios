<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use Closure;
use Pharos\Formulario\ControladorSolicitud;
use Pharos\Formulario\NotificadorNulo;
use Pharos\Formulario\Respuesta;
use Pharos\Formulario\ValidadorSolicitud;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use stdClass;

final class ServiciosVigentesTest extends TestCase
{
    private string $ruta;

    protected function setUp(): void
    {
        Soporte::limpiarBase();
        $this->ruta = sys_get_temp_dir() . '/pharos-servicios-' . bin2hex(random_bytes(4)) . '.json';
    }

    protected function tearDown(): void
    {
        if (is_file($this->ruta)) {
            unlink($this->ruta);
        }
    }

    /**
     * @param array<string, mixed> $vigentes
     * @param array<string, mixed> $cambios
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
     * @param array<string, string> $servicios
     * @param array<string, mixed> $cambios
     * @return array{resultado: Respuesta, lineas: list<string>}
     */
    private function enviarConServicios(array $servicios, array $cambios = []): array
    {
        $vigentes = Soporte::vigentes();
        $vigentes['servicios'] = $servicios;

        return $this->enviarCon($vigentes, $cambios);
    }

    /**
     * @param array<string, string> $servicios
     */
    private function escribirVigentesConServicios(array $servicios): void
    {
        $vigentes = Soporte::vigentes();
        $vigentes['servicios'] = $servicios;
        file_put_contents(
            $this->ruta,
            json_encode($vigentes, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR),
        );
    }

    public function testServiciosDelClienteYFijosSeGuardanConSuTipo(): void
    {
        $casos = [
            'faro' => 'cotizacion',
            'agora' => 'cotizacion',
            'asesoria' => 'cotizacion',
            'pqr' => 'pqr',
            'datos-personales' => 'datos-personales',
        ];
        foreach ($casos as $servicio => $tipoEsperado) {
            Soporte::limpiarBase();
            $payload = Soporte::payload();
            $payload['servicio'] = $servicio;
            $respuesta = Soporte::peticion('POST', $payload);
            $this->assertSame(201, $respuesta['status'], "{$servicio}: {$respuesta['cuerpo']}");
            $radicado = (string) $respuesta['json']['radicado'];
            $fila = Soporte::pdoAdmin()
                ->query("SELECT tipo, servicio FROM solicitudes WHERE radicado = '{$radicado}'")
                ->fetch();
            $this->assertIsArray($fila);
            $this->assertSame($tipoEsperado, $fila['tipo'], $servicio);
            $this->assertSame($servicio, $fila['servicio'], $servicio);
        }
    }

    public function testListaPropiaDeServiciosAceptaSusIdsYRechazaLoDemas(): void
    {
        $servicios = [
            'corte' => 'Corte de cabello',
            'barba' => 'Arreglo de barba',
        ];
        foreach (['corte', 'barba'] as $servicio) {
            $envio = $this->enviarConServicios($servicios, ['servicio' => $servicio]);
            $this->assertSame(201, $envio['resultado']->estado, json_encode($envio['resultado']->cuerpo));
        }
        $this->assertSame(2, Soporte::contar('solicitudes'));

        $rechazados = ['faro', 'Corte', ' corte', 'corte ', 'corte-', 1, '0'];
        foreach ($rechazados as $servicio) {
            $envio = $this->enviarConServicios($servicios, ['servicio' => $servicio]);
            $etiqueta = json_encode($servicio);
            $this->assertSame(422, $envio['resultado']->estado, $etiqueta);
            $this->assertSame(
                ['servicio' => 'Elige un servicio válido.'],
                $envio['resultado']->cuerpo['campos'] ?? null,
                $etiqueta,
            );
            $this->assertSame(2, Soporte::contar('solicitudes'), $etiqueta);
            $this->assertSame(2, Soporte::contar('consentimientos'), $etiqueta);
        }
    }

    /**
     * @return array<string, array{Closure}>
     */
    public static function serviciosInvalidos(): array
    {
        $casos = [];
        $poner = static fn (mixed $valor): Closure =>
            static function (array &$v) use ($valor): void {
                $v['servicios'] = $valor;
            };
        $casos['sin servicios'] = [static function (array &$v): void {
            unset($v['servicios']);
        }];
        $casos['servicios objeto vacío'] = [$poner(new stdClass())];
        $casos['servicios lista'] = [$poner(['faro'])];
        $casos['servicios lista vacía'] = [$poner([])];
        $casos['servicios texto'] = [$poner('faro')];
        $casos['clave numérica'] = [static function (array &$v): void {
            $v['servicios'] = ['1' => 'Etiqueta válida'];
        }];
        foreach (
            [
                'clave mayúscula' => 'Faro',
                'clave empieza por número' => '1corte',
                'clave empieza por guion' => '-corte',
                'clave termina en guion' => 'corte-',
                'clave con doble guion' => 'corte--fino',
                'clave con guion bajo' => 'corte_fino',
                'clave con tilde' => 'corté',
                'clave con salto de línea final' => "corte\n",
                'clave con mayúscula interior' => 'fAro',
                'clave con mayúscula interior tras guion' => 'menu-Qr',
                'clave de 31 caracteres' => 'a' . str_repeat('b', 30),
                'clave pqr' => 'pqr',
                'clave datos personales' => 'datos-personales',
            ]
            as $nombre => $clave
        ) {
            $casos[$nombre] = [static function (array &$v) use ($clave): void {
                $v['servicios'] = [$clave => 'Etiqueta válida'];
            }];
        }
        foreach (
            [
                'valor vacío' => '',
                'valor con espacio al inicio' => ' Corte',
                'valor con espacio al final' => 'Corte ',
                'valor con salto de línea' => "Corte\n",
                'valor con tabulación' => "Corte\t",
                'valor con delete' => "Corte\x7F",
                'valor con nulo' => "Cor\x00te",
                'valor con 0x1F' => "Cor\x1Fte",
                'valor con retorno de carro' => "Cor\rte",
                'valor con NEL interior' => "Corte\u{0085}Servicio: Falso",
                'valor con U+0080 interior' => "Cor\u{0080}te",
                'valor con U+009F interior' => "Cor\u{009F}te",
                'valor con separador de línea interior' => "Corte\u{2028}barba",
                'valor con separador de párrafo interior' => "Corte\u{2029}barba",
                'valor con espacio duro al final' => "Corte\u{00A0}",
                'valor con espacio em al inicio' => "\u{2003}Corte",
                'valor de 101 caracteres' => str_repeat('a', 101),
                'valor número' => 5,
            ]
            as $nombre => $valor
        ) {
            $casos[$nombre] = [static function (array &$v) use ($valor): void {
                $v['servicios'] = ['corte' => $valor];
            }];
        }
        $casos['segunda entrada mala'] = [static function (array &$v): void {
            $v['servicios'] = ['corte' => 'Corte', 'Mala' => 'Mala'];
        }];
        $casos['última entrada mala'] = [static function (array &$v): void {
            $v['servicios'] = [
                'corte' => 'Corte',
                'barba' => 'Arreglo de barba',
                'asesoria' => str_repeat('a', 101),
            ];
        }];

        return $casos;
    }

    #[DataProvider('serviciosInvalidos')]
    public function testServiciosInvalidosDan500YNoGuardanNada(Closure $romper): void
    {
        $vigentes = Soporte::vigentes();
        $romper($vigentes);

        $envio = $this->enviarCon($vigentes);

        $this->assertSame(500, $envio['resultado']->estado);
        $this->assertSame(['error' => 'interno'], $envio['resultado']->cuerpo);
        $this->assertSame(['solicitud: error interno'], $envio['lineas']);
        $this->assertSame(0, Soporte::contar('solicitudes'));
        $this->assertSame(0, Soporte::contar('consentimientos'));
    }

    public function testLimitesValidosDeServiciosYEtiquetasSeAceptan(): void
    {
        $clave30 = str_repeat('a', 30);
        $vigentes = Soporte::vigentes();
        $vigentes['servicios'][$clave30] = 'Corte de cabello';
        $envio = $this->enviarCon($vigentes, ['servicio' => $clave30]);
        $this->assertSame(201, $envio['resultado']->estado, json_encode($envio['resultado']->cuerpo));
        $this->assertSame([], $envio['lineas']);
        $guardado = Soporte::pdoAdmin()->query('SELECT servicio FROM solicitudes')->fetchColumn();
        $this->assertSame($clave30, $guardado);

        Soporte::limpiarBase();
        $vigentes = Soporte::vigentes();
        $vigentes['servicios']['faro'] = str_repeat('á', 100);
        $envio = $this->enviarCon($vigentes, ['servicio' => 'faro']);
        $this->assertSame(201, $envio['resultado']->estado, json_encode($envio['resultado']->cuerpo));

        Soporte::limpiarBase();
        $vigentes = Soporte::vigentes();
        $vigentes['servicios']['corte'] = 'Corte & barba <"premium"> áéí';
        $envio = $this->enviarCon($vigentes, ['servicio' => 'corte']);
        $this->assertSame(201, $envio['resultado']->estado, json_encode($envio['resultado']->cuerpo));
        $this->assertSame([], $envio['lineas']);

        foreach (['a' => 'A', 'b' => 'á'] as $id => $etiqueta) {
            Soporte::limpiarBase();
            $vigentes = Soporte::vigentes();
            $vigentes['servicios'][$id] = $etiqueta;
            $envio = $this->enviarCon($vigentes, ['servicio' => $id]);
            $this->assertSame(201, $envio['resultado']->estado, $id . ': ' . json_encode($envio['resultado']->cuerpo));
            $guardado = Soporte::pdoAdmin()->query('SELECT servicio FROM solicitudes')->fetchColumn();
            $this->assertSame($id, $guardado, $id);
        }

        foreach (['corte2', 'plan-360'] as $id) {
            Soporte::limpiarBase();
            $vigentes = Soporte::vigentes();
            $vigentes['servicios'][$id] = 'Etiqueta de ' . $id;
            $envio = $this->enviarCon($vigentes, ['servicio' => $id]);
            $this->assertSame(201, $envio['resultado']->estado, $id . ': ' . json_encode($envio['resultado']->cuerpo));
            $guardado = Soporte::pdoAdmin()->query('SELECT servicio FROM solicitudes')->fetchColumn();
            $this->assertSame($id, $guardado, $id);
        }
    }

    public function testElServidorNoGuardaLaListaDeServiciosEntrePeticiones(): void
    {
        $this->escribirVigentesConServicios(['corte' => 'Corte de cabello']);
        $config = Soporte::config();
        $config['vigentes'] = $this->ruta;
        $controlador = new ControladorSolicitud(
            $config,
            new RelojFijo(RelojFijo::utc('2026-12-19 12:00:00')),
            new NotificadorNulo(),
        );
        $enviar = static function (string $servicio) use ($controlador): Respuesta {
            $payload = Soporte::payload();
            $payload['servicio'] = $servicio;
            $cuerpo = json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);

            return $controlador->manejar(Soporte::servidorValido(), $cuerpo);
        };

        $primero = $enviar('corte');
        $this->assertSame(201, $primero->estado, json_encode($primero->cuerpo));

        $this->escribirVigentesConServicios(['barba' => 'Arreglo de barba']);
        $rechazado = $enviar('corte');
        $this->assertSame(422, $rechazado->estado);
        $this->assertSame(
            ['servicio' => 'Elige un servicio válido.'],
            $rechazado->cuerpo['campos'] ?? null,
        );
        $aceptado = $enviar('barba');
        $this->assertSame(201, $aceptado->estado, json_encode($aceptado->cuerpo));

        $filas = Soporte::pdoAdmin()->query('SELECT servicio FROM solicitudes ORDER BY id')->fetchAll();
        $this->assertSame([['servicio' => 'corte'], ['servicio' => 'barba']], $filas);
        $this->assertSame(2, Soporte::contar('consentimientos'));
    }

    public function testValidadorDirectoSinServiciosOConListaSoloAceptaLosFijos(): void
    {
        $base = Soporte::vigentes();
        $sinServicios = $base;
        unset($sinServicios['servicios']);
        $conLista = $base;
        $conLista['servicios'] = ['faro'];
        $origenes = (array) Soporte::config()['origenes'];

        foreach (['sin servicios' => $sinServicios, 'con lista' => $conLista] as $caso => $vigentes) {
            $validador = new ValidadorSolicitud($vigentes, $origenes);
            foreach (['faro', '0'] as $servicio) {
                $resultado = $validador->validar(['servicio' => $servicio] + Soporte::payload());
                $this->assertSame('Elige un servicio válido.', $resultado['errores']['servicio'] ?? null, "{$caso}: {$servicio}");
            }
            $pqr = Soporte::payload();
            $pqr['servicio'] = 'pqr';
            $pqr['mensaje'] = 'Quiero presentar una petición sobre mi pedido.';
            $resultado = $validador->validar($pqr);
            $this->assertArrayNotHasKey('servicio', $resultado['errores'], $caso);
            $this->assertSame('pqr', $resultado['limpio']['tipo'], $caso);
        }
    }
}
