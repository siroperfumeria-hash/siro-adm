import type { Auth } from 'firebase-admin/auth';
import type { Firestore } from 'firebase-admin/firestore';
import type { Messaging } from 'firebase-admin/messaging';

// ============================================================================
// FIREBASE ADMIN DESACTIVADO EN ARQUITECTURA POSTGRESQL / SUPABASE (FASE 2)
// ============================================================================
// La base de datos oficial es PostgreSQL (Supabase + Drizzle ORM) y la
// autenticación oficial utiliza cookies HttpOnly + HMAC-SHA256 + system_users.
// No se importan paquetes de `firebase-admin/*` en runtime para mantener
// funciones serverless livianas en Vercel (sin dependencias gRPC/protobuf).
// ============================================================================

export const isFirebaseAdminConfigured = false;
export const adminAuth: Auth | null = null;
export const adminDb: Firestore | null = null;
export const adminMessaging: Messaging | null = null;
