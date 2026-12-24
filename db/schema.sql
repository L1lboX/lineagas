-- Esquema MySQL para Línea Gas (panel /admin y web pública)

-- 1. Tabla de Usuarios (Administradores del panel)
CREATE TABLE IF NOT EXISTS usuarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  usuario VARCHAR(50) NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  activo BOOLEAN DEFAULT TRUE,
  creado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 2. Tabla de Marcas (utf8mb4_unicode_ci ya es case-insensitive en UNIQUE)
CREATE TABLE IF NOT EXISTS marcas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(50) NOT NULL UNIQUE,
  activo BOOLEAN DEFAULT TRUE,
  orden INT DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 3. Tabla de Productos (imagen guardada directo en MySQL como LONGBLOB)
CREATE TABLE IF NOT EXISTS productos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  marca_id INT NULL,
  categoria VARCHAR(40) NOT NULL,
  precio DECIMAL(10, 2) NOT NULL,
  precio_descuento DECIMAL(10, 2) NULL,
  oferta_fin DATETIME NULL,
  imagen LONGBLOB NOT NULL,
  imagen_tipo VARCHAR(30) NOT NULL,
  activo BOOLEAN DEFAULT TRUE,
  orden INT DEFAULT 0,
  actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_productos_marca FOREIGN KEY (marca_id) REFERENCES marcas(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 4. Tabla de Teléfonos y WhatsApp (filas fijas editables)
CREATE TABLE IF NOT EXISTS telefonos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  etiqueta VARCHAR(100) NOT NULL,
  numero VARCHAR(30) NOT NULL,
  whatsapp BOOLEAN DEFAULT FALSE,
  activo BOOLEAN DEFAULT TRUE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- 5. Tabla de Publicidad (banner guardado directo en MySQL como LONGBLOB)
CREATE TABLE IF NOT EXISTS publicidad (
  id INT AUTO_INCREMENT PRIMARY KEY,
  titulo VARCHAR(100) NOT NULL,
  enlace VARCHAR(500) NULL,
  imagen LONGBLOB NOT NULL,
  imagen_tipo VARCHAR(30) NOT NULL,
  activo BOOLEAN DEFAULT FALSE,
  actualizado_en TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
