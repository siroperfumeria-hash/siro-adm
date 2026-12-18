import { jsPDF } from 'jspdf';
import { Invoice } from '../types';
import { getRegimenFiscalERP, CUOTA_FIJA_LEYENDA_LEGAL } from './systemOptions';

export interface CompanyTicketInfo {
  nombreComercial: string;
  razonSocial: string;
  ruc: string;
  direccion: string;
  telefono: string;
  email: string;
  sitioWeb: string;
  regimen: string;
  autorizacionDgi: string;
  leyendaLegal: string;
  logoUrl: string;
}

export function getCompanyTicketInfo(): CompanyTicketInfo {
  const defaults: CompanyTicketInfo = {
    nombreComercial: 'SIGMA COMERCIAL S.A.',
    razonSocial: 'SIGMA COMERCIAL S.A.',
    ruc: 'J0310000000000',
    direccion: 'Pista Jean Paul Genie, Managua, Nicaragua',
    telefono: '+505 2222-3333',
    email: 'contacto@sigma.com.ni',
    sitioWeb: 'https://sigma.com.ni',
    regimen: 'Régimen General · IVA 15%',
    autorizacionDgi: '',
    leyendaLegal: '¡Gracias por su compra!',
    logoUrl: '',
  };

  try {
    const raw = localStorage.getItem('erp_parametros_generales');
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaults;

    const isCuotaFija = getRegimenFiscalERP(parsed) === 'CUOTA_FIJA';
    const configuredLegend = String(parsed.facturacionDgiConfig?.leyendaLegal || defaults.leyendaLegal).trim();
    const leyendaLegal = isCuotaFija
      ? (configuredLegend.includes(CUOTA_FIJA_LEYENDA_LEGAL)
          ? configuredLegend
          : `${CUOTA_FIJA_LEYENDA_LEGAL}${configuredLegend && configuredLegend !== defaults.leyendaLegal ? ` · ${configuredLegend}` : ''}`)
      : configuredLegend;

    return {
      nombreComercial: String(parsed.nombreComercial || parsed.razonSocial || defaults.nombreComercial).trim(),
      razonSocial: String(parsed.razonSocial || parsed.nombreComercial || defaults.razonSocial).trim(),
      ruc: String(parsed.ruc || defaults.ruc).trim(),
      direccion: String(parsed.direccion || defaults.direccion).trim(),
      telefono: String(parsed.telefono || defaults.telefono).trim(),
      email: String(parsed.email || defaults.email).trim(),
      sitioWeb: String(parsed.sitioWeb || '').trim(),
      regimen: isCuotaFija
        ? 'Régimen Simplificado de Cuota Fija (Ley 822 Arts. 245–258)'
        : parsed.dgiContribuyente?.regimen
        ? `${parsed.dgiContribuyente.regimen}${parsed.ivaConfig?.aplicarIva !== false ? ` · IVA ${parsed.ivaConfig?.tasaGeneral ?? 15}%` : ''}`
        : defaults.regimen,
      autorizacionDgi: String(parsed.facturacionDgiConfig?.numeroAutorizacion || '').trim(),
      leyendaLegal,
      logoUrl: String(parsed.logoUrl || '').trim(),
    };
  } catch {
    return defaults;
  }
}

export function formatTicketDateTime(dateStr: string): string {
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleString('es-NI', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  } catch {
    return dateStr;
  }
}

export function formatTicketMoney(amount: number, currency: 'NIO' | 'USD' = 'NIO'): string {
  const num = Number(amount || 0);
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return currency === 'USD' ? `$${formatted}` : `C$ ${formatted}`;
}

export function getInvoiceStatusLabel(invoice: Invoice): string {
  if (invoice.documentType === 'proforma') return 'PROFORMA / COTIZACIÓN';
  if (invoice.status === 'reembolsada') return 'ANULADA / REEMBOLSADA';
  if (invoice.paymentTerm === 'Crédito') {
    return invoice.paymentStatus === 'pendiente_y_envio' ? 'CRÉDITO · CON ENVÍO' : 'VENTA A CRÉDITO';
  }
  return invoice.paymentStatus === 'cancelada_y_envio' ? 'CONTADO · PAGADO Y ENVÍO' : 'CONTADO · PAGADO';
}

/**
 * Imprime el ticket mediante un iframe oculto para evitar bloqueadores de ventanas emergentes
 * y respetar el entorno iframe sin depender de window.open.
 */
export function printTicketDocument(invoice: Invoice, company: CompanyTicketInfo, isCopy = false): void {
  const existing = document.getElementById('erp-ticket-print-frame') as HTMLIFrameElement | null;
  if (existing) existing.remove();

  const iframe = document.createElement('iframe');
  iframe.id = 'erp-ticket-print-frame';
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const subtotalBruto = Number(invoice.subtotal || 0);
  const descuentoTotal = Number(invoice.discountTotal || 0);
  const hasRet = Number(invoice.totalRetenciones || 0) > 0;
  const netoCobrar =
    invoice.netoACobrar !== undefined
      ? Number(invoice.netoACobrar)
      : Number(invoice.total || 0) - Number(invoice.totalRetenciones || 0);
  const isDelivery =
    invoice.paymentStatus === 'cancelada_y_envio' ||
    invoice.paymentStatus === 'pendiente_y_envio';
  const showPaymentDetails =
    invoice.documentType !== 'proforma' &&
    (invoice.paymentTerm !== 'Crédito' || Number(invoice.amountPaid || 0) > 0);
  const ticketPhone = isDelivery ? (invoice.deliveryPhone || invoice.client?.phone || '') : '';
  const ticketAddress = isDelivery
    ? (invoice.deliveryAddress ||
        (invoice.client?.address && invoice.client.address !== 'Ventas de Mostrador'
          ? invoice.client.address
          : '') ||
        '')
    : '';
  const ticketNote = (isDelivery && invoice.deliveryNotes) || invoice.notes || '';

  const itemsHtml = (invoice.items || [])
    .map((item) => {
      const isExemptOrZero = item.taxType === 'sin_iva' || item.taxType === 'exento' || Number(item.taxRate ?? 0) === 0;
      const metaText = [
        item.code ? `Cód: ${escapeHtml(item.code)}` : '',
        !isExemptOrZero ? `IVA ${item.taxRate ?? 15}%` : '',
        item.discountPercent ? `-${item.discountPercent}%` : '',
      ]
        .filter(Boolean)
        .join(' · ');
      return `
      <div class="item-block">
        <div class="item-head">
          <span class="item-name">${escapeHtml(item.name)}</span>
          ${metaText ? `<span class="item-tax">${metaText}</span>` : ''}
        </div>
        <div class="item-nums">
          <span class="c-qty">${Number(item.quantity || 0).toFixed(2)}</span>
          <span class="c-und">${escapeHtml((item.unit || 'UND').toUpperCase())}</span>
          <span class="c-unit">${formatTicketMoney(item.price)}</span>
          <span class="c-sub">${formatTicketMoney(item.subtotal)}</span>
        </div>
      </div>
    `;
    })
    .join('');

  const html = `<!DOCTYPE html>
  <html lang="es">
    <head>
      <meta charset="UTF-8" />
      <title>${invoice.documentType === 'proforma' ? 'Proforma' : 'Factura'} ${escapeHtml(invoice.number)}</title>
      <style>
        @page { margin: 8mm; }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
          color: #0f172a;
          background: #ffffff;
          font-size: 11px;
          line-height: 1.45;
        }
        .ticket {
          width: 310px;
          margin: 0 auto;
          padding: 14px 12px;
          border-top: 4px solid ${invoice.documentType === 'proforma' ? '#4338ca' : '#0f172a'};
        }
        .center { text-align: center; }
        .company-name { font-size: 14px; font-weight: 800; letter-spacing: 0.04em; text-transform: uppercase; color: #0f172a; }
        .muted { color: #475569; font-size: 9.5px; }
        .divider { border-top: 1px dashed #cbd5e1; margin: 10px 0; }
        .divider-solid { border-top: 1px solid #0f172a; margin: 8px 0; }
        .doc-bar { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 4px; }
        .doc-title { font-size: 11px; font-weight: 800; letter-spacing: 0.05em; text-transform: uppercase; }
        .doc-num { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; font-weight: 800; }
        .kv { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 3px; font-size: 10px; }
        .kv .k { color: #475569; }
        .kv .v { font-weight: 600; text-align: right; color: #0f172a; }
        .items-hdr {
          display: grid;
          grid-template-columns: 44px 1fr 66px 70px;
          gap: 4px;
          font-size: 9px;
          font-weight: 700;
          text-transform: uppercase;
          color: #475569;
          border-bottom: 1px solid #94a3b8;
          padding-bottom: 4px;
          margin-bottom: 4px;
        }
        .items-hdr .r { text-align: right; }
        .item-block { padding: 5px 0; border-bottom: 1px solid #e2e8f0; }
        .item-head { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; margin-bottom: 2px; }
        .item-name { font-weight: 700; color: #0f172a; font-size: 10.5px; }
        .item-tax { font-size: 8.5px; color: #64748b; white-space: nowrap; }
        .item-nums {
          display: grid;
          grid-template-columns: 44px 1fr 66px 70px;
          gap: 4px;
          align-items: center;
          font-size: 10px;
          font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        }
        .c-qty { font-weight: 600; color: #0f172a; }
        .c-und { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; color: #475569; font-size: 9.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .c-unit { text-align: right; color: #334155; white-space: nowrap; }
        .c-sub { text-align: right; font-weight: 700; color: #0f172a; white-space: nowrap; }
        .bold { font-weight: 700; }
        .total-row { display: flex; justify-content: space-between; font-size: 13px; font-weight: 900; padding-top: 5px; border-top: 1.5px solid #0f172a; margin-top: 4px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
        .footer { text-align: center; margin-top: 12px; font-size: 9.5px; color: #475569; }
        .thanks { font-weight: 800; color: #0f172a; font-size: 10.5px; margin-bottom: 3px; }
      </style>
    </head>
    <body>
      <div class="ticket">
        <div class="center">
          <div class="company-name">${escapeHtml(company.nombreComercial)}</div>
          <div class="muted">RUC: ${escapeHtml(company.ruc)}</div>
          <div class="muted">${escapeHtml(company.direccion)}</div>
          <div class="muted">Tel: ${escapeHtml(company.telefono)}${company.regimen ? ` · ${escapeHtml(company.regimen)}` : ''}</div>
          ${isCopy ? '<div class="muted" style="margin-top:4px;font-weight:700;">— COPIA DE COMPROBANTE —</div>' : ''}
        </div>

        <div class="divider"></div>

        <div class="doc-bar">
          <span class="doc-title">${invoice.documentType === 'proforma' ? 'PROFORMA' : 'FACTURA'}</span>
          <span class="doc-num">${escapeHtml(invoice.number)}</span>
        </div>
        <div class="kv"><span class="k">Fecha:</span><span class="v">${escapeHtml(formatTicketDateTime(invoice.date))}</span></div>
        <div class="kv"><span class="k">Estado:</span><span class="v">${escapeHtml(getInvoiceStatusLabel(invoice))}</span></div>
        <div class="kv"><span class="k">Atendido por:</span><span class="v">${escapeHtml(invoice.sellerName || 'Caja')}</span></div>
        ${invoice.documentType === 'proforma' && invoice.expirationDate ? `<div class="kv"><span class="k">Válida hasta:</span><span class="v">${escapeHtml(invoice.expirationDate)}</span></div>` : ''}

        <div class="divider"></div>

        <div class="kv"><span class="k">Cliente:</span><span class="v">${escapeHtml(invoice.client?.name || 'Consumidor Final')}</span></div>
        ${ticketPhone ? `<div class="kv"><span class="k">Tel. Envío:</span><span class="v">${escapeHtml(ticketPhone)}</span></div>` : ''}
        ${ticketAddress ? `<div class="kv"><span class="k">Dirección:</span><span class="v">${escapeHtml(ticketAddress)}</span></div>` : ''}

        <div class="divider"></div>

        <div class="items-hdr">
          <span>Cant.</span>
          <span>Und</span>
          <span class="r">P. Unit</span>
          <span class="r">Subtotal</span>
        </div>
        ${itemsHtml}

        <div style="margin-top:6px;">
          <div class="kv"><span class="k">Subtotal:</span><span class="v" style="font-family:monospace;">${formatTicketMoney(subtotalBruto)}</span></div>
          <div class="kv"><span class="k">Descuento:</span><span class="v" style="font-family:monospace;">${descuentoTotal > 0 ? `-${formatTicketMoney(descuentoTotal)}` : formatTicketMoney(0)}</span></div>
          <div class="kv"><span class="k">IVA:</span><span class="v" style="font-family:monospace;">${formatTicketMoney(invoice.taxTotal)}</span></div>
          <div class="total-row">
            <span>TOTAL</span>
            <span>${formatTicketMoney(invoice.total)}</span>
          </div>
          ${
            hasRet
              ? `
            ${Number(invoice.retencion1Monto || 0) > 0 ? `<div class="kv" style="margin-top:4px;"><span class="k">(-) Ret. 1% IMI:</span><span class="v">-${formatTicketMoney(Number(invoice.retencion1Monto))}</span></div>` : ''}
            ${Number(invoice.retencion2Monto || 0) > 0 ? `<div class="kv"><span class="k">(-) Ret. 2% IR:</span><span class="v">-${formatTicketMoney(Number(invoice.retencion2Monto))}</span></div>` : ''}
            <div class="kv" style="font-weight:800;"><span class="k">Neto Cobrado:</span><span class="v">${formatTicketMoney(netoCobrar)}</span></div>
          `
              : ''
          }
        </div>

        ${
          showPaymentDetails
            ? `
          <div class="divider"></div>
          <div class="kv"><span class="k">Método de Pago:</span><span class="v">${escapeHtml((invoice.paymentMethod || '').toUpperCase())}</span></div>
          ${invoice.paymentReference ? `<div class="kv"><span class="k">Referencia:</span><span class="v">${escapeHtml(invoice.paymentReference)}</span></div>` : ''}
          ${Number(invoice.paidUSD || 0) > 0 ? `<div class="kv"><span class="k">Recibido USD:</span><span class="v">${formatTicketMoney(Number(invoice.paidUSD), 'USD')}</span></div>` : ''}
          ${Number(invoice.paidNIO || 0) > 0 ? `<div class="kv"><span class="k">Recibido NIO:</span><span class="v">${formatTicketMoney(Number(invoice.paidNIO))}</span></div>` : ''}
          ${invoice.exchangeRateUsed && Number(invoice.paidUSD || 0) > 0 ? `<div class="kv"><span class="k">Tipo de Cambio:</span><span class="v">C$ ${Number(invoice.exchangeRateUsed).toFixed(4)}</span></div>` : ''}
          <div class="kv"><span class="k">Total Recibido:</span><span class="v">${formatTicketMoney(invoice.amountPaid)}</span></div>
          ${invoice.changeAmount > 0 ? `<div class="kv"><span class="k">Cambio / Vuelto:</span><span class="v">${formatTicketMoney(invoice.changeAmount)}</span></div>` : ''}
        `
            : ''
        }

        <div class="footer">
          <div class="thanks">¡Gracias por su preferencia!</div>
          ${company.autorizacionDgi ? `<div>Aut. DGI: ${escapeHtml(company.autorizacionDgi)}</div>` : ''}
          ${ticketNote ? `<div style="margin-top:3px;">Nota: ${escapeHtml(ticketNote)}</div>` : ''}
        </div>
      </div>
    </body>
  </html>`;

  const doc = iframe.contentWindow?.document;
  if (!doc) {
    window.print();
    return;
  }
  doc.open();
  doc.write(html);
  doc.close();

  setTimeout(() => {
    try {
      iframe.contentWindow?.focus();
      iframe.contentWindow?.print();
    } finally {
      setTimeout(() => iframe.remove(), 1500);
    }
  }, 150);
}

/**
 * Genera y descarga un PDF profesional tamaño comprobante 80mm (adaptable al alto real)
 */
export function downloadTicketPdf(invoice: Invoice, company: CompanyTicketInfo, isCopy = false): void {
  const items = invoice.items || [];
  const isDelivery =
    invoice.paymentStatus === 'cancelada_y_envio' ||
    invoice.paymentStatus === 'pendiente_y_envio';
  const ticketPhone = isDelivery ? (invoice.deliveryPhone || invoice.client?.phone || '') : '';
  const ticketAddress = isDelivery
    ? (invoice.deliveryAddress ||
        (invoice.client?.address && invoice.client.address !== 'Ventas de Mostrador'
          ? invoice.client.address
          : '') ||
        '')
    : '';
  const ticketNote = (isDelivery && invoice.deliveryNotes) || invoice.notes || '';
  const baseHeight = 148;
  const itemsHeight = items.length * 14;
  const extraHeight =
    (Number(invoice.totalRetenciones || 0) > 0 ? 18 : 0) +
    (Number(invoice.paidUSD || 0) > 0 ? 18 : 0) +
    (ticketAddress ? 12 : 0) +
    (ticketNote ? 10 : 0);
  const pageHeight = Math.max(185, baseHeight + itemsHeight + extraHeight);
  const width = 80;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [width, pageHeight],
  });

  const margin = 5;
  const rightX = width - margin;
  const centerX = width / 2;
  let y = 8;

  const isProforma = invoice.documentType === 'proforma';

  // Barra superior corporativa
  doc.setFillColor(isProforma ? 67 : 15, isProforma ? 56 : 23, isProforma ? 202 : 42);
  doc.rect(0, 0, width, 2.5, 'F');

  // Encabezado empresa
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  const companyLines = doc.splitTextToSize(company.nombreComercial.toUpperCase(), width - margin * 2);
  doc.text(companyLines, centerX, y, { align: 'center' });
  y += companyLines.length * 4.2;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(`RUC: ${company.ruc}`, centerX, y, { align: 'center' });
  y += 3.5;

  const dirLines = doc.splitTextToSize(company.direccion, width - margin * 2);
  doc.text(dirLines, centerX, y, { align: 'center' });
  y += dirLines.length * 3.3;

  doc.text(`Tel: ${company.telefono}`, centerX, y, { align: 'center' });
  y += 3.5;

  if (company.regimen) {
    doc.text(company.regimen, centerX, y, { align: 'center' });
    y += 3.5;
  }

  if (isCopy) {
    doc.setFont('helvetica', 'bold');
    doc.text('COPIA DE COMPROBANTE', centerX, y, { align: 'center' });
    y += 4;
  }

  // Línea divisoria
  y += 1.5;
  doc.setDrawColor(203, 213, 225);
  doc.setLineDashPattern([1, 1], 0);
  doc.line(margin, y, rightX, y);
  doc.setLineDashPattern([], 0);
  y += 4.5;

  // Folio y metadata documento
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text(isProforma ? 'PROFORMA / COTIZACIÓN' : 'COMPROBANTE DE VENTA', margin, y);
  doc.setFont('courier', 'bold');
  doc.text(invoice.number, rightX, y, { align: 'right' });
  y += 4.5;

  const drawRow = (label: string, value: string, boldVal = false) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(label, margin, y);
    doc.setFont('helvetica', boldVal ? 'bold' : 'normal');
    doc.setTextColor(15, 23, 42);
    const valLines = doc.splitTextToSize(value, 42);
    doc.text(valLines, rightX, y, { align: 'right' });
    y += Math.max(3.6, valLines.length * 3.4);
  };

  drawRow('Fecha:', formatTicketDateTime(invoice.date));
  drawRow('Estado:', getInvoiceStatusLabel(invoice), true);
  drawRow('Atendido por:', invoice.sellerName || 'Caja');
  if (isProforma && invoice.expirationDate) {
    drawRow('Válida hasta:', invoice.expirationDate, true);
  }

  // Cliente
  y += 1;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, rightX, y);
  y += 4;

  drawRow('Cliente:', invoice.client?.name || 'Consumidor Final', true);
  if (ticketPhone) drawRow('Tel. Envío:', ticketPhone);
  if (ticketAddress) drawRow('Dirección:', ticketAddress);

  // Tabla de productos (estructura 2 líneas: Nombre arriba; Cant, Und, P. Unit y Subtotal abajo sin solaparse)
  y += 1.5;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.35);
  doc.line(margin, y, rightX, y);
  y += 3.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7);
  doc.setTextColor(71, 85, 105);
  doc.text('CANT.', margin, y);
  doc.text('UND', 19, y);
  doc.text('P. UNIT', 54, y, { align: 'right' });
  doc.text('SUBTOTAL', rightX, y, { align: 'right' });
  y += 2;
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.25);
  doc.line(margin, y, rightX, y);
  y += 4;

  items.forEach((item, idx) => {
    const unitLabel = (item.unit || 'UND').toUpperCase();
    const isExemptOrZero = item.taxType === 'sin_iva' || item.taxType === 'exento' || Number(item.taxRate ?? 0) === 0;

    // Línea 1: Nombre completo del producto + Cód discreto (sin leyenda de exento)
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(15, 23, 42);
    const nameLines = doc.splitTextToSize(item.name, 46);
    doc.text(nameLines, margin, y);

    const rightMeta = [
      item.code ? `Cód: ${item.code}` : '',
      !isExemptOrZero ? `IVA ${item.taxRate ?? 15}%` : '',
      item.discountPercent ? `-${item.discountPercent}%` : '',
    ]
      .filter(Boolean)
      .join(' · ');
    if (rightMeta) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(100, 116, 139);
      doc.text(rightMeta, rightX, y, { align: 'right' });
    }

    y += Math.max(3.6, nameLines.length * 3.3);

    // Línea 2: Cantidad | Unidad | Precio Unitario | Subtotal (sin colisiones)
    doc.setFont('courier', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(15, 23, 42);
    doc.text(Number(item.quantity || 0).toFixed(2), margin, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(71, 85, 105);
    doc.text(unitLabel.slice(0, 10), 19, y);

    doc.setFont('courier', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(51, 65, 85);
    doc.text(formatTicketMoney(item.price), 54, y, { align: 'right' });

    doc.setFont('courier', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatTicketMoney(item.subtotal), rightX, y, { align: 'right' });

    y += 2.5;
    if (idx < items.length - 1) {
      doc.setDrawColor(232, 238, 245);
      doc.setLineWidth(0.2);
      doc.line(margin, y, rightX, y);
      y += 3.5;
    } else {
      y += 1.5;
    }
  });

  // Totales
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, y, rightX, y);
  y += 4;

  const subtotalBruto = Number(invoice.subtotal || 0);
  const descuentoTotal = Number(invoice.discountTotal || 0);
  drawRow('Subtotal:', formatTicketMoney(subtotalBruto));
  drawRow(
    'Descuento:',
    descuentoTotal > 0 ? `-${formatTicketMoney(descuentoTotal)}` : formatTicketMoney(0)
  );
  drawRow('IVA:', formatTicketMoney(invoice.taxTotal));

  y += 0.5;
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.45);
  doc.line(margin, y, rightX, y);
  y += 4.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL:', margin, y);
  doc.setFont('courier', 'bold');
  doc.text(formatTicketMoney(invoice.total), rightX, y, { align: 'right' });
  y += 4.5;

  if (Number(invoice.totalRetenciones || 0) > 0) {
    const netoCobrar =
      invoice.netoACobrar !== undefined
        ? Number(invoice.netoACobrar)
        : Number(invoice.total || 0) - Number(invoice.totalRetenciones || 0);
    if (Number(invoice.retencion1Monto || 0) > 0) {
      drawRow('(-) Ret. 1% IMI:', `-${formatTicketMoney(Number(invoice.retencion1Monto))}`);
    }
    if (Number(invoice.retencion2Monto || 0) > 0) {
      drawRow('(-) Ret. 2% IR:', `-${formatTicketMoney(Number(invoice.retencion2Monto))}`);
    }
    drawRow('Neto Cobrado:', formatTicketMoney(netoCobrar), true);
  }

  // Pago (solo si aplica cobro efectivo / contado o abono recibido)
  const showPdfPaymentDetails =
    !isProforma &&
    (invoice.paymentTerm !== 'Crédito' || Number(invoice.amountPaid || 0) > 0);
  if (showPdfPaymentDetails) {
    y += 1;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(margin, y, rightX, y);
    y += 4;

    drawRow('Método de Pago:', (invoice.paymentMethod || '').toUpperCase(), true);
    if (invoice.paymentReference) drawRow('Referencia:', invoice.paymentReference);
    if (Number(invoice.paidUSD || 0) > 0) drawRow('Recibido USD:', formatTicketMoney(Number(invoice.paidUSD), 'USD'));
    if (Number(invoice.paidNIO || 0) > 0) drawRow('Recibido NIO:', formatTicketMoney(Number(invoice.paidNIO)));
    if (invoice.exchangeRateUsed && Number(invoice.paidUSD || 0) > 0) {
      drawRow('Tasa de Cambio:', `C$ ${Number(invoice.exchangeRateUsed).toFixed(4)}`);
    }
    drawRow('Total Recibido:', formatTicketMoney(invoice.amountPaid), true);
    if (invoice.changeAmount > 0) {
      drawRow('Cambio / Vuelto:', formatTicketMoney(invoice.changeAmount), true);
    }
  }

  // Pie de página
  y += 3;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, y, rightX, y);
  y += 4.5;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('¡Gracias por su preferencia!', centerX, y, { align: 'center' });
  y += 3.5;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.5);
  doc.setTextColor(100, 116, 139);
  if (company.autorizacionDgi) {
    doc.text(`Aut. DGI: ${company.autorizacionDgi}`, centerX, y, { align: 'center' });
    y += 3;
  }
  if (ticketNote) {
    const noteLines = doc.splitTextToSize(`Nota: ${ticketNote}`, width - margin * 2);
    doc.text(noteLines, centerX, y, { align: 'center' });
  }

  const filePrefix = isProforma ? 'Proforma' : 'Factura';
  doc.save(`${filePrefix}_${invoice.number}.pdf`);
}

function escapeHtml(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
