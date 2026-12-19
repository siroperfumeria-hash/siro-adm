import React, { useEffect, useMemo, useState } from 'react';
import { Printer, FileDown, Check, ArrowRight, X, Receipt, FileEdit, Sparkles } from 'lucide-react';
import { Invoice } from '../types';
import {
  getCompanyTicketInfo,
  formatTicketDateTime,
  formatTicketMoney,
  getInvoiceStatusLabel,
  printTicketDocument,
  downloadTicketPdf,
} from '../utils/ticketPdf';
import { isRegimenSimplificado, CUOTA_FIJA_LEYENDA_LEGAL } from '../utils/systemOptions';
import { INVOICE_FORMAT_EVENT, clampLogoSizePx } from '../utils/invoiceFormatConfig';

interface TicketComprobanteProps {
  invoice: Invoice;
  onClose: () => void;
  onEdit?: () => void;
  isCopy?: boolean;
  continueLabel?: string;
}

const DeterministicBarcode: React.FC<{ code: string }> = ({ code }) => {
  const bars = useMemo(() => {
    const seed = String(code || 'FAC-00001');
    const widths: number[] = [];
    for (let i = 0; i < 36; i++) {
      const ch = seed.charCodeAt(i % seed.length);
      widths.push(((ch + i * 7) % 3) + 1);
    }
    return widths;
  }, [code]);

  let x = 0;
  const elements: React.ReactNode[] = [];
  bars.forEach((w, idx) => {
    if (idx % 2 === 0) {
      elements.push(<rect key={idx} x={x} y={0} width={w} height={24} fill="#0f172a" />);
    }
    x += w + 1.5;
  });

  return (
    <svg
      viewBox={`0 0 ${Math.max(x, 100)} 24`}
      className="h-6 w-44 mx-auto opacity-85"
      aria-hidden="true"
    >
      {elements}
    </svg>
  );
};

export const TicketComprobante: React.FC<TicketComprobanteProps> = ({
  invoice,
  onClose,
  onEdit,
  isCopy = false,
  continueLabel = 'Continuar',
}) => {
  const [formatRev, setFormatRev] = useState(0);
  useEffect(() => {
    const refresh = () => setFormatRev((r) => r + 1);
    window.addEventListener(INVOICE_FORMAT_EVENT, refresh);
    window.addEventListener('erp_settings_updated', refresh);
    return () => {
      window.removeEventListener(INVOICE_FORMAT_EVENT, refresh);
      window.removeEventListener('erp_settings_updated', refresh);
    };
  }, []);
  const company = useMemo(() => getCompanyTicketInfo(), [formatRev]);
  const fmt = company.format;
  const esCuotaFija = useMemo(() => isRegimenSimplificado(), []);
  const isProforma = invoice.documentType === 'proforma';
  const accentColor = isProforma ? '#4338ca' : fmt.accentColor || '#0f172a';
  const logoPx = clampLogoSizePx(fmt.logoSizePx, fmt.logoSize);
  const secLogoPx = Math.max(18, Math.round(logoPx * 0.78));
  const subtotalBruto = Number(invoice.subtotal || 0);
  const descuentoTotal = Number(invoice.discountTotal || 0);
  const hasRetenciones = Number(invoice.totalRetenciones || 0) > 0;
  const netoACobrar =
    invoice.netoACobrar !== undefined
      ? Number(invoice.netoACobrar)
      : Number(invoice.total || 0) - Number(invoice.totalRetenciones || 0);

  const isDelivery =
    invoice.paymentStatus === 'cancelada_y_envio' ||
    invoice.paymentStatus === 'pendiente_y_envio';

  const showPaymentDetails =
    !isProforma &&
    (invoice.paymentTerm !== 'Crédito' || Number(invoice.amountPaid || 0) > 0);

  const hasMultiCurrency =
    Number(invoice.paidUSD || 0) > 0 ||
    (invoice.paidNIO !== undefined && invoice.paidNIO > 0 && invoice.paidUSD !== undefined);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[460px] bg-white rounded-2xl overflow-hidden shadow-2xl border border-slate-200/80 flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera del Modal */}
        <div
          className={`${
            isProforma ? 'bg-indigo-950' : 'bg-slate-900'
          } px-5 py-3.5 text-white flex items-center justify-between gap-4`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Receipt
              size={18}
              className={isProforma ? 'text-indigo-300 shrink-0' : 'text-emerald-400 shrink-0'}
            />
            <span className="font-semibold text-sm tracking-tight truncate">
              {isCopy
                ? `Reimpresión · ${invoice.number}`
                : isProforma
                ? 'Proforma Emitida'
                : 'Comprobante de Venta'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1.5 rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
            title="Cerrar (Esc)"
            aria-label="Cerrar comprobante"
          >
            <X size={16} />
          </button>
        </div>

        {/* Confirmación sobria de 1 línea */}
        {!isCopy && (
          <div className="bg-emerald-50/90 border-b border-emerald-200/80 px-5 py-2.5 flex items-center gap-2.5 text-emerald-950">
            <span className="w-5 h-5 rounded-md bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Check size={13} strokeWidth={2.75} />
            </span>
            <p className="text-xs font-semibold text-slate-800">
              {isProforma
                ? 'Proforma generada y lista para imprimir o descargar en PDF.'
                : 'Venta registrada con éxito. Seleccione Imprimir, PDF o Continuar.'}
            </p>
          </div>
        )}

        {/* Área del Ticket */}
        <div className="flex-1 overflow-y-auto px-5 py-5 bg-slate-100 flex justify-center">
          <div
            id={isCopy ? 'ticket-reprint' : 'ticket-print'}
            className="bg-white text-slate-900 w-full max-w-[380px] rounded-lg shadow-sm border border-slate-200/90 overflow-hidden"
          >
            {/* Acento superior limpio */}
            <div
              className={`${fmt.templateStyle === 'minimalista' ? 'h-1' : 'h-1.5'} w-full`}
              style={{ backgroundColor: accentColor }}
            />

            <div className="px-6 py-5 space-y-4">
              {/* Encabezado de Empresa */}
              <div className={fmt.headerAlign === 'left' ? 'text-left space-y-1' : 'text-center space-y-1'}>
                {((fmt.mostrarLogoPrincipal && company.logoUrl) ||
                  (fmt.mostrarLogoSecundario && company.logoSecundarioUrl)) && (
                  <div
                    className={`flex items-center gap-3 mb-2 ${
                      fmt.headerAlign === 'left' ? 'justify-start' : 'justify-center'
                    }`}
                  >
                    {fmt.mostrarLogoPrincipal && company.logoUrl && (
                      <img
                        src={company.logoUrl}
                        alt={company.nombreComercial}
                        referrerPolicy="no-referrer"
                        style={{ height: `${logoPx}px`, maxWidth: '240px' }}
                        className="w-auto object-contain"
                      />
                    )}
                    {fmt.mostrarLogoSecundario && company.logoSecundarioUrl && (
                      <img
                        src={company.logoSecundarioUrl}
                        alt={company.marcaSecundaria || 'Marca'}
                        referrerPolicy="no-referrer"
                        style={{ height: `${secLogoPx}px`, maxWidth: '180px' }}
                        className="w-auto object-contain"
                      />
                    )}
                  </div>
                )}
                <h3
                  className="font-extrabold text-[15px] tracking-tight uppercase"
                  style={{ color: accentColor }}
                >
                  {company.nombreComercial}
                </h3>
                {fmt.mostrarMarcaSecundaria && company.marcaSecundaria && (
                  <p className="text-[11px] font-bold text-slate-700">{company.marcaSecundaria}</p>
                )}
                {company.eslogan && (
                  <p className="text-[10.5px] italic text-slate-500">{company.eslogan}</p>
                )}
                <div className="text-[11px] text-slate-500 space-y-0.5 leading-snug">
                  {fmt.mostrarRazonSocial && company.razonSocial && company.razonSocial !== company.nombreComercial && (
                    <p>{company.razonSocial}</p>
                  )}
                  {fmt.mostrarRuc && company.ruc && (
                    <p className="font-mono tabular-nums">RUC: {company.ruc}</p>
                  )}
                  {company.sucursal && <p>Sucursal: {company.sucursal}</p>}
                  {fmt.mostrarDireccion && company.direccion && <p>{company.direccion}</p>}
                  {(company.telefono || company.whatsapp || (fmt.mostrarRegimen && company.regimen)) && (
                    <p>
                      {[
                        company.telefono ? `Tel: ${company.telefono}` : '',
                        company.whatsapp ? `WA: ${company.whatsapp}` : '',
                        fmt.mostrarRegimen && company.regimen ? company.regimen : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {((fmt.mostrarEmail && company.email) || (fmt.mostrarSitioWeb && company.sitioWeb)) && (
                    <p>
                      {[
                        fmt.mostrarEmail ? company.email : '',
                        fmt.mostrarSitioWeb ? company.sitioWeb : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  )}
                  {fmt.mostrarRedesSociales && company.redesSociales && (
                    <p>{company.redesSociales}</p>
                  )}
                </div>
                {isCopy && (
                  <p className="text-[10px] font-bold tracking-widest uppercase text-slate-500 pt-1">
                    — Copia de Comprobante —
                  </p>
                )}
              </div>

              {/* Bloque Folio & Estado */}
              <div className="border-y border-dashed border-slate-300 py-3 space-y-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: accentColor }}
                  >
                    {isProforma ? fmt.tituloProforma : fmt.tituloFactura}
                  </span>
                  <span className="font-mono font-extrabold text-sm text-slate-900 tabular-nums whitespace-nowrap">
                    {invoice.number}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-y-1 text-[11px]">
                  <span className="text-slate-500">Fecha y Hora</span>
                  <span className="text-right font-medium text-slate-800 tabular-nums">
                    {formatTicketDateTime(invoice.date)}
                  </span>

                  <span className="text-slate-500">Condición</span>
                  <span className="text-right font-semibold text-slate-900">
                    {getInvoiceStatusLabel(invoice)}
                  </span>

                  <span className="text-slate-500">Atendido por</span>
                  <span className="text-right font-medium text-slate-800 truncate">
                    {invoice.sellerName || 'Caja Principal'}
                  </span>

                  {isProforma && invoice.expirationDate && (
                    <>
                      <span className="text-slate-500">Válida hasta</span>
                      <span className="text-right font-semibold text-indigo-700 tabular-nums">
                        {invoice.expirationDate}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Datos del Cliente */}
              <div className="space-y-1 text-[11px]">
                <div className="flex justify-between gap-3">
                  <span className="text-slate-500 shrink-0">Cliente</span>
                  <span className="font-semibold text-slate-900 text-right">
                    {invoice.client?.name || 'Consumidor Final'}
                  </span>
                </div>
                {isDelivery && (invoice.deliveryPhone || invoice.client?.phone) && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500 shrink-0">Tel. Entrega</span>
                    <span className="text-slate-700 text-right tabular-nums">
                      {invoice.deliveryPhone || invoice.client?.phone}
                    </span>
                  </div>
                )}
                {isDelivery && (invoice.deliveryAddress || (invoice.client?.address && invoice.client.address !== 'Ventas de Mostrador')) && (
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500 shrink-0">Dirección</span>
                    <span className="text-slate-700 text-right">
                      {invoice.deliveryAddress || invoice.client?.address}
                    </span>
                  </div>
                )}
              </div>

              {/* Detalle de Productos */}
              <div className="border-t border-slate-200 pt-3">
                <div className="grid grid-cols-[54px_1fr_76px_80px] gap-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 pb-1.5 border-b border-slate-300">
                  <div>Cant.</div>
                  <div>Und</div>
                  <div className="text-right">P. Unit</div>
                  <div className="text-right">Subtotal</div>
                </div>

                <div className="divide-y divide-slate-100">
                  {(invoice.items || []).map((item, idx) => {
                    const unitLabel = (item.unit || 'UND').toUpperCase();
                    const isExemptOrZero = esCuotaFija || item.taxType === 'sin_iva' || item.taxType === 'exento' || Number(item.taxRate ?? 0) === 0;
                    const itemMeta = [
                      item.code ? `Cód: ${item.code}` : '',
                      !isExemptOrZero ? `IVA ${item.taxRate ?? 15}%` : '',
                      item.discountPercent ? `-${item.discountPercent}%` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ');
                    return (
                      <div key={idx} className="py-2.5 space-y-1 text-[11px]">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-semibold text-slate-900 leading-snug break-words">
                            {item.name}
                          </span>
                          {itemMeta && (
                            <span className="text-[9.5px] text-slate-400 shrink-0 whitespace-nowrap">
                              {itemMeta}
                            </span>
                          )}
                        </div>
                        <div className="grid grid-cols-[54px_1fr_76px_80px] gap-2 items-center font-mono tabular-nums text-[11px]">
                          <div className="font-semibold text-slate-800 whitespace-nowrap">
                            {Number(item.quantity || 0).toFixed(2)}
                          </div>
                          <div className="font-sans text-[10.5px] font-medium text-slate-600 uppercase whitespace-nowrap">
                            {unitLabel}
                          </div>
                          <div className="text-right text-slate-600 whitespace-nowrap">
                            {formatTicketMoney(item.price)}
                          </div>
                          <div className="text-right font-bold text-slate-900 whitespace-nowrap">
                            {formatTicketMoney(item.subtotal)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Resumen de Totales */}
              <div className="border-t border-dashed border-slate-300 pt-3 space-y-1.5 text-[11px]">
                <div className="flex justify-between text-slate-600">
                  <span>Subtotal</span>
                  <span className="font-mono tabular-nums whitespace-nowrap">
                    {formatTicketMoney(subtotalBruto)}
                  </span>
                </div>

                <div className={`flex justify-between ${descuentoTotal > 0 ? 'text-emerald-700 font-semibold' : 'text-slate-600'}`}>
                  <span>Descuento</span>
                  <span className="font-mono tabular-nums whitespace-nowrap">
                    {descuentoTotal > 0 ? `-${formatTicketMoney(descuentoTotal)}` : formatTicketMoney(0)}
                  </span>
                </div>

                {!esCuotaFija && (
                  <div className="flex justify-between text-slate-600">
                    <span>IVA</span>
                    <span className="font-mono tabular-nums whitespace-nowrap">
                      {formatTicketMoney(invoice.taxTotal)}
                    </span>
                  </div>
                )}

                <div className="flex justify-between items-baseline border-t-2 border-slate-900 pt-2.5 mt-2">
                  <span className="text-xs font-extrabold uppercase tracking-wide text-slate-900">
                    Total
                  </span>
                  <span className="font-mono text-base font-black text-slate-900 tabular-nums whitespace-nowrap">
                    {formatTicketMoney(invoice.total)}
                  </span>
                </div>

                {hasRetenciones && (
                  <div className="pt-1.5 space-y-1 border-t border-slate-100">
                    {Number(invoice.retencion1Monto || 0) > 0 && (
                      <div className="flex justify-between text-rose-700">
                        <span>(-) Retención 1% IMI</span>
                        <span className="font-mono tabular-nums whitespace-nowrap">
                          -{formatTicketMoney(Number(invoice.retencion1Monto))}
                        </span>
                      </div>
                    )}
                    {Number(invoice.retencion2Monto || 0) > 0 && (
                      <div className="flex justify-between text-rose-700">
                        <span>(-) Retención 2% IR</span>
                        <span className="font-mono tabular-nums whitespace-nowrap">
                          -{formatTicketMoney(Number(invoice.retencion2Monto))}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between font-bold text-slate-900 pt-1">
                      <span>Total Neto Cobrado</span>
                      <span className="font-mono tabular-nums whitespace-nowrap">
                        {formatTicketMoney(netoACobrar)}
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Detalle de Pago */}
              {showPaymentDetails && (
                <div className="bg-slate-50 border border-slate-200/70 rounded-lg px-3.5 py-2.5 space-y-1 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Método de Pago</span>
                    <span className="font-bold text-slate-900 uppercase">
                      {invoice.paymentMethod}
                    </span>
                  </div>

                  {invoice.paymentReference && (
                    <div className="flex justify-between">
                      <span className="text-slate-500">Referencia / Doc</span>
                      <span className="font-mono text-slate-800">{invoice.paymentReference}</span>
                    </div>
                  )}

                  {hasMultiCurrency && (
                    <>
                      {Number(invoice.paidUSD || 0) > 0 && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Recibido en USD</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatTicketMoney(Number(invoice.paidUSD), 'USD')}
                          </span>
                        </div>
                      )}
                      {Number(invoice.paidNIO || 0) > 0 && (
                        <div className="flex justify-between">
                          <span className="text-slate-500">Recibido en NIO</span>
                          <span className="font-mono font-semibold text-slate-900 tabular-nums">
                            {formatTicketMoney(Number(invoice.paidNIO))}
                          </span>
                        </div>
                      )}
                      {invoice.exchangeRateUsed && Number(invoice.paidUSD || 0) > 0 && (
                        <div className="flex justify-between text-[10px] text-slate-500">
                          <span>Tipo de Cambio Oficial</span>
                          <span className="font-mono tabular-nums">
                            C$ {Number(invoice.exchangeRateUsed).toFixed(4)}
                          </span>
                        </div>
                      )}
                    </>
                  )}

                  <div className="flex justify-between pt-1 border-t border-slate-200/80">
                    <span className="font-semibold text-slate-700">Total Recibido</span>
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {formatTicketMoney(invoice.amountPaid)}
                    </span>
                  </div>

                  {invoice.changeAmount > 0 && (
                    <div className="flex justify-between font-bold text-emerald-700">
                      <span>Cambio / Vuelto</span>
                      <span className="font-mono tabular-nums">
                        {formatTicketMoney(invoice.changeAmount)}
                        {hasMultiCurrency && invoice.exchangeRateUsed
                          ? ` (${formatTicketMoney(
                              invoice.changeAmount / invoice.exchangeRateUsed,
                              'USD'
                            )})`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              )}

              {/* Código SIRO CLUB (Emitido o Canjeado) */}
              {fmt.mostrarSiroClub && (invoice.siroClubIssuedCode || invoice.siroClubCode) && (
                <div className="border border-dashed border-slate-300 rounded-lg bg-slate-50 px-3.5 py-2.5 text-center space-y-1.5">
                  {invoice.siroClubIssuedCode && (
                    <div className="space-y-0.5">
                      <div className="flex items-center justify-center gap-1 text-[10px] font-bold uppercase tracking-wider text-slate-600">
                        <Sparkles size={11} className="text-emerald-600" />
                        <span>Código SIRO CLUB de tu Compra</span>
                      </div>
                      <p
                        className="font-mono text-sm font-black tracking-widest tabular-nums"
                        style={{ color: accentColor }}
                      >
                        {invoice.siroClubIssuedCode}
                      </p>
                      <p className="text-[9.5px] text-slate-500">
                        Presenta este código para girar la ruleta o canjear beneficios
                        {invoice.siroClubIssuedExpiresAt
                          ? ` · Válido hasta ${new Date(invoice.siroClubIssuedExpiresAt).toLocaleDateString('es-NI')}`
                          : ''}
                      </p>
                    </div>
                  )}
                  {invoice.siroClubCode && (
                    <div className={invoice.siroClubIssuedCode ? 'pt-1.5 border-t border-dashed border-slate-200' : ''}>
                      <p className="text-[9.5px] font-semibold uppercase tracking-wider text-slate-500">
                        Código SIRO CLUB Canjeado
                      </p>
                      <p className="font-mono text-[11px] font-bold text-slate-800">
                        {invoice.siroClubCode}
                        {invoice.siroClubPrizeName ? ` · ${invoice.siroClubPrizeName}` : ''}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Notas si existen */}
              {(invoice.notes || (isDelivery && invoice.deliveryNotes)) && (
                <p className="text-[10.5px] text-slate-500 text-center leading-snug">
                  Nota: {(isDelivery && invoice.deliveryNotes) || invoice.notes}
                </p>
              )}

              {/* Pie de Ticket con Código de Barras */}
              <div className="border-t border-dashed border-slate-300 pt-3.5 text-center space-y-2">
                {fmt.mostrarCodigoBarras && <DeterministicBarcode code={invoice.number} />}
                <div className="space-y-0.5">
                  <p className="font-bold text-[11px] text-slate-800">
                    {fmt.mensajeGracias || '¡Gracias por su preferencia!'}
                  </p>
                  {fmt.mostrarLeyendaLegal && esCuotaFija && (
                    <p className="text-[9.5px] font-semibold text-slate-600 pt-1">
                      {CUOTA_FIJA_LEYENDA_LEGAL}
                    </p>
                  )}
                  {company.autorizacionDgi && (
                    <p className="text-[9.5px] text-slate-400">
                      Aut. DGI: {company.autorizacionDgi}
                    </p>
                  )}
                  {fmt.piePersonalizado && (
                    <p className="text-[9.5px] text-slate-500 leading-snug pt-0.5">
                      {fmt.piePersonalizado}
                    </p>
                  )}
                  {fmt.mostrarSitioWeb && company.sitioWeb && (
                    <p className="text-[9.5px] text-slate-400">{company.sitioWeb}</p>
                  )}
                  {fmt.mostrarRedesSociales && company.redesSociales && (
                    <p className="text-[9.5px] text-slate-400">{company.redesSociales}</p>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Pie del Modal: Imprimir, PDF, Editar (si aplica) y Continuar */}
        <div className="bg-white px-5 py-3.5 border-t border-slate-200 flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => printTicketDocument(invoice, company, isCopy)}
            className="flex-1 py-2.5 px-3 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer size={15} />
            <span>Imprimir</span>
          </button>

          <button
            type="button"
            onClick={() => downloadTicketPdf(invoice, company, isCopy)}
            className="flex-1 py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-200 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <FileDown size={15} />
            <span>PDF</span>
          </button>

          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="py-2.5 px-3 bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-200 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <FileEdit size={15} />
              <span>Editar</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 px-3 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <span>{continueLabel}</span>
            <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </div>
  );
};
