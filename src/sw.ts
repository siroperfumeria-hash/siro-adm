import { clientsClaim } from 'workbox-core';
import {
  precacheAndRoute,
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  type PrecacheEntry,
} from 'workbox-precaching';
import { registerRoute, NavigationRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, StaleWhileRevalidate, NetworkOnly } from 'workbox-strategies';
import { ExpirationPlugin } from 'workbox-expiration';
import { CacheableResponsePlugin } from 'workbox-cacheable-response';
import { initializeApp, getApps, getApp } from 'firebase/app';
import { getMessaging, onBackgroundMessage } from 'firebase/messaging/sw';

const swEnv = (import.meta as any)?.env || {};
const optionalFirebaseConfig = {
  apiKey: String(swEnv.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: String(swEnv.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: String(swEnv.VITE_FIREBASE_PROJECT_ID || '').trim(),
  messagingSenderId: String(swEnv.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: String(swEnv.VITE_FIREBASE_APP_ID || '').trim(),
};

interface SwWindowClient {
  url: string;
  focus: () => Promise<SwWindowClient>;
  postMessage: (message: unknown) => void;
}

interface SwRegistration {
  showNotification: (
    title: string,
    options?: NotificationOptions & {
      renotify?: boolean;
      actions?: Array<{ action: string; title: string }>;
    }
  ) => Promise<void>;
}

interface SwNotificationEvent extends Event {
  notification: Notification & { data?: Record<string, unknown> };
  action?: string;
  waitUntil: (promise: Promise<unknown>) => void;
}

interface SwMessageEvent extends Event {
  data?: {
    type?: string;
    payload?: {
      title?: string;
      body?: string;
      targetTab?: string;
      severity?: string;
      tag?: string;
      alertId?: string;
      category?: string;
      kind?: string;
    };
  };
}

interface SwGlobalScope {
  __WB_MANIFEST?: Array<PrecacheEntry | string>;
  location: Location;
  registration: SwRegistration;
  skipWaiting: () => Promise<void>;
  clients: {
    matchAll: (options?: { type?: 'window'; includeUncontrolled?: boolean }) => Promise<SwWindowClient[]>;
    openWindow: (url: string) => Promise<SwWindowClient | null>;
  };
  addEventListener: (
    type: string,
    listener: (event: any) => void
  ) => void;
}

const sw = self as unknown as SwGlobalScope;

// ============================================================================
// 1. CAPA WORKBOX: PRECACHÉ Y CACHÉ INTELIGENTE DE ACTIVOS CORPORATIVOS
// ============================================================================
cleanupOutdatedCaches();

const precacheManifest = (self as unknown as { __WB_MANIFEST?: Array<PrecacheEntry | string> }).__WB_MANIFEST;
if (Array.isArray(precacheManifest) && precacheManifest.length > 0) {
  precacheAndRoute(precacheManifest);
}

void sw.skipWaiting();
clientsClaim();

// Purgar cachés heredados que pudieran haber almacenado HTML en lugar de chunks JS
sw.addEventListener('activate', (event: any) => {
  event.waitUntil(
    caches.keys().then((names) =>
      Promise.all(
        names
          .filter((name) => name === 'sigma-erp-hashed-assets')
          .map((name) => caches.delete(name))
      )
    )
  );
});

// Nunca cachear endpoints transaccionales / fiscales / push
registerRoute(({ url }) => url.pathname.startsWith('/api/'), new NetworkOnly());

// Activos con hash inmutable (JS, CSS, imágenes, fuentes) — nunca cachear respuestas text/html
registerRoute(
  ({ url }) =>
    /^\/assets\/.*\.(?:js|css|jpg|jpeg|png|svg|webp|woff2?)$/i.test(url.pathname),
  new CacheFirst({
    cacheName: 'sigma-erp-hashed-assets-v2',
    plugins: [
      {
        cacheWillUpdate: async ({ request, response }) => {
          if (!response || response.status !== 200) return null;
          const contentType = (response.headers.get('content-type') || '').toLowerCase();
          if (/\.(?:js|mjs|css)$/i.test(new URL(request.url).pathname) && contentType.includes('text/html')) {
            return null;
          }
          return response;
        },
      },
      new CacheableResponsePlugin({ statuses: [200] }),
      new ExpirationPlugin({
        maxEntries: 300,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  })
);

// Iconos corporativos, manifiesto y recursos institucionales
registerRoute(
  ({ url }) =>
    /\/(?:icon\.svg|apple-touch-icon\.png|pwa-[^/]+\.png|manifest\.(?:json|webmanifest)|assets\/aistudio\/.*)$/i.test(
      url.pathname
    ),
  new StaleWhileRevalidate({
    cacheName: 'sigma-erp-corporate-icons',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 40,
        maxAgeSeconds: 60 * 60 * 24 * 30,
      }),
    ],
  })
);

// Fuentes externas (Google Fonts)
registerRoute(
  ({ url }) => url.origin === 'https://fonts.googleapis.com',
  new CacheFirst({
    cacheName: 'google-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 10,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  })
);

registerRoute(
  ({ url }) => url.origin === 'https://fonts.gstatic.com',
  new CacheFirst({
    cacheName: 'gstatic-fonts-cache',
    plugins: [
      new CacheableResponsePlugin({ statuses: [0, 200] }),
      new ExpirationPlugin({
        maxEntries: 15,
        maxAgeSeconds: 60 * 60 * 24 * 365,
      }),
    ],
  })
);

// En producción, priorizar la red para index.html (evita desfase de chunks tras despliegues en Vercel)
// y caer al index.html precacheado únicamente cuando no hay conexión.
if (import.meta.env.PROD) {
  try {
    const offlineFallback = createHandlerBoundToURL('/index.html');
    const networkFirstNav = new NetworkFirst({
      cacheName: 'sigma-erp-app-shell-v2',
      networkTimeoutSeconds: 4,
      plugins: [new CacheableResponsePlugin({ statuses: [200] })],
    });
    registerRoute(
      new NavigationRoute(
        async (params) => {
          try {
            const response = await networkFirstNav.handle(params);
            if (response && response.ok) return response;
          } catch {
            // Sin conexión: usar el shell precacheado
          }
          return offlineFallback(params);
        },
        {
          denylist: [/^\/api\//, /^\/assets\//, /^\/sql-wasm\.wasm$/],
        }
      )
    );
  } catch {
    // Fallback silencioso si /index.html no está en precache manifest
  }
}

// ============================================================================
// 2. CAPA FIREBASE CLOUD MESSAGING (FCM): PUSH EN SEGUNDO PLANO
// ============================================================================
function showErpNotification(raw: {
  title?: string;
  body?: string;
  icon?: string;
  tag?: string;
  targetTab?: string;
  alertId?: string;
  category?: string;
  kind?: string;
  severity?: string;
  url?: string;
}): Promise<void> {
  const targetTab = typeof raw.targetTab === 'string' && raw.targetTab ? raw.targetTab : 'dashboard';
  const title = raw.title || 'Sigma ERP — Alerta Operativa';
  const body = raw.body || 'Tiene una alerta de vencimiento o inventario bajo pendiente.';
  const tag = raw.tag || raw.alertId || `sigma-erp-${targetTab}`;
  const url = raw.url || `/?tab=${encodeURIComponent(targetTab)}`;

  return sw.registration.showNotification(title, {
    body,
    icon: raw.icon || '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag,
    renotify: true,
    requireInteraction: raw.severity === 'critical',
    data: {
      targetTab,
      alertId: raw.alertId || '',
      category: raw.category || '',
      kind: raw.kind || '',
      url,
    },
    actions: [
      {
        action: 'open',
        title: 'Abrir módulo',
      },
    ],
  });
}

try {
  if (
    optionalFirebaseConfig.apiKey &&
    optionalFirebaseConfig.projectId &&
    optionalFirebaseConfig.messagingSenderId &&
    optionalFirebaseConfig.appId
  ) {
    const app = getApps().length ? getApp() : initializeApp(optionalFirebaseConfig);
    const messaging = getMessaging(app);

    onBackgroundMessage(messaging, (payload) => {
      const data = (payload?.data || {}) as Record<string, string>;
      const notif = (payload?.notification || {}) as Record<string, string>;

      // Si payload.notification ya viene definido desde FCM, el SDK Web muestra la notificación
      // automáticamente en algunos navegadores; aquí enviamos mensajes data-only desde servidor
      // para evitar duplicados y preservar navegación exacta al módulo destino.
      if (notif.title && Object.keys(data).length === 0) {
        return;
      }

      return showErpNotification({
        title: data.title || notif.title,
        body: data.body || notif.body,
        icon: data.icon || notif.icon,
        tag: data.tag || data.alertId,
        targetTab: data.targetTab,
        alertId: data.alertId,
        category: data.category,
        kind: data.kind,
        severity: data.severity,
        url: data.url,
      });
    });
  }
} catch {
  // No bloquear el Service Worker si FCM no es compatible en este entorno
}

// ============================================================================
// 3. INTERACCIÓN CON NOTIFICACIONES Y MENSAJES DESDE LA APP
// ============================================================================
sw.addEventListener('notificationclick', (event: SwNotificationEvent) => {
  event.notification.close();

  const data = event.notification.data || {};
  const targetTab = typeof data.targetTab === 'string' && data.targetTab ? data.targetTab : 'dashboard';
  const alertId = typeof data.alertId === 'string' ? data.alertId : '';
  const targetUrl =
    typeof data.url === 'string' && data.url.startsWith('/')
      ? data.url
      : `/?tab=${encodeURIComponent(targetTab)}`;

  event.waitUntil(
    (async () => {
      const windowClients = await sw.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      const sameOriginClient = windowClients.find((client) => {
        try {
          return new URL(client.url).origin === sw.location.origin;
        } catch {
          return false;
        }
      });

      if (sameOriginClient) {
        await sameOriginClient.focus();
        sameOriginClient.postMessage({
          type: 'SIGMA_OPEN_TAB',
          targetTab,
          alertId,
        });
        return;
      }

      await sw.clients.openWindow(targetUrl);
    })()
  );
});

sw.addEventListener('message', (event: SwMessageEvent) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'SKIP_WAITING') {
    void sw.skipWaiting();
    return;
  }

  if (msg.type === 'SIGMA_SHOW_NOTIFICATION' && msg.payload) {
    void showErpNotification(msg.payload);
  }
});
