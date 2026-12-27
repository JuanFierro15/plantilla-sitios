-- Para borrar la prueba de una autorización cuando vence: la tabla de las que
-- hay que conservar, la fecha de supresión puesta por la base y el candado que
-- solo deja borrar 3 años después de esa fecha. Todo se puede repetir.

CREATE TABLE IF NOT EXISTS conservar_pruebas (
  radicado VARCHAR(20) NOT NULL,
  hasta DATE NOT NULL,
  PRIMARY KEY (radicado),
  CONSTRAINT fk_conservar_prueba_radicado FOREIGN KEY (radicado) REFERENCES solicitudes (radicado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

DROP TRIGGER IF EXISTS solicitudes_fecha_supresion;
CREATE TRIGGER solicitudes_fecha_supresion BEFORE UPDATE ON solicitudes FOR EACH ROW SET NEW.suprimida_utc = IF(NEW.estado <> 'suprimida', NULL, IF(OLD.estado = 'suprimida' AND OLD.suprimida_utc IS NOT NULL, OLD.suprimida_utc, UTC_TIMESTAMP()));

-- Si cambia esta condición, cambia también Vencimientos::evaluarPruebas().
DROP TRIGGER IF EXISTS consentimientos_borrar_vencidos;
CREATE TRIGGER consentimientos_borrar_vencidos BEFORE DELETE ON consentimientos FOR EACH ROW IF NOT EXISTS (SELECT 1 FROM solicitudes WHERE radicado = OLD.radicado AND estado = 'suprimida' AND suprimida_utc <= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 3 YEAR)) THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consentimientos es solo de insercion hasta que venza el plazo tras suprimir la solicitud'; END IF;
