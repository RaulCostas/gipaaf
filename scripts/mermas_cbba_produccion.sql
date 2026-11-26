-- =========================================================================
-- MERMAS HISTÓRICAS SUCURSAL COCHABAMBA (CBBA) - hasta 18/11/2026
-- Generado para ejecución directa en DBeaver / PostgreSQL (Producción)
-- Total productos únicos agrupados: 25
--
-- REGLAS APLICADAS:
--   1. Registros en movimientos_inventario con tipo 'MERMA'.
--   2. Cantidad en negativo (-cantidad) conforme al estándar de salidas en GIPAAF.
--   3. NO modifica inventario.stockActual ni la tabla lotes (no afecta inventario).
--   4. Número de Documento: MERMA-CBBA-HIST-<codigo>
--   5. Motivo: Merma histórica [<codigo>] - Sistema anterior
--   6. Usuario: Sistema (usuarioId = 1 o NULL)
--   7. Observaciones estándar: Merma histórica del sistema anterior hasta el 18/11/2026
--   8. Productos repetidos en el Excel agrupados y sumados en un único registro.
--   9. Idempotente: limpia registros previos con MERMA-CBBA-HIST-% antes de insertar.
-- =========================================================================

BEGIN;

-- 1. Asegurar registro de inventario en Sucursal CBBA (sucursalId = 3) para cada producto
INSERT INTO inventario ("productoId", "sucursalId", "stockActual", "creadoEn", "actualizadoEn")
SELECT p.id, 3, 0, NOW(), NOW()
FROM productos p
WHERE p.codigo IN (
    'PR-CAT-M',
    '050000070004',
    '045006100520',
    '004783.22',
    '700889L.36',
    '700285.60',
    '009583.22',
    '009583.45',
    '011383.15',
    '009483.15',
    'ZY-MC-06LD',
    'ZY-MC24LD',
    'R-APL1000CIZCX1',
    'R-CPU0411-CX1',
    'R-APLO800-CX1',
    'R-PUC-GL1',
    '100364.60',
    '402260.60',
    '402269.60',
    '802689B.90',
    '802789B.90',
    'A21-09777',
    'ZY-SG-9108',
    'A21-09772',
    'R-APL1000CIZ-CX14'
)
  AND NOT EXISTS (
      SELECT 1 FROM inventario i WHERE i."productoId" = p.id AND i."sucursalId" = 3
  );

-- 2. Limpiar registros previos de mermas históricas CBBA para evitar duplicados en re-ejecuciones
DELETE FROM movimientos_inventario mi
USING inventario i, productos p
WHERE mi."inventarioId" = i.id
  AND i."productoId" = p.id
  AND i."sucursalId" = 3
  AND mi.tipo = 'MERMA'
  AND mi."numeroDocumento" LIKE 'MERMA-CBBA-HIST-%';

-- 3. Inserción de mermas históricas agrupadas

-- [PR-CAT-M] Catalizador Rápido p/2:1 JW 500ml (245 u. | Filas: L3(125), L60(120))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -245,
    'Merma histórica [PR-CAT-M] - Sistema anterior',
    'MERMA-CBBA-HIST-PR-CAT-M',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = 'PR-CAT-M'
  AND i."sucursalId" = 3;

-- [050000070004] Emborrachamiento Automotivo Negro SW 900ml (60 u. | Filas: L4(60))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -60,
    'Merma histórica [050000070004] - Sistema anterior',
    'MERMA-CBBA-HIST-050000070004',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '050000070004'
  AND i."sucursalId" = 3;

-- [045006100520] Barniz Poliuretano 6100 A+B (kit) SW 900ml (3 u. | Filas: L5(3))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -3,
    'Merma histórica [045006100520] - Sistema anterior',
    'MERMA-CBBA-HIST-045006100520',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '045006100520'
  AND i."sucursalId" = 3;

-- [004783.22] Acelerador de Secado p/ PU Brz 225ml (5 u. | Filas: L6(5))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -5,
    'Merma histórica [004783.22] - Sistema anterior',
    'MERMA-CBBA-HIST-004783.22',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '004783.22'
  AND i."sucursalId" = 3;

-- [700889L.36] BL 8123 Negro Brz 3.6l (1 u. | Filas: L7(1))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -1,
    'Merma histórica [700889L.36] - Sistema anterior',
    'MERMA-CBBA-HIST-700889L.36',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '700889L.36'
  AND i."sucursalId" = 3;

-- [700285.60] Negro Mate Vinílico Brz 600ml (1 u. | Filas: L8(1))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -1,
    'Merma histórica [700285.60] - Sistema anterior',
    'MERMA-CBBA-HIST-700285.60',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '700285.60'
  AND i."sucursalId" = 3;

-- [009583.22] Catalizador rápido p/ PU Brz 225ml (2 u. | Filas: L9(2))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -2,
    'Merma histórica [009583.22] - Sistema anterior',
    'MERMA-CBBA-HIST-009583.22',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '009583.22'
  AND i."sucursalId" = 3;

-- [009583.45] Catalizador rápido p/ PU Brz 450ml (2 u. | Filas: L10(2))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -2,
    'Merma histórica [009583.45] - Sistema anterior',
    'MERMA-CBBA-HIST-009583.45',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '009583.45'
  AND i."sucursalId" = 3;

-- [011383.15] Catalizador rápido p/primer HS 5:1:1 Brz 150ml (18 u. | Filas: L11(18, en Excel 99830.1 Endurecedor rapido para Pu HS))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -18,
    'Merma histórica [011383.15] - Sistema anterior',
    'MERMA-CBBA-HIST-011383.15',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '011383.15'
  AND i."sucursalId" = 3;

-- [009483.15] Catalizador p/HP 6000 Brz 150ml (5 u. | Filas: L12(5))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -5,
    'Merma histórica [009483.15] - Sistema anterior',
    'MERMA-CBBA-HIST-009483.15',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '009483.15'
  AND i."sucursalId" = 3;

-- [ZY-MC-06LD] Copo de Medida Vaso ZY 650ml (26 u. | Filas: L13(26))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -26,
    'Merma histórica [ZY-MC-06LD] - Sistema anterior',
    'MERMA-CBBA-HIST-ZY-MC-06LD',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = 'ZY-MC-06LD'
  AND i."sucursalId" = 3;

-- [ZY-MC24LD] Copo de Medida Vaso ZY 2.4l (3 u. | Filas: L14(3))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -3,
    'Merma histórica [ZY-MC24LD] - Sistema anterior',
    'MERMA-CBBA-HIST-ZY-MC24LD',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = 'ZY-MC24LD'
  AND i."sucursalId" = 3;

-- [R-APL1000CIZCX1] Masilla Plástica Gris (GFix) RQ 1kg (2 u. | Filas: L15(1), L32(1))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -2,
    'Merma histórica [R-APL1000CIZCX1] - Sistema anterior',
    'MERMA-CBBA-HIST-R-APL1000CIZCX1',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = 'R-APL1000CIZCX1'
  AND i."sucursalId" = 3;

-- [R-CPU0411-CX1] Catalizador para Primer PU 411 RQ 225ml (1 u. | Filas: L22 (Devuelto por Comercial Magdiel. En Excel: 225 ml / 0.01 Bs.))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -1,
    'Merma histórica [R-CPU0411-CX1] - Sistema anterior',
    'MERMA-CBBA-HIST-R-CPU0411-CX1',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = 'R-CPU0411-CX1'
  AND i."sucursalId" = 3;

-- [R-APLO800-CX1] Resina para Laminación RQ 800gr (1 u. | Filas: L23 (Devuelto por Fabrica de Colores. En Excel: 800 gr / 34.22 Bs.))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -1,
    'Merma histórica [R-APLO800-CX1] - Sistema anterior',
    'MERMA-CBBA-HIST-R-APLO800-CX1',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = 'R-APLO800-CX1'
  AND i."sucursalId" = 3;

-- [R-PUC-GL1] Primer Universal Gris RQ 3.6l (1 u. | Filas: L24 (Devuelto por Nancy Cordova. En Excel: 3.6 Lt / 118 Bs.))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -1,
    'Merma histórica [R-PUC-GL1] - Sistema anterior',
    'MERMA-CBBA-HIST-R-PUC-GL1',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = 'R-PUC-GL1'
  AND i."sucursalId" = 3;

-- [100364.60] Massa Corrida Premium Brz 3.6l (1 u. | Filas: L29(1, en Excel 100369 MASA CORRIDA PREMIUM))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -1,
    'Merma histórica [100364.60] - Sistema anterior',
    'MERMA-CBBA-HIST-100364.60',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '100364.60'
  AND i."sucursalId" = 3;

-- [402260.60] Tinta Acrilica Economica Oceano Fosco Brz 3.6l (1 u. | Filas: L30(1, en Excel 402260))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -1,
    'Merma histórica [402260.60] - Sistema anterior',
    'MERMA-CBBA-HIST-402260.60',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '402260.60'
  AND i."sucursalId" = 3;

-- [402269.60] Tinta Acrilica Pinta + Super Oceano Fosco Brz 3.6l (1 u. | Filas: L31(1, en Excel 402269))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -1,
    'Merma histórica [402269.60] - Sistema anterior',
    'MERMA-CBBA-HIST-402269.60',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '402269.60'
  AND i."sucursalId" = 3;

-- [802689B.90] BP 8780 Perlado Súper Blanco Brz 900ml (2 u. | Filas: L39(2, en Excel 802689B0.90 Colormix BP 8780))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -2,
    'Merma histórica [802689B.90] - Sistema anterior',
    'MERMA-CBBA-HIST-802689B.90',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '802689B.90'
  AND i."sucursalId" = 3;

-- [802789B.90] BP 8781 Perlado Súper Azul Brz 900ml (2 u. | Filas: L40(2, en Excel 802789B0.90 Colormix BP 8781))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -2,
    'Merma histórica [802789B.90] - Sistema anterior',
    'MERMA-CBBA-HIST-802789B.90',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = '802789B.90'
  AND i."sucursalId" = 3;

-- [A21-09777] Masilla Plástica Superior P2001 1kg (8 u. | Filas: L47(2), L55(4), L70(2, en Excel A -2109777))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -8,
    'Merma histórica [A21-09777] - Sistema anterior',
    'MERMA-CBBA-HIST-A21-09777',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = 'A21-09777'
  AND i."sucursalId" = 3;

-- [ZY-SG-9108] Pulidor (Maquina) ZY 600 - 3000r/min (1 u. | Filas: L65(1))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -1,
    'Merma histórica [ZY-SG-9108] - Sistema anterior',
    'MERMA-CBBA-HIST-ZY-SG-9108',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = 'ZY-SG-9108'
  AND i."sucursalId" = 3;

-- [A21-09772] Masilla Plástica Gris P2001 1kg (26 u. | Filas: L75(3), L87(17), L92(6, en Excel A -2109772))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -26,
    'Merma histórica [A21-09772] - Sistema anterior',
    'MERMA-CBBA-HIST-A21-09772',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = 'A21-09772'
  AND i."sucursalId" = 3;

-- [R-APL1000CIZ-CX14] Masilla Poliéster Premium RQ 750 gr (4 u. | Filas: L80(4))
INSERT INTO movimientos_inventario
    (tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "inventarioId", "usuarioId", "creadoEn")
SELECT
    'MERMA',
    -4,
    'Merma histórica [R-APL1000CIZ-CX14] - Sistema anterior',
    'MERMA-CBBA-HIST-R-APL1000CIZ-CX14',
    'Merma histórica del sistema anterior hasta el 18/11/2026',
    COALESCE(i."precioCompra", p."precioCompra", 0),
    i.id,
    1,
    '2026-11-18 12:00:00'::timestamp
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE p.codigo = 'R-APL1000CIZ-CX14'
  AND i."sucursalId" = 3;

COMMIT;

-- =========================================================================
-- CONSULTAS DE VERIFICACIÓN POST-EJECUCIÓN
-- =========================================================================
-- 1. Contar mermas históricas cargadas en CBBA (debe dar 25 registros):
-- SELECT COUNT(*) as total_mermas_cbba FROM movimientos_inventario mi
-- JOIN inventario i ON mi."inventarioId" = i.id
-- WHERE i."sucursalId" = 3 AND mi."numeroDocumento" LIKE 'MERMA-CBBA-HIST-%';

-- 2. Detalle de mermas históricas CBBA con producto y cantidad:
-- SELECT p.codigo, p.nombre, mi.cantidad, mi."numeroDocumento", mi.motivo, mi."creadoEn"
-- FROM movimientos_inventario mi
-- JOIN inventario i ON mi."inventarioId" = i.id
-- JOIN productos p ON i."productoId" = p.id
-- WHERE i."sucursalId" = 3 AND mi."numeroDocumento" LIKE 'MERMA-CBBA-HIST-%'
-- ORDER BY p.codigo;
