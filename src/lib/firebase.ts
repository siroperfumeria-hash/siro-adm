import { initializeApp, getApps, getApp, type FirebaseApp } from 'firebase/app';
import { getMessaging, isSupported, type Messaging } from 'firebase/messaging';

// ============================================================================
// CLIENTE FIREBASE OPCIONAL Y DESACOPLADO (SOLO WEB PUSH FCM SI SE CONFIGURA)
// ============================================================================
// Arquitectura Fase 2 (PostgreSQL / Supabase + Vercel):
// - Firebase NO es obligatorio para ejecutar Sigma ERP en web ni en producción.
// - NO se importa firebase-applet-config.json ni se inicializa Firestore/Auth cliente.
// - Solo se activa Firebase Cloud Messaging si las variables públicas VITE_FIREBASE_*
//   fueron configuradas explícitamente para notificaciones Web Push.
// ============================================================================

const env = (import.meta as any)?.env || {};

const optionalFirebaseConfig = {
  apiKey: String(env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: String(env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: String(env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  messagingSenderId: String(env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: String(env.VITE_FIREBASE_APP_ID || '').trim(),
};

export const isFirebaseClientConfigured = Boolean(
  optionalFirebaseConfig.apiKey &&
  optionalFirebaseConfig.projectId &&
  optionalFirebaseConfig.messagingSenderId &&
  optionalFirebaseConfig.appId
);

let cachedApp: FirebaseApp | null = null;

export function getOptionalFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseClientConfigured) return null;
  if (cachedApp) return cachedApp;
  try {
    cachedApp = !getApps().length ? initializeApp(optionalFirebaseConfig) : getApp();
    return cachedApp;
  } catch {
    return null;
  }
}

export const firebaseApp: FirebaseApp | null = getOptionalFirebaseApp();

let messagingPromise: Promise<Messaging | null> | null = null;

/**
 * Inicializa Firebase Cloud Messaging de forma perezosa y opcional.
 * Retorna null limpiamente cuando Firebase no está configurado, en Electron (file://)
 * o en navegadores sin Push API.
 */
export async function getFirebaseMessaging(): Promise<Messaging | null> {
  if (typeof window === 'undefined' || window.location.protocol === 'file:') {
    return null;
  }
  const app = getOptionalFirebaseApp();
  if (!app) {
    return null;
  }
  if (!messagingPromise) {
    messagingPromise = (async () => {
      try {
        const supported = await isSupported();
        if (!supported) return null;
        return getMessaging(app);
      } catch {
        return null;
      }
    })();
  }
  return messagingPromise;
}
