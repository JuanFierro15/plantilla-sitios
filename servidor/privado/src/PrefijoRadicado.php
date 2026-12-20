<?php

declare(strict_types=1);

namespace Pharos\Formulario;

final class PrefijoRadicado
{
    public const FORMA = '/^[A-Z]{2,4}$/D';

    public static function esValido(mixed $valor): bool
    {
        return is_string($valor) && preg_match(self::FORMA, $valor) === 1;
    }
}
