-- Crea la base y los dos usuarios, como lo haria cPanel.
CREATE DATABASE IF NOT EXISTS sitio CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;

CREATE USER IF NOT EXISTS 'sitio_admin'@'%' IDENTIFIED BY 'clave_admin_pruebas';
GRANT ALL PRIVILEGES ON sitio.* TO 'sitio_admin'@'%';

CREATE USER IF NOT EXISTS 'sitio_web'@'%' IDENTIFIED BY 'clave_sitio_pruebas';
GRANT SELECT, INSERT, UPDATE, DELETE ON sitio.* TO 'sitio_web'@'%';

FLUSH PRIVILEGES;
