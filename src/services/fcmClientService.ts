import { deleteToken, getToken, onMessage, type MessagePayload, type Unsubscribe } from 'firebase/messaging';
import { getFirebaseMessaging } from '../lib/firebase';
import { authHeaders, hasActiveSession } from '../utils/safeFetch';

export type PushCategory = 'facturas' | 'stock';

export interface ForegroundPushPayload {
  title: string;
  body: string;
  targetTab?: string;
  alertId?: string;
  category?: string;
  kind?: string;
  severity?: string;
}

export interface ServerPushStatus {
  fcmAdminReady: boolean;
  subscribedCount: number;
  currentDeviceSubscribed: boolean;
  categories: PushCategory[];
  devices: Array<{ id: string; deviceLabel: string; updatedAt: string; categories: PushCategory[] }>;
  alertsSummary: {
    total: number;
    facturas: number;
    stock: number;
    critical: number;
  };
}

const LOCAL_FCM_TOKEN_KEY = 'sigma_fcm_device_token';

export function getConfiguredVapidKey(): string {
  return String(import.meta.env.VITE_FIREBASE_VAPID_KEY || '').trim();
}

export function isVapidKeyConfigured(): boolean {
  return getConfiguredVapidKey().length >= 20;
}

export function isElectronEnvironment(): boolean {
  if (typeof window === 'undefined') return true;
  return (
    window.location.protocol === 'file:' ||
    Boolean((window as unknown as { electronAPI?: { isElectron?: boolean } }).electronAPI?.isElectron)
  );
}

export function isWebPushSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  if (isElectronEnvironment()) return false;
  return 'Notification' in window && 'serviceWorker' in navigator && 'PushManager' in window;
}

export function getStoredDeviceFcmToken(): string | null {
  try {
    return localStorage.getItem(LOCAL_FCM_TOKEN_KEY);
  } catch {
    return null;
  }
}

function setStoredDeviceFcmToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(LOCAL_FCM_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(LOCAL_FCM_TOKEN_KEY);
    }
  } catch {}
}

function detectDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Navegador Web';
  const ua = navigator.userAgent || '';
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua);
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Chrome\//.test(ua)
      ? 'Chrome'
      : /Firefox\//.test(ua)
        ? 'Firefox'
        : /Safari\//.test(ua)
          ? 'Safari'
          : 'Web';
  return `${browser} (${isMobile ? 'Móvil' : 'Escritorio'})`;
}

export async function fetchPushStatus(): Promise<ServerPushStatus | null> {
  if (!hasActiveSession() || isElectronEnvironment()) return null;
  try {
    const tokenParam = getStoredDeviceFcmToken();
    const qs = tokenParam ? `?token=${encodeURIComponent(tokenParam)}` : '';
    const res = await fetch(`/api/notifications/push/status${qs}`, {
      credentials: 'same-origin',
      headers: authHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as ServerPushStatus;
  } catch {
    return null;
  }
}

export async function subscribeDeviceToFcm(
  categories: PushCategory[] = ['facturas', 'stock']
): Promise<{
  ok: boolean;
  token?: string;
  error?: string;
}> {
  if (!isWebPushSupported()) {
    return {
      ok: false,
      error: 'Este navegador o entorno local no soporta notificaciones Web Push.',
    };
  }

  const vapidKey = getConfiguredVapidKey();
  if (!vapidKey) {
    return {
      ok: false,
      error: 'Falta configurar VITE_FIREBASE_VAPID_KEY en el entorno para emitir tokens Web Push FCM.',
    };
  }

  const permission =
    Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();

  if (permission !== 'granted') {
    return {
      ok: false,
      error:
        permission === 'denied'
          ? 'El permiso de notificaciones fue bloqueado en el navegador.'
          : 'No se concedió el permiso de notificaciones.',
    };
  }

  const messaging = await getFirebaseMessaging();
  if (!messaging) {
    return {
      ok: false,
      error: 'Firebase Cloud Messaging no está soportado o configurado en este navegador.',
    };
  }

  let registration: ServiceWorkerRegistration;
  try {
    registration = await navigator.serviceWorker.ready;
  } catch {
    return {
      ok: false,
      error: 'El Service Worker aún no está activo. Recargue la página e intente de nuevo.',
    };
  }

  try {
    const fcmToken = await getToken(messaging, {
      vapidKey,
      serviceWorkerRegistration: registration,
    });

    if (!fcmToken) {
      return {
        ok: false,
        error: 'Firebase no devolvió un token de registro válido para este dispositivo.',
      };
    }

    const res = await fetch('/api/notifications/push/subscribe', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        token: fcmToken,
        deviceLabel: detectDeviceLabel(),
        categories,
      }),
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      return {
        ok: false,
        error: errBody?.error || 'No se pudo registrar el token push en el servidor.',
      };
    }

    setStoredDeviceFcmToken(fcmToken);
    return { ok: true, token: fcmToken };
  } catch (err: any) {
    const msg = String(err?.message || err || '');
    return {
      ok: false,
      error: msg.includes('applicationServerKey')
        ? 'La clave VAPID configurada (VITE_FIREBASE_VAPID_KEY) es inválida.'
        : 'No se pudo obtener la suscripción push de Firebase Cloud Messaging.',
    };
  }
}

export async function unsubscribeDeviceFromFcm(): Promise<{ ok: boolean; error?: string }> {
  const cachedToken = getStoredDeviceFcmToken();
  try {
    const messaging = await getFirebaseMessaging();
    if (messaging) {
      await deleteToken(messaging).catch(() => false);
    }
  } catch {}

  try {
    await fetch('/api/notifications/push/unsubscribe', {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(cachedToken ? { token: cachedToken } : {}),
    });
  } catch {
    return { ok: false, error: 'Error al revocar la suscripción en el servidor.' };
  }

  setStoredDeviceFcmToken(null);
  return { ok: true };
}

export async function updateServerPushPreferences(
  categories: PushCategory[]
): Promise<{ ok: boolean; error?: string }> {
  try {
    const token = getStoredDeviceFcmToken();
    const res = await fetch('/api/notifications/push/preferences', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        categories,
        ...(token ? { token } : {}),
      }),
    });
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      return { ok: false, error: data?.error || 'No se pudieron actualizar las preferencias.' };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: 'Error de conexión al guardar preferencias push.' };
  }
}

export async function requestServerTestPush(): Promise<{
  ok: boolean;
  sent?: number;
  message: string;
}> {
  try {
    const res = await fetch('/api/notifications/push/test', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return { ok: false, message: data?.error || 'Error enviando notificación de prueba.' };
    }

    // Si hay envío real FCM ok, informarlo; si el servidor no tiene IAM FCM en entorno local
    // pero el usuario ya concedió permiso, mostrar preview local vía el mismo Service Worker
    if (data?.sent > 0) {
      return { ok: true, sent: data.sent, message: 'Notificación push FCM enviada al dispositivo.' };
    }

    if (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      typeof Notification !== 'undefined' &&
      Notification.permission === 'granted' &&
      data?.payload
    ) {
      try {
        const reg = await navigator.serviceWorker.ready;
        reg.active?.postMessage({
          type: 'SIGMA_SHOW_NOTIFICATION',
          payload: data.payload,
        });
        return {
          ok: true,
          sent: 1,
          message:
            data?.errorReason
              ? `Vista previa local enviada por SW (${data.errorReason})`
              : 'Notificación verificada mediante el Service Worker activo.',
        };
      } catch {}
    }

    return {
      ok: false,
      message: data?.errorReason || 'No hay dispositivos suscritos para recibir el envío.',
    };
  } catch {
    return { ok: false, message: 'No se pudo conectar con el servidor para la prueba push.' };
  }
}

export async function requestServerAlertScan(force = false): Promise<{
  ok: boolean;
  sentCount: number;
  eligibleAlerts: number;
  message: string;
}> {
  try {
    const res = await fetch('/api/notifications/push/scan', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ force }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        ok: false,
        sentCount: 0,
        eligibleAlerts: 0,
        message: data?.error || 'Error al escanear alertas.',
      };
    }

    const sentCount = Number(data?.sentCount || 0);
    const eligibleAlerts = Number(data?.eligibleAlerts || 0);
    const detail = data?.errorReason
      ? ` (${data.errorReason})`
      : sentCount > 0
        ? `Se despacharon ${sentCount} notificación(es) push FCM.`
        : eligibleAlerts === 0
          ? 'No hay alertas críticas de facturas ni stock pendientes.'
          : 'Las alertas vigentes ya fueron notificadas hoy.';

    return {
      ok: true,
      sentCount,
      eligibleAlerts,
      message: detail.trim(),
    };
  } catch {
    return {
      ok: false,
      sentCount: 0,
      eligibleAlerts: 0,
      message: 'Sin conexión para ejecutar el escaneo remoto.',
    };
  }
}

export async function subscribeForegroundFcmListener(
  onReceive: (payload: ForegroundPushPayload) => void
): Promise<Unsubscribe | null> {
  if (!isWebPushSupported()) return null;
  const messaging = await getFirebaseMessaging();
  if (!messaging) return null;

  return onMessage(messaging, (raw: MessagePayload) => {
    const data = (raw.data || {}) as Record<string, string>;
    const notif = (raw.notification || {}) as Record<string, string>;
    onReceive({
      title: data.title || notif.title || 'Sigma ERP — Alerta Operativa',
      body: data.body || notif.body || 'Revise las alertas operativas pendientes.',
      targetTab: data.targetTab,
      alertId: data.alertId,
      category: data.category,
      kind: data.kind,
      severity: data.severity,
    });
  });
}
