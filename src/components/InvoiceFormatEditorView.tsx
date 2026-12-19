import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Palette,
  Upload,
  Trash2,
  Save,
  RotateCcw,
  Printer,
  FileDown,
  CheckCircle2,
  AlertCircle,
  Image as ImageIcon,
  ArrowLeft,
  Sparkles,
  FileEdit,
  Eye,
  EyeOff,
  Minus,
  Plus
} from 'lucide-react';
import { Invoice } from '../types';
import {
  InvoiceFormatConfig,
  InvoiceHeaderAlign,
  InvoiceTemplateStyle,
  MAX_LOGO_SIZE_PX,
  MIN_LOGO_SIZE_PX,
  clampLogoSizePx,
  getInvoiceFormatConfig,
  resetInvoiceFormatConfig,
  saveInvoiceFormatConfig
} from '../utils/invoiceFormatConfig';
import {
  formatTicketDateTime,
  formatTicketMoney,
  getCompanyTicketInfo,
  getInvoiceStatusLabel,
  printTicketDocument,
  downloadTicketPdf
} from '../utils/ticketPdf';
import { CUOTA_FIJA_LEYENDA_LEGAL, isRegimenSimplificado } from '../utils/systemOptions';
import { hoyLocal } from '../utils/dateUtils';
import { siroApiFetch } from '../lib/siroApi';

interface InvoiceFormatEditorViewProps {
  invoices: Invoice[];
  onBackToEditor?: () => void;
}

const ACCENT_PRESETS = [
  { label: 'Pizarra Ejecutivo', hex: '#0f172a' },
  { label: 'Índigo Real', hex: '#312e81' },
  { label: 'Esmeralda', hex: '#065f46' },
  { label: 'Borgoña', hex: '#881337' },
  { label: 'Ámbar Oscuro', hex: '#92400e' },
  { label: 'Grafito Cálido', hex: '#292524' },
];

const TEMPLATE_OPTIONS: Array<{ id: InvoiceTemplateStyle; label: string }> = [
  { id: 'clasico', label: 'Clásico' },
  { id: 'moderno', label: 'Moderno' },
  { id: 'minimalista', label: 'Minimalista' },
  { id: 'ejecutivo', label: 'Ejecutivo' },
];

async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    reader.onload = () => {
      const rawUrl = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('El archivo no es una imagen válida.'));
      img.onload = () => {
        const maxSide = 440;
        let w = img.width || 200;
        let h = img.height || 200;
        if (w > maxSide || h > maxSide) {
          if (w >= h) {
            h = Math.round((h * maxSide) / w);
            w = maxSide;
          } else {
            w = Math.round((w * maxSide) / h);
            h = maxSide;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }
        ctx.clearRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const preferPng = file.type === 'image/png' || file.type === 'image/webp';
        resolve(canvas.toDataURL(preferPng ? 'image/png' : 'image/jpeg', 0.88));
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  });
}

const PreviewBarcode: React.FC<{ code: string }> = ({ code }) => {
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
      elements.push(<rect key={idx} x={x} y={0} width={w} height={22} fill="#0f172a" />);
    }
    x += w + 1.5;
  });

  return (
    <svg viewBox={`0 0 ${Math.max(x, 100)} 22`} className="h-5 w-40 mx-auto opacity-85" aria-hidden="true">
      {elements}
    </svg>
  );
};

export default function InvoiceFormatEditorView({
  invoices,
  onBackToEditor,
}: InvoiceFormatEditorViewProps) {
  const [config, setConfig] = useState<InvoiceFormatConfig>(() => getInvoiceFormatConfig());
  const [isDirty, setIsDirty] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [realSampleClubCode, setRealSampleClubCode] = useState<{ code: string; expiresAt?: string } | null>(null);
  const esCuotaFija = useMemo(() => isRegimenSimplificado(), []);

  useEffect(() => {
    let active = true;
    siroApiFetch<{ codes?: Array<{ code: string; status: string; expiresAt?: string }> }>(
      '/api/siro/club/codes'
    )
      .then((res) => {
        if (!active || !Array.isArray(res?.codes)) return;
        const preferred =
          res.codes.find((c) => c.status === 'HABILITADO') ||
          res.codes.find((c) => c.status === 'DISPONIBLE') ||
          res.codes[0];
        if (preferred?.code) {
          setRealSampleClubCode({ code: preferred.code, expiresAt: preferred.expiresAt });
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const primaryLogoInputRef = useRef<HTMLInputElement | null>(null);
  const secondaryLogoInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const syncExternal = () => {
      setConfig(getInvoiceFormatConfig());
      setIsDirty(false);
    };
    window.addEventListener('erp_settings_updated', syncExternal);
    return () => window.removeEventListener('erp_settings_updated', syncExternal);
  }, []);

  const updateField = <K extends keyof InvoiceFormatConfig>(key: K, value: InvoiceFormatConfig[K]) => {
    setConfig((prev) => ({ ...prev, [key]: value }));
    setIsDirty(true);
    setStatusMsg(null);
  };

  const updateLogoSizePx = (nextPx: number) => {
    const clamped = clampLogoSizePx(nextPx, config.logoSize);
    const derivedSize = clamped < 40 ? 'sm' : clamped > 60 ? 'lg' : 'md';
    setConfig((prev) => ({ ...prev, logoSizePx: clamped, logoSize: derivedSize }));
    setIsDirty(true);
    setStatusMsg(null);
  };

  const handleUploadLogo = async (
    e: React.ChangeEvent<HTMLInputElement>,
    target: 'logoPrincipalUrl' | 'logoSecundarioUrl'
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setStatusMsg({ type: 'error', text: 'La imagen no debe superar los 5 MB.' });
      return;
    }
    try {
      const dataUrl = await compressImageToDataUrl(file);
      updateField(target, dataUrl);
      if (target === 'logoPrincipalUrl') {
        setConfig((prev) => ({ ...prev, logoPrincipalUrl: dataUrl, mostrarLogoPrincipal: true }));
      } else {
        setConfig((prev) => ({ ...prev, logoSecundarioUrl: dataUrl, mostrarLogoSecundario: true }));
      }
      setIsDirty(true);
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: err?.message || 'Error al cargar la imagen.' });
    }
  };

  const handleSave = () => {
    try {
      saveInvoiceFormatConfig(config);
      setIsDirty(false);
      setStatusMsg({
        type: 'success',
        text: 'Formato de factura guardado y aplicado a impresiones, PDF y comprobantes.',
      });
    } catch (err: any) {
      setStatusMsg({
        type: 'error',
        text: err?.message || 'No se pudo guardar la configuración del formato.',
      });
    }
  };

  const handleReset = () => {
    const fresh = resetInvoiceFormatConfig();
    setConfig(fresh);
    setIsDirty(false);
    setStatusMsg({
      type: 'success',
      text: 'Formato restablecido con los datos base de la empresa.',
    });
  };

  const previewCompany = useMemo(() => getCompanyTicketInfo(config), [config]);

  const sampleInvoice: Invoice = useMemo(() => {
    const latest = [...invoices]
      .filter((inv) => inv.documentType !== 'proforma' && inv.status !== 'anulada')
      .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))[0];
    if (latest) {
      return {
        ...latest,
        siroClubIssuedCode: latest.siroClubIssuedCode || realSampleClubCode?.code || undefined,
        siroClubIssuedExpiresAt: latest.siroClubIssuedExpiresAt || realSampleClubCode?.expiresAt || undefined,
      };
    }
    return {
      id: 'preview-sample',
      number: 'FAC-000125',
      date: `${hoyLocal()}T14:30:00.000Z`,
      client: {
        id: 'cli-preview',
        name: 'Sofía Martínez',
        ruc: '001-140595-0021K',
        phone: '+505 8888-1234',
        email: 'cliente@correo.com',
        address: 'Managua, Nicaragua',
      },
      items: [
        {
          productId: 'p1',
          code: 'PERF-101',
          name: 'Perfume Eau de Parfum 100ml',
          unit: 'UND',
          quantity: 1,
          price: 1850,
          discountPercent: 0,
          subtotal: 1850,
          isExempt: true,
          taxRate: 0,
          taxType: 'sin_iva',
        },
        {
          productId: 'p2',
          code: 'ATOM-04',
          name: 'Atomizador de Viaje Recargable',
          unit: 'UND',
          quantity: 2,
          price: 225,
          discountPercent: 10,
          subtotal: 405,
          isExempt: true,
          taxRate: 0,
          taxType: 'sin_iva',
        },
      ],
      subtotal: 2300,
      discountTotal: 45,
      taxTotal: 0,
      total: 2255,
      paymentMethod: 'Efectivo',
      paymentTerm: 'Contado',
      paymentStatus: 'cancelada',
      amountPaid: 2500,
      changeAmount: 245,
      sellerName: 'Caja Principal',
      isExempt: true,
      siroClubIssuedCode: realSampleClubCode?.code || undefined,
      siroClubIssuedExpiresAt: realSampleClubCode?.expiresAt || undefined,
    };
  }, [invoices, realSampleClubCode]);

  const logoPx = clampLogoSizePx(config.logoSizePx, config.logoSize);
  const secLogoPx = Math.max(18, Math.round(logoPx * 0.78));

  return (
    <div className="space-y-4">
      {/* Toolbar superior */}
      <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3.5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Palette size={18} />
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 leading-tight truncate">
              Formato de Factura y Marca
            </h2>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              Personaliza logos, nombres comerciales, marcas secundarias, color y pie de comprobante
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onBackToEditor && (
            <button
              type="button"
              onClick={onBackToEditor}
              className="py-2 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
            >
              <ArrowLeft size={14} />
              <span>Ir al Editor de Factura</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleReset}
            className="py-2 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <RotateCcw size={14} />
            <span>Restablecer</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="py-2 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
          >
            <Save size={14} />
            <span>{isDirty ? 'Guardar cambios *' : 'Guardar cambios'}</span>
          </button>
        </div>
      </div>

      {statusMsg && (
        <div
          className={`px-4 py-2.5 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            statusMsg.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {statusMsg.type === 'success' ? (
            <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
          ) : (
            <AlertCircle size={15} className="text-rose-600 shrink-0" />
          )}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Split 7 cols editor / 5 cols preview */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100">
          {/* 1. Logos y Marca Visual */}
          <section className="p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">1. Logos e Identidad Visual</h3>
                <p className="text-xs text-slate-500">
                  Sube el logo principal de tu negocio y un emblema o logo de marca secundario
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Logo Principal */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">Logo principal</label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.mostrarLogoPrincipal}
                      onChange={(e) => updateField('mostrarLogoPrincipal', e.target.checked)}
                      className="rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                    />
                    <span>Mostrar</span>
                  </label>
                </div>

                <div className="h-24 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center px-3 overflow-hidden">
                  {config.logoPrincipalUrl ? (
                    <img
                      src={config.logoPrincipalUrl}
                      alt="Logo principal"
                      referrerPolicy="no-referrer"
                      className="max-h-20 max-w-full object-contain"
                    />
                  ) : (
                    <div className="text-center text-slate-400">
                      <ImageIcon size={20} className="mx-auto mb-1" />
                      <span className="text-[11px]">Sin logo principal</span>
                    </div>
                  )}
                </div>

                <input
                  ref={primaryLogoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleUploadLogo(e, 'logoPrincipalUrl')}
                  className="hidden"
                />

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => primaryLogoInputRef.current?.click()}
                    className="flex-1 py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Upload size={13} />
                    <span>Subir logo</span>
                  </button>
                  {config.logoPrincipalUrl && (
                    <button
                      type="button"
                      onClick={() => updateField('logoPrincipalUrl', '')}
                      className="py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-rose-600 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      title="Quitar logo principal"
                    >
                      <Trash2 size={13} />
                      <span>Quitar</span>
                    </button>
                  )}
                </div>

                <input
                  type="url"
                  value={config.logoPrincipalUrl.startsWith('data:') ? '' : config.logoPrincipalUrl}
                  onChange={(e) => updateField('logoPrincipalUrl', e.target.value)}
                  placeholder="O pega la URL del logo principal..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              {/* Logo Secundario / Marca */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">Logo secundario / Marca</label>
                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.mostrarLogoSecundario}
                      onChange={(e) => updateField('mostrarLogoSecundario', e.target.checked)}
                      className="rounded border-slate-300 text-slate-900 focus:ring-slate-500"
                    />
                    <span>Mostrar</span>
                  </label>
                </div>

                <div className="h-24 rounded-xl border border-dashed border-slate-300 bg-slate-50 flex items-center justify-center px-3 overflow-hidden">
                  {config.logoSecundarioUrl ? (
                    <img
                      src={config.logoSecundarioUrl}
                      alt="Logo secundario"
                      referrerPolicy="no-referrer"
                      className="max-h-20 max-w-full object-contain"
                    />
                  ) : (
                    <div className="text-center text-slate-400">
                      <ImageIcon size={20} className="mx-auto mb-1" />
                      <span className="text-[11px]">Sin logo secundario</span>
                    </div>
                  )}
                </div>

                <input
                  ref={secondaryLogoInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleUploadLogo(e, 'logoSecundarioUrl')}
                  className="hidden"
                />

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => secondaryLogoInputRef.current?.click()}
                    className="flex-1 py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Upload size={13} />
                    <span>Subir marca</span>
                  </button>
                  {config.logoSecundarioUrl && (
                    <button
                      type="button"
                      onClick={() => updateField('logoSecundarioUrl', '')}
                      className="py-2 px-3 rounded-xl border border-slate-200 bg-white hover:bg-rose-50 text-rose-600 text-xs font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                      title="Quitar logo secundario"
                    >
                      <Trash2 size={13} />
                      <span>Quitar</span>
                    </button>
                  )}
                </div>

                <input
                  type="url"
                  value={config.logoSecundarioUrl.startsWith('data:') ? '' : config.logoSecundarioUrl}
                  onChange={(e) => updateField('logoSecundarioUrl', e.target.value)}
                  placeholder="O pega la URL del logo de marca..."
                  className="w-full px-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-700 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>
            </div>

            {/* Estilo visual y alineación */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Estilo de plantilla
                </label>
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                  {TEMPLATE_OPTIONS.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => updateField('templateStyle', tpl.id)}
                      className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        config.templateStyle === tpl.id
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Alineación de cabecera
                </label>
                <div className="grid grid-cols-2 gap-1 bg-slate-100 p-1 rounded-xl">
                  {(
                    [
                      { id: 'center', label: 'Centrado' },
                      { id: 'left', label: 'Izquierda' },
                    ] as Array<{ id: InvoiceHeaderAlign; label: string }>
                  ).map((al) => (
                    <button
                      key={al.id}
                      type="button"
                      onClick={() => updateField('headerAlign', al.id)}
                      className={`py-1.5 px-2 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
                        config.headerAlign === al.id
                          ? 'bg-white text-slate-900 shadow-2xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {al.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Barra para agrandar o hacer más pequeño el logo */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <label htmlFor="logo-size-range" className="text-xs font-semibold text-slate-800 block">
                    Tamaño del logo
                  </label>
                  <p className="text-[11px] text-slate-500">
                    Desliza la barra para agrandar o reducir el tamaño de los logos en la factura
                  </p>
                </div>
                <span className="font-mono text-xs font-bold text-slate-900 bg-white border border-slate-200 rounded-lg px-2.5 py-1 tabular-nums whitespace-nowrap shrink-0">
                  {logoPx} px
                </span>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => updateLogoSizePx(logoPx - 4)}
                  disabled={logoPx <= MIN_LOGO_SIZE_PX}
                  aria-label="Hacer más pequeño el logo"
                  title="Reducir logo"
                  className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 flex items-center justify-center transition cursor-pointer shrink-0"
                >
                  <Minus size={14} />
                </button>
                <input
                  id="logo-size-range"
                  type="range"
                  min={MIN_LOGO_SIZE_PX}
                  max={MAX_LOGO_SIZE_PX}
                  step={2}
                  value={logoPx}
                  onChange={(e) => updateLogoSizePx(Number(e.target.value))}
                  className="flex-1 h-2 bg-slate-200 rounded-lg appearance-none cursor-pointer accent-slate-900"
                />
                <button
                  type="button"
                  onClick={() => updateLogoSizePx(logoPx + 4)}
                  disabled={logoPx >= MAX_LOGO_SIZE_PX}
                  aria-label="Agrandar el logo"
                  title="Agrandar logo"
                  className="w-8 h-8 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 text-slate-700 flex items-center justify-center transition cursor-pointer shrink-0"
                >
                  <Plus size={14} />
                </button>
              </div>

              <div className="flex items-center justify-between text-[10.5px] text-slate-500 font-mono tabular-nums px-10">
                <button
                  type="button"
                  onClick={() => updateLogoSizePx(32)}
                  className="hover:text-slate-900 cursor-pointer"
                >
                  Pequeño (32 px)
                </button>
                <button
                  type="button"
                  onClick={() => updateLogoSizePx(48)}
                  className="hover:text-slate-900 cursor-pointer"
                >
                  Estándar (48 px)
                </button>
                <button
                  type="button"
                  onClick={() => updateLogoSizePx(96)}
                  className="hover:text-slate-900 cursor-pointer"
                >
                  Grande (96 px)
                </button>
              </div>
            </div>

            {/* Color de acento */}
            <div className="pt-1">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Color de acento corporativo
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {ACCENT_PRESETS.map((c) => (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => updateField('accentColor', c.hex)}
                    title={c.label}
                    className={`w-7 h-7 rounded-lg border transition cursor-pointer ${
                      config.accentColor.toLowerCase() === c.hex.toLowerCase()
                        ? 'ring-2 ring-offset-1 ring-slate-900 border-white'
                        : 'border-slate-200 hover:scale-105'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                ))}
                <div className="flex items-center gap-1.5 ml-1">
                  <input
                    type="color"
                    value={config.accentColor}
                    onChange={(e) => updateField('accentColor', e.target.value)}
                    className="w-8 h-7 rounded border border-slate-200 bg-white cursor-pointer"
                    aria-label="Selector de color personalizado"
                  />
                  <span className="font-mono text-xs text-slate-500 uppercase tabular-nums">
                    {config.accentColor}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 2. Marcas, Nombres y Datos de Encabezado */}
          <section className="p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">2. Marcas, Nombres y Encabezado</h3>
              <p className="text-xs text-slate-500">
                Define el nombre comercial, marca secundaria, eslogan y datos de contacto impresos en la factura
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nombre comercial principal
                </label>
                <input
                  type="text"
                  value={config.nombreComercial}
                  onChange={(e) => updateField('nombreComercial', e.target.value)}
                  placeholder="Ej. SIRO PERFUMERÍA"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">Marca secundaria / Colección</label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.mostrarMarcaSecundaria}
                      onChange={(e) => updateField('mostrarMarcaSecundaria', e.target.checked)}
                      className="rounded border-slate-300 text-slate-900"
                    />
                    <span>Mostrar</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={config.marcaSecundaria}
                  onChange={(e) => updateField('marcaSecundaria', e.target.value)}
                  placeholder="Ej. SIRO CLUB · Fragancias Exclusivas"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Eslogan o subtítulo
                </label>
                <input
                  type="text"
                  value={config.eslogan}
                  onChange={(e) => updateField('eslogan', e.target.value)}
                  placeholder="Ej. Esencias que dejan huella"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">Razón social</label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.mostrarRazonSocial}
                      onChange={(e) => updateField('mostrarRazonSocial', e.target.checked)}
                      className="rounded border-slate-300 text-slate-900"
                    />
                    <span>Mostrar</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={config.razonSocial}
                  onChange={(e) => updateField('razonSocial', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Sucursal / Punto de emisión
                </label>
                <input
                  type="text"
                  value={config.sucursal}
                  onChange={(e) => updateField('sucursal', e.target.value)}
                  placeholder="Ej. Casa Matriz / Galerías"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-semibold text-slate-700">RUC / Cédula fiscal</label>
                  <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.mostrarRuc}
                      onChange={(e) => updateField('mostrarRuc', e.target.checked)}
                      className="rounded border-slate-300 text-slate-900"
                    />
                    <span>Mostrar</span>
                  </label>
                </div>
                <input
                  type="text"
                  value={config.ruc}
                  onChange={(e) => updateField('ruc', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 font-mono text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Teléfono</label>
                <input
                  type="text"
                  value={config.telefono}
                  onChange={(e) => updateField('telefono', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">WhatsApp</label>
                <input
                  type="text"
                  value={config.whatsapp}
                  onChange={(e) => updateField('whatsapp', e.target.value)}
                  placeholder="+505 8888-0000"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>

              <div className="sm:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-xs font-semibold text-slate-700">Correo electrónico</label>
                    <button
                      type="button"
                      aria-pressed={config.mostrarEmail}
                      onClick={() => updateField('mostrarEmail', !config.mostrarEmail)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                        config.mostrarEmail
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                          : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {config.mostrarEmail ? <Eye size={12} /> : <EyeOff size={12} />}
                      <span>{config.mostrarEmail ? 'Activado' : 'Desactivado'}</span>
                    </button>
                  </div>
                  <input
                    type="email"
                    value={config.email}
                    onChange={(e) => updateField('email', e.target.value)}
                    placeholder="correo@tuempresa.com"
                    className={`w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400 transition ${
                      config.mostrarEmail ? 'bg-white' : 'bg-slate-50 text-slate-400 opacity-75'
                    }`}
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <label className="text-xs font-semibold text-slate-700">Sitio web</label>
                    <button
                      type="button"
                      aria-pressed={config.mostrarSitioWeb}
                      onClick={() => updateField('mostrarSitioWeb', !config.mostrarSitioWeb)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                        config.mostrarSitioWeb
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                          : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {config.mostrarSitioWeb ? <Eye size={12} /> : <EyeOff size={12} />}
                      <span>{config.mostrarSitioWeb ? 'Activado' : 'Desactivado'}</span>
                    </button>
                  </div>
                  <input
                    type="text"
                    value={config.sitioWeb}
                    onChange={(e) => updateField('sitioWeb', e.target.value)}
                    placeholder="https://tuempresa.com"
                    className={`w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400 transition ${
                      config.mostrarSitioWeb ? 'bg-white' : 'bg-slate-50 text-slate-400 opacity-75'
                    }`}
                  />
                </div>
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-semibold text-slate-700">Redes sociales</label>
                  <button
                    type="button"
                    aria-pressed={config.mostrarRedesSociales}
                    onClick={() => updateField('mostrarRedesSociales', !config.mostrarRedesSociales)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      config.mostrarRedesSociales
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {config.mostrarRedesSociales ? <Eye size={12} /> : <EyeOff size={12} />}
                    <span>{config.mostrarRedesSociales ? 'Activado' : 'Desactivado'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={config.redesSociales}
                  onChange={(e) => updateField('redesSociales', e.target.value)}
                  placeholder="Ej. IG: @siroperfumeria · FB: Siro Perfumería"
                  className={`w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400 transition ${
                    config.mostrarRedesSociales ? 'bg-white' : 'bg-slate-50 text-slate-400 opacity-75'
                  }`}
                />
              </div>

              <div className="sm:col-span-2">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="text-xs font-semibold text-slate-700">Dirección física</label>
                  <button
                    type="button"
                    aria-pressed={config.mostrarDireccion}
                    onClick={() => updateField('mostrarDireccion', !config.mostrarDireccion)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-[11px] font-semibold transition cursor-pointer whitespace-nowrap shrink-0 ${
                      config.mostrarDireccion
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-slate-100 border-slate-200 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {config.mostrarDireccion ? <Eye size={12} /> : <EyeOff size={12} />}
                    <span>{config.mostrarDireccion ? 'Activado' : 'Desactivado'}</span>
                  </button>
                </div>
                <input
                  type="text"
                  value={config.direccion}
                  onChange={(e) => updateField('direccion', e.target.value)}
                  placeholder="Dirección exacta del local o sucursal"
                  className={`w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400 transition ${
                    config.mostrarDireccion ? 'bg-white' : 'bg-slate-50 text-slate-400 opacity-75'
                  }`}
                />
              </div>
            </div>
          </section>

          {/* 3. Títulos, Secciones y Pie de Factura */}
          <section className="p-5 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-slate-900">3. Títulos, Bloques y Pie de Comprobante</h3>
              <p className="text-xs text-slate-500">
                Configura los encabezados del documento y los mensajes finales impresos
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Título para Facturas</label>
                <input
                  type="text"
                  value={config.tituloFactura}
                  onChange={(e) => updateField('tituloFactura', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Título para Proformas</label>
                <input
                  type="text"
                  value={config.tituloProforma}
                  onChange={(e) => updateField('tituloProforma', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.mostrarRegimen}
                  onChange={(e) => updateField('mostrarRegimen', e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                <span>Mostrar régimen</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.mostrarCodigoBarras}
                  onChange={(e) => updateField('mostrarCodigoBarras', e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                <span>Código de barras</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.mostrarSiroClub}
                  onChange={(e) => updateField('mostrarSiroClub', e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                <span>Bloque SIRO CLUB</span>
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.mostrarLeyendaLegal}
                  onChange={(e) => updateField('mostrarLeyendaLegal', e.target.checked)}
                  className="rounded border-slate-300 text-slate-900"
                />
                <span>Leyenda legal</span>
              </label>
            </div>

            <div className="grid grid-cols-1 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mensaje de agradecimiento
                </label>
                <input
                  type="text"
                  value={config.mensajeGracias}
                  onChange={(e) => updateField('mensajeGracias', e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pie personalizado / Políticas de garantía o cambio
                </label>
                <textarea
                  rows={2}
                  value={config.piePersonalizado}
                  onChange={(e) => updateField('piePersonalizado', e.target.value)}
                  placeholder="Ej. Cambios únicamente dentro de los primeros 5 días con factura original."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 focus:outline-none focus:ring-1 focus:ring-slate-400"
                />
              </div>
            </div>
          </section>

          {/* Barra inferior para guardar cambios */}
          <div className="px-5 py-4 bg-slate-50/80 flex flex-wrap items-center justify-between gap-3 rounded-b-2xl">
            <span className={`text-xs font-medium ${isDirty ? 'text-amber-700' : 'text-slate-500'}`}>
              {isDirty ? 'Hay cambios pendientes por guardar.' : 'Formato sincronizado con facturas, PDF e impresiones.'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleReset}
                className="py-2 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <RotateCcw size={14} />
                <span>Restablecer</span>
              </button>
              <button
                type="button"
                onClick={handleSave}
                className="py-2.5 px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-2 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Save size={15} />
                <span>{isDirty ? 'Guardar cambios *' : 'Guardar cambios'}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Columna derecha: Vista previa en vivo del formato */}
        <div className="xl:col-span-5 xl:sticky xl:top-4 space-y-3">
          <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileEdit size={15} className="text-slate-700" />
                <span className="text-xs font-bold text-slate-900">Vista Previa del Formato</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => printTicketDocument(sampleInvoice, previewCompany, false)}
                  className="py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Printer size={13} />
                  <span>Imprimir</span>
                </button>
                <button
                  type="button"
                  onClick={() => downloadTicketPdf(sampleInvoice, previewCompany, false)}
                  className="py-1.5 px-2.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <FileDown size={13} />
                  <span>PDF</span>
                </button>
              </div>
            </div>

            <div className="p-4 bg-slate-100/80 flex justify-center">
              <div
                className={`bg-white text-slate-900 w-full max-w-[360px] rounded-xl overflow-hidden ${
                  config.templateStyle === 'ejecutivo'
                    ? 'border-2 border-slate-300'
                    : 'border border-slate-200'
                }`}
              >
                <div
                  className={config.templateStyle === 'minimalista' ? 'h-1 w-full' : 'h-1.5 w-full'}
                  style={{ backgroundColor: config.accentColor }}
                />

                <div className="px-5 py-4 space-y-3.5 text-[11px]">
                  <div className={config.headerAlign === 'left' ? 'text-left space-y-1' : 'text-center space-y-1'}>
                    {((config.mostrarLogoPrincipal && config.logoPrincipalUrl) ||
                      (config.mostrarLogoSecundario && config.logoSecundarioUrl)) && (
                      <div
                        className={`flex items-center gap-3 pb-1 ${
                          config.headerAlign === 'left' ? 'justify-start' : 'justify-center'
                        }`}
                      >
                        {config.mostrarLogoPrincipal && config.logoPrincipalUrl && (
                          <img
                            src={config.logoPrincipalUrl}
                            alt={config.nombreComercial}
                            referrerPolicy="no-referrer"
                            style={{ height: `${logoPx}px`, maxWidth: '240px' }}
                            className="w-auto object-contain"
                          />
                        )}
                        {config.mostrarLogoSecundario && config.logoSecundarioUrl && (
                          <img
                            src={config.logoSecundarioUrl}
                            alt={config.marcaSecundaria || 'Marca secundaria'}
                            referrerPolicy="no-referrer"
                            style={{ height: `${secLogoPx}px`, maxWidth: '180px' }}
                            className="w-auto object-contain"
                          />
                        )}
                      </div>
                    )}

                    <h4
                      className="font-extrabold text-[15px] tracking-tight uppercase"
                      style={{ color: config.accentColor }}
                    >
                      {config.nombreComercial || 'NOMBRE COMERCIAL'}
                    </h4>

                    {config.mostrarMarcaSecundaria && config.marcaSecundaria && (
                      <p className="text-[11px] font-bold text-slate-700 tracking-wide">
                        {config.marcaSecundaria}
                      </p>
                    )}
                    {config.eslogan && (
                      <p className="text-[10.5px] italic text-slate-500">{config.eslogan}</p>
                    )}

                    <div className="text-[10px] text-slate-500 space-y-0.5 leading-snug pt-0.5">
                      {config.mostrarRazonSocial &&
                        config.razonSocial &&
                        config.razonSocial !== config.nombreComercial && <p>{config.razonSocial}</p>}
                      {config.mostrarRuc && config.ruc && (
                        <p className="font-mono tabular-nums">RUC: {config.ruc}</p>
                      )}
                      {config.sucursal && <p>Sucursal: {config.sucursal}</p>}
                      {config.mostrarDireccion && config.direccion && <p>{config.direccion}</p>}
                      {(config.telefono || config.whatsapp) && (
                        <p>
                          {[config.telefono ? `Tel: ${config.telefono}` : '', config.whatsapp ? `WA: ${config.whatsapp}` : '']
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                      {((config.mostrarEmail && config.email) || (config.mostrarSitioWeb && config.sitioWeb)) && (
                        <p>
                          {[
                            config.mostrarEmail ? config.email : '',
                            config.mostrarSitioWeb ? config.sitioWeb : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                      {config.mostrarRedesSociales && config.redesSociales && (
                        <p>{config.redesSociales}</p>
                      )}
                      {config.mostrarRegimen && previewCompany.regimen && (
                        <p className="text-slate-400">{previewCompany.regimen}</p>
                      )}
                    </div>
                  </div>

                  {/* Folio */}
                  <div className="border-y border-dashed border-slate-300 py-2.5 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className="text-[10.5px] font-extrabold uppercase tracking-wider"
                        style={{ color: config.accentColor }}
                      >
                        {config.tituloFactura || 'FACTURA COMERCIAL'}
                      </span>
                      <span className="font-mono font-bold text-xs text-slate-900 tabular-nums">
                        {sampleInvoice.number}
                      </span>
                    </div>
                    <div className="flex justify-between text-[10.5px]">
                      <span className="text-slate-500">Fecha</span>
                      <span className="font-medium tabular-nums">
                        {formatTicketDateTime(sampleInvoice.date)}
                      </span>
                    </div>
                    <div className="flex justify-between text-[10.5px]">
                      <span className="text-slate-500">Cliente</span>
                      <span className="font-semibold text-slate-900">
                        {sampleInvoice.client?.name || 'Consumidor Final'}
                      </span>
                    </div>
                    <div className="flex justify-between text-[10.5px]">
                      <span className="text-slate-500">Condición</span>
                      <span className="font-semibold">{getInvoiceStatusLabel(sampleInvoice)}</span>
                    </div>
                  </div>

                  {/* Items */}
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-[44px_1fr_72px] gap-2 text-[9.5px] font-bold uppercase text-slate-500 border-b border-slate-200 pb-1">
                      <span>Cant.</span>
                      <span>Descripción</span>
                      <span className="text-right">Subtotal</span>
                    </div>
                    {sampleInvoice.items.slice(0, 3).map((item, i) => (
                      <div
                        key={i}
                        className="grid grid-cols-[44px_1fr_72px] gap-2 items-baseline py-1 border-b border-slate-100 text-[10.5px]"
                      >
                        <span className="font-mono tabular-nums font-semibold">
                          {Number(item.quantity).toFixed(2)}
                        </span>
                        <span className="text-slate-900 font-medium truncate">{item.name}</span>
                        <span className="font-mono tabular-nums font-bold text-right">
                          {formatTicketMoney(item.subtotal)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Total */}
                  <div className="space-y-1 pt-1">
                    <div className="flex justify-between text-slate-500 text-[10.5px]">
                      <span>Subtotal</span>
                      <span className="font-mono tabular-nums">{formatTicketMoney(sampleInvoice.subtotal)}</span>
                    </div>
                    <div className="flex justify-between text-slate-500 text-[10.5px]">
                      <span>Descuento</span>
                      <span className="font-mono tabular-nums">
                        {Number(sampleInvoice.discountTotal || 0) > 0
                          ? `-${formatTicketMoney(Number(sampleInvoice.discountTotal))}`
                          : formatTicketMoney(0)}
                      </span>
                    </div>
                    <div
                      className="flex justify-between items-baseline border-t-2 pt-2 mt-1"
                      style={{ borderColor: config.accentColor }}
                    >
                      <span className="text-xs font-extrabold uppercase" style={{ color: config.accentColor }}>
                        Total
                      </span>
                      <span
                        className="font-mono font-black text-sm tabular-nums"
                        style={{ color: config.accentColor }}
                      >
                        {formatTicketMoney(sampleInvoice.total)}
                      </span>
                    </div>
                  </div>

                  {/* Bloque SIRO CLUB en vista previa */}
                  {config.mostrarSiroClub && (
                    <div className="border border-dashed border-slate-300 rounded-lg bg-slate-50 px-3 py-2 text-center space-y-0.5">
                      <div className="flex items-center justify-center gap-1 text-[9.5px] font-bold uppercase tracking-wider text-slate-600">
                        <Sparkles size={11} className="text-emerald-600" />
                        <span>Código SIRO CLUB de tu compra</span>
                      </div>
                      {sampleInvoice.siroClubIssuedCode ? (
                        <>
                          <p
                            className="font-mono text-sm font-black tracking-widest tabular-nums"
                            style={{ color: config.accentColor }}
                          >
                            {sampleInvoice.siroClubIssuedCode}
                          </p>
                          <p className="text-[9px] text-slate-500">
                            Úsalo en la ruleta o en tu próxima compra
                          </p>
                        </>
                      ) : (
                        <p className="text-[9.5px] text-slate-500">
                          Aquí se mostrará un código real disponible generado en SIRO CLUB.
                        </p>
                      )}
                    </div>
                  )}

                  {/* Pie */}
                  <div className="border-t border-dashed border-slate-300 pt-3 text-center space-y-1.5">
                    {config.mostrarCodigoBarras && <PreviewBarcode code={sampleInvoice.number} />}
                    <p className="font-bold text-[11px] text-slate-800">
                      {config.mensajeGracias || '¡Gracias por su preferencia!'}
                    </p>
                    {config.mostrarLeyendaLegal && esCuotaFija && (
                      <p className="text-[9px] text-slate-500">{CUOTA_FIJA_LEYENDA_LEGAL}</p>
                    )}
                    {config.piePersonalizado && (
                      <p className="text-[9.5px] text-slate-500 leading-snug">{config.piePersonalizado}</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
