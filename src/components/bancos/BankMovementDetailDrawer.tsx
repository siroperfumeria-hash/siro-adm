import React, { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileText,
  Landmark,
  Paperclip,
  Trash2,
  Upload,
  User,
  X
} from 'lucide-react';
import { Gasto, Invoice, MovimientoBanco, MovimientoComprobante, Purchase } from '../../types';
import { OperationalBankAccountOption } from '../../utils/systemOptions';
import { formatMoney } from '../../utils/formatters';

interface BankMovementDetailDrawerProps {
  movement: MovimientoBanco | null;
  onClose: () => void;
  bankAccount?: OperationalBankAccountOption;
  methodLabel: string;
  runningBalance?: number;
  exchangeRate: number;
  voucher?: MovimientoComprobante;
  invoices: Invoice[];
  purchases: Purchase[];
  gastos: Gasto[];
  canUploadVoucher: boolean;
  onSaveVoucher: (movId: string, payload: { dataUrl: string; nombre: string } | null) => Promise<void>;
  onNavigateToTab?: (tab: string) => void;
}

const ALLOWED_VOUCHER_MIME = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf'
]);

const isSafePreviewImageUrl = (url?: string): boolean => {
  if (!url) return false;
  return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url);
};

const isSafePdfDataUrl = (url?: string): boolean => {
  if (!url) return false;
  return /^data:application\/pdf;base64,[A-Za-z0-9+/=]+$/.test(url);
};

export default function BankMovementDetailDrawer({
  movement,
  onClose,
  bankAccount,
  methodLabel,
  runningBalance,
  exchangeRate,
  voucher,
  invoices,
  purchases,
  gastos,
  canUploadVoucher,
  onSaveVoucher,
  onNavigateToTab
}: BankMovementDetailDrawerProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');

  if (!movement) return null;

  const movIdStr = String(movement.id);
  const isDeposit = movement.tipo === 'DEPOSITO';
  const isRetiro = movement.tipo === 'RETIRO';
  const movCurrency = String(movement.moneda || bankAccount?.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
  const sym = movCurrency === 'USD' ? '$' : 'C$';
  const amount = Number(movement.monto || 0);
  const effectiveRate = movement.tasaCambioAplicada && movement.tasaCambioAplicada > 0
    ? movement.tasaCambioAplicada
    : (exchangeRate > 0 ? exchangeRate : 36.6243);
  const equivalentDisplay = movCurrency === 'USD'
    ? `≈ C$ ${formatMoney(amount * effectiveRate)} NIO`
    : `≈ $ ${formatMoney(amount / effectiveRate)} USD`;

  const dt = new Date(movement.fecha);
  const fechaHoraDisplay = isNaN(dt.getTime())
    ? '—'
    : `${dt.toLocaleDateString('es-NI', { day: '2-digit', month: 'short', year: 'numeric' })} · ${dt.toLocaleTimeString('es-NI', { hour: '2-digit', minute: '2-digit', hour12: true })}`;

  // Resolver documento origen real para trazabilidad
  const linkedDoc = (() => {
    if (movIdStr.startsWith('vta-')) {
      const invId = movIdStr.slice(4);
      const inv = invoices.find(i => String(i.id) === invId);
      if (inv) {
        return {
          title: `Factura de Venta ${inv.number}`,
          subtitle: `Cliente: ${inv.client?.name || 'Cliente Mostrador'} · Total: C$ ${formatMoney(Number(inv.total || 0))}`,
          tab: 'facturacion',
          tabLabel: 'Ir a Facturación / Ventas'
        };
      }
    }
    if (movIdStr.startsWith('cxc-')) {
      const payId = movIdStr.slice(4);
      const inv = invoices.find(i => (i.payments || []).some(p => String(p.id) === payId));
      if (inv) {
        return {
          title: `Cobro CxC s/ Factura ${inv.number}`,
          subtitle: `Cliente: ${inv.client?.name || 'Cliente'} · Saldo factura: C$ ${formatMoney(Number(inv.total || 0))}`,
          tab: 'cxc',
          tabLabel: 'Ir a Cuentas por Cobrar'
        };
      }
    }
    if (movIdStr.startsWith('pur-')) {
      const purId = movIdStr.slice(4);
      const pur = purchases.find(p => String(p.id) === purId);
      if (pur) {
        return {
          title: `Compra ${pur.number}`,
          subtitle: `Proveedor: ${pur.supplier?.name || 'Proveedor'} · Total: C$ ${formatMoney(Number(pur.total || 0))}`,
          tab: 'compras',
          tabLabel: 'Ir a Compras'
        };
      }
    }
    if (movIdStr.startsWith('cxp-')) {
      const payId = movIdStr.slice(4);
      const pur = purchases.find(p => (p.payments || []).some(pay => String(pay.id) === payId));
      if (pur) {
        return {
          title: `Pago CxP s/ Compra ${pur.number}`,
          subtitle: `Proveedor: ${pur.supplier?.name || 'Proveedor'} · Total compra: C$ ${formatMoney(Number(pur.total || 0))}`,
          tab: 'cxp',
          tabLabel: 'Ir a Cuentas por Pagar'
        };
      }
    }
    if (movIdStr.startsWith('gasto-')) {
      const gastoId = movIdStr.slice(6);
      const g = gastos.find(item => String(item.id) === gastoId);
      if (g) {
        return {
          title: `Gasto ${g.codigo || g.numeroComprobante || gastoId}`,
          subtitle: `${g.categoria || 'Gasto Operativo'} · ${g.proveedor || g.concepto}`,
          tab: 'gastos',
          tabLabel: 'Ir a Gastos'
        };
      }
    }
    return null;
  })();

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError('');

    if (!ALLOWED_VOUCHER_MIME.has(file.type)) {
      setUploadError('Formato no soportado. Adjunte una imagen PNG, JPG, WebP o un archivo PDF.');
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setUploadError('El archivo supera el límite de 2 MB. Comprima la imagen o PDF e intente nuevamente.');
      return;
    }

    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
        reader.readAsDataURL(file);
      });
      await onSaveVoucher(movIdStr, { dataUrl, nombre: file.name });
    } catch (err: any) {
      setUploadError(err?.message || 'Error al guardar el comprobante.');
    } finally {
      setUploading(false);
    }
  };

  const handleRemoveVoucher = async () => {
    setUploadError('');
    setUploading(true);
    try {
      await onSaveVoucher(movIdStr, null);
    } catch (err: any) {
      setUploadError(err?.message || 'Error al eliminar el comprobante.');
    } finally {
      setUploading(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/45 backdrop-blur-xs" onClick={onClose}>
        <motion.div
          initial={{ x: '100%' }}
          animate={{ x: 0 }}
          exit={{ x: '100%' }}
          transition={{ type: 'spring', damping: 32, stiffness: 340 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-lg h-full bg-white shadow-2xl border-l border-slate-200 flex flex-col"
        >
          {/* Drawer Header */}
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/80 flex items-start justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <span className={`font-bold ${
                  isDeposit ? 'text-emerald-700' : isRetiro ? 'text-rose-700' : 'text-blue-700'
                }`}>
                  {isDeposit ? 'Depósito' : isRetiro ? 'Retiro / Débito' : 'Traslado'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{movement.referencia || 'S/N'}</span>
                <span aria-hidden="true">·</span>
                <span className={movement.conciliado ? 'text-emerald-700 font-semibold' : 'text-amber-700 font-semibold'}>
                  {movement.conciliado ? 'Verificado' : 'Pendiente'}
                </span>
              </div>
              <h3 className="text-sm font-bold text-slate-900 mt-1 leading-snug">
                {movement.concepto}
              </h3>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-200/60 rounded-lg transition cursor-pointer shrink-0"
              aria-label="Cerrar detalle"
            >
              <X size={16} />
            </button>
          </div>

          {/* Drawer Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5 text-xs">
            {/* Monto principal y saldo corrido */}
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">Monto de la Operación</div>
                <div className={`text-xl font-mono font-black tabular-nums mt-0.5 ${
                  isDeposit ? 'text-emerald-700' : isRetiro ? 'text-rose-700' : 'text-blue-700'
                }`}>
                  {isDeposit ? '+' : isRetiro ? '-' : '⇄'} {sym} {formatMoney(amount)}
                </div>
                <div className="text-[11px] font-mono text-slate-500 mt-0.5">
                  {equivalentDisplay} · T.C. {effectiveRate.toFixed(4)}
                </div>
              </div>
              {runningBalance !== undefined && (
                <div className="text-right border-l border-slate-200 pl-3">
                  <div className="text-[10.5px] font-semibold text-slate-500">Saldo tras operación</div>
                  <div className="text-sm font-mono font-bold text-slate-900 tabular-nums mt-0.5">
                    {sym} {formatMoney(runningBalance)}
                  </div>
                </div>
              )}
            </div>

            {/* Conversión de moneda y diferencial cambiario (si aplica) */}
            {(movement.montoDestino || movement.diferencialCambiarioTipo) && (
              <div className="p-3.5 rounded-xl border border-indigo-200 bg-indigo-50/50 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-bold text-indigo-900 uppercase">Conversión de Moneda</span>
                  <span className="font-mono text-slate-600">
                    Aplicada: <strong>C$ {effectiveRate.toFixed(4)}</strong>
                    {movement.tasaCambioOficial ? ` · Oficial: C$ ${Number(movement.tasaCambioOficial).toFixed(4)}` : ''}
                  </span>
                </div>
                {movement.montoDestino !== undefined && movement.montoDestino > 0 && (
                  <div className="flex items-center justify-between text-xs bg-white px-3 py-2 rounded-lg border border-slate-200">
                    <span className="text-slate-600">Monto acreditado en destino</span>
                    <strong className="font-mono text-slate-900">
                      {movement.monedaDestino === 'USD' ? '$' : 'C$'} {formatMoney(Number(movement.montoDestino))} {movement.monedaDestino || 'NIO'}
                    </strong>
                  </div>
                )}
                {movement.diferencialCambiarioTipo && typeof movement.diferencialCambiarioNIO === 'number' && (
                  <div className={`px-3 py-2 rounded-lg border flex items-center justify-between text-xs font-bold ${
                    movement.diferencialCambiarioTipo === 'GANANCIA'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : movement.diferencialCambiarioTipo === 'PERDIDA'
                        ? 'bg-rose-50 border-rose-200 text-rose-900'
                        : 'bg-white border-slate-200 text-slate-700'
                  }`}>
                    <span>
                      {movement.diferencialCambiarioTipo === 'GANANCIA'
                        ? 'Ganancia cambiaria'
                        : movement.diferencialCambiarioTipo === 'PERDIDA'
                          ? 'Pérdida cambiaria'
                          : 'Sin diferencia cambiaria'}
                    </span>
                    <span className="font-mono tabular-nums">
                      {movement.diferencialCambiarioTipo === 'GANANCIA'
                        ? `+ C$ ${formatMoney(Math.abs(movement.diferencialCambiarioNIO))}`
                        : movement.diferencialCambiarioTipo === 'PERDIDA'
                          ? `- C$ ${formatMoney(Math.abs(movement.diferencialCambiarioNIO))}`
                          : 'C$ 0.00'}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Metadatos detallados */}
            <div className="grid grid-cols-2 gap-x-4 gap-y-3 pb-4 border-b border-slate-100">
              <div>
                <div className="text-[10.5px] font-semibold text-slate-400 uppercase">Fecha y Hora</div>
                <div className="font-mono text-slate-800 mt-0.5">{fechaHoraDisplay}</div>
              </div>

              <div>
                <div className="text-[10.5px] font-semibold text-slate-400 uppercase">Método de Operación</div>
                <div className="font-semibold text-slate-800 mt-0.5">{methodLabel}</div>
              </div>

              <div>
                <div className="text-[10.5px] font-semibold text-slate-400 uppercase">Banco y Cuenta</div>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {bankAccount?.banco || movement.nombreBanco || 'Banco'}
                </div>
                <div className="font-mono text-[11px] text-slate-500">
                  {bankAccount?.numeroCuenta || movement.codigoCuenta || '—'} ({movCurrency})
                </div>
              </div>

              <div>
                <div className="text-[10.5px] font-semibold text-slate-400 uppercase">Referencia Bancaria</div>
                <div className="font-mono font-bold text-slate-900 mt-0.5">{movement.referencia || 'S/N'}</div>
              </div>

              <div>
                <div className="text-[10.5px] font-semibold text-slate-400 uppercase">Origen de Saldo</div>
                <div className="text-slate-800 mt-0.5">
                  {movement.beneficiario || movement.cuentaContrapartidaNombre || '—'}
                </div>
              </div>

              <div>
                <div className="text-[10.5px] font-semibold text-slate-400 uppercase">Módulo Origen</div>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {!movement.moduloOrigen || String(movement.moduloOrigen).trim().toUpperCase() === 'TESORERIA' ? 'BANCOS' : movement.moduloOrigen}
                </div>
              </div>

              {movement.cuentaContrapartidaNombre && (
                <div className="col-span-2">
                  <div className="text-[10.5px] font-semibold text-slate-400 uppercase">Contrapartida Contable</div>
                  <div className="text-slate-700 mt-0.5">
                    {movement.cuentaContrapartidaCodigo ? `${movement.cuentaContrapartidaCodigo} — ` : ''}
                    {movement.cuentaContrapartidaNombre}
                  </div>
                </div>
              )}

              <div className="col-span-2 flex items-center gap-2 pt-1 text-slate-500">
                <User size={13} className="text-slate-400 shrink-0" />
                <span>
                  Registrado por: <strong className="text-slate-700">{movement.creadoPor || 'Sistema / Tesorería'}</strong>
                </span>
                {movement.numeroAsiento && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-slate-600">Ref. contable: {movement.numeroAsiento}</span>
                  </>
                )}
              </div>
            </div>

            {/* Documento Origen / Trazabilidad */}
            <div className="space-y-2 pb-4 border-b border-slate-100">
              <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                <Landmark size={14} className="text-blue-600" />
                <span>Trazabilidad del Documento Origen</span>
              </div>

              {linkedDoc ? (
                <div className="p-3 rounded-xl bg-blue-50/60 border border-blue-200 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{linkedDoc.title}</div>
                    <div className="text-[11px] text-slate-600 mt-0.5 truncate">{linkedDoc.subtitle}</div>
                  </div>
                  {onNavigateToTab && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onNavigateToTab(linkedDoc.tab);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white hover:bg-blue-50 text-blue-700 border border-blue-200 rounded-lg text-[11px] font-semibold transition cursor-pointer shrink-0 whitespace-nowrap"
                    >
                      <ExternalLink size={12} />
                      <span>{linkedDoc.tabLabel}</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                  Movimiento generado directamente desde <strong>{!movement.moduloOrigen || String(movement.moduloOrigen).trim().toUpperCase() === 'TESORERIA' ? 'BANCOS' : movement.moduloOrigen}</strong>
                  {movement.nombreBancoDestino ? ` hacia ${movement.nombreBancoDestino}` : ''}.
                </div>
              )}
            </div>

            {/* Comprobante / Voucher Adjunto */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Paperclip size={14} className="text-slate-600" />
                  <span>Comprobante / Voucher Bancario</span>
                </div>

                {canUploadVoucher && (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,application/pdf"
                      onChange={handleFileSelected}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploading}
                      onClick={() => fileInputRef.current?.click()}
                      className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                    >
                      <Upload size={12} />
                      <span>{uploading ? 'Subiendo...' : voucher ? 'Reemplazar' : 'Adjuntar Voucher'}</span>
                    </button>
                  </>
                )}
              </div>

              {uploadError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] flex items-start gap-2">
                  <AlertCircle size={14} className="text-rose-600 shrink-0 mt-0.5" />
                  <span>{uploadError}</span>
                </div>
              )}

              {voucher ? (
                <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                  <div className="px-3 py-2 bg-white border-b border-slate-200 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <CheckCircle2 size={14} className="text-emerald-600 shrink-0" />
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 truncate" title={voucher.nombre}>
                          {voucher.nombre}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Adjuntado por {voucher.subidoPor || 'Usuario'}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {(isSafePreviewImageUrl(voucher.dataUrl) || isSafePdfDataUrl(voucher.dataUrl)) && (
                        <a
                          href={voucher.dataUrl}
                          download={voucher.nombre || 'comprobante'}
                          className="p-1.5 text-slate-600 hover:text-blue-700 hover:bg-blue-50 rounded-md transition"
                          title="Descargar comprobante"
                        >
                          <Download size={13} />
                        </a>
                      )}
                      {canUploadVoucher && (
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={handleRemoveVoucher}
                          className="p-1.5 text-slate-400 hover:text-rose-700 hover:bg-rose-50 rounded-md transition cursor-pointer"
                          title="Eliminar comprobante adjunto"
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>

                  {isSafePreviewImageUrl(voucher.dataUrl) ? (
                    <div className="p-3 flex justify-center bg-slate-100/60">
                      <img
                        src={voucher.dataUrl}
                        alt={`Comprobante ${voucher.nombre}`}
                        referrerPolicy="no-referrer"
                        className="max-h-72 rounded-lg border border-slate-200 object-contain shadow-xs bg-white"
                      />
                    </div>
                  ) : isSafePdfDataUrl(voucher.dataUrl) ? (
                    <div className="p-4 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-slate-600">
                        <FileText size={18} className="text-rose-600 shrink-0" />
                        <span>Documento PDF adjunto listo para descarga.</span>
                      </div>
                      <a
                        href={voucher.dataUrl}
                        download={voucher.nombre || 'comprobante.pdf'}
                        className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-lg font-semibold text-[11px] whitespace-nowrap"
                      >
                        Descargar PDF
                      </a>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="p-5 rounded-xl border border-dashed border-slate-300 bg-slate-50/50 text-center space-y-1">
                  <Paperclip className="w-5 h-5 text-slate-300 mx-auto" />
                  <p className="text-xs font-medium text-slate-600">Sin comprobante adjunto</p>
                  <p className="text-[11px] text-slate-400">
                    Sube la captura de transferencia, foto del voucher POS, minuta de depósito o PDF (máx. 2 MB).
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Drawer Footer */}
          <div className="px-5 py-3 border-t border-slate-200 bg-slate-50/70 flex items-center justify-end shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold text-xs rounded-lg transition cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
