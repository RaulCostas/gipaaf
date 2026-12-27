import { Injectable, NotFoundException, BadRequestException, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository, EntityManager } from 'typeorm';
import { Nota, TipoNota, EstadoNota } from './nota.entity';
import { DetalleNota } from './detalle-nota.entity';
import { Inventario } from '../inventario/inventario.entity';
import { Sucursal } from '../sucursales/sucursal.entity';
import { Lote } from '../inventario/lote.entity';
import { MovimientoLote } from '../inventario/movimiento-lote.entity';
import { Producto } from '../productos/producto.entity';
import { MovimientoInventario } from '../movimientos-inventario/movimiento_inventario.entity';
import { PagoCobranza } from '../cobranzas/pago.entity';
import { PagoProveedor } from '../pagos-proveedores/pago-proveedor.entity';
import { Egreso } from '../egresos/egreso.entity';
import { Traspaso } from '../traspasos/traspaso.entity';
import { DetalleTraspaso } from '../traspasos/detalle-traspaso.entity';

import { CostoImportacion } from './costo-importacion.entity';
import { Moneda } from './nota.entity';
import { Cliente } from '../clientes/cliente.entity';
import { Proveedor } from '../proveedores/proveedor.entity';
import { Personal } from '../personal/personal.entity';

@Injectable()
export class NotasService implements OnModuleInit {
    constructor(
        @InjectRepository(Nota) private notaRepo: Repository<Nota>,
        @InjectRepository(DetalleNota) private detalleRepo: Repository<DetalleNota>,
        @InjectRepository(Inventario) private inventarioRepo: Repository<Inventario>,
        @InjectRepository(CostoImportacion) private costoImportacionRepo: Repository<CostoImportacion>,
        private dataSource: DataSource,
    ) { }

    async onModuleInit() {
        try {
            await this.detalleRepo.query(`
                ALTER TABLE detalle_notas ADD COLUMN IF NOT EXISTS "aplicaDescuentoFijo" BOOLEAN DEFAULT false;
            `);
        } catch (e) {
            console.error('Error auto-migrating detalle_notas columns:', e);
        }
    }

    private getSucursalCode(sucursal?: Sucursal | null): string {
        if (!sucursal) return '';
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
        return clean ? clean.substring(0, 4) : `SUC${sucursal.id}`;
    }

    async generarSiguienteNumero(manager: EntityManager, tipo: TipoNota, sucursalInput?: any): Promise<string> {
        const tipoPrefix = (tipo || 'NOT').substring(0, 3).toUpperCase();
        
        let sucursal: Sucursal | null = null;
        const sucursalId = typeof sucursalInput === 'object' ? sucursalInput?.id : Number(sucursalInput);
        if (sucursalId && !isNaN(sucursalId)) {
            sucursal = await manager.findOne(Sucursal, { where: { id: sucursalId }, relations: ['ciudad'] });
        } else if (sucursalInput && typeof sucursalInput === 'object' && sucursalInput.nombre) {
            sucursal = sucursalInput as Sucursal;
        }

        if (!sucursal) {
            sucursal = await manager.findOne(Sucursal, { where: { activo: true }, relations: ['ciudad'] });
        }

        const sucCode = this.getSucursalCode(sucursal);
        const prefix = sucCode ? `${tipoPrefix}-${sucCode}` : tipoPrefix;

        // Bloqueo transaccional por prefijo (tipo + sucursal) para evitar choques de correlativo simultáneos
        await manager.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`nota_num_${prefix}`]);

        const todasNotas = await manager
            .createQueryBuilder(Nota, 'nota')
            .withDeleted()
            .where('nota.numero LIKE :prefix', { prefix: `${prefix}-%` })
            .select(['nota.numero'])
            .getMany();

        let maxNum = 0;
        for (const n of todasNotas) {
            if (n.numero) {
                const parts = n.numero.split('-');
                const lastPart = parts[parts.length - 1];
                const parsed = parseInt(lastPart, 10);
                if (!isNaN(parsed) && parsed > maxNum) {
                    maxNum = parsed;
                }
            }
        }

        let next = maxNum + 1;
        let candidate = `${prefix}-${String(next).padStart(6, '0')}`;
        while (await manager.findOne(Nota, { where: { numero: candidate }, withDeleted: true })) {
            next++;
            candidate = `${prefix}-${String(next).padStart(6, '0')}`;
        }

        return candidate;
    }

    async findAll(tipo?: TipoNota, vendedorId?: number) {
        const qb = this.notaRepo.createQueryBuilder('nota')
            .leftJoinAndSelect('nota.proveedor', 'proveedor')
            .leftJoinAndSelect('proveedor.persona', 'provPersona')
            .leftJoinAndSelect('nota.cliente', 'cliente')
            .leftJoinAndSelect('cliente.persona', 'cliPersona')
            .leftJoinAndSelect('nota.sucursal', 'sucursal')
            .leftJoinAndSelect('sucursal.ciudad', 'sucursalCiudad')
            .leftJoinAndSelect('nota.sucursalPago', 'sucursalPago')
            .leftJoinAndSelect('sucursalPago.ciudad', 'sucursalPagoCiudad')
            .leftJoinAndSelect('nota.vendedor', 'vendedor')
            .leftJoinAndSelect('nota.usuario', 'usuario')
            .leftJoinAndSelect('nota.detalles', 'detalles')
            .leftJoinAndSelect('detalles.producto', 'producto')
            .leftJoinAndSelect('producto.marca', 'marca')
            .leftJoinAndSelect('detalles.movimientosLote', 'movimientosLote')
            .leftJoinAndSelect('movimientosLote.lote', 'lote')
            .leftJoinAndSelect('nota.costoImportacion', 'costoImportacion')
            .orderBy('nota.fecha', 'DESC')
            .addOrderBy('nota.id', 'DESC');

        if (tipo) {
            qb.andWhere('nota.tipo = :tipo', { tipo });
        }
        if (vendedorId) {
            qb.andWhere('vendedor.id = :vendedorId', { vendedorId });
        }

        const notas = await qb.getMany();
        for (const n of notas) {
            if ((n.tipo === TipoNota.VENTA || n.tipo === TipoNota.PROFORMA) && n.detalles?.length) {
                n.detalles = this.sortDetallesByMarcaAndProduct(n.detalles);
            } else if (n.tipo === TipoNota.COMPRA && n.detalles?.length) {
                n.detalles = this.sortDetallesByProduct(n.detalles);
            }
        }
        return notas;
    }

    async findOne(id: number) {
        const nota = await this.notaRepo.createQueryBuilder('nota')
            .leftJoinAndSelect('nota.proveedor', 'proveedor')
            .leftJoinAndSelect('proveedor.persona', 'provPersona')
            .leftJoinAndSelect('nota.cliente', 'cliente')
            .leftJoinAndSelect('cliente.persona', 'cliPersona')
            .leftJoinAndSelect('nota.sucursal', 'sucursal')
            .leftJoinAndSelect('sucursal.ciudad', 'sucursalCiudad')
            .leftJoinAndSelect('nota.sucursalPago', 'sucursalPago')
            .leftJoinAndSelect('sucursalPago.ciudad', 'sucursalPagoCiudad')
            .leftJoinAndSelect('nota.vendedor', 'vendedor')
            .leftJoinAndSelect('nota.usuario', 'usuario')
            .leftJoinAndSelect('nota.detalles', 'detalles')
            .leftJoinAndSelect('detalles.producto', 'producto')
            .leftJoinAndSelect('producto.marca', 'marca')
            .leftJoinAndSelect('detalles.movimientosLote', 'movimientosLote')
            .leftJoinAndSelect('movimientosLote.lote', 'lote')
            .leftJoinAndSelect('nota.costoImportacion', 'costoImportacion')
            .where('nota.id = :id', { id })
            .getOne();

        if (!nota) throw new NotFoundException(`Nota ${id} no encontrada`);
        if ((nota.tipo === TipoNota.VENTA || nota.tipo === TipoNota.PROFORMA) && nota.detalles?.length) {
            nota.detalles = this.sortDetallesByMarcaAndProduct(nota.detalles);
        } else if (nota.tipo === TipoNota.COMPRA && nota.detalles?.length) {
            nota.detalles = this.sortDetallesByProduct(nota.detalles);
        }
        return nota;
    }

    private sortDetallesByProduct(detalles: DetalleNota[]): DetalleNota[] {
        return [...detalles].sort((a, b) => {
            const prodA = (a.producto?.nombre || '').trim();
            const prodB = (b.producto?.nombre || '').trim();
            const cmp = prodA.localeCompare(prodB, 'es', { sensitivity: 'base' });
            if (cmp !== 0) return cmp;
            const codA = (a.producto?.codigo || '').trim();
            const codB = (b.producto?.codigo || '').trim();
            return codA.localeCompare(codB, 'es', { sensitivity: 'base' });
        });
    }

    private sortDetallesByMarcaAndProduct(detalles: DetalleNota[]): DetalleNota[] {
        return [...detalles].sort((a, b) => {
            const marcaA = (a.producto?.marca?.nombre || '').trim();
            const marcaB = (b.producto?.marca?.nombre || '').trim();
            if (marcaA !== marcaB) {
                if (!marcaA) return 1;
                if (!marcaB) return -1;
                const cmpMarca = marcaA.localeCompare(marcaB, 'es', { sensitivity: 'base' });
                if (cmpMarca !== 0) return cmpMarca;
            }
            const prodA = (a.producto?.nombre || '').trim();
            const prodB = (b.producto?.nombre || '').trim();
            return prodA.localeCompare(prodB, 'es', { sensitivity: 'base' });
        });
    }

    private async buildLoteUsageErrorMessage(
        manager: EntityManager,
        lote: Lote,
        cantUsada: number,
        accion: string,
        sucursalFallbackId?: number
    ): Promise<string> {
        const prodNombre = lote.producto?.nombre || 'Producto';
        const loteNum = lote.numeroLote || 'S/N';

        // 1. Verificar si hubo ventas que consumieron este lote
        const movsVenta = await manager.find(MovimientoLote, {
            where: { lote: { id: lote.id } },
            relations: ['detalleNota', 'detalleNota.nota']
        });
        const cantVendida = movsVenta.reduce((acc, m) => acc + (Number(m.cantidad) || 0), 0);
        const notasVenta = Array.from(new Set(movsVenta.map(m => m.detalleNota?.nota?.numero).filter(Boolean)));

        // 2. Verificar si hubo traspasos desde la sucursal de este lote
        let cantTraspasada = 0;
        let codigosTraspaso: string[] = [];
        const sucId = lote.sucursal?.id || sucursalFallbackId;

        if (lote.producto?.id && sucId) {
            const detallesTraspaso = await manager.find(DetalleTraspaso, {
                where: {
                    producto: { id: lote.producto.id },
                    traspaso: {
                        sucursalOrigen: { id: sucId }
                    }
                },
                relations: ['traspaso', 'traspaso.sucursalDestino']
            });

            const traspasosLote = detallesTraspaso.filter(dt => {
                if (dt.traspaso?.estado === 'ANULADO') return false;
                if (lote.numeroLote && dt.numeroLote === lote.numeroLote) return true;
                if (dt.lotesDetalle) {
                    try {
                        const parsed = JSON.parse(dt.lotesDetalle);
                        return Array.isArray(parsed) && parsed.some((p) => p.numeroLote === lote.numeroLote);
                    } catch {
                        return false;
                    }
                }
                return false;
            });

            codigosTraspaso = Array.from(new Set(traspasosLote.map(t => t.traspaso?.codigo).filter(Boolean)));
            const sumTraspasada = traspasosLote.reduce((acc, t) => acc + (Number(t.cantidad) || 0), 0);
            cantTraspasada = Math.min(Math.max(0, cantUsada - cantVendida), sumTraspasada);
        }

        const traspasoLabel = codigosTraspaso.length > 0 ? ` (Traspaso: ${codigosTraspaso.join(', ')})` : '';
        const ventaLabel = notasVenta.length > 0 ? ` (Nota de Venta: ${notasVenta.join(', ')})` : '';

        // Caso A: Solo traspasos (no hubo ventas de este lote)
        if (cantVendida <= 0 && (cantTraspasada > 0 || codigosTraspaso.length > 0)) {
            return `No se puede ${accion} esta compra porque se transfirieron ${cantUsada} unidades mediante traspaso${traspasoLabel} del producto "${prodNombre}" (Lote: ${loteNum}). Primero debe retirar el producto de dicho traspaso en /traspasos.`;
        }

        // Caso B: Solo ventas
        if (cantVendida > 0 && cantTraspasada <= 0) {
            return `No se puede ${accion} esta compra porque ya se vendieron ${cantVendida} unidades mediante nota de venta${ventaLabel} del producto "${prodNombre}" (Lote: ${loteNum}).`;
        }

        // Caso C: Mixto (hubo tanto ventas como traspasos)
        if (cantVendida > 0 && cantTraspasada > 0) {
            return `No se puede ${accion} esta compra porque ya se registraron salidas de ${cantUsada} unidades (${cantVendida} por venta${ventaLabel} y ${cantTraspasada} por traspaso${traspasoLabel}) del producto "${prodNombre}" (Lote: ${loteNum}).`;
        }

        // Caso D: Fallback genérico si no se determinó venta ni traspaso específico
        return `No se puede ${accion} esta compra porque ya se utilizaron o salieron ${cantUsada} unidades del producto "${prodNombre}" (Lote: ${loteNum}).`;
    }

    async create(data: Partial<Nota> & { detalles: Partial<DetalleNota>[] }) {
        try {
            return await this.dataSource.transaction(async (manager) => {
                // Generate unique number per branch
                const targetSucursalInput = (data as any).sucursal?.id || (data as any).sucursalId || (data as any).sucursal || (data as any).almacenId;
                const targetSucursalPagoInput = (data as any).sucursalPago?.id || (data as any).sucursalPagoId || (data as any).sucursalPago || targetSucursalInput;
                const numero = await this.generarSiguienteNumero(manager, data.tipo || TipoNota.VENTA, targetSucursalInput);
                let targetSucursalObj: Sucursal | null = null;
                if (targetSucursalInput) {
                    targetSucursalObj = await manager.findOne(Sucursal, { where: { id: Number(targetSucursalInput) } });
                }
                let targetSucursalPagoObj: Sucursal | null = null;
                if (targetSucursalPagoInput) {
                    targetSucursalPagoObj = await manager.findOne(Sucursal, { where: { id: Number(targetSucursalPagoInput) } });
                }

                                let subtotalGeneral = 0;
                const detallesConSubtotal = (data.detalles || []).map(det => {
                    const cant = Number(det.cantidad) || 0;
                    const pu = Number(det.precioUnitario) || 0;
                    const descPorc = Number(det.descuentoPorcentaje) || 0;
                    const hasFijo = Boolean(det.aplicaDescuentoFijo);
                    const montoBase = cant * pu;
                    let sub1 = montoBase;
                    if (descPorc > 0) {
                        sub1 = montoBase * (1 - descPorc / 100);
                    }
                    let subFinal = sub1;
                    if (hasFijo) {
                        subFinal = sub1 * 0.97; // 3% fijo
                    }
                    const subtotal = Number(subFinal.toFixed(2));
                    const descMonto = Number((montoBase - subFinal).toFixed(2));
                    subtotalGeneral += subtotal;
                    return {
                        ...det,
                        cantidad: cant,
                        precioUnitario: pu,
                        descuentoPorcentaje: descPorc,
                        aplicaDescuentoFijo: hasFijo,
                        descuentoMonto: descMonto,
                        subtotal
                    };
                });

                const descPorc1 = Number(data.descuentoPorcentaje || 0);
                const aplicaDescFijo = data.aplicaDescuentoFijo !== undefined ? Boolean(data.aplicaDescuentoFijo) : (Number(data.descuentoFijoPorcentaje || 0) > 0);
                const descPorcFijo = aplicaDescFijo ? (Number(data.descuentoFijoPorcentaje) || 3) : 0;
                const descPorc2 = Number(data.descuentoPromocionPorcentaje || 0);
                
                const descuento1 = (subtotalGeneral * descPorc1) / 100;
                const subtotalDespuesDesc1 = subtotalGeneral - descuento1;
                
                const descuentoFijo = (subtotalDespuesDesc1 * descPorcFijo) / 100;
                const subtotalDespuesDescFijo = subtotalDespuesDesc1 - descuentoFijo;
                
                const descuento2 = (subtotalDespuesDescFijo * descPorc2) / 100;
                
                const total = subtotalDespuesDescFijo - descuento2;

                let fechaVencimiento: Date | null = null;
                if (data.fechaVencimiento) {
                    fechaVencimiento = new Date(data.fechaVencimiento);
                } else if (data.diasCredito && Number(data.diasCredito) > 0) {
                    const baseDate = data.fecha ? new Date(data.fecha + 'T00:00:00') : new Date();
                    const d = new Date(baseDate);
                    d.setDate(d.getDate() + Number(data.diasCredito));
                    fechaVencimiento = d;
                }

                const nota = manager.create(Nota, { 
                    ...data, 
                    numero, 
                    estado: EstadoNota.PENDIENTE,
                    detalles: detallesConSubtotal,
                    subtotal: subtotalGeneral,
                    total: total,
                    saldo: data.saldo !== undefined ? data.saldo : total,
                    descuento: descuento1,
                    descuentoFijo: descuentoFijo,
                    descuentoFijoPorcentaje: descPorcFijo,
                    aplicaDescuentoFijo: aplicaDescFijo,
                    descuentoPromocion: descuento2,
                    descuentoPorcentaje: descPorc1,
                    descuentoPromocionPorcentaje: descPorc2,
                    diasCredito: Number(data.diasCredito || 0),
                    fechaVencimiento: fechaVencimiento as any,
                    tipoPago: data.tipoPago || 'CONTADO',
                    sucursal: targetSucursalObj || undefined,
                    sucursalId: targetSucursalObj ? targetSucursalObj.id : undefined,
                    sucursalPago: targetSucursalPagoObj || targetSucursalObj || undefined,
                    sucursalPagoId: (targetSucursalPagoObj || targetSucursalObj) ? (targetSucursalPagoObj?.id || targetSucursalObj?.id) : undefined
                });
                
                return await manager.save(nota);
            });
        } catch (error) {
            console.error('ERROR CREATING NOTA:', error);
            try {
                require('fs').writeFileSync('last_error.log', error?.stack || error?.message || String(error));
            } catch {
                // Ignorar errores de escritura de log en disco
            }
            throw error;
        }
    }

    async update(id: number, data: any) {
        try {
            return await this.dataSource.transaction(async (manager) => {
                const nota = await manager.findOne(Nota, { 
                    where: { id },
                    relations: ['detalles', 'detalles.producto', 'sucursal', 'cliente', 'proveedor', 'vendedor', 'usuario']
                });
                if (!nota) throw new NotFoundException(`Nota ${id} no encontrada`);
                if (nota.estado === EstadoNota.ANULADA) throw new BadRequestException('No se pueden editar notas anuladas');
                if (nota.estado === EstadoNota.CONVERTIDA) {
                    throw new BadRequestException('No se puede editar una proforma que ya fue convertida a venta');
                }

                if (data.diasCredito !== undefined || data.fecha !== undefined) {
                    const dias = data.diasCredito !== undefined ? Number(data.diasCredito) : Number(nota.diasCredito || 0);
                    if (dias > 0) {
                        const baseDateStr = (data.fecha || nota.fecha) ? String(data.fecha || nota.fecha).split('T')[0] : '';
                        const baseDate = baseDateStr ? new Date(baseDateStr + 'T00:00:00') : new Date();
                        const d = new Date(baseDate);
                        d.setDate(d.getDate() + dias);
                        nota.fechaVencimiento = d;
                    } else {
                        nota.fechaVencimiento = null as any;
                    }
                }

                // Resolver Sucursal Destino
                let targetSucursal: Sucursal | null = null;
                const sucursalId = (data as any).sucursal?.id || (data as any).sucursalId || ((data as any).sucursal !== undefined ? (data as any).sucursal : nota.sucursal?.id);
                if (sucursalId) {
                    targetSucursal = await manager.findOne(Sucursal, { where: { id: Number(sucursalId) } });
                }
                if (!targetSucursal && nota.sucursal) {
                    targetSucursal = nota.sucursal;
                }
                if (targetSucursal) {
                    nota.sucursal = targetSucursal;
                    nota.sucursalId = targetSucursal.id;
                }

                // Resolver Sucursal de Pago
                let targetSucursalPago: Sucursal | null = null;
                const sucursalPagoId = (data as any).sucursalPago?.id || (data as any).sucursalPagoId || ((data as any).sucursalPago !== undefined ? (data as any).sucursalPago : (nota.sucursalPago?.id || nota.sucursal?.id));
                if (sucursalPagoId) {
                    targetSucursalPago = await manager.findOne(Sucursal, { where: { id: Number(sucursalPagoId) } });
                }
                if (targetSucursalPago) {
                    nota.sucursalPago = targetSucursalPago;
                    nota.sucursalPagoId = targetSucursalPago.id;
                }

                // Resolver Cliente / Proveedor / Vendedor
                if (data.cliente !== undefined) {
                    const cliId = data.cliente?.id || data.clienteId;
                    nota.cliente = cliId ? await manager.findOne(Cliente, { where: { id: Number(cliId) } }) as any : null;
                }
                if (data.proveedor !== undefined) {
                    const provId = data.proveedor?.id || data.proveedorId;
                    nota.proveedor = provId ? await manager.findOne(Proveedor, { where: { id: Number(provId) } }) as any : null;
                }
                if (data.vendedor !== undefined) {
                    const vendId = data.vendedor?.id || data.vendedorId;
                    nota.vendedor = vendId ? await manager.findOne(Personal, { where: { id: Number(vendId) } }) as any : null;
                }

                if (data.fecha) nota.fecha = data.fecha;
                if (data.tipoPago !== undefined) nota.tipoPago = data.tipoPago;
                if (data.diasCredito !== undefined) nota.diasCredito = Number(data.diasCredito || 0);
                if (data.conFactura !== undefined) nota.conFactura = Boolean(data.conFactura);
                if (data.numeroFactura !== undefined) nota.numeroFactura = data.numeroFactura;
                if (data.observaciones !== undefined) nota.observaciones = data.observaciones;
                if (data.moneda !== undefined) nota.moneda = data.moneda;
                if (data.tipoCambio !== undefined) {
                    nota.tipoCambio = Number(data.tipoCambio) || (data.moneda === Moneda.USD ? 6.96 : 1);
                } else if (data.moneda === Moneda.BOB) {
                    nota.tipoCambio = 1;
                }

                if (!data.detalles || !Array.isArray(data.detalles)) {
                    // Si no se enviaron detalles, guardar cambios administrativos
                    return await manager.save(nota);
                }

                // Para compras confirmadas: verificar si hubo un cambio real en los productos o inventario físico
                if (nota.estado === EstadoNota.CONFIRMADA && nota.tipo === TipoNota.COMPRA) {
                    const oldDetalles = nota.detalles || [];
                    const newDetalles = data.detalles || [];
                    const targetSucursalId = targetSucursal ? targetSucursal.id : (nota.sucursal ? nota.sucursal.id : null);
                    const oldSucursalId = nota.sucursal ? nota.sucursal.id : null;

                    let cambioInventarioCompra = targetSucursalId !== oldSucursalId;

                    if (!cambioInventarioCompra) {
                        if (oldDetalles.length !== newDetalles.length) {
                            cambioInventarioCompra = true;
                        } else {
                            for (let i = 0; i < oldDetalles.length; i++) {
                                const oldDet = oldDetalles[i];
                                const newDet = newDetalles[i];
                                const newProdId = Number((newDet.producto as any)?.id || (newDet as any).productoId || newDet.producto);
                                const oldProdId = Number(oldDet.producto?.id);

                                const newCant = Number(newDet.cantidad) || 0;
                                const oldCant = Number(oldDet.cantidad) || 0;

                                const newLote = String(newDet.numeroLote || '').trim();
                                const oldLote = String(oldDet.numeroLote || '').trim();

                                if (newProdId !== oldProdId || newCant !== oldCant || newLote !== oldLote) {
                                    cambioInventarioCompra = true;
                                    break;
                                }
                            }
                        }
                    }

                    // Si NO hubo cambios en los productos ni cantidades ni lotes del inventario físico:
                    // Se actualizan únicamente datos administrativos (sucursalPago, proveedor, fecha, observaciones, moneda, tipoCambio, etc.)
                    if (!cambioInventarioCompra) {
                        let subtotalGeneral = 0;
                        for (let i = 0; i < oldDetalles.length; i++) {
                            const oldDet = oldDetalles[i];
                            const newDet = newDetalles[i];
                            const cant = Number(oldDet.cantidad) || 0;
                            const pu = Number(newDet.precioUnitario !== undefined ? newDet.precioUnitario : oldDet.precioUnitario) || 0;
                            const descPorc = Number(newDet.descuentoPorcentaje !== undefined ? newDet.descuentoPorcentaje : (newDet.descuento !== undefined ? newDet.descuento : (oldDet.descuentoPorcentaje || 0)));
                            const hasFijo = Boolean(newDet.aplicaDescuentoFijo !== undefined ? newDet.aplicaDescuentoFijo : oldDet.aplicaDescuentoFijo);
                            const montoBase = cant * pu;
                            let sub1 = montoBase;
                            if (descPorc > 0) sub1 = montoBase * (1 - descPorc / 100);
                            let subFinal = sub1;
                            if (hasFijo) subFinal = sub1 * 0.97;
                            const subtotal = Number(subFinal.toFixed(2));
                            const descMonto = Number((montoBase - subFinal).toFixed(2));
                            subtotalGeneral += subtotal;

                            oldDet.precioUnitario = pu;
                            oldDet.descuentoPorcentaje = descPorc;
                            oldDet.descuentoMonto = descMonto;
                            oldDet.subtotal = subtotal;
                            if (newDet.fechaVencimiento !== undefined) {
                                oldDet.fechaVencimiento = newDet.fechaVencimiento;
                            }
                            await manager.save(oldDet);
                        }

                        const descPorc1 = Number(data.descuentoPorcentaje !== undefined ? data.descuentoPorcentaje : (nota.descuentoPorcentaje || 0));
                        const aplicaDescFijo = data.aplicaDescuentoFijo !== undefined ? Boolean(data.aplicaDescuentoFijo) : (data.descuentoFijoPorcentaje !== undefined ? Number(data.descuentoFijoPorcentaje) > 0 : Boolean(nota.aplicaDescuentoFijo));
                        const descPorcFijo = aplicaDescFijo ? (data.descuentoFijoPorcentaje !== undefined ? Number(data.descuentoFijoPorcentaje) : (Number(nota.descuentoFijoPorcentaje) || 3)) : 0;
                        const descPorc2 = Number(data.descuentoPromocionPorcentaje !== undefined ? data.descuentoPromocionPorcentaje : (nota.descuentoPromocionPorcentaje || 0));

                        const descuento1 = (subtotalGeneral * descPorc1) / 100;
                        const subtotalDespuesDesc1 = subtotalGeneral - descuento1;

                        const descuentoFijo = (subtotalDespuesDesc1 * descPorcFijo) / 100;
                        const subtotalDespuesDescFijo = subtotalDespuesDesc1 - descuentoFijo;

                        const descuento2 = (subtotalDespuesDescFijo * descPorc2) / 100;
                        const nuevoTotal = subtotalDespuesDescFijo - descuento2;

                        const totalAnterior = Number(nota.total) || 0;
                        const saldoAnterior = nota.saldo !== undefined && nota.saldo !== null ? Number(nota.saldo) : totalAnterior;
                        const montoPagado = Math.max(0, totalAnterior - saldoAnterior);

                        if (montoPagado > 0 && nuevoTotal < montoPagado) {
                            throw new BadRequestException(
                                `El nuevo total (${nuevoTotal.toFixed(2)}) no puede ser menor a los pagos ya registrados (${montoPagado.toFixed(2)}).`
                            );
                        }

                        nota.subtotal = subtotalGeneral;
                        nota.descuentoPorcentaje = descPorc1;
                        nota.descuento = descuento1;
                        nota.descuentoFijo = descuentoFijo;
                        nota.descuentoFijoPorcentaje = descPorcFijo;
                        nota.aplicaDescuentoFijo = aplicaDescFijo;
                        nota.descuentoPromocion = descuento2;
                        nota.descuentoPromocionPorcentaje = descPorc2;
                        if (data.moneda !== undefined) nota.moneda = data.moneda;
                        if (data.tipoCambio !== undefined) {
                            nota.tipoCambio = Number(data.tipoCambio) || (data.moneda === Moneda.USD ? 6.96 : 1);
                        } else if (data.moneda === Moneda.BOB) {
                            nota.tipoCambio = 1;
                        }
                        nota.total = nuevoTotal;
                        nota.saldo = Math.max(0, nuevoTotal - montoPagado);

                        const costoImp = await manager.findOne(CostoImportacion, { where: { notaId: nota.id } });
                        let factorIncremento = 1;
                        if (costoImp) {
                            const tipoCambio = Number(data.tipoCambio) || Number(costoImp.tipoCambio) || Number(nota.tipoCambio) || 6.96;
                            let nuevoFobUsd = 0;
                            let nuevoFobBob = 0;
                            const moneda = data.moneda || nota.moneda;
                            if (moneda === Moneda.USD) {
                                nuevoFobUsd = nuevoTotal;
                                nuevoFobBob = Number((nuevoTotal * tipoCambio).toFixed(2));
                            } else {
                                nuevoFobBob = nuevoTotal;
                                nuevoFobUsd = Number((nuevoTotal / tipoCambio).toFixed(2));
                            }
                            const totalGastosBob = Number(costoImp.totalGastosBob) || 0;
                            const porcentajeGastos = nuevoFobBob > 0 ? (totalGastosBob * 100) / nuevoFobBob : 0;
                            const costoTotalBob = nuevoFobBob + totalGastosBob;

                            costoImp.costoFobUsd = nuevoFobUsd;
                            costoImp.costoFobBob = nuevoFobBob;
                            costoImp.porcentajeGastos = porcentajeGastos;
                            costoImp.costoTotalBob = costoTotalBob;
                            costoImp.tipoCambio = tipoCambio;
                            await manager.save(costoImp);

                            factorIncremento = 1 + (porcentajeGastos / 100);
                        }

                        for (const det of oldDetalles) {
                            let precioUnitarioBob = Number(det.precioUnitario) || 0;
                            if ((data.moneda || nota.moneda) === Moneda.USD) {
                                const tc = Number(data.tipoCambio) || Number(nota.tipoCambio) || 6.96;
                                precioUnitarioBob = precioUnitarioBob * tc;
                            }
                            const costoUnitarioFinal = Number((precioUnitarioBob * factorIncremento).toFixed(2));
                            if (det.producto?.id) {
                                if (det.fechaVencimiento) {
                                    await manager.update(Lote, { notaIngreso: { id: nota.id }, producto: { id: det.producto.id } }, {
                                        fechaVencimiento: det.fechaVencimiento
                                    });
                                }
                                await this.propagateCompraCostToDerivedRecords(
                                    manager,
                                    nota,
                                    det.producto.id,
                                    costoUnitarioFinal,
                                    targetSucursal?.id || nota.sucursal?.id,
                                    data.fecha || nota.fecha || new Date(),
                                );
                            }
                        }

                        return await manager.save(nota);
                    }
                }

                // Si se envían detalles y hay cambios en el inventario físico:
                // Revertir impacto si la nota estaba CONFIRMADA
                const totalAnterior = Number(nota.total) || 0;
                const saldoAnterior = nota.saldo !== undefined && nota.saldo !== null ? Number(nota.saldo) : totalAnterior;
                const montoPagadoOCobrado = Math.max(0, totalAnterior - saldoAnterior);

                if (nota.estado === EstadoNota.CONFIRMADA) {
                    if (nota.tipo === TipoNota.COMPRA) {
                        const oldLotes = await manager.find(Lote, {
                            where: { notaIngreso: { id: nota.id } },
                            relations: ['producto', 'sucursal']
                        });

                        // 1. Validar que no se cambie de sucursal si ya hubo salidas de inventario
                        const origSucId = (nota.sucursal || (oldLotes[0]?.sucursal))?.id;
                        if (targetSucursal && origSucId && targetSucursal.id !== origSucId) {
                            for (const lote of oldLotes) {
                                const cantUsada = Number(lote.cantidadInicial) - Number(lote.cantidadActual);
                                if (cantUsada > 0) {
                                    throw new BadRequestException(
                                        `No se puede cambiar la sucursal de esta compra porque ya se registraron transferencias o ventas de sus productos en la sucursal original.`
                                    );
                                }
                            }
                        }

                        // 2. Mapear qué lotes existentes continúan en la compra y validar cantidades mínimas
                        const matchedOldLoteIds = new Set<number>();
                        for (const det of data.detalles) {
                            const prodId = Number((det.producto as any)?.id || (det as any).productoId);
                            if (!prodId) continue;

                            let match = oldLotes.find(l => !matchedOldLoteIds.has(l.id) && l.producto?.id === prodId && det.numeroLote && l.numeroLote === det.numeroLote);
                            if (!match) {
                                match = oldLotes.find(l => !matchedOldLoteIds.has(l.id) && l.producto?.id === prodId);
                            }

                            if (match) {
                                matchedOldLoteIds.add(match.id);
                                const cantUsada = Number(match.cantidadInicial) - Number(match.cantidadActual);
                                const newCant = Number(det.cantidad) || 0;

                                if (cantUsada > 0 && newCant < cantUsada) {
                                    throw new BadRequestException(
                                        `No se puede reducir la cantidad del producto "${match.producto?.nombre}" a ${newCant} unidades porque ya se transfirieron o vendieron ${cantUsada} unidades (Lote: ${match.numeroLote || 'S/N'}). La cantidad mínima permitida es ${cantUsada}.`
                                    );
                                }
                            }
                        }

                        // 3. Revisar los lotes antiguos que fueron removidos de la compra
                        for (const lote of oldLotes) {
                            if (!matchedOldLoteIds.has(lote.id)) {
                                const cantUsada = Number(lote.cantidadInicial) - Number(lote.cantidadActual);
                                if (cantUsada > 0) {
                                    const errMsg = await this.buildLoteUsageErrorMessage(manager, lote, cantUsada, 'eliminar de la compra el producto', targetSucursal?.id);
                                    throw new BadRequestException(errMsg);
                                }

                                // Si cantUsada === 0, es seguro retirar el lote del inventario y borrarlo
                                const sucId = lote.sucursal?.id || targetSucursal?.id;
                                if (sucId && lote.producto?.id) {
                                    const inv = await manager.findOne(Inventario, {
                                        where: { producto: { id: lote.producto.id }, sucursal: { id: sucId } }
                                    });
                                    if (inv) {
                                        inv.stockActual = Math.max(0, Number(inv.stockActual) - Number(lote.cantidadActual));
                                        await manager.save(inv);
                                    }
                                }
                                await manager.remove(Lote, lote);
                            }
                        }
                    } else if (nota.tipo === TipoNota.VENTA) {
                        for (const det of nota.detalles || []) {
                            const sucId = targetSucursal?.id;
                            if (sucId && det.producto?.id) {
                                const inv = await manager.findOne(Inventario, {
                                    where: { producto: { id: det.producto.id }, sucursal: { id: sucId } }
                                });
                                if (inv) {
                                    inv.stockActual = Number(inv.stockActual) + Number(det.cantidad);
                                    await manager.save(inv);
                                }
                            }

                            const movimientos = await manager.find(MovimientoLote, {
                                where: { detalleNota: { id: det.id } },
                                relations: ['lote']
                            });

                            for (const mov of movimientos) {
                                if (mov.lote) {
                                    mov.lote.cantidadActual = Number(mov.lote.cantidadActual) + Number(mov.cantidad);
                                    await manager.save(mov.lote);
                                }
                                await manager.remove(MovimientoLote, mov);
                            }
                        }
                    }
                }

                // Borrar movimientos_lote residuales antes de borrar detalles anteriores
                for (const det of nota.detalles || []) {
                    await manager.delete(MovimientoLote, { detalleNota: { id: det.id } });
                }
                // Si la nota estaba confirmada, borrar los movimientos de inventario anteriores para regenerarlos con los nuevos datos
                if (nota.estado === EstadoNota.CONFIRMADA) {
                    await manager.createQueryBuilder()
                        .delete()
                        .from(MovimientoInventario)
                        .where('numeroDocumento = :num OR motivo LIKE :mot', { num: nota.numero, mot: `%[${nota.numero}]%` })
                        .execute();
                }
                // Borrar detalles anteriores de la nota
                await manager.delete(DetalleNota, { nota: { id: nota.id } });

                // Preparar y validar nuevos detalles
                let subtotalGeneral = 0;
                const detallesParaCrear: DetalleNota[] = [];
                for (const det of data.detalles) {
                    const prodId = (det.producto as any)?.id || (det as any).productoId;
                    if (!prodId) continue;
                    const prod = await manager.findOne(Producto, { where: { id: Number(prodId) } });
                    if (!prod) throw new NotFoundException(`Producto ID ${prodId} no encontrado`);

                    const cant = Number(det.cantidad) || 0;
                    const pu = Number(det.precioUnitario) || 0;
                    const descPorc = Number(det.descuentoPorcentaje) || 0;
                    const hasFijo = Boolean(det.aplicaDescuentoFijo);
                    const montoBase = cant * pu;
                    let sub1 = montoBase;
                    if (descPorc > 0) {
                        sub1 = montoBase * (1 - descPorc / 100);
                    }
                    let subFinal = sub1;
                    if (hasFijo) {
                        subFinal = sub1 * 0.97; // 3% fijo
                    }
                    const subtotal = Number(subFinal.toFixed(2));
                    const descMonto = Number((montoBase - subFinal).toFixed(2));
                    subtotalGeneral += subtotal;

                    const nuevoDet = manager.create(DetalleNota, {
                        ...det,
                        producto: prod,
                        cantidad: cant,
                        precioUnitario: pu,
                        descuentoPorcentaje: descPorc,
                        descuentoMonto: descMonto,
                        subtotal,
                        nota: nota
                    });
                    detallesParaCrear.push(nuevoDet);
                }

                // Calcular descuentos y totales
                const descPorc1 = Number(data.descuentoPorcentaje !== undefined ? data.descuentoPorcentaje : (nota.descuentoPorcentaje || 0));
                const aplicaDescFijo = data.aplicaDescuentoFijo !== undefined ? Boolean(data.aplicaDescuentoFijo) : (data.descuentoFijoPorcentaje !== undefined ? Number(data.descuentoFijoPorcentaje) > 0 : Boolean(nota.aplicaDescuentoFijo));
                const descPorcFijo = aplicaDescFijo ? (data.descuentoFijoPorcentaje !== undefined ? Number(data.descuentoFijoPorcentaje) : (Number(nota.descuentoFijoPorcentaje) || 3)) : 0;
                const descPorc2 = Number(data.descuentoPromocionPorcentaje !== undefined ? data.descuentoPromocionPorcentaje : (nota.descuentoPromocionPorcentaje || 0));
                
                const descuento1 = (subtotalGeneral * descPorc1) / 100;
                const subtotalDespuesDesc1 = subtotalGeneral - descuento1;
                
                const descuentoFijo = (subtotalDespuesDesc1 * descPorcFijo) / 100;
                const subtotalDespuesDescFijo = subtotalDespuesDesc1 - descuentoFijo;
                
                const descuento2 = (subtotalDespuesDescFijo * descPorc2) / 100;
                const nuevoTotal = subtotalDespuesDescFijo - descuento2;

                if (nota.estado === EstadoNota.CONFIRMADA && montoPagadoOCobrado > 0 && nuevoTotal < montoPagadoOCobrado) {
                    throw new BadRequestException(
                        `El nuevo total (Bs. ${nuevoTotal.toFixed(2)}) no puede ser menor a los pagos/cobros ya registrados (Bs. ${montoPagadoOCobrado.toFixed(2)}).`
                    );
                }

                const nuevoSaldo = nota.estado === EstadoNota.CONFIRMADA
                    ? Math.max(0, nuevoTotal - montoPagadoOCobrado)
                    : nuevoTotal;

                // Guardar los nuevos detalles individualmente con nota asignada
                const savedDetalles: DetalleNota[] = [];
                for (const d of detallesParaCrear) {
                    savedDetalles.push(await manager.save(d));
                }

                // Si la nota es CONFIRMADA, aplicar el nuevo impacto en inventario
                if (nota.estado === EstadoNota.CONFIRMADA) {
                    if (nota.tipo === TipoNota.COMPRA) {
                        const costoImp = await manager.findOne(CostoImportacion, { where: { notaId: nota.id } });
                        let factorIncremento = 1;

                        if (costoImp) {
                            const tipoCambio = Number(data.tipoCambio) || Number(costoImp.tipoCambio) || Number(nota.tipoCambio) || 6.96;
                            let nuevoFobUsd = 0;
                            let nuevoFobBob = 0;
                            const moneda = data.moneda || nota.moneda;
                            if (moneda === Moneda.USD) {
                                nuevoFobUsd = nuevoTotal;
                                nuevoFobBob = Number((nuevoTotal * tipoCambio).toFixed(2));
                            } else {
                                nuevoFobBob = nuevoTotal;
                                nuevoFobUsd = Number((nuevoTotal / tipoCambio).toFixed(2));
                            }
                            const totalGastosBob = Number(costoImp.totalGastosBob) || 0;
                            const porcentajeGastos = nuevoFobBob > 0 ? (totalGastosBob * 100) / nuevoFobBob : 0;
                            const costoTotalBob = nuevoFobBob + totalGastosBob;

                            costoImp.costoFobUsd = nuevoFobUsd;
                            costoImp.costoFobBob = nuevoFobBob;
                            costoImp.porcentajeGastos = porcentajeGastos;
                            costoImp.costoTotalBob = costoTotalBob;
                            costoImp.tipoCambio = tipoCambio;
                            await manager.save(costoImp);

                            factorIncremento = 1 + (porcentajeGastos / 100);
                        }

                        const existingLotesAfter = await manager.find(Lote, {
                            where: { notaIngreso: { id: nota.id } },
                            relations: ['producto', 'sucursal']
                        });
                        const usedLoteIds = new Set<number>();

                        for (const det of savedDetalles) {
                            let inv: Inventario | null = null;
                            if (targetSucursal && det.producto?.id) {
                                inv = await manager.findOne(Inventario, { 
                                    where: { producto: { id: det.producto.id }, sucursal: { id: targetSucursal.id } } 
                                });
                            }

                            let precioUnitarioBob = Number(det.precioUnitario) || 0;
                            if ((data.moneda || nota.moneda) === Moneda.USD) {
                                const tc = Number(data.tipoCambio) || Number(nota.tipoCambio) || 6.96;
                                precioUnitarioBob = precioUnitarioBob * tc;
                            }
                            const costoUnitarioFinal = Number((precioUnitarioBob * factorIncremento).toFixed(2));

                            let existingLote = existingLotesAfter.find(l => !usedLoteIds.has(l.id) && l.producto?.id === det.producto?.id && det.numeroLote && l.numeroLote === det.numeroLote);
                            if (!existingLote) {
                                existingLote = existingLotesAfter.find(l => !usedLoteIds.has(l.id) && l.producto?.id === det.producto?.id);
                            }

                            if (existingLote) {
                                usedLoteIds.add(existingLote.id);
                                const diff = Number(det.cantidad) - Number(existingLote.cantidadInicial);
                                existingLote.cantidadInicial = Number(det.cantidad);
                                existingLote.cantidadActual = Math.max(0, Number(existingLote.cantidadActual) + diff);
                                existingLote.costoUnitario = costoUnitarioFinal;
                                if (det.fechaVencimiento) {
                                    existingLote.fechaVencimiento = det.fechaVencimiento;
                                }
                                if (det.numeroLote) {
                                    existingLote.numeroLote = det.numeroLote;
                                }
                                await manager.save(existingLote);

                                // Propagar costo actualizado a lotes derivados en otras sucursales
                                if (existingLote.numeroLote) {
                                    await manager.createQueryBuilder()
                                        .update(Lote)
                                        .set({ costoUnitario: costoUnitarioFinal })
                                        .where('"productoId" = :prodId AND "numeroLote" = :numLote', {
                                            prodId: det.producto.id,
                                            numLote: existingLote.numeroLote
                                        })
                                        .execute();
                                }

                                if (inv) {
                                    inv.stockActual = Number(inv.stockActual) + diff;
                                    if (det.precioUnitario !== undefined && det.precioUnitario !== null) {
                                        inv.precioCompra = costoUnitarioFinal;
                                    }
                                    await manager.save(inv);
                                }
                            } else {
                                const nuevoLote = manager.create(Lote, {
                                    numeroLote: det.numeroLote || `L-${nota.numero}-${det.id}`,
                                    producto: det.producto,
                                    sucursal: targetSucursal || inv?.sucursal || undefined,
                                    cantidadInicial: det.cantidad,
                                    cantidadActual: det.cantidad,
                                    costoUnitario: costoUnitarioFinal,
                                    fechaIngreso: data.fecha ? new Date(data.fecha) : (nota.fecha ? new Date(nota.fecha) : new Date()),
                                    fechaVencimiento: det.fechaVencimiento,
                                    notaIngreso: nota
                                });
                                await manager.save(nuevoLote);

                                if (inv) {
                                    inv.stockActual = Number(inv.stockActual) + Number(det.cantidad);
                                    if (det.precioUnitario !== undefined && det.precioUnitario !== null) {
                                        inv.precioCompra = costoUnitarioFinal;
                                    }
                                    await manager.save(inv);
                                } else if (targetSucursal && det.producto) {
                                    const nuevoInv = manager.create(Inventario, {
                                        producto: det.producto,
                                        sucursal: targetSucursal,
                                        stockActual: Number(det.cantidad),
                                        stockMinimo: 0,
                                        stockMaximo: 0,
                                        precioCompra: costoUnitarioFinal,
                                        precioVenta: Number(det.producto.precioVenta) || 0
                                    });
                                    await manager.save(nuevoInv);
                                }
                            }

                            const finalInv = inv || (targetSucursal && det.producto ? await manager.findOne(Inventario, { 
                                where: { producto: { id: det.producto.id }, sucursal: { id: targetSucursal.id } } 
                            }) : null);

                            if (finalInv) {
                                const provPersona = nota.proveedor?.persona;
                                const provName = nota.proveedor?.empresa || (provPersona ? `${provPersona.nombres || ''} ${provPersona.apellidos || ''}`.trim() : '');
                                const motivo = `Compra [${nota.numero}]${provName ? ' - ' + provName : ''}`;
                                const mov = manager.create(MovimientoInventario, {
                                    inventario: finalInv,
                                    tipo: 'COMPRA',
                                    cantidad: Number(det.cantidad),
                                    motivo: motivo.trim(),
                                    numeroDocumento: nota.numero,
                                    observaciones: data.observaciones !== undefined ? data.observaciones : (nota.observaciones || ''),
                                    costoUnitario: costoUnitarioFinal,
                                    usuario: nota.usuario || undefined,
                                    creadoEn: data.fecha ? new Date(data.fecha + 'T12:00:00') : (nota.fecha ? new Date(nota.fecha + 'T12:00:00') : new Date()),
                                });
                                await manager.save(mov);
                            }

                            if (det.producto?.id) {
                                await this.propagateCompraCostToDerivedRecords(
                                    manager,
                                    nota,
                                    det.producto.id,
                                    costoUnitarioFinal,
                                    targetSucursal?.id || nota.sucursal?.id,
                                    data.fecha || nota.fecha || new Date(),
                                );
                            }
                        }
                    } else if (nota.tipo === TipoNota.VENTA) {
                        for (const det of savedDetalles) {
                            let inv: Inventario | null = null;
                            if (targetSucursal && det.producto?.id) {
                                inv = await manager.findOne(Inventario, { 
                                    where: { producto: { id: det.producto.id }, sucursal: { id: targetSucursal.id } } 
                                });
                            }

                            if (inv && Number(inv.stockActual) < Number(det.cantidad)) {
                                throw new BadRequestException(`Stock insuficiente para ${det.producto?.nombre || 'el producto'} en la sucursal seleccionada`);
                            }

                            const lotesWhere: any = { producto: { id: det.producto.id } };
                            if (targetSucursal) lotesWhere.sucursal = { id: targetSucursal.id };

                            const lotes = await manager.find(Lote, {
                                where: lotesWhere,
                                order: { 
                                    fechaIngreso: 'ASC',
                                    id: 'ASC'
                                }
                            });

                            let cantidadPorDescontar = Number(det.cantidad);
                            let costoAcumuladoPeps = 0;
                            let cantidadConsumidaPeps = 0;
                            for (const lote of lotes) {
                                if (cantidadPorDescontar <= 0) break;
                                const cantDisponible = Number(lote.cantidadActual);
                                if (cantDisponible > 0) {
                                    const cantidadADescontar = Math.min(cantDisponible, cantidadPorDescontar);
                                    lote.cantidadActual = cantDisponible - cantidadADescontar;
                                    await manager.save(lote);

                                    const movLote = manager.create(MovimientoLote, {
                                        lote: lote,
                                        detalleNota: det,
                                        cantidad: cantidadADescontar
                                    });
                                    await manager.save(movLote);

                                    costoAcumuladoPeps += cantidadADescontar * (Number(lote.costoUnitario) || 0);
                                    cantidadConsumidaPeps += cantidadADescontar;
                                    cantidadPorDescontar -= cantidadADescontar;
                                }
                            }

                            if (cantidadPorDescontar > 0) {
                                const costoRef = Number(inv?.precioCompra) || Number(det.producto?.precioCompra) || 0;
                                const autoLote = manager.create(Lote, {
                                    numeroLote: `L-STOCK-${det.producto.codigo || det.producto.id}`,
                                    producto: det.producto,
                                    sucursal: targetSucursal || inv?.sucursal || undefined,
                                    cantidadInicial: cantidadPorDescontar,
                                    cantidadActual: 0,
                                    costoUnitario: costoRef,
                                    fechaIngreso: new Date()
                                });
                                const savedAutoLote = await manager.save(autoLote);

                                const movLote = manager.create(MovimientoLote, {
                                    lote: savedAutoLote,
                                    detalleNota: det,
                                    cantidad: cantidadPorDescontar
                                });
                                await manager.save(movLote);
                                costoAcumuladoPeps += cantidadPorDescontar * costoRef;
                                cantidadConsumidaPeps += cantidadPorDescontar;
                                cantidadPorDescontar = 0;
                            }

                            const costoUnitarioPeps = cantidadConsumidaPeps > 0
                                ? Number((costoAcumuladoPeps / cantidadConsumidaPeps).toFixed(2))
                                : (Number(inv?.precioCompra) || Number(det.producto?.precioCompra) || 0);

                            if (inv) {
                                inv.stockActual = Number(inv.stockActual) - Number(det.cantidad);
                                await manager.save(inv);

                                // Registrar en Kardex / Movimientos con el costo real PEPS/FIFO de los lotes consumidos
                                const cliPersona = nota.cliente?.persona;
                                const cliName = cliPersona ? `${cliPersona.nombres || ''} ${cliPersona.apellidos || ''}`.trim() : '';
                                const motivo = `Venta [${nota.numero}]${cliName ? ' - ' + cliName : ''}`;
                                const mov = manager.create(MovimientoInventario, {
                                    inventario: inv,
                                    tipo: 'VENTA',
                                    cantidad: -Number(det.cantidad),
                                    motivo: motivo.trim(),
                                    numeroDocumento: nota.numero,
                                    observaciones: data.observaciones !== undefined ? data.observaciones : (nota.observaciones || ''),
                                    costoUnitario: costoUnitarioPeps,
                                    usuario: nota.usuario || undefined,
                                    creadoEn: data.fecha ? new Date(data.fecha + 'T12:00:00') : (nota.fecha ? new Date(nota.fecha + 'T12:00:00') : new Date()),
                                });
                                await manager.save(mov);
                            }
                        }
                    }
                }

                // Actualizar cabecera de la nota
                nota.detalles = savedDetalles;
                nota.subtotal = subtotalGeneral;
                nota.total = nuevoTotal;
                nota.saldo = nuevoSaldo;
                nota.descuento = descuento1;
                nota.descuentoFijo = descuentoFijo;
                nota.descuentoFijoPorcentaje = descPorcFijo;
                nota.aplicaDescuentoFijo = aplicaDescFijo;
                nota.descuentoPromocion = descuento2;
                nota.descuentoPorcentaje = descPorc1;
                nota.descuentoPromocionPorcentaje = descPorc2;
                if (data.moneda !== undefined) nota.moneda = data.moneda;
                if (data.tipoCambio !== undefined) {
                    nota.tipoCambio = Number(data.tipoCambio) || (data.moneda === Moneda.USD ? 6.96 : 1);
                } else if (data.moneda === Moneda.BOB) {
                    nota.tipoCambio = 1;
                }

                return await manager.save(nota);
            });
        } catch (error) {
            console.error('ERROR UPDATING NOTA:', error);
            throw error;
        }
    }

    async confirmar(id: number) {
        return this.dataSource.transaction(async (manager) => {
            const nota = await manager.findOne(Nota, { 
                where: { id }, 
                relations: ['detalles', 'detalles.producto', 'sucursal', 'cliente', 'proveedor', 'usuario'] 
            });
            if (!nota) throw new NotFoundException(`Nota ${id} no encontrada`);
            if (nota.estado !== EstadoNota.PENDIENTE) throw new BadRequestException('Solo se puede confirmar una nota pendiente');

            // Determinar la sucursal de la nota
            let targetSucursal: Sucursal | null = nota.sucursal || null;
            if (!targetSucursal) {
                targetSucursal = await manager.findOne(Sucursal, { where: { activo: true } });
            }

            for (const det of nota.detalles) {
                // Buscar el registro de inventario específico para este producto y sucursal
                let inv: Inventario | null = null;
                if (targetSucursal) {
                    inv = await manager.findOne(Inventario, { 
                        where: { 
                            producto: { id: det.producto.id }, 
                            sucursal: { id: targetSucursal.id } 
                        } 
                    });
                } else {
                    inv = await manager.findOne(Inventario, { where: { producto: { id: det.producto.id } } });
                }

                if (!inv && targetSucursal && det.producto?.id) {
                    inv = await manager.save(manager.create(Inventario, {
                        producto: det.producto,
                        sucursal: targetSucursal,
                        stockActual: 0,
                        stockMinimo: 0,
                        stockMaximo: 0,
                        precioCompra: Number(det.producto.precioCompra) || 0,
                        precioVenta: Number(det.producto.precioVenta) || 0
                    }));
                }
                
                if (nota.tipo === TipoNota.COMPRA) {
                    const costoImp = await manager.findOne(CostoImportacion, { where: { notaId: nota.id } });
                    let factorIncremento = 1;
                    if (costoImp && Number(costoImp.costoFobBob) > 0) {
                        factorIncremento = 1 + ((Number(costoImp.totalGastosBob) || 0) / Number(costoImp.costoFobBob));
                    }

                    const rate = (nota.moneda === Moneda.USD) ? (Number(nota.tipoCambio) || 6.96) : 1;
                    let precioUnitarioBob = Number(det.precioUnitario) || 0;
                    if (nota.moneda === Moneda.USD) {
                        precioUnitarioBob = precioUnitarioBob * rate;
                    }
                    const costoUnitarioBob = Number((precioUnitarioBob * factorIncremento).toFixed(2));

                    const nuevoLote = manager.create(Lote, {
                        numeroLote: det.numeroLote || `L-${nota.numero}-${det.id}`,
                        producto: det.producto,
                        sucursal: targetSucursal || inv?.sucursal || undefined,
                        cantidadInicial: det.cantidad,
                        cantidadActual: det.cantidad,
                        costoUnitario: costoUnitarioBob,
                        fechaIngreso: nota.fecha ? new Date(nota.fecha) : new Date(),
                        fechaVencimiento: det.fechaVencimiento,
                        notaIngreso: nota
                    });
                    await manager.save(nuevoLote);

                    let finalInv = inv;

                    if (inv) {
                        inv.stockActual = Number(inv.stockActual) + Number(det.cantidad);
                        if (det.precioUnitario) {
                            inv.precioCompra = costoUnitarioBob;
                        }
                        finalInv = await manager.save(inv);
                    } else if (targetSucursal) {
                        const nuevoInv = manager.create(Inventario, {
                            producto: det.producto,
                            sucursal: targetSucursal,
                            stockActual: Number(det.cantidad),
                            stockMinimo: 0,
                            stockMaximo: 0,
                            precioCompra: costoUnitarioBob,
                            precioVenta: Number(det.producto?.precioVenta) || 0
                        });
                        finalInv = await manager.save(nuevoInv);
                    }

                    // Registrar en Kardex / Movimientos
                    if (finalInv) {
                        const provPersona = nota.proveedor?.persona;
                        const provName = nota.proveedor?.empresa || (provPersona ? `${provPersona.nombres || ''} ${provPersona.apellidos || ''}`.trim() : '');
                        const motivo = `Compra [${nota.numero}]${provName ? ' - ' + provName : ''}`;
                        const mov = manager.create(MovimientoInventario, {
                            inventario: finalInv,
                            tipo: 'COMPRA',
                            cantidad: Number(det.cantidad),
                            motivo: motivo.trim(),
                            numeroDocumento: nota.numero,
                            observaciones: nota.observaciones || '',
                            costoUnitario: costoUnitarioBob,
                            usuario: nota.usuario || undefined,
                        });
                        await manager.save(mov);
                    }

                    if (det.precioUnitario && det.producto?.id) {
                        await manager.update(Producto, det.producto.id, {
                            precioCompra: costoUnitarioBob,
                            fechaUltimaCompra: nota.fecha || new Date()
                        });
                    }
                } else if (nota.tipo === TipoNota.VENTA) {
                    if (inv && Number(inv.stockActual) < Number(det.cantidad)) {
                        throw new BadRequestException(`Stock insuficiente para ${det.producto.nombre} en la sucursal seleccionada`);
                    }
                    
                    const lotesWhere: any = { producto: { id: det.producto.id } };
                    if (targetSucursal) {
                        lotesWhere.sucursal = { id: targetSucursal.id };
                    }

                    const lotes = await manager.find(Lote, {
                        where: lotesWhere,
                        order: { 
                            fechaIngreso: 'ASC',
                            id: 'ASC'
                        }
                    });
                    
                    let cantidadPorDescontar = Number(det.cantidad);
                    let costoAcumuladoPeps = 0;
                    let cantidadConsumidaPeps = 0;
                    for (const lote of lotes) {
                        if (cantidadPorDescontar <= 0) break;
                        const cantDisponible = Number(lote.cantidadActual);
                        if (cantDisponible > 0) {
                            const cantidadADescontar = Math.min(cantDisponible, cantidadPorDescontar);
                            lote.cantidadActual = cantDisponible - cantidadADescontar;
                            await manager.save(lote);
                            
                            const movLote = manager.create(MovimientoLote, {
                                lote: lote,
                                detalleNota: det,
                                cantidad: cantidadADescontar
                            });
                            await manager.save(movLote);
                            
                            costoAcumuladoPeps += cantidadADescontar * (Number(lote.costoUnitario) || 0);
                            cantidadConsumidaPeps += cantidadADescontar;
                            cantidadPorDescontar -= cantidadADescontar;
                        }
                    }
                    
                    if (cantidadPorDescontar > 0) {
                        // Si hay stock en inventario pero faltaban lotes registrados, auto-crear lote para respaldar la venta
                        const costoRef = Number(inv?.precioCompra) || Number(det.producto?.precioCompra) || 0;
                        const autoLote = manager.create(Lote, {
                            numeroLote: `L-STOCK-${det.producto.codigo || det.producto.id}`,
                            producto: det.producto,
                            sucursal: targetSucursal || inv?.sucursal || undefined,
                            cantidadInicial: cantidadPorDescontar,
                            cantidadActual: 0,
                            costoUnitario: costoRef,
                            fechaIngreso: new Date()
                        });
                        const savedAutoLote = await manager.save(autoLote);

                        const movLote = manager.create(MovimientoLote, {
                            lote: savedAutoLote,
                            detalleNota: det,
                            cantidad: cantidadPorDescontar
                        });
                        await manager.save(movLote);
                        costoAcumuladoPeps += cantidadPorDescontar * costoRef;
                        cantidadConsumidaPeps += cantidadPorDescontar;
                        cantidadPorDescontar = 0;
                    }

                    const costoUnitarioPeps = cantidadConsumidaPeps > 0
                        ? Number((costoAcumuladoPeps / cantidadConsumidaPeps).toFixed(2))
                        : (Number(inv?.precioCompra) || Number(det.producto?.precioCompra) || 0);

                    if (inv) {
                        inv.stockActual = Number(inv.stockActual) - Number(det.cantidad);
                        await manager.save(inv);

                        // Registrar en Kardex / Movimientos con el costo real PEPS/FIFO de los lotes consumidos
                        const cliPersona = nota.cliente?.persona;
                        const cliName = cliPersona ? `${cliPersona.nombres || ''} ${cliPersona.apellidos || ''}`.trim() : '';
                        const motivo = `Venta [${nota.numero}]${cliName ? ' - ' + cliName : ''}`;
                        const mov = manager.create(MovimientoInventario, {
                            inventario: inv,
                            tipo: 'VENTA',
                            cantidad: -Number(det.cantidad),
                            motivo: motivo.trim(),
                            numeroDocumento: nota.numero,
                            observaciones: nota.observaciones || '',
                            costoUnitario: costoUnitarioPeps,
                            usuario: nota.usuario || undefined,
                            creadoEn: nota.fecha ? new Date(nota.fecha + 'T12:00:00') : new Date(),
                        });
                        await manager.save(mov);
                    }
                } else if (nota.tipo === TipoNota.DEVOLUCION) {
                    const isSalidaReposicion = det.tipoMovimiento === 'SALIDA_REPOSICION';
                    
                    if (isSalidaReposicion) {
                        // EGRESO: Producto entregado de reposición / cambio al cliente
                        if (!inv || Number(inv.stockActual) < Number(det.cantidad)) {
                            throw new BadRequestException(`No hay suficiente stock en inventario para el producto de reposición ${det.producto.nombre}. Stock actual: ${inv ? inv.stockActual : 0}`);
                        }

                        // Consumir lotes en orden PEPS/FIFO estricto
                        const lotes = await manager.find(Lote, {
                            where: {
                                producto: { id: det.producto.id },
                                sucursal: { id: targetSucursal?.id }
                            },
                            order: {
                                fechaIngreso: 'ASC',
                                id: 'ASC'
                            }
                        });

                        let cantidadPorDescontar = Number(det.cantidad);
                        for (const lote of lotes) {
                            if (cantidadPorDescontar <= 0) break;
                            const cantDisponible = Number(lote.cantidadActual);
                            if (cantDisponible > 0) {
                                const cantidadADescontar = Math.min(cantDisponible, cantidadPorDescontar);
                                lote.cantidadActual = cantDisponible - cantidadADescontar;
                                await manager.save(lote);

                                const movLote = manager.create(MovimientoLote, {
                                    lote: lote,
                                    detalleNota: det,
                                    cantidad: cantidadADescontar
                                });
                                await manager.save(movLote);

                                cantidadPorDescontar -= cantidadADescontar;
                            }
                        }

                        if (cantidadPorDescontar > 0) {
                            const costoRef = Number(inv?.precioCompra) || Number(det.producto?.precioCompra) || 0;
                            const autoLote = manager.create(Lote, {
                                numeroLote: `L-STOCK-${det.producto.codigo || det.producto.id}`,
                                producto: det.producto,
                                sucursal: targetSucursal || inv?.sucursal || undefined,
                                cantidadInicial: cantidadPorDescontar,
                                cantidadActual: 0,
                                costoUnitario: costoRef,
                                fechaIngreso: new Date()
                            });
                            const savedAutoLote = await manager.save(autoLote);

                            const movLote = manager.create(MovimientoLote, {
                                lote: savedAutoLote,
                                detalleNota: det,
                                cantidad: cantidadPorDescontar
                            });
                            await manager.save(movLote);
                            cantidadPorDescontar = 0;
                        }

                        inv.stockActual = Number(inv.stockActual) - Number(det.cantidad);
                        await manager.save(inv);

                        // Registrar en Kardex salida por reposición
                        const mov = manager.create(MovimientoInventario, {
                            inventario: inv,
                            tipo: 'SALIDA_REPOSICION',
                            cantidad: -Number(det.cantidad),
                            motivo: `Reposición / Cambio por Devolución [${nota.numero}]`.trim(),
                            numeroDocumento: nota.numero,
                            observaciones: nota.observaciones || '',
                            costoUnitario: Number(inv.precioCompra) || Number(det.producto?.precioCompra) || 0,
                            usuario: nota.usuario || undefined,
                        });
                        await manager.save(mov);
                    } else {
                        // INGRESO: Producto devuelto por el cliente
                        let finalInv = inv;
                        const destino = det.destinoProducto || 'REINGRESO_STOCK';

                        if (destino === 'REINGRESO_STOCK') {
                            if (inv) {
                                inv.stockActual = Number(inv.stockActual) + Number(det.cantidad);
                                finalInv = await manager.save(inv);
                            } else if (targetSucursal) {
                                const nuevoInv = manager.create(Inventario, {
                                    producto: det.producto,
                                    sucursal: targetSucursal,
                                    stockActual: Number(det.cantidad),
                                    stockMinimo: 0,
                                    stockMaximo: 0,
                                    precioCompra: Number(det.precioUnitario) || 0,
                                    precioVenta: Number(det.producto?.precioVenta) || 0
                                });
                                finalInv = await manager.save(nuevoInv);
                            }

                            const returnLote = manager.create(Lote, {
                                numeroLote: det.numeroLote || `DEV-${nota.numero}-${det.id}`,
                                producto: det.producto,
                                sucursal: targetSucursal || inv?.sucursal || undefined,
                                cantidadInicial: det.cantidad,
                                cantidadActual: det.cantidad,
                                costoUnitario: det.precioUnitario,
                                fechaIngreso: new Date(),
                                fechaVencimiento: det.fechaVencimiento,
                                notaIngreso: nota
                            });
                            await manager.save(returnLote);

                            if (finalInv) {
                                const mov = manager.create(MovimientoInventario, {
                                    inventario: finalInv,
                                    tipo: 'DEVOLUCION',
                                    cantidad: Number(det.cantidad),
                                    motivo: `Devolución de Cliente [${nota.numero}] - Reingreso a Stock`.trim(),
                                    numeroDocumento: nota.numero,
                                    observaciones: det.motivoDefecto ? `Defecto: ${det.motivoDefecto}. ${nota.observaciones || ''}`.trim() : (nota.observaciones || ''),
                                    costoUnitario: Number(det.precioUnitario) || Number(det.producto?.precioCompra) || 0,
                                    usuario: nota.usuario || undefined,
                                });
                                await manager.save(mov);
                            }
                        } else if (destino === 'DESCARTE_MERMA') {
                            // Descarte / Merma: trazabilidad en Kardex sin sumar a inventario vendible
                            if (!finalInv && targetSucursal) {
                                finalInv = await manager.findOne(Inventario, {
                                    where: { producto: { id: det.producto.id }, sucursal: { id: targetSucursal.id } }
                                });
                            }
                            if (finalInv) {
                                const mov = manager.create(MovimientoInventario, {
                                    inventario: finalInv,
                                    tipo: 'MERMA_DESCARTE',
                                    cantidad: Number(det.cantidad),
                                    motivo: `Devolución [${nota.numero}] - Descarte/Merma (Defecto: ${det.motivoDefecto || 'Dañado'})`.trim(),
                                    numeroDocumento: nota.numero,
                                    observaciones: `Producto devuelto no apto para venta. ${nota.observaciones || ''}`.trim(),
                                    costoUnitario: Number(det.precioUnitario) || Number(det.producto?.precioCompra) || 0,
                                    usuario: nota.usuario || undefined,
                                });
                                await manager.save(mov);
                            }
                        } else if (destino === 'RECLAMO_PROVEEDOR') {
                            // Reclamo a Proveedor: trazabilidad en Kardex sin sumar a inventario vendible
                            if (!finalInv && targetSucursal) {
                                finalInv = await manager.findOne(Inventario, {
                                    where: { producto: { id: det.producto.id }, sucursal: { id: targetSucursal.id } }
                                });
                            }
                            if (finalInv) {
                                const mov = manager.create(MovimientoInventario, {
                                    inventario: finalInv,
                                    tipo: 'RECLAMO_PROVEEDOR',
                                    cantidad: Number(det.cantidad),
                                    motivo: `Devolución [${nota.numero}] - Custodia para Reclamo a Proveedor (Defecto: ${det.motivoDefecto || 'Dañado'})`.trim(),
                                    numeroDocumento: nota.numero,
                                    observaciones: `Producto devuelto en custodia para garantía con proveedor. ${nota.observaciones || ''}`.trim(),
                                    costoUnitario: Number(det.precioUnitario) || Number(det.producto?.precioCompra) || 0,
                                    usuario: nota.usuario || undefined,
                                });
                                await manager.save(mov);
                            }
                        }
                    }
                }
            }

            nota.estado = EstadoNota.CONFIRMADA;
            return manager.save(nota);
        });
    }

    async anular(id: number) {
        return this.dataSource.transaction(async (manager) => {
            const nota = await manager.findOne(Nota, { 
                where: { id },
                relations: ['detalles', 'detalles.producto', 'sucursal', 'cliente', 'proveedor', 'usuario']
            });
            if (!nota) throw new NotFoundException(`Nota ${id} no encontrada`);
            if (nota.estado === EstadoNota.ANULADA) throw new BadRequestException('La nota ya está anulada');
            if (nota.estado === EstadoNota.CONVERTIDA) {
                throw new BadRequestException('No se puede anular una proforma que ya fue convertida a venta');
            }

            // Validar que no tenga pagos/cobros activos vinculados
            if (nota.tipo === TipoNota.VENTA) {
                const cobroActivo = await manager.findOne(PagoCobranza, {
                    where: { nota: { id: nota.id }, activo: true }
                });
                if (cobroActivo) {
                    throw new BadRequestException(
                        `No se puede anular la venta "${nota.numero}" porque tiene cobros/pagos registrados en el módulo de Cobranzas. Debe anular primero dichos cobros antes de anular la venta.`
                    );
                }
            } else if (nota.tipo === TipoNota.COMPRA) {
                const pagoActivo = await manager.findOne(PagoProveedor, {
                    where: { nota: { id: nota.id }, activo: true }
                });
                if (pagoActivo) {
                    throw new BadRequestException(
                        `No se puede anular la compra "${nota.numero}" porque tiene pagos registrados en el módulo de Pagos a Proveedores. Debe anular primero dichos pagos antes de anular la compra.`
                    );
                }
            }

            // Si la nota ya estaba confirmada, revertir stock y lotes
            if (nota.estado === EstadoNota.CONFIRMADA) {
                let targetSucursal: Sucursal | null = nota.sucursal || null;
                if (!targetSucursal) {
                    targetSucursal = await manager.findOne(Sucursal, { where: { activo: true } });
                }

                if (nota.tipo === TipoNota.COMPRA) {
                    // Buscar los lotes creados por esta compra
                    const lotes = await manager.find(Lote, {
                        where: { notaIngreso: { id: nota.id } },
                        relations: ['producto', 'sucursal']
                    });

                    // Validar si algún lote ya fue utilizado/vendido
                    for (const lote of lotes) {
                        const cantUsada = Number(lote.cantidadInicial) - Number(lote.cantidadActual);
                        if (cantUsada > 0) {
                            const errMsg = await this.buildLoteUsageErrorMessage(manager, lote, cantUsada, 'anular', targetSucursal?.id);
                            throw new BadRequestException(errMsg);
                        }
                    }

                    // Revertir inventario y eliminar los lotes
                    for (const lote of lotes) {
                        const sucId = lote.sucursal?.id || targetSucursal?.id;
                        if (sucId) {
                            const inv = await manager.findOne(Inventario, {
                                where: { producto: { id: lote.producto.id }, sucursal: { id: sucId } }
                            });
                            if (inv) {
                                inv.stockActual = Math.max(0, Number(inv.stockActual) - Number(lote.cantidadActual));
                                await manager.save(inv);

                                // Registrar anulación en Kardex
                                const mov = manager.create(MovimientoInventario, {
                                    inventario: inv,
                                    tipo: 'ANULACION_COMPRA',
                                    cantidad: -Number(lote.cantidadActual),
                                    motivo: `Anulación Compra [${nota.numero}]`,
                                    numeroDocumento: nota.numero,
                                    observaciones: `Anulación de compra. ${nota.observaciones || ''}`.trim(),
                                    costoUnitario: Number(lote.costoUnitario) || Number(lote.producto?.precioCompra) || 0,
                                    usuario: nota.usuario || undefined,
                                });
                                await manager.save(mov);
                            }
                        }
                        await manager.remove(Lote, lote);
                    }
                } else if (nota.tipo === TipoNota.VENTA) {
                    // Para ventas confirmadas, restaurar el stock a los lotes e inventario
                    for (const det of nota.detalles) {
                        const sucId = targetSucursal?.id;
                        if (sucId) {
                            const inv = await manager.findOne(Inventario, {
                                where: { producto: { id: det.producto.id }, sucursal: { id: sucId } }
                            });
                            if (inv) {
                                inv.stockActual = Number(inv.stockActual) + Number(det.cantidad);
                                await manager.save(inv);

                                // Registrar anulación en Kardex
                                const mov = manager.create(MovimientoInventario, {
                                    inventario: inv,
                                    tipo: 'ANULACION_VENTA',
                                    cantidad: Number(det.cantidad),
                                    motivo: `Anulación Venta [${nota.numero}]`,
                                    numeroDocumento: nota.numero,
                                    observaciones: `Anulación de venta. ${nota.observaciones || ''}`.trim(),
                                    costoUnitario: Number(inv.precioCompra) || Number(det.producto?.precioCompra) || 0,
                                    usuario: nota.usuario || undefined,
                                });
                                await manager.save(mov);
                            }
                        }

                        // Restaurar los movimientos de lotes
                        const movimientos = await manager.find(MovimientoLote, {
                            where: { detalleNota: { id: det.id } },
                            relations: ['lote']
                        });

                        let cantRestauradaLotes = 0;
                        for (const mov of movimientos) {
                            if (mov.lote) {
                                mov.lote.cantidadActual = Number(mov.lote.cantidadActual) + Number(mov.cantidad);
                                await manager.save(mov.lote);
                                cantRestauradaLotes += Number(mov.cantidad);
                            }
                            await manager.remove(MovimientoLote, mov);
                        }

                        // Si no había movimientos_lote registrados o faltó restaurar unidades al lote original:
                        const faltanteLote = Number(det.cantidad) - cantRestauradaLotes;
                        if (faltanteLote > 0 && sucId && det.producto?.id) {
                            let loteDest: Lote | null = null;
                            if (det.numeroLote) {
                                loteDest = await manager.findOne(Lote, {
                                    where: { producto: { id: det.producto.id }, sucursal: { id: sucId }, numeroLote: det.numeroLote }
                                });
                            }
                            if (!loteDest) {
                                loteDest = await manager.findOne(Lote, {
                                    where: { producto: { id: det.producto.id }, sucursal: { id: sucId } },
                                    order: { fechaIngreso: 'DESC' }
                                });
                            }
                            if (loteDest) {
                                loteDest.cantidadActual = Number(loteDest.cantidadActual) + faltanteLote;
                                await manager.save(loteDest);
                            }
                        }
                    }
                } else if (nota.tipo === TipoNota.DEVOLUCION) {
                    for (const det of nota.detalles) {
                        const sucId = targetSucursal?.id;
                        if (!sucId) continue;
                        const inv = await manager.findOne(Inventario, {
                            where: { producto: { id: det.producto.id }, sucursal: { id: sucId } }
                        });

                        if (det.tipoMovimiento === 'SALIDA_REPOSICION') {
                            // Revertir salida de reposición sumando al stock
                            if (inv) {
                                inv.stockActual = Number(inv.stockActual) + Number(det.cantidad);
                                await manager.save(inv);
                            }
                            // Restaurar lotes
                            const movimientos = await manager.find(MovimientoLote, {
                                where: { detalleNota: { id: det.id } },
                                relations: ['lote']
                            });
                            for (const mov of movimientos) {
                                if (mov.lote) {
                                    mov.lote.cantidadActual = Number(mov.lote.cantidadActual) + Number(mov.cantidad);
                                    await manager.save(mov.lote);
                                }
                                await manager.remove(MovimientoLote, mov);
                            }
                        } else {
                            // Revertir entrada por devolución si reingresó a stock
                            if (!det.destinoProducto || det.destinoProducto === 'REINGRESO_STOCK') {
                                if (inv) {
                                    inv.stockActual = Math.max(0, Number(inv.stockActual) - Number(det.cantidad));
                                    await manager.save(inv);
                                }
                            }
                        }
                    }
                    const returnLotes = await manager.find(Lote, {
                        where: { notaIngreso: { id: nota.id } }
                    });
                    for (const rLote of returnLotes) {
                        await manager.remove(Lote, rLote);
                    }
                }
            }

            nota.estado = EstadoNota.ANULADA;
            return manager.save(nota);
        });
    }

    async convertirVenta(id: number) {
        return this.dataSource.transaction(async (manager) => {
            const proforma = await manager.findOne(Nota, { 
                where: { id },
                relations: ['detalles', 'detalles.producto', 'sucursal', 'cliente', 'cliente.persona', 'vendedor', 'usuario']
            });
            if (!proforma) throw new NotFoundException(`Nota ${id} no encontrada`);
            if (proforma.tipo !== TipoNota.PROFORMA) throw new BadRequestException('Solo se pueden convertir proformas');
            if (proforma.estado === EstadoNota.CONVERTIDA || proforma.estado === EstadoNota.ANULADA) {
                throw new BadRequestException('Esta proforma ya fue convertida o está anulada');
            }
            
            // Determinar la sucursal de la proforma
            let targetSucursal: Sucursal | null = proforma.sucursal || null;
            if (!targetSucursal) {
                targetSucursal = await manager.findOne(Sucursal, { where: { activo: true } });
            }

            // Validar stock antes de crear la venta
            for (const det of proforma.detalles || []) {
                let inv: Inventario | null = null;
                if (targetSucursal && det.producto?.id) {
                    inv = await manager.findOne(Inventario, { 
                        where: { 
                            producto: { id: det.producto.id }, 
                            sucursal: { id: targetSucursal.id } 
                        } 
                    });
                } else if (det.producto?.id) {
                    inv = await manager.findOne(Inventario, { where: { producto: { id: det.producto.id } } });
                }

                if (!inv || Number(inv.stockActual) < Number(det.cantidad)) {
                    throw new BadRequestException(
                        `Stock insuficiente para "${det.producto?.nombre || 'el producto'}" en la sucursal seleccionada. Stock disponible: ${inv ? inv.stockActual : 0}, requerido: ${det.cantidad}`
                    );
                }
            }

            // Generar nuevo número de venta correlativo y seguro por sucursal
            const targetSucursalInput = proforma.sucursal?.id || proforma.sucursal;
            const numeroVenta = await this.generarSiguienteNumero(manager, TipoNota.VENTA, targetSucursalInput);
            
            // Crear nueva Nota de tipo VENTA con la fecha actual y estado CONFIRMADA
            const nuevaVenta = manager.create(Nota, {
                numero: numeroVenta,
                tipo: TipoNota.VENTA,
                estado: EstadoNota.CONFIRMADA,
                fecha: new Date(),
                cliente: proforma.cliente || undefined,
                sucursal: proforma.sucursal || undefined,
                vendedor: proforma.vendedor || undefined,
                usuario: proforma.usuario || undefined,
                moneda: proforma.moneda || Moneda.BOB,
                tipoCambio: proforma.tipoCambio || 1,
                conFactura: proforma.conFactura || false,
                numeroFactura: proforma.numeroFactura || undefined,
                tipoPago: proforma.tipoPago || 'CONTADO',
                diasCredito: proforma.diasCredito || 0,
                fechaVencimiento: proforma.fechaVencimiento || undefined,
                subtotal: proforma.subtotal,
                descuento: proforma.descuento,
                descuentoFijo: proforma.descuentoFijo || 0,
                descuentoFijoPorcentaje: proforma.descuentoFijoPorcentaje || 0,
                aplicaDescuentoFijo: proforma.aplicaDescuentoFijo || false,
                descuentoPorcentaje: proforma.descuentoPorcentaje,
                descuentoPromocion: proforma.descuentoPromocion,
                descuentoPromocionPorcentaje: proforma.descuentoPromocionPorcentaje,
                impuesto: proforma.impuesto,
                total: proforma.total,
                saldo: proforma.saldo !== undefined ? proforma.saldo : proforma.total,
                observaciones: proforma.observaciones || undefined,
                detalles: (proforma.detalles || []).map(d => manager.create(DetalleNota, {
                    producto: d.producto,
                    cantidad: d.cantidad,
                    precioUnitario: d.precioUnitario,
                    descuentoPorcentaje: d.descuentoPorcentaje || 0,
                    descuentoMonto: d.descuentoMonto || 0,
                    aplicaDescuentoFijo: d.aplicaDescuentoFijo || false,
                    subtotal: d.subtotal,
                    numeroLote: d.numeroLote || undefined,
                    fechaVencimiento: d.fechaVencimiento || undefined,
                }))
            });

            const savedVenta = await manager.save(nuevaVenta);

            // Descontar inventario y lotes para cada detalle de la venta confirmada
            for (const det of savedVenta.detalles || []) {
                let inv: Inventario | null = null;
                if (targetSucursal && det.producto?.id) {
                    inv = await manager.findOne(Inventario, { 
                        where: { 
                            producto: { id: det.producto.id }, 
                            sucursal: { id: targetSucursal.id } 
                        } 
                    });
                } else if (det.producto?.id) {
                    inv = await manager.findOne(Inventario, { where: { producto: { id: det.producto.id } } });
                }

                if (inv && Number(inv.stockActual) < Number(det.cantidad)) {
                    throw new BadRequestException(`Stock insuficiente para ${det.producto?.nombre} en la sucursal seleccionada`);
                }

                const lotesWhere: any = { producto: { id: det.producto.id } };
                if (targetSucursal) {
                    lotesWhere.sucursal = { id: targetSucursal.id };
                }

                const lotes = await manager.find(Lote, {
                    where: lotesWhere,
                    order: { 
                        fechaIngreso: 'ASC',
                        id: 'ASC'
                    }
                });
                
                let cantidadPorDescontar = Number(det.cantidad);
                let costoAcumuladoPeps = 0;
                let cantidadConsumidaPeps = 0;
                for (const lote of lotes) {
                    if (cantidadPorDescontar <= 0) break;
                    const cantDisponible = Number(lote.cantidadActual);
                    if (cantDisponible > 0) {
                        const cantidadADescontar = Math.min(cantDisponible, cantidadPorDescontar);
                        lote.cantidadActual = cantDisponible - cantidadADescontar;
                        await manager.save(lote);
                        
                        const movLote = manager.create(MovimientoLote, {
                            lote: lote,
                            detalleNota: det,
                            cantidad: cantidadADescontar
                        });
                        await manager.save(movLote);
                        
                        costoAcumuladoPeps += cantidadADescontar * (Number(lote.costoUnitario) || 0);
                        cantidadConsumidaPeps += cantidadADescontar;
                        cantidadPorDescontar -= cantidadADescontar;
                    }
                }
                
                if (cantidadPorDescontar > 0) {
                    // Si hay stock en inventario pero faltaban lotes registrados, auto-crear lote para respaldar la venta
                    const costoRef = Number(inv?.precioCompra) || Number(det.producto?.precioCompra) || 0;
                    const autoLote = manager.create(Lote, {
                        numeroLote: `L-STOCK-${det.producto.codigo || det.producto.id}`,
                        producto: det.producto,
                        sucursal: targetSucursal || inv?.sucursal || undefined,
                        cantidadInicial: cantidadPorDescontar,
                        cantidadActual: 0,
                        costoUnitario: costoRef,
                        fechaIngreso: new Date()
                    });
                    const savedAutoLote = await manager.save(autoLote);

                    const movLote = manager.create(MovimientoLote, {
                        lote: savedAutoLote,
                        detalleNota: det,
                        cantidad: cantidadPorDescontar
                    });
                    await manager.save(movLote);
                    costoAcumuladoPeps += cantidadPorDescontar * costoRef;
                    cantidadConsumidaPeps += cantidadPorDescontar;
                    cantidadPorDescontar = 0;
                }

                const costoUnitarioPeps = cantidadConsumidaPeps > 0
                    ? Number((costoAcumuladoPeps / cantidadConsumidaPeps).toFixed(2))
                    : (Number(inv?.precioCompra) || Number(det.producto?.precioCompra) || 0);

                if (inv) {
                    inv.stockActual = Number(inv.stockActual) - Number(det.cantidad);
                    await manager.save(inv);

                    // Registrar en Kardex / Movimientos con el costo real PEPS/FIFO de los lotes consumidos
                    const cliPersona = proforma.cliente?.persona;
                    const cliName = cliPersona ? `${cliPersona.nombres || ''} ${cliPersona.apellidos || ''}`.trim() : '';
                    const motivo = `Venta [${savedVenta.numero}]${cliName ? ' - ' + cliName : ''}`;
                    const mov = manager.create(MovimientoInventario, {
                        inventario: inv,
                        tipo: 'VENTA',
                        cantidad: -Number(det.cantidad),
                        motivo: motivo.trim(),
                        numeroDocumento: savedVenta.numero,
                        observaciones: savedVenta.observaciones || '',
                        costoUnitario: costoUnitarioPeps,
                        usuario: savedVenta.usuario || undefined,
                    });
                    await manager.save(mov);
                }
            }

            // Actualizar la proforma original a estado CONVERTIDA
            proforma.estado = EstadoNota.CONVERTIDA;
            proforma.observaciones = proforma.observaciones 
                ? `${proforma.observaciones} -> Convertida a Venta [${numeroVenta}]` 
                : `Convertida a Venta [${numeroVenta}]`;
            await manager.save(proforma);

            return savedVenta;
        });
    }

    async getUtilidadesData() {
        const [
            cobranzas,
            pagosProveedores,
            egresos,
            costosImportacion,
            traspasos
        ] = await Promise.all([
            this.dataSource.getRepository(PagoCobranza)
                .createQueryBuilder('pago')
                .leftJoin('pago.nota', 'nota')
                .leftJoin('nota.sucursal', 'notaSucursal')
                .leftJoin('notaSucursal.ciudad', 'notaSucursalCiudad')
                .leftJoin('nota.vendedor', 'vendedor')
                .leftJoin('nota.usuario', 'usuario')
                .leftJoin('usuario.persona', 'usuarioPersona')
                .leftJoin('pago.cliente', 'cliente')
                .leftJoin('cliente.persona', 'clientePersona')
                .leftJoin('cliente.sucursal', 'clienteSucursal')
                .leftJoin('clienteSucursal.ciudad', 'clienteSucursalCiudad')
                .select([
                    'pago.id',
                    'pago.monto',
                    'pago.moneda',
                    'pago.fecha',
                    'pago.metodoPago',
                    'pago.referencia',
                    'pago.observaciones',
                    'pago.comprobanteUrl',
                    'pago.activo',
                    'nota.id',
                    'nota.numero',
                    'nota.observaciones',
                    'notaSucursal.id',
                    'notaSucursal.nombre',
                    'notaSucursalCiudad.id',
                    'vendedor.id',
                    'vendedor.nombres',
                    'vendedor.apellidos',
                    'usuario.id',
                    'usuarioPersona.nombres',
                    'usuarioPersona.apellidos',
                    'cliente.id',
                    'clientePersona.nombres',
                    'clientePersona.apellidos',
                    'clienteSucursal.id',
                    'clienteSucursal.nombre',
                    'clienteSucursalCiudad.id',
                ])
                .where('pago.activo = :activo', { activo: true })
                .orderBy('pago.fecha', 'ASC')
                .addOrderBy('pago.id', 'ASC')
                .getMany(),

            this.dataSource.getRepository(PagoProveedor)
                .createQueryBuilder('pago')
                .leftJoin('pago.nota', 'nota')
                .leftJoin('nota.sucursal', 'notaSucursal')
                .leftJoin('notaSucursal.ciudad', 'notaSucursalCiudad')
                .leftJoin('nota.sucursalPago', 'notaSucursalPago')
                .leftJoin('notaSucursalPago.ciudad', 'notaSucursalPagoCiudad')
                .leftJoin('pago.proveedor', 'proveedor')
                .leftJoin('proveedor.persona', 'proveedorPersona')
                .select([
                    'pago.id',
                    'pago.monto',
                    'pago.moneda',
                    'pago.fecha',
                    'pago.metodoPago',
                    'pago.referencia',
                    'pago.observaciones',
                    'pago.comprobanteUrl',
                    'pago.activo',
                    'nota.id',
                    'nota.numero',
                    'notaSucursal.id',
                    'notaSucursal.nombre',
                    'notaSucursalCiudad.id',
                    'notaSucursalPago.id',
                    'notaSucursalPago.nombre',
                    'notaSucursalPagoCiudad.id',
                    'proveedor.id',
                    'proveedor.empresa',
                    'proveedorPersona.nombres',
                    'proveedorPersona.apellidos',
                ])
                .where('pago.activo = :activo', { activo: true })
                .orderBy('pago.fecha', 'ASC')
                .addOrderBy('pago.id', 'ASC')
                .getMany(),

            this.dataSource.getRepository(Egreso)
                .createQueryBuilder('egreso')
                .leftJoin('egreso.sucursal', 'sucursal')
                .leftJoin('sucursal.ciudad', 'ciudad')
                .select([
                    'egreso.id',
                    'egreso.codigo',
                    'egreso.detalle',
                    'egreso.monto',
                    'egreso.moneda',
                    'egreso.formaPago',
                    'egreso.nroComprobante',
                    'egreso.comprobanteUrl',
                    'egreso.fecha',
                    'egreso.activo',
                    'sucursal.id',
                    'sucursal.nombre',
                    'ciudad.id',
                ])
                .where('egreso.activo = :activo', { activo: true })
                .orderBy('egreso.fecha', 'ASC')
                .addOrderBy('egreso.id', 'ASC')
                .getMany(),

            this.dataSource.getRepository(CostoImportacion)
                .createQueryBuilder('costo')
                .leftJoin('costo.nota', 'nota')
                .leftJoin('nota.sucursal', 'notaSucursal')
                .leftJoin('notaSucursal.ciudad', 'notaSucursalCiudad')
                .leftJoin('nota.proveedor', 'proveedor')
                .leftJoin('proveedor.persona', 'proveedorPersona')
                .leftJoin('costo.sucursal', 'sucursal')
                .leftJoin('sucursal.ciudad', 'sucursalCiudad')
                .select([
                    'costo.id',
                    'costo.notaId',
                    'costo.fecha',
                    'costo.tipoCambio',
                    'costo.totalGastosBob',
                    'costo.gastos',
                    'costo.monedaGastos',
                    'costo.metodoPago',
                    'costo.referencia',
                    'costo.comprobanteUrl',
                    'costo.sucursalId',
                    'sucursal.id',
                    'sucursal.nombre',
                    'sucursalCiudad.id',
                    'nota.id',
                    'nota.numero',
                    'nota.fecha',
                    'notaSucursal.id',
                    'notaSucursal.nombre',
                    'notaSucursalCiudad.id',
                    'proveedor.id',
                    'proveedor.empresa',
                    'proveedorPersona.nombres',
                    'proveedorPersona.apellidos',
                ])
                .orderBy('costo.fecha', 'ASC')
                .addOrderBy('costo.id', 'ASC')
                .getMany(),

            this.dataSource.getRepository(Traspaso)
                .createQueryBuilder('traspaso')
                .leftJoin('traspaso.sucursalOrigen', 'sucursalOrigen')
                .leftJoin('sucursalOrigen.ciudad', 'origenCiudad')
                .leftJoin('traspaso.sucursalDestino', 'sucursalDestino')
                .leftJoin('sucursalDestino.ciudad', 'destinoCiudad')
                .leftJoin('traspaso.sucursalGasto', 'sucursalGasto')
                .leftJoin('sucursalGasto.ciudad', 'gastoCiudad')
                .select([
                    'traspaso.id',
                    'traspaso.codigo',
                    'traspaso.fecha',
                    'traspaso.costoTransporte',
                    'traspaso.sucursalCargoCosto',
                    'traspaso.motivo',
                    'traspaso.observaciones',
                    'traspaso.estado',
                    'sucursalOrigen.id',
                    'sucursalOrigen.nombre',
                    'origenCiudad.id',
                    'sucursalDestino.id',
                    'sucursalDestino.nombre',
                    'destinoCiudad.id',
                    'sucursalGasto.id',
                    'sucursalGasto.nombre',
                    'gastoCiudad.id',
                ])
                .where('traspaso.estado != :estado', { estado: 'ANULADO' })
                .andWhere('traspaso.costoTransporte > 0')
                .orderBy('traspaso.fecha', 'ASC')
                .addOrderBy('traspaso.id', 'ASC')
                .getMany()
        ]);

        return {
            cobranzas,
            pagosProveedores,
            egresos,
            costosImportacion,
            traspasos,
        };
    }

    async getAllCostosImportacion() {
        return this.costoImportacionRepo.find({
            relations: ['nota', 'nota.proveedor', 'sucursal', 'usuario'],
            order: { fecha: 'DESC' },
        });
    }

    async getCostoImportacion(notaId: number) {
        return this.costoImportacionRepo.findOne({
            where: { notaId },
            relations: ['sucursal', 'usuario'],
        });
    }

    async guardarCostoImportacion(notaId: number, data: any, usuarioId?: number) {
        return this.dataSource.transaction(async (manager) => {
            const nota = await manager.findOne(Nota, {
                where: { id: notaId },
                relations: ['detalles', 'detalles.producto', 'sucursal'],
            });
            if (!nota) throw new NotFoundException(`Nota ${notaId} no encontrada`);
            if (nota.tipo !== TipoNota.COMPRA) throw new BadRequestException('Solo las compras admiten costo de importación');
            if (nota.estado !== EstadoNota.CONFIRMADA) throw new BadRequestException('Solo se puede registrar costo de importación en compras confirmadas');

            const tipoCambio = Number(data.tipoCambio) || Number(nota.tipoCambio) || 6.96;
            const costoFobUsd = Number(data.costoFobUsd) || 0;
            const costoFobBob = Number(data.costoFobBob) || 0;
            const totalGastosBob = Number(data.totalGastosBob) || 0;
            const costoTotalBob = Number(data.costoTotalBob) || (costoFobBob + totalGastosBob);
            const porcentajeGastos = Number(data.porcentajeGastos) || (costoFobBob > 0 ? (totalGastosBob * 100) / costoFobBob : 0);
            const sucursalId = (data.sucursalId ? Number(data.sucursalId) : null) || (nota.sucursal?.id || null);
            const fecha = (data.fecha ? (typeof data.fecha === 'string' ? data.fecha.substring(0, 10) : data.fecha) : new Date().toISOString().substring(0, 10)) as any;

            const monedaGastos = data.monedaGastos || 'BOB';
            const metodoPago = data.metodoPago || 'Transferencia Bancaria';
            const referencia = data.referencia !== undefined ? data.referencia : null;
            const comprobanteUrl = data.comprobanteUrl !== undefined ? data.comprobanteUrl : null;

            let costoImp = await manager.findOne(CostoImportacion, { where: { notaId } });
            if (!costoImp) {
                costoImp = manager.create(CostoImportacion, {
                    notaId,
                    sucursalId: sucursalId || undefined,
                    usuarioId: usuarioId || undefined,
                    fecha,
                    tipoCambio,
                    costoFobUsd,
                    costoFobBob,
                    totalGastosBob,
                    costoTotalBob,
                    porcentajeGastos,
                    gastos: data.gastos || [],
                    monedaGastos,
                    metodoPago,
                    referencia,
                    comprobanteUrl,
                });
            } else {
                costoImp.sucursalId = (sucursalId || costoImp.sucursalId || nota.sucursal?.id || null) as any;
                if (usuarioId) costoImp.usuarioId = usuarioId;
                costoImp.fecha = fecha;
                costoImp.tipoCambio = tipoCambio;
                costoImp.costoFobUsd = costoFobUsd;
                costoImp.costoFobBob = costoFobBob;
                costoImp.totalGastosBob = totalGastosBob;
                costoImp.costoTotalBob = costoTotalBob;
                costoImp.porcentajeGastos = porcentajeGastos;
                costoImp.gastos = data.gastos || [];
                costoImp.monedaGastos = monedaGastos;
                costoImp.metodoPago = metodoPago;
                costoImp.referencia = referencia;
                costoImp.comprobanteUrl = comprobanteUrl;
            }

            await manager.save(costoImp);

            // Actualizar precio de compra de los productos en la tabla productos, inventario y lotes
            const factorIncremento = 1 + (porcentajeGastos / 100);

            for (const det of nota.detalles) {
                if (!det.producto?.id) continue;

                // Precio base unitario en Bolivianos
                let precioUnitarioBob = Number(det.precioUnitario) || 0;
                if (nota.moneda === Moneda.USD) {
                    precioUnitarioBob = precioUnitarioBob * tipoCambio;
                }

                const nuevoPrecioCompra = Number((precioUnitarioBob * factorIncremento).toFixed(2));

                await this.propagateCompraCostToDerivedRecords(
                    manager,
                    nota,
                    det.producto.id,
                    nuevoPrecioCompra,
                    sucursalId,
                    fecha || nota.fecha || new Date(),
                );
            }

            return costoImp;
        });
    }

    /**
     * Propaga el costo unitario actualizado de una compra (por edición o costo de importación)
     * hacia el producto, inventario origen, lotes origen y derivados, inventarios de sucursales
     * destino por traspaso, movimientos de compra, traspasos (salida/entrada) y ventas derivadas.
     */
    private async propagateCompraCostToDerivedRecords(
        manager: EntityManager,
        nota: Nota,
        productoId: number,
        nuevoPrecioCompra: number,
        sucursalOrigenId?: number | null,
        fechaRef?: Date | string,
    ): Promise<void> {
        // 1. Actualizar precioCompra en tabla productos
        await manager.update(Producto, productoId, {
            precioCompra: nuevoPrecioCompra,
            fechaUltimaCompra: fechaRef || nota.fecha || new Date(),
        });

        // 2. Actualizar precioCompra en inventario de sucursal origen
        if (sucursalOrigenId) {
            const invOrigen = await manager.findOne(Inventario, {
                where: { producto: { id: productoId }, sucursal: { id: sucursalOrigenId } },
            });
            if (invOrigen) {
                invOrigen.precioCompra = nuevoPrecioCompra;
                await manager.save(invOrigen);
            }
        }

        // 3. Actualizar lotes de la compra y recolectar todos los lotes/números de lote afectados
        const affectedLoteIds = new Set<number>();
        const originNumeroLotes = new Set<string>();

        const lotesOrigen = await manager.find(Lote, {
            where: { notaIngreso: { id: nota.id }, producto: { id: productoId } },
        });
        for (const lote of lotesOrigen) {
            lote.costoUnitario = nuevoPrecioCompra;
            await manager.save(lote);
            affectedLoteIds.add(lote.id);
            if (lote.numeroLote) {
                originNumeroLotes.add(lote.numeroLote);
            }
        }

        // Propagar a lotes en otras sucursales que comparten el mismo numeroLote
        for (const numLote of originNumeroLotes) {
            const lotesHermanos = await manager.find(Lote, {
                where: { producto: { id: productoId }, numeroLote: numLote },
            });
            for (const lh of lotesHermanos) {
                if (Number(lh.costoUnitario) !== nuevoPrecioCompra) {
                    lh.costoUnitario = nuevoPrecioCompra;
                    await manager.save(lh);
                }
                affectedLoteIds.add(lh.id);
            }
        }

        // 4. Buscar traspasos derivados de esta compra (por número de nota o número de lote)
        const dtQb = manager.createQueryBuilder(DetalleTraspaso, 'dt')
            .leftJoinAndSelect('dt.traspaso', 't')
            .leftJoinAndSelect('t.sucursalDestino', 'sucDest')
            .where('dt.productoId = :prodId', { prodId: productoId });

        const likePatterns = new Set<string>();
        if (nota.numero) likePatterns.add(nota.numero);
        originNumeroLotes.forEach(nl => likePatterns.add(nl));

        if (likePatterns.size > 0) {
            const clauses: string[] = [];
            const params: Record<string, any> = {};
            let idx = 0;
            for (const pat of likePatterns) {
                const key = `pat_${idx++}`;
                clauses.push(`dt.numeroLote LIKE :${key} OR dt.lotesDetalle LIKE :${key}`);
                params[key] = `%${pat}%`;
            }
            dtQb.andWhere(`(${clauses.join(' OR ')})`, params);
        } else {
            dtQb.andWhere('1 = 0');
        }

        const traspasosRelacionados = await dtQb.getMany();
        const traspasoCodigos = new Set<string>();

        for (const dt of traspasosRelacionados) {
            const traspasoCodigo = dt.traspaso?.codigo;
            const destId = dt.traspaso?.sucursalDestino?.id || (dt.traspaso as any)?.sucursalDestinoId;
            if (traspasoCodigo) {
                traspasoCodigos.add(traspasoCodigo);
            }
            if (destId && traspasoCodigo) {
                const traspLoteCode = `TRASP-${traspasoCodigo}`;
                const lotesTrasp = await manager.find(Lote, {
                    where: { producto: { id: productoId }, sucursal: { id: destId }, numeroLote: traspLoteCode },
                });
                for (const lt of lotesTrasp) {
                    lt.costoUnitario = nuevoPrecioCompra;
                    await manager.save(lt);
                    affectedLoteIds.add(lt.id);
                }

                const invDest = await manager.findOne(Inventario, {
                    where: { producto: { id: productoId }, sucursal: { id: destId } },
                });
                if (invDest) {
                    invDest.precioCompra = nuevoPrecioCompra;
                    await manager.save(invDest);
                }
            }
        }

        // Obtener todos los IDs de inventario de este producto (en todas las sucursales)
        const invsProducto = await manager.find(Inventario, {
            where: { producto: { id: productoId } },
            select: ['id'],
        });
        const invIds = invsProducto.map(i => i.id);

        if (invIds.length === 0) return;

        // 5. Actualizar MovimientoInventario de la COMPRA
        if (nota.numero) {
            await manager.createQueryBuilder()
                .update(MovimientoInventario)
                .set({ costoUnitario: nuevoPrecioCompra })
                .where('"numeroDocumento" = :doc AND tipo = :tipo AND "inventarioId" IN (:...invIds)', {
                    doc: nota.numero,
                    tipo: 'COMPRA',
                    invIds,
                })
                .execute();
        }

        // 6. Actualizar MovimientoInventario de TRASPASOS derivados (TRASPASO_SALIDA y TRASPASO_ENTRADA)
        if (traspasoCodigos.size > 0) {
            await manager.createQueryBuilder()
                .update(MovimientoInventario)
                .set({ costoUnitario: nuevoPrecioCompra })
                .where('"numeroDocumento" IN (:...codigos) AND tipo IN (:...tipos) AND "inventarioId" IN (:...invIds)', {
                    codigos: Array.from(traspasoCodigos),
                    tipos: ['TRASPASO_SALIDA', 'TRASPASO_ENTRADA'],
                    invIds,
                })
                .execute();
        }

        // 7. Actualizar MovimientoInventario de VENTAS cuyas salidas consumieron los lotes afectados
        if (affectedLoteIds.size > 0) {
            const ventasRows = await manager.createQueryBuilder(MovimientoLote, 'ml')
                .innerJoin('ml.detalleNota', 'dn')
                .innerJoin('dn.nota', 'n')
                .select('DISTINCT n.numero', 'numero')
                .where('ml."loteId" IN (:...loteIds)', { loteIds: Array.from(affectedLoteIds) })
                .andWhere('n.tipo = :tipoVenta', { tipoVenta: TipoNota.VENTA })
                .andWhere('n.numero IS NOT NULL')
                .getRawMany();

            const ventaNumeros = ventasRows.map(r => r.numero).filter(Boolean);
            if (ventaNumeros.length > 0) {
                await manager.createQueryBuilder()
                    .update(MovimientoInventario)
                    .set({ costoUnitario: nuevoPrecioCompra })
                    .where('"numeroDocumento" IN (:...ventaNums) AND tipo = :tipoVenta AND "inventarioId" IN (:...invIds)', {
                        ventaNums: ventaNumeros,
                        tipoVenta: 'VENTA',
                        invIds,
                    })
                    .execute();
            }
        }
    }
}
