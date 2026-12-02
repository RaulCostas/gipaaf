import { Injectable, OnModuleInit, NotFoundException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Like, IsNull } from 'typeorm';
import { MovimientoInventario } from './movimiento_inventario.entity';
import { Nota, TipoNota, EstadoNota } from '../notas/nota.entity';
import { Inventario } from '../inventario/inventario.entity';
import { Sucursal } from '../sucursales/sucursal.entity';
import { Lote } from '../inventario/lote.entity';
import { Producto } from '../productos/producto.entity';

@Injectable()
export class MovimientosInventarioService implements OnModuleInit {
    constructor(
        @InjectRepository(MovimientoInventario)
        private repo: Repository<MovimientoInventario>,
        @InjectRepository(Nota)
        private notaRepo: Repository<Nota>,
        @InjectRepository(Inventario)
        private inventarioRepo: Repository<Inventario>,
        @InjectRepository(Sucursal)
        private sucursalRepo: Repository<Sucursal>,
        @InjectRepository(Lote)
        private loteRepo: Repository<Lote>,
    ) {}

    async onModuleInit() {
        await this.syncHistoricalNotas();
        await this.applyInitialStockCorrections();
        await this.syncInitialStock();
        await this.backfillNumerosMerma();
    }

    async syncHistoricalNotas() {
        try {
            const confirmedNotas = await this.notaRepo.find({
                where: { estado: EstadoNota.CONFIRMADA },
                relations: ['detalles', 'detalles.producto', 'sucursal', 'cliente', 'proveedor', 'usuario', 'costoImportacion']
            });

            for (const nota of confirmedNotas) {
                if (nota.tipo !== TipoNota.COMPRA && nota.tipo !== TipoNota.VENTA && nota.tipo !== TipoNota.DEVOLUCION) {
                    continue;
                }

                // Check existing MovimientoInventario for this nota number
                const existingMovs = await this.repo.find({
                    where: [
                        { numeroDocumento: nota.numero },
                        { motivo: Like(`%[${nota.numero}]%`) }
                    ],
                    relations: ['inventario', 'inventario.producto']
                });

                let needsResync = false;
                if (existingMovs.length === 0) {
                    needsResync = true;
                } else if (existingMovs.length !== (nota.detalles || []).length) {
                    needsResync = true;
                } else {
                    for (const det of (nota.detalles || [])) {
                        const matchingMov = existingMovs.find(m => m.inventario?.producto?.id === det.producto?.id);
                        if (!matchingMov) {
                            needsResync = true;
                            break;
                        }
                        const expectedCant = nota.tipo === TipoNota.COMPRA 
                            ? Number(det.cantidad) 
                            : (nota.tipo === TipoNota.VENTA ? -Number(det.cantidad) : Number(det.cantidad));
                        if (Math.abs(Number(matchingMov.cantidad) - expectedCant) > 0.001) {
                            needsResync = true;
                            break;
                        }
                    }
                }

                if (!needsResync) {
                    continue; // Already in sync with nota details
                }

                if (existingMovs.length > 0) {
                    console.log(`[syncHistoricalNotas] Reconciliando movimientos para nota ${nota.numero} (detectada discrepancia en cantidad/detalles)...`);
                    await this.repo.remove(existingMovs);
                }

                let targetSucursal: Sucursal | null = nota.sucursal || null;
                if (!targetSucursal) {
                    targetSucursal = await this.sucursalRepo.findOne({ where: { activo: true } });
                }

                for (const det of (nota.detalles || [])) {
                    if (!det.producto) continue;

                    let inv: Inventario | null = null;
                    if (targetSucursal) {
                        inv = await this.inventarioRepo.findOne({
                            where: { producto: { id: det.producto.id }, sucursal: { id: targetSucursal.id } }
                        });
                    } else {
                        inv = await this.inventarioRepo.findOne({
                            where: { producto: { id: det.producto.id } }
                        });
                    }

                    if (!inv && targetSucursal) {
                        inv = await this.inventarioRepo.save(this.inventarioRepo.create({
                            producto: det.producto,
                            sucursal: targetSucursal,
                            stockActual: 0,
                            stockMinimo: 0,
                            stockMaximo: 0,
                            precioCompra: Number(det.precioUnitario) || 0,
                            precioVenta: Number(det.producto.precioVenta) || 0
                        }));
                    }

                    if (!inv) continue;

                    let unitPriceBob = Number(det.precioUnitario) || 0;
                    if (nota.moneda === 'USD') {
                        unitPriceBob = unitPriceBob * (Number(nota.tipoCambio) || 6.96);
                    }
                    let factorIncremento = 1;
                    if (nota.costoImportacion) {
                        const pct = Number(nota.costoImportacion.porcentajeGastos) || 0;
                        factorIncremento = 1 + (pct / 100);
                    }
                    const costoUnitCompra = Number((unitPriceBob * factorIncremento).toFixed(2));
                    const obs = nota.observaciones || '';

                    if (nota.tipo === TipoNota.COMPRA) {
                        const provPersona = nota.proveedor?.persona;
                        const provName = nota.proveedor?.empresa || (provPersona ? `${provPersona.nombres || ''} ${provPersona.apellidos || ''}`.trim() : '');
                        const motivo = `Compra [${nota.numero}]${provName ? ' - ' + provName : ''}`;
                        await this.repo.save(this.repo.create({
                            inventario: inv,
                            tipo: 'COMPRA',
                            cantidad: Number(det.cantidad),
                            motivo: motivo.trim(),
                            numeroDocumento: nota.numero,
                            observaciones: obs,
                            costoUnitario: costoUnitCompra,
                            usuario: nota.usuario || undefined,
                            creadoEn: nota.fecha ? new Date(nota.fecha + 'T12:00:00') : (nota.creadoEn || new Date()),
                        }));
                    } else if (nota.tipo === TipoNota.VENTA) {
                        const cliPersona = nota.cliente?.persona;
                        const cliName = cliPersona ? `${cliPersona.nombres || ''} ${cliPersona.apellidos || ''}`.trim() : '';
                        const motivo = `Venta [${nota.numero}]${cliName ? ' - ' + cliName : ''}`;
                        await this.repo.save(this.repo.create({
                            inventario: inv,
                            tipo: 'VENTA',
                            cantidad: -Number(det.cantidad),
                            motivo: motivo.trim(),
                            numeroDocumento: nota.numero,
                            observaciones: obs,
                            costoUnitario: Number(inv.precioCompra) || Number(det.producto?.precioCompra) || 0,
                            usuario: nota.usuario || undefined,
                            creadoEn: nota.fecha ? new Date(nota.fecha + 'T12:00:00') : (nota.creadoEn || new Date()),
                        }));
                    } else if (nota.tipo === TipoNota.DEVOLUCION) {
                        const isSalidaReposicion = det.tipoMovimiento === 'SALIDA_REPOSICION';
                        if (isSalidaReposicion) {
                            await this.repo.save(this.repo.create({
                                inventario: inv,
                                tipo: 'SALIDA_REPOSICION',
                                cantidad: -Number(det.cantidad),
                                motivo: `Reposición / Cambio por Devolución [${nota.numero}]`.trim(),
                                numeroDocumento: nota.numero,
                                observaciones: obs,
                                costoUnitario: Number(inv?.precioCompra) || Number(det.producto?.precioCompra) || 0,
                                usuario: nota.usuario || undefined,
                                creadoEn: nota.fecha ? new Date(nota.fecha + 'T12:00:00') : (nota.creadoEn || new Date()),
                            }));
                        } else {
                            const destino = det.destinoProducto || 'REINGRESO_STOCK';
                            let movTipo = 'DEVOLUCION';
                            let motivo = `Devolución de Cliente [${nota.numero}] - Reingreso a Stock`;
                            if (destino === 'DESCARTE_MERMA') {
                                movTipo = 'MERMA_DESCARTE';
                                motivo = `Devolución [${nota.numero}] - Descarte/Merma (Defecto: ${det.motivoDefecto || 'Dañado'})`;
                            } else if (destino === 'RECLAMO_PROVEEDOR') {
                                movTipo = 'RECLAMO_PROVEEDOR';
                                motivo = `Devolución [${nota.numero}] - Custodia para Reclamo a Proveedor (Defecto: ${det.motivoDefecto || 'Dañado'})`;
                            }

                            await this.repo.save(this.repo.create({
                                inventario: inv,
                                tipo: movTipo,
                                cantidad: Number(det.cantidad),
                                motivo: motivo.trim(),
                                numeroDocumento: nota.numero,
                                observaciones: obs,
                                costoUnitario: Number(det.precioUnitario) || Number(inv?.precioCompra) || Number(det.producto?.precioCompra) || 0,
                                usuario: nota.usuario || undefined,
                                creadoEn: nota.fecha ? new Date(nota.fecha + 'T12:00:00') : (nota.creadoEn || new Date()),
                            }));
                        }
                    }
                }
            }

            // Also backfill existing records that have null numeroDocumento, observaciones, or un-converted costoUnitario
            const allMovs = await this.repo.find({ relations: ['inventario', 'inventario.producto'] });
            for (const mov of allMovs) {
                let updated = false;
                const match = mov.motivo?.match(/\[(.*?)\]/);
                const docNum = mov.numeroDocumento || (match && match[1]);

                if (docNum) {
                    if (!mov.numeroDocumento) {
                        mov.numeroDocumento = docNum;
                        updated = true;
                    }
                    const matchedNota = confirmedNotas.find(n => n.numero === docNum);
                    if (matchedNota) {
                        if (!mov.observaciones && matchedNota.observaciones) {
                            mov.observaciones = matchedNota.observaciones;
                            updated = true;
                        }
                        if (mov.tipo === 'COMPRA') {
                            const det = matchedNota.detalles?.find(d => d.producto?.id === mov.inventario?.producto?.id);
                            if (det) {
                                let unitPriceBob = Number(det.precioUnitario) || 0;
                                if (matchedNota.moneda === 'USD') {
                                    unitPriceBob = unitPriceBob * (Number(matchedNota.tipoCambio) || 6.96);
                                }
                                let factorIncremento = 1;
                                if (matchedNota.costoImportacion) {
                                    const pct = Number(matchedNota.costoImportacion.porcentajeGastos) || 0;
                                    factorIncremento = 1 + (pct / 100);
                                }
                                const correctCosto = Number((unitPriceBob * factorIncremento).toFixed(2));
                                if (correctCosto > 0 && Number(mov.costoUnitario) !== correctCosto) {
                                    mov.costoUnitario = correctCosto;
                                    updated = true;
                                }
                            }
                        }
                    }
                }

                // If movement is a sale, ensure its costoUnitario is the purchase cost rather than the sale price
                if (mov.tipo === 'VENTA' || mov.tipo === 'ANULACION_VENTA') {
                    const prodCost = Number(mov.inventario?.precioCompra) || Number(mov.inventario?.producto?.precioCompra) || 0;
                    if (prodCost > 0 && Number(mov.costoUnitario) !== prodCost) {
                        mov.costoUnitario = prodCost;
                        updated = true;
                    }
                }

                if (updated) {
                    await this.repo.save(mov);
                }
            }
        } catch (error) {
            console.error('Error sincronizando notas históricas a movimientos:', error);
        }
    }

    async syncInitialStock() {
        try {
            // 1. Limpiar movimientos erróneos de INVENTARIO_INICIAL generados para lotes auto-creados (L-INICIAL-%) o con fecha posterior al 30/09/2026
            await this.repo.createQueryBuilder()
                .delete()
                .from(MovimientoInventario)
                .where("tipo = 'INVENTARIO_INICIAL' AND (\"numeroDocumento\" LIKE 'L-INICIAL-%' OR \"creadoEn\" > :cutoff)", {
                    cutoff: new Date('2026-10-05T00:00:00.000Z')
                })
                .execute();

            // Eliminar lotes residuales L-INICIAL-% que no tengan movimientos_lote asociados
            try {
                await this.loteRepo.query(`
                    DELETE FROM lotes l
                    WHERE l."numeroLote" LIKE 'L-INICIAL-%'
                      AND NOT EXISTS (SELECT 1 FROM movimientos_lote ml WHERE ml."loteId" = l.id);
                `);
            } catch (e) {
                console.warn('Advertencia limpiando lotes residuales L-INICIAL:', e);
            }

            // 1b. Limpiar movimientos INVENTARIO_INICIAL asignados a una sucursal que no corresponde al prefijo del lote
            // (ej. lotes L-INI-CBBA-% que llegaron a La Paz por traspaso antes del 05/10/2026)
            await this.repo.query(`
                DELETE FROM movimientos_inventario mi
                USING inventario inv
                JOIN sucursales s ON inv."sucursalId" = s.id
                LEFT JOIN ciudades c ON s."ciudadId" = c.id
                WHERE mi."inventarioId" = inv.id
                  AND mi.tipo = 'INVENTARIO_INICIAL'
                  AND (
                    (mi."numeroDocumento" LIKE 'L-INI-CBBA-%'
                      AND UPPER(COALESCE(s.nombre, '') || ' ' || COALESCE(c.nombre, '')) NOT LIKE '%CBBA%'
                      AND UPPER(COALESCE(s.nombre, '') || ' ' || COALESCE(c.nombre, '')) NOT LIKE '%COCHABAMBA%')
                    OR
                    (mi."numeroDocumento" LIKE 'L-INI-LP-%'
                      AND UPPER(COALESCE(s.nombre, '') || ' ' || COALESCE(c.nombre, '')) NOT LIKE '%LA PAZ%'
                      AND UPPER(COALESCE(s.nombre, '') || ' ' || COALESCE(c.nombre, '')) NOT LIKE '%LP%')
                  );
            `);

            // 1c. Limpiar movimientos sintéticos erróneos INI-INV-% que no tienen respaldo de lote inicial auténtico L-INI-%
            await this.repo.query(`
                DELETE FROM movimientos_inventario mi
                WHERE mi.tipo = 'INVENTARIO_INICIAL'
                  AND mi."numeroDocumento" LIKE 'INI-INV-%'
                  AND NOT EXISTS (
                      SELECT 1 FROM lotes l 
                      JOIN inventario inv ON inv.id = mi."inventarioId"
                      WHERE l."productoId" = inv."productoId" 
                        AND l."sucursalId" = inv."sucursalId"
                        AND l."numeroLote" LIKE 'L-INI-%'
                  );
            `);

            // 2. Buscar lotes de saldo inicial auténticos ('L-INI-%')
            const allLotes = await this.loteRepo.find({
                where: { numeroLote: Like('L-INI-%') },
                relations: ['producto', 'sucursal', 'sucursal.ciudad']
            });

            const initialLotes = (allLotes || []).filter(l => {
                if (!l.numeroLote.startsWith('L-INI-') || l.numeroLote.startsWith('L-INICIAL')) return false;
                if (l.fechaIngreso && new Date(l.fechaIngreso).getTime() > new Date('2026-10-05T00:00:00.000Z').getTime()) return false;

                const sucText = `${l.sucursal?.nombre || ''} ${(l.sucursal as any)?.ciudad?.nombre || ''}`.toUpperCase();
                if (l.numeroLote.startsWith('L-INI-CBBA-') && !sucText.includes('CBBA') && !sucText.includes('COCHABAMBA')) {
                    return false;
                }
                if (l.numeroLote.startsWith('L-INI-LP-') && !sucText.includes('LA PAZ') && !sucText.includes('LP')) {
                    return false;
                }
                return true;
            });

            if (!initialLotes || initialLotes.length === 0) return;

            // Verificar qué lotes o inventarios ya tienen su movimiento INVENTARIO_INICIAL
            const existingInitialMovs = await this.repo.find({
                where: { tipo: 'INVENTARIO_INICIAL' },
                select: ['id', 'numeroDocumento']
            });
            const existingDocs = new Set(existingInitialMovs.map(m => m.numeroDocumento).filter(Boolean));

            const lotesToSync = initialLotes.filter(l => !existingDocs.has(l.numeroLote));
            
            // Buscar todos los inventarios para relacionar rápido
            const allInventarios = await this.inventarioRepo.find({
                relations: ['producto', 'sucursal']
            });
            const invMap = new Map<string, Inventario>();
            for (const inv of allInventarios) {
                if (inv.producto?.id && inv.sucursal?.id) {
                    invMap.set(`${inv.producto.id}_${inv.sucursal.id}`, inv);
                }
            }

            const rawRowsToInsert: any[] = [];
            for (const lote of lotesToSync) {
                const prodId = lote.producto?.id;
                const sucId = lote.sucursal?.id;
                if (!prodId || !sucId) continue;

                let inv = invMap.get(`${prodId}_${sucId}`);
                if (!inv) {
                    inv = await this.inventarioRepo.save(this.inventarioRepo.create({
                        producto: lote.producto,
                        sucursal: lote.sucursal,
                        stockActual: Number(lote.cantidadActual) || Number(lote.cantidadInicial) || 0,
                        stockMinimo: 0,
                        stockMaximo: 0,
                        precioCompra: Number(lote.costoUnitario) || 0,
                        precioVenta: Number(lote.producto?.precioVenta) || 0
                    }));
                    invMap.set(`${prodId}_${sucId}`, inv);
                }

                const cant = Number(lote.cantidadInicial) || 0;
                if (cant <= 0) continue;

                const baseDate = lote.fechaIngreso 
                    ? new Date(lote.fechaIngreso).toISOString() 
                    : '2026-09-30 00:00:00';

                rawRowsToInsert.push([
                    inv.id,
                    'INVENTARIO_INICIAL',
                    cant,
                    `Inventario Inicial [${lote.numeroLote}]`,
                    lote.numeroLote,
                    'Carga inicial de inventario al 30/09/2026',
                    Number(lote.costoUnitario) || Number(inv.precioCompra) || 0,
                    baseDate
                ]);
            }

            if (rawRowsToInsert.length === 0) {
                return;
            }

            console.log(`[syncInitialStock] Insertando ${rawRowsToInsert.length} movimientos de inventario inicial...`);

            // Insertar por lotes de 100
            const batchSize = 100;
            for (let i = 0; i < rawRowsToInsert.length; i += batchSize) {
                const batch = rawRowsToInsert.slice(i, i + batchSize);
                const valuePlaceholders: string[] = [];
                const flatParams: any[] = [];
                let paramIndex = 1;

                for (const row of batch) {
                    const rowPlaceholders: string[] = [];
                    for (const val of row) {
                        rowPlaceholders.push(`$${paramIndex++}`);
                        flatParams.push(val);
                    }
                    valuePlaceholders.push(`(${rowPlaceholders.join(', ')})`);
                }

                const sql = `
                    INSERT INTO movimientos_inventario ("inventarioId", tipo, cantidad, motivo, "numeroDocumento", observaciones, "costoUnitario", "creadoEn")
                    VALUES ${valuePlaceholders.join(', ')}
                `;
                await this.repo.query(sql, flatParams);
            }

            console.log(`[syncInitialStock] Se crearon exitosamente ${rawRowsToInsert.length} movimientos de inventario inicial.`);
        } catch (error) {
            console.error('Error sincronizando inventario inicial a movimientos:', error);
        }
    }

    async findAll(tipo?: string, sucursalId?: number, ciudadId?: number) {
        const qb = this.repo.createQueryBuilder('mov')
            .leftJoinAndSelect('mov.inventario', 'inventario')
            .leftJoinAndSelect('inventario.producto', 'producto')
            .leftJoinAndSelect('producto.linea', 'linea')
            .leftJoinAndSelect('producto.marca', 'marca')
            .leftJoinAndSelect('producto.grupo', 'grupo')
            .leftJoinAndSelect('inventario.sucursal', 'sucursal')
            .leftJoinAndSelect('sucursal.ciudad', 'ciudad')
            .leftJoinAndSelect('mov.usuario', 'usuario')
            .leftJoinAndSelect('usuario.persona', 'persona');

        if (tipo) {
            if (tipo === 'MERMA') {
                qb.andWhere('(mov.tipo = :tipo OR mov.tipo = :tipoDescarte)', { tipo: 'MERMA', tipoDescarte: 'MERMA_DESCARTE' });
            } else {
                qb.andWhere('mov.tipo = :tipo', { tipo });
            }
        }
        if (sucursalId) {
            qb.andWhere('inventario.sucursalId = :sucursalId', { sucursalId });
        } else if (ciudadId) {
            qb.andWhere('sucursal.ciudadId = :ciudadId', { ciudadId });
        }

        return qb.orderBy('mov.creadoEn', 'DESC')
            .addOrderBy('mov.id', 'DESC')
            .getMany();
    }

    findByInventario(inventarioId: number) {
        return this.repo.createQueryBuilder('mov')
            .leftJoinAndSelect('mov.inventario', 'inventario')
            .leftJoinAndSelect('inventario.producto', 'producto')
            .leftJoinAndSelect('producto.linea', 'linea')
            .leftJoinAndSelect('producto.marca', 'marca')
            .leftJoinAndSelect('producto.grupo', 'grupo')
            .leftJoinAndSelect('inventario.sucursal', 'sucursal')
            .leftJoinAndSelect('sucursal.ciudad', 'ciudad')
            .leftJoinAndSelect('mov.usuario', 'usuario')
            .leftJoinAndSelect('usuario.persona', 'persona')
            .where('inventario.id = :inventarioId', { inventarioId })
            .orderBy('mov.creadoEn', 'DESC')
            .addOrderBy('mov.id', 'DESC')
            .getMany();
    }

    private getSucursalCode(sucursal?: any): string {
        if (!sucursal) return 'LP';
        const ciudad = (sucursal.ciudad?.nombre || '').toUpperCase().trim();
        const nombre = (sucursal.nombre || '').toUpperCase().trim();

        if (ciudad.includes('COCHABAMBA') || nombre.includes('COCHABAMBA') || nombre.includes('CBBA')) return 'CBBA';
        if (ciudad.includes('LA PAZ') || nombre.includes('LA PAZ') || nombre.includes('LPZ') || nombre.includes('LP')) return 'LP';
        if (ciudad.includes('SANTA CRUZ') || nombre.includes('SANTA CRUZ') || nombre.includes('SCZ') || nombre.includes('SC')) return 'SCZ';
        if (ciudad.includes('ORURO') || nombre.includes('ORURO')) return 'ORU';
        if (ciudad.includes('POTOSI') || ciudad.includes('POTOSÍ') || nombre.includes('POTOSI')) return 'PTS';
        if (ciudad.includes('TARIJA') || nombre.includes('TARIJA')) return 'TJA';
        if (ciudad.includes('CHUQUISACA') || ciudad.includes('SUCRE') || nombre.includes('SUCRE')) return 'CHQ';
        if (ciudad.includes('BENI') || nombre.includes('BENI')) return 'BEN';
        if (ciudad.includes('PANDO') || nombre.includes('PANDO')) return 'PAN';

        const clean = (ciudad || nombre).replace(/[^A-Z0-9]/g, '');
        return clean ? clean.substring(0, 4) : `SUC${sucursal.id || ''}`;
    }

    async generarNumeroMerma(sucursalInput?: any): Promise<string> {
        let sucursal: any = sucursalInput;
        const sucursalId = typeof sucursalInput === 'object' ? sucursalInput?.id : Number(sucursalInput);
        if (sucursalId && !isNaN(sucursalId) && (!sucursal || !sucursal.ciudad)) {
            sucursal = await this.sucursalRepo.findOne({ where: { id: sucursalId }, relations: ['ciudad'] });
        }
        if (!sucursal) {
            sucursal = await this.sucursalRepo.findOne({ where: { activo: true }, relations: ['ciudad'] });
        }

        const sucCode = this.getSucursalCode(sucursal) || 'LP';
        const prefix = `MER-${sucCode}`;

        const ultimosMovs = await this.repo
            .createQueryBuilder('mov')
            .where('mov.tipo = :tipo', { tipo: 'MERMA' })
            .andWhere('mov.numeroDocumento LIKE :prefix', { prefix: `${prefix}-%` })
            .select(['mov.numeroDocumento'])
            .getMany();

        let maxNum = 0;
        for (const m of ultimosMovs) {
            if (m.numeroDocumento) {
                const parts = m.numeroDocumento.split('-');
                const lastPart = parts[parts.length - 1];
                const parsed = parseInt(lastPart, 10);
                if (!isNaN(parsed) && parsed > maxNum) {
                    maxNum = parsed;
                }
            }
        }

        let next = maxNum + 1;
        let candidate = `${prefix}-${String(next).padStart(5, '0')}`;
        while (await this.repo.findOne({ where: { numeroDocumento: candidate } })) {
            next++;
            candidate = `${prefix}-${String(next).padStart(5, '0')}`;
        }

        return candidate;
    }

    async backfillNumerosMerma() {
        try {
            const mermasSinDoc = await this.repo.find({
                where: {
                    tipo: 'MERMA',
                    numeroDocumento: IsNull(),
                },
                relations: ['inventario', 'inventario.sucursal', 'inventario.sucursal.ciudad'],
                order: { creadoEn: 'ASC', id: 'ASC' }
            });

            for (const mov of mermasSinDoc) {
                const num = await this.generarNumeroMerma(mov.inventario?.sucursal);
                mov.numeroDocumento = num;
                await this.repo.save(mov);
                console.log(`[backfillNumerosMerma] Asignado ${num} a merma id=${mov.id}`);
            }
        } catch (error) {
            console.error('Error asignando números de documento a mermas pendientes:', error);
        }
    }

    create(data: Partial<MovimientoInventario>) {
        return this.repo.save(this.repo.create(data));
    }

    private isMermaHistorica(mov: MovimientoInventario): boolean {
        const doc = (mov.numeroDocumento || '').trim().toUpperCase();
        return mov.tipo === 'MERMA' && /^MERMA-.+-HIST-/.test(doc);
    }

    async update(
        id: number,
        data: {
            motivo?: string;
            observaciones?: string;
            cantidad?: number;
            reintegrarStock?: boolean;
            cantidadReintegrar?: number;
            motivoReingreso?: string;
        },
        usuarioId?: number,
    ) {
        return this.repo.manager.transaction(async (manager) => {
            const mov = await manager.findOne(MovimientoInventario, {
                where: { id },
                relations: ['inventario', 'inventario.producto', 'inventario.sucursal', 'usuario'],
            });
            if (!mov) {
                throw new NotFoundException('Movimiento no encontrado');
            }

            const esHistorica = this.isMermaHistorica(mov);

            if (data.motivo !== undefined) mov.motivo = data.motivo;
            if (data.observaciones !== undefined) mov.observaciones = data.observaciones;

            if (data.cantidad !== undefined) {
                if (!esHistorica) {
                    throw new BadRequestException(
                        'Solo se permite corregir directamente la cantidad en mermas históricas (MERMA-*-HIST-*).',
                    );
                }
                const nuevaCant = Number(data.cantidad);
                if (isNaN(nuevaCant) || nuevaCant <= 0) {
                    throw new BadRequestException('La cantidad de merma debe ser un valor numérico mayor a 0.');
                }
                mov.cantidad = -Math.abs(nuevaCant);
            }

            if (data.reintegrarStock) {
                if (esHistorica) {
                    throw new BadRequestException(
                        'Las mermas históricas no afectan el inventario actual y no pueden reintegrarse al stock.',
                    );
                }
                const cantMermaActual = Math.abs(Number(mov.cantidad) || 0);
                if (cantMermaActual <= 0) {
                    throw new BadRequestException('Esta merma ya no cuenta con unidades disponibles para reintegrar.');
                }

                const cantReintegrar = Number(data.cantidadReintegrar);
                if (isNaN(cantReintegrar) || cantReintegrar <= 0) {
                    throw new BadRequestException('La cantidad a reintegrar debe ser un valor numérico mayor a 0');
                }

                if (cantReintegrar > cantMermaActual) {
                    throw new BadRequestException(
                        `No puede reintegrar ${cantReintegrar} unidades porque la merma solo tiene ${cantMermaActual} unidades registradas.`,
                    );
                }

                // 1. Restaurar stock en inventario
                if (mov.inventario) {
                    const nuevoStock = Number(mov.inventario.stockActual || 0) + cantReintegrar;
                    mov.inventario.stockActual = nuevoStock;
                    await manager.save(Inventario, mov.inventario);
                }

                // 2. Restaurar stock en lotes
                let lote = await manager.findOne(Lote, {
                    where: {
                        producto: { id: mov.inventario?.producto?.id },
                        sucursal: mov.inventario?.sucursal ? { id: mov.inventario.sucursal.id } : undefined,
                    },
                    order: { fechaIngreso: 'DESC' },
                });

                if (lote) {
                    lote.cantidadActual = Number(lote.cantidadActual || 0) + cantReintegrar;
                    await manager.save(Lote, lote);
                } else if (mov.inventario?.producto) {
                    lote = manager.create(Lote, {
                        numeroLote: `L-RECUP-${mov.id}`,
                        producto: mov.inventario.producto,
                        sucursal: mov.inventario.sucursal,
                        cantidadInicial: cantReintegrar,
                        cantidadActual: cantReintegrar,
                        costoUnitario: Number(mov.costoUnitario) || Number(mov.inventario?.precioCompra) || 0,
                        fechaIngreso: new Date(),
                    });
                    await manager.save(Lote, lote);
                }

                // 3. Actualizar la cantidad de la merma
                const nuevaCantMerma = cantMermaActual - cantReintegrar;
                mov.cantidad = -nuevaCantMerma;

                // 4. Agregar detalle del reingreso en observaciones
                const fechaHora = new Date().toLocaleString('es-BO');
                const motivoReing = data.motivoReingreso?.trim() || 'Venta especial de producto dañado / vencido con descuento';
                const notaReingreso = `[Reingreso a Stock: +${cantReintegrar} u. el ${fechaHora}. Motivo: ${motivoReing}]`;
                mov.observaciones = mov.observaciones ? `${mov.observaciones}\n${notaReingreso}` : notaReingreso;
            }

            return manager.save(MovimientoInventario, mov);
        });
    }

    async remove(id: number) {
        const mov = await this.repo.findOne({
            where: { id },
            relations: ['inventario', 'inventario.producto', 'inventario.sucursal']
        });
        if (!mov) {
            throw new NotFoundException('Movimiento no encontrado');
        }

        // Si es una MERMA operativa (NO histórica), restaurar el stock al inventario y a los lotes
        if (mov.tipo === 'MERMA' && mov.inventario && !this.isMermaHistorica(mov)) {
            const cantRevertir = Math.abs(Number(mov.cantidad) || 0);
            if (cantRevertir > 0) {
                mov.inventario.stockActual = Number(mov.inventario.stockActual || 0) + cantRevertir;
                await this.inventarioRepo.save(mov.inventario);

                const lote = await this.loteRepo.findOne({
                    where: {
                        producto: { id: mov.inventario.producto?.id },
                        sucursal: mov.inventario.sucursal ? { id: mov.inventario.sucursal.id } : undefined
                    },
                    order: { fechaIngreso: 'DESC' }
                });
                if (lote) {
                    lote.cantidadActual = Number(lote.cantidadActual || 0) + cantRevertir;
                    await this.loteRepo.save(lote);
                }
            }
        }

        return this.repo.remove(mov);
    }

    async applyInitialStockCorrections() {
        try {
            const corrections = [
                { codigo: '100689L.36', nuevaCantidad: 61 },
                { codigo: '300889B.90', nuevaCantidad: 33 },
                { codigo: 'HW-1K-3003', nuevaCantidad: 36 },
                { codigo: 'HW-1K-3025', nuevaCantidad: 3 },
                { codigo: 'HW-1K-3034GLN', nuevaCantidad: 70 },
                { codigo: 'HW-B-211', nuevaCantidad: 78 },
                { codigo: 'HW-B-800', nuevaCantidad: 78 },
                { codigo: 'HW-SPB', nuevaCantidad: 168 },
                { codigo: 'IC-1K52', nuevaCantidad: 20 },
                { codigo: 'IC-LIJA-P360', nuevaCantidad: 7600 },
                { codigo: 'MAX-MPROM LL', nuevaCantidad: 13 },
                { codigo: 'A21-09777', nuevaCantidad: 10 },
                { codigo: '200384.90', nuevaCantidad: 1 },
                { codigo: '400584.90', nuevaCantidad: 1 },
                { codigo: 'ZY-LB-09', nuevaCantidad: 148 },
                { codigo: '0500BP202417', nuevaCantidad: 33 }
            ];

            const prodRepo = this.loteRepo.manager.getRepository(Producto);
            const sucLP = await this.sucursalRepo.findOne({ where: { id: 1 } });
            if (!sucLP) return;

            for (const item of corrections) {
                const loteNum = `L-INI-LP-${item.codigo}`;
                const prod = await prodRepo.findOne({ where: { codigo: item.codigo } });
                if (!prod) continue;

                const lote = await this.loteRepo.findOne({
                    where: { numeroLote: loteNum, sucursal: { id: 1 } },
                    relations: ['producto', 'sucursal']
                });

                if (lote) {
                    const oldInicial = Number(lote.cantidadInicial) || 0;
                    const oldActual = Number(lote.cantidadActual) || 0;
                    const diffInicial = item.nuevaCantidad - oldInicial;

                    if (Math.abs(diffInicial) > 0.001) {
                        const cantUsada = Math.max(0, oldInicial - oldActual);
                        const newActual = Math.max(0, item.nuevaCantidad - cantUsada);

                        lote.cantidadInicial = item.nuevaCantidad;
                        lote.cantidadActual = newActual;
                        await this.loteRepo.save(lote);

                        const inv = await this.inventarioRepo.findOne({
                            where: { producto: { id: prod.id }, sucursal: { id: 1 } }
                        });
                        if (inv) {
                            inv.stockActual = Number(inv.stockActual) + diffInicial;
                            await this.inventarioRepo.save(inv);
                        }
                    }
                } else {
                    let inv = await this.inventarioRepo.findOne({
                        where: { producto: { id: prod.id }, sucursal: { id: 1 } }
                    });
                    if (!inv) {
                        inv = await this.inventarioRepo.save(this.inventarioRepo.create({
                            producto: prod,
                            sucursal: sucLP,
                            stockActual: item.nuevaCantidad,
                            stockMinimo: 0,
                            stockMaximo: 0,
                            precioCompra: Number(prod.precioCompra) || 0,
                            precioVenta: Number(prod.precioVenta) || 0
                        }));
                    } else {
                        inv.stockActual = Number(inv.stockActual) <= 0 ? item.nuevaCantidad + Number(inv.stockActual) : item.nuevaCantidad;
                        await this.inventarioRepo.save(inv);
                    }

                    await this.loteRepo.save(this.loteRepo.create({
                        numeroLote: loteNum,
                        producto: prod,
                        sucursal: sucLP,
                        cantidadInicial: item.nuevaCantidad,
                        cantidadActual: Math.max(0, Number(inv.stockActual)),
                        costoUnitario: Number(prod.precioCompra) || 0,
                        fechaIngreso: new Date('2026-09-30T04:00:00.000Z')
                    }));
                }

                // Sincronizar o crear el movimiento INVENTARIO_INICIAL
                const mov = await this.repo.findOne({
                    where: { numeroDocumento: loteNum, tipo: 'INVENTARIO_INICIAL' },
                    relations: ['inventario']
                });
                if (mov) {
                    if (Math.abs(Number(mov.cantidad) - item.nuevaCantidad) > 0.001) {
                        mov.cantidad = item.nuevaCantidad;
                        await this.repo.save(mov);
                    }
                } else {
                    const inv = await this.inventarioRepo.findOne({
                        where: { producto: { id: prod.id }, sucursal: { id: 1 } }
                    });
                    if (inv) {
                        await this.repo.save(this.repo.create({
                            inventario: inv,
                            tipo: 'INVENTARIO_INICIAL',
                            cantidad: item.nuevaCantidad,
                            motivo: `Inventario Inicial [${loteNum}]`,
                            numeroDocumento: loteNum,
                            observaciones: 'Carga inicial de inventario al 30/09/2026',
                            costoUnitario: Number(prod.precioCompra) || Number(inv.precioCompra) || 0,
                            creadoEn: new Date('2026-09-30T08:00:00.000Z')
                        }));
                    }
                }
            }
            console.log('[applyInitialStockCorrections] Correcciones de inventario inicial en La Paz aplicadas exitosamente.');
        } catch (error) {
            console.error('Error aplicando correcciones de inventario inicial en La Paz:', error);
        }
    }
}
