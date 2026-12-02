-- ============================================================================
-- SCRIPT DE AJUSTE PARA PRODUCCIÓN (DBeaver - PostgreSQL)
-- Sucursal: La Paz
-- 1. Saldo Inicial Cliente 1048 (Ferretería E y M): Bs 12.454,72 -> Bs 11.416,53
-- 2. Inventario Inicial Producto 009583.22 (Catalizador rápido p/ PU Brz 225ml): 48 -> 84
-- 3. Inventario Inicial Producto 111983.90 (Colordur Blanco Toyota 056 Brz 900ml): 132 -> 168
-- Nota: El script es idempotente (calcula la diferencia dinámicamente) y respeta
--       pagos registrados y ventas/movimientos posteriores al 30/09/2026.
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. MODIFICAR SALDO INICIAL CLIENTE: 1048 (Ferretería E y M)
--    De Bs 12.454,72 a Bs 11.416,53
-- ----------------------------------------------------------------------------
UPDATE notas n
SET subtotal = 11416.53,
    total = 11416.53,
    saldo = GREATEST(
        0,
        11416.53 - COALESCE((
            SELECT SUM(COALESCE(NULLIF(p."montoEquivalente", 0), p.monto))
            FROM pagos_cobranza p
            WHERE p."notaId" = n.id
              AND p.activo = true
              AND p."eliminadoEn" IS NULL
        ), 0)
    ),
    "actualizadoEn" = NOW()
FROM clientes c
WHERE n."clienteId" = c.id
  AND c.codigo = '1048'
  AND n.fecha = '2026-09-30'
  AND n.observaciones ILIKE '%saldo inicial%'
  AND n."eliminadoEn" IS NULL;


-- ----------------------------------------------------------------------------
-- 2. MODIFICAR INVENTARIO INICIAL DE PRODUCTOS (SUCURSAL LA PAZ)
--    - 009583.22 (Catalizador rápido p/ PU Brz 225ml): 48 -> 84 (+36)
--    - 111983.90 (Colordur Blanco Toyota 056 Brz 900ml): 132 -> 168 (+36)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
    v_suc_lp_id INT;
    v_item RECORD;
    v_prod_id INT;
    v_inv_id INT;
    v_lote_id INT;
    v_old_inicial NUMERIC;
    v_diff NUMERIC;
BEGIN
    -- Obtener ID de Sucursal La Paz
    SELECT id INTO v_suc_lp_id
    FROM sucursales
    WHERE UPPER(nombre) LIKE '%LA PAZ%' OR id = 1
    ORDER BY CASE WHEN UPPER(nombre) LIKE '%LA PAZ%' THEN 0 ELSE 1 END
    LIMIT 1;

    IF v_suc_lp_id IS NULL THEN
        RAISE EXCEPTION 'No se encontró la sucursal de La Paz.';
    END IF;

    -- Recorrer los productos a ajustar
    FOR v_item IN
        SELECT * FROM (VALUES
            ('009583.22', 84.00::NUMERIC),
            ('111983.90', 168.00::NUMERIC)
        ) AS t(codigo, nueva_cant)
    LOOP
        SELECT id INTO v_prod_id
        FROM productos
        WHERE codigo = v_item.codigo
        LIMIT 1;

        IF v_prod_id IS NULL THEN
            RAISE EXCEPTION 'Producto con código % no encontrado.', v_item.codigo;
        END IF;

        SELECT id INTO v_inv_id
        FROM inventario
        WHERE "productoId" = v_prod_id
          AND "sucursalId" = v_suc_lp_id
        LIMIT 1;

        IF v_inv_id IS NULL THEN
            RAISE EXCEPTION 'Inventario en La Paz para producto % no encontrado.', v_item.codigo;
        END IF;

        -- Buscar el lote inicial de La Paz
        SELECT id, "cantidadInicial" INTO v_lote_id, v_old_inicial
        FROM lotes
        WHERE "productoId" = v_prod_id
          AND "sucursalId" = v_suc_lp_id
          AND "numeroLote" LIKE 'L-INI-%'
        ORDER BY id ASC
        LIMIT 1;

        IF v_lote_id IS NULL THEN
            RAISE EXCEPTION 'Lote inicial (L-INI-%) para producto % en La Paz no encontrado.', v_item.codigo, v_item.codigo;
        END IF;

        v_diff := v_item.nueva_cant - COALESCE(v_old_inicial, 0);

        IF v_diff <> 0 THEN
            -- A) Actualizar Lote Inicial (conserva consumos/ventas previas sumando solo la diferencia)
            UPDATE lotes
            SET "cantidadInicial" = v_item.nueva_cant,
                "cantidadActual" = GREATEST(0, "cantidadActual" + v_diff),
                "actualizadoEn" = NOW()
            WHERE id = v_lote_id;

            -- B) Actualizar Stock Actual en Inventario de La Paz
            UPDATE inventario
            SET "stockActual" = GREATEST(0, "stockActual" + v_diff),
                "actualizadoEn" = NOW()
            WHERE id = v_inv_id;
        END IF;

        -- C) Asegurar que el Movimiento Inicial en Kardex tenga la nueva cantidad exacta
        UPDATE movimientos_inventario
        SET cantidad = v_item.nueva_cant
        WHERE "inventarioId" = v_inv_id
          AND tipo = 'INVENTARIO_INICIAL';
    END LOOP;
END $$;

COMMIT;


-- ============================================================================
-- CONSULTAS DE VERIFICACIÓN (Ejecutar después del COMMIT para confirmar)
-- ============================================================================

-- 1. Verificar saldo inicial del cliente 1048 (Ferretería E y M)
SELECT
    c.codigo,
    c."nombreTienda",
    n.id AS nota_id,
    n.numero,
    n.fecha,
    n.subtotal,
    n.total,
    n.saldo,
    COALESCE((
        SELECT SUM(COALESCE(NULLIF(p."montoEquivalente", 0), p.monto))
        FROM pagos_cobranza p
        WHERE p."notaId" = n.id
          AND p.activo = true
          AND p."eliminadoEn" IS NULL
    ), 0) AS total_cobrado,
    n.observaciones
FROM clientes c
JOIN notas n ON n."clienteId" = c.id
WHERE c.codigo = '1048'
  AND n.fecha = '2026-09-30'
  AND n."eliminadoEn" IS NULL;

-- 2. Verificar inventario inicial, lote y kardex en Sucursal La Paz
SELECT
    p.codigo,
    p.nombre,
    s.nombre AS sucursal,
    i."stockActual",
    l."numeroLote",
    l."cantidadInicial",
    l."cantidadActual",
    mi.cantidad AS kardex_inicial
FROM productos p
JOIN inventario i ON i."productoId" = p.id
JOIN sucursales s ON s.id = i."sucursalId" AND (UPPER(s.nombre) LIKE '%LA PAZ%' OR s.id = 1)
LEFT JOIN lotes l ON l."productoId" = p.id AND l."sucursalId" = s.id AND l."numeroLote" LIKE 'L-INI-%'
LEFT JOIN movimientos_inventario mi ON mi."inventarioId" = i.id AND mi.tipo = 'INVENTARIO_INICIAL'
WHERE p.codigo IN ('009583.22', '111983.90')
ORDER BY p.codigo;
