import { formatCurrency, formatCurrencyAmount } from '../../utils/currencyUtils';
import { toast } from 'sonner';
import React, { useState, useMemo } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { purchaseService, EstadoNota } from '../../api/purchaseService';
import { supplierService } from '../../api/supplierService';
import { productService } from '../../api/productService';
import { sucursalService } from '../../api/sucursalService';
import { getCiudades } from '../../api/ciudadService';
import { marcaService } from '../../api/marcaService';
import Sheet from '../../components/ui/Sheet';
import Modal from '../../components/ui/Modal';
import { SearchableSelect, type SearchableOption } from '../../components/ui/SearchableSelect';
import { CostoImportacionModal } from '../../components/compras/CostoImportacionModal';
import { X, Search, Plus, Trash2, CheckCircle, CheckCircle2, Check, Package, Calculator, Calendar, ChevronRight, Eye, Edit, Ban, Printer, AlertTriangle, Building2, CreditCard, Truck, FileText, FileSpreadsheet, Filter, Users, Lock, Info, MessageSquare, Send, Loader2, ExternalLink, Globe, MessageCircle, ShoppingCart } from 'lucide-react';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getBase64ImageFromURL, exportToPDF, exportToExcel, printData, printJsPdf } from '../../utils/exportUtils';
import { format } from 'date-fns';
import { formatDate } from '../../utils/dateUtils';
import { sortDetallesByProduct } from '../../utils/sortUtils';
import { useFilters } from '../../context/FilterContext';
import { useAuth } from '../../context/AuthContext';
import { whatsappService } from '../../api/whatsappService';

const COUNTRY_CODES = [
    { code: '+591', label: 'Bolivia (+591)', flag: '🇧🇴' },
    { code: '+54', label: 'Argentina (+54)', flag: '🇦🇷' },
    { code: '+56', label: 'Chile (+56)', flag: '🇨🇱' },
    { code: '+51', label: 'Perú (+51)', flag: '🇵🇪' },
    { code: '+55', label: 'Brasil (+55)', flag: '🇧🇷' },
    { code: '+595', label: 'Paraguay (+595)', flag: '🇵🇾' },
    { code: '+598', label: 'Uruguay (+598)', flag: '🇺🇾' },
    { code: '+57', label: 'Colombia (+57)', flag: '🇨🇴' },
    { code: '+52', label: 'México (+52)', flag: '🇲🇽' },
    { code: '+1', label: 'EE.UU. / Canadá (+1)', flag: '🇺🇸' },
    { code: '+86', label: 'China (+86)', flag: '🇨🇳' },
    { code: '+34', label: 'España (+34)', flag: '🇪🇸' },
    { code: '+49', label: 'Alemania (+49)', flag: '🇩🇪' },
    { code: '+91', label: 'India (+91)', flag: '🇮🇳' },
    { code: 'custom', label: 'Otro / Directo', flag: '🌐' },
];

const parsePhoneAndCountry = (rawPhone: string) => {
    const clean = (rawPhone || '').replace(/\D/g, '');
    if (!clean) return { countryCode: '+591', phoneNumber: '' };

    for (const item of COUNTRY_CODES) {
        if (item.code === 'custom') continue;
        const prefixDigits = item.code.replace('+', '');
        if (clean.startsWith(prefixDigits) && clean.length > prefixDigits.length) {
            return {
                countryCode: item.code,
                phoneNumber: clean.slice(prefixDigits.length),
            };
        }
    }

    if (clean.length === 8) {
        return { countryCode: '+591', phoneNumber: clean };
    }

    return { countryCode: 'custom', phoneNumber: clean };
};

const getFullPhoneNumber = (countryCode: string, phone: string) => {
    const cleanPhone = (phone || '').replace(/\D/g, '');
    if (!cleanPhone) return '';
    if (countryCode === 'custom') {
        return cleanPhone;
    }
    const prefixDigits = countryCode.replace('+', '');
    if (cleanPhone.startsWith(prefixDigits)) {
        return cleanPhone;
    }
    return `${prefixDigits}${cleanPhone}`;
};

const ComprasPage: React.FC = () => {
    const { isAdmin, hasAction, userPersonal } = useAuth();
    const canCreate = isAdmin || hasAction('COMPRAS', 'CREAR');
    const canEdit = isAdmin || hasAction('COMPRAS', 'EDITAR');
    const canConfirm = isAdmin || hasAction('COMPRAS', 'CONFIRMAR');
    const canAnular = isAdmin || hasAction('COMPRAS', 'ANULAR');
    const canGestionarCostoImportacion = isAdmin || hasAction('COMPRAS', 'GESTIONAR_COSTO_IMPORTACION');
    const canVerCostoImportacion = isAdmin || hasAction('COMPRAS', 'VER_COSTO_IMPORTACION') || canGestionarCostoImportacion;
    const canCostosImportacion = canVerCostoImportacion;

    const { selectedSucursal, selectedCiudad } = useFilters();
    const queryClient = useQueryClient();
    const [isCreating, setIsCreating] = useState(false);
    const [isViewing, setIsViewing] = useState(false);
    const [isEditing, setIsEditing] = useState(false);
    const [isCostoImportacionOpen, setIsCostoImportacionOpen] = useState(false);
    const [selectedCompraForImportacion, setSelectedCompraForImportacion] = useState<any>(null);
    const [anularConfirmId, setAnularConfirmId] = useState<number | null>(null);
    const [search, setSearch] = useState('');
    const [selectedSupplier, setSelectedSupplier] = useState('all');
    const [fechaDesde, setFechaDesde] = useState('');
    const [fechaHasta, setFechaHasta] = useState('');
    const [selectedProductId, setSelectedProductId] = useState<string>('');
    const [selectedMarcaModal, setSelectedMarcaModal] = useState<string>('');
    const [error, setError] = useState<string | null>(null);

    // WhatsApp State & Mutations
    const [whatsappModalData, setWhatsappModalData] = useState<{
        isOpen: boolean;
        compra: any | null;
        countryCode: string;
        phone: string;
        sucursalId: string;
        customMessage: string;
    }>({
        isOpen: false,
        compra: null,
        countryCode: '+591',
        phone: '',
        sucursalId: '',
        customMessage: ''
    });

    const { data: whatsappBranches } = useQuery({
        queryKey: ['whatsapp-branches-status'],
        queryFn: () => whatsappService.getBranchesStatus(),
        staleTime: 1000 * 60 * 5,
        enabled: whatsappModalData.isOpen,
    });

    const sendWhatsAppMutation = useMutation({
        mutationFn: (payload: { compraId: number; phone?: string; sucursalId?: number; message?: string }) =>
            purchaseService.sendWhatsApp(payload.compraId, payload.phone, payload.sucursalId, payload.message),
        onSuccess: (data) => {
            toast.success(data.message || 'Orden de compra enviada exitosamente por WhatsApp');
            setWhatsappModalData(prev => ({ ...prev, isOpen: false, compra: null }));
        },
        onError: (err: any) => {
            toast.error(err.response?.data?.message || 'Error al enviar orden de compra por WhatsApp');
        }
    });

    const handleOpenWhatsAppModal = (compra: any) => {
        const rawPhone = compra.proveedor?.persona?.telefono || compra.proveedor?.telefono || '';
        const { countryCode, phoneNumber } = parsePhoneAndCountry(rawPhone);
        const initialSucursalId = compra.sucursal?.id 
            ? String(compra.sucursal.id) 
            : (compra.almacen?.sucursal?.id 
                ? String(compra.almacen.sucursal.id) 
                : (userPersonal?.sucursal?.id ? String(userPersonal.sucursal.id) : (sucursales && sucursales[0] ? String(sucursales[0].id) : '')));

        setWhatsappModalData({
            isOpen: true,
            compra,
            countryCode,
            phone: phoneNumber,
            sucursalId: initialSucursalId,
            customMessage: ''
        });
    };

    // Form State
    const [newNota, setNewNota] = useState<any>({
        proveedorId: '',
        sucursalId: '',
        sucursalPagoId: '',
        moneda: 'BOB',
        tipoCambio: '6.96',
        fecha: format(new Date(), 'yyyy-MM-dd'),
        observaciones: '',
        descuentoPorcentaje: 0,
        descuentoPromocionPorcentaje: 0,
        detalles: []
    });

    const { data: purchases, isLoading } = useQuery({
        queryKey: ['purchases'],
        queryFn: purchaseService.getAll,
    });

    const { data: suppliers } = useQuery({
        queryKey: ['suppliers'],
        queryFn: () => supplierService.getAll(),
    });

    const { data: products } = useQuery({
        queryKey: ['products'],
        queryFn: () => productService.getAll(),
    });

    const { data: marcas } = useQuery({
        queryKey: ['marcas'],
        queryFn: marcaService.getAll,
    });

    const selectedMarcaNombre = useMemo(() => {
        if (!selectedMarcaModal || !marcas) return '';
        return marcas.find((m: any) => m.id.toString() === selectedMarcaModal)?.nombre || '';
    }, [selectedMarcaModal, marcas]);

    const productOptions: SearchableOption[] = useMemo(() => {
        if (!products) return [];
        let list = products.filter(p => p.activo);
        if (selectedMarcaModal) {
            const targetId = Number(selectedMarcaModal);
            list = list.filter(p => {
                if (p.marcaId && Number(p.marcaId) === targetId) return true;
                if (p.marca && typeof p.marca === 'object' && Number(p.marca.id) === targetId) return true;
                if (marcas) {
                    const found = marcas.find((m: any) => m.id === targetId);
                    if (found) {
                        const mNombre = found.nombre.trim().toLowerCase();
                        if (typeof p.marca === 'string' && p.marca.trim().toLowerCase() === mNombre) return true;
                        if (p.marca?.nombre && p.marca.nombre.trim().toLowerCase() === mNombre) return true;
                    }
                }
                return false;
            });
        }
        return list.map(p => ({
            value: String(p.id),
            label: p.nombre,
            code: p.codigo,
            sublabel: [
                p.linea?.nombre ? `Línea: ${p.linea.nombre}` : '',
                p.marca?.nombre ? `Marca: ${p.marca.nombre}` : ''
            ].filter(Boolean).join(' • ') || undefined
        }));
    }, [products, selectedMarcaModal, marcas]);

    const { data: sucursales } = useQuery({
        queryKey: ['sucursales'],
        queryFn: sucursalService.getAll,
    });

    const { data: ciudades } = useQuery({
        queryKey: ['ciudades'],
        queryFn: getCiudades,
    });

    const anularMutation = useMutation({
        mutationFn: purchaseService.anular,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['purchases'] });
            toast.success('Compra anulada exitosamente');
        },
        onError: (e: any) => toast.error(e.response?.data?.message || 'Error al anular la compra')
    });

    const updateMutation = useMutation({
        mutationFn: ({ id, data }: { id: number, data: any }) => purchaseService.update(id, data),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['purchases'] });
            toast.success('Compra actualizada exitosamente');
            resetForm();
        },
        onError: (err: any) => {
            const msg = err?.response?.data?.message;
            toast.error(Array.isArray(msg) ? msg.join(', ') : (msg || 'Error al actualizar compra'));
        }
    });

    const createMutation = useMutation({
        mutationFn: purchaseService.create,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['purchases'] });
            setIsCreating(false);
            resetForm();
        },
        onError: (err: any) => setError(err.response?.data?.message || 'Error al crear compra'),
    });

    const confirmMutation = useMutation({
        mutationFn: purchaseService.confirmar,
        onSuccess: () => queryClient.invalidateQueries({ queryKey: ['purchases'] }),
    });

    const resetForm = () => {
        setNewNota({
            proveedorId: '',
            sucursalId: selectedSucursal || '',
            sucursalPagoId: selectedSucursal || '',
            moneda: 'BOB',
            tipoCambio: '6.96',
            fecha: format(new Date(), 'yyyy-MM-dd'),
            observaciones: '',
            descuentoPorcentaje: 0,
            descuentoPromocionPorcentaje: 0,
            detalles: []
        });
        setSelectedProductId('');
        setSelectedMarcaModal('');
        setError(null);
        setIsCreating(false);
        setIsViewing(false);
        setIsEditing(false);
    };

    const addProductToDetail = (prodId: string) => {
        const prod = products?.find(p => p.id === Number(prodId));
        if (!prod) return;

        if (newNota.detalles.some((d: any) => Number(d.productoId || d.producto?.id) === prod.id)) {
            toast.info('El producto ya está en la lista. Puede modificar su cantidad directamente.');
            return;
        }

        const pu = Number(prod.precioCompra) || 0;
        setNewNota({
            ...newNota,
            detalles: sortDetallesByProduct([...newNota.detalles, {
                productoId: prod.id,
                producto: prod,
                cantidad: 1,
                precioUnitario: pu,
                descuento: 0,
                numeroLote: '',
                fechaVencimiento: '',
                subtotal: pu
            }], products)
        });
    };

    const removeDetail = (index: number) => {
        const newDetails = [...newNota.detalles];
        newDetails.splice(index, 1);
        setNewNota({ ...newNota, detalles: newDetails });
    };

    const updateDetail = (index: number, field: string, value: any) => {
        const newDetails = [...newNota.detalles];
        const det = { ...newDetails[index], [field]: value };
        const cant = Number(det.cantidad) || 0;
        const pu = Number(det.precioUnitario) || 0;
        det.subtotal = cant * pu;
        newDetails[index] = det;
        setNewNota({ ...newNota, detalles: newDetails });
    };

    const calculateTotals = () => {
        const subtotal = newNota.detalles.reduce((acc: number, det: any) => acc + ((Number(det.cantidad) || 0) * (Number(det.precioUnitario) || 0)), 0);
        const desc1 = (subtotal * Number(newNota.descuentoPorcentaje || 0)) / 100;
        const total = subtotal - desc1;
        return { subtotal, desc1, total };
    };

    const handlePrintIndividualCompra = async () => {
        const doc = new jsPDF();
        try {
            const logoBase64 = await getBase64ImageFromURL('/logo.jpeg');
            doc.addImage(logoBase64, 'JPEG', 14, 10, 45, 15);
        } catch (e) {
            console.warn('Could not load logo', e);
        }

        doc.setFontSize(14);
        doc.setTextColor(30, 30, 30);
        doc.setFont('helvetica', 'bold');
        doc.text(`Nota de Compra Nro ${newNota.id || 'S/N'}`, 196, 18, { align: 'right' });

        doc.setTextColor(60, 60, 60);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(9.5);
        let currentY = 32;
        
        const fechaFormatted = newNota.fecha ? newNota.fecha.split('T')[0].split('-').reverse().join('/') : '';
        doc.text(`Fecha: ${fechaFormatted}`, 14, currentY);
        
        const sucursalName = sucursales?.find(s => s.id === Number(newNota.sucursalId))?.nombre || '';
        if (sucursalName) doc.text(`Sucursal: ${sucursalName}`, 80, currentY);
        
        currentY += 5;
        const proveedorName = suppliers?.find(s => s.id === Number(newNota.proveedorId))?.empresa || '';
        doc.text(`Proveedor: ${proveedorName}`, 14, currentY);
        doc.text(`Moneda: ${newNota.moneda === 'USD' ? 'Dólares (USD)' : 'Bolivianos (BOB)'}`, 80, currentY);
        
        if (newNota.moneda === 'USD') {
            currentY += 5;
            doc.text(`Tipo de Cambio: ${newNota.tipoCambio}`, 14, currentY);
        }

        const monedaSimbolo = newNota.moneda === 'USD' ? '$us' : 'Bs.';

        const sortedDetalles = sortDetallesByProduct(newNota.detalles, products);

        const tableData = sortedDetalles.map((d: any) => {
            const prod = products?.find(p => p.id === Number(d.productoId || d.producto?.id)) || d.producto;
            return [
                prod ? `${prod.codigo || ''} - ${prod.nombre || ''}` : 'Producto',
                d.numeroLote || '-',
                d.fechaVencimiento ? d.fechaVencimiento.split('T')[0].split('-').reverse().join('/') : '-',
                d.cantidad,
                formatCurrencyAmount(d.precioUnitario),
                formatCurrencyAmount(d.subtotal)
            ];
        });

        autoTable(doc, {
            startY: currentY + 4,
            head: [['Producto', 'Lote', 'Venc.', 'Cant.', `P. Unit (${monedaSimbolo})`, `Subtotal (${monedaSimbolo})`]],
            body: tableData,
            theme: 'grid',
            headStyles: {
                fillColor: [240, 240, 240],
                textColor: [0, 0, 0],
                fontStyle: 'bold',
                lineColor: [180, 180, 180],
                lineWidth: 0.1,
                cellPadding: { top: 1.4, right: 2, bottom: 1.4, left: 2 },
            },
            alternateRowStyles: {
                fillColor: [252, 252, 252]
            },
            styles: {
                font: 'helvetica',
                fontSize: 8,
                cellPadding: { top: 1, right: 2, bottom: 1, left: 2 },
                valign: 'middle',
                textColor: [30, 30, 30],
                lineColor: [200, 200, 200],
                lineWidth: 0.1
            },
            columnStyles: {
                3: { halign: 'center' },
                4: { halign: 'right' },
                5: { halign: 'right' }
            }
        });

        let finalY = (doc as any).lastAutoTable.finalY + 5;
        if (finalY > 280) {
            doc.addPage();
            finalY = 20;
        }
        doc.setFontSize(10.5);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(30, 30, 30);
        doc.text(`Total: ${formatCurrency(calculateTotals().total, newNota.moneda)}`, 196, finalY, { align: 'right' });

        printJsPdf(doc);
    };

    const openEditModal = (nota: any) => {
        setError(null);
        setNewNota({
            id: nota.id,
            estado: nota.estado,
            proveedorId: nota.proveedor?.id || '',
            sucursalId: nota.sucursal?.id || (nota.almacen?.sucursal?.id || nota.almacenId || ''),
            sucursalPagoId: nota.sucursalPago?.id || nota.sucursal?.id || (nota.almacen?.sucursal?.id || nota.almacenId || ''),
            moneda: nota.moneda || 'BOB',
            tipoCambio: nota.tipoCambio != null ? String(nota.tipoCambio) : '6.96',
            fecha: nota.fecha ? nota.fecha.split('T')[0] : '',
            observaciones: nota.observaciones || '',
            descuentoPorcentaje: Number(nota.descuentoPorcentaje || 0),
            descuentoPromocionPorcentaje: Number(nota.descuentoPromocionPorcentaje || 0),
            detalles: sortDetallesByProduct((nota.detalles || []).map((d: any) => ({
                producto: d.producto,
                productoId: d.producto?.id || d.productoId || (typeof d.producto === 'number' ? d.producto : d.id),
                cantidad: Number(d.cantidad) || 0,
                precioUnitario: Number(d.precioUnitario) || 0,
                descuento: Number(d.descuento) || 0,
                numeroLote: d.numeroLote || (d.movimientosLote?.[0]?.lote?.numeroLote) || '',
                fechaVencimiento: d.fechaVencimiento ? d.fechaVencimiento.split('T')[0] : (d.movimientosLote?.[0]?.lote?.fechaVencimiento ? String(d.movimientosLote[0].lote.fechaVencimiento).split('T')[0] : ''),
                subtotal: Number(d.subtotal) || (Number(d.cantidad || 0) * Number(d.precioUnitario || 0))
            })), products)
        });
        setSelectedMarcaModal('');
        setIsEditing(true);
        setIsViewing(false);
        setIsCreating(true);
    };

    const openViewModal = (nota: any) => {
        setError(null);
        setNewNota({
            id: nota.id,
            estado: nota.estado,
            proveedorId: nota.proveedor?.id || '',
            sucursalId: nota.sucursal?.id || (nota.almacen?.sucursal?.id || nota.almacenId || ''),
            sucursalPagoId: nota.sucursalPago?.id || nota.sucursal?.id || (nota.almacen?.sucursal?.id || nota.almacenId || ''),
            moneda: nota.moneda || 'BOB',
            tipoCambio: nota.tipoCambio != null ? String(nota.tipoCambio) : '6.96',
            fecha: nota.fecha ? nota.fecha.split('T')[0] : '',
            observaciones: nota.observaciones || '',
            descuentoPorcentaje: Number(nota.descuentoPorcentaje || 0),
            descuentoPromocionPorcentaje: Number(nota.descuentoPromocionPorcentaje || 0),
            detalles: sortDetallesByProduct((nota.detalles || []).map((d: any) => ({
                producto: d.producto,
                productoId: d.producto?.id || d.productoId || (typeof d.producto === 'number' ? d.producto : d.id),
                cantidad: Number(d.cantidad) || 0,
                precioUnitario: Number(d.precioUnitario) || 0,
                descuento: Number(d.descuento) || 0,
                numeroLote: d.numeroLote || (d.movimientosLote?.[0]?.lote?.numeroLote) || '',
                fechaVencimiento: d.fechaVencimiento ? d.fechaVencimiento.split('T')[0] : (d.movimientosLote?.[0]?.lote?.fechaVencimiento ? String(d.movimientosLote[0].lote.fechaVencimiento).split('T')[0] : ''),
                subtotal: Number(d.subtotal) || (Number(d.cantidad || 0) * Number(d.precioUnitario || 0))
            })), products)
        });
        setSelectedMarcaModal('');
        setIsViewing(true);
        setIsEditing(false);
        setIsCreating(true);
    };

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        if (createMutation.isPending || updateMutation.isPending) return;
        setError(null);
        if (newNota.detalles.length === 0) {
            setError('Debe agregar al menos un producto');
            return;
        }
        if (!newNota.proveedorId) {
            setError('Debe seleccionar un proveedor');
            return;
        }

        if (isEditing && !newNota.id) {
            setError('Error: ID de compra no encontrado');
            return;
        }

        const payload = {
            proveedor: { id: Number(newNota.proveedorId) },
            fecha: newNota.fecha,
            observaciones: newNota.observaciones,
            moneda: newNota.moneda,
            tipoCambio: newNota.moneda === 'USD' ? (parseFloat(String(newNota.tipoCambio).replace(',', '.')) || 6.96) : 1,
            sucursal: newNota.sucursalId ? { id: Number(newNota.sucursalId) } : (selectedSucursal ? { id: Number(selectedSucursal) } : null),
            sucursalId: newNota.sucursalId ? Number(newNota.sucursalId) : (selectedSucursal ? Number(selectedSucursal) : null),
            sucursalPago: newNota.sucursalPagoId ? { id: Number(newNota.sucursalPagoId) } : (newNota.sucursalId ? { id: Number(newNota.sucursalId) } : (selectedSucursal ? { id: Number(selectedSucursal) } : null)),
            sucursalPagoId: newNota.sucursalPagoId ? Number(newNota.sucursalPagoId) : (newNota.sucursalId ? Number(newNota.sucursalId) : (selectedSucursal ? Number(selectedSucursal) : null)),
            descuentoPorcentaje: newNota.descuentoPorcentaje,
            descuentoPromocionPorcentaje: 0,
            detalles: newNota.detalles.map((d: any) => ({
                producto: { id: Number(d.productoId || d.producto?.id || d.producto) },
                cantidad: Number(d.cantidad) || 0,
                precioUnitario: Number(d.precioUnitario) || 0,
                descuento: Number(d.descuento) || 0,
                numeroLote: d.numeroLote || null,
                fechaVencimiento: d.fechaVencimiento ? d.fechaVencimiento.split('T')[0] : null
            }))
        };
        if (isEditing) {
            updateMutation.mutate({ id: newNota.id!, data: payload });
        } else {
            createMutation.mutate(payload);
        }
    };

    const filteredSucursales = useMemo(() => {
        if (!sucursales) return [];
        let filtered = sucursales;
        if (selectedSucursal) {
            filtered = filtered.filter(s => s.id === Number(selectedSucursal));
        } else if (selectedCiudad) {
            filtered = filtered.filter(s => (s.ciudad as any)?.id === Number(selectedCiudad));
        }
        return filtered;
    }, [sucursales, selectedSucursal, selectedCiudad]);

    const filteredPurchases = useMemo(() => {
        if (!purchases) return [];
        let filtered = purchases;

        if (selectedSucursal) {
            filtered = filtered.filter(p => p.sucursal?.id === Number(selectedSucursal) || p.sucursalPago?.id === Number(selectedSucursal) || (p.almacen as any)?.sucursal?.id === Number(selectedSucursal));
        } else if (selectedCiudad) {
            filtered = filtered.filter(p => (p.sucursal as any)?.ciudad?.id === Number(selectedCiudad) || (p.sucursalPago as any)?.ciudad?.id === Number(selectedCiudad) || (p.almacen as any)?.sucursal?.ciudad?.id === Number(selectedCiudad));
        }

        if (selectedSupplier !== 'all') {
            filtered = filtered.filter(p => p.proveedor?.id === Number(selectedSupplier));
        }

        if (fechaDesde) {
            filtered = filtered.filter(p => {
                const pFecha = p.fecha ? p.fecha.split('T')[0] : '';
                return pFecha >= fechaDesde;
            });
        }

        if (fechaHasta) {
            filtered = filtered.filter(p => {
                const pFecha = p.fecha ? p.fecha.split('T')[0] : '';
                return pFecha <= fechaHasta;
            });
        }

        if (search.trim()) {
            const s = search.toLowerCase();
            filtered = filtered.filter(p => {
                const num = p.numero?.toLowerCase() || '';
                const provEmpresa = p.proveedor?.empresa?.toLowerCase() || '';
                const provPersona = p.proveedor?.persona ? `${p.proveedor.persona.nombres} ${p.proveedor.persona.apellidos}`.toLowerCase() : '';
                return num.includes(s) || provEmpresa.includes(s) || provPersona.includes(s);
            });
        }

        return filtered;
    }, [purchases, search, selectedSucursal, selectedCiudad, selectedSupplier, fechaDesde, fechaHasta]);

    const getExportColumns = () => {
        let cols = [
            { header: 'Fecha', dataKey: 'fechaFormatted' },
            { header: 'N° Compra', dataKey: 'numero' },
            { header: 'Proveedor', dataKey: 'proveedorNombre' },
            { header: 'Sucursal', dataKey: 'sucursalNombre' },
            { header: 'Moneda', dataKey: 'moneda' },
            { header: 'Total', dataKey: 'totalFormatted' }
        ];

        if (selectedSucursal || selectedCiudad) {
            cols = cols.filter(c => c.dataKey !== 'sucursalNombre');
        }

        return cols;
    };

    const getFormattedData = () => {
        const sortedAsc = [...filteredPurchases].sort((a, b) => {
            const dateA = a.fecha ? (typeof a.fecha === 'string' ? a.fecha.substring(0, 10) : '') : '';
            const dateB = b.fecha ? (typeof b.fecha === 'string' ? b.fecha.substring(0, 10) : '') : '';
            if (dateA !== dateB) return dateA.localeCompare(dateB);
            return (a.id || 0) - (b.id || 0);
        });

        return sortedAsc.map(s => {
            const subTotalCalc = (Number(s.total) || 0) + (Number(s.descuento) || 0);
            const descCalc = Number(s.descuento) || 0;
            const provPersona = s.proveedor?.persona ? `${s.proveedor.persona.nombres} ${s.proveedor.persona.apellidos}`.trim() : '';
            const provNombre = s.proveedor?.empresa ? `${s.proveedor.empresa}${provPersona ? ` (${provPersona})` : ''}` : (provPersona || 'Proveedor');
            return {
                id: s.id,
                numero: s.numero || '-',
                fechaFormatted: s.fecha ? s.fecha.split('T')[0].split('-').reverse().join('/') : '-',
                proveedorNombre: provNombre,
                sucursalNombre: s.sucursal?.nombre || (s.almacen as any)?.nombre || '-',
                moneda: s.moneda || 'BOB',
                subtotalFormatted: formatCurrencyAmount(subTotalCalc),
                descuentoFormatted: formatCurrencyAmount(descCalc),
                totalFormatted: formatCurrencyAmount(s.total || 0),
                estado: s.estado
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

        if (selectedSupplier !== 'all') {
            const sup = suppliers?.find(sp => sp.id === Number(selectedSupplier));
            const supName = sup?.empresa || (sup?.persona ? `${sup.persona.nombres} ${sup.persona.apellidos}` : selectedSupplier);
            texts.push(`Proveedor: ${supName}`);
        }

        if (fechaDesde && fechaHasta) {
            texts.push(`Rango: ${fechaDesde.split('-').reverse().join('/')} al ${fechaHasta.split('-').reverse().join('/')}`);
        } else if (fechaDesde) {
            texts.push(`Desde: ${fechaDesde.split('-').reverse().join('/')}`);
        } else if (fechaHasta) {
            texts.push(`Hasta: ${fechaHasta.split('-').reverse().join('/')}`);
        }

        if (search.trim()) {
            texts.push(`Búsqueda: "${search.trim()}"`);
        }

        return texts.length > 0 ? texts.join(' | ') : 'Todas las compras';
    };

    const handlePrintReport = () => {
        if (!filteredPurchases.length) {
            toast.error('No hay compras para imprimir');
            return;
        }
        printData('Reporte de Compras', getExportColumns(), getFormattedData(), getFiltersText(), undefined, 'portrait');
    };

    const handleExportPDF = () => {
        if (!filteredPurchases.length) {
            toast.error('No hay compras para exportar');
            return;
        }
        exportToPDF('Reporte de Compras', getExportColumns(), getFormattedData(), 'compras_reporte', getFiltersText(), undefined, 'portrait');
    };

    const handleExportExcel = () => {
        if (!filteredPurchases.length) {
            toast.error('No hay compras para exportar');
            return;
        }
        exportToExcel(getExportColumns(), getFormattedData(), 'compras_reporte');
    };

    const hasActiveFilters = selectedSupplier !== 'all' || !!fechaDesde || !!fechaHasta || !!search;
    const handleClearFilters = () => {
        setSelectedSupplier('all');
        setFechaDesde('');
        setFechaHasta('');
        setSearch('');
    };


    return (
        <div className="space-y-6">
            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight text-primary flex items-center gap-2">
                        <Package className="w-8 h-8 text-primary/80" />
                        Compras
                    </h1>
                    <p className="text-muted-foreground italic">Registre entradas de mercancía y gestione facturas de proveedores.</p>
                </div>
                <div className="flex items-center flex-wrap gap-3">
                    <div className="flex items-center gap-2">
                        <button onClick={handlePrintReport} className="flex items-center gap-2 px-3 py-2 bg-card border rounded-lg text-sm font-medium hover:bg-accent transition-colors shadow-sm" title="Imprimir Reporte">
                            <Printer className="w-4 h-4 text-muted-foreground" /> <span className="hidden sm:inline">Imprimir</span>
                        </button>
                        <button onClick={handleExportPDF} className="flex items-center gap-2 px-3 py-2 bg-card border rounded-lg text-sm font-medium hover:bg-accent transition-colors shadow-sm" title="Exportar a PDF">
                            <FileText className="w-4 h-4 text-red-500" /> <span className="hidden sm:inline">PDF</span>
                        </button>
                        <button onClick={handleExportExcel} className="flex items-center gap-2 px-3 py-2 bg-card border rounded-lg text-sm font-medium hover:bg-accent transition-colors shadow-sm" title="Exportar a Excel">
                            <FileSpreadsheet className="w-4 h-4 text-green-600" /> <span className="hidden sm:inline">Excel</span>
                        </button>
                    </div>

                    <div className="hidden sm:block h-8 w-px bg-border mx-1"></div>

                    {canCreate && (
                        <button
                            onClick={() => { resetForm(); setIsCreating(true); }}
                            className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:opacity-90 hover:scale-[1.02] active:scale-95 transition-all shadow-sm flex items-center gap-2"
                        >
                            <Plus className="w-4 h-4" />
                            Nueva Compra
                        </button>
                    )}
                </div>
            </div>

            {/* Toolbar: Search, Proveedor, Fechas & Limpiar */}
            <div className="flex flex-col sm:flex-row gap-3 flex-wrap items-stretch sm:items-center">
                {/* Search Bar */}
                <div className="bg-card p-2 border rounded-lg shadow-sm flex items-center gap-2 flex-1 min-w-[220px] max-w-md">
                    <Search className="w-5 h-5 text-muted-foreground ml-1 shrink-0" />
                    <input
                        type="text"
                        placeholder="Buscar por nro o proveedor..."
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        className="bg-transparent border-none outline-none flex-1 text-sm placeholder:text-muted-foreground/70"
                    />
                    {search && (
                        <button onClick={() => setSearch('')} className="p-1 hover:bg-accent rounded-md text-muted-foreground">
                            <X className="w-4 h-4" />
                        </button>
                    )}
                </div>

                {/* Filtro por Proveedor */}
                <div className="flex items-center gap-2 bg-card border rounded-lg px-3 py-2 shadow-sm text-sm">
                    <Users className="w-4 h-4 text-muted-foreground shrink-0" />
                    <select
                        value={selectedSupplier}
                        onChange={(e) => setSelectedSupplier(e.target.value)}
                        className="bg-transparent border-none outline-none font-medium cursor-pointer text-sm"
                    >
                        <option value="all" className="bg-background text-foreground">Todos los Proveedores</option>
                        {suppliers?.map(s => {
                            const pName = s.persona ? `${s.persona.nombres} ${s.persona.apellidos}`.trim() : '';
                            const label = s.empresa ? `${s.empresa}${pName ? ` (${pName})` : ''}` : pName;
                            return (
                                <option key={s.id} value={s.id} className="bg-background text-foreground">
                                    {label}
                                </option>
                            );
                        })}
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

                {/* Filtro Fecha Hasta */}
                <div className="flex items-center gap-2 bg-card border rounded-lg px-3 py-2 shadow-sm text-sm">
                    <Calendar className="w-4 h-4 text-muted-foreground shrink-0" />
                    <span className="text-xs text-muted-foreground font-medium">Hasta:</span>
                    <input
                        type="date"
                        value={fechaHasta}
                        onChange={(e) => setFechaHasta(e.target.value)}
                        className="bg-transparent border-none outline-none font-medium cursor-pointer text-sm"
                    />
                </div>

                {/* Botón Limpiar */}
                {hasActiveFilters && (
                    <button
                        type="button"
                        onClick={handleClearFilters}
                        className="px-3 py-2 text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-accent border rounded-lg transition-colors flex items-center gap-1.5 cursor-pointer"
                        title="Limpiar filtros"
                    >
                        <X className="w-3.5 h-3.5" /> Limpiar
                    </button>
                )}
            </div>

            <div className="bg-card border rounded-xl shadow-sm overflow-hidden overflow-x-auto">
                <table className="w-full text-left border-collapse min-w-[950px]">
                    <thead>
                        <tr className="bg-muted/50 border-b">
                            <th className="p-4 text-sm font-semibold text-muted-foreground">Número / Fecha</th>
                            <th className="p-4 text-sm font-semibold text-muted-foreground">Proveedor</th>
                            <th className="p-4 text-sm font-semibold text-muted-foreground">Sucursal</th>
                            <th className="p-4 text-sm font-semibold text-muted-foreground text-center">Moneda</th>
                            <th className="p-4 text-sm font-semibold text-muted-foreground text-right">SubTotal</th>
                            <th className="p-4 text-sm font-semibold text-muted-foreground text-right">Descuento</th>
                            <th className="p-4 text-sm font-semibold text-muted-foreground text-right">Total</th>
                            <th className="p-4 text-sm font-semibold text-muted-foreground text-center">Estado</th>
                            <th className="p-4 text-sm font-semibold text-muted-foreground text-right">Acciones</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y">
                        {isLoading ? (
                            <tr>
                                <td colSpan={9} className="p-8 text-center text-muted-foreground">
                                    <div className="flex items-center justify-center gap-2">
                                        <Loader2 className="w-5 h-5 animate-spin text-primary" />
                                        <span>Cargando compras...</span>
                                    </div>
                                </td>
                            </tr>
                        ) : filteredPurchases && filteredPurchases.length > 0 ? (
                            filteredPurchases.map((p) => (
                            <tr key={p.id} className="hover:bg-accent/50 transition-colors group">
                                <td className="p-4">
                                    <div className="flex flex-col">
                                        <span className="text-sm font-bold">{p.numero}</span>
                                        <span className="text-xs text-muted-foreground">{formatDate(p.fecha)}</span>
                                    </div>
                                </td>
                                <td className="p-4">
                                    <div className="flex flex-col">
                                        <span className="text-sm font-medium">{p.proveedor?.empresa || 'Final'}</span>
                                        <span className="text-xs text-muted-foreground">{p.proveedor?.persona?.nombres || ''} {p.proveedor?.persona?.apellidos || ''}</span>
                                    </div>
                                </td>
                                <td className="p-4">
                                    {p.sucursal || (p.almacen as any)?.sucursal ? (
                                        <div className="flex flex-col gap-0.5">
                                            <div className="flex flex-col">
                                                <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-wider">
                                                    {(p.sucursal || (p.almacen as any)?.sucursal)?.ciudad?.nombre || ''}
                                                </span>
                                                <span className="text-sm font-semibold">
                                                    {(p.sucursal || (p.almacen as any)?.sucursal)?.nombre}
                                                </span>
                                            </div>
                                            {p.sucursalPago && p.sucursalPago.id !== (p.sucursal?.id || (p.almacen as any)?.sucursal?.id) && (
                                                <span className="text-[11px] font-medium text-muted-foreground flex items-center gap-1 mt-0.5" title="Sucursal a cargo del pago">
                                                    <CreditCard className="w-3 h-3 shrink-0" /> Pago: {p.sucursalPago.nombre}
                                                </span>
                                            )}
                                        </div>
                                    ) : (
                                        <span className="text-sm text-muted-foreground font-medium">-</span>
                                    )}
                                </td>
                                <td className="p-4 text-center">
                                    <span className="px-2 py-1 bg-muted rounded text-xs font-bold text-muted-foreground">{p.moneda}</span>
                                </td>
                                <td className="p-4 text-right text-sm font-medium text-muted-foreground">
                                    {formatCurrency((Number(p.total) || 0) + (Number(p.descuento) || 0), p.moneda)}
                                </td>
                                <td className="p-4 text-right text-sm font-medium text-red-600 dark:text-red-400">
                                    {formatCurrency(Number(p.descuento) || 0, p.moneda)}
                                </td>
                                <td className="p-4 text-right text-sm font-bold text-primary">
                                    {formatCurrency(p.total, p.moneda)}
                                </td>
                                <td className="p-4">
                                    <div className="flex justify-center">
                                        <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider 
                                            ${p.estado === EstadoNota.CONFIRMADA ? 'bg-green-100 text-green-700' :
                                                p.estado === EstadoNota.PENDIENTE ? 'bg-yellow-100 text-yellow-700' :
                                                    'bg-red-100 text-red-700'}`}>
                                            {p.estado}
                                        </span>
                                    </div>
                                </td>
                                <td className="p-4 text-right">
                                    <div className="flex justify-end gap-1.5">
                                        <button
                                            onClick={() => openViewModal(p)}
                                            className="px-2.5 py-1.5 bg-card border hover:border-primary/50 text-foreground rounded-lg text-xs font-semibold transition-all flex items-center gap-1 shadow-sm cursor-pointer"
                                            title="Ver Compra"
                                        >
                                            <Eye className="w-3.5 h-3.5 text-primary" />
                                        </button>
                                        <button
                                            onClick={() => handleOpenWhatsAppModal(p)}
                                            className="px-2.5 py-1.5 bg-card border hover:border-emerald-500/50 text-foreground rounded-lg text-xs font-semibold transition-all flex items-center gap-1 shadow-sm cursor-pointer"
                                            title="Enviar Orden de Compra en PDF por WhatsApp"
                                        >
                                            <MessageCircle className="w-3.5 h-3.5 text-emerald-600" />
                                        </button>
                                        {canCostosImportacion && p.estado === EstadoNota.CONFIRMADA && (() => {
                                            const hasImportCost = Boolean(
                                                p.costoImportacion && (
                                                    p.costoImportacion.id ||
                                                    Number(p.costoImportacion.totalGastosBob) > 0 ||
                                                    (p.costoImportacion.gastos && p.costoImportacion.gastos.length > 0)
                                                )
                                            );

                                            return (
                                                <button
                                                    onClick={() => {
                                                        setSelectedCompraForImportacion(p);
                                                        setIsCostoImportacionOpen(true);
                                                    }}
                                                    className={`px-2.5 py-1.5 bg-card border text-foreground rounded-lg text-xs font-semibold transition-all flex items-center gap-1 shadow-sm cursor-pointer ${
                                                        hasImportCost
                                                            ? 'hover:border-emerald-500/50 border-emerald-500/30'
                                                            : 'hover:border-indigo-500/50'
                                                    }`}
                                                    title={hasImportCost ? "Costo de Importación Aplicado (Ver / Modificar)" : "Calcular Costo de Importación y actualizar precios de compra"}
                                                >
                                                    {hasImportCost ? (
                                                        <Check className="w-3.5 h-3.5 text-emerald-600 stroke-[3]" />
                                                    ) : (
                                                        <Calculator className="w-3.5 h-3.5 text-indigo-600" />
                                                    )}
                                                </button>
                                            );
                                        })()}
                                        {canConfirm && p.estado === EstadoNota.PENDIENTE && (
                                            <button
                                                onClick={() => confirmMutation.mutate(p.id)}
                                                className="px-2.5 py-1.5 bg-card border hover:border-green-500/50 text-foreground rounded-lg text-xs font-semibold transition-all flex items-center gap-1 shadow-sm cursor-pointer"
                                                title="Confirmar Compra (Ingresar stock)"
                                            >
                                                <CheckCircle className="w-3.5 h-3.5 text-green-600" />
                                            </button>
                                        )}
                                        {p.estado !== EstadoNota.ANULADA && (
                                            <button
                                                onClick={() => openEditModal(p)}
                                                className="px-2.5 py-1.5 bg-card border hover:border-amber-500/50 text-foreground rounded-lg text-xs font-semibold transition-all flex items-center gap-1 shadow-sm cursor-pointer"
                                                title="Editar Compra"
                                            >
                                                <Edit className="w-3.5 h-3.5 text-amber-500" />
                                            </button>
                                        )}
                                        {canAnular && p.estado !== EstadoNota.ANULADA && (
                                            Number(p.saldo) < Number(p.total) ? (
                                                <button
                                                    type="button"
                                                    disabled
                                                    className="px-2.5 py-1.5 bg-muted text-muted-foreground border rounded-lg text-xs font-semibold transition-all flex items-center gap-1 cursor-not-allowed opacity-60"
                                                    title={Number(p.saldo) <= 0.001 
                                                        ? "Compra 100% Pagada: Está protegida contra anulación. Debe anular sus pagos en Pagos a Proveedores primero." 
                                                        : "Compra con Pagos Registrados: Debe anular sus pagos en Pagos a Proveedores antes de anular la compra."}
                                                >
                                                    <Lock className="w-3.5 h-3.5" />
                                                </button>
                                            ) : (
                                                <button
                                                    onClick={() => setAnularConfirmId(p.id)}
                                                    className="px-2.5 py-1.5 bg-card border hover:border-red-500/50 text-foreground rounded-lg text-xs font-semibold transition-all flex items-center gap-1 shadow-sm cursor-pointer"
                                                    title="Anular Compra"
                                                >
                                                    <Trash2 className="w-3.5 h-3.5 text-red-500" />
                                                </button>
                                            )
                                        )}
                                    </div>
                                </td>
                            </tr>
                        ))
                    ) : (
                        <tr>
                            <td colSpan={9} className="p-8 text-center text-muted-foreground">
                                No hay compras registradas.
                            </td>
                        </tr>
                    )}
                </tbody>
                </table>
            </div>

            <Sheet
                isOpen={isCreating}
                onClose={() => { setIsCreating(false); setError(null); }}
                title={
                    <span className="flex items-center gap-2 text-primary">
                        <Package className="w-6 h-6 text-primary/80" />
                        {isViewing ? 'Detalle de Compra' : isEditing ? (newNota.estado === EstadoNota.CONFIRMADA ? 'Editar Compra (Confirmada)' : 'Editar Compra') : 'Registrar Nueva Compra'}
                    </span>
                }
                className="max-w-4xl"
            >
                <form onSubmit={handleSubmit} className="space-y-6 pb-24">
                    {error && <div className="p-3 bg-destructive/10 text-destructive text-sm rounded-lg border border-destructive/20">{error}</div>}

                    <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                            <div className="space-y-2">
                                <label className="text-sm font-medium flex items-center gap-2 italic">
                                    <Calendar className="w-3 h-3 text-primary" /> Fecha
                                </label>
                                <input
                                    type="date"
                                    value={newNota.fecha}
                                    onChange={(e) => setNewNota({ ...newNota, fecha: e.target.value })}
                                    disabled={isViewing}
                                    className="w-full p-2.5 border rounded-lg bg-background focus:ring-2 focus:ring-primary/20 outline-none transition-all hover:border-primary/50"
                                />
                            </div>

                            <div className="space-y-2">
                                <label className="text-sm font-medium flex items-center gap-2 italic">
                                    <Truck className="w-3 h-3 text-primary" /> Proveedor
                                </label>
                                <select
                                    value={newNota.proveedorId}
                                    onChange={(e) => setNewNota({ ...newNota, proveedorId: Number(e.target.value) })}
                                    disabled={isViewing}
                                    className="w-full p-2.5 border rounded-lg bg-background focus:ring-2 focus:ring-primary/20 outline-none transition-all hover:border-primary/50"
                                    required
                                >
                                    <option value="">Seleccione un proveedor...</option>
                                    {suppliers?.map(s => <option key={s.id} value={s.id}>{s.empresa} {s.persona ? '(' + s.persona.nombres + ')' : ''}</option>)}
                                </select>
                            </div>

                            <div className="space-y-2">
                                <label className="text-sm font-medium flex items-center gap-2 italic" title="Sucursal donde ingresa físicamente la mercadería (afecta inventario)">
                                    <Building2 className="w-3 h-3 text-primary" /> Sucursal Destino
                                </label>
                                <select
                                    value={newNota.sucursalId}
                                    onChange={(e) => {
                                        const newDestino = e.target.value ? Number(e.target.value) : '';
                                        setNewNota((prev: any) => ({
                                            ...prev,
                                            sucursalId: newDestino,
                                            sucursalPagoId: (!prev.sucursalPagoId || prev.sucursalPagoId === prev.sucursalId) ? newDestino : prev.sucursalPagoId
                                        }));
                                    }}
                                    disabled={isViewing}
                                    className="w-full p-2.5 border rounded-lg bg-background focus:ring-2 focus:ring-primary/20 outline-none transition-all hover:border-primary/50"
                                    required
                                >
                                    <option value="">Seleccione sucursal destino...</option>
                                    {sucursales?.map(s => <option key={s.id} value={s.id}>{s.nombre} {s.ciudad?.nombre ? `(${s.ciudad.nombre})` : ''}</option>)}
                                </select>
                                <span className="text-[10px] text-muted-foreground block -mt-1 font-medium">Llegada productos (inventario)</span>
                            </div>

                            <div className="space-y-2">
                                <label className="text-sm font-medium flex items-center gap-2 italic" title="Sucursal que asumirá la deuda y pagos a proveedores">
                                    <CreditCard className="w-3 h-3 text-primary" /> Sucursal de Pago
                                </label>
                                <select
                                    value={newNota.sucursalPagoId || newNota.sucursalId || ''}
                                    onChange={(e) => setNewNota({ ...newNota, sucursalPagoId: e.target.value ? Number(e.target.value) : '' })}
                                    disabled={isViewing}
                                    className="w-full p-2.5 border rounded-lg bg-background focus:ring-2 focus:ring-primary/20 outline-none transition-all hover:border-primary/50"
                                >
                                    <option value="">Misma que Sucursal Destino</option>
                                    {sucursales?.map(s => <option key={s.id} value={s.id}>{s.nombre} {s.ciudad?.nombre ? `(${s.ciudad.nombre})` : ''}</option>)}
                                </select>
                                <span className="text-[10px] text-muted-foreground block -mt-1 font-medium">A cargo del monto a pagar</span>
                            </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            <div className="space-y-2">
                                <label className="text-sm font-medium flex items-center gap-2 italic">Moneda</label>
                                <select
                                    value={newNota.moneda}
                                    onChange={(e) => setNewNota({ ...newNota, moneda: e.target.value })}
                                    disabled={isViewing}
                                    className="w-full p-2.5 border rounded-lg bg-background focus:ring-2 focus:ring-primary/20 outline-none transition-all hover:border-primary/50"
                                >
                                    <option value="BOB">Bs. (Bolivianos)</option>
                                    <option value="USD">$us (Dólares)</option>
                                </select>
                            </div>
                            {newNota.moneda === 'USD' && (
                                <div className="space-y-2">
                                    <label className="text-sm font-medium flex items-center gap-2 italic">Tipo de Cambio</label>
                                    <input 
                                        disabled={isViewing} 
                                        type="text" 
                                        inputMode="decimal"
                                        placeholder="6.96"
                                        value={newNota.tipoCambio !== undefined && newNota.tipoCambio !== null ? newNota.tipoCambio : ''}
                                        onChange={(e) => {
                                            const val = e.target.value.replace(',', '.');
                                            if (val === '' || /^\d*\.?\d*$/.test(val)) {
                                                setNewNota({ ...newNota, tipoCambio: val });
                                            }
                                        }}
                                        className="w-full p-2.5 border rounded-lg bg-background focus:ring-2 focus:ring-primary/20 outline-none transition-all hover:border-primary/50 font-medium"
                                    />
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="border rounded-xl shadow-sm bg-card">
                        <div className="p-4 bg-muted/30 border-b flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-t-xl">
                            <div className="flex items-center gap-2.5">
                                <Package className="w-4 h-4 text-primary" />
                                <h3 className="font-semibold text-sm">Productos en esta Nota</h3>
                            </div>
                            {!isViewing && (
                                <div className="flex items-center gap-2">
                                    <label className="text-xs font-medium text-muted-foreground whitespace-nowrap flex items-center gap-1">
                                        <Filter className="w-3.5 h-3.5 text-primary" />
                                        Marca:
                                    </label>
                                    <div className="flex items-center gap-1.5">
                                        <select
                                            value={selectedMarcaModal}
                                            onChange={(e) => {
                                                setSelectedMarcaModal(e.target.value);
                                                setSelectedProductId('');
                                            }}
                                            className="text-xs py-1.5 px-2.5 border rounded-lg bg-background text-foreground focus:ring-2 focus:ring-primary/20 outline-none min-w-[150px] sm:min-w-[190px] cursor-pointer font-medium"
                                        >
                                            <option value="">Todas las marcas</option>
                                            {marcas?.filter((m: any) => m.activo !== false).map((m: any) => (
                                                <option key={m.id} value={m.id}>
                                                    {m.nombre}
                                                </option>
                                            ))}
                                        </select>
                                        {selectedMarcaModal && (
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    setSelectedMarcaModal('');
                                                    setSelectedProductId('');
                                                }}
                                                title="Limpiar filtro de marca"
                                                className="p-1 text-muted-foreground hover:text-foreground rounded-md hover:bg-muted text-xs transition-colors cursor-pointer"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                            </button>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                        <div className="p-4 space-y-4">
                            {!isViewing && (
                                <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
                                    <div className="flex-1 min-w-0">
                                        <SearchableSelect
                                            value={selectedProductId}
                                            onChange={(val) => setSelectedProductId(String(val || ''))}
                                            options={productOptions}
                                            placeholder={selectedMarcaNombre ? `Buscar producto de ${selectedMarcaNombre}...` : "Seleccione un producto para agregar..."}
                                            searchPlaceholder={selectedMarcaNombre ? `Filtrando por ${selectedMarcaNombre}...` : "Buscar producto por código, nombre, línea, marca..."}
                                        />
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            if (selectedProductId) {
                                                addProductToDetail(selectedProductId);
                                                setSelectedProductId('');
                                            }
                                        }}
                                        disabled={!selectedProductId}
                                        className="w-full sm:w-auto px-5 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold hover:bg-primary/90 shadow-sm transition-all whitespace-nowrap flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                                    >
                                        <ShoppingCart className="w-4 h-4 shrink-0" />
                                        <span>Añadir Producto</span>
                                    </button>
                                </div>
                            )}

                            <div className="bg-muted/30 border rounded-xl overflow-x-auto">
                            <table className="w-full text-left border-collapse min-w-[650px]">
                                <thead>
                                    <tr className="bg-muted/50 border-y">
                                        <th className="p-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">Producto</th>
                                        <th className="p-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground text-center">Lote</th>
                                        <th className="p-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground text-center">Venc.</th>
                                        <th className="p-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground text-center">Cant.</th>
                                        <th className="p-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground text-center">P.Unit</th>
                                        <th className="p-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground text-center">Subtotal</th>
                                        <th className="p-3"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y">
                                    {newNota.detalles.length === 0 && (
                                        <tr>
                                            <td colSpan={7} className="p-8 text-center text-muted-foreground italic">
                                                No hay productos agregados.
                                            </td>
                                        </tr>
                                    )}
                                    {newNota.detalles.map((det: any, index: number) => (
                                        <tr key={index} className="hover:bg-accent/30 transition-colors">
                                            <td className="p-3">
                                                <div className="font-medium text-xs">{det.producto?.nombre}</div>
                                                <div className="text-[10px] text-muted-foreground font-mono">{det.producto?.codigo}</div>
                                            </td>
                                            <td className="p-3 text-center">
                                                <input disabled={isViewing} type="text" value={det.numeroLote || ''}
                                                    onChange={(e) => updateDetail(index, 'numeroLote', e.target.value)}
                                                    className="w-24 p-2 border rounded-lg bg-background text-center text-xs text-foreground placeholder:text-muted-foreground/60 focus:ring-2 focus:ring-primary/20 hover:border-primary/50 outline-none transition-all font-mono disabled:opacity-75 disabled:bg-muted/30"
                                                    placeholder="Lote"
                                                />
                                            </td>
                                            <td className="p-3 text-center">
                                                <input disabled={isViewing} type="date" value={det.fechaVencimiento ? det.fechaVencimiento.split('T')[0] : ''}
                                                    onChange={(e) => updateDetail(index, 'fechaVencimiento', e.target.value)}
                                                    className="w-32 p-2 border rounded-lg bg-background text-center text-xs text-foreground focus:ring-2 focus:ring-primary/20 hover:border-primary/50 outline-none transition-all disabled:opacity-75 disabled:bg-muted/30"
                                                    title="Fecha de Vencimiento"
                                                />
                                            </td>
                                            <td className="p-3 text-center">
                                                <input disabled={isViewing} type="number" min="1" value={det.cantidad}
                                                    onChange={(e) => updateDetail(index, 'cantidad', parseFloat(e.target.value) || 0)}
                                                    className="w-20 p-2 border rounded-lg bg-background text-center text-sm text-foreground focus:ring-2 focus:ring-primary/20 hover:border-primary/50 outline-none transition-all font-medium disabled:opacity-75 disabled:bg-muted/30"
                                                />
                                            </td>
                                            <td className="p-3 text-center">
                                                <input disabled={isViewing} type="number" min="0" step="0.01" value={det.precioUnitario}
                                                    onChange={(e) => updateDetail(index, 'precioUnitario', parseFloat(e.target.value) || 0)}
                                                    className="w-24 p-2 border rounded-lg bg-background text-center text-sm text-foreground focus:ring-2 focus:ring-primary/20 hover:border-primary/50 outline-none transition-all font-medium disabled:opacity-75 disabled:bg-muted/30"
                                                />
                                            </td>
                                            <td className="p-3 text-center font-bold text-xs">
                                                {formatCurrency(det.subtotal, newNota.moneda)}
                                            </td>
                                            <td className="p-3 text-right">
                                                {!isViewing && (
                                                    <button type="button" onClick={() => removeDetail(index)} className="text-destructive hover:scale-110 transition-transform cursor-pointer">
                                                        <Trash2 className="w-4 h-4" />
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </div>

                <div className="space-y-2">
                    <label className="text-sm font-medium flex items-center gap-2 italic text-muted-foreground">Observaciones Internas</label>
                        <textarea disabled={isViewing} value={newNota.observaciones}
                            onChange={(e) => setNewNota({ ...newNota, observaciones: e.target.value })}
                            className="w-full p-2.5 border rounded-lg bg-background text-sm text-foreground placeholder:text-muted-foreground/60 focus:ring-2 focus:ring-primary/20 outline-none min-h-[60px] transition-all hover:border-primary/50"
                            placeholder="Ej: Factura #12345, entrega parcial, etc."
                        />
                    </div>

                    <div className="fixed bottom-0 right-0 w-full max-w-4xl p-4 md:p-6 bg-card border-t flex flex-wrap items-center justify-between gap-4 shadow-[0_-10px_40px_rgba(0,0,0,0.1)] z-10">
                        <div className="flex items-center gap-6">
                            <div className="flex flex-col gap-1.5 items-end pr-6 border-r text-xs font-bold w-60">
                                <div className="flex justify-between w-full">
                                    <span className="text-muted-foreground font-medium">Subtotal:</span>
                                    <span>{formatCurrency(calculateTotals().subtotal, newNota.moneda)}</span>
                                </div>
                                <div className="flex justify-between w-full items-center gap-2">
                                    <span className="text-muted-foreground font-medium">Descuento (%):</span>
                                    <input disabled={isViewing} type="number" min="0" max="100" step="0.1"
                                        className="w-16 px-2.5 py-1 border rounded-lg bg-background text-left text-xs text-foreground focus:ring-2 focus:ring-primary/20 hover:border-primary/50 outline-none transition-all font-semibold"
                                        value={newNota.descuentoPorcentaje}
                                        onChange={(e) => setNewNota({ ...newNota, descuentoPorcentaje: parseFloat(e.target.value) || 0 })}
                                    />
                                </div>
                                {calculateTotals().desc1 > 0 && (
                                    <div className="flex justify-between w-full text-red-600 dark:text-red-400">
                                        <span>Desc. aplicado:</span>
                                        <span>-{formatCurrency(calculateTotals().desc1, newNota.moneda)}</span>
                                    </div>
                                )}
                            </div>
                            <div className="flex flex-col">
                                <span className="text-[10px] uppercase font-bold text-muted-foreground tracking-widest flex items-center gap-1">
                                    <Calculator className="w-3 h-3 text-primary" /> Total Compra
                                </span>
                                <span className="text-2xl font-black text-primary">{formatCurrency(calculateTotals().total, newNota.moneda)}</span>
                            </div>
                        </div>
                        <div className="flex gap-2">
                            <button
                                type="button"
                                onClick={() => setIsCreating(false)}
                                className="px-6 py-2.5 border rounded-xl text-sm font-semibold hover:bg-accent hover:scale-[1.02] active:scale-95 transition-all shadow-sm"
                            >
                                {isViewing ? 'Cerrar' : 'Cancelar'}
                            </button>
                            
                            {isViewing && (
                                <>
                                    <button
                                        type="button"
                                        onClick={handlePrintIndividualCompra}
                                        className="px-6 py-2.5 bg-secondary text-secondary-foreground rounded-xl text-sm font-bold shadow-md hover:bg-secondary/90 transition-all active:scale-95 flex items-center gap-2"
                                    >
                                        <Printer className="w-4 h-4" /> Imprimir
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const currentComp = purchases?.find(p => p.id === newNota.id) || newNota;
                                            handleOpenWhatsAppModal(currentComp);
                                        }}
                                        className="px-6 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-sm font-bold shadow-md hover:scale-[1.02] transition-all active:scale-95 flex items-center gap-2"
                                    >
                                        <MessageCircle className="w-4 h-4" /> WhatsApp
                                    </button>
                                </>
                            )}

                            {!isViewing && (
                                <button
                                    type="submit"
                                    disabled={createMutation.isPending || updateMutation.isPending}
                                    className="px-6 py-2.5 bg-primary text-primary-foreground rounded-xl text-sm font-bold shadow-md hover:opacity-90 hover:scale-[1.02] active:scale-95 transition-all flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:scale-100"
                                >
                                    <CheckCircle className="w-4 h-4" />
                                    {createMutation.isPending
                                        ? 'Registrando...'
                                        : updateMutation.isPending
                                            ? 'Actualizando...'
                                            : isEditing
                                                ? 'Actualizar'
                                                : 'Registrar'}
                                </button>
                            )}
                        </div>
                    </div>
                </form>
            </Sheet>

            {/* Modal de Confirmación de Anulación */}
            <Modal
                isOpen={!!anularConfirmId}
                onClose={() => setAnularConfirmId(null)}
                title={
                    <span className="flex items-center gap-2 text-destructive font-bold">
                        <AlertTriangle className="w-5 h-5 text-destructive" />
                        Confirmar Anulación
                    </span>
                }
                className="max-w-md"
            >
                <div className="space-y-4">
                    <p className="text-sm text-muted-foreground leading-relaxed">
                        ¿Estás seguro de que deseas anular esta compra? Esta acción revertirá el stock de los productos ingresados y cambiará el estado de la nota a <span className="font-bold text-destructive">ANULADA</span>.
                    </p>
                    <div className="flex justify-end gap-3 pt-4 border-t">
                        <button
                            type="button"
                            onClick={() => setAnularConfirmId(null)}
                            className="px-4 py-2 border rounded-lg text-sm font-semibold hover:bg-accent transition-all"
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                if (anularConfirmId) {
                                    anularMutation.mutate(anularConfirmId);
                                    setAnularConfirmId(null);
                                }
                            }}
                            className="px-4 py-2 bg-destructive text-destructive-foreground rounded-lg text-sm font-bold shadow-sm hover:opacity-90 transition-all flex items-center gap-2"
                        >
                            <Trash2 className="w-4 h-4" />
                            Sí, Anular
                        </button>
                    </div>
                </div>
            </Modal>

            <CostoImportacionModal
                isOpen={isCostoImportacionOpen}
                onClose={() => {
                    setIsCostoImportacionOpen(false);
                    setSelectedCompraForImportacion(null);
                }}
                compra={selectedCompraForImportacion}
                sucursales={sucursales || []}
                ciudades={ciudades || []}
                canManage={canGestionarCostoImportacion}
                onSuccess={() => {
                    queryClient.invalidateQueries({ queryKey: ['purchases'] });
                    queryClient.invalidateQueries({ queryKey: ['products'] });
                }}
            />

            {/* Modal para Enviar Orden de Compra por WhatsApp */}
            <Modal
                isOpen={whatsappModalData.isOpen}
                onClose={() => setWhatsappModalData(prev => ({ ...prev, isOpen: false, compra: null }))}
                title={
                    <span className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-bold text-lg">
                        <MessageCircle className="w-5 h-5 text-emerald-600" />
                        Enviar Orden de Compra por WhatsApp
                    </span>
                }
                className="max-w-lg"
            >
                {whatsappModalData.compra && (
                    <div className="space-y-4">
                        {/* Card resumen de la Orden de Compra */}
                        <div className="p-3.5 bg-muted/40 border rounded-xl space-y-1 text-sm">
                            <div className="flex justify-between items-center font-bold">
                                <span className="text-foreground">Orden de Compra N° {whatsappModalData.compra.numero || whatsappModalData.compra.id}</span>
                                <span className="text-primary text-base">
                                    {formatCurrency(whatsappModalData.compra.total, whatsappModalData.compra.moneda)}
                                </span>
                            </div>
                            <div className="text-xs text-muted-foreground flex justify-between items-center">
                                <span>Proveedor: {whatsappModalData.compra.proveedor?.empresa || (whatsappModalData.compra.proveedor?.persona ? `${whatsappModalData.compra.proveedor.persona.nombres} ${whatsappModalData.compra.proveedor.persona.apellidos}` : 'Proveedor')}</span>
                                <span>{formatDate(whatsappModalData.compra.fecha)}</span>
                            </div>
                            {whatsappModalData.compra.proveedor?.persona && (
                                <div className="text-xs text-muted-foreground pt-1 border-t border-border/40">
                                    Contacto: {whatsappModalData.compra.proveedor.persona.nombres} {whatsappModalData.compra.proveedor.persona.apellidos} {whatsappModalData.compra.proveedor.persona.telefono ? `(${whatsappModalData.compra.proveedor.persona.telefono})` : ''}
                                </div>
                            )}
                        </div>

                        {/* Campo Número Destinatario con Código de País Internacional */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                                <span>Número de WhatsApp Proveedor</span>
                                <span className="text-[10px] text-muted-foreground font-normal">Nacional o Exterior</span>
                            </label>
                            <div className="flex rounded-lg border bg-background overflow-hidden focus-within:ring-2 focus-within:ring-primary/20">
                                <select
                                    value={whatsappModalData.countryCode}
                                    onChange={(e) => setWhatsappModalData(prev => ({ ...prev, countryCode: e.target.value }))}
                                    className="px-2.5 py-2 bg-muted text-xs font-semibold text-foreground border-r outline-none cursor-pointer"
                                >
                                    {COUNTRY_CODES.map((c) => (
                                        <option key={c.code} value={c.code}>
                                            {c.flag} {c.label}
                                        </option>
                                    ))}
                                </select>
                                <input
                                    type="text"
                                    value={whatsappModalData.phone}
                                    onChange={(e) => setWhatsappModalData(prev => ({ ...prev, phone: e.target.value }))}
                                    placeholder={whatsappModalData.countryCode === '+591' ? 'Ej. 70012345' : 'Ej. 9 11 2345 6789'}
                                    className="flex-1 px-3 py-2 text-sm bg-transparent outline-none font-medium"
                                />
                            </div>
                            <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                                <span>
                                    Número final: <strong className="font-mono text-emerald-700 dark:text-emerald-400">+{getFullPhoneNumber(whatsappModalData.countryCode, whatsappModalData.phone) || '...'}</strong>
                                </span>
                                {whatsappModalData.countryCode === '+591' && (
                                    <span>Bolivia (+591 auto)</span>
                                )}
                            </div>
                        </div>

                        {/* Canal de WhatsApp Automático de la Sucursal */}
                        <div className="p-3 bg-muted/30 border rounded-xl flex items-center justify-between gap-3">
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className="p-2 bg-primary/10 rounded-lg shrink-0">
                                    <Building2 className="w-4 h-4 text-primary" />
                                </div>
                                <div className="flex flex-col min-w-0">
                                    <span className="text-[11px] text-muted-foreground font-medium">Canal de Envío (Sucursal):</span>
                                    {(() => {
                                        const curBranch = whatsappBranches?.find(b => String(b.sucursalId) === String(whatsappModalData.sucursalId));
                                        const foundSucursal = sucursales?.find(s => String(s.id) === String(whatsappModalData.sucursalId));
                                        const ciudadNombre = curBranch?.ciudadNombre || (foundSucursal?.ciudad as any)?.nombre;
                                        const branchName = curBranch?.sucursalNombre || foundSucursal?.nombre || 'Sucursal Central';
                                        const branchDisplay = ciudadNombre ? `${branchName} (${ciudadNombre})` : branchName;
                                        return (
                                            <span className="text-xs font-bold text-foreground truncate">{branchDisplay}</span>
                                        );
                                    })()}
                                </div>
                            </div>
                            {(() => {
                                const curBranch = whatsappBranches?.find(b => String(b.sucursalId) === String(whatsappModalData.sucursalId));
                                const isConn = curBranch?.status === 'CONNECTED';
                                return (
                                    <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full flex items-center gap-1.5 border shrink-0 transition-colors ${
                                        isConn 
                                            ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20' 
                                            : 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20'
                                    }`}>
                                        <span className={`w-2 h-2 rounded-full shrink-0 ${isConn ? 'bg-emerald-500 animate-pulse' : 'bg-red-500'}`}></span>
                                        <span>{isConn ? 'Bot Conectado' : 'Bot No Conectado'}</span>
                                    </span>
                                );
                            })()}
                        </div>

                        {/* Mensaje adicional opcional */}
                        <div className="space-y-1.5">
                            <label className="text-xs font-semibold text-muted-foreground">Mensaje o Nota Opcional (Pie del PDF)</label>
                            <textarea
                                rows={2}
                                value={whatsappModalData.customMessage}
                                onChange={(e) => setWhatsappModalData(prev => ({ ...prev, customMessage: e.target.value }))}
                                placeholder="Escribe una nota personalizada si deseas acompañar el PDF con un mensaje específico..."
                                className="w-full p-2.5 border rounded-lg bg-background text-xs outline-none focus:ring-2 focus:ring-primary/20 placeholder:text-muted-foreground/60"
                            />
                        </div>

                        {/* Botones de acción */}
                        <div className="pt-3 border-t flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2">
                            {/* Fallback WhatsApp Web */}
                            {(() => {
                                const fullPhone = getFullPhoneNumber(whatsappModalData.countryCode, whatsappModalData.phone);
                                const defaultText = encodeURIComponent(
                                    `Estimado(s) *${whatsappModalData.compra.proveedor?.empresa || 'Proveedor'}*, le enviamos la Orden de Compra N° ${whatsappModalData.compra.numero || whatsappModalData.compra.id} emitida por GIPAAF.`
                                );
                                const waLink = `https://wa.me/${fullPhone}?text=${defaultText}`;

                                return (
                                    <a
                                        href={fullPhone ? waLink : '#'}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        onClick={(e) => {
                                            if (!fullPhone) {
                                                e.preventDefault();
                                                toast.error('Ingrese un número de teléfono para abrir WhatsApp Web');
                                            }
                                        }}
                                        className={`px-3 py-2 border rounded-lg text-xs font-semibold text-muted-foreground hover:text-foreground hover:bg-accent flex items-center justify-center gap-1.5 transition-colors ${!fullPhone ? 'opacity-50 cursor-not-allowed' : ''}`}
                                        title="Abrir chat directo en WhatsApp Web"
                                    >
                                        <ExternalLink className="w-3.5 h-3.5 text-emerald-600" />
                                        <span>WhatsApp Web</span>
                                    </a>
                                );
                            })()}

                            {(() => {
                                const curBranch = whatsappBranches?.find(b => String(b.sucursalId) === String(whatsappModalData.sucursalId));
                                const isConn = curBranch?.status === 'CONNECTED';

                                return (
                                    <div className="flex items-center gap-2 justify-end">
                                        <button
                                            type="button"
                                            onClick={() => setWhatsappModalData(prev => ({ ...prev, isOpen: false, compra: null }))}
                                            className="px-4 py-2 border rounded-lg text-xs font-semibold hover:bg-accent transition-all"
                                        >
                                            Cancelar
                                        </button>
                                        <button
                                            type="button"
                                            disabled={sendWhatsAppMutation.isPending || !whatsappModalData.phone.trim() || !isConn}
                                            title={!isConn ? 'El bot de WhatsApp no está conectado en esta sucursal' : undefined}
                                            onClick={() => {
                                                if (!whatsappModalData.compra) return;
                                                if (!isConn) {
                                                    toast.error('El bot de WhatsApp de esta sucursal no está conectado');
                                                    return;
                                                }
                                                const fullPhone = getFullPhoneNumber(whatsappModalData.countryCode, whatsappModalData.phone);
                                                if (!fullPhone) {
                                                    toast.error('Ingrese el número de teléfono del proveedor');
                                                    return;
                                                }
                                                sendWhatsAppMutation.mutate({
                                                    compraId: whatsappModalData.compra.id,
                                                    phone: fullPhone,
                                                    sucursalId: whatsappModalData.sucursalId ? Number(whatsappModalData.sucursalId) : undefined,
                                                    message: whatsappModalData.customMessage.trim() || undefined
                                                });
                                            }}
                                            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold shadow-sm transition-all flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
                                        >
                                            {sendWhatsAppMutation.isPending ? (
                                                <>
                                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                    Enviando PDF...
                                                </>
                                            ) : (
                                                <>
                                                    <Send className="w-3.5 h-3.5" />
                                                    Enviar PDF
                                                </>
                                            )}
                                        </button>
                                    </div>
                                );
                            })()}
                        </div>
                    </div>
                )}
            </Modal>
        </div>
    );
};

export default ComprasPage;










