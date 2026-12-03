-- ============================================================================
-- SCRIPT DE SINCRONIZACIÓN DE COSTO UNITARIO EN KARDEX (ITEM 012283.45)
-- Sincroniza el costoUnitario de traspasos y ventas derivados de COM-SCZ-000003
-- con el costo actual de la compra (Bs 0,00) sin tocar el INVENTARIO_INICIAL.
-- Ejecutar en DBeaver seleccionando todo y presionando Alt+X
-- ============================================================================

BEGIN;

DO $$
DECLARE
    v_prod_id INT;
    v_nota_id INT;
    v_costo_compra NUMERIC := 0;
BEGIN
    SELECT id INTO v_prod_id
    FROM productos
    WHERE codigo = '012283.45'
    LIMIT 1;

    IF v_prod_id IS NULL THEN
        RAISE EXCEPTION 'Producto 012283.45 no encontrado.';
    END IF;

    -- Obtener el costo actual registrado en la compra COM-SCZ-000003 (si existe)
    SELECT n.id, COALESCE(mi."costoUnitario", 0)
    INTO v_nota_id, v_costo_compra
    FROM notas n
    LEFT JOIN movimientos_inventario mi
        ON mi."numeroDocumento" = n.numero
       AND mi.tipo = 'COMPRA'
       AND mi."inventarioId" IN (SELECT id FROM inventario WHERE "productoId" = v_prod_id)
    WHERE n.numero = 'COM-SCZ-000003'
    LIMIT 1;

    v_costo_compra := COALESCE(v_costo_compra, 0);

    -- 1. Asegurar precioCompra en producto e inventarios de todas las sucursales
    UPDATE productos
    SET "precioCompra" = v_costo_compra,
        "actualizadoEn" = NOW()
    WHERE id = v_prod_id;

    UPDATE inventario
    SET "precioCompra" = v_costo_compra,
        "actualizadoEn" = NOW()
    WHERE "productoId" = v_prod_id;

    -- 2. Actualizar lotes originados en COM-SCZ-000003 o traspasados desde ella
    UPDATE lotes
    SET "costoUnitario" = v_costo_compra,
        "actualizadoEn" = NOW()
    WHERE "productoId" = v_prod_id
      AND (
          (v_nota_id IS NOT NULL AND "notaIngresoId" = v_nota_id)
          OR "numeroLote" LIKE '%COM-SCZ-000003%'
          OR "numeroLote" IN (
              SELECT 'TRASP-' || t.codigo
              FROM detalles_traspaso dt
              JOIN traspasos t ON t.id = dt."traspasoId"
              WHERE dt."productoId" = v_prod_id
                AND (dt."numeroLote" LIKE '%COM-SCZ-000003%' OR dt."lotesDetalle" LIKE '%COM-SCZ-000003%')
          )
      );

    -- 3. Actualizar movimientos de TRASPASO y VENTA posteriores a la compra (sin tocar INVENTARIO_INICIAL)
    UPDATE movimientos_inventario mi
    SET "costoUnitario" = v_costo_compra
    FROM inventario i
    WHERE mi."inventarioId" = i.id
      AND i."productoId" = v_prod_id
      AND mi.tipo IN ('TRASPASO_SALIDA', 'TRASPASO_ENTRADA', 'VENTA')
      AND mi."costoUnitario" <> v_costo_compra;
END $$;

COMMIT;

-- ============================================================================
-- CONSULTA DE VERIFICACIÓN
-- ============================================================================
SELECT
    mi.id,
    mi."creadoEn",
    mi.tipo,
    mi."numeroDocumento",
    s.nombre AS sucursal,
    mi."costoUnitario",
    i."precioCompra" AS inv_precio_compra,
    p."precioCompra" AS prod_precio_compra,
    mi.cantidad
FROM movimientos_inventario mi
JOIN inventario i ON i.id = mi."inventarioId"
JOIN productos p ON p.id = i."productoId"
JOIN sucursales s ON s.id = i."sucursalId"
WHERE p.codigo = '012283.45'
ORDER BY mi."creadoEn" ASC, mi.id ASC;
