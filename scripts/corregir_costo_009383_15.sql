-- ============================================================================
-- CORRECCIÓN DE COSTO UNITARIO HISTÓRICO EN KARDEX - ITEM 009383.15
-- (Catalizador p/HG 7700 Brz 150ml)
-- Corrige los movimientos de VENTA y TRASPASO que quedaron con costo 21.42
-- antes de que el producto pasara a precioCompra = 0.00.
-- Ejecutar en DBeaver seleccionando todo y presionando Alt+X
-- ============================================================================

BEGIN;

-- 1. Asegurar precioCompra = 0.00 en producto e inventarios de 009383.15
UPDATE productos
SET "precioCompra" = 0.00,
    "actualizadoEn" = NOW()
WHERE codigo = '009383.15';

UPDATE inventario i
SET "precioCompra" = 0.00,
    "actualizadoEn" = NOW()
FROM productos p
WHERE i."productoId" = p.id
  AND p.codigo = '009383.15';

-- 2. Actualizar costoUnitario en lotes de 009383.15 a 0.00
--    (evita además que el lote inicial 0.01 genere ganancia negativa -0.02 con descuentos)
UPDATE lotes l
SET "costoUnitario" = 0.00,
    "actualizadoEn" = NOW()
FROM productos p
WHERE l."productoId" = p.id
  AND p.codigo = '009383.15'
  AND l."costoUnitario" <> 0.00;

-- 3. Corregir movimientos de VENTA y TRASPASO (y COMPRA si tuviera otro costo)
--    Sin tocar INVENTARIO_INICIAL (si también deseas dejar INVENTARIO_INICIAL en 0, quita el filtro tipo)
UPDATE movimientos_inventario mi
SET "costoUnitario" = 0.00
FROM inventario i
JOIN productos p ON p.id = i."productoId"
WHERE mi."inventarioId" = i.id
  AND p.codigo = '009383.15'
  AND mi.tipo IN ('COMPRA', 'TRASPASO_SALIDA', 'TRASPASO_ENTRADA', 'VENTA')
  AND mi."costoUnitario" <> 0.00;

COMMIT;

-- ============================================================================
-- VERIFICACIÓN ITEM 009383.15
-- ============================================================================
SELECT
    mi.id,
    mi."creadoEn",
    mi.tipo,
    mi."numeroDocumento",
    s.nombre AS sucursal,
    mi."costoUnitario",
    mi.cantidad
FROM movimientos_inventario mi
JOIN inventario i ON i.id = mi."inventarioId"
JOIN productos p ON p.id = i."productoId"
JOIN sucursales s ON s.id = i."sucursalId"
WHERE p.codigo = '009383.15'
ORDER BY mi."creadoEn" ASC, mi.id ASC;

-- ============================================================================
-- DIAGNÓSTICO OPCIONAL: Detectar otros ítems con precioCompra = 0 pero
-- movimientos antiguos de VENTA/TRASPASO todavía con costoUnitario > 0.01
-- ============================================================================
SELECT
    p.codigo,
    p.nombre,
    p."precioCompra" AS prod_p_compra,
    p."precioVenta" AS prod_p_venta,
    COUNT(*) AS movs_desfasados,
    MIN(mi."costoUnitario") AS min_costo_mov,
    MAX(mi."costoUnitario") AS max_costo_mov
FROM movimientos_inventario mi
JOIN inventario i ON i.id = mi."inventarioId"
JOIN productos p ON p.id = i."productoId"
WHERE COALESCE(p."precioCompra", 0) = 0
  AND mi.tipo IN ('TRASPASO_SALIDA', 'TRASPASO_ENTRADA', 'VENTA')
  AND COALESCE(mi."costoUnitario", 0) > 0.01
GROUP BY p.id, p.codigo, p.nombre, p."precioCompra", p."precioVenta"
ORDER BY p.codigo;
