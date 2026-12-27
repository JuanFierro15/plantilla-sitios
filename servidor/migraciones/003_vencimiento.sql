-- Para borrar solicitudes por plazo: dos tipos de evento más y la tabla de las
-- que hay que conservar hasta una fecha. Las dos sentencias se pueden repetir.

ALTER TABLE eventos_titular MODIFY tipo ENUM('revocacion', 'baja-publicidad', 'supresion', 'consulta', 'reclamo', 'vencimiento', 'conservacion') NOT NULL;

CREATE TABLE IF NOT EXISTS conservar_solicitudes (
  radicado VARCHAR(20) NOT NULL,
  hasta DATE NOT NULL,
  PRIMARY KEY (radicado),
  CONSTRAINT fk_conservar_radicado FOREIGN KEY (radicado) REFERENCES solicitudes (radicado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
