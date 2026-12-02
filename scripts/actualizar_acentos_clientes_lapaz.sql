-- ============================================================================
-- SCRIPT DE ACTUALIZACIÓN DE ACENTOS - CLIENTES Y PERSONAS (SUCURSAL LA PAZ)
-- Fuente: Clientes LP (acentos).xlsx
-- Registros incluidos: 94 clientes con acentos/ñ (81 nombreTienda, 39 personas)
-- Ejecutar en DBeaver seleccionando todo y presionando Alt+X (Ejecutar Script SQL)
-- Nota:
--   - Solo actualiza los campos con acentos (NULL indica mantener el valor actual).
--   - Si una persona tiene acento en nombres o apellidos, actualiza ambos en pareja
--     para evitar inconsistencias de separación de palabras.
--   - Restringido estrictamente a Sucursal La Paz y clientes activos (no eliminados).
-- ============================================================================

BEGIN;

CREATE TEMP TABLE tmp_clientes_lp_acentos (
    codigo VARCHAR(50) PRIMARY KEY,
    nombre_tienda VARCHAR(150),
    nombres VARCHAR(100),
    apellidos VARCHAR(100)
) ON COMMIT DROP;

INSERT INTO tmp_clientes_lp_acentos (codigo, nombre_tienda, nombres, apellidos) VALUES
    ('1005', 'Raúl Ortega', 'Raúl', 'Ortega'),
    ('1007', 'José Lopez', 'José Lopez', '(Caranavi Yungas)'),
    ('1011', NULL, 'Rubén', 'Quispe'),
    ('1013', 'Ferretería Gabo', 'Juan Rubén', 'Cordón Saavedra'),
    ('1014', 'Juan Carlos Fernández Quenta', 'Juan Carlos', 'Fernández Quenta'),
    ('1015', 'Pacífico Chambi Ruiz', 'Pacífico', 'Chambi Ruiz'),
    ('1022', 'Pinturas Barañado', 'Eliana', 'Barañado N.'),
    ('1023', 'Ferretería Silvia', NULL, NULL),
    ('1026', 'Ferretería Alquímica', NULL, NULL),
    ('1030', 'Ferretería Lucero', NULL, NULL),
    ('1031', NULL, 'Raul', 'Gutiérrez'),
    ('1034', 'Ferretería Luisito', NULL, NULL),
    ('1036', 'Ferretería Emanuel (Betty)', 'Ferretería', 'Emanuel (Betty)'),
    ('1043', 'Hernán Gironda', 'Hernán', 'Gironda'),
    ('1048', 'Ferretería E y M', 'Mónica', 'Challco'),
    ('1049', 'Ferretería Jam', NULL, NULL),
    ('1056', 'Pinturas Doña Nely', NULL, NULL),
    ('1059', 'Ferretería Victoria', NULL, NULL),
    ('1069', 'Ferretería Olga', NULL, NULL),
    ('1070', 'Ferretería El Gran constructor', NULL, NULL),
    ('1071', 'Ferretería Torito', NULL, NULL),
    ('2002', NULL, 'Benjamín', 'Sahua'),
    ('2007', 'Ferretería Melany', NULL, NULL),
    ('2010', NULL, 'Jenny', 'Alarcón'),
    ('2013', 'José Robles', 'José', 'Robles'),
    ('2014', 'Ferretería Río Seco', 'René', 'Osco Quispe'),
    ('2015', 'Ferretería Belén', NULL, NULL),
    ('2024', 'Ferretería El Sol', NULL, NULL),
    ('2025', 'María Eugenia Suxo', 'María', 'Eugenia Suxo'),
    ('2029', NULL, 'Verónica', 'Santos Acka'),
    ('2031', 'Ferretería Aries', NULL, NULL),
    ('2032', 'Ferretería Amistad', NULL, NULL),
    ('2033', 'Santísima Trinidad', NULL, NULL),
    ('2035', 'Ferretería Picasso', NULL, NULL),
    ('2036', 'Ferretería Paz', NULL, NULL),
    ('2037', 'Ferretería San Miguel', NULL, NULL),
    ('2039', 'Ferretería Alcón', NULL, NULL),
    ('2041', 'Ferretería Buen Samaritano', 'René', 'Tallacagua'),
    ('2044', 'Ferretería Elohim', NULL, NULL),
    ('2045', NULL, 'Néstor', 'Uturunco'),
    ('2049', 'Ferretería Conical', 'Gloria', 'Torrejón'),
    ('2053', 'Ferretería Gloria', 'Rosalía', 'Quispe'),
    ('2055', 'Ferretería Angela', NULL, NULL),
    ('2056', 'Ferretería Ayda', NULL, NULL),
    ('2057', 'Ferretería Jaqueline', 'Ferretería', 'Jaqueline'),
    ('2058', 'Ferretería Tapia', 'Ferretería', 'Tapia'),
    ('2060', 'Colorámica', NULL, NULL),
    ('2061', 'Ferretería Vale', NULL, NULL),
    ('2062', 'Ferretería Joel', NULL, NULL),
    ('2063', 'Ferretería Sr. Milagros', NULL, NULL),
    ('2065', 'Ferretería Quisbert', NULL, NULL),
    ('2069', 'Rosario Ferrel García', 'Rosario', 'Ferrel García'),
    ('2071', 'Ferretería Fortaleza', NULL, NULL),
    ('2072', 'Ferretería Arcoíris', NULL, NULL),
    ('2074', 'Ferretería López', NULL, NULL),
    ('2080', 'Ferretería Ángel - Mario Angel Santos', NULL, NULL),
    ('2081', 'Chapista Av. del Policía', 'Don', 'Gerónimo'),
    ('2082', NULL, 'Raúl', 'Daniel Cuiza'),
    ('2088', 'Angélica Lucy Paz Ramos', 'Angélica Lucy', 'Paz Ramos'),
    ('2091', 'Ferretería Betto', NULL, NULL),
    ('2094', 'Ferretería Cleto', NULL, NULL),
    ('2096', 'Ferretería Elizer', NULL, NULL),
    ('2097', 'Ferretería Génesis', NULL, NULL),
    ('2098', 'Ferretería Torrez', NULL, NULL),
    ('2099', 'Ferretería Forever', NULL, NULL),
    ('2100', 'Ferretería Paola', 'Ferretería', 'Paola -Fabricio'),
    ('2109', 'Ferretería Scorpaz - Jhonny D. Apaza', NULL, NULL),
    ('2112', 'Ferretería Corentiza', NULL, NULL),
    ('2115', 'Arte Metálico Super Gas', 'Arte Metálico', 'Super Gas'),
    ('2119', 'Amanda Nicol Fuentes Torrejón', 'Amanda Nicol', 'Fuentes Torrejón'),
    ('2122', 'Ferretería Gonzales', NULL, NULL),
    ('2123', 'Ferretería Solano', NULL, NULL),
    ('2124', 'Ferretería Juliana', NULL, NULL),
    ('2125', 'Ferretería R y R', 'Raúl', 'Chino Quispe'),
    ('2126', 'Ferretería Humiel', NULL, NULL),
    ('2140', 'Ferretería Universo', NULL, NULL),
    ('2142', 'Ferretería Eliz', NULL, NULL),
    ('2147', 'Ferretería Baraton', NULL, NULL),
    ('2149', 'Ferretería David', NULL, NULL),
    ('2151', 'Ferretería Luz de Alba', NULL, NULL),
    ('2152', 'Ferretería Comun', NULL, NULL),
    ('2153', 'Ferretería T y T', NULL, NULL),
    ('2160', 'Ferretería Aiko S.A.', NULL, NULL),
    ('3001', NULL, 'Milton', 'David Vásquez'),
    ('3002', 'Fernando Martínez', 'Fernando', 'Martínez'),
    ('3003', NULL, 'José', 'Eduardo Fría'),
    ('3005', NULL, 'Néstor', 'Gonzales'),
    ('3008', NULL, 'Jesús', 'Herbas'),
    ('3010', NULL, 'Alejandra', 'Flores Gutiérrez'),
    ('3020', 'Ferr. Verónica Rojas Frías', 'Ferr. Verónica', 'Rojas Frías'),
    ('3023', NULL, 'Verónica', 'Rojas Frías'),
    ('3024', 'Ferretería El Pichón', NULL, NULL),
    ('8002', 'El Chaqueñazo', NULL, NULL),
    ('8003', 'Comercial San Antoñito', NULL, NULL);

-- 1. Actualizar "nombreTienda" en la tabla clientes (Sucursal La Paz)
UPDATE clientes c
SET "nombreTienda" = t.nombre_tienda,
    "actualizadoEn" = NOW()
FROM tmp_clientes_lp_acentos t
JOIN sucursales s ON (UPPER(s.nombre) LIKE '%LA PAZ%' OR s.id = 1)
WHERE c.codigo = t.codigo
  AND c."sucursalId" = s.id
  AND c."eliminadoEn" IS NULL
  AND t.nombre_tienda IS NOT NULL
  AND c."nombreTienda" IS DISTINCT FROM t.nombre_tienda;

-- 2. Actualizar "nombres" y "apellidos" en la tabla personas (Sucursal La Paz)
UPDATE personas p
SET nombres = t.nombres,
    apellidos = t.apellidos,
    "actualizadoEn" = NOW()
FROM clientes c
JOIN tmp_clientes_lp_acentos t ON t.codigo = c.codigo
JOIN sucursales s ON c."sucursalId" = s.id AND (UPPER(s.nombre) LIKE '%LA PAZ%' OR s.id = 1)
WHERE c."personaId" = p.id
  AND c."eliminadoEn" IS NULL
  AND p."eliminadoEn" IS NULL
  AND t.nombres IS NOT NULL
  AND (p.nombres IS DISTINCT FROM t.nombres OR p.apellidos IS DISTINCT FROM t.apellidos);

COMMIT;

-- ============================================================================
-- CONSULTA DE VERIFICACIÓN (Ejecutar después del COMMIT)
-- ============================================================================
SELECT
    c.codigo,
    c."nombreTienda",
    p.nombres,
    p.apellidos,
    s.nombre AS sucursal
FROM clientes c
JOIN personas p ON p.id = c."personaId"
JOIN sucursales s ON s.id = c."sucursalId" AND (UPPER(s.nombre) LIKE '%LA PAZ%' OR s.id = 1)
WHERE c."eliminadoEn" IS NULL
  AND c.codigo IN (
      '1005',
      '1007',
      '1011',
      '1013',
      '1014',
      '1015',
      '1022',
      '1023',
      '1026',
      '1030',
      '1031',
      '1034',
      '1036',
      '1043',
      '1048',
      '1049',
      '1056',
      '1059',
      '1069',
      '1070',
      '1071',
      '2002',
      '2007',
      '2010',
      '2013',
      '2014',
      '2015',
      '2024',
      '2025',
      '2029',
      '2031',
      '2032',
      '2033',
      '2035',
      '2036',
      '2037',
      '2039',
      '2041',
      '2044',
      '2045',
      '2049',
      '2053',
      '2055',
      '2056',
      '2057',
      '2058',
      '2060',
      '2061',
      '2062',
      '2063',
      '2065',
      '2069',
      '2071',
      '2072',
      '2074',
      '2080',
      '2081',
      '2082',
      '2088',
      '2091',
      '2094',
      '2096',
      '2097',
      '2098',
      '2099',
      '2100',
      '2109',
      '2112',
      '2115',
      '2119',
      '2122',
      '2123',
      '2124',
      '2125',
      '2126',
      '2140',
      '2142',
      '2147',
      '2149',
      '2151',
      '2152',
      '2153',
      '2160',
      '3001',
      '3002',
      '3003',
      '3005',
      '3008',
      '3010',
      '3020',
      '3023',
      '3024',
      '8002',
      '8003'
  )
ORDER BY c.codigo;
