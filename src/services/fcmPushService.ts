import crypto from 'crypto';
import { adminMessaging, isFirebaseAdminConfigured } from '../lib/firebase-admin';
import { buildSystemNotifications, type SystemNotification } from '../lib/notifications';
import { sanitizePlainText } from '../utils/sanitizeExport';
import { hoyLocal } from '../utils/dateUtils';
import { getUserById, type SystemUserRecord } from './userService';
import type { Invoice, Purchase, Product, PurchaseOrder } from '../types';
import type { TabType } from '../components/TopCorporateBar';

export type PushAlertCategory = 'facturas' | 'stock';

export interface FcmTokenRecord {
  id: string;
  token: string;
  userId: string;
  username: string;
  role: string;
  deviceLabel: string;
  categories: PushAlertCategory[];
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  lastAlertAt?: string;
}

export interface PushAlertHistoryRecord {
  id: string;
  userId: string;
  alertId: string;
  category: string;
  kind: string;
  sentDate: string;
  sentAt: string;
  deliveryMode: 'fcm' | 'recorded';
}

export interface PushStoreAdapter {
  getCollection: (colName: string) => Promise<any[]>;
  setDoc: (colName: string, docId: string, data: any, merge?: boolean) => Promise<any>;
  deleteDoc: (colName: string, docId: string) => Promise<void>;
}

const FCM_TOKENS_COLLECTION = 'fcm_tokens';
const PUSH_HISTORY_COLLECTION = 'push_alert_history';
const PUSH_ELIGIBLE_KINDS = new Set<string>([
  'venta_vencida',
  'venta_por_vencer',
  'compra_vencida',
  'compra_por_vencer',
  'stock_agotado',
  'stock_minimo',
]);

const DEAD_TOKEN_ERROR_CODES = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
]);

export function hashFcmTokenId(token: string): string {
  const digest = crypto.createHash('sha256').update(token).digest('hex').slice(0, 24);
  return `fcm_${digest}`;
}

export function computeHistoryDocId(userId: string, alertId: string, dateYmd: string): string {
  const digest = crypto
    .createHash('sha256')
    .update(`${userId}|${alertId}|${dateYmd}`)
    .digest('hex')
    .slice(0, 28);
  return `pah_${digest}`;
}

function hasPrefixAccess(user: SystemUserRecord, prefix: string): boolean | null {
  const fnPerms = user.functionPermissions;
  if (!fnPerms || typeof fnPerms !== 'object') return null;
  const keys = Object.keys(fnPerms).filter((k) => k.startsWith(`${prefix}.`));
  if (keys.length === 0) return null;
  return keys.some((k) => Boolean(fnPerms[k]));
}

export function buildAllowedTabsForServerUser(user: SystemUserRecord): Set<TabType> {
  const tabs = new Set<TabType>();
  const isAdmin =
    user.username.toLowerCase() === 'admin' ||
    String(user.role || '').toUpperCase() === 'ADMINISTRADOR';

  const candidates: TabType[] = [
    'dashboard',
    'ventas',
    'compras',
    'cuentas_por_cobrar',
    'cuentas_por_pagar',
    'cobrar',
    'pagar',
    'inventario',
    'contabilidad',
  ];

  for (const tab of candidates) {
    if (isAdmin) {
      tabs.add(tab);
      continue;
    }
    const p = user.permissions || {};
    switch (tab) {
      case 'dashboard':
        if (hasPrefixAccess(user, 'dashboard') ?? true) tabs.add(tab);
        break;
      case 'ventas':
        if (hasPrefixAccess(user, 'ventas') ?? Boolean(p.ventas)) tabs.add(tab);
        break;
      case 'compras':
        if (hasPrefixAccess(user, 'compras') ?? Boolean(p.compras)) tabs.add(tab);
        break;
      case 'cuentas_por_cobrar':
      case 'cobrar':
        if (hasPrefixAccess(user, 'cuentas_por_cobrar') ?? Boolean(p.clientes || p.ventas)) tabs.add(tab);
        break;
      case 'cuentas_por_pagar':
      case 'pagar':
        if (hasPrefixAccess(user, 'cuentas_por_pagar') ?? Boolean(p.proveedores || p.compras)) tabs.add(tab);
        break;
      case 'inventario':
        if (hasPrefixAccess(user, 'inventario') ?? Boolean(p.inventario)) tabs.add(tab);
        break;
      case 'contabilidad':
        if (hasPrefixAccess(user, 'contabilidad') ?? Boolean(p.finanzas)) tabs.add(tab);
        break;
    }
  }
  return tabs;
}

export async function registerUserFcmToken(
  store: PushStoreAdapter,
  params: {
    userId: string;
    username: string;
    role: string;
    token: string;
    deviceLabel?: string;
    categories?: PushAlertCategory[];
  }
): Promise<FcmTokenRecord> {
  const now = new Date().toISOString();
  const id = hashFcmTokenId(params.token);
  const existingList = (await store.getCollection(FCM_TOKENS_COLLECTION)) as FcmTokenRecord[];
  const existing = existingList.find((item) => item?.id === id);

  const categories: PushAlertCategory[] =
    params.categories && params.categories.length > 0
      ? Array.from(new Set(params.categories))
      : existing?.categories && existing.categories.length > 0
        ? existing.categories
        : ['facturas', 'stock'];

  const record: FcmTokenRecord = {
    id,
    token: params.token,
    userId: params.userId,
    username: params.username,
    role: params.role,
    deviceLabel: sanitizePlainText(params.deviceLabel || existing?.deviceLabel || 'Navegador Web').slice(0, 100),
    categories,
    enabled: true,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
    ...(existing?.lastAlertAt ? { lastAlertAt: existing.lastAlertAt } : {}),
  };

  await store.setDoc(FCM_TOKENS_COLLECTION, id, record, true);
  return record;
}

export async function unregisterUserFcmToken(
  store: PushStoreAdapter,
  userId: string,
  token?: string
): Promise<{ removed: number }> {
  const list = (await store.getCollection(FCM_TOKENS_COLLECTION)) as FcmTokenRecord[];
  let removed = 0;

  if (token) {
    const targetId = hashFcmTokenId(token);
    const match = list.find((item) => item?.id === targetId && item?.userId === userId);
    if (match) {
      await store.deleteDoc(FCM_TOKENS_COLLECTION, match.id);
      removed = 1;
    }
    return { removed };
  }

  for (const item of list) {
    if (item?.userId === userId && item?.id) {
      await store.deleteDoc(FCM_TOKENS_COLLECTION, item.id);
      removed += 1;
    }
  }
  return { removed };
}

export async function updateUserPushPreferences(
  store: PushStoreAdapter,
  userId: string,
  categories: PushAlertCategory[],
  token?: string
): Promise<{ updated: number; categories: PushAlertCategory[] }> {
  const cleanCategories = Array.from(new Set(categories));
  const list = (await store.getCollection(FCM_TOKENS_COLLECTION)) as FcmTokenRecord[];
  const now = new Date().toISOString();
  let updated = 0;
  const targetId = token ? hashFcmTokenId(token) : null;

  for (const item of list) {
    if (!item || item.userId !== userId) continue;
    if (targetId && item.id !== targetId) continue;
    await store.setDoc(
      FCM_TOKENS_COLLECTION,
      item.id,
      { ...item, categories: cleanCategories, updatedAt: now },
      true
    );
    updated += 1;
  }

  return { updated, categories: cleanCategories };
}

export async function getUserPushStatus(
  store: PushStoreAdapter,
  userId: string,
  token?: string
): Promise<{
  fcmAdminReady: boolean;
  subscribedCount: number;
  currentDeviceSubscribed: boolean;
  categories: PushAlertCategory[];
  devices: Array<{ id: string; deviceLabel: string; updatedAt: string; categories: PushAlertCategory[] }>;
  alertsSummary: {
    total: number;
    facturas: number;
    stock: number;
    critical: number;
  };
}> {
  const [tokensRaw, ventas, compras, productos, ordenes] = await Promise.all([
    store.getCollection(FCM_TOKENS_COLLECTION),
    store.getCollection('ventas'),
    store.getCollection('compras'),
    store.getCollection('productos'),
    store.getCollection('ordenes_compra'),
  ]);

  const userTokens = (tokensRaw as FcmTokenRecord[]).filter(
    (t) => t && t.userId === userId && t.enabled !== false && typeof t.token === 'string'
  );
  const currentId = token ? hashFcmTokenId(token) : null;
  const currentDeviceSubscribed = currentId ? userTokens.some((t) => t.id === currentId) : false;
  const activeCategories =
    userTokens[0]?.categories && userTokens[0].categories.length > 0
      ? userTokens[0].categories
      : (['facturas', 'stock'] as PushAlertCategory[]);

  const userRecord = getUserById(userId);
  const allowedTabs = userRecord ? buildAllowedTabsForServerUser(userRecord) : undefined;
  const allAlerts = buildSystemNotifications({
    invoices: ventas as Invoice[],
    purchases: compras as Purchase[],
    products: productos as Product[],
    purchaseOrders: ordenes as PurchaseOrder[],
    allowedTabs,
  }).filter((n) => PUSH_ELIGIBLE_KINDS.has(n.kind));

  return {
    fcmAdminReady: Boolean(isFirebaseAdminConfigured && adminMessaging),
    subscribedCount: userTokens.length,
    currentDeviceSubscribed,
    categories: activeCategories,
    devices: userTokens.map((t) => ({
      id: t.id,
      deviceLabel: t.deviceLabel || 'Navegador Web',
      updatedAt: t.updatedAt,
      categories: t.categories || ['facturas', 'stock'],
    })),
    alertsSummary: {
      total: allAlerts.length,
      facturas: allAlerts.filter((a) => a.category === 'facturas').length,
      stock: allAlerts.filter((a) => a.category === 'stock').length,
      critical: allAlerts.filter((a) => a.severity === 'critical').length,
    },
  };
}

function buildFcmDataPayload(alert: SystemNotification): Record<string, string> {
  const prefix =
    alert.kind === 'venta_vencida' || alert.kind === 'compra_vencida'
      ? 'Factura Vencida'
      : alert.kind === 'venta_por_vencer' || alert.kind === 'compra_por_vencer'
        ? 'Vencimiento Próximo'
        : alert.kind === 'stock_agotado'
          ? 'Producto Agotado'
          : 'Inventario Bajo';

  const title = `Sigma ERP · ${prefix}`;
  const body = `${alert.title} (${alert.subtitle}) — ${alert.detail}${alert.metric ? ` · ${alert.metric}` : ''}`;

  return {
    title: title.slice(0, 120),
    body: body.slice(0, 240),
    alertId: String(alert.id),
    category: String(alert.category),
    kind: String(alert.kind),
    severity: String(alert.severity),
    targetTab: String(alert.targetTab),
    url: `/?tab=${encodeURIComponent(alert.targetTab)}`,
    tag: `sigma-${alert.category}-${alert.kind}`,
    icon: '/pwa-192x192.png',
  };
}

async function sendMulticastDataMessage(
  store: PushStoreAdapter,
  tokenRecords: FcmTokenRecord[],
  data: Record<string, string>
): Promise<{
  sent: number;
  failed: number;
  pruned: number;
  errorReason?: string;
}> {
  if (!adminMessaging) {
    return {
      sent: 0,
      failed: tokenRecords.length,
      pruned: 0,
      errorReason: 'Firebase Admin Messaging no inicializado en este entorno.',
    };
  }
  const uniqueTokens = Array.from(new Set(tokenRecords.map((r) => r.token).filter(Boolean)));
  if (uniqueTokens.length === 0) {
    return { sent: 0, failed: 0, pruned: 0 };
  }

  let totalSent = 0;
  let totalFailed = 0;
  let pruned = 0;
  let errorReason: string | undefined;

  for (let i = 0; i < uniqueTokens.length; i += 500) {
    const chunk = uniqueTokens.slice(i, i + 500);
    try {
      const response = await adminMessaging.sendEachForMulticast({
        tokens: chunk,
        data,
        webpush: {
          headers: {
            Urgency: data.severity === 'critical' ? 'high' : 'normal',
            TTL: '86400',
          },
          fcmOptions: {
            link: data.url || '/',
          },
        },
      });

      totalSent += response.successCount;
      totalFailed += response.failureCount;

      for (let idx = 0; idx < response.responses.length; idx++) {
        const res = response.responses[idx];
        if (!res.success && res.error) {
          const code = res.error.code || '';
          if (DEAD_TOKEN_ERROR_CODES.has(code)) {
            const deadToken = chunk[idx];
            await store.deleteDoc(FCM_TOKENS_COLLECTION, hashFcmTokenId(deadToken)).catch(() => {});
            pruned += 1;
          } else if (!errorReason) {
            errorReason = res.error.message || code || 'Error al despachar mensaje FCM';
          }
        }
      }
    } catch (err: any) {
      totalFailed += chunk.length;
      if (!errorReason) {
        const msg = String(err?.message || err || '');
        if (/permission_denied|403|credential|default credentials/i.test(msg)) {
          errorReason =
            'El entorno servidor no cuenta con credenciales/permisos IAM activos de Firebase Cloud Messaging.';
        } else {
          errorReason = 'No se pudo contactar al servicio Firebase Cloud Messaging en este momento.';
        }
      }
    }
  }

  return { sent: totalSent, failed: totalFailed, pruned, errorReason };
}

export async function scanAndDispatchPendingPushAlerts(
  store: PushStoreAdapter,
  options: { force?: boolean; onlyUserId?: string; maxAlertsPerUser?: number } = {}
): Promise<{
  evaluatedUsers: number;
  eligibleAlerts: number;
  sentCount: number;
  skippedDuplicates: number;
  failedCount: number;
  prunedTokens: number;
  fcmReady: boolean;
  errorReason?: string;
}> {
  const todayYmd = hoyLocal();
  const [tokensRaw, historyRaw, ventas, compras, productos, ordenes] = await Promise.all([
    store.getCollection(FCM_TOKENS_COLLECTION),
    store.getCollection(PUSH_HISTORY_COLLECTION),
    store.getCollection('ventas'),
    store.getCollection('compras'),
    store.getCollection('productos'),
    store.getCollection('ordenes_compra'),
  ]);

  const activeTokens = (tokensRaw as FcmTokenRecord[]).filter(
    (t) =>
      t &&
      t.enabled !== false &&
      typeof t.token === 'string' &&
      t.token.length >= 20 &&
      (!options.onlyUserId || t.userId === options.onlyUserId)
  );

  if (activeTokens.length === 0) {
    return {
      evaluatedUsers: 0,
      eligibleAlerts: 0,
      sentCount: 0,
      skippedDuplicates: 0,
      failedCount: 0,
      prunedTokens: 0,
      fcmReady: Boolean(isFirebaseAdminConfigured && adminMessaging),
    };
  }

  const tokensByUser = new Map<string, FcmTokenRecord[]>();
  for (const rec of activeTokens) {
    const arr = tokensByUser.get(rec.userId) || [];
    arr.push(rec);
    tokensByUser.set(rec.userId, arr);
  }

  const sentHistoryIds = new Set<string>(
    (historyRaw as PushAlertHistoryRecord[]).map((h) => String(h?.id || ''))
  );

  let eligibleAlerts = 0;
  let sentCount = 0;
  let skippedDuplicates = 0;
  let failedCount = 0;
  let prunedTokens = 0;
  let firstErrorReason: string | undefined;
  const maxPerUser = Math.max(1, Math.min(options.maxAlertsPerUser ?? 5, 10));

  for (const [userId, userTokens] of tokensByUser.entries()) {
    const userRecord = getUserById(userId);
    if (!userRecord || userRecord.status !== 'Activo') continue;

    const allowedTabs = buildAllowedTabsForServerUser(userRecord);
    const allUserAlerts = buildSystemNotifications({
      invoices: ventas as Invoice[],
      purchases: compras as Purchase[],
      products: productos as Product[],
      purchaseOrders: ordenes as PurchaseOrder[],
      allowedTabs,
      todayYmd,
    }).filter((n) => PUSH_ELIGIBLE_KINDS.has(n.kind));

    const subscribedCats = new Set<PushAlertCategory>();
    userTokens.forEach((t) => (t.categories || ['facturas', 'stock']).forEach((c) => subscribedCats.add(c)));

    const filteredAlerts = allUserAlerts.filter((a) =>
      subscribedCats.has(a.category as PushAlertCategory)
    );
    eligibleAlerts += filteredAlerts.length;

    let dispatchedForUser = 0;
    for (const alert of filteredAlerts) {
      if (dispatchedForUser >= maxPerUser) break;
      const historyId = computeHistoryDocId(userId, alert.id, todayYmd);
      if (!options.force && sentHistoryIds.has(historyId)) {
        skippedDuplicates += 1;
        continue;
      }

      const matchingTokens = userTokens.filter((t) =>
        (t.categories || ['facturas', 'stock']).includes(alert.category as PushAlertCategory)
      );
      if (matchingTokens.length === 0) continue;

      const data = buildFcmDataPayload(alert);
      const delivery = await sendMulticastDataMessage(store, matchingTokens, data);

      prunedTokens += delivery.pruned;
      if (delivery.errorReason && !firstErrorReason) {
        firstErrorReason = delivery.errorReason;
      }

      if (delivery.sent > 0) {
        sentCount += delivery.sent;
        dispatchedForUser += 1;
        const historyDoc: PushAlertHistoryRecord = {
          id: historyId,
          userId,
          alertId: alert.id,
          category: alert.category,
          kind: alert.kind,
          sentDate: todayYmd,
          sentAt: new Date().toISOString(),
          deliveryMode: 'fcm',
        };
        sentHistoryIds.add(historyId);
        await store.setDoc(PUSH_HISTORY_COLLECTION, historyId, historyDoc, true).catch(() => {});
      } else {
        failedCount += delivery.failed;
      }
    }
  }

  return {
    evaluatedUsers: tokensByUser.size,
    eligibleAlerts,
    sentCount,
    skippedDuplicates,
    failedCount,
    prunedTokens,
    fcmReady: Boolean(isFirebaseAdminConfigured && adminMessaging),
    ...(firstErrorReason ? { errorReason: firstErrorReason } : {}),
  };
}

export async function sendTestPushToUser(
  store: PushStoreAdapter,
  params: {
    userId: string;
    title?: string;
    body?: string;
    category?: PushAlertCategory;
    targetTab?: TabType;
  }
): Promise<{
  sent: number;
  failed: number;
  pruned: number;
  subscribedDevices: number;
  fcmReady: boolean;
  payload: Record<string, string>;
  errorReason?: string;
}> {
  const [tokensRaw, ventas, compras, productos] = await Promise.all([
    store.getCollection(FCM_TOKENS_COLLECTION),
    store.getCollection('ventas'),
    store.getCollection('compras'),
    store.getCollection('productos'),
  ]);

  const userTokens = (tokensRaw as FcmTokenRecord[]).filter(
    (t) => t && t.userId === params.userId && t.enabled !== false && typeof t.token === 'string'
  );

  // Si existe una alerta real activa del usuario, previsualizarla o usar mensaje de prueba estructurado
  const userRecord = getUserById(params.userId);
  const allowedTabs = userRecord ? buildAllowedTabsForServerUser(userRecord) : undefined;
  const liveAlerts = buildSystemNotifications({
    invoices: ventas as Invoice[],
    purchases: compras as Purchase[],
    products: productos as Product[],
    allowedTabs,
  }).filter((n) => PUSH_ELIGIBLE_KINDS.has(n.kind));

  const sampleAlert = liveAlerts[0];
  const category = params.category || (sampleAlert?.category as PushAlertCategory) || 'facturas';
  const targetTab = params.targetTab || sampleAlert?.targetTab || (category === 'stock' ? 'inventario' : 'cuentas_por_cobrar');

  const payload: Record<string, string> = sampleAlert && !params.title && !params.body
    ? {
        ...buildFcmDataPayload(sampleAlert),
        tag: `sigma-test-${Date.now()}`,
      }
    : {
        title: sanitizePlainText(params.title || 'Sigma ERP · Prueba Push FCM').slice(0, 120),
        body: sanitizePlainText(
          params.body ||
            'Alertas push configuradas correctamente para vencimientos de facturas e inventario bajo.'
        ).slice(0, 240),
        alertId: `test_${Date.now()}`,
        category,
        kind: category === 'stock' ? 'stock_minimo' : 'venta_por_vencer',
        severity: 'warning',
        targetTab,
        url: `/?tab=${encodeURIComponent(targetTab)}`,
        tag: `sigma-test-${Date.now()}`,
        icon: '/pwa-192x192.png',
      };

  if (userTokens.length === 0) {
    return {
      sent: 0,
      failed: 0,
      pruned: 0,
      subscribedDevices: 0,
      fcmReady: Boolean(isFirebaseAdminConfigured && adminMessaging),
      payload,
      errorReason: 'Este usuario no tiene dispositivos FCM suscritos todavía.',
    };
  }

  const result = await sendMulticastDataMessage(store, userTokens, payload);
  return {
    sent: result.sent,
    failed: result.failed,
    pruned: result.pruned,
    subscribedDevices: userTokens.length,
    fcmReady: Boolean(isFirebaseAdminConfigured && adminMessaging),
    payload,
    ...(result.errorReason ? { errorReason: result.errorReason } : {}),
  };
}

export async function sendWebOrderPushAlert(
  store: PushStoreAdapter,
  order: {
    id: string;
    orderNumber: string;
    channel: 'whatsapp' | 'web';
    customerName: string;
    total: number;
    items?: Array<{ name?: string; quantity?: number }>;
  }
): Promise<{ sent: number; failed: number; pruned: number }> {
  if (!isFirebaseAdminConfigured || !adminMessaging) {
    return { sent: 0, failed: 0, pruned: 0 };
  }
  const tokensRaw = (await store.getCollection(FCM_TOKENS_COLLECTION)) as FcmTokenRecord[];
  const activeTokens = tokensRaw.filter(
    (t) =>
      t &&
      t.enabled !== false &&
      typeof t.token === 'string' &&
      t.token.trim().length > 0 &&
      (String(t.role || '').toUpperCase() === 'ADMINISTRADOR' ||
        String(t.username || '').toLowerCase() === 'admin' ||
        !t.role)
  );
  if (activeTokens.length === 0) {
    return { sent: 0, failed: 0, pruned: 0 };
  }

  const itemsList = Array.isArray(order.items) ? order.items : [];
  const itemsText = itemsList
    .slice(0, 2)
    .map((it) => `${Number(it.quantity || 1)}× ${it.name || 'Perfume'}`)
    .join(', ');
  const extra = itemsList.length > 2 ? ` +${itemsList.length - 2}` : '';
  const channelLabel = order.channel === 'whatsapp' ? 'WhatsApp' : 'Web';

  const payload: Record<string, string> = {
    title: sanitizePlainText(`Nueva solicitud de compra (${channelLabel})`).slice(0, 120),
    body: sanitizePlainText(
      `${order.customerName} · ${itemsText}${extra} · Total $${Number(order.total || 0).toFixed(2)} (pendiente de confirmar)`
    ).slice(0, 240),
    alertId: `web_order_${order.id}`,
    category: 'pedidos',
    kind: 'solicitud_compra_web',
    severity: 'warning',
    targetTab: 'inventario',
    url: '/?tab=inventario',
    tag: `siro-order-${order.orderNumber}`,
    icon: '/pwa-192x192.png',
  };

  const res = await sendMulticastDataMessage(store, activeTokens, payload);
  return { sent: res.sent, failed: res.failed, pruned: res.pruned };
}

