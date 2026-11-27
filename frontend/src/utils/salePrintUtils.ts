import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { getBase64ImageFromURL, printJsPdf } from './exportUtils';
import { numeroALetras, formatCurrency, formatCurrencyAmount } from './currencyUtils';
import { getClientDisplayName } from './clientUtils';
import { sortDetallesByMarcaAndProduct } from './sortUtils';
import { format } from 'date-fns';

export interface GenerateSalePdfOptions {
    products?: any[];
    clients?: any[];
    vendedores?: any[];
}

export const calculateNotaTotals = (nota: any) => {
    const rawSubtotal = (nota.detalles || []).reduce((acc: number, det: any) => {
        const cant = Number(det.cantidad) || 0;
        const pu = Number(det.precioUnitario) || 0;
        return acc + (cant * pu);
    }, 0);

    const desc1Pct = Number(nota.descuentoPorcentaje) || 0;
    const descFijoPct = Boolean(nota.aplicaDescuentoFijo) ? 3 : 0;
    const desc2Pct = Number(nota.descuentoPromocionPorcentaje) || 0;

    let subAfterD1 = rawSubtotal;
    let desc1 = 0;
    if (desc1Pct > 0) {
        desc1 = rawSubtotal * (desc1Pct / 100);
        subAfterD1 = rawSubtotal - desc1;
    }

    let descFijo = 0;
    let subAfterFijo = subAfterD1;
    if (descFijoPct > 0) {
        descFijo = subAfterD1 * (descFijoPct / 100);
        subAfterFijo = subAfterD1 - descFijo;
    }

    let desc2 = 0;
    if (desc2Pct > 0) {
        desc2 = subAfterFijo * (desc2Pct / 100);
    }

    const calculatedTotal = Math.max(0, subAfterFijo - desc2);
    const finalTotal = nota.total !== undefined ? Number(nota.total) : calculatedTotal;
    const finalSubtotal = nota.subtotal !== undefined ? Number(nota.subtotal) : rawSubtotal;

    return {
        subtotal: finalSubtotal,
        desc1: Number(nota.descuento) || desc1,
        descFijo: Number(nota.descuentoFijo) || descFijo,
        desc2: Number(nota.descuentoPromocion) || desc2,
        total: finalTotal
    };
};

export const generateSalePdfDoc = async (nota: any, options?: GenerateSalePdfOptions): Promise<jsPDF> => {
    const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4'
    });

    try {
        const logoBase64 = await getBase64ImageFromURL('/logo.jpeg');
        doc.addImage(logoBase64, 'JPEG', 14, 10, 45, 15);
    } catch (e) {
        console.warn('Could not load logo for PDF', e);
    }

    doc.setFontSize(14);
    doc.setTextColor(30, 30, 30);
    doc.setFont('helvetica', 'bold');
    doc.text('Nota de Venta Nro ' + (nota.numero || nota.id || 'S/N'), 196, 18, { align: 'right' });

    doc.setTextColor(60, 60, 60);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    let currentY = 32;

    const fechaRaw = nota.fecha ? String(nota.fecha).split('T')[0] : '';
    const fechaFormatted = fechaRaw ? fechaRaw.split('-').reverse().join('/') : '';
    doc.text(`Fecha: ${fechaFormatted}`, 14, currentY);

    const sucursalNombre = nota.sucursal?.nombre || (typeof nota.sucursal === 'string' ? nota.sucursal : '');
    if (sucursalNombre) {
        doc.text(`Sucursal: ${sucursalNombre}`, 80, currentY);
    }
    currentY += 5;

    let clienteNombre = 'Cliente Final';
    if (nota.cliente) {
        clienteNombre = getClientDisplayName(nota.cliente);
    } else if (nota.clienteId && options?.clients) {
        const c = options.clients.find((cli: any) => String(cli.id) === String(nota.clienteId));
        if (c) clienteNombre = getClientDisplayName(c);
    }
    doc.text(`Cliente: ${clienteNombre}`, 14, currentY);

    let vendedorNombre = '';
    if (nota.vendedor) {
        vendedorNombre = `${nota.vendedor.nombres || ''} ${nota.vendedor.apellidos || ''}`.trim() || nota.vendedor.nombre || '';
    } else if (nota.vendedorId && options?.vendedores) {
        const v = options.vendedores.find((ve: any) => String(ve.id) === String(nota.vendedorId));
        if (v) vendedorNombre = `${v.nombres || ''} ${v.apellidos || ''}`.trim();
    }
    if (vendedorNombre) {
        doc.text(`Vendedor: ${vendedorNombre}`, 80, currentY);
    }
    currentY += 5;

    const docTipo = nota.conFactura ? `CF:${nota.numeroFactura || '0'}` : `XF:${nota.numeroFactura || '0'}`;
    doc.text(`Documento: ${docTipo}`, 14, currentY);

    let pagoTexto = 'Al Contado';
    if (nota.tipoPago === 'CREDITO' || (Number(nota.diasCredito) > 0)) {
        const diasCred = Number(nota.diasCredito) || 0;
        if (nota.fechaVencimiento) {
            const vencStr = format(new Date(String(nota.fechaVencimiento).substring(0, 10) + 'T00:00:00'), 'dd/MM/yyyy');
            pagoTexto = `A Crédito (${diasCred} días - Vence: ${vencStr})`;
        } else {
            const baseDateStr = fechaRaw || format(new Date(), 'yyyy-MM-dd');
            const d = new Date(baseDateStr + 'T00:00:00');
            d.setDate(d.getDate() + diasCred);
            const vencStr = format(d, 'dd/MM/yyyy');
            pagoTexto = `A Crédito (${diasCred} días - Vence: ${vencStr})`;
        }
    }
    doc.text(`Condición: ${pagoTexto}`, 80, currentY);

    const detalles = nota.detalles || [];
    const hasItemDiscount = detalles.some((det: any) => Number(det.descuentoPorcentaje) > 0 || Boolean(det.aplicaDescuentoFijo));

    const tableColumn = hasItemDiscount
        ? ['Código', 'Producto', 'Cant.', 'P.Unit (Bs.)', 'Desc. %', 'Subtotal (Bs.)']
        : ['Código', 'Producto', 'Cant.', 'P.Unit (Bs.)', 'Subtotal (Bs.)'];

    const sortedDetalles = sortDetallesByMarcaAndProduct(detalles, options?.products);
    const tableRows = sortedDetalles.map((det: any) => {
        const descPct = Number(det.descuentoPorcentaje) || 0;
        const hasFijo = Boolean(det.aplicaDescuentoFijo);

        const row = [
            det.producto?.codigo || '-',
            det.producto?.nombre || '-',
            (det.cantidad || 0).toString(),
            formatCurrencyAmount(det.precioUnitario)
        ];

        if (hasItemDiscount) {
            const parts: string[] = [];
            if (descPct > 0) parts.push(`${descPct}%`);
            if (hasFijo) parts.push('3% Fijo');
            row.push(parts.length > 0 ? parts.join(' + ') : '0%');
        }

        row.push(formatCurrencyAmount(det.subtotal));
        return row;
    });

    autoTable(doc, {
        startY: currentY + 4,
        head: [tableColumn],
        body: tableRows,
        theme: 'grid',
        styles: {
            font: 'helvetica',
            fontSize: 8,
            cellPadding: { top: 1, right: 2, bottom: 1, left: 2 },
            valign: 'middle',
            textColor: [30, 30, 30],
            lineColor: [200, 200, 200],
            lineWidth: 0.1,
        },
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
        columnStyles: hasItemDiscount ? {
            2: { halign: 'center' },
            3: { halign: 'right' },
            4: { halign: 'center' },
            5: { halign: 'right' }
        } : {
            2: { halign: 'center' },
            3: { halign: 'right' },
            4: { halign: 'right' }
        }
    });

    let finalY = (doc as any).lastAutoTable?.finalY || currentY + 6;
    const totals = calculateNotaTotals(nota);

    const sonText = `Son: ${numeroALetras(totals.total)}`;
    const sonLines = doc.splitTextToSize(sonText, 110);
    const sonHeight = Math.max(0, (sonLines.length - 1) * 4);

    let obsHeight = 0;
    let obsLines: string[] = [];
    if (nota.observaciones) {
        obsLines = doc.splitTextToSize(nota.observaciones, 110);
        obsHeight = 4 + (obsLines.length * 4);
    }
    const leftContentHeight = sonHeight + obsHeight;

    let rightLinesCount = 2;
    if (totals.desc1 > 0) rightLinesCount++;
    if (totals.descFijo > 0) rightLinesCount++;
    if (totals.desc2 > 0) rightLinesCount++;
    const rightHeight = (rightLinesCount - 1) * 4.2;

    const summaryContentHeight = Math.max(leftContentHeight, rightHeight) + 5;
    const totalFooterHeight = summaryContentHeight + 15;

    if (finalY + totalFooterHeight > 280) {
        doc.addPage();
        finalY = 20;
    }

    let currentTotalY = finalY + 5;

    doc.setFontSize(9);
    doc.setTextColor(40, 40, 40);
    doc.setFont('helvetica', 'normal');

    doc.text(`Subtotal: ${formatCurrency(totals.subtotal)}`, 196, currentTotalY, { align: 'right' });
    currentTotalY += 4.2;
    if (totals.desc1 > 0) {
        doc.text(`Descuento (${nota.descuentoPorcentaje || 0}%): -${formatCurrency(totals.desc1)}`, 196, currentTotalY, { align: 'right' });
        currentTotalY += 4.2;
    }
    if (totals.descFijo > 0) {
        doc.text(`Descuento Fijo (3%): -${formatCurrency(totals.descFijo)}`, 196, currentTotalY, { align: 'right' });
        currentTotalY += 4.2;
    }
    if (totals.desc2 > 0) {
        doc.text(`Promoción (${nota.descuentoPromocionPorcentaje || 0}%): -${formatCurrency(totals.desc2)}`, 196, currentTotalY, { align: 'right' });
        currentTotalY += 4.2;
    }

    doc.setFontSize(10.5);
    doc.setFont('helvetica', 'bold');
    doc.text(`Total: ${formatCurrency(totals.total)}`, 196, currentTotalY, { align: 'right' });

    const startSonY = finalY + 5;
    doc.setFontSize(9);
    doc.setFont('helvetica', 'normal');
    doc.text(sonLines, 14, startSonY);

    let leftEndY = startSonY + sonHeight;

    if (nota.observaciones) {
        const obsStartY = leftEndY + 4;
        doc.setFontSize(8.5);
        doc.setTextColor(80, 80, 80);
        doc.setFont('helvetica', 'normal');
        doc.text('Notas:', 14, obsStartY);
        doc.setFont('helvetica', 'italic');
        doc.text(obsLines, 14, obsStartY + 3.8);
        leftEndY = obsStartY + 3.8 + Math.max(0, (obsLines.length - 1) * 3.8);
    }

    const bottomContentY = Math.max(currentTotalY, leftEndY);
    let signatureY = bottomContentY + 10;

    if (signatureY > 275) {
        doc.addPage();
        signatureY = 30;
    }

    doc.setDrawColor(160, 160, 160);
    doc.setLineDashPattern([1, 1], 0);
    doc.line(20, signatureY, 68, signatureY);
    doc.line(81, signatureY, 129, signatureY);
    doc.line(142, signatureY, 190, signatureY);

    doc.setFontSize(8.5);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(60, 60, 60);
    doc.text('ALMACEN', 44, signatureY + 4.5, { align: 'center' });
    doc.text('VENDEDOR', 105, signatureY + 4.5, { align: 'center' });
    doc.text('RECIBIDO POR', 166, signatureY + 4.5, { align: 'center' });

    return doc;
};

export const printSalePdf = async (nota: any, options?: GenerateSalePdfOptions) => {
    const doc = await generateSalePdfDoc(nota, options);
    printJsPdf(doc);
};

export const downloadSalePdf = async (nota: any, options?: GenerateSalePdfOptions, filename?: string) => {
    const doc = await generateSalePdfDoc(nota, options);
    const fname = filename || `nota_venta_${nota.numero || nota.id || 'doc'}.pdf`;
    doc.save(fname);
};
