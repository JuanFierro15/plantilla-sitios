<?php

declare(strict_types=1);

namespace Pharos\Pruebas;

use PHPUnit\Framework\TestCase;

final class DocumentacionServidorTest extends TestCase
{
    public function testReadmeDocumentaElServidorAntesDeComandos(): void
    {
        $raiz = dirname(__DIR__, 2);
        $ruta = $raiz . '/README.md';
        $this->assertFileExists($ruta);
        $contenido = (string) file_get_contents($ruta);

        $inicio = strpos($contenido, '## Servidor del formulario');
        $comandos = strpos($contenido, '## Comandos');
        $this->assertIsInt($inicio);
        $this->assertIsInt($comandos);
        $this->assertLessThan($comandos, $inicio);

        $seccion = substr($contenido, $inicio, $comandos - $inicio);
        $obligatorios = [
            'servidor/publico/solicitud.php',
            'public_html/api/solicitud.php',
            'servidor-formulario/',
            'servidor/privado/',
            'public_html',
            'vendor/autoload.php',
            'composer install',
            'servidor/migraciones/',
            "dirname(__DIR__) . '/migraciones'",
            'servidor-formulario/migraciones/',
            'sitio_web',
            'sitio_admin',
            'SELECT, INSERT, UPDATE, DELETE',
            'disparadores',
            'TRIGGER',
            'SUPER',
            'log_bin_trust_function_creators',
            'config.ejemplo.php',
            'config.php',
            'origenes',
            'limite_por_hora',
            'sal_ip',
            'prefijo_radicado',
            'vigentes',
            'base_datos',
            'base_datos_admin',
            'correo',
            'vigentes.json',
            'servicios',
            'error interno',
            'php migrar.php',
            'php titular.php suprimir',
            'php titular.php evento',
            'php titular.php buscar',
            'npm run test:servidor',
            'Docker',
        ];
        foreach ($obligatorios as $texto) {
            $this->assertStringContainsString($texto, $seccion, $texto);
        }

        $seccionComandos = substr($contenido, $comandos);
        $this->assertStringContainsString('npm run test:servidor', $seccionComandos);

        $this->assertFileExists($raiz . '/servidor/publico/solicitud.php');
        $this->assertFileExists($raiz . '/servidor/privado/config.ejemplo.php');
        $this->assertDirectoryExists($raiz . '/servidor/migraciones');
        $this->assertFileExists($raiz . '/servidor/privado/migrar.php');
        $this->assertFileExists($raiz . '/servidor/privado/titular.php');
    }
}
