import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import * as XLSX from 'xlsx';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';

export interface ExportColumn {
  header: string;
  dataKey: string;
}

// Convert image URL to base64
export const getBase64ImageFromURL = (url: string): Promise<string> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'Anonymous';
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0);
        const dataURL = canvas.toDataURL('image/jpeg');
        resolve(dataURL);
      };
      img.onerror = error => reject(error);
      img.src = url;
    });
};

export const printJsPdf = (doc: jsPDF) => {
  doc.autoPrint();
  const blobUrl = String(doc.output('bloburl'));
  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.top = '0';
  iframe.style.left = '0';
  iframe.style.width = '1px';
  iframe.style.height = '1px';
  iframe.style.border = '0';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  iframe.src = blobUrl;
  document.body.appendChild(iframe);

  iframe.onload = () => {
    setTimeout(() => {
      try {
        iframe.contentWindow?.focus();
        iframe.contentWindow?.print();
      } catch (err) {
        console.error('Error triggering print on iframe:', err);
      }
    }, 200);
  };

  setTimeout(() => {
    if (document.body.contains(iframe)) {
      document.body.removeChild(iframe);
    }
    URL.revokeObjectURL(blobUrl);
  }, 120000);
};

export const exportToPDF = async (
  title: string, 
  columns: ExportColumn[], 
  data: any[],
  filename: string,
  subtitle?: string,
  footer?: Record<string, string> | Array<Record<string, string>>,
  orientation?: 'portrait' | 'landscape'
) => {
  // Use specified orientation or fallback to landscape when there are 7 or more columns
  const isLandscape = orientation ? orientation === 'landscape' : columns.length >= 7;
  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4'
  });
  
  const pageWidth = isLandscape ? 297 : 210;
  const marginX = 14;
  const rightX = pageWidth - marginX;

  // Logo: 38x16 mm
  try {
    const logoBase64 = await getBase64ImageFromURL('/logo.jpeg');
    doc.addImage(logoBase64, 'JPEG', marginX, 10, 38, 16);
  } catch (e) {
    console.warn('Could not load logo for PDF', e);
  }

  doc.setFontSize(14);
  doc.setTextColor(50, 50, 50);
  doc.setFont('helvetica', 'bold');
  doc.text(title, rightX, 17, { align: 'right' });
  
  const dateStr = format(new Date(), "dd 'de' MMMM, yyyy - HH:mm", { locale: es });
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(100, 100, 100);
  doc.text(`Fecha: ${dateStr}`, rightX, 23, { align: 'right' });

  // Filters text comfortably below logo (starts at 31mm)
  let tableStartY = 33;
  if (subtitle) {
    doc.setFontSize(8.5);
    doc.setTextColor(80, 80, 80);
    const splitSubtitle = doc.splitTextToSize(`Filtros: ${subtitle}`, pageWidth - (marginX * 2));
    doc.text(splitSubtitle, marginX, 31);
    tableStartY = 31 + (splitSubtitle.length * 4) + 3;
  }

  const tableData = data.map(row => {
    return columns.map(col => {
      let val = row[col.dataKey];
      if (typeof val === 'boolean') return val ? 'Activo' : 'Inactivo';
      return val ?? '-';
    });
  });

  const footArray = footer ? (Array.isArray(footer) ? footer : [footer]) : [];
  const footData = footArray.length > 0 ? footArray.map(f => columns.map(c => f[c.dataKey] ?? '')) : undefined;

  autoTable(doc, {
    head: [columns.map(c => c.header)],
    body: tableData,
    foot: footData,
    showFoot: footData ? 'lastPage' : 'never',
    startY: tableStartY,
    margin: { left: marginX, right: marginX },
    styles: {
      font: 'helvetica',
      fontSize: !isLandscape && columns.length >= 9 ? 7.5 : (isLandscape ? 8.5 : (columns.length > 5 ? 8 : 9)),
      cellPadding: !isLandscape && columns.length >= 9 ? 1.8 : (isLandscape ? 2.5 : 3),
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fillColor: [41, 128, 185],
      textColor: 255,
      fontStyle: 'bold',
      halign: 'center',
    },
    footStyles: {
      fillColor: [255, 255, 255],
      textColor: [30, 41, 59],
      fontStyle: 'bold',
      halign: 'right',
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252]
    },
    didParseCell: (data) => {
      const colKey = columns[data.column.index]?.dataKey?.toLowerCase() || '';
      
      // Alignment per column type
      if (
        colKey.includes('total') || 
        colKey.includes('subtotal') || 
        colKey.includes('descuento') || 
        colKey.includes('monto') || 
        colKey.includes('precio') || 
        colKey.includes('saldo') || 
        colKey.includes('cantidad') ||
        colKey.includes('existencia') ||
        colKey.includes('stock') ||
        colKey.startsWith('stock_') ||
        colKey.includes('costo') || 
        colKey.includes('margen') || 
        colKey.includes('cuenta') ||
        colKey.includes('credito') ||
        colKey.includes('abono')
      ) {
        if (data.section === 'body') {
          data.cell.styles.halign = 'right';
        }
      } else if (
        colKey.includes('estado') || 
        colKey.includes('fecha') || 
        colKey.includes('numero') || 
        colKey === 'id' || 
        colKey === 'tipo'
      ) {
        if (data.section === 'body') {
          data.cell.styles.halign = 'center';
        }
      }

      if (data.section === 'body') {
        const rawText = String(data.cell.raw || '');
        if (rawText === 'Activo' || rawText === 'CONFIRMADA' || rawText === 'PAGADO') {
          data.cell.styles.textColor = [22, 163, 74]; // green
          data.cell.styles.fontStyle = 'bold';
        } else if (rawText === 'Inactivo' || rawText === 'ANULADA') {
          data.cell.styles.textColor = [220, 38, 38]; // red
          data.cell.styles.fontStyle = 'bold';
        } else if (rawText === 'PENDIENTE') {
          data.cell.styles.textColor = [202, 138, 4]; // yellow/amber
          data.cell.styles.fontStyle = 'bold';
        }
      }
    }
  });

  doc.save(`${filename}.pdf`);
};

export const isCodeOrIdColumn = (colKey?: string, header?: string): boolean => {
  const k = (colKey || '').toLowerCase();
  const h = (header || '').toLowerCase();
  return (
    k.includes('codigocliente') ||
    k.includes('clientecodigo') ||
    k.includes('cliente_codigo') ||
    k.includes('codigo_cliente') ||
    (k.includes('cliente') && (k.includes('cod') || k.includes('codigo'))) ||
    (h.includes('cliente') && (h.includes('código') || h.includes('codigo') || h.includes('cód'))) ||
    k === 'codigo' ||
    k === 'cod' ||
    h === 'código' ||
    h === 'codigo' ||
    h === 'cód.' ||
    h === 'cód' ||
    k === 'ci' ||
    k === 'nit' ||
    k.includes('telefono') ||
    k.includes('celular') ||
    k.includes('recibo') ||
    h.includes('recibo') ||
    k.includes('referencia') ||
    h.includes('referencia') ||
    k.includes('factura') ||
    h.includes('factura') ||
    k.includes('notanumero') ||
    h.includes('nro venta') ||
    h.includes('nro. venta') ||
    k === 'id' ||
    h === 'id'
  );
};

const parsePossibleExcelNumber = (val: any, colKey?: string, header?: string): any => {
  if (val === null || val === undefined || val === '') return '';
  if (isCodeOrIdColumn(colKey, header)) {
    // Preserve codes and IDs exactly as text strings; clean thousand separator dots from pure numbers (e.g. 22.754 -> 22754)
    const str = String(val).trim();
    if (/^\d{1,3}(\.\d{3})+$/.test(str)) {
      return str.replace(/\./g, '');
    }
    return str;
  }
  if (typeof val === 'number') return isNaN(val) ? 0 : val;
  if (typeof val === 'boolean') return val ? 'Activo' : 'Inactivo';
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return '';

    // Ignore dates (e.g. 2026-10-06, 06/10/2026, 06-10-2026)
    if (/^\d{2,4}[-/]\d{2}[-/]\d{2,4}$/.test(trimmed)) return trimmed;

    // Clean currency prefixes (Bs., $us, BOB, USD, $) and non-breaking spaces
    const cleanStr = trimmed.replace(/^(Bs\.?|\$us|BOB|USD|\$)\s*/i, '').replace(/[\u00A0\u202F]/g, '').trim();

    // 1. European decimal format with comma: "1.234,56" or "150,00" or "-1.234,56" or "0,75"
    if (/^-?\d{1,3}(\.\d{3})*,\d+$/.test(cleanStr) || /^-?\d+,\d+$/.test(cleanStr)) {
      const num = parseFloat(cleanStr.replace(/\./g, '').replace(',', '.'));
      if (!isNaN(num)) return num;
    }

    // 2. European integer with dots as thousands: "13.750", "1.375.000", "-13.750" (strictly groups of 3 digits after dot, no comma)
    if (/^-?\d{1,3}(\.\d{3})+$/.test(cleanStr)) {
      const num = parseInt(cleanStr.replace(/\./g, ''), 10);
      if (!isNaN(num)) return num;
    }

    // 3. Standard US format with commas as thousands: "1,234.56" or "13,750"
    if (/^-?\d{1,3}(,\d{3})+\.\d+$/.test(cleanStr) || /^-?\d{1,3}(,\d{3})+$/.test(cleanStr)) {
      const num = parseFloat(cleanStr.replace(/,/g, ''));
      if (!isNaN(num)) return num;
    }

    // 4. Pure integers: "13750", "5", "-100"
    if (/^-?\d+$/.test(cleanStr)) {
      const num = parseInt(cleanStr, 10);
      if (!isNaN(num)) return num;
    }

    // 5. Standard decimal with dot: "13.75", "0.5"
    if (/^-?\d+\.\d+$/.test(cleanStr)) {
      const num = parseFloat(cleanStr);
      if (!isNaN(num)) return num;
    }
  }
  return val;
};

export const exportToExcel = (
  columns: ExportColumn[], 
  data: any[], 
  filename: string, 
  footer?: Record<string, string> | Array<Record<string, string>>
) => {
  const mappedData = data.map(row => {
    const newRow: any = {};
    columns.forEach(col => {
      let val = row[col.dataKey];
      newRow[col.header] = parsePossibleExcelNumber(val, col.dataKey, col.header);
    });
    return newRow;
  });

  if (footer) {
    const footArray = Array.isArray(footer) ? footer : [footer];
    footArray.forEach(f => {
      const footerRow: any = {};
      columns.forEach(col => {
        const fVal = f[col.dataKey] ?? '';
        footerRow[col.header] = parsePossibleExcelNumber(fVal, col.dataKey, col.header);
      });
      mappedData.push(footerRow);
    });
  }

  const worksheet = XLSX.utils.json_to_sheet(mappedData);

  // Apply native Excel number format to numeric cells so formulas like SUM work automatically
  Object.keys(worksheet).forEach(cellRef => {
    if (cellRef.startsWith('!')) return;
    const cell = worksheet[cellRef];
    const decoded = XLSX.utils.decode_cell(cellRef);
    const colDef = columns[decoded.c];

    // Skip header row
    if (decoded.r === 0) return;

    // For code columns (like client code, receipt number, ID), ensure they are treated as plain text without thousand dots
    if (colDef && isCodeOrIdColumn(colDef.dataKey, colDef.header)) {
      if (cell) {
        cell.t = 's';
        let strVal = String(cell.v ?? '').trim();
        if (/^\d{1,3}(\.\d{3})+$/.test(strVal)) {
          strVal = strVal.replace(/\./g, '');
        }
        cell.v = strVal;
        delete cell.z;
      }
      return;
    }

    if (cell && cell.t === 'n') {
      const isQuantityCol = colDef && (
        (colDef.dataKey && /(cantidad|cant|unidades|stock)/i.test(colDef.dataKey)) ||
        (colDef.header && /(cantidad|cant\.|unidades|merma|stock)/i.test(colDef.header) && !/(bs\.?|\$us|costo|precio|monto)/i.test(colDef.header))
      );
      const isAmount = !isQuantityCol && colDef && (
        (colDef.dataKey && /(monto|total|precio|saldo|costo|subtotal)/i.test(colDef.dataKey)) ||
        (colDef.header && /(monto|total|precio|saldo|costo|subtotal|\(bs\.?\)|\(\$us\))/i.test(colDef.header))
      );
      if (isAmount || !Number.isInteger(cell.v)) {
        cell.z = '#,##0.00';
      } else {
        cell.z = '#,##0';
      }
    }
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Datos');
  
  // Basic column width adjustment
  const wscols = columns.map(() => ({ wch: 20 }));
  worksheet['!cols'] = wscols;

  XLSX.writeFile(workbook, `${filename}.xlsx`);
};

export const printData = (
  title: string, 
  columns: ExportColumn[], 
  data: any[], 
  subtitle?: string, 
  footer?: Record<string, string> | Array<Record<string, string>>,
  orientation?: 'portrait' | 'landscape'
) => {
  const dateStr = format(new Date(), "dd 'de' MMMM, yyyy - HH:mm", { locale: es });
  const sizeRule = orientation ? orientation : (columns.length >= 7 ? 'landscape' : 'portrait');
  const isPortrait = sizeRule === 'portrait';
  const pageMargin = isPortrait ? '5mm 6mm' : '6mm';

  const isNumericCol = (key: string) => {
    const k = (key || '').toLowerCase();
    return k.includes('ingreso') || k.includes('salida') || k.includes('saldo') || k.includes('total') || k.includes('monto') || k.includes('precio') || k.includes('costo') || k.includes('cantidad') || k.includes('existencia') || k.includes('stock') || k.startsWith('stock_') || k.includes('margen') || k.includes('cuenta') || k.includes('credito') || k.includes('abono');
  };
  const isCenterCol = (key: string) => {
    const k = (key || '').toLowerCase();
    return k === 'id' || k === 'nro' || k === 'tipo' || k === 'docnumero' || k.includes('fecha') || k.includes('estado');
  };
  
  const isCompactPortrait = isPortrait && columns.length >= 7;
  const thPadding = isCompactPortrait ? '3.5px 2.5px' : '4px 5px';
  const thFontSize = isCompactPortrait ? '8px' : '9.5px';

  const html = `
    <!DOCTYPE html>
    <html lang="es">
      <head>
        <meta charset="utf-8">
        <title>&nbsp;</title>
        <style>
          @page {
            size: ${sizeRule};
            margin: ${pageMargin};
          }
          @media print {
            @page {
              size: ${sizeRule};
              margin: ${pageMargin};
            }
            html, body {
              width: 100% !important;
              max-width: 100% !important;
              margin: 0 !important;
              padding: 2mm 2mm !important;
              box-sizing: border-box !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            .header { border-bottom: 1.5px solid #000000 !important; }
          }
          *, *:before, *:after { box-sizing: border-box; }
          body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; padding: 6px 8px; color: #000000; background: #fff; width: 100%; max-width: 100%; }
          .header { display: flex; align-items: center; justify-content: space-between; margin-bottom: ${subtitle ? '8px' : '12px'}; border-bottom: 2px solid #000000; padding-bottom: 8px; width: 100%; }
          .logo { max-height: 40px; object-fit: contain; }
          .title-container { text-align: right; }
          .report-title { font-size: ${isCompactPortrait ? '13.5px' : '15px'}; font-weight: 800; color: #000000; margin: 0 0 2px 0; text-transform: uppercase; letter-spacing: 0.5px; }
          .date { color: #333333; font-size: 10px; margin: 0; }
          
          .subtitle-container { margin-bottom: 10px; font-size: 11px; color: #000000; width: 100%; }
          
          table { width: 100% !important; max-width: 100% !important; border-collapse: collapse; margin-top: 3px; table-layout: auto; }
          thead { display: table-header-group; }
          tr { page-break-inside: avoid; break-inside: avoid; }
          th, td { padding: ${thPadding}; border-bottom: 1px solid #cccccc; font-size: ${thFontSize}; overflow-wrap: break-word; word-wrap: break-word; word-break: break-word; line-height: 1.2; }
          th { background-color: #f2f2f2 !important; color: #000000 !important; font-weight: bold; border-top: 1.5px solid #000000 !important; border-bottom: 1.5px solid #000000 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; white-space: nowrap; }
          tr:nth-child(even) { background-color: #fafafa !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          tfoot {
            display: table-row-group !important;
          }
          tfoot tr td { 
            background-color: #f2f2f2 !important; 
            color: #000000 !important; 
            font-weight: 800; 
            font-size: ${isCompactPortrait ? '9px' : '11px'}; 
            border-top: 2px solid #000000; 
            border-bottom: 2px solid #000000; 
            -webkit-print-color-adjust: exact; 
            print-color-adjust: exact; 
          }
        </style>
      </head>
      <body>
        <div class="header">
          <img src="/logo.jpeg" alt="Logo" class="logo" onerror="this.style.display='none'" />
          <div class="title-container">
            <h2 class="report-title">${title}</h2>
            <p class="date">Fecha: ${dateStr}</p>
          </div>
        </div>
        
        ${subtitle ? `
          <div class="subtitle-container" style="margin-bottom: 12px; padding: 6px 10px; background-color: #f9f9f9; border: 1px solid #cccccc; border-radius: 4px; font-size: 10.5px; line-height: 1.35;">
            <strong style="color: #000000; display: inline-block; margin-right: 6px;">Detalle:</strong>
            <span style="color: #222222;">${subtitle}</span>
          </div>
        ` : ''}

        <table>
          <thead>
            <tr>
              ${columns.map(c => {
                const align = isNumericCol(c.dataKey) ? 'right' : (isCenterCol(c.dataKey) ? 'center' : 'left');
                return `<th style="text-align: ${align};">${c.header}</th>`;
              }).join('')}
            </tr>
          </thead>
          <tbody>
            ${data.map(row => `
              <tr>
                ${columns.map(col => {
                  let val = row[col.dataKey];
                  if (typeof val === 'boolean') {
                    val = val ? 'Activo' : 'Inactivo';
                  }
                  const align = isNumericCol(col.dataKey) ? 'right' : (isCenterCol(col.dataKey) ? 'center' : 'left');
                  const nowrap = isNumericCol(col.dataKey) || col.dataKey.toLowerCase().includes('fecha') || col.dataKey.toLowerCase().includes('metodo') || col.dataKey.toLowerCase().includes('numero') ? 'white-space: nowrap;' : '';
                  return `<td style="text-align: ${align}; ${nowrap}">${val ?? '-'}</td>`;
                }).join('')}
              </tr>
            `).join('')}
          </tbody>
          ${footer ? `
          <tfoot>
            ${(Array.isArray(footer) ? footer : [footer]).map(fRow => `
              <tr>
                ${columns.map(c => {
                  const align = isNumericCol(c.dataKey) ? 'right' : (isCenterCol(c.dataKey) ? 'center' : 'left');
                  const val = fRow[c.dataKey] ?? '';
                  const nowrap = isNumericCol(c.dataKey) ? 'white-space: nowrap;' : '';
                  return `<td style="text-align: ${align}; font-weight: bold; ${nowrap}">${val}</td>`;
                }).join('')}
              </tr>
            `).join('')}
          </tfoot>
          ` : ''}
        </table>
      </body>
    </html>
  `;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.top = '0';
  iframe.style.left = '0';
  iframe.style.width = isPortrait ? '210mm' : '297mm';
  iframe.style.height = isPortrait ? '297mm' : '210mm';
  iframe.style.border = '0';
  iframe.style.zIndex = '-9999';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document || iframe.contentDocument;
  if (!doc) {
    iframe.remove();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (err) {
      console.error('Error during printing:', err);
    } finally {
      setTimeout(() => {
        iframe.remove();
      }, 1500);
    }
  }, 400);
};

export interface GroupedExportSection {
  groupTitle: string;
  rows: any[];
  subtotals?: Record<string, string>;
}

export const printGroupedData = (
  title: string,
  columns: ExportColumn[],
  groups: GroupedExportSection[],
  subtitle?: string,
  grandTotalFooter?: Record<string, string>,
  orientation?: 'portrait' | 'landscape'
) => {
  const dateStr = format(new Date(), "dd 'de' MMMM, yyyy - HH:mm", { locale: es });
  const pageSizeRule = orientation ? orientation : 'auto';

  const isNumericCol = (key: string) => {
    const k = (key || '').toLowerCase();
    return k.includes('ingreso') || k.includes('salida') || k.includes('saldo') || k.includes('total') || k.includes('monto') || k.includes('precio') || k.includes('costo') || k.includes('cantidad') || k.includes('cobrado') || k.includes('credito') || k.includes('abono');
  };
  const isCenterCol = (key: string) => {
    const k = (key || '').toLowerCase();
    return k === 'id' || k === 'nro' || k === 'tipo' || k === 'docnumero' || k.includes('fecha') || k.includes('estado');
  };
  const isNotesCol = (key: string) => {
    const k = (key || '').toLowerCase();
    return k.includes('observ') || k.includes('nota') || k.includes('detalle') || k.includes('descripcion');
  };

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <title>&nbsp;</title>
        <style>
          @page { size: ${pageSizeRule}; margin: 5mm 6mm; }
          body { font-family: 'Helvetica', 'Arial', sans-serif; padding: 12px; color: #000000; }
          .header { display: flex; align-items: center; justify-content: space-between; margin-bottom: ${subtitle ? '12px' : '18px'}; border-bottom: 2px solid #000000; padding-bottom: 10px; }
          .logo { max-height: 48px; object-fit: contain; }
          .title-container { text-align: right; }
          .report-title { font-size: 17px; font-weight: 800; color: #000000; margin: 0 0 4px 0; text-transform: uppercase; letter-spacing: 0.5px; }
          .date { color: #333333; font-size: 11px; margin: 0; }
          
          .subtitle-container { margin-bottom: 10px; padding: 6px 10px; background-color: #f9f9f9; border: 1px solid #cccccc; border-radius: 4px; font-size: 11px; line-height: 1.35; color: #000000; }
          
          table { width: 100% !important; max-width: 100% !important; border-collapse: collapse; margin-top: 3px; }
          thead { display: table-header-group; }
          tr { page-break-inside: avoid; break-inside: avoid; }
          th, td { padding: 4px 5px; border-bottom: 1px solid #cccccc; font-size: 9.5px; line-height: 1.2; overflow-wrap: break-word; word-wrap: break-word; word-break: break-word; }
          th { 
            background-color: #f2f2f2; 
            color: #000000; 
            font-weight: 800; 
            border-top: 1.5px solid #000000;
            border-bottom: 2px solid #000000; 
            text-transform: uppercase;
            letter-spacing: 0.3px;
            -webkit-print-color-adjust: exact; 
            print-color-adjust: exact; 
          }
          tr:nth-child(even) { background-color: #fafafa; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          
          .client-header {
            font-size: 11px;
            font-weight: 800;
            color: #000000;
            padding: 4px 8px;
            background-color: #f2f2f2;
            border-left: 4px solid #000000;
            border-radius: 2px;
            margin-bottom: 4px;
            -webkit-print-color-adjust: exact; 
            print-color-adjust: exact; 
          }

          .client-block {
            margin-bottom: 14px;
            page-break-inside: avoid;
          }

          .subtotal-row td { 
            background-color: #f2f2f2; 
            color: #000000; 
            font-weight: 800; 
            font-size: 10px; 
            border-top: 2px solid #000000; 
            border-bottom: 2px solid #000000; 
            -webkit-print-color-adjust: exact; 
            print-color-adjust: exact; 
          }
          
          @media print {
            @page { size: auto; margin: 5mm 6mm; }
            html, body { width: 100% !important; max-width: 100% !important; margin: 0 !important; padding: 2mm 2mm !important; box-sizing: border-box !important; }
            .header { border-bottom: 1.5px solid #000000; }
            .client-block { page-break-inside: avoid; }
          }
        </style>
      </head>
      <body>
        <div class="header">
          <img src="/logo.jpeg" alt="Logo" class="logo" onerror="this.style.display='none'" />
          <div class="title-container">
            <h2 class="report-title">${title}</h2>
            <p class="date">Fecha: ${dateStr}</p>
          </div>
        </div>
        
        ${subtitle ? `
          <div class="subtitle-container">
            <strong style="color: #000000; display: inline-block; margin-right: 6px;">Filtros:</strong>
            <span style="color: #222222;">${subtitle}</span>
          </div>
        ` : ''}

        ${groups.map(group => `
          <div class="client-block">
            <div class="client-header">
              ${group.groupTitle}
            </div>
            <table>
              <thead>
                <tr>
                  ${columns.map(c => {
                    const align = isNumericCol(c.dataKey) ? 'right' : (isCenterCol(c.dataKey) ? 'center' : 'left');
                    const isNote = isNotesCol(c.dataKey);
                    const widthStyle = isNote ? 'width: 34%; min-width: 140px;' : (isNumericCol(c.dataKey) ? 'white-space: nowrap;' : '');
                    return `<th style="text-align: ${align}; ${widthStyle}">${c.header}</th>`;
                  }).join('')}
                </tr>
              </thead>
              <tbody>
                ${group.rows.map(row => `
                  <tr>
                    ${columns.map(col => {
                      let val = row[col.dataKey];
                      if (typeof val === 'boolean') {
                        val = val ? 'Activo' : 'Inactivo';
                      }
                      const align = isNumericCol(col.dataKey) ? 'right' : (isCenterCol(col.dataKey) ? 'center' : 'left');
                      const isNote = isNotesCol(col.dataKey);
                      const tdStyle = isNote ? 'word-break: break-word; line-height: 1.3;' : (isNumericCol(col.dataKey) ? 'white-space: nowrap;' : '');
                      return `<td style="text-align: ${align}; ${tdStyle}">${val ?? '-'}</td>`;
                    }).join('')}
                  </tr>
                `).join('')}
              </tbody>
              ${group.subtotals ? `
                <tfoot>
                  <tr class="subtotal-row">
                    ${columns.map(col => {
                      const align = isNumericCol(col.dataKey) ? 'right' : (isCenterCol(col.dataKey) ? 'center' : 'left');
                      const isNum = isNumericCol(col.dataKey);
                      const val = group.subtotals ? (group.subtotals[col.dataKey] ?? '') : '';
                      return `<td style="text-align: ${align}; ${isNum ? 'white-space: nowrap;' : ''}">${val}</td>`;
                    }).join('')}
                  </tr>
                </tfoot>
              ` : ''}
            </table>
          </div>
        `).join('')}

        ${grandTotalFooter ? `
          <div style="margin-top: 22px; page-break-inside: avoid;">
            <table style="width: 100%; border-collapse: collapse;">
              <thead>
                <tr>
                  <th colspan="${columns.length}" style="text-align: left; background-color: #f2f2f2; color: #000000; font-weight: 800; padding: 7px 10px; font-size: 11px; letter-spacing: 0.5px; border-left: 4px solid #000000; border-top: 1px solid #000000; border-bottom: 2px solid #000000; -webkit-print-color-adjust: exact; print-color-adjust: exact;">
                    TOTAL GENERAL CONSOLIDADO
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr style="background-color: #ffffff; -webkit-print-color-adjust: exact; print-color-adjust: exact;">
                  ${columns.map(c => {
                    const align = isNumericCol(c.dataKey) ? 'right' : (isCenterCol(c.dataKey) ? 'center' : 'left');
                    const val = grandTotalFooter[c.dataKey] ?? '';
                    return `<td style="text-align: ${align}; font-weight: 900; padding: 8px 6px; border-top: 2px solid #000000; border-bottom: 2px solid #000000; color: #000000; font-size: 11px;">${val}</td>`;
                  }).join('')}
                </tr>
              </tbody>
            </table>
          </div>
        ` : ''}
      </body>
    </html>
  `;

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.top = '0';
  iframe.style.left = '0';
  iframe.style.width = '297mm';
  iframe.style.height = '210mm';
  iframe.style.border = '0';
  iframe.style.zIndex = '-9999';
  iframe.style.opacity = '0';
  iframe.style.pointerEvents = 'none';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document || iframe.contentDocument;
  if (!doc) {
    iframe.remove();
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } catch (err) {
      console.error('Error during printing:', err);
    } finally {
      setTimeout(() => {
        iframe.remove();
      }, 1500);
    }
  }, 400);
};

export const exportGroupedToPDF = async (
  title: string, 
  columns: ExportColumn[], 
  groups: GroupedExportSection[],
  filename: string,
  subtitle?: string,
  grandTotalFooter?: Record<string, string>,
  orientation?: 'portrait' | 'landscape'
) => {
  const isLandscape = orientation ? orientation === 'landscape' : false;
  const doc = new jsPDF({
    orientation: isLandscape ? 'landscape' : 'portrait',
    unit: 'mm',
    format: 'a4'
  });
  
  const pageWidth = isLandscape ? 297 : 210;
  const marginX = 14;
  const rightX = pageWidth - marginX;

  try {
    const logoBase64 = await getBase64ImageFromURL('/logo.jpeg');
    doc.addImage(logoBase64, 'JPEG', marginX, 10, 45, 15);
  } catch (e) {
    console.warn('Could not load logo for PDF', e);
  }

  doc.setFontSize(14);
  doc.setTextColor(30, 30, 30);
  doc.setFont('helvetica', 'bold');
  doc.text(title, rightX, 18, { align: 'right' });
  
  const dateStr = format(new Date(), "dd 'de' MMMM, yyyy - HH:mm", { locale: es });
  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  doc.setTextColor(80, 80, 80);
  doc.text(`Fecha: ${dateStr}`, rightX, 23.5, { align: 'right' });

  let tableStartY = 31;
  if (subtitle) {
    doc.setFontSize(8.5);
    doc.setTextColor(70, 70, 70);
    const splitSubtitle = doc.splitTextToSize(`Filtros: ${subtitle}`, pageWidth - (marginX * 2));
    doc.text(splitSubtitle, marginX, 29);
    tableStartY = 29 + (splitSubtitle.length * 3.8) + 2.5;
  }

  const tableBody: any[] = [];
  groups.forEach(g => {
    tableBody.push([
      {
        content: g.groupTitle,
        colSpan: columns.length,
        styles: {
          fontStyle: 'bold',
          fillColor: [240, 243, 246],
          textColor: [15, 23, 42],
          halign: 'left',
          lineWidth: 0.1,
          lineColor: [180, 180, 180],
          cellPadding: { top: 1.8, bottom: 1.8, left: 2.5, right: 2.5 }
        }
      }
    ]);

    g.rows.forEach(r => {
      tableBody.push(
        columns.map(c => {
          let val = r[c.dataKey];
          if (typeof val === 'boolean') return val ? 'Activo' : 'Inactivo';
          return val ?? '-';
        })
      );
    });

    if (g.subtotals) {
      tableBody.push(
        columns.map(c => {
          const val = g.subtotals ? (g.subtotals[c.dataKey] ?? '') : '';
          return {
            content: val,
            styles: {
              fontStyle: 'bold',
              fillColor: [248, 250, 252],
              textColor: [15, 23, 42],
              lineWidth: 0.1,
              lineColor: [180, 180, 180],
              cellPadding: { top: 1.4, bottom: 1.4, left: 1.8, right: 1.8 }
            }
          };
        })
      );
    }
  });

  const colStyles: Record<number, any> = {};
  columns.forEach((col, idx) => {
    const k = (col.dataKey || '').toLowerCase();
    if (k.includes('fecha')) {
      colStyles[idx] = { cellWidth: isLandscape ? 22 : 18, halign: 'center' };
    } else if (k === 'numero' || k === 'nro' || k.includes('doc')) {
      colStyles[idx] = { cellWidth: isLandscape ? 26 : 22, halign: 'center' };
    } else if (k.includes('vendedor')) {
      colStyles[idx] = { cellWidth: isLandscape ? 30 : 25, halign: 'left' };
    } else if (k.includes('total')) {
      colStyles[idx] = { cellWidth: isLandscape ? 24 : 20, halign: 'right' };
    } else if (k.includes('cobrado')) {
      colStyles[idx] = { cellWidth: isLandscape ? 24 : 20, halign: 'right' };
    } else if (k.includes('saldo')) {
      colStyles[idx] = { cellWidth: isLandscape ? 25 : 21, halign: 'right' };
    } else if (k.includes('estado')) {
      colStyles[idx] = { cellWidth: isLandscape ? 25 : 21, halign: 'center' };
    }
  });

  autoTable(doc, {
    head: [columns.map(c => c.header)],
    body: tableBody,
    foot: grandTotalFooter ? [columns.map(c => grandTotalFooter[c.dataKey] ?? '')] : undefined,
    showFoot: grandTotalFooter ? 'lastPage' : 'never',
    startY: tableStartY,
    margin: { left: marginX, right: marginX },
    tableWidth: pageWidth - (marginX * 2),
    theme: 'grid',
    styles: {
      font: 'helvetica',
      fontSize: isLandscape ? 8 : (columns.length > 7 ? 7.2 : 7.8),
      cellPadding: { top: 1.2, right: 1.8, bottom: 1.2, left: 1.8 },
      valign: 'middle',
      overflow: 'linebreak',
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
      cellPadding: { top: 1.5, right: 1.8, bottom: 1.5, left: 1.8 },
    },
    alternateRowStyles: {
      fillColor: [252, 252, 252]
    },
    footStyles: {
      fillColor: [240, 240, 240],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      lineColor: [180, 180, 180],
      lineWidth: 0.1,
      cellPadding: { top: 1.5, right: 1.8, bottom: 1.5, left: 1.8 },
    },
    columnStyles: colStyles,
    didParseCell: (data) => {
      const colKey = columns[data.column.index]?.dataKey?.toLowerCase() || '';
      if (
        colKey.includes('total') || 
        colKey.includes('subtotal') || 
        colKey.includes('descuento') || 
        colKey.includes('monto') || 
        colKey.includes('precio') || 
        colKey.includes('saldo') || 
        colKey.includes('cantidad') ||
        colKey.includes('cobrado')
      ) {
        if (data.section === 'body' && !(data.cell.raw as any)?.colSpan) {
          data.cell.styles.halign = 'right';
        }
      } else if (
        colKey.includes('fecha') || 
        colKey.includes('numero') || 
        colKey === 'id' || 
        colKey === 'tipo' ||
        colKey.includes('estado')
      ) {
        if (data.section === 'body' && !(data.cell.raw as any)?.colSpan) {
          data.cell.styles.halign = 'center';
        }
      }
    }
  });

  doc.save(`${filename}.pdf`);
};

export const exportGroupedToExcel = (
  columns: ExportColumn[], 
  groups: GroupedExportSection[], 
  filename: string, 
  grandTotalFooter?: Record<string, string>
) => {
  const mappedData: any[] = [];
  
  groups.forEach(g => {
    const grpRow: any = {};
    grpRow[columns[0].header] = g.groupTitle;
    mappedData.push(grpRow);

    g.rows.forEach(r => {
      const newRow: any = {};
      columns.forEach(col => {
        let val = r[col.dataKey];
        newRow[col.header] = parsePossibleExcelNumber(val, col.dataKey, col.header);
      });
      mappedData.push(newRow);
    });

    if (g.subtotals) {
      const subRow: any = {};
      columns.forEach(col => {
        const sVal = g.subtotals ? (g.subtotals[col.dataKey] ?? '') : '';
        subRow[col.header] = parsePossibleExcelNumber(sVal, col.dataKey, col.header);
      });
      mappedData.push(subRow);
    }
  });

  if (grandTotalFooter) {
    const footerRow: any = {};
    columns.forEach(col => {
      const fVal = grandTotalFooter[col.dataKey] ?? '';
      footerRow[col.header] = parsePossibleExcelNumber(fVal, col.dataKey, col.header);
    });
    mappedData.push(footerRow);
  }

  const worksheet = XLSX.utils.json_to_sheet(mappedData);

  // Apply native Excel number format to numeric cells so formulas like SUM work automatically
  Object.keys(worksheet).forEach(cellRef => {
    if (cellRef.startsWith('!')) return;
    const cell = worksheet[cellRef];
    const decoded = XLSX.utils.decode_cell(cellRef);
    const colDef = columns[decoded.c];
    if (cell && cell.t === 'n') {
      const isQuantityCol = colDef && (
        (colDef.dataKey && /(cantidad|cant|unidades|stock)/i.test(colDef.dataKey)) ||
        (colDef.header && /(cantidad|cant\.|unidades|merma|stock)/i.test(colDef.header) && !/(bs\.?|\$us|costo|precio|monto)/i.test(colDef.header))
      );
      const isAmount = !isQuantityCol && colDef && (
        (colDef.dataKey && /(monto|total|precio|saldo|costo|subtotal)/i.test(colDef.dataKey)) ||
        (colDef.header && /(monto|total|precio|saldo|costo|subtotal|\(bs\.?\)|\(\$us\))/i.test(colDef.header))
      );
      if (isAmount || !Number.isInteger(cell.v)) {
        cell.z = '#,##0.00';
      } else {
        cell.z = '#,##0';
      }
    }
  });

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Datos');
  
  const wscols = columns.map(() => ({ wch: 20 }));
  worksheet['!cols'] = wscols;

  XLSX.writeFile(workbook, `${filename}.xlsx`);
};



