-- ============================================================================
-- AJUSTE DE SALDO INICIAL - CLIENTE 1048 (Ferretería E y M) - SUCURSAL LA PAZ
-- Cambio: Bs 11.416,53 -> Bs 8.416,53
-- Ejecutar en DBeaver seleccionando todo y presionando Alt+X
-- ============================================================================

BEGIN;

UPDATE notas n
SET subtotal = 8416.53,
    total = 8416.53,
    saldo = GREATEST(
        0,
        8416.53 - COALESCE((
            SELECT SUM(COALESCE(NULLIF(p."montoEquivalente", 0), p.monto))
            FROM pagos_cobranza p
            WHERE p."notaId" = n.id
              AND p.activo = true
              AND p."eliminadoEn" IS NULL
        ), 0)
    ),
    "actualizadoEn" = NOW()
FROM clientes c
JOIN sucursales s ON s.id = c."sucursalId" AND (UPPER(s.nombre) LIKE '%LA PAZ%' OR s.id = 1)
WHERE n."clienteId" = c.id
  AND c.codigo = '1048'
  AND n.fecha = '2026-09-30'
  AND n.observaciones ILIKE '%saldo inicial%'
  AND n."eliminadoEn" IS NULL;

COMMIT;

-- ============================================================================
-- CONSULTA DE VERIFICACIÓN
-- ============================================================================
SELECT
    c.codigo,
    c."nombreTienda",
    s.nombre AS sucursal,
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
JOIN sucursales s ON s.id = c."sucursalId" AND (UPPER(s.nombre) LIKE '%LA PAZ%' OR s.id = 1)
JOIN notas n ON n."clienteId" = c.id
WHERE c.codigo = '1048'
  AND n.fecha = '2026-09-30'
  AND n."eliminadoEn" IS NULL;
