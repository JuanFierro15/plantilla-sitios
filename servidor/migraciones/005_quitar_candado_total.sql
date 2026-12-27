-- Quita el candado que nunca dejaba borrar una autorización: desde la 004 está
-- el que la deja borrar cuando vence. Va aparte para que el de siempre siga
-- puesto si la 004 falla o se corta.

DROP TRIGGER IF EXISTS consentimientos_antes_delete;
