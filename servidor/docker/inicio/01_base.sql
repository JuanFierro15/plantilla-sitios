-- Crea la base y los dos usuarios, como lo haria cPanel.
CREATE DATABASE IF NOT EXISTS pharos CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;

CREATE USER IF NOT EXISTS 'pharos_admin'@'%' IDENTIFIED BY 'clave_admin_pruebas';
GRANT ALL PRIVILEGES ON pharos.* TO 'pharos_admin'@'%';

CREATE USER IF NOT EXISTS 'pharos_sitio'@'%' IDENTIFIED BY 'clave_sitio_pruebas';
GRANT SELECT, INSERT, UPDATE, DELETE ON pharos.* TO 'pharos_sitio'@'%';

FLUSH PRIVILEGES;
