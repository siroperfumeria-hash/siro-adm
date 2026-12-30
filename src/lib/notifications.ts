import type { Invoice, Purchase, Product, PurchaseOrder } from '../types';
import type { TabType } from '../components/TopCorporateBar';
import { accountingEngine } from '../services/accountingEngine';
import { hoyLocal } from '../utils/dateUtils';
import { formatMoney, formatQty } from '../utils/formatters';
import { isCreditPurchase } from '../utils/supplierCreditValidation';

export type NotificationCategory = 'pedidos' | 'facturas' | 'stock' | 'sistema';
export type NotificationSeverity = 'critical' | 'warning' | 'info';
export type NotificationKind =
  | 'solicitud_compra_web'
  | 'venta_vencida'
  | 'venta_por_vencer'
  | 'compra_vencida'
  | 'compra_por_vencer'
  | 'proforma_vencimiento'
  | 'stock_agotado'
  | 'stock_minimo'
  | 'contabilidad_pendiente'
  | 'orden_compra_entrega'
  | 'periodo_cerrado';

export interface SystemNotification {
  id: string;
  category: NotificationCategory;
  kind: NotificationKind;
  severity: NotificationSeverity;
  title: string;
  subtitle: string;
  detail: string;
  metric?: string;
  targetTab: TabType;
  targetLabel: string;
  sortWeight: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

function parseYmdToUtcMs(dateStr?: string): number | null {
  if (!dateStr) return null;
  const match = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    return Date.UTC(year, month, day);
  }
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

function formatDueText(diffDays: number): string {
  if (diffDays < 0) {
    const abs = Math.abs(diffDays);
    return `Vencida hace ${abs} ${abs === 1 ? 'día' : 'días'}`;
  }
  if (diffDays === 0) {
    return 'Vence hoy';
  }
  return `Vence en ${diffDays} ${diffDays === 1 ? 'día' : 'días'}`;
}

export interface WebOrderNotificationInput {
  id: string;
  orderNumber: string;
  channel: 'whatsapp' | 'web';
  status: 'pendiente' | 'confirmado' | 'cancelado';
  customerName: string;
  customerPhone?: string;
  items?: Array<{ name?: string; quantity?: number }>;
  total: number;
  createdAt: string;
  promoCode?: string;
  maskedCode?: string;
}

export interface BuildNotificationsInput {
  invoices: Invoice[];
  purchases: Purchase[];
  products: Product[];
  purchaseOrders?: PurchaseOrder[];
  webOrders?: WebOrderNotificationInput[];
  allowedTabs?: Set<TabType>;
  todayYmd?: string;
}

export function buildSystemNotifications({
  invoices,
  purchases,
  products,
  purchaseOrders = [],
  webOrders = [],
  allowedTabs,
  todayYmd = hoyLocal(),
}: BuildNotificationsInput): SystemNotification[] {
  const notifications: SystemNotification[] = [];
  const canAccess = (tab: TabType): boolean => !allowedTabs || allowedTabs.has(tab);
  const todayMs = parseYmdToUtcMs(todayYmd) ?? Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), new Date().getUTCDate());

  // 0. Solicitudes de compra / intentos de venta por WhatsApp y Web pendientes
  const canSeeWebOrders = canAccess('inventario') || canAccess('ventas') || canAccess('dashboard');
  if (canSeeWebOrders && Array.isArray(webOrders) && webOrders.length > 0) {
    const pendingOrders = webOrders
      .filter((o) => o && o.status === 'pendiente')
      .slice()
      .sort((a, b) => Date.parse(b.createdAt || '') - Date.parse(a.createdAt || ''));

    pendingOrders.forEach((order, idx) => {
      const itemsList = Array.isArray(order.items) ? order.items : [];
      const firstSummary = itemsList
        .slice(0, 2)
        .map((it) => `${Number(it.quantity || 1)}× ${it.name || 'Perfume'}`)
        .join(', ');
      const extraCount = itemsList.length > 2 ? ` +${itemsList.length - 2}` : '';
      const createdDate = new Date(order.createdAt);
      const timeLabel = !Number.isNaN(createdDate.getTime())
        ? createdDate.toLocaleString([], {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
          })
        : '';
      const channelLabel = order.channel === 'whatsapp' ? 'WhatsApp' : 'Web';
      const couponNote = order.promoCode ? ` · Cupón ${order.maskedCode || order.promoCode}` : '';

      notifications.push({
        id: `web_order:${order.id}`,
        category: 'pedidos',
        kind: 'solicitud_compra_web',
        severity: 'warning',
        title: `Solicitud de compra ${channelLabel} · ${order.orderNumber}`,
        subtitle: `${order.customerName || 'Cliente'}${order.customerPhone ? ` (${order.customerPhone})` : ''}${firstSummary ? ` · ${firstSummary}${extraCount}` : ''}`,
        detail: `Intento de venta pendiente de confirmar${couponNote}${timeLabel ? ` · ${timeLabel}` : ''}`,
        metric: `$${formatMoney(Number(order.total || 0))}`,
        targetTab: 'inventario',
        targetLabel: 'Ver pedidos',
        sortWeight: -50 + idx,
      });
    });
  }

  // 1. Vencimientos de Facturas de Venta (Cuentas por Cobrar)
  const canSeeCxC = canAccess('cuentas_por_cobrar') || canAccess('cobrar') || canAccess('ventas');
  if (canSeeCxC) {
    const cxcTarget: TabType = canAccess('cuentas_por_cobrar')
      ? 'cuentas_por_cobrar'
      : canAccess('cobrar')
        ? 'cobrar'
        : 'ventas';

    for (const inv of invoices) {
      if (inv.status === 'reembolsada' || inv.status === 'temporal') continue;
      if (inv.documentType === 'proforma') continue;

      const isCredit =
        inv.paymentTerm === 'Crédito' ||
        inv.paymentStatus === 'pendiente' ||
        inv.paymentStatus === 'pendiente_y_envio';
      if (!isCredit) continue;

      const paid = (inv.amountPaid || 0) + (inv.payments?.reduce((sum, p) => sum + (p.amount || 0), 0) || 0);
      const balance = (inv.total || 0) - paid;
      if (balance <= 0.05) continue;

      const createdMs = parseYmdToUtcMs(inv.date);
      const explicitExpMs = parseYmdToUtcMs(inv.expirationDate);
      const fallbackDays = inv.creditDays || 30;
      const expMs = explicitExpMs ?? (createdMs !== null ? createdMs + fallbackDays * MS_PER_DAY : null);
      if (expMs === null) continue;

      const diffDays = Math.round((expMs - todayMs) / MS_PER_DAY);
      if (diffDays > 7) continue;

      const isOverdue = diffDays < 0;
      const isDueToday = diffDays === 0;
      const severity: NotificationSeverity = isOverdue || isDueToday ? 'critical' : 'warning';
      const dueLabel = formatDueText(diffDays);
      const expYmd = new Date(expMs).toISOString().slice(0, 10);

      notifications.push({
        id: `cxc:${inv.id}:${balance.toFixed(2)}:${isOverdue ? 'vencida' : isDueToday ? 'hoy' : 'proxima'}`,
        category: 'facturas',
        kind: isOverdue || isDueToday ? 'venta_vencida' : 'venta_por_vencer',
        severity,
        title: `Factura de Venta ${inv.number}`,
        subtitle: inv.client?.name || 'Cliente de crédito',
        detail: `${dueLabel} (${expYmd})`,
        metric: `C$ ${formatMoney(balance)}`,
        targetTab: cxcTarget,
        targetLabel: cxcTarget === 'ventas' ? 'Ventas' : 'CxC',
        sortWeight: (severity === 'critical' ? 0 : 100) + Math.min(Math.max(diffDays, -90), 30),
      });
    }
  }

  // 2. Vencimientos de Facturas de Compra (Cuentas por Pagar)
  const canSeeCxP = canAccess('cuentas_por_pagar') || canAccess('pagar') || canAccess('compras');
  if (canSeeCxP) {
    const cxpTarget: TabType = canAccess('cuentas_por_pagar')
      ? 'cuentas_por_pagar'
      : canAccess('pagar')
        ? 'pagar'
        : 'compras';

    for (const purchase of purchases) {
      if (purchase.status === 'anulada') continue;
      const isCredit = isCreditPurchase(purchase);
      if (!isCredit) continue;

      const paid =
        purchase.payments?.reduce((sum, pay) => {
          if (pay.type === 'nota_debito' || pay.paymentMethod === 'Nota de Débito') return sum - (pay.amount || 0);
          return sum + (pay.amount || 0);
        }, 0) || 0;
      const balance = (purchase.total || 0) - paid;
      if (balance <= 0.05) continue;

      const createdMs = parseYmdToUtcMs(purchase.date);
      const explicitExpMs = parseYmdToUtcMs(purchase.expirationDate);
      const fallbackDays = purchase.creditDays || purchase.supplier?.diasCredito || 30;
      const expMs = explicitExpMs ?? (createdMs !== null ? createdMs + fallbackDays * MS_PER_DAY : null);
      if (expMs === null) continue;

      const diffDays = Math.round((expMs - todayMs) / MS_PER_DAY);
      if (diffDays > 7) continue;

      const isOverdue = diffDays < 0;
      const isDueToday = diffDays === 0;
      const severity: NotificationSeverity = isOverdue || isDueToday ? 'critical' : 'warning';
      const dueLabel = formatDueText(diffDays);
      const expYmd = new Date(expMs).toISOString().slice(0, 10);

      notifications.push({
        id: `cxp:${purchase.id}:${balance.toFixed(2)}:${isOverdue ? 'vencida' : isDueToday ? 'hoy' : 'proxima'}`,
        category: 'facturas',
        kind: isOverdue || isDueToday ? 'compra_vencida' : 'compra_por_vencer',
        severity,
        title: `Factura de Compra ${purchase.number}`,
        subtitle: purchase.supplier?.name || 'Proveedor',
        detail: `${dueLabel} (${expYmd})`,
        metric: `C$ ${formatMoney(balance)}`,
        targetTab: cxpTarget,
        targetLabel: cxpTarget === 'compras' ? 'Compras' : 'CxP',
        sortWeight: (severity === 'critical' ? 0 : 100) + Math.min(Math.max(diffDays, -90), 30),
      });
    }
  }

  // 3. Proformas próximas a vencer (si existen con fecha de expiración)
  if (canAccess('ventas')) {
    for (const inv of invoices) {
      if (inv.documentType !== 'proforma' || inv.status === 'reembolsada') continue;
      const expMs = parseYmdToUtcMs(inv.expirationDate);
      if (expMs === null) continue;
      const diffDays = Math.round((expMs - todayMs) / MS_PER_DAY);
      if (diffDays > 3 || diffDays < -15) continue;

      notifications.push({
        id: `proforma:${inv.id}:${diffDays <= 0 ? 'vencida' : 'proxima'}`,
        category: 'facturas',
        kind: 'proforma_vencimiento',
        severity: diffDays <= 0 ? 'warning' : 'info',
        title: `Proforma ${inv.number}`,
        subtitle: inv.client?.name || 'Cliente',
        detail: `${formatDueText(diffDays)} (${inv.expirationDate?.slice(0, 10)})`,
        metric: `C$ ${formatMoney(inv.total)}`,
        targetTab: 'ventas',
        targetLabel: 'Ventas',
        sortWeight: 220 + diffDays,
      });
    }
  }

  // 4. Productos en Stock Mínimo o Agotados
  if (canAccess('inventario')) {
    for (const prod of products) {
      const stock = Number(prod.stock ?? 0);
      const minStock = Number(prod.minStock ?? 0);
      if (stock > minStock) continue;

      const isOutOfStock = stock <= 0;
      const severity: NotificationSeverity = isOutOfStock ? 'critical' : 'warning';
      const unit = prod.unit || 'und';

      notifications.push({
        id: `stock:${prod.id}:${isOutOfStock ? 'agotado' : 'minimo'}:${stock}`,
        category: 'stock',
        kind: isOutOfStock ? 'stock_agotado' : 'stock_minimo',
        severity,
        title: prod.name,
        subtitle: `${prod.code || 'S/C'}${prod.bodega ? ` · ${prod.bodega}` : ''}`,
        detail: isOutOfStock
          ? `Sin existencias (mínimo ${formatQty(minStock)} ${unit})`
          : `Stock bajo o igual al mínimo (${formatQty(minStock)} ${unit})`,
        metric: `${formatQty(stock)} / ${formatQty(minStock)} ${unit}`,
        targetTab: 'inventario',
        targetLabel: 'Inventario',
        sortWeight: (isOutOfStock ? 10 : 140) + stock,
      });
    }
  }

  // 5. Documentos con Contabilización Pendiente o con Error
  const canSeeContabilidad = canAccess('contabilidad');
  if (canSeeContabilidad || canAccess('ventas')) {
    const pendingInvoices = invoices.filter(
      inv =>
        inv.status !== 'reembolsada' &&
        inv.documentType !== 'proforma' &&
        (inv.accountingStatus === 'ERROR_CONTABILIZACION' || inv.accountingStatus === 'PENDIENTE_CONTABILIZAR')
    );

    if (pendingInvoices.length > 0) {
      const hasErrors = pendingInvoices.some(i => i.accountingStatus === 'ERROR_CONTABILIZACION');
      notifications.push({
        id: `acc:invoices:${pendingInvoices.length}:${hasErrors ? 'err' : 'pend'}`,
        category: 'sistema',
        kind: 'contabilidad_pendiente',
        severity: hasErrors ? 'critical' : 'warning',
        title: `${pendingInvoices.length} factura(s) de venta sin asentar`,
        subtitle: hasErrors ? 'Requiere revisión contable por error al asentar' : 'Pendiente de contabilizar en Libro Diario',
        detail: pendingInvoices.slice(0, 3).map(i => i.number).join(', '),
        metric: `${pendingInvoices.length} doc.`,
        targetTab: canSeeContabilidad ? 'contabilidad' : 'ventas',
        targetLabel: canSeeContabilidad ? 'Contabilidad' : 'Ventas',
        sortWeight: hasErrors ? 20 : 160,
      });
    }
  }

  if (canSeeContabilidad || canAccess('compras')) {
    const pendingPurchases = purchases.filter(
      p =>
        p.status !== 'anulada' &&
        (p.accountingStatus === 'ERROR_CONTABILIZACION' || p.accountingStatus === 'PENDIENTE_CONTABILIZAR')
    );

    if (pendingPurchases.length > 0) {
      const hasErrors = pendingPurchases.some(p => p.accountingStatus === 'ERROR_CONTABILIZACION');
      notifications.push({
        id: `acc:purchases:${pendingPurchases.length}:${hasErrors ? 'err' : 'pend'}`,
        category: 'sistema',
        kind: 'contabilidad_pendiente',
        severity: hasErrors ? 'critical' : 'warning',
        title: `${pendingPurchases.length} compra(s) sin asentar`,
        subtitle: hasErrors ? 'Requiere revisión contable por error al asentar' : 'Pendiente de contabilizar en Libro Diario',
        detail: pendingPurchases.slice(0, 3).map(p => p.number).join(', '),
        metric: `${pendingPurchases.length} doc.`,
        targetTab: canSeeContabilidad ? 'contabilidad' : 'compras',
        targetLabel: canSeeContabilidad ? 'Contabilidad' : 'Compras',
        sortWeight: hasErrors ? 25 : 165,
      });
    }
  }

  // 6. Órdenes de Compra pendientes de recepción próximas o retrasadas
  if (canAccess('compras')) {
    for (const po of purchaseOrders) {
      if (po.status !== 'solicitada' && po.status !== 'aprobada') continue;
      const expMs = parseYmdToUtcMs(po.expectedDeliveryDate);
      if (expMs === null) continue;
      const diffDays = Math.round((expMs - todayMs) / MS_PER_DAY);
      if (diffDays > 2) continue;

      notifications.push({
        id: `po:${po.id}:${diffDays < 0 ? 'atrasada' : 'entrega'}`,
        category: 'sistema',
        kind: 'orden_compra_entrega',
        severity: diffDays < 0 ? 'warning' : 'info',
        title: `Orden de Compra ${po.orderNumber}`,
        subtitle: po.supplier?.name || 'Proveedor',
        detail: diffDays < 0
          ? `Entrega retrasada ${Math.abs(diffDays)} día(s) (${po.expectedDeliveryDate?.slice(0, 10)})`
          : diffDays === 0
            ? 'Entrega programada para hoy'
            : `Entrega en ${diffDays} día(s)`,
        metric: `C$ ${formatMoney(po.total)}`,
        targetTab: 'compras',
        targetLabel: 'Compras',
        sortWeight: 180 + diffDays,
      });
    }
  }

  // 7. Alerta de Período Contable Cerrado en el mes en curso
  if (canSeeContabilidad) {
    try {
      const currentPeriodCode = todayYmd.slice(0, 7);
      const periodos = accountingEngine.getPeriodos();
      const currentPeriod = periodos.find(p => p.periodo === currentPeriodCode);
      if (currentPeriod && currentPeriod.estado === 'CERRADO') {
        notifications.push({
          id: `period:closed:${currentPeriodCode}`,
          category: 'sistema',
          kind: 'periodo_cerrado',
          severity: 'warning',
          title: `Período contable ${currentPeriodCode} cerrado`,
          subtitle: 'Las operaciones del mes requieren reapertura o fecha en período abierto',
          detail: 'Verificar cierre mensual en Contabilidad',
          targetTab: 'contabilidad',
          targetLabel: 'Contabilidad',
          sortWeight: 190,
        });
      }
    } catch {
      // Ignore if accounting store is unavailable
    }
  }

  return notifications.sort((a, b) => a.sortWeight - b.sortWeight);
}
