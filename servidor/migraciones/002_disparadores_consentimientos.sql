-- Los consentimientos son solo de inserción: no se pueden editar ni borrar.
-- Cada disparador es una sola sentencia para no necesitar DELIMITER.
-- Se puede repetir: migrar.php deja como está un disparador que ya existe. No lo
-- quites para volver a crearlo: si se corta ahí, la base queda sin él. Para cambiar
-- uno publicado, otra migración crea el nuevo, con otro nombre, y después quita el viejo.

CREATE TRIGGER consentimientos_antes_update BEFORE UPDATE ON consentimientos FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consentimientos es solo de insercion';

CREATE TRIGGER consentimientos_antes_delete BEFORE DELETE ON consentimientos FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'consentimientos es solo de insercion';
