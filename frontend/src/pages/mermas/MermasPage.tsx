import React, { useState, useMemo, useEffect } from 'react';
import { useQuery, useMutation, useQueryClient, keepPreviousData } from '@tanstack/react-query';
import { movimientoService } from '../../api/movimientoService';
import type { MovimientoInventario } from '../../api/movimientoService';
import { inventoryService } from '../../api/inventoryService';
import { lineaService } from '../../api/lineaService';
import { marcaService } from '../../api/marcaService';
import { grupoService } from '../../api/grupoService';
import { getCiudades } from '../../api/ciudadService';
import { sucursalService } from '../../api/sucursalService';
import Modal from '../../components/ui/Modal';
import { SearchableSelect, type SearchableOption } from '../../components/ui/SearchableSelect';
import { 
    AlertOctagon, Search, Filter, Printer, FileText, FileSpreadsheet, 
    X, ChevronLeft, ChevronRight, Check, Tag, Layers, Calendar, 
    DollarSign, Package, Eye, Plus, History, Edit, Trash2, AlertTriangle,
    RotateCcw, CheckCircle2, List, Table2
} from 'lucide-react';
import { toast } from 'sonner';
import { exportToPDF, exportToExcel, printData } from '../../utils/exportUtils';
import { formatCurrency, formatQuantity } from '../../utils/currencyUtils';
import { formatDateTime, formatDate } from '../../utils/dateUtils';
import { useFilters } from '../../context/FilterContext';
import { useAuth } from '../../context/AuthContext';

const MermasPage: React.FC = () => {
    const queryClient = useQueryClient();
    const { selectedCiudad, selectedSucursal } = useFilters();
    const { isAdmin, hasAction } = useAuth();

    const canRegistrarMerma = isAdmin || hasAction('INVENTARIO', 'MERMA') || hasAction('INVENTARIO', 'AJUSTAR');
    const canEditarMerma = isAdmin || hasAction('INVENTARIO', 'EDITAR') || hasAction('INVENTARIO', 'MERMA') || hasAction('INVENTARIO', 'AJUSTAR');
    const canEliminarMerma = isAdmin || hasAction('INVENTARIO', 'ELIMINAR') || hasAction('INVENTARIO', 'MERMA') || hasAction('INVENTARIO', 'AJUSTAR');

    const [selectedProducto, setSelectedProducto] = useState<number | 'all'>('all');
    const [selectedLinea, setSelectedLinea] = useState<number | 'all'>('all');
    const [selectedMarca, setSelectedMarca] = useState<number | 'all'>('all');
    const [selectedGrupo, setSelectedGrupo] = useState<number | 'all'>('all');
    const [selectedMotivo, setSelectedMotivo] = useState<string>('all');
    const [fechaDesde, setFechaDesde] = useState('');
    const [fechaHasta, setFechaHasta] = useState('');
    const [searchTerm, setSearchTerm] = useState('');
    const [viewMode, setViewMode] = useState<'detalle' | 'consolidado'>('detalle');
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 10;

    // Detalle modal state
    const [selectedMerma, setSelectedMerma] = useState<any | null>(null);

    const isMermaHistoricaDoc = (numeroDocumento?: string | null): boolean => {
        const doc = (numeroDocumento || '').trim().toUpperCase();
        return /^MERMA-.+-HIST-/.test(doc);
    };

    // Edit modal state
    const [editingMerma, setEditingMerma] = useState<{
        id: number;
        numeroDocumento?: string;
        esHistorica: boolean;
        productName: string;
        productCode?: string;
        sucursalName?: string;
        cantidadActual: number;
        cantidadEditStr: string;
        unidadMedida: string;
        stockActualInventario: number;
        motivo: string;
        observaciones: string;
        reintegrarStock: boolean;
        cantidadReintegrarStr: string;
        motivoReingreso: string;
    } | null>(null);

    // Delete confirmation state
    const [deletingMerma, setDeletingMerma] = useState<any | null>(null);

    // Modal para registrar nueva merma directamente
    const [isCreateOpen, setIsCreateOpen] = useState(false);
    const [selectedInventoryId, setSelectedInventoryId] = useState<number | ''>('');
    const [cantidadMermaStr, setCantidadMermaStr] = useState('');
    const [motivoMerma, setMotivoMerma] = useState('Vencimiento / Caducidad');
    const [observacionesMerma, setObservacionesMerma] = useState('');

    const { data: lineas } = useQuery({ queryKey: ['lineasList'], queryFn: lineaService.getAll });
    const { data: marcas } = useQuery({ queryKey: ['marcas'], queryFn: marcaService.getAll });
    const { data: grupos } = useQuery({ queryKey: ['grupos'], queryFn: grupoService.getAll });
    const { data: ciudades } = useQuery({ queryKey: ['ciudades'], queryFn: getCiudades });
    const { data: sucursales } = useQuery({ queryKey: ['sucursales'], queryFn: sucursalService.getAll });

    const { data: inventoryList } = useQuery({
        queryKey: ['inventory'],
        queryFn: () => inventoryService.getAll(),
        staleTime: 30000,
    });

    const { data: movimientos, isLoading } = useQuery({
        queryKey: ['movimientos', 'mermas'],
        queryFn: () => movimientoService.getAll({ tipo: 'MERMA' }),
        placeholderData: keepPreviousData,
    });

    const createMermaMutation = useMutation({
        mutationFn: ({ id, cantidad, motivo, observaciones }: { id: number, cantidad: number, motivo?: string, observaciones?: string }) =>
            inventoryService.registrarMerma(id, cantidad, motivo, observaciones),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['movimientos'] });
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
            setIsCreateOpen(false);
            setSelectedInventoryId('');
            setCantidadMermaStr('');
            setObservacionesMerma('');
            toast.success('Merma registrada con éxito');
        },
        onError: (err: any) => {
            toast.error(err.response?.data?.message || 'Error al registrar la merma');
        }
    });

    const updateMermaMutation = useMutation({
        mutationFn: (data: {
            id: number;
            motivo: string;
            observaciones: string;
            cantidad?: number;
            reintegrarStock?: boolean;
            cantidadReintegrar?: number;
            motivoReingreso?: string;
        }) => movimientoService.update(data.id, data),
        onSuccess: (_data, variables) => {
            queryClient.invalidateQueries({ queryKey: ['movimientos'] });
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
            setEditingMerma(null);
            if (variables.reintegrarStock) {
                toast.success('Producto reintegrado al stock con éxito. Ya está disponible para venta.');
            } else if (variables.cantidad !== undefined) {
                toast.success('Cantidad de merma histórica actualizada sin modificar el stock del inventario.');
            } else {
                toast.success('Merma actualizada con éxito');
            }
        },
        onError: (err: any) => {
            toast.error(err.response?.data?.message || 'Error al actualizar la merma');
        }
    });

    const deleteMermaMutation = useMutation({
        mutationFn: (id: number) => movimientoService.delete(id),
        onSuccess: () => {
            const wasHistorica = deletingMerma ? isMermaHistoricaDoc(deletingMerma.numeroDocumento) : false;
            const wasDescarte = deletingMerma?.tipo === 'MERMA_DESCARTE';
            queryClient.invalidateQueries({ queryKey: ['movimientos'] });
            queryClient.invalidateQueries({ queryKey: ['inventory'] });
            setDeletingMerma(null);
            if (wasHistorica || wasDescarte) {
                toast.success('Registro de merma eliminado sin modificar el stock actual');
            } else {
                toast.success('Merma eliminada y stock restaurado con éxito');
            }
        },
        onError: (err: any) => {
            toast.error(err.response?.data?.message || 'Error al eliminar la merma');
        }
    });

    const getMarcaNombre = (producto: any): string => {
        if (!producto) return '-';
        if (producto.marca && typeof producto.marca === 'object' && producto.marca.nombre) {
            return producto.marca.nombre;
        }
        if (typeof producto.marca === 'string' && producto.marca.trim()) {
            return producto.marca.trim();
        }
        const mId = producto.marcaId || producto.marca?.id;
        if (mId && marcas) {
            const found = marcas.find((m: any) => Number(m.id) === Number(mId));
            if (found?.nombre) return found.nombre;
        }
        return '-';
    };

    const getLineaNombre = (producto: any): string => {
        if (!producto) return '-';
        if (producto.linea && typeof producto.linea === 'object' && producto.linea.nombre) {
            return producto.linea.nombre;
        }
        if (producto.categoria && typeof producto.categoria === 'object' && producto.categoria.nombre) {
            return producto.categoria.nombre;
        }
        const lId = producto.lineaId || producto.categoriaId;
        if (lId && lineas) {
            const found = lineas.find((l: any) => Number(l.id) === Number(lId));
            if (found?.nombre) return found.nombre;
        }
        return '-';
    };

    const getUsuarioNombre = (m: MovimientoInventario): string => {
        if (m.usuario?.persona) {
            const nombres = m.usuario.persona.nombres || '';
            const apellidos = m.usuario.persona.apellidos || '';
            const full = `${nombres} ${apellidos}`.trim();
            if (full) return full.toUpperCase();
        }
        if (m.usuario?.personal) {
            const nombres = m.usuario.personal.nombres || '';
            const apellidos = m.usuario.personal.apellidos || '';
            const full = `${nombres} ${apellidos}`.trim();
            if (full) return full.toUpperCase();
        }
        if (m.usuario?.username) return m.usuario.username.toUpperCase();
        return 'SISTEMA';
    };

    const getCostoUnitario = (m: MovimientoInventario): number => {
        if (m.costoUnitario != null && Number(m.costoUnitario) > 0) {
            return Number(m.costoUnitario);
        }
        if (m.inventario?.precioCompra != null && Number(m.inventario.precioCompra) > 0) {
            return Number(m.inventario.precioCompra);
        }
        if (m.inventario?.producto?.precioCompra != null && Number(m.inventario.producto.precioCompra) > 0) {
            return Number(m.inventario.producto.precioCompra);
        }
        return 0;
    };

    // Filter only MERMA and MERMA_DESCARTE movements
    const mermasData = useMemo(() => {
        if (!movimientos) return [];
        return movimientos.filter(m => m.tipo === 'MERMA' || m.tipo === 'MERMA_DESCARTE');
    }, [movimientos]);

    // Extrae exclusivamente los productos únicos presentes en las mermas registradas
    const availableMermaProducts = useMemo(() => {
        if (!mermasData) return [];
        const productMap = new Map<number, { id: number; nombre: string; codigo?: string }>();

        let scopedMermas = mermasData;
        if (selectedSucursal) {
            scopedMermas = scopedMermas.filter(m => {
                const suc = m.inventario?.sucursal as any;
                return suc?.id === Number(selectedSucursal) || suc?.sucursalId === Number(selectedSucursal);
            });
        } else if (selectedCiudad) {
            scopedMermas = scopedMermas.filter(m => {
                const suc = m.inventario?.sucursal as any;
                return suc?.ciudad?.id === Number(selectedCiudad) || suc?.ciudadId === Number(selectedCiudad);
            });
        }

        scopedMermas.forEach(m => {
            const prod = m.inventario?.producto;
            if (prod && prod.id) {
                if (!productMap.has(prod.id)) {
                    productMap.set(prod.id, {
                        id: prod.id,
                        nombre: prod.nombre || 'Sin Nombre',
                        codigo: prod.codigo || ''
                    });
                }
            }
        });

        return Array.from(productMap.values()).sort((a, b) => a.nombre.localeCompare(b.nombre));
    }, [mermasData, selectedSucursal, selectedCiudad]);

    const mermaProductFilterOptions: SearchableOption[] = useMemo(() => {
        return [
            { value: 'all', label: availableMermaProducts.length === 0 ? 'Sin productos en mermas' : `Todos los Productos (${availableMermaProducts.length})` },
            ...availableMermaProducts.map(p => ({
                value: String(p.id),
                label: p.nombre,
                code: p.codigo || undefined,
            }))
        ];
    }, [availableMermaProducts]);

    const filteredMermas = useMemo(() => {
        const filtered = mermasData.filter(m => {
            const prod = m.inventario?.producto;
            const marcaNombre = getMarcaNombre(prod);
            const lineaNombre = getLineaNombre(prod);
            const motivo = m.motivo || '';
            const obs = m.observaciones || '';
            const user = getUsuarioNombre(m);

            // Búsqueda textual
            const matchesSearch = !searchTerm ||
                prod?.nombre?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                prod?.codigo?.toLowerCase().includes(searchTerm.toLowerCase()) ||
                marcaNombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
                lineaNombre.toLowerCase().includes(searchTerm.toLowerCase()) ||
                motivo.toLowerCase().includes(searchTerm.toLowerCase()) ||
                obs.toLowerCase().includes(searchTerm.toLowerCase()) ||
                user.toLowerCase().includes(searchTerm.toLowerCase());

            // Filtro Producto
            const matchesProducto = selectedProducto === 'all' ||
                prod?.id === Number(selectedProducto);

            // Filtro Ciudad
            const suc = m.inventario?.sucursal as any;
            const matchesCiudad = !selectedCiudad ||
                suc?.ciudad?.id === Number(selectedCiudad) ||
                suc?.ciudadId === Number(selectedCiudad);

            // Filtro Sucursal
            const matchesSucursal = !selectedSucursal ||
                suc?.id === Number(selectedSucursal) ||
                suc?.sucursalId === Number(selectedSucursal);

            // Filtro Línea
            const matchesLinea = selectedLinea === 'all' ||
                prod?.linea?.id === Number(selectedLinea) ||
                prod?.lineaId === Number(selectedLinea) ||
                prod?.categoria?.id === Number(selectedLinea) ||
                prod?.categoriaId === Number(selectedLinea);

            // Filtro Marca
            const matchesMarca = selectedMarca === 'all' ||
                prod?.marca?.id === Number(selectedMarca) ||
                prod?.marcaId === Number(selectedMarca) ||
                (marcas?.find(mr => mr.id === selectedMarca)?.nombre && marcaNombre.toLowerCase() === marcas.find(mr => mr.id === selectedMarca)?.nombre.toLowerCase());

            // Filtro Grupo
            const matchesGrupo = selectedGrupo === 'all' ||
                prod?.grupo?.id === Number(selectedGrupo) ||
                prod?.grupoId === Number(selectedGrupo);

            // Filtro Motivo
            const matchesMotivo = selectedMotivo === 'all' ||
                motivo.toLowerCase().includes(selectedMotivo.toLowerCase());

            // Filtro Fecha
            let matchesFecha = true;
            if (fechaDesde || fechaHasta) {
                const movDate = new Date(m.creadoEn);
                if (fechaDesde) {
                    const dDesde = new Date(`${fechaDesde}T00:00:00`);
                    if (movDate < dDesde) matchesFecha = false;
                }
                if (fechaHasta) {
                    const dHasta = new Date(`${fechaHasta}T23:59:59`);
                    if (movDate > dHasta) matchesFecha = false;
                }
            }

            return matchesSearch && matchesProducto && matchesCiudad && matchesSucursal && matchesLinea && matchesMarca && matchesGrupo && matchesMotivo && matchesFecha;
        });

        return filtered.sort((a, b) => new Date(b.creadoEn).getTime() - new Date(a.creadoEn).getTime());
    }, [mermasData, searchTerm, selectedProducto, selectedCiudad, selectedSucursal, selectedLinea, selectedMarca, selectedGrupo, selectedMotivo, fechaDesde, fechaHasta, marcas, lineas]);

    // Clasificación canónica de motivos para la vista consolidada (columnas pivote)
    const MOTIVO_COLUMNS = [
        { key: 'mh', label: 'MH (Histórica)' },
        { key: 'vencimiento', label: 'Vencimiento' },
        { key: 'deterioro', label: 'Deterioro / Daño' },
        { key: 'rotura', label: 'Rotura / Avería' },
        { key: 'perdida', label: 'Pérdida / Extravío' },
        { key: 'defecto', label: 'Defecto Fábrica' },
        { key: 'devolucion', label: 'Devolución' },
        { key: 'otro', label: 'Otro' },
    ] as const;

    const getMotivoCategoryKey = (m: MovimientoInventario): string => {
        if (isMermaHistoricaDoc(m.numeroDocumento)) return 'mh';
        const mot = (m.motivo || '').trim().toLowerCase();
        if (mot === 'mh' || mot.includes('histórica') || mot.includes('historica')) return 'mh';
        if (m.tipo === 'MERMA_DESCARTE' || mot.includes('devoluc')) return 'devolucion';
        if (mot.includes('venc') || mot.includes('caduc')) return 'vencimiento';
        if (mot.includes('deterioro') || mot.includes('daño') || mot.includes('dano')) return 'deterioro';
        if (mot.includes('rotura') || mot.includes('aver')) return 'rotura';
        if (mot.includes('pérdida') || mot.includes('perdida') || mot.includes('extrav')) return 'perdida';
        if (mot.includes('defecto')) return 'defecto';
        return 'otro';
    };

    // Consolidado por Producto (y Sucursal si no se filtró una sucursal específica) con motivos divididos en columnas
    const { consolidatedMermas, activeMotivoColumns, consolidatedTotals } = useMemo(() => {
        type ConsolidatedRow = {
            key: string;
            productoId: number;
            codigo: string;
            productoNombre: string;
            unidadMedida: string;
            marcaNombre: string;
            lineaNombre: string;
            sucursalNombre: string;
            ciudadNombre: string;
            porMotivo: Record<string, number>;
            totalCantidad: number;
            totalCosto: number;
            costoUnitario: number;
            registrosCount: number;
        };

        const map = new Map<string, ConsolidatedRow>();
        const motivoTotals: Record<string, number> = {};

        filteredMermas.forEach(m => {
            const cant = Math.abs(Number(m.cantidad) || 0);
            if (cant <= 0) return;

            const prod = m.inventario?.producto;
            const suc = m.inventario?.sucursal as any;
            const prodId = prod?.id || 0;
            const sucId = suc?.id || suc?.sucursalId || 0;
            const groupKey = selectedSucursal ? `${prodId}` : `${prodId}_${sucId}`;

            const motivoKey = getMotivoCategoryKey(m);
            const costo = getCostoUnitario(m);

            if (!map.has(groupKey)) {
                map.set(groupKey, {
                    key: groupKey,
                    productoId: prodId,
                    codigo: prod?.codigo || '-',
                    productoNombre: prod?.nombre || 'Sin nombre',
                    unidadMedida: prod?.unidadMedida || 'u.',
                    marcaNombre: getMarcaNombre(prod),
                    lineaNombre: getLineaNombre(prod),
                    sucursalNombre: suc?.nombre || 'Sucursal Principal',
                    ciudadNombre: suc?.ciudad?.nombre || '-',
                    porMotivo: {},
                    totalCantidad: 0,
                    totalCosto: 0,
                    costoUnitario: costo,
                    registrosCount: 0,
                });
            }

            const row = map.get(groupKey)!;
            row.porMotivo[motivoKey] = (row.porMotivo[motivoKey] || 0) + cant;
            row.totalCantidad += cant;
            row.totalCosto += cant * costo;
            row.registrosCount += 1;

            motivoTotals[motivoKey] = (motivoTotals[motivoKey] || 0) + cant;
        });

        const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
        const rows = Array.from(map.values())
            .map(r => {
                const totalCostoRounded = round2(r.totalCosto);
                return {
                    ...r,
                    totalCosto: totalCostoRounded,
                    costoUnitario: r.totalCantidad > 0 ? round2(totalCostoRounded / r.totalCantidad) : round2(r.costoUnitario),
                };
            })
            .sort((a, b) => {
                const cmpName = a.productoNombre.localeCompare(b.productoNombre, 'es', { sensitivity: 'base', numeric: true });
                if (cmpName !== 0) return cmpName;
                return a.codigo.localeCompare(b.codigo, 'es', { sensitivity: 'base', numeric: true });
            });

        const activeCols = MOTIVO_COLUMNS.filter(c => (motivoTotals[c.key] || 0) > 0);
        const totalCantidad = rows.reduce((acc, r) => acc + r.totalCantidad, 0);
        const totalCosto = round2(rows.reduce((acc, r) => acc + r.totalCosto, 0));

        return {
            consolidatedMermas: rows,
            activeMotivoColumns: activeCols,
            consolidatedTotals: {
                porMotivo: motivoTotals,
                totalCantidad,
                totalCosto,
                totalProductos: rows.length,
            },
        };
    }, [filteredMermas, selectedSucursal, marcas, lineas]);

    // Resumen KPIs
    const totals = useMemo(() => {
        let totalUnidades = 0;
        let totalCosto = 0;

        filteredMermas.forEach(m => {
            const cant = Math.abs(Number(m.cantidad) || 0);
            const costo = getCostoUnitario(m);
            totalUnidades += cant;
            totalCosto += cant * costo;
        });

        return {
            totalRegistros: filteredMermas.length,
            totalUnidades,
            totalCosto
        };
    }, [filteredMermas]);

    // Exportación
    const exportColumns = [
        { header: 'Fecha', dataKey: 'fecha' },
        { header: 'Producto', dataKey: 'producto' },
        { header: 'Código', dataKey: 'codigo' },
        { header: 'Marca', dataKey: 'marca' },
        { header: 'Línea', dataKey: 'linea' },
        { header: 'Sucursal', dataKey: 'sucursal' },
        { header: 'Cantidad', dataKey: 'cantidad' },
        { header: 'Costo Unit. (Bs)', dataKey: 'costoUnitario' },
        { header: 'Total (Bs)', dataKey: 'costoTotal' },
        { header: 'Motivo', dataKey: 'motivo' },
        { header: 'Observaciones', dataKey: 'observaciones' },
        { header: 'Usuario', dataKey: 'usuario' }
    ];

    const getExportColumns = () => {
        let cols = [...exportColumns];
        if (selectedSucursal) cols = cols.filter(c => c.dataKey !== 'sucursal');
        return cols;
    };

    const getExcelColumns = () => {
        return [
            { header: 'ID', dataKey: 'id' },
            ...getExportColumns()
        ];
    };

    const getFormattedData = (isExcel = false) => {
        return filteredMermas.map(m => {
            const cant = Math.abs(Number(m.cantidad) || 0);
            const costo = getCostoUnitario(m);
            const total = cant * costo;
            const suc = m.inventario?.sucursal as any;

            return {
                id: m.id,
                fecha: formatDateTime(m.creadoEn),
                producto: m.inventario?.producto?.nombre || '-',
                codigo: m.inventario?.producto?.codigo || '-',
                marca: getMarcaNombre(m.inventario?.producto),
                linea: getLineaNombre(m.inventario?.producto),
                sucursal: `${suc?.nombre || '-'} (${suc?.ciudad?.nombre || '-'})`,
                cantidad: isExcel ? cant : formatQuantity(cant),
                costoUnitario: formatCurrency(costo),
                costoTotal: formatCurrency(total),
                motivo: m.motivo || '-',
                observaciones: m.observaciones || '-',
                usuario: getUsuarioNombre(m)
            };
        });
    };

    const getFiltersText = () => {
        const texts: string[] = [];
        if (selectedCiudad) {
            const c = ciudades?.find(ci => ci.id === Number(selectedCiudad));
            if (c) texts.push(`Ciudad: ${c.nombre}`);
        }
        if (selectedSucursal) {
            const s = sucursales?.find(su => su.id === Number(selectedSucursal));
            if (s) texts.push(`Sucursal: ${s.nombre}`);
        }
        if (selectedProducto !== 'all') {
            const p = availableMermaProducts.find(pr => pr.id === selectedProducto);
            if (p) texts.push(`Producto: ${p.nombre}`);
        }
        if (selectedMarca !== 'all') {
            const m = marcas?.find(mr => mr.id === selectedMarca);
            if (m) texts.push(`Marca: ${m.nombre}`);
        }
        if (selectedLinea !== 'all') {
            const l = lineas?.find(li => li.id === selectedLinea);
            if (l) texts.push(`Línea: ${l.nombre}`);
        }
        if (selectedGrupo !== 'all') {
            const g = grupos?.find(gr => gr.id === selectedGrupo);
            if (g) texts.push(`Grupo: ${g.nombre}`);
        }
        if (selectedMotivo !== 'all') {
            texts.push(`Motivo: ${selectedMotivo}`);
        }
        if (fechaDesde) texts.push(`Desde: ${fechaDesde.split('-').reverse().join('/')}`);
        if (fechaHasta) texts.push(`Corte hasta: ${fechaHasta.split('-').reverse().join('/')}`);
        if (searchTerm.trim()) texts.push(`Búsqueda: "${searchTerm.trim()}"`);

        return texts.length > 0 ? texts.join(' | ') : 'Todas las mermas registradas';
    };

    const getConsolidatedExportColumns = () => {
        const cols: { header: string; dataKey: string }[] = [
            { header: 'Código', dataKey: 'codigo' },
            { header: 'Producto', dataKey: 'producto' },
            { header: 'Marca', dataKey: 'marca' },
        ];
        if (!selectedSucursal) {
            cols.push({ header: 'Sucursal', dataKey: 'sucursal' });
        }
        activeMotivoColumns.forEach(mc => {
            cols.push({ header: mc.label, dataKey: `cantidad_mot_${mc.key}` });
        });
        cols.push(
            { header: 'Total Merma', dataKey: 'totalCantidad' },
            { header: 'Costo Unit. (Bs)', dataKey: 'costoUnitario' },
            { header: 'Total (Bs)', dataKey: 'costoTotal' },
        );
        return cols;
    };

    const getConsolidatedFormattedData = (isExcel = false) => {
        return consolidatedMermas.map(r => {
            const row: Record<string, any> = {
                codigo: r.codigo,
                producto: r.productoNombre,
                marca: r.marcaNombre,
                sucursal: `${r.sucursalNombre} (${r.ciudadNombre})`,
                totalCantidad: isExcel ? r.totalCantidad : formatQuantity(r.totalCantidad),
                costoUnitario: isExcel ? Number(r.costoUnitario.toFixed(2)) : formatCurrency(r.costoUnitario),
                costoTotal: isExcel ? Number(r.totalCosto.toFixed(2)) : formatCurrency(r.totalCosto),
            };
            activeMotivoColumns.forEach(mc => {
                const val = r.porMotivo[mc.key] || 0;
                row[`cantidad_mot_${mc.key}`] = isExcel ? val : (val > 0 ? formatQuantity(val) : '-');
            });
            return row;
        });
    };

    const getConsolidatedTotalsFooter = (isExcel = false): Record<string, string> => {
        const footer: Record<string, string> = {
            codigo: 'TOTALES',
            producto: `${consolidatedTotals.totalProductos} productos`,
            marca: '',
            sucursal: '',
            totalCantidad: isExcel ? String(consolidatedTotals.totalCantidad) : formatQuantity(consolidatedTotals.totalCantidad),
            costoUnitario: '',
            costoTotal: isExcel ? consolidatedTotals.totalCosto.toFixed(2) : formatCurrency(consolidatedTotals.totalCosto),
        };
        activeMotivoColumns.forEach(mc => {
            const val = consolidatedTotals.porMotivo[mc.key] || 0;
            footer[`cantidad_mot_${mc.key}`] = isExcel ? String(val) : formatQuantity(val);
        });
        return footer;
    };

    const handlePrint = () => {
        if (viewMode === 'consolidado') {
            if (!consolidatedMermas.length) return;
            const orient = getConsolidatedExportColumns().length >= 8 ? 'landscape' : 'portrait';
            printData('Inventario Consolidado de Mermas por Producto', getConsolidatedExportColumns(), getConsolidatedFormattedData(false), getFiltersText(), getConsolidatedTotalsFooter(false), orient);
            return;
        }
        if (!mermasData.length) return;
        printData('Reporte de Inventario de Mermas', getExportColumns(), getFormattedData(), getFiltersText());
    };

    const handleExportPDF = () => {
        if (viewMode === 'consolidado') {
            if (!consolidatedMermas.length) return;
            const orient = getConsolidatedExportColumns().length >= 8 ? 'landscape' : 'portrait';
            exportToPDF('Inventario Consolidado de Mermas por Producto', getConsolidatedExportColumns(), getConsolidatedFormattedData(false), 'mermas_consolidado_productos', getFiltersText(), getConsolidatedTotalsFooter(false), orient);
            return;
        }
        if (!mermasData.length) return;
        exportToPDF('Reporte de Inventario de Mermas', getExportColumns(), getFormattedData(), 'mermas_reporte', getFiltersText());
    };

    const handleExportExcel = () => {
        if (viewMode === 'consolidado') {
            if (!consolidatedMermas.length) return;
            exportToExcel(getConsolidatedExportColumns(), getConsolidatedFormattedData(true), 'mermas_consolidado_productos', getConsolidatedTotalsFooter(true));
            return;
        }
        if (!mermasData.length) return;
        exportToExcel(getExcelColumns(), getFormattedData(true), 'mermas_reporte');
    };

    const totalItemsInActiveView = viewMode === 'consolidado' ? consolidatedMermas.length : filteredMermas.length;
    const totalPages = Math.ceil(totalItemsInActiveView / itemsPerPage) || 1;
    const paginatedMermas = useMemo(() => {
        const start = (currentPage - 1) * itemsPerPage;
        return filteredMermas.slice(start, start + itemsPerPage);
    }, [filteredMermas, currentPage]);

    const paginatedConsolidated = useMemo(() => {
        const start = (currentPage - 1) * itemsPerPage;
        return consolidatedMermas.slice(start, start + itemsPerPage);
    }, [consolidatedMermas, currentPage]);

    useEffect(() => {
        setCurrentPage(1);
    }, [viewMode, searchTerm, selectedCiudad, selectedSucursal, selectedProducto, selectedLinea, selectedMarca, selectedGrupo, selectedMotivo, fechaDesde, fechaHasta]);

    const hasActiveFilters = selectedProducto !== 'all' || selectedMarca !== 'all' || selectedLinea !== 'all' || selectedGrupo !== 'all' || selectedMotivo !== 'all' || !!fechaDesde || !!fechaHasta || !!searchTerm;

    // Available products for registration modal
    const availableInventories = useMemo(() => {
        if (!inventoryList) return [];
        return inventoryList.filter(inv => {
            if (selectedCiudad) {
                const suc = inv.sucursal as any;
                if (suc?.ciudad?.id !== Number(selectedCiudad) && suc?.ciudadId !== Number(selectedCiudad)) return false;
            }
            if (selectedSucursal) {
                const suc = inv.sucursal as any;
                if (suc?.id !== Number(selectedSucursal) && suc?.sucursalId !== Number(selectedSucursal)) return false;
            }
            return Number(inv.stockActual) > 0;
        });
    }, [inventoryList, selectedCiudad, selectedSucursal]);

    const inventoryOptions: SearchableOption[] = useMemo(() => {
        if (!availableInventories) return [];
        return availableInventories.map(inv => {
            const stock = Number(inv.stockActual) || 0;
            const sucName = (inv.sucursal as any)?.nombre || 'Sucursal';
            return {
                value: inv.id,
                label: inv.producto?.nombre || 'Sin nombre',
                code: inv.producto?.codigo || undefined,
                sublabel: `Stock: ${stock} ${inv.producto?.unidadMedida || 'un.'} | ${sucName}`,
                disabled: stock <= 0
            };
        });
    }, [availableInventories]);

    const selectedInvItem = useMemo(() => {
        if (!selectedInventoryId || !inventoryList) return null;
        return inventoryList.find(i => i.id === Number(selectedInventoryId)) || null;
    }, [selectedInventoryId, inventoryList]);

    const cantidadToCreate = parseFloat(cantidadMermaStr) || 0;

    return (
        <div className="space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-primary flex items-center gap-2">
                        <AlertOctagon className="w-8 h-8 text-primary/80" />
                        Inventario de Mermas
                    </h1>
                    <p className="text-muted-foreground italic">Historial y control detallado de mermas, deterioro y pérdidas de inventario.</p>
                </div>
                
                <div className="flex items-center flex-wrap gap-3">
                    <div className="flex items-center gap-2">
                        <button
                            onClick={handlePrint}
                            className="px-3 py-2 bg-card border rounded-lg text-sm font-medium hover:bg-accent transition-colors flex items-center gap-2 shadow-sm cursor-pointer"
                            title="Imprimir reporte"
                        >
                            <Printer className="w-4 h-4 text-muted-foreground" />
                            <span className="hidden sm:inline">Imprimir</span>
                        </button>
                        <button
                            onClick={handleExportPDF}
                            className="px-3 py-2 bg-card border rounded-lg text-sm font-medium hover:bg-accent transition-colors flex items-center gap-2 shadow-sm cursor-pointer"
                            title="Exportar a PDF"
                        >
                            <FileText className="w-4 h-4 text-red-500" />
                            <span className="hidden sm:inline">PDF</span>
                        </button>
                        <button
                            onClick={handleExportExcel}
                            className="px-3 py-2 bg-card border rounded-lg text-sm font-medium hover:bg-accent transition-colors flex items-center gap-2 shadow-sm cursor-pointer"
                            title="Exportar a Excel"
                        >
                            <FileSpreadsheet className="w-4 h-4 text-green-600" />
                            <span className="hidden sm:inline">Excel</span>
                        </button>
                    </div>

                    {canRegistrarMerma && (
                        <>
                            <div className="hidden sm:block h-8 w-px bg-border mx-1"></div>
                            <button
                                onClick={() => {
                                    setSelectedInventoryId('');
                                    setCantidadMermaStr('');
                                    setObservacionesMerma('');
                                    setIsCreateOpen(true);
                                }}
                                className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:opacity-90 transition-all shadow-sm flex items-center gap-2 cursor-pointer"
                                title="Registrar nueva merma"
                            >
                                <Plus className="w-4 h-4" />
                                <span>Nueva Merma</span>
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="p-4 bg-card border rounded-xl shadow-xs flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-destructive/10 text-destructive flex items-center justify-center shrink-0">
                        <AlertOctagon className="w-6 h-6" />
                    </div>
                    <div>
                        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">
                            {viewMode === 'consolidado' ? 'Productos en Merma' : 'Total Registros'}
                        </span>
                        <span className="text-2xl font-bold text-foreground">
                            {viewMode === 'consolidado' ? consolidatedTotals.totalProductos : totals.totalRegistros}
                        </span>
                        {viewMode === 'consolidado' && (
                            <span className="text-[11px] text-muted-foreground block">
                                de {totals.totalRegistros} registros
                            </span>
                        )}
                    </div>
                </div>

                <div className="p-4 bg-card border rounded-xl shadow-xs flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                        <Package className="w-6 h-6" />
                    </div>
                    <div>
                        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">Unidades Mermadas</span>
                        <span className="text-2xl font-bold text-amber-600 dark:text-amber-400">{formatQuantity(totals.totalUnidades)}</span>
                    </div>
                </div>

                <div className="p-4 bg-card border rounded-xl shadow-xs flex items-center gap-4">
                    <div className="w-12 h-12 rounded-xl bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                        <DollarSign className="w-6 h-6" />
                    </div>
                    <div>
                        <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider block">Costo Total Estimado</span>
                        <span className="text-2xl font-bold text-red-600 dark:text-red-400">{formatCurrency(totals.totalCosto)}</span>
                    </div>
                </div>
            </div>

            {/* Filtros */}
            <div className="flex flex-wrap items-center gap-3">
                {/* Search */}
                <div className="relative flex-1 min-w-[200px] max-w-sm">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
                    <input
                        type="text"
                        placeholder="Buscar por producto, código o motivo..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="w-full pl-9 pr-4 py-2 bg-card border rounded-lg text-sm outline-none focus:ring-2 focus:ring-primary/20 transition-all"
                    />
                </div>

                {/* Filtro por Producto (Solo productos en mermas) */}
                <div className="w-full sm:w-64 min-w-[200px]">
                    <SearchableSelect
                        value={selectedProducto === 'all' ? 'all' : String(selectedProducto)}
                        onChange={(val) => setSelectedProducto(!val || val === 'all' ? 'all' : Number(val))}
                        options={mermaProductFilterOptions}
                        placeholder="Todos los Productos"
                        searchPlaceholder="Escriba código o nombre de producto..."
                    />
                </div>

                {/* Filtro por Marca */}
                <div className="flex items-center gap-2 bg-card border rounded-lg px-3 py-2 shadow-sm text-sm">
                    <Tag className="w-4 h-4 text-muted-foreground shrink-0" />
                    <select
                        value={selectedMarca}
                        onChange={(e) => setSelectedMarca(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                        className="bg-transparent border-none outline-none font-medium cursor-pointer"
                    >
                        <option value="all" className="bg-background text-foreground">Todas las Marcas</option>
                        {marcas?.map(m => (
                            <option key={m.id} value={m.id} className="bg-background text-foreground">{m.nombre}</option>
                        ))}
                    </select>
                </div>

                {/* Filtro por Línea */}
                <div className="flex items-center gap-2 bg-card border rounded-lg px-3 py-2 shadow-sm text-sm">
                    <Filter className="w-4 h-4 text-muted-foreground shrink-0" />
                    <select
                        value={selectedLinea}
                        onChange={(e) => setSelectedLinea(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                        className="bg-transparent border-none outline-none font-medium cursor-pointer"
                    >
                        <option value="all" className="bg-background text-foreground">Todas las Líneas</option>
                        {lineas?.map(l => (
                            <option key={l.id} value={l.id} className="bg-background text-foreground">{l.nombre}</option>
                        ))}
                    </select>
                </div>

                {/* Filtro por Grupo */}
                <div className="flex items-center gap-2 bg-card border rounded-lg px-3 py-2 shadow-sm text-sm">
                    <Layers className="w-4 h-4 text-muted-foreground shrink-0" />
                    <select
                        value={selectedGrupo}
                        onChange={(e) => setSelectedGrupo(e.target.value === 'all' ? 'all' : Number(e.target.value))}
                        className="bg-transparent border-none outline-none font-medium cursor-pointer"
                    >
                        <option value="all" className="bg-background text-foreground">Todos los Grupos</option>
                        {grupos?.map(g => (
                            <option key={g.id} value={g.id} className="bg-background text-foreground">{g.nombre}</option>
                        ))}
                    </select>
                </div>

                {/* Filtro por Motivo */}
                <div className="flex items-center gap-2 bg-card border rounded-lg px-3 py-2 shadow-sm text-sm">
                    <AlertOctagon className="w-4 h-4 text-muted-foreground shrink-0" />
                    <select
                        value={selectedMotivo}
                        onChange={(e) => setSelectedMotivo(e.target.value)}
                        className="bg-transparent border-none outline-none font-medium cursor-pointer"
                    >
                        <option value="all" className="bg-background text-foreground">Todos los Motivos</option>
                        <option value="Devolución" className="bg-background text-foreground">Devolución de Cliente (Descarte)</option>
                        <option value="Vencimiento" className="bg-background text-foreground">Vencimiento / Caducidad</option>
                        <option value="Deterioro" className="bg-background text-foreground">Deterioro / Daño físico</option>
                        <option value="Rotura" className="bg-background text-foreground">Rotura / Avería</option>
                        <option value="Pérdida" className="bg-background text-foreground">Pérdida / Extravío</option>
                        <option value="Defecto" className="bg-background text-foreground">Defecto de fábrica</option>
                        <option value="Otro" className="bg-background text-foreground">Otro</option>
                    </select>
                </div>

                {/* Filtro Fecha Desde */}
                <div className="flex items-center gap-2 bg-card border rounded-lg px-3 py-2 shadow-sm text-sm">
                    <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
                    <span className="text-xs text-muted-foreground font-medium">Desde:</span>
                    <input
                        type="date"
                        value={fechaDesde}
                        onChange={(e) => setFechaDesde(e.target.value)}
                        className="bg-transparent border-none outline-none font-medium cursor-pointer text-sm"
                    />
                </div>

                {/* Filtro Fecha Hasta (Fecha de corte) */}
                <div className="flex items-center gap-2 bg-card border rounded-lg px-3 py-2 shadow-sm text-sm" title="Fecha de corte (incluye todas las mermas hasta esta fecha)">
                    <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
                    <span className="text-xs text-muted-foreground font-medium">Corte hasta:</span>
                    <input
                        type="date"
                        value={fechaHasta}
                        onChange={(e) => setFechaHasta(e.target.value)}
                        className="bg-transparent border-none outline-none font-medium cursor-pointer text-sm"
                    />
                </div>

                {/* Limpiar Filtros */}
                {hasActiveFilters && (
                    <button
                        type="button"
                        onClick={() => {
                            setSelectedProducto('all');
                            setSelectedLinea('all');
                            setSelectedMarca('all');
                            setSelectedGrupo('all');
                            setSelectedMotivo('all');
                            setFechaDesde('');
                            setFechaHasta('');
                            setSearchTerm('');
                        }}
                        className="px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-accent border rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                        title="Limpiar filtros"
                    >
                        <X className="w-3.5 h-3.5" />
                        <span>Limpiar</span>
                    </button>
                )}
            </div>

            {/* Selector de Vista: Detalle vs Consolidado por Producto */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex items-center p-1 bg-muted/60 border rounded-xl gap-1">
                    <button
                        type="button"
                        onClick={() => setViewMode('detalle')}
                        className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            viewMode === 'detalle'
                                ? 'bg-background text-primary shadow-sm border border-border/60'
                                : 'text-muted-foreground hover:text-foreground'
                        }`}
                    >
                        <List className="w-3.5 h-3.5" />
                        <span>Historial Detallado</span>
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-muted text-muted-foreground font-mono">
                            {filteredMermas.length}
                        </span>
                    </button>
                    <button
                        type="button"
                        onClick={() => setViewMode('consolidado')}
                        className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                            viewMode === 'consolidado'
                                ? 'bg-background text-primary shadow-sm border border-border/60'
                                : 'text-muted-foreground hover:text-foreground'
                        }`}
                    >
                        <Table2 className="w-3.5 h-3.5" />
                        <span>Consolidado por Producto (Motivos en Columnas)</span>
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-primary/10 text-primary font-mono">
                            {consolidatedMermas.length}
                        </span>
                    </button>
                </div>

                {viewMode === 'consolidado' && (
                    <span className="text-xs text-muted-foreground">
                        {fechaHasta
                            ? <>Consolidado sin duplicados al corte <strong className="text-foreground">{fechaHasta.split('-').reverse().join('/')}</strong></>
                            : 'Consolidado sin duplicados (1 fila por producto, motivos separados en columnas)'}
                    </span>
                )}
            </div>

            {/* Tabla */}
            <div className="bg-card border rounded-lg shadow-sm overflow-hidden flex flex-col">
                <div className="overflow-x-auto">
                    {viewMode === 'consolidado' ? (
                        <table className="w-full text-left border-collapse min-w-[900px]">
                            <thead>
                                <tr className="bg-muted/50 border-b">
                                    <th className="p-3.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground w-12 text-center">#</th>
                                    <th className="p-3.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Código</th>
                                    <th className="p-3.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Producto</th>
                                    <th className="p-3.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Marca</th>
                                    {!selectedSucursal && <th className="p-3.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Sucursal</th>}
                                    {activeMotivoColumns.map(mc => (
                                        <th key={mc.key} className="p-3.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground text-center whitespace-nowrap">
                                            {mc.label}
                                        </th>
                                    ))}
                                    <th className="p-3.5 text-xs font-bold uppercase tracking-wider text-destructive text-center whitespace-nowrap bg-destructive/5">
                                        Total Merma
                                    </th>
                                    <th className="p-3.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground text-right whitespace-nowrap">Costo Unit.</th>
                                    <th className="p-3.5 text-xs font-semibold uppercase tracking-wider text-muted-foreground text-right whitespace-nowrap">Total Bs</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y">
                                {isLoading ? (
                                    <tr>
                                        <td colSpan={7 + (!selectedSucursal ? 1 : 0) + activeMotivoColumns.length} className="p-8 text-center text-muted-foreground animate-pulse">
                                            Cargando consolidado de mermas...
                                        </td>
                                    </tr>
                                ) : paginatedConsolidated.length === 0 ? (
                                    <tr>
                                        <td colSpan={7 + (!selectedSucursal ? 1 : 0) + activeMotivoColumns.length} className="p-8 text-center text-muted-foreground">
                                            No se encontraron productos con mermas vigentes para los filtros seleccionados.
                                        </td>
                                    </tr>
                                ) : paginatedConsolidated.map((row, index) => (
                                    <tr key={row.key} className="hover:bg-accent/30 transition-colors">
                                        <td className="p-3.5 text-xs font-mono text-muted-foreground text-center">
                                            {(currentPage - 1) * itemsPerPage + index + 1}
                                        </td>
                                        <td className="p-3.5 text-xs font-mono font-semibold text-primary whitespace-nowrap">
                                            {row.codigo}
                                        </td>
                                        <td className="p-3.5">
                                            <div className="flex flex-col">
                                                <span className="text-sm font-medium text-foreground">{row.productoNombre}</span>
                                                {row.registrosCount > 1 && (
                                                    <span className="text-[10px] text-muted-foreground">
                                                        {row.registrosCount} registros agrupados
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-3.5">
                                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-muted text-foreground">
                                                {row.marcaNombre}
                                            </span>
                                        </td>
                                        {!selectedSucursal && (
                                            <td className="p-3.5 text-xs">
                                                <div className="font-medium text-foreground">{row.sucursalNombre}</div>
                                                <div className="text-muted-foreground">{row.ciudadNombre}</div>
                                            </td>
                                        )}
                                        {activeMotivoColumns.map(mc => {
                                            const val = row.porMotivo[mc.key] || 0;
                                            return (
                                                <td key={mc.key} className="p-3.5 text-center font-mono text-xs">
                                                    {val > 0 ? (
                                                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-700 dark:text-amber-300 font-bold">
                                                            {formatQuantity(val)}
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted-foreground/40">-</span>
                                                    )}
                                                </td>
                                            );
                                        })}
                                        <td className="p-3.5 text-center font-mono bg-destructive/5">
                                            <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-destructive/15 text-destructive rounded-full text-xs font-extrabold">
                                                {formatQuantity(row.totalCantidad)} {row.unidadMedida}
                                            </span>
                                        </td>
                                        <td className="p-3.5 text-right text-xs font-mono text-muted-foreground whitespace-nowrap">
                                            {formatCurrency(row.costoUnitario)}
                                        </td>
                                        <td className="p-3.5 text-right text-sm font-bold text-destructive font-mono whitespace-nowrap">
                                            {formatCurrency(row.totalCosto)}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                            {consolidatedMermas.length > 0 && (
                                <tfoot>
                                    <tr className="bg-muted/60 font-bold border-t-2 text-xs">
                                        <td colSpan={4 + (!selectedSucursal ? 1 : 0)} className="p-3.5 text-left uppercase tracking-wider font-black text-foreground">
                                            TOTALES ({consolidatedTotals.totalProductos} productos)
                                        </td>
                                        {activeMotivoColumns.map(mc => (
                                            <td key={mc.key} className="p-3.5 text-center font-mono font-black text-foreground">
                                                {formatQuantity(consolidatedTotals.porMotivo[mc.key] || 0)}
                                            </td>
                                        ))}
                                        <td className="p-3.5 text-center font-mono font-black text-destructive bg-destructive/10">
                                            {formatQuantity(consolidatedTotals.totalCantidad)}
                                        </td>
                                        <td className="p-3.5 text-right text-muted-foreground">-</td>
                                        <td className="p-3.5 text-right font-mono font-black text-destructive whitespace-nowrap">
                                            {formatCurrency(consolidatedTotals.totalCosto)}
                                        </td>
                                    </tr>
                                </tfoot>
                            )}
                        </table>
                    ) : (
                    <table className="w-full text-left border-collapse min-w-[1000px]">
                        <thead>
                            <tr className="bg-muted/50 border-b">
                                <th className="p-4 text-sm font-semibold text-muted-foreground w-14">#</th>
                                <th className="p-4 text-sm font-semibold text-muted-foreground">Fecha / Hora</th>
                                <th className="p-4 text-sm font-semibold text-muted-foreground">Producto</th>
                                <th className="p-4 text-sm font-semibold text-muted-foreground">Marca</th>
                                {!selectedSucursal && <th className="p-4 text-sm font-semibold text-muted-foreground">Sucursal / Ciudad</th>}
                                <th className="p-4 text-sm font-semibold text-muted-foreground text-center">Cant. Mermada</th>
                                <th className="p-4 text-sm font-semibold text-muted-foreground text-right">Costo Unit.</th>
                                <th className="p-4 text-sm font-semibold text-muted-foreground text-right">Total Bs</th>
                                <th className="p-4 text-sm font-semibold text-muted-foreground">Motivo</th>
                                <th className="p-4 text-sm font-semibold text-muted-foreground text-right w-36">Acciones</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y">
                            {isLoading ? (
                                <tr>
                                    <td colSpan={9 + (!selectedSucursal ? 1 : 0)} className="p-8 text-center text-muted-foreground animate-pulse">
                                        Cargando inventario de mermas...
                                    </td>
                                </tr>
                            ) : paginatedMermas.length === 0 ? (
                                <tr>
                                    <td colSpan={9 + (!selectedSucursal ? 1 : 0)} className="p-8 text-center text-muted-foreground">
                                        No se encontraron registros de mermas con los filtros aplicados.
                                    </td>
                                </tr>
                            ) : paginatedMermas.map((m, index) => {
                                const cant = Math.abs(Number(m.cantidad) || 0);
                                const costo = getCostoUnitario(m);
                                const total = cant * costo;
                                const suc = m.inventario?.sucursal as any;

                                return (
                                    <tr key={m.id} className="hover:bg-accent/30 transition-colors group">
                                        <td className="p-4 text-sm font-mono text-muted-foreground">
                                            {(currentPage - 1) * itemsPerPage + index + 1}
                                        </td>
                                        <td className="p-4 text-xs font-mono text-muted-foreground whitespace-nowrap">
                                            {formatDateTime(m.creadoEn)}
                                        </td>
                                        <td className="p-4">
                                            <div className="flex flex-col">
                                                <span className="text-sm font-medium">{m.inventario?.producto?.nombre}</span>
                                                <span className="text-xs font-mono text-muted-foreground">Código: {m.inventario?.producto?.codigo || '-'}</span>
                                            </div>
                                        </td>
                                        <td className="p-4">
                                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-muted text-foreground">
                                                {getMarcaNombre(m.inventario?.producto)}
                                            </span>
                                        </td>
                                        {!selectedSucursal && (
                                            <td className="p-4">
                                                <div className="flex flex-col">
                                                    <span className="text-sm font-medium">{suc?.nombre || 'Sucursal Principal'}</span>
                                                    <span className="text-xs text-muted-foreground">{suc?.ciudad?.nombre || '-'}</span>
                                                </div>
                                            </td>
                                        )}
                                        <td className="p-4 text-center">
                                            {cant === 0 ? (
                                                <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20 rounded-full text-xs font-bold" title="Reintegrado totalmente al inventario vendible">
                                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                                    0 {m.inventario?.producto?.unidadMedida || 'u.'} (Reintegrado)
                                                </span>
                                            ) : (
                                                <div className="flex flex-col items-center gap-1">
                                                    <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-destructive/10 text-destructive rounded-full text-xs font-bold">
                                                        <AlertOctagon className="w-3 h-3" />
                                                        -{formatQuantity(cant)} {m.inventario?.producto?.unidadMedida || 'u.'}
                                                    </span>
                                                    {m.observaciones?.includes('Reingreso a Stock') && (
                                                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 bg-blue-500/10 text-blue-600 dark:text-blue-400 rounded text-[10px] font-semibold" title="Parte de esta merma ya fue reintegrada al stock">
                                                            <RotateCcw className="w-2.5 h-2.5" /> Reingreso parcial
                                                        </span>
                                                    )}
                                                </div>
                                            )}
                                        </td>
                                        <td className="p-4 text-right text-xs font-mono">
                                            {formatCurrency(costo)}
                                        </td>
                                        <td className="p-4 text-right text-sm font-bold text-destructive font-mono">
                                            {formatCurrency(total)}
                                        </td>
                                        <td className="p-4 max-w-[220px]">
                                            <div className="flex flex-col gap-0.5">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    {m.tipo === 'MERMA_DESCARTE' && (
                                                        <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-300 dark:border-purple-800 shrink-0">
                                                            Devolución
                                                        </span>
                                                    )}
                                                    <span className="text-xs font-semibold text-foreground truncate" title={m.motivo}>
                                                        {m.motivo || 'Merma'}
                                                    </span>
                                                </div>
                                                {m.observaciones && (
                                                    <span className="text-[11px] text-muted-foreground truncate" title={m.observaciones}>
                                                        {m.observaciones}
                                                    </span>
                                                )}
                                            </div>
                                        </td>
                                        <td className="p-4 text-right">
                                            <div className="flex justify-end gap-1.5">
                                                <button
                                                    onClick={() => setSelectedMerma(m)}
                                                    className="px-2.5 py-1.5 bg-card border hover:border-primary/50 text-foreground rounded-lg text-xs font-semibold transition-all flex items-center gap-1 shadow-sm cursor-pointer"
                                                    title="Ver Detalle de Merma"
                                                >
                                                    <Eye className="w-3.5 h-3.5 text-primary" />
                                                </button>
                                                {canEditarMerma && (
                                                    <button
                                                        onClick={() => {
                                                            const cantMerma = Math.abs(Number(m.cantidad) || 0);
                                                            const esHistorica = isMermaHistoricaDoc(m.numeroDocumento);
                                                            setEditingMerma({
                                                                id: m.id,
                                                                numeroDocumento: m.numeroDocumento || '',
                                                                esHistorica,
                                                                productName: m.inventario?.producto?.nombre || '',
                                                                productCode: m.inventario?.producto?.codigo || '',
                                                                sucursalName: (m.inventario?.sucursal as any)?.nombre || 'Sucursal Principal',
                                                                cantidadActual: cantMerma,
                                                                cantidadEditStr: String(cantMerma),
                                                                unidadMedida: m.inventario?.producto?.unidadMedida || 'u.',
                                                                stockActualInventario: Number(m.inventario?.stockActual || 0),
                                                                motivo: m.motivo || 'Vencimiento / Caducidad',
                                                                observaciones: m.observaciones || '',
                                                                reintegrarStock: false,
                                                                cantidadReintegrarStr: cantMerma > 0 ? (cantMerma <= 1 ? String(cantMerma) : '1') : '0',
                                                                motivoReingreso: 'Venta especial de producto dañado / vencido con descuento'
                                                            });
                                                        }}
                                                        className="px-2.5 py-1.5 bg-card border hover:border-amber-500/50 text-foreground rounded-lg text-xs font-semibold transition-all flex items-center gap-1 shadow-sm cursor-pointer"
                                                        title="Editar Merma / Reintegrar al Stock"
                                                    >
                                                        <Edit className="w-3.5 h-3.5 text-amber-500" />
                                                    </button>
                                                )}
                                                {canEliminarMerma && (
                                                    <button
                                                        onClick={() => setDeletingMerma(m)}
                                                        className="px-2.5 py-1.5 bg-card border hover:border-red-500/50 text-foreground rounded-lg text-xs font-semibold transition-all flex items-center gap-1 shadow-sm cursor-pointer"
                                                        title="Eliminar Merma y Revertir Stock"
                                                    >
                                                        <Trash2 className="w-3.5 h-3.5 text-red-500" />
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                    )}
                </div>

                {totalPages > 1 && (
                    <div className="flex items-center justify-between p-4 border-t bg-muted/20">
                        <span className="text-sm text-muted-foreground">
                            Mostrando {((currentPage - 1) * itemsPerPage) + 1} a {Math.min(currentPage * itemsPerPage, totalItemsInActiveView)} de {totalItemsInActiveView} {viewMode === 'consolidado' ? 'productos' : 'registros'}
                        </span>
                        <div className="flex items-center gap-2">
                            <button onClick={() => setCurrentPage(p => Math.max(1, p - 1))} disabled={currentPage === 1} className="p-2 border rounded-lg hover:bg-accent disabled:opacity-50 transition-colors cursor-pointer"><ChevronLeft className="w-4 h-4" /></button>
                            <span className="text-sm font-medium px-2">Página {currentPage} de {totalPages}</span>
                            <button onClick={() => setCurrentPage(p => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} className="p-2 border rounded-lg hover:bg-accent disabled:opacity-50 transition-colors cursor-pointer"><ChevronRight className="w-4 h-4" /></button>
                        </div>
                    </div>
                )}
            </div>

            {/* Modal Detalle de Merma */}
            <Modal
                isOpen={!!selectedMerma}
                onClose={() => setSelectedMerma(null)}
                title={
                    <span className="flex items-center gap-2 text-destructive font-bold">
                        <AlertOctagon className="w-6 h-6 text-destructive" />
                        Detalle de Registro de Merma
                    </span>
                }
            >
                {selectedMerma && (
                    <div className="space-y-6">
                        <div className="p-4 bg-muted/50 rounded-xl space-y-2 border">
                            <div className="text-xs text-muted-foreground font-medium uppercase tracking-wider">Producto Afectado</div>
                            <div className="text-lg font-bold">{selectedMerma.inventario?.producto?.nombre}</div>
                            <div className="flex flex-wrap gap-4 pt-2 border-t mt-2 text-xs text-muted-foreground">
                                <div>Código: <span className="font-mono font-bold text-foreground">{selectedMerma.inventario?.producto?.codigo || '-'}</span></div>
                                <div>Marca: <span className="font-bold text-foreground">{getMarcaNombre(selectedMerma.inventario?.producto)}</span></div>
                                <div>Línea: <span className="font-bold text-foreground">{getLineaNombre(selectedMerma.inventario?.producto)}</span></div>
                            </div>
                        </div>

                        <div className="grid grid-cols-2 gap-4">
                            <div className="p-3 border rounded-xl bg-card">
                                <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">Cantidad en Merma</span>
                                {Math.abs(selectedMerma.cantidad) === 0 ? (
                                    <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-1">
                                        <CheckCircle2 className="w-4 h-4" /> 0 {selectedMerma.inventario?.producto?.unidadMedida || 'u.'} (Reintegrado)
                                    </span>
                                ) : (
                                    <span className="text-lg font-bold text-destructive">
                                        {formatQuantity(Math.abs(selectedMerma.cantidad))} {selectedMerma.inventario?.producto?.unidadMedida || 'u.'}
                                    </span>
                                )}
                            </div>
                            <div className="p-3 border rounded-xl bg-card">
                                <span className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider block">Pérdida Total Estimada</span>
                                <span className="text-lg font-bold text-red-600 dark:text-red-400">
                                    {formatCurrency(Math.abs(selectedMerma.cantidad) * getCostoUnitario(selectedMerma))}
                                </span>
                            </div>
                        </div>

                        <div className="space-y-3 bg-muted/30 p-4 rounded-xl border text-sm">
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Fecha y Hora:</span>
                                <span className="font-mono font-medium">{formatDateTime(selectedMerma.creadoEn)}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Sucursal:</span>
                                <span className="font-medium">
                                    {(selectedMerma.inventario?.sucursal as any)?.nombre} ({(selectedMerma.inventario?.sucursal as any)?.ciudad?.nombre})
                                </span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Motivo:</span>
                                <span className="font-bold text-destructive">{selectedMerma.motivo || 'Merma de Stock'}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Registrado por:</span>
                                <span className="font-semibold">{getUsuarioNombre(selectedMerma)}</span>
                            </div>
                            {selectedMerma.observaciones && (
                                <div className="pt-2 border-t mt-2">
                                    <span className="text-muted-foreground block mb-1">Observaciones / Justificación:</span>
                                    <p className="p-2.5 bg-background border rounded-lg text-xs italic text-foreground whitespace-pre-wrap">
                                        {selectedMerma.observaciones}
                                    </p>
                                </div>
                            )}
                        </div>

                        <div className="flex justify-end pt-4 border-t">
                            <button
                                type="button"
                                onClick={() => setSelectedMerma(null)}
                                className="px-5 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:opacity-90 transition-all cursor-pointer"
                            >
                                Cerrar
                            </button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* Modal para Crear Merma */}
            <Modal
                isOpen={isCreateOpen}
                onClose={() => setIsCreateOpen(false)}
                title={
                    <span className="flex items-center gap-2 text-primary font-bold">
                        <AlertOctagon className="w-6 h-6 text-primary/80" />
                        Registrar Nueva Merma de Inventario
                    </span>
                }
            >
                <div className="space-y-5">
                    <div className="space-y-1">
                        <label className="text-sm font-medium block">Seleccionar Producto en Inventario</label>
                        <SearchableSelect
                            value={selectedInventoryId}
                            onChange={(val) => setSelectedInventoryId(val ? Number(val) : '')}
                            options={inventoryOptions}
                            placeholder="Buscar producto por nombre o código..."
                            searchPlaceholder="Escriba código o nombre de producto..."
                        />
                    </div>

                    {selectedInvItem && (
                        <div className="p-3 bg-muted/40 rounded-lg border text-xs space-y-1">
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Stock Actual:</span>
                                <span className="font-bold text-primary">{formatQuantity(selectedInvItem.stockActual)} {selectedInvItem.producto?.unidadMedida}</span>
                            </div>
                            <div className="flex justify-between">
                                <span className="text-muted-foreground">Sucursal:</span>
                                <span className="font-medium">{(selectedInvItem.sucursal as any)?.nombre}</span>
                            </div>
                        </div>
                    )}

                    <div>
                        <label className="text-sm font-medium block mb-1">Cantidad a Mermar</label>
                        <input
                            type="number"
                            min="1"
                            max={selectedInvItem ? Number(selectedInvItem.stockActual) : undefined}
                            step="any"
                            value={cantidadMermaStr}
                            onChange={(e) => setCantidadMermaStr(e.target.value)}
                            className="w-full p-3 border rounded-xl bg-background text-lg font-bold focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all text-center"
                            placeholder="Ej: 3"
                            disabled={!selectedInvItem}
                        />
                        {selectedInvItem && cantidadToCreate > Number(selectedInvItem.stockActual) && (
                            <p className="text-xs text-destructive font-semibold mt-1">
                                La cantidad no puede superar el stock actual ({selectedInvItem.stockActual}).
                            </p>
                        )}
                    </div>

                    <div>
                        <label className="text-sm font-medium block mb-1">Motivo de la Merma</label>
                        <select
                            value={motivoMerma}
                            onChange={(e) => setMotivoMerma(e.target.value)}
                            className="w-full p-2.5 border rounded-lg bg-background text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary cursor-pointer"
                        >
                            <option value="Vencimiento / Caducidad">Vencimiento / Caducidad</option>
                            <option value="Deterioro / Daño físico">Deterioro / Daño físico</option>
                            <option value="Rotura / Avería">Rotura / Avería</option>
                            <option value="Pérdida / Extravío">Pérdida / Extravío</option>
                            <option value="Defecto de fábrica">Defecto de fábrica</option>
                            <option value="Otro">Otro motivo</option>
                        </select>
                    </div>

                    <div>
                        <label className="text-sm font-medium block mb-1 text-muted-foreground">Observaciones (Opcional)</label>
                        <textarea
                            value={observacionesMerma}
                            onChange={(e) => setObservacionesMerma(e.target.value)}
                            className="w-full p-3 border rounded-lg bg-background text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all resize-none min-h-[75px]"
                            placeholder="Explique el detalle de la merma o lote afectado..."
                        />
                    </div>

                    <div className="flex justify-end space-x-3 pt-4 border-t">
                        <button
                            type="button"
                            onClick={() => setIsCreateOpen(false)}
                            className="flex items-center gap-2 px-5 py-2.5 border rounded-lg text-sm font-semibold hover:bg-accent transition-all shadow-sm cursor-pointer"
                        >
                            <X className="w-4 h-4" /> Cancelar
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                if (selectedInventoryId && cantidadToCreate > 0) {
                                    createMermaMutation.mutate({
                                        id: Number(selectedInventoryId),
                                        cantidad: cantidadToCreate,
                                        motivo: motivoMerma,
                                        observaciones: observacionesMerma
                                    });
                                }
                            }}
                            disabled={!selectedInventoryId || !cantidadToCreate || (selectedInvItem ? cantidadToCreate > Number(selectedInvItem.stockActual) : true) || createMermaMutation.isPending}
                            className="flex items-center gap-2 px-5 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:opacity-90 transition-all shadow-sm cursor-pointer disabled:opacity-50"
                        >
                            <Check className="w-4 h-4" /> {createMermaMutation.isPending ? 'Registrando...' : 'Registrar Merma'}
                        </button>
                    </div>
                </div>
            </Modal>

            {/* Modal Editar Merma */}
            <Modal
                isOpen={!!editingMerma}
                onClose={() => setEditingMerma(null)}
                title={
                    <span className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-bold">
                        <Edit className="w-6 h-6" />
                        Editar Registro de Merma
                    </span>
                }
            >
                {editingMerma && (
                    <div className="space-y-5">
                        {/* Cabecera del producto */}
                        <div className="p-4 bg-muted/50 rounded-xl space-y-2 border">
                            <div className="flex justify-between items-start gap-2">
                                <div>
                                    <span className="text-xs text-muted-foreground font-medium uppercase tracking-wider block">Producto</span>
                                    <span className="text-base font-bold text-foreground">{editingMerma.productName}</span>
                                    {editingMerma.productCode && (
                                        <span className="text-xs font-mono text-muted-foreground block">Código: {editingMerma.productCode}</span>
                                    )}
                                </div>
                                <div className="text-right">
                                    <span className="text-xs text-muted-foreground font-medium block">Sucursal</span>
                                    <span className="text-xs font-semibold text-foreground">{editingMerma.sucursalName}</span>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2 pt-2 border-t mt-2">
                                <div className="p-2 bg-background/60 rounded-lg border text-xs">
                                    <span className="text-muted-foreground block">Cantidad en Merma:</span>
                                    <span className="font-bold text-destructive">
                                        {formatQuantity(editingMerma.cantidadActual)} {editingMerma.unidadMedida}
                                    </span>
                                </div>
                                <div className="p-2 bg-background/60 rounded-lg border text-xs">
                                    <span className="text-muted-foreground block">Stock Vendible en Sucursal:</span>
                                    <span className="font-bold text-primary">
                                        {formatQuantity(editingMerma.stockActualInventario)} {editingMerma.unidadMedida}
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Opción de Edición de Cantidad (Solo Merma Histórica) o Reintegrar al Stock (Merma Operativa) */}
                        {editingMerma.esHistorica ? (
                            <div className="p-4 rounded-xl border bg-amber-500/10 border-amber-500/30 space-y-3">
                                <div className="flex items-start justify-between gap-2">
                                    <div>
                                        <span className="text-sm font-bold text-foreground flex items-center gap-1.5">
                                            <History className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                                            Corregir Cantidad (Merma Histórica)
                                        </span>
                                        <p className="text-xs text-muted-foreground mt-0.5">
                                            Registro histórico <span className="font-mono font-semibold text-foreground">{editingMerma.numeroDocumento}</span>. Al modificar la cantidad solo se actualiza esta merma <strong>sin tocar el stock actual del inventario</strong>.
                                        </p>
                                    </div>
                                </div>
                                <div className="space-y-1">
                                    <label className="text-xs font-semibold text-foreground block">
                                        Nueva cantidad de merma:
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="number"
                                            min="0.01"
                                            step="any"
                                            value={editingMerma.cantidadEditStr}
                                            onChange={(e) => setEditingMerma({ ...editingMerma, cantidadEditStr: e.target.value })}
                                            className={`w-full p-2.5 border rounded-lg bg-background text-base font-bold outline-none focus:ring-2 ${
                                                !editingMerma.cantidadEditStr || Number(editingMerma.cantidadEditStr) <= 0
                                                    ? 'border-red-500 ring-2 ring-red-500/30 focus:border-red-500 focus:ring-red-500/30'
                                                    : 'focus:ring-amber-500/20 focus:border-amber-500'
                                            }`}
                                            placeholder="Ej: 3"
                                        />
                                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                                            {editingMerma.unidadMedida}
                                        </span>
                                    </div>
                                    {(!editingMerma.cantidadEditStr || Number(editingMerma.cantidadEditStr) <= 0) && (
                                        <div className="mt-2 p-2.5 rounded-lg bg-red-600 text-white text-xs font-bold flex items-center gap-2 shadow-sm">
                                            <AlertTriangle className="w-4 h-4 shrink-0 text-white" />
                                            <span>Debe ingresar una cantidad mayor a 0.</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : editingMerma.cantidadActual > 0 ? (
                            <div className={`p-4 rounded-xl border transition-all ${
                                editingMerma.reintegrarStock 
                                    ? 'bg-emerald-500/10 border-emerald-500/30' 
                                    : 'bg-muted/30 border-dashed border-border'
                            }`}>
                                <label className="flex items-start gap-3 cursor-pointer">
                                    <input
                                        type="checkbox"
                                        checked={editingMerma.reintegrarStock}
                                        onChange={(e) => setEditingMerma({ ...editingMerma, reintegrarStock: e.target.checked })}
                                        className="mt-1 w-4 h-4 text-emerald-600 rounded focus:ring-emerald-500 cursor-pointer"
                                    />
                                    <div className="flex-1">
                                        <span className="text-sm font-bold text-foreground flex items-center gap-1.5">
                                            <RotateCcw className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                                            Reintegrar producto a Inventario (Stock para Venta)
                                        </span>
                                        <p className="text-xs text-muted-foreground mt-0.5">
                                            Habilite esta opción si un cliente desea adquirir el producto (por ej. con descuento especial por daño físico o vencimiento). Las unidades reintegradas volverán al inventario para poder venderse.
                                        </p>
                                    </div>
                                </label>

                                {editingMerma.reintegrarStock && (
                                    <div className="mt-4 pt-4 border-t border-emerald-500/20 space-y-4">
                                        <div className="space-y-1">
                                            <div className="flex justify-between items-center text-xs">
                                                <label className="font-semibold text-foreground">Cantidad a devolver al inventario vendible:</label>
                                                <button
                                                    type="button"
                                                    onClick={() => setEditingMerma({ ...editingMerma, cantidadReintegrarStr: String(editingMerma.cantidadActual) })}
                                                    className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
                                                >
                                                    Devolver todo ({editingMerma.cantidadActual} {editingMerma.unidadMedida})
                                                </button>
                                            </div>
                                            <div className="relative">
                                                <input
                                                    type="number"
                                                    min="0.01"
                                                    max={editingMerma.cantidadActual}
                                                    step="any"
                                                    value={editingMerma.cantidadReintegrarStr}
                                                    onChange={(e) => setEditingMerma({ ...editingMerma, cantidadReintegrarStr: e.target.value })}
                                                    className={`w-full p-2.5 border rounded-lg bg-background text-base font-bold outline-none focus:ring-2 ${
                                                        Number(editingMerma.cantidadReintegrarStr) > editingMerma.cantidadActual ||
                                                        Number(editingMerma.cantidadReintegrarStr) <= 0 ||
                                                        !editingMerma.cantidadReintegrarStr
                                                            ? 'border-red-500 ring-2 ring-red-500/30 focus:border-red-500 focus:ring-red-500/30'
                                                            : 'focus:ring-emerald-500/20 focus:border-emerald-500'
                                                    }`}
                                                    placeholder="Cantidad a devolver..."
                                                />
                                                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-semibold text-muted-foreground">
                                                    {editingMerma.unidadMedida}
                                                </span>
                                            </div>
                                            {Number(editingMerma.cantidadReintegrarStr) > editingMerma.cantidadActual && (
                                                <div className="mt-2 p-3 rounded-lg bg-red-600 text-white text-sm font-bold flex items-center gap-2.5 shadow-sm">
                                                    <AlertTriangle className="w-5 h-5 shrink-0 text-white" />
                                                    <span>
                                                        La cantidad no puede superar las {editingMerma.cantidadActual} {editingMerma.unidadMedida} mermadas.
                                                    </span>
                                                </div>
                                            )}
                                            {(Number(editingMerma.cantidadReintegrarStr) <= 0 || !editingMerma.cantidadReintegrarStr) && (
                                                <div className="mt-2 p-3 rounded-lg bg-red-600 text-white text-sm font-bold flex items-center gap-2.5 shadow-sm">
                                                    <AlertTriangle className="w-5 h-5 shrink-0 text-white" />
                                                    <span>Debe ingresar una cantidad mayor a 0.</span>
                                                </div>
                                            )}
                                        </div>

                                        <div>
                                            <label className="text-xs font-semibold block mb-1 text-foreground">Motivo del reingreso / acuerdo con cliente:</label>
                                            <input
                                                type="text"
                                                value={editingMerma.motivoReingreso}
                                                onChange={(e) => setEditingMerma({ ...editingMerma, motivoReingreso: e.target.value })}
                                                className="w-full p-2.5 border rounded-lg bg-background text-sm focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 outline-none"
                                                placeholder="Ej: Cliente compra producto dañado/vencido con descuento acordado..."
                                            />
                                        </div>

                                        {/* Vista previa de stock resultante */}
                                        {Number(editingMerma.cantidadReintegrarStr) > 0 && Number(editingMerma.cantidadReintegrarStr) <= editingMerma.cantidadActual && (
                                            <div className="p-3 bg-background/90 border rounded-lg text-xs space-y-1.5">
                                                <div className="flex justify-between">
                                                    <span className="text-muted-foreground">Merma restante:</span>
                                                    <span className="font-bold text-amber-600 dark:text-amber-400">
                                                        {formatQuantity(Math.max(0, editingMerma.cantidadActual - Number(editingMerma.cantidadReintegrarStr)))} {editingMerma.unidadMedida}
                                                    </span>
                                                </div>
                                                <div className="flex justify-between">
                                                    <span className="text-muted-foreground">Nuevo stock vendible en sucursal:</span>
                                                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                                                        {formatQuantity(editingMerma.stockActualInventario + Number(editingMerma.cantidadReintegrarStr))} {editingMerma.unidadMedida} (Disponible en /ventas)
                                                    </span>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="p-3 bg-emerald-500/10 border border-emerald-500/20 rounded-xl text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
                                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
                                <span>Esta merma ya fue reintegrada totalmente al inventario vendible (0 u. disponibles).</span>
                            </div>
                        )}

                        <div>
                            <label className="text-sm font-medium block mb-1">Motivo de la Merma</label>
                            <select
                                value={editingMerma.motivo}
                                onChange={(e) => setEditingMerma({ ...editingMerma, motivo: e.target.value })}
                                className="w-full p-2.5 border rounded-lg bg-background text-sm font-medium outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary cursor-pointer"
                            >
                                {editingMerma.motivo && ![
                                    'Vencimiento / Caducidad',
                                    'Deterioro / Daño físico',
                                    'Rotura / Avería',
                                    'Pérdida / Extravío',
                                    'Defecto de fábrica',
                                    'Otro'
                                ].includes(editingMerma.motivo) && (
                                    <option value={editingMerma.motivo}>{editingMerma.motivo}</option>
                                )}
                                <option value="Vencimiento / Caducidad">Vencimiento / Caducidad</option>
                                <option value="Deterioro / Daño físico">Deterioro / Daño físico</option>
                                <option value="Rotura / Avería">Rotura / Avería</option>
                                <option value="Pérdida / Extravío">Pérdida / Extravío</option>
                                <option value="Defecto de fábrica">Defecto de fábrica</option>
                                <option value="Otro">Otro motivo</option>
                            </select>
                        </div>

                        <div>
                            <label className="text-sm font-medium block mb-1 text-muted-foreground">Observaciones / Justificación</label>
                            <textarea
                                value={editingMerma.observaciones}
                                onChange={(e) => setEditingMerma({ ...editingMerma, observaciones: e.target.value })}
                                className="w-full p-3 border rounded-lg bg-background text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition-all resize-none min-h-[90px]"
                                placeholder="Actualizar motivo, lote o notas de la merma..."
                            />
                        </div>

                        <div className="flex justify-end space-x-3 pt-4 border-t">
                            <button
                                type="button"
                                onClick={() => setEditingMerma(null)}
                                className="flex items-center gap-2 px-5 py-2.5 border rounded-lg text-sm font-semibold hover:bg-accent transition-all shadow-sm cursor-pointer"
                            >
                                <X className="w-4 h-4" /> Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    if (editingMerma.esHistorica) {
                                        const nuevaCant = Number(editingMerma.cantidadEditStr);
                                        updateMermaMutation.mutate({
                                            id: editingMerma.id,
                                            motivo: editingMerma.motivo,
                                            observaciones: editingMerma.observaciones,
                                            cantidad: nuevaCant,
                                        });
                                        return;
                                    }
                                    const cantReint = Number(editingMerma.cantidadReintegrarStr);
                                    updateMermaMutation.mutate({
                                        id: editingMerma.id,
                                        motivo: editingMerma.motivo,
                                        observaciones: editingMerma.observaciones,
                                        reintegrarStock: editingMerma.reintegrarStock,
                                        cantidadReintegrar: editingMerma.reintegrarStock ? cantReint : undefined,
                                        motivoReingreso: editingMerma.reintegrarStock ? editingMerma.motivoReingreso : undefined
                                    });
                                }}
                                disabled={
                                    updateMermaMutation.isPending ||
                                    (editingMerma.esHistorica && (
                                        !editingMerma.cantidadEditStr ||
                                        Number(editingMerma.cantidadEditStr) <= 0
                                    )) ||
                                    (!editingMerma.esHistorica && editingMerma.reintegrarStock && (
                                        !editingMerma.cantidadReintegrarStr || 
                                        Number(editingMerma.cantidadReintegrarStr) <= 0 || 
                                        Number(editingMerma.cantidadReintegrarStr) > editingMerma.cantidadActual
                                    ))
                                }
                                className={`flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-semibold transition-all shadow-sm cursor-pointer disabled:opacity-50 ${
                                    !editingMerma.esHistorica && editingMerma.reintegrarStock
                                        ? 'bg-emerald-600 text-white hover:bg-emerald-700'
                                        : 'bg-primary text-primary-foreground hover:opacity-90'
                                }`}
                            >
                                <Check className="w-4 h-4" /> 
                                {updateMermaMutation.isPending 
                                    ? 'Guardando...' 
                                    : (!editingMerma.esHistorica && editingMerma.reintegrarStock) 
                                        ? `Reintegrar ${editingMerma.cantidadReintegrarStr || '0'} ${editingMerma.unidadMedida} y Guardar`
                                        : 'Guardar Cambios'}
                            </button>
                        </div>
                    </div>
                )}
            </Modal>

            {/* Modal Confirmar Eliminación */}
            <Modal
                isOpen={!!deletingMerma}
                onClose={() => setDeletingMerma(null)}
                title={
                    <span className="flex items-center gap-2 text-destructive font-bold">
                        <AlertTriangle className="w-6 h-6 text-destructive" />
                        Eliminar Registro de Merma
                    </span>
                }
            >
                {deletingMerma && (
                    <div className="space-y-5">
                        <div className="p-4 bg-red-500/10 border border-red-500/20 rounded-xl space-y-2">
                            <p className="text-sm font-medium text-foreground">
                                ¿Estás seguro de que deseas eliminar este registro de merma?
                            </p>
                            <div className="text-xs space-y-1 text-muted-foreground pt-1 border-t border-red-500/20">
                                <div><strong>Producto:</strong> {deletingMerma.inventario?.producto?.nombre}</div>
                                <div><strong>Cantidad:</strong> <span className="font-bold text-destructive">-{formatQuantity(Math.abs(deletingMerma.cantidad))} {deletingMerma.inventario?.producto?.unidadMedida || 'u.'}</span></div>
                                <div><strong>Sucursal:</strong> {(deletingMerma.inventario?.sucursal as any)?.nombre}</div>
                                {deletingMerma.tipo === 'MERMA_DESCARTE' && (
                                    <div className="text-purple-600 dark:text-purple-400 font-semibold pt-1">
                                        Origen: Devolución de Cliente ({deletingMerma.numeroDocumento || 'Descarte'})
                                    </div>
                                )}
                            </div>
                        </div>

                        <p className="text-xs text-muted-foreground">
                            {deletingMerma.tipo === 'MERMA_DESCARTE'
                                ? 'Al confirmar, este registro de merma por devolución será eliminado del historial.'
                                : isMermaHistoricaDoc(deletingMerma.numeroDocumento)
                                    ? 'Al confirmar, este registro de merma histórica será eliminado del historial sin modificar el stock actual del inventario.'
                                    : 'Al confirmar, el registro de merma será eliminado y la cantidad descontada volverá a sumarse automáticamente al stock disponible del inventario.'}
                        </p>

                        <div className="flex justify-end space-x-3 pt-4 border-t">
                            <button
                                type="button"
                                onClick={() => setDeletingMerma(null)}
                                className="flex items-center gap-2 px-5 py-2.5 border rounded-lg text-sm font-semibold hover:bg-accent transition-all shadow-sm cursor-pointer"
                            >
                                <X className="w-4 h-4" /> Cancelar
                            </button>
                            <button
                                type="button"
                                onClick={() => deleteMermaMutation.mutate(deletingMerma.id)}
                                disabled={deleteMermaMutation.isPending}
                                className="flex items-center gap-2 px-5 py-2.5 bg-destructive text-destructive-foreground rounded-lg text-sm font-semibold hover:opacity-90 transition-all shadow-sm cursor-pointer disabled:opacity-50"
                            >
                                <Trash2 className="w-4 h-4" /> {deleteMermaMutation.isPending ? 'Eliminando...' : (deletingMerma.tipo === 'MERMA_DESCARTE' || isMermaHistoricaDoc(deletingMerma.numeroDocumento) ? 'Eliminar Registro' : 'Eliminar y Revertir Stock')}
                            </button>
                        </div>
                    </div>
                )}
            </Modal>
        </div>
    );
};

export default MermasPage;
