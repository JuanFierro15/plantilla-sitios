-- Tablas del formulario y del registro de consentimientos.
-- Compatible con MySQL 5.7 / MariaDB 10.6.

CREATE TABLE IF NOT EXISTS solicitudes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  radicado VARCHAR(20) NOT NULL,
  creada_utc DATETIME NOT NULL,
  tipo ENUM('cotizacion', 'pqr', 'datos-personales') NOT NULL,
  servicio VARCHAR(30) NOT NULL,
  nombre VARCHAR(120) NULL,
  telefono VARCHAR(20) NULL,
  mensaje TEXT NULL,
  estado ENUM('nueva', 'atendida', 'suprimida') NOT NULL DEFAULT 'nueva',
  suprimida_utc DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_solicitudes_radicado (radicado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS consentimientos (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  radicado VARCHAR(20) NOT NULL,
  creado_utc DATETIME NOT NULL,
  ip VARCHAR(45) NOT NULL,
  user_agent VARCHAR(500) NOT NULL,
  pagina_url VARCHAR(500) NOT NULL,
  terminos_version INT UNSIGNED NOT NULL,
  terminos_huella CHAR(64) NOT NULL,
  terminos_texto VARCHAR(300) NOT NULL,
  datos_version INT UNSIGNED NOT NULL,
  datos_huella CHAR(64) NOT NULL,
  datos_texto VARCHAR(300) NOT NULL,
  obligatorias_marcadas TINYINT(1) NOT NULL,
  publicidad TINYINT(1) NOT NULL,
  publicidad_texto VARCHAR(300) NOT NULL,
  metodo VARCHAR(100) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_consentimientos_radicado (radicado),
  CONSTRAINT fk_consentimientos_radicado FOREIGN KEY (radicado) REFERENCES solicitudes (radicado)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS eventos_titular (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  radicado VARCHAR(20) NULL,
  tipo ENUM('revocacion', 'baja-publicidad', 'supresion', 'consulta', 'reclamo') NOT NULL,
  fecha_utc DATETIME NOT NULL,
  canal VARCHAR(30) NOT NULL,
  atendido_por VARCHAR(60) NOT NULL,
  detalle VARCHAR(1000) NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS consecutivos (
  fecha DATE NOT NULL,
  ultimo INT UNSIGNED NOT NULL,
  PRIMARY KEY (fecha)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS limite_envios (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  ip_huella CHAR(64) NOT NULL,
  creado_utc DATETIME NOT NULL,
  PRIMARY KEY (id),
  KEY idx_limite_envios_ip_fecha (ip_huella, creado_utc)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
