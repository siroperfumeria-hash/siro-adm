import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  Copy,
  Play,
  Radio,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Ticket,
  XCircle,
} from 'lucide-react';
import { siroApiFetch } from '../lib/siroApi';
import { useSiroRealtime } from '../hooks/useSiroRealtime';

const CATALOG_ENDPOINTS = [
  { method: 'GET', path: '/api/catalog/v1/products', desc: 'Productos publicados y existencias en vivo (omite costos).' },
  { method: 'GET', path: '/api/catalog/v1/collections', desc: 'Colecciones activas ordenadas con sus productos.' },
  { method: 'GET', path: '/api/catalog/v1/categories', desc: 'Categorías comerciales activas.' },
  { method: 'GET', path: '/api/catalog/v1/attributes', desc: 'Definición de atributos dinámicos del catálogo.' },
  { method: 'POST', path: '/api/catalog/v1/club/validate', desc: 'Validar estado, premio y vigencia de código o cupón SIRO CLUB.' },
  { method: 'POST', path: '/api/catalog/v1/club/spin', desc: 'Ejecutar giro atómico de ruleta en servidor.' },
  { method: 'POST', path: '/api/catalog/v1/club/redeem', desc: 'Canjear premio de código SIRO CLUB.' },
  { method: 'POST', path: '/api/catalog/v1/orders/preview', desc: 'Cotizar pedido web aplicando stock y cupón/código SIRO CLUB.' },
  { method: 'POST', path: '/api/catalog/v1/orders', desc: 'Registrar pedido web/WhatsApp como pendiente (NO descuenta stock ni cupón hasta confirmar).' },
];

interface ViewSyncItem {
  view: string;
  label: string;
  viewExists: boolean;
  baseCount: number;
  viewCount: number | null;
  inSync: boolean;
  error?: string;
}

interface SyncRefreshReport {
  ok: boolean;
  mode: 'postgres' | 'local';
  allInSync: boolean;
  postgrestReloaded: boolean;
  reconciledProducts: number;
  views: ViewSyncItem[];
  warnings: string[];
  checkedAt: string;
}

interface ClubValidateResult {
  valid: boolean;
  reason?: string;
  error?: string;
  status?: string;
  code?: {
    code: string;
    status: string;
    prizeName?: string;
    prizeType?: string;
    discountPercent?: number;
    expiresAt?: string;
  } | null;
}

interface WebOrderItem {
  productId: string;
  code: string;
  name: string;
  brand?: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

interface WebOrder {
  id: string;
  orderNumber: string;
  channel: 'whatsapp' | 'web';
  status: 'pendiente' | 'confirmado' | 'cancelado';
  customerName: string;
  customerPhone?: string;
  customerNotes?: string;
  items: WebOrderItem[];
  subtotal: number;
  shipping: number;
  promoCode?: string;
  maskedCode?: string;
  prizeName?: string;
  discountPercent: number;
  discountAmount: number;
  total: number;
  createdAt: string;
  updatedAt: string;
}

interface SiroCatalogApiViewProps {
  embedded?: boolean;
}

export default function SiroCatalogApiView({ embedded = false }: SiroCatalogApiViewProps) {
  const { status: wsStatus, lastEvent } = useSiroRealtime('*');
  const [selectedPath, setSelectedPath] = useState('/api/catalog/v1/products');
  const [selectedMethod, setSelectedMethod] = useState<'GET' | 'POST'>('GET');
  const [apiKey, setApiKey] = useState('');
  const [clubCodeInput, setClubCodeInput] = useState('');
  const [quickCoupon, setQuickCoupon] = useState('');
  const [validatingCoupon, setValidatingCoupon] = useState(false);
  const [couponResult, setCouponResult] = useState<ClubValidateResult | null>(null);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [responseJson, setResponseJson] = useState<string>('');
  const [testing, setTesting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncReport, setSyncReport] = useState<SyncRefreshReport | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [orders, setOrders] = useState<WebOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [orderFilter, setOrderFilter] = useState<'pendiente' | 'confirmado' | 'cancelado' | 'todos'>('pendiente');
  const [orderActionId, setOrderActionId] = useState<string | null>(null);
  const [confirmingOrderId, setConfirmingOrderId] = useState<string | null>(null);
  const [orderBanner, setOrderBanner] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  const loadOrders = useCallback(async () => {
    setOrdersLoading(true);
    try {
      const res = await siroApiFetch<{ orders: WebOrder[] }>('/api/siro/web-orders?limit=150');
      setOrders(Array.isArray(res?.orders) ? res.orders : []);
    } catch (e: any) {
      setOrderBanner({ type: 'error', text: e?.message || 'No se pudieron cargar los pedidos web/WhatsApp.' });
    } finally {
      setOrdersLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    if (!lastEvent) return;
    if (
      lastEvent.domain === 'siro_club' &&
      (lastEvent.action === 'web_order_created' ||
        lastEvent.action === 'web_order_confirmed' ||
        lastEvent.action === 'web_order_cancelled')
    ) {
      void loadOrders();
    }
  }, [lastEvent, loadOrders]);

  const handleConfirmOrder = async (order: WebOrder) => {
    setOrderActionId(order.id);
    setOrderBanner(null);
    try {
      await siroApiFetch(`/api/siro/web-orders/${encodeURIComponent(order.id)}/confirm`, {
        method: 'POST',
      });
      setConfirmingOrderId(null);
      setOrderBanner({
        type: 'ok',
        text: `Venta ${order.orderNumber} confirmada: el stock se descontó correctamente${order.promoCode ? ' y el cupón quedó canjeado' : ''}.`,
      });
      await loadOrders();
    } catch (e: any) {
      setOrderBanner({
        type: 'error',
        text: e?.message || 'No se pudo confirmar la venta.',
      });
    } finally {
      setOrderActionId(null);
    }
  };

  const handleCancelOrder = async (order: WebOrder) => {
    setOrderActionId(order.id);
    setOrderBanner(null);
    try {
      await siroApiFetch(`/api/siro/web-orders/${encodeURIComponent(order.id)}/cancel`, {
        method: 'POST',
      });
      setConfirmingOrderId(null);
      setOrderBanner({
        type: 'ok',
        text: `Pedido ${order.orderNumber} cancelado sin descontar stock ni cupón.`,
      });
      await loadOrders();
    } catch (e: any) {
      setOrderBanner({
        type: 'error',
        text: e?.message || 'No se pudo cancelar el pedido.',
      });
    } finally {
      setOrderActionId(null);
    }
  };

  const pendingOrdersCount = orders.filter((o) => o.status === 'pendiente').length;
  const visibleOrders =
    orderFilter === 'todos' ? orders : orders.filter((o) => o.status === orderFilter);

  const handleSyncRefresh = async () => {
    setSyncing(true);
    setSyncError(null);
    try {
      const report = await siroApiFetch<SyncRefreshReport>('/api/siro/catalog/sync-refresh', {
        method: 'POST',
      });
      setSyncReport(report);
    } catch (e: any) {
      setSyncError(e?.message || 'No se pudo limpiar la caché ni verificar las vistas.');
    } finally {
      setSyncing(false);
    }
  };

  const handleValidateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = quickCoupon.trim().toUpperCase();
    if (!cleaned) {
      setCouponError('Ingresa un código o cupón SIRO CLUB para validar.');
      setCouponResult(null);
      return;
    }
    setValidatingCoupon(true);
    setCouponError(null);
    setCouponResult(null);
    try {
      const headers: Record<string, string> = {};
      if (apiKey.trim()) headers['X-API-Key'] = apiKey.trim();
      const res = await siroApiFetch<ClubValidateResult>('/api/catalog/v1/club/validate', {
        method: 'POST',
        headers,
        body: JSON.stringify({ code: cleaned }),
      });
      setCouponResult(res);
    } catch (err: any) {
      setCouponError(err?.message || 'No se pudo validar el código.');
    } finally {
      setValidatingCoupon(false);
    }
  };

  const handleRunTest = async () => {
    setTesting(true);
    try {
      const headers: Record<string, string> = {};
      if (apiKey.trim()) headers['X-API-Key'] = apiKey.trim();

      const body =
        selectedMethod === 'POST'
          ? JSON.stringify({
              code: clubCodeInput.trim() || 'SIRO-TEST-0000',
              saleSubtotal: 100,
              orderRef: 'TEST-WEB',
            })
          : undefined;

      const targetUrl =
        selectedMethod === 'GET'
          ? `${selectedPath}${selectedPath.includes('?') ? '&' : '?'}_t=${Date.now()}`
          : selectedPath;

      const res = await siroApiFetch(targetUrl, {
        method: selectedMethod,
        headers,
        body,
      });
      setResponseJson(JSON.stringify(res, null, 2));
    } catch (e: any) {
      setResponseJson(JSON.stringify({ error: e?.message || 'Error consultando endpoint' }, null, 2));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className={embedded ? 'space-y-4' : 'space-y-6'}>
      <div className={`bg-white border border-slate-200 ${embedded ? 'rounded-xl p-4' : 'rounded-2xl p-5'} flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4`}>
        <div>
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span>API REST v1</span>
            <span aria-hidden="true">·</span>
            <span>WebSockets /ws</span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5">
              <Radio size={12} className={wsStatus === 'connected' ? 'text-emerald-600' : 'text-amber-600'} />
              <span>WS: {wsStatus}</span>
            </span>
          </div>
          {embedded ? (
            <h2 className="text-base font-bold text-slate-950 tracking-tight mt-0.5">
              Conexión con Página Web, Vistas Públicas y Validación de Cupones
            </h2>
          ) : (
            <h1 className="text-xl font-bold text-slate-950 tracking-tight mt-0.5">
              Integración Catálogo Digital SIRO
            </h1>
          )}
          <p className="text-xs text-slate-500 mt-0.5">
            Todo producto creado en Inventario se expone aquí sin caché CDN/navegador, junto con la validación oficial de códigos y cupones SIRO CLUB.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSyncRefresh()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
          >
            <RefreshCw size={13} className={syncing ? 'animate-spin' : ''} />
            <span>{syncing ? 'Limpiando caché...' : 'Limpiar caché y sincronizar vistas'}</span>
          </button>

          <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2">
            <ShieldCheck size={15} className="text-emerald-600 shrink-0" />
            <span>Opcional: define <code className="font-mono font-semibold">SIRO_CATALOG_API_KEY</code> en el servidor</span>
          </div>
        </div>
      </div>

      {/* Pedidos WhatsApp / Web — confirmación manual antes de descontar stock */}
      <div className={`bg-white border border-slate-200 ${embedded ? 'rounded-xl p-4' : 'rounded-2xl p-5'} space-y-3`}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <ShoppingBag size={18} className="text-amber-600 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-bold text-slate-950 flex items-center gap-2">
                <span>Pedidos WhatsApp / Web</span>
                {pendingOrdersCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 text-[11px] font-bold">
                    {pendingOrdersCount} pendiente{pendingOrdersCount === 1 ? '' : 's'}
                  </span>
                )}
              </h3>
              <p className="text-xs text-slate-500">
                Los pedidos enviados desde la web llegan aquí como <strong>pendientes</strong> sin bajar el stock ni gastar el cupón. Solo se descuenta cuando confirmas la venta.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={ordersLoading}
            onClick={() => void loadOrders()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50 self-start sm:self-auto"
          >
            <RefreshCw size={12} className={ordersLoading ? 'animate-spin' : ''} />
            <span>Actualizar</span>
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {([
            { id: 'pendiente', label: `Pendientes (${orders.filter((o) => o.status === 'pendiente').length})` },
            { id: 'confirmado', label: `Confirmados (${orders.filter((o) => o.status === 'confirmado').length})` },
            { id: 'cancelado', label: `Cancelados (${orders.filter((o) => o.status === 'cancelado').length})` },
            { id: 'todos', label: `Todos (${orders.length})` },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setOrderFilter(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition ${
                orderFilter === tab.id
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {orderBanner && (
          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs flex items-center gap-2 ${
              orderBanner.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {orderBanner.type === 'ok' ? (
              <CheckCircle2 size={14} className="shrink-0" />
            ) : (
              <AlertTriangle size={14} className="shrink-0" />
            )}
            <span>{orderBanner.text}</span>
          </div>
        )}

        {ordersLoading && orders.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
            Cargando pedidos web y de WhatsApp...
          </div>
        ) : visibleOrders.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
            No hay pedidos en la categoría seleccionada.
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleOrders.map((order) => {
              const busy = orderActionId === order.id;
              const askConfirm = confirmingOrderId === order.id;
              return (
                <div
                  key={order.id}
                  className="border border-slate-200 rounded-xl p-3.5 bg-slate-50/40 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-950">{order.orderNumber}</span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-700 text-[10px] font-bold uppercase">
                          {order.channel === 'whatsapp' ? 'WhatsApp' : 'Web'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                            order.status === 'confirmado'
                              ? 'bg-emerald-100 text-emerald-800'
                              : order.status === 'cancelado'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {order.status}
                        </span>
                      </div>
                      <div className="text-xs text-slate-700">
                        <span className="font-semibold">{order.customerName}</span>
                        {order.customerPhone ? ` · ${order.customerPhone}` : ''}
                        {' · '}
                        <span className="text-slate-500">{new Date(order.createdAt).toLocaleString()}</span>
                      </div>
                      {order.customerNotes && (
                        <div className="text-[11px] text-slate-500">Nota: {order.customerNotes}</div>
                      )}
                    </div>

                    <div className="text-left sm:text-right shrink-0">
                      <div className="text-sm font-bold font-mono text-slate-950">
                        ${Number(order.total || 0).toFixed(2)}
                      </div>
                      {order.promoCode && (
                        <div className="text-[11px] font-mono text-emerald-700">
                          Cupón: {order.maskedCode || order.promoCode}
                          {order.discountAmount > 0 ? ` (-$${Number(order.discountAmount).toFixed(2)})` : ''}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="border-t border-slate-200 pt-2 space-y-1">
                    {(order.items || []).map((it, idx) => (
                      <div key={`${it.productId}-${idx}`} className="flex items-center justify-between text-xs text-slate-700">
                        <span className="truncate pr-2">
                          <span className="font-mono font-semibold">{it.quantity}×</span> {it.name}
                          {it.code ? <span className="text-slate-400 font-mono text-[11px]"> ({it.code})</span> : null}
                        </span>
                        <span className="font-mono text-slate-600 shrink-0">
                          ${Number(it.lineTotal || it.unitPrice * it.quantity || 0).toFixed(2)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {order.status === 'pendiente' && (
                    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 pt-2.5">
                      {askConfirm ? (
                        <>
                          <span className="text-[11px] text-amber-800 font-medium mr-auto">
                            ¿Confirmar venta y descontar stock ahora?
                          </span>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmingOrderId(null)}
                            className="px-3 py-1.5 text-xs font-semibold border border-slate-200 rounded-lg text-slate-600 hover:bg-white cursor-pointer disabled:opacity-50"
                          >
                            Volver
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleConfirmOrder(order)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 size={13} />
                            <span>{busy ? 'Confirmando...' : 'Sí, descontar stock'}</span>
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleCancelOrder(order)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-rose-200 text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            <XCircle size={13} />
                            <span>{busy ? 'Cancelando...' : 'Cancelar pedido'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => setConfirmingOrderId(order.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg cursor-pointer disabled:opacity-50"
                          >
                            <CheckCircle2 size={13} />
                            <span>Confirmar venta</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Validador rápido de códigos / cupones SIRO CLUB conectado a la web */}
      <div className={`bg-white border border-slate-200 ${embedded ? 'rounded-xl p-4' : 'rounded-2xl p-5'} space-y-3`}>
        <div className="flex items-center gap-2">
          <Ticket size={16} className="text-emerald-600 shrink-0" />
          <div>
            <h3 className="text-sm font-bold text-slate-950">Validar código o cupón SIRO CLUB</h3>
            <p className="text-xs text-slate-500">
              Verifica en vivo si un código es válido, su premio o descuento y si puede aplicarse en un pedido web.
            </p>
          </div>
        </div>
        <form onSubmit={(e) => void handleValidateCoupon(e)} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={quickCoupon}
            onChange={(e) => setQuickCoupon(e.target.value.toUpperCase())}
            placeholder="Ej. SIRO-ABCD-1234"
            className="flex-1 h-9 px-3 border border-slate-200 rounded-xl text-xs font-mono"
          />
          <button
            type="submit"
            disabled={validatingCoupon}
            className="h-9 px-4 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            {validatingCoupon ? 'Validando...' : 'Validar código'}
          </button>
        </form>
        {couponError && (
          <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-3.5 py-2.5 text-xs">
            {couponError}
          </div>
        )}
        {couponResult && (
          <div
            className={`rounded-xl border px-3.5 py-3 text-xs space-y-1 ${
              couponResult.valid
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            <div className="font-bold">
              {couponResult.valid ? 'Código válido' : 'Código no válido / no disponible'}
              {couponResult.status ? ` · Estado: ${couponResult.status}` : ''}
            </div>
            {couponResult.reason && !couponResult.valid && <div>{couponResult.reason}</div>}
            {couponResult.code && (
              <div className="font-mono text-[11px] flex flex-wrap gap-x-4 gap-y-1 pt-0.5">
                <span>Código: {couponResult.code.code}</span>
                {couponResult.code.prizeName && <span>Premio: {couponResult.code.prizeName}</span>}
                {typeof couponResult.code.discountPercent === 'number' && couponResult.code.discountPercent > 0 && (
                  <span>Descuento: {couponResult.code.discountPercent}%</span>
                )}
                {couponResult.code.expiresAt && (
                  <span>Vence: {couponResult.code.expiresAt.slice(0, 10)}</span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {syncError && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl px-4 py-3 text-xs flex items-center gap-2">
          <AlertTriangle size={15} className="shrink-0" />
          <span>{syncError}</span>
        </div>
      )}

      {syncReport && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div className="flex items-center gap-2">
              {syncReport.allInSync ? (
                <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle size={18} className="text-amber-600 shrink-0" />
              )}
              <div>
                <h2 className="text-sm font-bold text-slate-950">
                  {syncReport.allInSync
                    ? 'Vistas públicas sincronizadas y caché limpiada'
                    : 'Se detectaron diferencias en las vistas públicas'}
                </h2>
                <p className="text-xs text-slate-500">
                  PostgREST: {syncReport.postgrestReloaded ? 'esquema recargado' : syncReport.mode === 'local' ? 'modo local' : 'no disponible'}
                  {' · '}Productos reconciliados: {syncReport.reconciledProducts}
                  {' · '}Verificado: {new Date(syncReport.checkedAt).toLocaleTimeString()}
                </p>
              </div>
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3 font-semibold">Vista pública</th>
                  <th className="py-2 px-3 font-semibold">Contenido</th>
                  <th className="py-2 px-3 font-semibold text-right">Base</th>
                  <th className="py-2 px-3 font-semibold text-right">Vista</th>
                  <th className="py-2 px-3 font-semibold">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {syncReport.views.map((v) => (
                  <tr key={v.view}>
                    <td className="py-2 px-3 font-mono text-slate-900">{v.view}</td>
                    <td className="py-2 px-3 text-slate-600">{v.label}</td>
                    <td className="py-2 px-3 text-right font-mono text-slate-700">{v.baseCount}</td>
                    <td className="py-2 px-3 text-right font-mono text-slate-700">
                      {v.viewCount === null ? '—' : v.viewCount}
                    </td>
                    <td className="py-2 px-3">
                      {v.inSync ? (
                        <span className="text-emerald-700 font-semibold">Sincronizada</span>
                      ) : !v.viewExists ? (
                        <span className="text-rose-700 font-semibold">Falta crear en Supabase</span>
                      ) : (
                        <span className="text-amber-700 font-semibold">Desfasada</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {syncReport.warnings.length > 0 && (
            <ul className="space-y-1 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3 list-disc list-inside">
              {syncReport.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Endpoint directory */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-bold text-slate-950">Endpoints Disponibles</h2>
          <div className="divide-y divide-slate-100">
            {CATALOG_ENDPOINTS.map((ep) => {
              const active = selectedPath === ep.path;
              return (
                <div key={ep.path} className="py-3 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-emerald-700">{ep.method}</span>
                      <code className="font-mono text-xs text-slate-950 truncate">{ep.path}</code>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5">{ep.desc}</p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => navigator.clipboard?.writeText(`${origin}${ep.path}`)}
                      className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
                      title="Copiar URL completa"
                    >
                      <Copy size={13} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPath(ep.path);
                        setSelectedMethod(ep.method as 'GET' | 'POST');
                      }}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-lg border cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      Probar
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {lastEvent && (
            <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] font-mono text-slate-600">
              Último evento WebSocket: {lastEvent.domain} · {lastEvent.action} ({lastEvent.ts?.slice(11, 19)})
            </div>
          )}
        </div>

        {/* Interactive Console */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-slate-950">Consola de Prueba en Vivo</h2>
            <button
              type="button"
              disabled={testing}
              onClick={() => void handleRunTest()}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold rounded-xl cursor-pointer disabled:opacity-50"
            >
              <Play size={13} />
              <span>{testing ? 'Consultando...' : `Ejecutar ${selectedMethod}`}</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">X-API-Key (si está configurada)</label>
              <input
                type="password"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder="Opcional en desarrollo"
                className="w-full h-9 px-3 border border-slate-200 rounded-xl font-mono"
              />
            </div>
            {selectedMethod === 'POST' && (
              <div>
                <label className="block font-medium text-slate-700 mb-1">Código SIRO CLUB</label>
                <input
                  type="text"
                  value={clubCodeInput}
                  onChange={(e) => setClubCodeInput(e.target.value.toUpperCase())}
                  placeholder="SIRO-XXXX-XXXX"
                  className="w-full h-9 px-3 border border-slate-200 rounded-xl font-mono"
                />
              </div>
            )}
          </div>

          <pre className="w-full h-80 p-3.5 bg-slate-950 text-slate-100 rounded-xl text-[11px] font-mono overflow-auto">
            {responseJson || '// Selecciona un endpoint y presiona "Ejecutar" para inspeccionar la respuesta JSON real.'}
          </pre>
        </div>
      </div>
    </div>
  );
}
