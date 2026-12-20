<?php

declare(strict_types=1);

$conexion = curl_init('http://localhost/api/solicitud.php');
curl_setopt($conexion, CURLOPT_RETURNTRANSFER, true);
curl_setopt($conexion, CURLOPT_TIMEOUT, 3);
curl_exec($conexion);
$codigo = (int) curl_getinfo($conexion, CURLINFO_HTTP_CODE);
exit($codigo > 0 ? 0 : 1);
