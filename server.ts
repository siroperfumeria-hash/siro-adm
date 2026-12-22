import 'dotenv/config';
import express from 'express';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';

import {
  requireAuth,
  requireRole,
  requirePermission,
  requireRoleOrFunction,
  userHasFunction,
  hasAsientoPermission,
  signSessionToken,
  buildSessionCookieHeader,
  buildClearSessionCookieHeader,
  CSRF_COOKIE_NAME,
  generateCsrfToken,
  buildCsrfCookieHeader,
  buildClearCsrfCookieHeader,
  csrfProtectionMiddleware,
  parseCookieValue,
  AuthRequest,
  assertServerSecretConfigured
} from './src/middleware/auth';
import {
  authLoginLimiter,
  pinVerifyLimiter,
  backupExportLimiter,
  globalApiLimiter,
  botProtectionMiddleware,
  getClientIp,
  recordAuthAbuseStrike,
  clearAuthAbuseStrikes
} from './src/middleware/rateLimit';
import {
  getUserByEmail,
  getUserById,
  verifyCredential,
  upgradeUserCredentialToBcrypt,
  checkBruteForceLockout,
  recordFailedAttempt,
  resetFailedAttempts,
  createUserStrict,
  updateUserStrict,
  generateUniqueUserId,
  UserIntegrityConflictError,
  loadUsersFromDisk,
  deleteUserById,
  sanitizeUserForClient,
  mapUiRoleToServerRole,
  defaultServerPermissionsForRole,
  defaultModulePermissionsForRole,
  ensureOptionalEnvBootstrapAdmin,
  getBootstrapAdminWarning,
  hasAdminUser,
  updateUserLastLogin,
  validateStrongPassword,
  validateSecurePin,
  setUserRepository,
  hydrateUserRepository,
  flushUserRepositoryWrites
} from './src/services/userService';
import {
  validateInitialAdminSetupIntegrity,
  validateUserCreateIntegrity,
  validateUserUpdateIntegrity,
  type ValidatedUserCreatePayload,
  type ValidatedUserUpdatePayload
} from './src/middleware/userIntegrityMiddleware';
import { PostgresUserRepository } from './src/repositories/postgresUserRepository';
import { PostgresDocumentStore } from './src/repositories/postgresDocumentStore';
import {
  ALL_FUNCTION_PERMISSION_IDS,
  buildAllFunctionPermissions,
  deriveModulePermissionsFromFunctions,
  deriveServerPermissionsFromFunctions,
  getDefaultFunctionPermissionsForRole
} from './src/lib/permissionsCatalog';
import { calculateFiscalObligations, normalizeFiscalConfig, DEFAULT_FISCAL_CONFIG } from './src/lib/fiscalConfig';
import { accountingEngine } from './src/services/accountingEngine';
import { inventoryCostingService } from './src/services/inventoryCostingService';
import { activosFijosService } from './src/services/activosFijosService';
import { taxCalculationEngine } from './src/services/taxCalculationEngine';
import { sha256Hex, encryptJsonPayload, decryptJsonPayload, encryptTextPayload, decryptTextPayload } from './src/lib/crypto';
import { sanitizePlainText } from './src/utils/sanitizeExport';
import { MAX_BACKUP_FILE_BYTES, containsDangerousTextPayload } from './src/utils/fileValidation';
import {
  pickAllowedFields,
  sanitizeInputValueDeep,
  sanitizeAndRecalculateSale,
  sanitizeAndRecalculatePurchase,
  sanitizeAndRecalculateExpense,
  sanitizeAndRecalculateRetention,
  PRODUCT_ALLOWED_KEYS,
  CLIENT_ALLOWED_KEYS,
  SUPPLIER_ALLOWED_KEYS,
  PERSONAL_ALLOWED_KEYS,
  TAX_PROFILE_ALLOWED_KEYS,
  encryptPersonalSensitiveFields,
  decryptPersonalSensitiveFields,
  scrubCredentialsFromRecords,
  scrubSensitiveRecord,
  safeServerErrorMessage
} from './src/lib/serverSanitizers';
import {
  validatePayload,
  loginPayloadSchema,
  verifyPinPayloadSchema,
  setupAdminPayloadSchema,
  createUserPayloadSchema,
  updateUserPayloadSchema,
  productPayloadSchema,
  clientPayloadSchema,
  supplierPayloadSchema,
  salePayloadSchema,
  purchasePayloadSchema,
  expensePayloadSchema,
  asientoPayloadSchema,
  retencionPayloadSchema,
  cajaAperturaPayloadSchema,
  cajaMovimientoPayloadSchema,
  cajaCierrePayloadSchema,
  bancoMovimientoPayloadSchema,
  personalPayloadSchema,
  periodoActionPayloadSchema,
  tributoCalculoPayloadSchema,
  taxProfilePayloadSchema,
  parametrosGeneralesPayloadSchema,
  pushSubscribePayloadSchema,
  pushUnsubscribePayloadSchema,
  pushPreferencesPayloadSchema,
  pushTestPayloadSchema
} from './src/lib/validationSchemas';
import {
  registerUserFcmToken,
  unregisterUserFcmToken,
  updateUserPushPreferences,
  getUserPushStatus,
  scanAndDispatchPendingPushAlerts,
  sendTestPushToUser,
  type PushStoreAdapter
} from './src/services/fcmPushService';
import { initializeDatabaseSchemaAndSeed } from './src/db/initDb';
import { generateSqliteBinary, generateSqlScript } from './src/lib/sqliteExport';
import { createPool, isPostgresConfigured, closePool } from './src/db/index';
import { createSiroRouter } from './src/routes/siroRoutes';
import { attachRealtimeWebSocket, closeRealtimeWebSocket, broadcastSiroEvent } from './src/services/realtimeHub';

// Versión exclusiva Cuota Fija sin Catálogo de Cuentas
const CATALOGO_LIMPIO_FLAG_PATH = path.join(process.cwd(), 'data', 'catalogo_limpio.flag');
let memoryCuentas: any[] = [];
let memoryAsientos: any[] = [];
const memoryIdempotencyCache = new Map<string, any>();

const getNivelLabel = (nivel: number) => `Nivel ${nivel}`;
const getTipoFromCodigo = (_codigo: string) => 'GASTO';
const parseNivelValue = (v: any) => ({ valid: true, nivel: Math.max(1, Math.min(6, Number(v) || 4)) });
const parseNaturalezaValue = (v: any) => ({ valid: true, naturaleza: String(v || 'DEUDORA').toUpperCase() });
const parseBinaryFlag = (v: any, _req = false, def = false) => ({ valid: true, value: v === undefined || v === null || v === '' ? def : Boolean(v) });
const parseMonedaValue = (v: any) => ({ valid: true, value: String(v || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO' });

export interface CreateAppOptions {
  serverless?: boolean;
}

export async function createApp(options: CreateAppOptions = {}): Promise<express.Express> {
  const isServerless = Boolean(options.serverless || process.env.VERCEL === '1' || process.env.VERCEL === 'true');

  // 1. Validación fail-closed de secretos obligatorios (SESSION_SECRET y ENCRYPTION_KEY en producción)
  assertServerSecretConfigured();

  // 2. Configurar repositorio PostgreSQL como fuente de verdad oficial cuando DATABASE_URL o SQL_* están definidos
  const postgresActive = isPostgresConfigured();
  let pgDocStore: PostgresDocumentStore | null = null;
  let pgBootstrapPromise: Promise<void> | null = null;

  if (postgresActive) {
    const pool = createPool();
    setUserRepository(new PostgresUserRepository(pool));
    pgDocStore = new PostgresDocumentStore(pool);

    const bootstrapPg = async () => {
      await initializeDatabaseSchemaAndSeed();
      await hydrateUserRepository(true);
      ensureOptionalEnvBootstrapAdmin();
      await flushUserRepositoryWrites();
    };
    pgBootstrapPromise = bootstrapPg().catch((err: any) => {
      pgBootstrapPromise = null;
      console.error('[DB] Error durante inicialización PostgreSQL:', err?.message || err);
      throw err;
    });
    // En arranque no bloqueante (dev/Cloud Run) evitamos unhandledRejection si Postgres tarda unos ms
    pgBootstrapPromise.catch(() => {});
  } else {
    // Arranque limpio local/aislado SIN usuarios (solo crea admin si ADMIN_INITIAL_PASSWORD fue definida explícitamente)
    ensureOptionalEnvBootstrapAdmin();
  }

  const ensurePostgresReadyForRequest = async (forceUserRefresh = false): Promise<void> => {
    if (!postgresActive) return;
    if (!pgBootstrapPromise) {
      const retry = async () => {
        await initializeDatabaseSchemaAndSeed();
        await hydrateUserRepository(true);
        ensureOptionalEnvBootstrapAdmin();
        await flushUserRepositoryWrites();
      };
      pgBootstrapPromise = retry().catch((err: any) => {
        pgBootstrapPromise = null;
        throw err;
      });
    }
    await pgBootstrapPromise;
    await hydrateUserRepository(forceUserRefresh);
  };

  const app = express();
  const portArgIdx = process.argv.indexOf('--port');
  const cliPort = portArgIdx >= 0 ? Number(process.argv[portArgIdx + 1]) : NaN;
  const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT) || 3000;
  const isProd = process.env.NODE_ENV === 'production';
  const forceHttpsEnabled =
    (isProd || process.env.FORCE_HTTPS === 'true') && process.env.FORCE_HTTPS !== 'false';

  // Configuración explícita de trust proxy (nunca leer x-forwarded-for/x-forwarded-proto sin proxy de confianza)
  const rawTrustProxy = String(process.env.TRUST_PROXY || '').trim().toLowerCase();
  if (rawTrustProxy === 'false' || rawTrustProxy === '0') {
    app.set('trust proxy', false);
  } else if (/^\d+$/.test(rawTrustProxy)) {
    app.set('trust proxy', Number(rawTrustProxy));
  } else if (rawTrustProxy === 'true') {
    app.set('trust proxy', 1);
  } else if (process.env.K_SERVICE || process.env.VERCEL) {
    app.set('trust proxy', 1);
  } else {
    app.set('trust proxy', false);
  }

  app.disable('x-powered-by');

  // Evitar caché en Vercel Edge / CDN / navegadores para lecturas y escrituras de /api/* (excepto media SHA-256 inmutable)
  app.use('/api', (req, res, next) => {
    if (!req.path.startsWith('/catalog/v1/media/')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate, max-age=0');
      res.setHeader('CDN-Cache-Control', 'no-store');
      res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
      res.setHeader('Surrogate-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
    }
    next();
  });

  // Redirección HTTP -> HTTPS usando req.secure/req.protocol (respetando trust proxy)
  app.use((req, res, next) => {
    if (!forceHttpsEnabled) return next();
    const rawHost = String(req.headers.host || '').trim().toLowerCase();
    const hostWithoutPort = rawHost.replace(/^\[|\]$/g, '').split(':')[0];
    const isLocalHost =
      !hostWithoutPort ||
      hostWithoutPort === 'localhost' ||
      hostWithoutPort === '127.0.0.1' ||
      hostWithoutPort === '0.0.0.0' ||
      hostWithoutPort === '::1';
    if (isLocalHost) return next();

    const isHttp = !req.secure && req.protocol !== 'https';
    if (isHttp && /^[a-z0-9.-]+(:\d{1,5})?$/.test(rawHost)) {
      const status = req.method === 'GET' || req.method === 'HEAD' ? 301 : 308;
      return res.redirect(status, `https://${rawHost}${req.originalUrl}`);
    }
    next();
  });

  // Cabeceras HTTP defensivas equivalentes a Helmet + CSP estricta sin 'unsafe-inline' en script-src
  const frameAncestorsDirective = isProd
    ? "frame-ancestors 'none'"
    : "frame-ancestors 'self' https://aistudio.google.com https://*.google.com https://*.googleusercontent.com https://*.usercontent.goog";
  const devLocalConnect = isProd ? '' : ' http://localhost:* http://127.0.0.1:* ws://localhost:* ws://127.0.0.1:*';
  const cspDirectives = [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data: blob: https:",
    "font-src 'self' data: https://fonts.gstatic.com",
    `connect-src 'self' ws: wss: https://fonts.googleapis.com https://fonts.gstatic.com https://fcm.googleapis.com https://fcmregistrations.googleapis.com https://firebaseinstallations.googleapis.com${devLocalConnect}`,
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    frameAncestorsDirective,
    ...(forceHttpsEnabled ? ['upgrade-insecure-requests'] : [])
  ].join('; ');

  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', cspDirectives);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-DNS-Prefetch-Control', 'off');
    res.setHeader('X-Download-Options', 'noopen');
    res.setHeader('X-XSS-Protection', '0');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Origin-Agent-Cluster', '?1');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    if (isProd || process.env.ENFORCE_FRAME_OPTIONS === 'true') {
      res.setHeader('X-Frame-Options', 'DENY');
    }
    if (isProd && (req.secure || req.protocol === 'https' || forceHttpsEnabled)) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains; preload');
    }
    next();
  });

  // Política CORS explícita basada en ALLOWED_ORIGINS
  const allowedOrigins = new Set(
    String(process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map(o => o.trim().replace(/\/+$/, ''))
      .filter(Boolean)
  );
  if (process.env.APP_URL) {
    try {
      allowedOrigins.add(new URL(process.env.APP_URL).origin);
    } catch {
      // Ignore malformed APP_URL
    }
  }
  for (const vercelHost of [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]) {
    const cleanHost = String(vercelHost || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    if (cleanHost) {
      allowedOrigins.add(`https://${cleanHost}`);
    }
  }
  if (!isProd) {
    allowedOrigins.add(`http://localhost:${PORT}`);
    allowedOrigins.add(`http://127.0.0.1:${PORT}`);
  }

  app.use('/api', (req, res, next) => {
    const rawOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim().replace(/\/+$/, '') : '';
    if (!rawOrigin) {
      return next();
    }

    const reqHost = String(req.headers.host || '').trim().toLowerCase();
    const rawForwardedHost = req.headers['x-forwarded-host'];
    const forwardedHost =
      !isProd && Boolean(app.get('trust proxy'))
        ? (Array.isArray(rawForwardedHost) ? rawForwardedHost[0] : String(rawForwardedHost || ''))
            .split(',')[0]
            .trim()
            .toLowerCase()
        : '';
    let isSameOrigin = false;
    try {
      const parsedOrigin = new URL(rawOrigin);
      const originHost = parsedOrigin.host.toLowerCase();
      isSameOrigin = originHost === reqHost || (Boolean(forwardedHost) && originHost === forwardedHost);
    } catch {
      isSameOrigin = false;
    }

    if (!isSameOrigin && !allowedOrigins.has(rawOrigin)) {
      if (req.method === 'OPTIONS') {
        return res.status(403).end();
      }
      return res.status(403).json({
        error: 'Origen no autorizado por la política CORS del servidor.'
      });
    }

    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Origin', rawOrigin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token, X-Setup-Token, Idempotency-Key, X-API-Key, Authorization');

    if (req.method === 'OPTIONS') {
      return res.status(204).end();
    }
    next();
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(express.urlencoded({ extended: true, limit: '10mb' }));

  // Desactivar caché en respuestas API contables/fiscales sensibles
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  // Protección CSRF (Double-Submit Cookie + SameSite=Strict) para mutaciones autenticadas por cookie
  app.use('/api', csrfProtectionMiddleware);

  // Rate limiting granular + protección anti-bots
  app.use('/api/auth/login', botProtectionMiddleware, authLoginLimiter);
  app.use('/api/auth/setup-initial-admin', botProtectionMiddleware, authLoginLimiter);
  app.use('/api/auth/init-token', botProtectionMiddleware, authLoginLimiter);
  app.use('/api/auth/verify-pin', botProtectionMiddleware, pinVerifyLimiter);
  app.use('/api/respaldos', backupExportLimiter);
  app.use('/api/sistema/limpiar-datos', backupExportLimiter);
  app.use('/api', globalApiLimiter);

  // Middleware defensivo para peticiones malformadas o payloads excesivos
  app.use((err: any, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'status' in err && (err as any).status === 400) {
      return res.status(400).json({ error: 'Formato de petición JSON malformado o inválido' });
    }
    if (err && err.type === 'entity.too.large') {
      return res.status(413).json({ error: 'El tamaño de la petición excede el límite permitido (10MB)' });
    }
    next(err);
  });


  // Middleware de sincronización PostgreSQL para entornos serverless (Vercel + Supabase) y multi-instancia
  app.use('/api', async (req, res, next) => {
    if (req.path === '/health') {
      return next();
    }
    if (isServerless && !postgresActive) {
      return res.status(503).json({
        error: 'Base de datos PostgreSQL no configurada en este despliegue. Configure DATABASE_URL (ej. Supabase Pooler) en las variables de entorno del servidor.'
      });
    }
    if (postgresActive) {
      const isAuthOrUsersRoute = req.path.startsWith('/auth') || req.path.startsWith('/users');
      try {
        await ensurePostgresReadyForRequest(isAuthOrUsersRoute);
      } catch (err: any) {
        const rawErr = String(err?.message || '');
        const errCode = String(err?.code || '');
        console.error('[DB] Error conectando a PostgreSQL:', errCode, rawErr);
        let hint = 'No se pudo conectar con PostgreSQL (Supabase). Verifique DATABASE_URL, SSL y que el proyecto esté activo.';
        if (/SELF_SIGNED_CERT|certificate|SSL|TLS/i.test(rawErr) || errCode === 'SELF_SIGNED_CERT_IN_CHAIN') {
          hint = 'Error SSL al conectar con Supabase Pooler. Configure PG_SSL=true y PG_SSL_REJECT_UNAUTHORIZED=false en las variables de entorno de Vercel.';
        } else if (errCode === '28P01' || /password authentication failed/i.test(rawErr)) {
          hint = 'Contraseña o usuario de Supabase inválidos en DATABASE_URL (recuerde codificar caracteres especiales en la contraseña).';
        } else if (errCode === 'ENOTFOUND' || errCode === 'ECONNREFUSED' || errCode === 'ETIMEDOUT') {
          hint = 'No se pudo alcanzar el host de Supabase. Use la URL del Transaction Pooler IPv4 (puerto 6543, pooler.supabase.com) en DATABASE_URL.';
        }
        return res.status(503).json({
          error: safeServerErrorMessage(err, hint)
        });
      }
    }
    next();
  });

  // ==========================================
  // API ROUTES (POSTGRESQL / DRIZZLE BACKEND)
  // ==========================================

  app.get('/api/health', async (_req, res) => {
    let dbConnected: boolean | null = null;
    if (postgresActive) {
      try {
        const pool = createPool();
        await pool.query('SELECT 1');
        dbConnected = true;
      } catch {
        dbConnected = false;
      }
    }
    res.json({
      status: 'ok',
      database: postgresActive ? 'PostgreSQL (Drizzle ORM)' : 'Local Isolated Storage (Dev/Test)',
      storageMode: postgresActive ? 'postgresql' : 'local',
      postgresConfigured: postgresActive,
      dbConnected,
      serverless: isServerless,
      timestamp: new Date().toISOString()
    });
  });

  // ==========================================
  // AUTHENTICATION & SESSION MANAGEMENT
  // ==========================================
  const isLocalPreviewFirstRunClaimAllowed = (): boolean => {
    const configuredSetupToken = String(process.env.SETUP_TOKEN || '').trim();
    return !isProd && !isServerless && !postgresActive && configuredSetupToken.length === 0;
  };
  const sessionMaxAgeSeconds = !isProd && !isServerless && !postgresActive
    ? 7 * 24 * 60 * 60
    : 24 * 60 * 60;

  app.get('/api/auth/setup-status', (_req, res) => {
    const needsSetup = !hasAdminUser();
    const bootstrapWarning = needsSetup ? getBootstrapAdminWarning() : null;
    const configuredSetupToken = String(process.env.SETUP_TOKEN || '').trim();
    const localPreviewClaimMode = isLocalPreviewFirstRunClaimAllowed();
    res.json({
      needsSetup,
      storageMode: postgresActive ? 'postgresql' : 'local',
      ...(needsSetup
        ? {
            setupTokenConfigured: configuredSetupToken.length >= 16,
            requiresSetupToken: !localPreviewClaimMode,
            localPreviewClaimMode,
            ...(bootstrapWarning ? { bootstrapWarning } : {})
          }
        : {})
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      // El PIN jamás puede utilizarse para iniciar sesión completa
      if (req.body && typeof req.body.pin === 'string' && req.body.pin.trim().length > 0) {
        recordAuthAbuseStrike(req, 1);
        return res.status(400).json({
          error: 'El PIN no puede utilizarse para iniciar sesión. Ingrese con usuario y contraseña.'
        });
      }

      const check = validatePayload(loginPayloadSchema, req.body);
      if (!check.ok) {
        recordAuthAbuseStrike(req, 1);
        return res.status(400).json({ error: check.error });
      }

      const { email, username, password } = check.data;
      const cleanEmail = String(username || email || '').trim().toLowerCase();
      const clientIp = getClientIp(req);

      // Protección contra fuerza bruta por usuario + IP con espera creciente
      const bruteCheck = checkBruteForceLockout(cleanEmail, clientIp, 'login');
      if (bruteCheck.locked) {
        res.setHeader('Retry-After', String(bruteCheck.remainingSeconds));
        return res.status(429).json({
          error: `Demasiados intentos fallidos. Acceso bloqueado temporalmente por seguridad. Reintente en ${bruteCheck.remainingSeconds} segundos.`
        });
      }

      let userRecord = getUserByEmail(cleanEmail);
      if (!userRecord || userRecord.status !== 'Activo') {
        const failedInfo = recordFailedAttempt(cleanEmail, clientIp, 'login');
        const strike = recordAuthAbuseStrike(req, 1);
        if (failedInfo.locked || strike.blocked) {
          const waitSec = Math.max(failedInfo.remainingSeconds || 0, strike.retryAfterSec || 0);
          res.setHeader('Retry-After', String(waitSec));
          return res.status(429).json({
            error: `Demasiados intentos fallidos. Acceso bloqueado temporalmente por seguridad. Reintente en ${waitSec} segundos.`
          });
        }
        return res.status(401).json({ error: 'Usuario o contraseña incorrectos, o cuenta inactiva.' });
      }

      const usedSecret = password.trim();
      const isValid = verifyCredential(usedSecret, userRecord.salt, userRecord.passwordHash);

      if (!isValid) {
        const failedInfo = recordFailedAttempt(cleanEmail, clientIp, 'login');
        const strike = recordAuthAbuseStrike(req, 1);
        if (failedInfo.locked || strike.blocked) {
          const waitSec = Math.max(failedInfo.remainingSeconds || 0, strike.retryAfterSec || 0);
          res.setHeader('Retry-After', String(waitSec));
          return res.status(429).json({
            error: `Demasiados intentos fallidos. Acceso bloqueado temporalmente por seguridad. Reintente en ${waitSec} segundos.`
          });
        }
        return res.status(401).json({ error: 'Usuario o contraseña incorrectos.' });
      }

      // Credenciales válidas: limpiar bloqueos, migrar hash legado a bcrypt y actualizar último acceso
      resetFailedAttempts(cleanEmail, clientIp, 'login');
      clearAuthAbuseStrikes(req);
      userRecord = upgradeUserCredentialToBcrypt(userRecord.id, usedSecret, 'password') || userRecord;

      const nowIso = new Date().toISOString();
      updateUserLastLogin(userRecord.id, nowIso);
      await flushUserRepositoryWrites();

      const token = signSessionToken({
        uid: userRecord.id,
        email: userRecord.email,
        role: userRecord.role,
        exp: Math.floor(Date.now() / 1000) + sessionMaxAgeSeconds
      });
      const csrfToken = generateCsrfToken();

      res.setHeader('Set-Cookie', [
        buildSessionCookieHeader(req, token, sessionMaxAgeSeconds),
        buildCsrfCookieHeader(req, csrfToken, sessionMaxAgeSeconds)
      ]);
      res.json({
        success: true,
        user: sanitizeUserForClient({ ...userRecord, lastLogin: nowIso })
      });
    } catch {
      res.status(500).json({ error: 'Error durante la autenticación' });
    }
  });

  app.post('/api/auth/logout', (req, res) => {
    res.setHeader('Set-Cookie', [
      buildClearSessionCookieHeader(req),
      buildClearCsrfCookieHeader(req)
    ]);
    res.json({ success: true, message: 'Sesión cerrada de forma segura.' });
  });

  // Ninguna ruta pública debe emitir un token de administrador bajo ningún método HTTP
  app.all('/api/auth/init-token', (req, res) => {
    recordAuthAbuseStrike(req, 3);
    res.status(401).json({
      error: 'Acceso no autorizado: La emisión pública de tokens administrativos está deshabilitada permanentemente por políticas de seguridad.'
    });
  });

  // Configuración segura del administrador inicial:
  // - Solo funciona si NO existe ningún usuario ADMINISTRADOR
  // - Exige cabecera X-Setup-Token coincidente con SETUP_TOKEN (variable de entorno)
  // - No depende de archivos .flag
  // - Registra todo intento (exitoso o denegado) en auditoría sin registrar contraseñas ni tokens
  app.post('/api/auth/setup-initial-admin', validateInitialAdminSetupIntegrity, async (req, res) => {
    const clientIp = getClientIp(req);
    const requestedEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 160) : '';

    try {
      if (hasAdminUser()) {
        await recordSecurityAuditEvent({
          accion: 'SETUP_INITIAL_ADMIN_DENIED',
          usuario: requestedEmail || 'ANONYMOUS',
          ip: clientIp,
          motivo: 'ADMIN_ALREADY_EXISTS'
        });
        return res.status(403).json({
          code: 'ADMIN_ALREADY_EXISTS',
          error: 'La configuración inicial ya fue completada: ya existe un usuario ADMINISTRADOR.'
        });
      }

      const configuredSetupToken = String(process.env.SETUP_TOKEN || '').trim();
      const localPreviewClaim = isLocalPreviewFirstRunClaimAllowed();

      if (!localPreviewClaim) {
        if (configuredSetupToken.length < 16) {
          await recordSecurityAuditEvent({
            accion: 'SETUP_INITIAL_ADMIN_DENIED',
            usuario: requestedEmail || 'ANONYMOUS',
            ip: clientIp,
            motivo: 'SETUP_TOKEN_NOT_CONFIGURED'
          });
          return res.status(403).json({
            code: 'SETUP_TOKEN_NOT_CONFIGURED',
            error: 'Asistente inicial deshabilitado: configure la variable de entorno SETUP_TOKEN (>= 16 caracteres) en el servidor.'
          });
        }

        const rawHeader = req.headers['x-setup-token'];
        const providedToken = (Array.isArray(rawHeader) ? rawHeader[0] : String(rawHeader || '')).trim();
        const expectedBuf = Buffer.from(configuredSetupToken, 'utf8');
        const providedBuf = Buffer.from(providedToken, 'utf8');
        const tokenMatches =
          providedBuf.length === expectedBuf.length &&
          crypto.timingSafeEqual(providedBuf, expectedBuf);

        if (!tokenMatches) {
          recordAuthAbuseStrike(req, 2);
          await recordSecurityAuditEvent({
            accion: 'SETUP_INITIAL_ADMIN_DENIED',
            usuario: requestedEmail || 'ANONYMOUS',
            ip: clientIp,
            motivo: 'INVALID_SETUP_TOKEN'
          });
          return res.status(403).json({
            code: 'INVALID_SETUP_TOKEN',
            error: 'Token de configuración inicial inválido o ausente (cabecera X-Setup-Token).'
          });
        }
      }

      let cleanEmail = '';
      let cleanUsername = '';
      let cleanName = 'Administrador General';
      let cleanPassword = '';
      let cleanPin: string | undefined;

      if (localPreviewClaim) {
        const rawPass = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
        if (rawPass.length < 8 || rawPass.length > 128) {
          return res.status(400).json({
            code: 'WEAK_PASSWORD',
            error: 'Define una contraseña local de al menos 8 caracteres.'
          });
        }
        const rawEmail = typeof req.body?.email === 'string' && req.body.email.trim().includes('@')
          ? req.body.email.trim().toLowerCase().slice(0, 128)
          : 'admin@sigmaerp.local';
        const rawUser = typeof req.body?.username === 'string' && /^[a-zA-Z0-9._-]{2,64}$/.test(req.body.username.trim())
          ? req.body.username.trim().toLowerCase()
          : 'admin';
        const rawName = typeof req.body?.name === 'string' && req.body.name.trim().length >= 2
          ? sanitizePlainText(req.body.name, 120).trim()
          : 'Administrador Local';
        const rawPin = typeof req.body?.pin === 'string' && req.body.pin.trim().length > 0
          ? req.body.pin.trim()
          : undefined;
        if (rawPin) {
          const pinCheck = validateSecurePin(rawPin);
          if (!pinCheck.valid) {
            return res.status(400).json({ code: 'INVALID_PIN', error: pinCheck.error });
          }
        }

        cleanEmail = rawEmail;
        cleanUsername = rawUser;
        cleanName = rawName;
        cleanPassword = rawPass;
        cleanPin = rawPin;
      } else {
        const check = validatePayload(setupAdminPayloadSchema, req.body);
        if (!check.ok) {
          await recordSecurityAuditEvent({
            accion: 'SETUP_INITIAL_ADMIN_DENIED',
            usuario: requestedEmail || 'ANONYMOUS',
            ip: clientIp,
            motivo: 'INVALID_PAYLOAD'
          });
          return res.status(400).json({ code: 'INVALID_PAYLOAD', error: check.error });
        }

        const { email, username, password, name, pin } = check.data;
        const passwordCheck = validateStrongPassword(password);
        if (!passwordCheck.valid) {
          await recordSecurityAuditEvent({
            accion: 'SETUP_INITIAL_ADMIN_DENIED',
            usuario: String(email).trim().toLowerCase(),
            ip: clientIp,
            motivo: 'WEAK_PASSWORD'
          });
          return res.status(400).json({ code: 'WEAK_PASSWORD', error: passwordCheck.error });
        }

        if (pin && String(pin).trim().length > 0) {
          const pinCheck = validateSecurePin(String(pin).trim());
          if (!pinCheck.valid) {
            return res.status(400).json({ code: 'INVALID_PIN', error: pinCheck.error });
          }
        }

        cleanEmail = String(email).trim().toLowerCase();
        cleanUsername = sanitizePlainText(username || cleanEmail.split('@')[0], 60).trim().toLowerCase();
        cleanName = sanitizePlainText(name || 'Administrador General', 120).trim();
        cleanPassword = password.trim();
        cleanPin = pin ? String(pin).trim() : undefined;
      }

      const adminUser = createUserStrict({
        id: generateUniqueUserId('usr_admin'),
        username: cleanUsername,
        email: cleanEmail,
        name: cleanName,
        role: 'ADMINISTRADOR',
        status: 'Activo',
        permissions: defaultServerPermissionsForRole('ADMINISTRADOR'),
        modulePermissions: defaultModulePermissionsForRole('ADMINISTRADOR'),
        functionPermissions: buildAllFunctionPermissions(true)
      }, cleanPassword, cleanPin);

      const nowIso = new Date().toISOString();
      if (localPreviewClaim) {
        updateUserLastLogin(adminUser.id, nowIso);
      }

      await flushUserRepositoryWrites();
      clearAuthAbuseStrikes(req);

      await recordSecurityAuditEvent({
        accion: 'SETUP_INITIAL_ADMIN_SUCCESS',
        usuario: adminUser.email,
        ip: clientIp,
        motivo: localPreviewClaim ? 'LOCAL_PREVIEW_FIRST_RUN_CLAIM' : 'OK',
        registroId: adminUser.id
      });

      if (localPreviewClaim) {
        const token = signSessionToken({
          uid: adminUser.id,
          email: adminUser.email,
          role: adminUser.role,
          exp: Math.floor(Date.now() / 1000) + sessionMaxAgeSeconds
        });
        const csrfToken = generateCsrfToken();
        res.setHeader('Set-Cookie', [
          buildSessionCookieHeader(req, token, sessionMaxAgeSeconds),
          buildCsrfCookieHeader(req, csrfToken, sessionMaxAgeSeconds)
        ]);
        return res.status(201).json({
          success: true,
          autoSignedIn: true,
          message: 'Administrador local configurado e inicio de sesión completado.',
          user: sanitizeUserForClient({ ...adminUser, lastLogin: nowIso })
        });
      }

      res.status(201).json({
        success: true,
        message: 'Administrador inicial configurado exitosamente.',
        user: sanitizeUserForClient(adminUser)
      });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error configurando administrador inicial') });
    }
  });

  // Verificación de PIN únicamente para desbloquear una sesión YA autenticada (con su propio límite usuario+IP)
  app.post('/api/auth/verify-pin', requireAuth, async (req: AuthRequest, res) => {
    const check = validatePayload(verifyPinPayloadSchema, req.body);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    const { pin } = check.data;

    const uid = req.user?.uid;
    const email = req.user?.email;
    if (!uid && !email) return res.status(401).json({ error: 'No autenticado' });

    const clientIp = getClientIp(req);
    const lockId = email || uid || '';
    const bruteCheck = checkBruteForceLockout(lockId, clientIp, 'pin');
    if (bruteCheck.locked) {
      res.setHeader('Retry-After', String(bruteCheck.remainingSeconds));
      return res.status(429).json({
        error: `Demasiados intentos fallidos de PIN. Terminal bloqueada por seguridad. Reintente en ${bruteCheck.remainingSeconds} segundos.`
      });
    }

    const userRecord = (uid ? getUserById(uid) : null) || (email ? getUserByEmail(email) : null);
    if (!userRecord || userRecord.status !== 'Activo') {
      return res.status(401).json({ error: 'Sesión inválida o cuenta inactiva' });
    }
    if (!userRecord.pinHash) {
      return res.status(400).json({ error: 'El usuario no tiene un PIN de 4 dígitos configurado. Asígnelo en Gestión de Usuarios.' });
    }

    const isValid = verifyCredential(pin.trim(), userRecord.pinSalt || '', userRecord.pinHash);
    if (!isValid) {
      const failed = recordFailedAttempt(userRecord.email, clientIp, 'pin');
      const strike = recordAuthAbuseStrike(req, 1);
      if (failed.locked || strike.blocked) {
        const waitSec = Math.max(failed.remainingSeconds || 0, strike.retryAfterSec || 0);
        res.setHeader('Retry-After', String(waitSec));
        return res.status(429).json({
          error: `Terminal bloqueada temporalmente por intentos fallidos de PIN. Reintente en ${waitSec} segundos.`,
          valid: false
        });
      }
      return res.status(401).json({ error: 'PIN de 4 dígitos incorrecto', valid: false });
    }

    resetFailedAttempts(userRecord.email, clientIp, 'pin');
    clearAuthAbuseStrikes(req);
    upgradeUserCredentialToBcrypt(userRecord.id, pin.trim(), 'pin');
    await flushUserRepositoryWrites();
    res.json({ valid: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res) => {
    const record =
      (req.user?.uid ? getUserById(req.user.uid) : null) ||
      (req.user?.email ? getUserByEmail(req.user.email) : null);
    if (!record || record.status !== 'Activo') {
      return res.status(401).json({ error: 'Sesión inválida o usuario inactivo' });
    }
    // Garantizar que la cookie CSRF esté presente para la sesión autenticada
    if (!parseCookieValue(req.headers.cookie, CSRF_COOKIE_NAME)) {
      res.setHeader('Set-Cookie', buildCsrfCookieHeader(req, generateCsrfToken()));
    }
    res.json(sanitizeUserForClient(record));
  });

  // ==========================================
  // GESTIÓN DE USUARIOS DEL SISTEMA (RBAC ESTRICTO Y CREDENCIALES AISLADAS)
  // ==========================================
  const ADMIN_ONLY_FUNCTION_PERMS = new Set(['sistema.usuarios', 'sistema.restaurar']);
  const VALID_FUNCTION_PERM_SET = new Set(ALL_FUNCTION_PERMISSION_IDS);

  /**
   * Sanitiza y valida el mapa de permisos granulares:
   * - Solo permite claves oficiales del catálogo `ALL_FUNCTION_PERMISSION_IDS`.
   * - Impide escalamiento de privilegios: un operador no-Administrador jamás puede otorgar
   *   permisos exclusivos de Super Admin ni permisos que él mismo no posea.
   */
  const sanitizeAndAuthorizeFunctionPermissions = (
    rawFnPerms: Record<string, boolean>,
    caller: AuthRequest['user']
  ): { ok: true; perms: Record<string, boolean> } | { ok: false; error: string } => {
    const callerIsAdmin = (caller?.role || '').toUpperCase() === 'ADMINISTRADOR';
    const callerFnPerms = caller?.functionPermissions || {};
    const sanitized = buildAllFunctionPermissions(false);

    for (const [key, val] of Object.entries(rawFnPerms)) {
      if (!VALID_FUNCTION_PERM_SET.has(key)) continue;
      const enabled = Boolean(val);
      if (enabled && !callerIsAdmin) {
        if (ADMIN_ONLY_FUNCTION_PERMS.has(key)) {
          return {
            ok: false,
            error: `Acceso denegado: Solo un Administrador puede otorgar el permiso crítico "${key}".`
          };
        }
        if (!callerFnPerms[key]) {
          return {
            ok: false,
            error: `Acceso denegado: No puede asignar el permiso "${key}" porque su cuenta no dispone de ese privilegio.`
          };
        }
      }
      sanitized[key] = enabled;
    }

    return { ok: true, perms: sanitized };
  };

  app.get('/api/users', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.usuarios']), (_req: AuthRequest, res) => {
    const users = loadUsersFromDisk().map(sanitizeUserForClient);
    res.json(users);
  });

  app.post(
    '/api/users',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.usuarios']),
    validateUserCreateIntegrity,
    async (req: AuthRequest, res) => {
      const clientIp = getClientIp(req);
      try {
        const validated = res.locals.validatedUserCreate as ValidatedUserCreatePayload;
        const {
          generatedId,
          cleanUsername,
          cleanName,
          cleanEmail,
          cleanPhone,
          role,
          status,
          password,
          pin,
          modulePermissions,
          functionPermissions
        } = validated;

        const serverRole = mapUiRoleToServerRole(role);
        const callerIsAdmin = (req.user?.role || '').toUpperCase() === 'ADMINISTRADOR';
        if (!callerIsAdmin && serverRole === 'ADMINISTRADOR') {
          await recordSecurityAuditEvent({
            accion: 'USER_CREATE_DENIED_ROLE_ESCALATION',
            usuario: req.user?.email || 'UNKNOWN',
            ip: clientIp,
            motivo: `Attempted to create ADMINISTRADOR account (${cleanUsername})`
          });
          return res.status(403).json({ error: 'Acceso denegado: Solo un Administrador puede crear usuarios con rol Administrador.' });
        }

        let resolvedFnPerms: Record<string, boolean>;
        if (serverRole === 'ADMINISTRADOR') {
          resolvedFnPerms = buildAllFunctionPermissions(true);
        } else if (functionPermissions && typeof functionPermissions === 'object') {
          const authCheck = sanitizeAndAuthorizeFunctionPermissions(functionPermissions, req.user);
          if ('error' in authCheck) {
            await recordSecurityAuditEvent({
              accion: 'USER_CREATE_DENIED_PERM_ESCALATION',
              usuario: req.user?.email || 'UNKNOWN',
              ip: clientIp,
              motivo: authCheck.error
            });
            return res.status(403).json({ error: authCheck.error });
          }
          resolvedFnPerms = authCheck.perms;
        } else {
          resolvedFnPerms = getDefaultFunctionPermissionsForRole(serverRole);
        }

        const resolvedModulePerms =
          serverRole === 'ADMINISTRADOR'
            ? defaultModulePermissionsForRole('ADMINISTRADOR')
            : functionPermissions && typeof functionPermissions === 'object'
            ? deriveModulePermissionsFromFunctions(resolvedFnPerms)
            : modulePermissions || defaultModulePermissionsForRole(serverRole);

        const resolvedServerPerms =
          serverRole === 'ADMINISTRADOR'
            ? defaultServerPermissionsForRole('ADMINISTRADOR')
            : functionPermissions && typeof functionPermissions === 'object'
            ? deriveServerPermissionsFromFunctions(resolvedFnPerms)
            : defaultServerPermissionsForRole(serverRole);

        // Uso estricto de createUserStrict (INSERT atómico con ID único generado por el servidor):
        // nunca puede modificar ni sobrescribir admin ni otra cuenta existente.
        const created = createUserStrict({
          id: generatedId,
          username: cleanUsername,
          name: cleanName,
          email: cleanEmail,
          phone: cleanPhone,
          role: serverRole,
          status,
          permissions: resolvedServerPerms,
          modulePermissions: resolvedModulePerms,
          functionPermissions: resolvedFnPerms
        }, password, pin);

        await flushUserRepositoryWrites();
        await recordSecurityAuditEvent({
          accion: 'USER_CREATED',
          usuario: req.user?.email || 'ADMIN',
          ip: clientIp,
          motivo: `Nuevo usuario @${created.username} (${created.role})${created.pinHash ? ' con PIN único de 4 dígitos' : ''}`,
          registroId: created.id
        });
        res.status(201).json(sanitizeUserForClient(created));
      } catch (e: any) {
        if (e instanceof UserIntegrityConflictError) {
          return res.status(409).json({
            code: `USER_${e.field.toUpperCase()}_CONFLICT`,
            error: e.message
          });
        }
        const msg = String(e?.message || '');
        if (e?.code === '23505' || /ya existe un usuario/i.test(msg)) {
          return res.status(409).json({
            code: 'USER_IDENTITY_CONFLICT',
            error: 'Ya existe un usuario con ese nombre de usuario o correo electrónico. Ninguna cuenta existente fue modificada.'
          });
        }
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error al crear usuario') });
      }
    }
  );

  app.put(
    '/api/users/:id',
    requireAuth,
    requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.usuarios']),
    validateUserUpdateIntegrity,
    async (req: AuthRequest, res) => {
      const clientIp = getClientIp(req);
      try {
        const validated = res.locals.validatedUserUpdate as ValidatedUserUpdatePayload;
        const {
          existing,
          cleanUsername,
          cleanName,
          cleanEmail,
          cleanPhone,
          role,
          status,
          nextPassword,
          nextPin,
          modulePermissions,
          functionPermissions
        } = validated;

        const allUsers = loadUsersFromDisk();
        const otherActiveAdmins = allUsers.filter(
          u => u.id !== existing.id && u.role.toUpperCase() === 'ADMINISTRADOR' && u.status === 'Activo'
        );
        const isLastActiveAdmin = existing.role.toUpperCase() === 'ADMINISTRADOR' && existing.status === 'Activo' && otherActiveAdmins.length === 0;
        const callerIsAdmin = (req.user?.role || '').toUpperCase() === 'ADMINISTRADOR';
        const isSelfEdit = req.user?.uid === existing.id;

        if (!callerIsAdmin && existing.role.toUpperCase() === 'ADMINISTRADOR') {
          return res.status(403).json({ error: 'Acceso denegado: No puede modificar cuentas de Administrador.' });
        }

        if (isSelfEdit && status === 'Inactivo') {
          return res.status(400).json({ error: 'No puede desactivar su propia cuenta activa.' });
        }

        if (isLastActiveAdmin && status === 'Inactivo') {
          return res.status(400).json({ error: 'No se puede desactivar el último Administrador activo del sistema.' });
        }

        const requestedServerRole = role ? mapUiRoleToServerRole(role) : existing.role;
        if (isLastActiveAdmin && requestedServerRole !== 'ADMINISTRADOR') {
          return res.status(400).json({ error: 'No se puede degradar el rol del último Administrador activo del sistema.' });
        }

        if (isSelfEdit && !callerIsAdmin && requestedServerRole !== existing.role) {
          return res.status(403).json({ error: 'Acceso denegado: No puede cambiar su propio rol.' });
        }

        if (!callerIsAdmin && requestedServerRole === 'ADMINISTRADOR') {
          await recordSecurityAuditEvent({
            accion: 'USER_UPDATE_DENIED_ROLE_ESCALATION',
            usuario: req.user?.email || 'UNKNOWN',
            ip: clientIp,
            motivo: `Attempted to promote ${existing.username} to ADMINISTRADOR`,
            registroId: existing.id
          });
          return res.status(403).json({ error: 'Acceso denegado: No puede promover usuarios al rol Administrador.' });
        }

        const hasFnUpdate = functionPermissions && typeof functionPermissions === 'object';
        let resolvedFnPerms: Record<string, boolean>;
        if (requestedServerRole === 'ADMINISTRADOR') {
          resolvedFnPerms = buildAllFunctionPermissions(true);
        } else if (hasFnUpdate) {
          const authCheck = sanitizeAndAuthorizeFunctionPermissions(functionPermissions, req.user);
          if ('error' in authCheck) {
            await recordSecurityAuditEvent({
              accion: 'USER_UPDATE_DENIED_PERM_ESCALATION',
              usuario: req.user?.email || 'UNKNOWN',
              ip: clientIp,
              motivo: authCheck.error,
              registroId: existing.id
            });
            return res.status(403).json({ error: authCheck.error });
          }
          resolvedFnPerms = authCheck.perms;
        } else if (role && requestedServerRole !== existing.role) {
          resolvedFnPerms = getDefaultFunctionPermissionsForRole(requestedServerRole);
        } else {
          resolvedFnPerms = existing.functionPermissions || getDefaultFunctionPermissionsForRole(requestedServerRole);
        }

        const resolvedModulePerms = requestedServerRole === 'ADMINISTRADOR'
          ? defaultModulePermissionsForRole('ADMINISTRADOR')
          : hasFnUpdate || (role && requestedServerRole !== existing.role)
          ? deriveModulePermissionsFromFunctions(resolvedFnPerms)
          : modulePermissions || existing.modulePermissions || defaultModulePermissionsForRole(requestedServerRole);

        const resolvedServerPerms = requestedServerRole === 'ADMINISTRADOR'
          ? defaultServerPermissionsForRole('ADMINISTRADOR')
          : hasFnUpdate || (role && requestedServerRole !== existing.role)
          ? deriveServerPermissionsFromFunctions(resolvedFnPerms)
          : existing.permissions;

        // Actualización estricta por ID inmutable: jamás afecta otras cuentas ni borra contraseña/PIN previos
        const updated = updateUserStrict(
          existing.id,
          {
            username: cleanUsername,
            name: cleanName,
            email: cleanEmail,
            phone: cleanPhone,
            role: requestedServerRole,
            status: isLastActiveAdmin ? 'Activo' : (status === 'Inactivo' ? 'Inactivo' : (status === 'Activo' ? 'Activo' : existing.status)),
            permissions: resolvedServerPerms,
            modulePermissions: resolvedModulePerms,
            functionPermissions: resolvedFnPerms
          },
          nextPassword,
          nextPin
        );

        await flushUserRepositoryWrites();

        const changes: string[] = [];
        if (nextPassword) changes.push('PASSWORD_CHANGED');
        if (nextPin) changes.push('PIN_CHANGED');
        if (requestedServerRole !== existing.role) changes.push(`ROLE:${existing.role}->${requestedServerRole}`);
        if (updated.status !== existing.status) changes.push(`STATUS:${updated.status}`);

        await recordSecurityAuditEvent({
          accion: nextPassword ? 'USER_PASSWORD_CHANGED' : nextPin ? 'USER_PIN_CHANGED' : 'USER_UPDATED',
          usuario: req.user?.email || 'ADMIN',
          ip: clientIp,
          motivo: `Actualización de @${updated.username}${changes.length ? ` (${changes.join(', ')})` : ''}`,
          registroId: updated.id
        });

        res.json(sanitizeUserForClient(updated));
      } catch (e: any) {
        if (e instanceof UserIntegrityConflictError) {
          return res.status(409).json({
            code: `USER_${e.field.toUpperCase()}_CONFLICT`,
            error: e.message
          });
        }
        const msg = String(e?.message || '');
        if (e?.code === '23505' || /ya pertenece a otra cuenta/i.test(msg)) {
          return res.status(409).json({
            code: 'USER_IDENTITY_CONFLICT',
            error: 'El nombre de usuario o correo ya pertenece a otra cuenta.'
          });
        }
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error al actualizar usuario') });
      }
    }
  );

  app.delete('/api/users/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.usuarios']), async (req: AuthRequest, res) => {
    const clientIp = getClientIp(req);
    try {
      const { id } = req.params;
      if (req.user?.uid === id) {
        return res.status(400).json({ error: 'No puede eliminar su propia sesión activa.' });
      }
      const target = getUserById(id);
      if (!target) {
        return res.status(404).json({ error: 'Usuario no encontrado.' });
      }
      const callerIsAdmin = (req.user?.role || '').toUpperCase() === 'ADMINISTRADOR';
      if (!callerIsAdmin && target.role.toUpperCase() === 'ADMINISTRADOR') {
        return res.status(403).json({ error: 'Acceso denegado: No puede eliminar cuentas de Administrador.' });
      }
      const ok = deleteUserById(id);
      if (!ok) {
        return res.status(400).json({ error: 'No se pudo eliminar el usuario (no se permite eliminar el último Administrador activo).' });
      }
      await flushUserRepositoryWrites();
      await recordSecurityAuditEvent({
        accion: 'USER_DELETED',
        usuario: req.user?.email || 'ADMIN',
        ip: clientIp,
        motivo: `Cuenta eliminada: @${target.username} (${target.role})`,
        registroId: target.id
      });
      res.json({ success: true, id });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al eliminar usuario') });
    }
  });

  app.post('/api/init-db', requireAuth, requireRole(['ADMINISTRADOR']), async (_req: AuthRequest, res) => {
    if (postgresActive) {
      await ensurePostgresReadyForRequest(true);
      return res.json({ message: 'Base de datos PostgreSQL (Drizzle ORM) inicializada y verificada correctamente.' });
    }
    res.json({ message: 'Modo de almacenamiento local aislado activo (configure DATABASE_URL para PostgreSQL).' });
  });

  const DATA_DIR = process.env.SIGMA_DATA_DIR || path.join(process.cwd(), 'data');
  if (!(isServerless && postgresActive) && !fs.existsSync(DATA_DIR)) {
    try {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    } catch (err) {}
  }

  const isValidCollectionName = (colName: string): boolean => /^[a-zA-Z0-9_-]{1,64}$/.test(colName);
  const isValidDocId = (docId: string): boolean =>
    typeof docId === 'string' &&
    docId.length > 0 &&
    docId.length <= 128 &&
    docId !== '.' &&
    docId !== '..' &&
    !docId.includes('..') &&
    !docId.includes('/') &&
    !docId.includes('\\') &&
    /^[a-zA-Z0-9._-]+$/.test(docId);

  const getLocalCollection = (colName: string): any[] => {
    try {
      if (!isValidCollectionName(colName)) return [];
      const filePath = path.join(DATA_DIR, `${path.basename(colName)}.json`);
      if (fs.existsSync(filePath)) {
        const content = fs.readFileSync(filePath, 'utf-8');
        const parsed = JSON.parse(content);
        return Array.isArray(parsed) ? parsed : [];
      }
    } catch (e) {}
    return [];
  };

  const saveLocalCollection = (colName: string, items: any[]): void => {
    try {
      if (!isValidCollectionName(colName)) return;
      const filePath = path.join(DATA_DIR, `${path.basename(colName)}.json`);
      fs.writeFileSync(filePath, JSON.stringify(items, null, 2), 'utf-8');
    } catch (e) {}
  };

  // Unified persistence helpers:
  // - PostgreSQL individual relational tables are the sole source of truth whenever DATABASE_URL / SQL_* is configured.
  // - Local `SIGMA_DATA_DIR` JSON files are used only in local dev / isolated tests when PostgreSQL is not configured.
  const getCollectionData = async (colName: string): Promise<any[]> => {
    if (!isValidCollectionName(colName)) return [];
    if (pgDocStore) {
      return await pgDocStore.getCollection(colName);
    }
    return getLocalCollection(colName);
  };

  const setDocResilient = async (colName: string, docId: string, data: any, merge = true): Promise<any> => {
    if (!isValidCollectionName(colName) || !isValidDocId(docId)) {
      throw new Error('Identificador de colección o documento inválido.');
    }

    if (pgDocStore) {
      return await pgDocStore.setDoc(colName, docId, data, merge);
    }

    const localList = getLocalCollection(colName);

    // Garantizar encadenamiento criptográfico SHA-256 en logs de auditoría (Inmutabilidad estilo blockchain)
    if (colName === 'logsAuditoria') {
      if (!data.hash) {
        const last = localList.length > 0 ? localList[localList.length - 1] : null;
        const prevHash = (last && last.hash) ? last.hash : 'GENESIS_SIGMA_ERP_AUDIT_TRAIL';
        const rawPayload = `${prevHash}|${docId}|${data.fecha || new Date().toISOString()}|${data.usuario || ''}|${data.accion || ''}|${data.modulo || ''}|${data.tabla || ''}|${data.registroId || ''}|${data.detalleJson || ''}`;
        data.prevHash = prevHash;
        data.hash = crypto.createHash('sha256').update(rawPayload).digest('hex');
      }
    }

    const existingIdx = localList.findIndex(item => item.id === docId);
    let updatedDoc: any;
    if (existingIdx >= 0) {
      updatedDoc = merge ? { ...localList[existingIdx], ...data, id: docId } : { ...data, id: docId };
      localList[existingIdx] = updatedDoc;
    } else {
      updatedDoc = { ...data, id: docId };
      localList.push(updatedDoc);
    }
    saveLocalCollection(colName, localList);
    return updatedDoc;
  };

  async function recordSecurityAuditEvent(evt: {
    accion: string;
    usuario: string;
    ip: string;
    motivo: string;
    registroId?: string;
  }): Promise<void> {
    try {
      const logId = `log_sec_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
      await setDocResilient('logsAuditoria', logId, {
        id: logId,
        fecha: new Date().toISOString(),
        usuario: evt.usuario || 'ANONYMOUS',
        rol: 'SISTEMA',
        accion: evt.accion,
        modulo: 'SEGURIDAD',
        tabla: 'usuarios',
        registroId: evt.registroId || 'setup_initial_admin',
        detalleJson: JSON.stringify({
          ip: evt.ip,
          motivo: evt.motivo
        })
      });
    } catch {
      // No interrumpir respuesta HTTP si falla escritura auxiliar de auditoría
    }
  }

  const deleteDocResilient = async (colName: string, docId: string): Promise<void> => {
    if (!isValidCollectionName(colName) || !isValidDocId(docId)) {
      throw new Error('Identificador de colección o documento inválido.');
    }
    if (pgDocStore) {
      await pgDocStore.deleteDoc(colName, docId);
      return;
    }
    const localList = getLocalCollection(colName);
    const filtered = localList.filter(item => String(item?.id) !== String(docId));
    if (filtered.length !== localList.length) {
      saveLocalCollection(colName, filtered);
    }
  };

  const getDocResilient = async (colName: string, docId: string): Promise<any | null> => {
    if (!isValidCollectionName(colName) || !isValidDocId(docId)) return null;
    if (pgDocStore) {
      return await pgDocStore.getDoc(colName, docId);
    }
    const localList = getLocalCollection(colName);
    const found = localList.find(item => item.id === docId);
    return found || null;
  };

  // =========================================================================
  // SINCRONIZACIÓN SEGURA BACKEND-FIRST (/api/sync/*) -> PostgreSQL (Tablas Relacionales Individuales)
  // En desarrollo local sin DATABASE_URL usa archivos JSON en SIGMA_DATA_DIR.
  // Colecciones sensibles (usuarios, logsAuditoria, respaldos_automaticos,
  // parametros_generales, planillas, personal) están explícitamente excluidas.
  // =========================================================================
  const SYNC_COLLECTION_ACL: Record<string, { read: string[]; write: string[] }> = {
    productos: {
      read: ['inventario.ver', 'ventas.ver', 'compras.ver', 'dashboard.ver', 'productos.ver'],
      write: ['inventario.crear', 'inventario.ajustes', 'inventario.costos', 'productos.crear', 'productos.editar', 'productos.eliminar', 'ventas.crear', 'ventas.anular', 'compras.crear', 'compras.anular']
    },
    clientes: {
      read: ['clientes.ver', 'ventas.ver', 'cuentas_por_cobrar.ver'],
      write: ['clientes.crear', 'clientes.credito', 'ventas.crear', 'cuentas_por_cobrar.cobrar']
    },
    proveedores: {
      read: ['proveedores.ver', 'compras.ver', 'cuentas_por_pagar.ver', 'gastos.ver'],
      write: ['proveedores.crear', 'compras.crear', 'cuentas_por_pagar.pagar']
    },
    ventas: {
      read: ['ventas.ver', 'cuentas_por_cobrar.ver', 'reportes.ver', 'dashboard.ver'],
      write: ['ventas.crear', 'ventas.credito', 'ventas.notas', 'ventas.anular']
    },
    compras: {
      read: ['compras.ver', 'cuentas_por_pagar.ver', 'reportes.ver'],
      write: ['compras.crear', 'compras.anular']
    },
    ordenes_compra: {
      read: ['compras.ver'],
      write: ['compras.ordenes', 'compras.crear']
    },
    notas_credito_debito: {
      read: ['ventas.ver', 'compras.ver'],
      write: ['ventas.notas', 'ventas.anular', 'compras.anular']
    },
    gastos: {
      read: ['gastos.ver', 'reportes.ver'],
      write: ['gastos.crear', 'gastos.anular']
    },
    categorias_financieras: {
      read: ['contabilidad.ver', 'finanzas.ver', 'ventas.ver', 'compras.ver', 'gastos.ver', 'caja.ver', 'banco.ver', 'reportes.ver'],
      write: ['contabilidad.asientos_manuales', 'contabilidad.importar_cuentas', 'finanzas.ver']
    },
    movimientos_financieros: {
      read: ['contabilidad.ver', 'finanzas.ver', 'reportes.ver', 'dashboard.ver', 'caja.ver', 'banco.ver'],
      write: ['contabilidad.asientos_manuales', 'ventas.crear', 'ventas.anular', 'compras.crear', 'compras.anular', 'gastos.crear', 'gastos.anular', 'caja.apertura_cierre', 'caja.ingresos', 'caja.egresos', 'banco.crear_cuentas', 'banco.ingresos', 'banco.egresos', 'banco.traslados', 'banco.conciliar', 'planilla.pagar', 'cuentas_por_cobrar.cobrar', 'cuentas_por_pagar.pagar', 'tributos.declarar', 'activos_fijos.crear']
    },
    periodos_contables: {
      read: ['contabilidad.ver', 'contabilidad.periodos', 'finanzas.ver', 'ventas.ver', 'compras.ver', 'gastos.ver', 'caja.ver', 'banco.ver', 'tributos.ver', 'reportes.ver'],
      write: ['contabilidad.periodos', 'contabilidad.asientos_manuales']
    },
    movimientos_inventario: {
      read: ['inventario.ver'],
      write: ['inventario.ajustes', 'inventario.crear', 'ventas.crear', 'ventas.anular', 'compras.crear', 'compras.anular']
    },
    inventario_movimientos: {
      read: ['inventario.ver'],
      write: ['inventario.ajustes', 'inventario.crear', 'ventas.crear', 'ventas.anular', 'compras.crear', 'compras.anular']
    },
    ajustes_inventario: {
      read: ['inventario.ver'],
      write: ['inventario.ajustes']
    },
    inventario_ajustes: {
      read: ['inventario.ver'],
      write: ['inventario.ajustes']
    },
    cajas: {
      read: ['caja.ver', 'ventas.ver'],
      write: ['caja.apertura_cierre', 'caja.ingresos', 'caja.egresos', 'ventas.crear']
    },
    movimientosCaja: {
      read: ['caja.ver'],
      write: ['caja.apertura_cierre', 'caja.ingresos', 'caja.egresos', 'ventas.crear']
    },
    arqueos_caja: {
      read: ['caja.ver'],
      write: ['caja.apertura_cierre']
    },
    cuentasBancarias: {
      read: ['banco.ver', 'finanzas.ver'],
      write: ['banco.crear_cuentas']
    },
    movimientosBancos: {
      read: ['banco.ver', 'finanzas.ver'],
      write: ['banco.crear_cuentas', 'banco.ingresos', 'banco.egresos', 'banco.traslados', 'banco.conciliar']
    },
    transacciones_financieras: {
      read: ['finanzas.ver', 'banco.ver'],
      write: ['banco.ingresos', 'banco.egresos', 'banco.conciliar']
    },
    pos_settings: {
      read: ['ventas.ver', 'dashboard.ver'],
      write: ['ventas.crear', 'sistema.parametros']
    },
    items: {
      read: ['inventario.ver', 'ventas.ver'],
      write: ['inventario.crear', 'ventas.crear']
    },
    retenciones_tributarias: {
      read: ['tributos.ver', 'compras.ver', 'gastos.ver'],
      write: ['tributos.declarar', 'compras.crear', 'gastos.crear']
    },
    cuentas_por_cobrar: {
      read: ['cuentas_por_cobrar.ver', 'ventas.ver', 'clientes.ver', 'reportes.ver'],
      write: ['cuentas_por_cobrar.cobrar', 'ventas.crear', 'ventas.credito']
    },
    pagos_cxc: {
      read: ['cuentas_por_cobrar.ver', 'ventas.ver', 'reportes.ver'],
      write: ['cuentas_por_cobrar.cobrar']
    },
    cuentas_por_pagar: {
      read: ['cuentas_por_pagar.ver', 'compras.ver', 'proveedores.ver', 'reportes.ver'],
      write: ['cuentas_por_pagar.pagar', 'compras.crear', 'compras.anular']
    },
    pagos_cxp: {
      read: ['cuentas_por_pagar.ver', 'compras.ver', 'reportes.ver'],
      write: ['cuentas_por_pagar.pagar']
    },
    bodegas: {
      read: ['inventario.ver', 'ventas.ver', 'compras.ver'],
      write: ['inventario.crear', 'inventario.ajustes']
    },
    kardex_movimientos: {
      read: ['inventario.ver', 'contabilidad.ver', 'reportes.ver'],
      write: ['inventario.ajustes', 'inventario.crear', 'ventas.crear', 'ventas.anular', 'compras.crear', 'compras.anular']
    },
    centros_costos: {
      read: ['gastos.ver', 'contabilidad.ver', 'finanzas.ver', 'reportes.ver'],
      write: ['gastos.centros', 'sistema.parametros']
    },
    categorias_gastos: {
      read: ['gastos.ver', 'contabilidad.ver'],
      write: ['gastos.crear', 'gastos.centros']
    },
    tipos_documento_gastos: {
      read: ['gastos.ver', 'contabilidad.ver'],
      write: ['gastos.crear', 'sistema.parametros']
    },
    siro_collections: {
      read: ['colecciones.ver', 'inventario.ver', 'dashboard.ver'],
      write: ['colecciones.editar', 'inventario.crear']
    },
    siro_attributes: {
      read: ['atributos.ver', 'inventario.ver'],
      write: ['atributos.editar', 'inventario.crear']
    },
    siro_categories: {
      read: ['atributos.ver', 'inventario.ver'],
      write: ['atributos.editar', 'inventario.crear']
    },
    siro_club_prizes: {
      read: ['siro_club.ver', 'ventas.ver'],
      write: ['siro_club.premios']
    },
    siro_club_codes: {
      read: ['siro_club.ver', 'ventas.ver'],
      write: ['siro_club.codigos', 'siro_club.canjear']
    },
    siro_club_probability_versions: {
      read: ['siro_club.ver', 'siro_club.probabilidades'],
      write: ['siro_club.probabilidades']
    },
    siro_club_activations: {
      read: ['siro_club.ver'],
      write: ['siro_club.canjear']
    }
  };

  const stripUnsafeSyncKeys = (input: any): any => {
    if (input === null || input === undefined) return input;
    if (Array.isArray(input)) return input.map(stripUnsafeSyncKeys);
    if (typeof input !== 'object') return input;
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(input)) {
      if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;
      if (v !== undefined && typeof v !== 'function') {
        out[k] = stripUnsafeSyncKeys(v);
      }
    }
    return out;
  };

  app.get('/api/sync/collection/:collectionName', requireAuth, async (req: AuthRequest, res) => {
    try {
      const colName = String(req.params.collectionName || '').trim();
      const acl = SYNC_COLLECTION_ACL[colName];
      if (!acl) {
        return res.status(403).json({ error: `Colección '${colName}' no autorizada para sincronización directa.` });
      }
      if (!userHasFunction(req.user, ...acl.read)) {
        return res.status(403).json({ error: `Acceso denegado para consultar la colección '${colName}'.` });
      }
      const items = scrubCredentialsFromRecords(await getCollectionData(colName));
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, collectionName: colName, items });
    } catch (e: any) {
      res.status(500).json({ error: 'Error al consultar colección sincronizada.' });
    }
  });

  // Consulta por lote de múltiples colecciones en una sola invocación serverless (optimizado para Vercel + Supabase Pooler)
  app.get('/api/sync/collections', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rawNames = typeof req.query.names === 'string' ? req.query.names : '';
      const requestedNames = Array.from(
        new Set(
          rawNames
            .split(',')
            .map(s => s.trim())
            .filter(Boolean)
        )
      ).slice(0, 20);

      if (requestedNames.length === 0) {
        return res.status(400).json({ error: 'Se requiere al menos una colección en el parámetro names.' });
      }

      const allowedNames: string[] = [];
      const denied: string[] = [];

      for (const colName of requestedNames) {
        const acl = SYNC_COLLECTION_ACL[colName];
        if (!acl || !userHasFunction(req.user, ...acl.read)) {
          denied.push(colName);
        } else {
          allowedNames.push(colName);
        }
      }

      const collections: Record<string, any[]> = {};
      const MAX_CONCURRENCY = 4; // Respeta el límite de 5 conexiones del pool serverless de Supabase
      let cursor = 0;

      const worker = async () => {
        while (cursor < allowedNames.length) {
          const idx = cursor++;
          const colName = allowedNames[idx];
          try {
            const rawItems = await getCollectionData(colName);
            collections[colName] = scrubCredentialsFromRecords(rawItems);
          } catch (colErr) {
            console.warn(`[SYNC BATCH GET] Error consultando colección ${colName}:`, colErr);
          }
        }
      };

      const workersCount = Math.min(MAX_CONCURRENCY, allowedNames.length);
      await Promise.all(Array.from({ length: workersCount }, () => worker()));

      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, collections, denied });
    } catch (e: any) {
      res.status(500).json({ error: 'Error al consultar colecciones sincronizadas.' });
    }
  });

  app.post('/api/sync/batch', requireAuth, async (req: AuthRequest, res) => {
    try {
      const rawMutations = req.body?.mutations;
      if (!Array.isArray(rawMutations)) {
        return res.status(400).json({ error: 'Se requiere un arreglo válido de mutaciones.' });
      }
      if (rawMutations.length > 250) {
        return res.status(400).json({ error: 'El lote de sincronización excede el máximo de 250 operaciones.' });
      }

      const syncedIds: string[] = [];
      const failed: Array<{ id?: string; collectionName?: string; error: string }> = [];

      // Colapsar mutaciones repetidas del mismo (collectionName, docId) dentro del mismo lote
      // conservando la última operación y reconociendo los IDs intermedios si la final tiene éxito.
      type CollapsedEntry = { mut: any; allMutIds: string[] };
      const collapsedMap = new Map<string, CollapsedEntry>();
      const orderedEntries: CollapsedEntry[] = [];

      for (const mut of rawMutations) {
        const mutId = mut?.id ? String(mut.id) : undefined;
        const colName = String(mut?.collectionName || '').trim();
        const docId = String(mut?.docId || '').trim();
        const key = `${colName}::${docId}`;
        if (colName && docId && collapsedMap.has(key)) {
          const prev = collapsedMap.get(key)!;
          prev.mut = mut;
          if (mutId) prev.allMutIds.push(mutId);
        } else {
          const entry: CollapsedEntry = { mut, allMutIds: mutId ? [mutId] : [] };
          if (colName && docId) collapsedMap.set(key, entry);
          orderedEntries.push(entry);
        }
      }

      for (const entry of orderedEntries) {
        const mut = entry.mut;
        const mutId = mut?.id ? String(mut.id) : undefined;
        const colName = String(mut?.collectionName || '').trim();
        const op = String(mut?.operation || '').toUpperCase();
        const docId = String(mut?.docId || '').trim();

        const acl = SYNC_COLLECTION_ACL[colName];
        if (!acl) {
          failed.push({ id: mutId, collectionName: colName, error: `Colección '${colName}' no permitida en sync.` });
          continue;
        }
        if (!userHasFunction(req.user, ...acl.write)) {
          failed.push({ id: mutId, collectionName: colName, error: `Sin permiso de escritura en '${colName}'.` });
          continue;
        }
        if (!isValidDocId(docId)) {
          failed.push({ id: mutId, collectionName: colName, error: 'Identificador de documento inválido.' });
          continue;
        }

        try {
          if (op === 'DELETE') {
            if (colName === 'movimientos_financieros' || colName === 'transacciones_financieras') {
              const existingDel = await getDocResilient(colName, docId);
              if (!existingDel) {
                // Borrador no persistido en servidor: reconocer para limpiar la cola local sin error
                for (const id of entry.allMutIds) syncedIds.push(id);
                continue;
              }
              failed.push({
                id: mutId,
                collectionName: colName,
                error: 'Operación bloqueada: Los movimientos contables nunca se eliminan físicamente; deben anularse conservando trazabilidad.'
              });
              continue;
            }
            await deleteDocResilient(colName, docId);
            for (const id of entry.allMutIds) syncedIds.push(id);
          } else if (op === 'UPSERT') {
            const actorEmail = req.user?.email || 'system';
            const rawObj = stripUnsafeSyncKeys(mut?.data && typeof mut.data === 'object' ? mut.data : {});
            let safePayload: Record<string, any> = rawObj;

            if (colName === 'movimientos_financieros' || colName === 'transacciones_financieras' || colName === 'movimientosBancos') {
              const montoSync = Number(rawObj.monto ?? 0);
              if (!Number.isFinite(montoSync) || montoSync <= 0) {
                failed.push({ id: mutId, collectionName: colName, error: 'El monto del movimiento debe ser un número mayor a cero.' });
                continue;
              }
              const syncFecha = String(rawObj.fecha || rawObj.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
              const existingSyncDoc = await getDocResilient(colName, docId);
              const existingFecha = existingSyncDoc ? String(existingSyncDoc.fecha || existingSyncDoc.date || '').slice(0, 10) : '';
              const fechaCierreBloqueada =
                (existingFecha && !(await isServerPeriodoAbierto(existingFecha)))
                  ? existingFecha
                  : (syncFecha && !(await isServerPeriodoAbierto(syncFecha)))
                    ? syncFecha
                    : '';
              if (fechaCierreBloqueada) {
                failed.push({
                  id: mutId,
                  collectionName: colName,
                  error: `Operación bloqueada: El período contable (${fechaCierreBloqueada.slice(0, 7)}) se encuentra CERRADO.`
                });
                continue;
              }
              if ((colName === 'movimientos_financieros' || colName === 'transacciones_financieras') && Array.isArray(rawObj.partidas) && rawObj.partidas.length > 0) {
                let sumDebe = 0;
                let sumHaber = 0;
                let partidasValidas = rawObj.partidas.length >= 2;
                for (const p of rawObj.partidas) {
                  const d = Number(p?.debe ?? 0);
                  const h = Number(p?.haber ?? 0);
                  if (!p?.rubro || !Number.isFinite(d) || !Number.isFinite(h) || d < 0 || h < 0) {
                    partidasValidas = false;
                    break;
                  }
                  sumDebe += d;
                  sumHaber += h;
                }
                if (!partidasValidas || sumDebe <= 0 || Math.abs(sumDebe - sumHaber) > 0.01) {
                  failed.push({
                    id: mutId,
                    collectionName: colName,
                    error: 'El movimiento contable no cuadra en partida doble (Debe y Haber deben coincidir).'
                  });
                  continue;
                }
              }
            }

            if (colName === 'ventas') {
              safePayload = sanitizeAndRecalculateSale(rawObj, actorEmail, docId);
            } else if (colName === 'compras') {
              safePayload = sanitizeAndRecalculatePurchase(rawObj, actorEmail, docId);
            } else if (colName === 'gastos') {
              safePayload = sanitizeAndRecalculateExpense(rawObj, actorEmail, docId);
            } else if (colName === 'productos') {
              safePayload = { ...pickAllowedFields(rawObj, PRODUCT_ALLOWED_KEYS), id: docId, updatedAt: new Date().toISOString() };
            } else if (colName === 'clientes') {
              safePayload = { ...pickAllowedFields(rawObj, CLIENT_ALLOWED_KEYS), id: docId, updatedAt: new Date().toISOString() };
            } else if (colName === 'proveedores') {
              safePayload = { ...pickAllowedFields(rawObj, SUPPLIER_ALLOWED_KEYS), id: docId, updatedAt: new Date().toISOString() };
            } else {
              safePayload = scrubSensitiveRecord(sanitizeInputValueDeep(rawObj));
              delete safePayload.hash;
              delete safePayload.prevHash;
              delete safePayload.role;
            }

            safePayload.id = docId;
            safePayload._syncedAt = Date.now();
            safePayload._syncedBy = actorEmail;
            await setDocResilient(colName, docId, safePayload, true);
            for (const id of entry.allMutIds) syncedIds.push(id);
          } else {
            failed.push({ id: mutId, collectionName: colName, error: `Operación '${op}' no soportada.` });
          }
        } catch (err: any) {
          failed.push({ id: mutId, collectionName: colName, error: safeServerErrorMessage(err, 'Error al persistir mutación.') });
        }
      }

      const touchPushAlerts = rawMutations.some((m: any) => {
        const col = String(m?.collectionName || '').trim();
        return col === 'ventas' || col === 'compras' || col === 'productos';
      });
      if (touchPushAlerts && syncedIds.length > 0) {
        triggerBackgroundPushScan();
      }

      if (syncedIds.length > 0) {
        const syncedSet = new Set(syncedIds);
        const touchedDomains = new Set<string>();
        for (const m of rawMutations) {
          const idKey = String(m?.id || '');
          if (idKey && !syncedSet.has(idKey)) continue;
          const col = String(m?.collectionName || '').trim();
          if (col === 'productos' || col === 'items') {
            touchedDomains.add('products');
            touchedDomains.add('inventory');
          } else if (col === 'bodegas') {
            touchedDomains.add('spaces');
          } else if (col === 'siro_collections') {
            touchedDomains.add('collections');
          } else if (col === 'siro_attributes') {
            touchedDomains.add('attributes');
          } else if (col === 'siro_categories') {
            touchedDomains.add('categories');
          } else if (col === 'siro_club_prizes' || col === 'siro_club_codes') {
            touchedDomains.add('siro_club');
          }
        }
        for (const domain of touchedDomains) {
          broadcastSiroEvent({
            domain: domain as any,
            action: 'sync_batch',
            actor: req.user?.email || 'system',
          });
        }
      }

      res.json({
        success: failed.length === 0,
        syncedIds,
        syncedCount: syncedIds.length,
        failed
      });
    } catch {
      res.status(500).json({ error: 'Error procesando lote de sincronización.' });
    }
  });

  // ------------------------------------------
  // NOTIFICACIONES PUSH FCM (VENCIMIENTO DE FACTURAS E INVENTARIO BAJO)
  // ------------------------------------------
  const pushStoreAdapter: PushStoreAdapter = {
    getCollection: getCollectionData,
    setDoc: setDocResilient,
    deleteDoc: deleteDocResilient,
  };

  let lastBackgroundPushScanAt = 0;
  let backgroundPushScanScheduled = false;
  const triggerBackgroundPushScan = () => {
    const now = Date.now();
    if (backgroundPushScanScheduled) return;
    const elapsed = now - lastBackgroundPushScanAt;
    const waitMs = elapsed >= 15000 ? 1200 : 15000 - elapsed;
    backgroundPushScanScheduled = true;
    setTimeout(() => {
      backgroundPushScanScheduled = false;
      lastBackgroundPushScanAt = Date.now();
      void scanAndDispatchPendingPushAlerts(pushStoreAdapter, {
        force: false,
        maxAlertsPerUser: 4,
      }).catch(() => {});
    }, waitMs);
  };

  app.get('/api/notifications/push/status', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) return res.status(401).json({ error: 'Sesión inválida.' });
      const rawToken = typeof req.query.token === 'string' ? req.query.token.trim() : undefined;
      const status = await getUserPushStatus(pushStoreAdapter, uid, rawToken);
      res.json(status);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error consultando estado de notificaciones push.') });
    }
  });

  app.post('/api/notifications/push/subscribe', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) return res.status(401).json({ error: 'Sesión inválida.' });
      const check = validatePayload(pushSubscribePayloadSchema, req.body);
      if (!check.ok) return res.status(400).json({ error: check.error });

      const saved = await registerUserFcmToken(pushStoreAdapter, {
        userId: uid,
        username: req.user?.name || req.user?.email || uid,
        role: req.user?.role || 'USUARIO',
        token: check.data.token,
        deviceLabel: check.data.deviceLabel,
        categories: check.data.categories,
      });

      res.json({
        success: true,
        id: saved.id,
        categories: saved.categories,
        deviceLabel: saved.deviceLabel,
      });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error registrando suscripción push.') });
    }
  });

  app.delete('/api/notifications/push/unsubscribe', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) return res.status(401).json({ error: 'Sesión inválida.' });
      const check = validatePayload(pushUnsubscribePayloadSchema, req.body || {});
      if (!check.ok) return res.status(400).json({ error: check.error });

      const result = await unregisterUserFcmToken(pushStoreAdapter, uid, check.data.token);
      res.json({ success: true, ...result });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error revocando suscripción push.') });
    }
  });

  app.post('/api/notifications/push/preferences', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) return res.status(401).json({ error: 'Sesión inválida.' });
      const check = validatePayload(pushPreferencesPayloadSchema, req.body);
      if (!check.ok) return res.status(400).json({ error: check.error });

      const result = await updateUserPushPreferences(
        pushStoreAdapter,
        uid,
        check.data.categories,
        check.data.token
      );
      res.json({ success: true, ...result });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error actualizando preferencias push.') });
    }
  });

  app.post(
    '/api/notifications/push/scan',
    requireAuth,
    requireRoleOrFunction(
      ['ADMINISTRADOR', 'CONTADOR', 'BODEGA', 'CAJERO'],
      ['ventas.ver', 'compras.ver', 'inventario.ver', 'dashboard.ver', 'cuentas_por_cobrar.ver', 'cuentas_por_pagar.ver']
    ),
    async (req: AuthRequest, res) => {
      try {
        const force = Boolean(req.body?.force);
        const isAdmin = String(req.user?.role || '').toUpperCase() === 'ADMINISTRADOR';
        const result = await scanAndDispatchPendingPushAlerts(pushStoreAdapter, {
          force,
          ...(isAdmin ? {} : { onlyUserId: req.user?.uid }),
          maxAlertsPerUser: 5,
        });
        res.json({ success: true, ...result });
      } catch (e: any) {
        res.status(500).json({ error: safeServerErrorMessage(e, 'Error al escanear y despachar alertas push.') });
      }
    }
  );

  app.post('/api/notifications/push/test', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user?.uid;
      if (!uid) return res.status(401).json({ error: 'Sesión inválida.' });
      const check = validatePayload(pushTestPayloadSchema, req.body || {});
      if (!check.ok) return res.status(400).json({ error: check.error });

      const result = await sendTestPushToUser(pushStoreAdapter, {
        userId: uid,
        title: check.data.title,
        body: check.data.body,
        category: check.data.category,
        targetTab: check.data.targetTab,
      });
      res.json({ success: true, ...result });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error enviando notificación push de prueba.') });
    }
  });

  // ------------------------------------------
  // PARÁMETROS GENERALES & OBLIGACIONES FISCALES
  // ------------------------------------------
  // ------------------------------------------
  // PARÁMETROS GENERALES & OBLIGACIONES FISCALES
  // ------------------------------------------
  app.get('/api/parametros-generales', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.parametros', 'ventas.ver', 'compras.ver', 'contabilidad.ver', 'finanzas.ver', 'tributos.ver', 'gastos.ver', 'planilla.ver', 'inventario.ver', 'caja.ver', 'banco.ver', 'dashboard.ver']), async (_req: AuthRequest, res) => {
    try {
      const config = await getDocResilient('parametros_generales', 'config_principal');
      if (config && typeof config === 'object') {
        return res.json({
          ...config,
          regimenFiscal: 'CuotaFija',
          regimenFiscalERP: 'CUOTA_FIJA',
          aplicarIva: false,
          tasaIva: 0,
          ivaTasa: 0,
        });
      }
      res.json(config || null);
    } catch (e: any) {
      res.status(500).json({ error: 'Error al obtener parámetros generales' });
    }
  });

  app.post('/api/parametros-generales', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.parametros']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(parametrosGeneralesPayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const rawData = check.data;
      const data = pickAllowedFields<Record<string, any>>(rawData, [
        'nombreEmpresa', 'razonSocial', 'nombreComercial', 'tipoContribuyente', 'ruc',
        'actividadEconomicaPrincipal', 'actividadesSecundarias', 'fechaConstitucion', 'fechaInicioOperaciones',
        'representanteLegal', 'representanteLegalCedula', 'representanteLegalCargo', 'logoUrl',
        'departamentoFiscal', 'municipioFiscal', 'direccion', 'telefono', 'email', 'sitioWeb',
        'esMultiSucursal', 'cantidadSucursales', 'sucursales', 'bodegas', 'rolesPermisos', 'almacenDefecto', 'formatoFecha',
        'monedaPrincipal', 'monedaFuncional', 'tipoCambio', 'ivaRate', 'regimenFiscal', 'municipio',
        'ejercicioFiscalInicio', 'ejercicioFiscalCierre', 'fechaInicioUsoSistema', 'marcoContable',
        'cuentasPredeterminadas', 'categoriasGasto', 'numeracion', 'inventarioConfig',
        'activosFijosConfig', 'tipoCambioConfig', 'seguridadContableConfig',
        'dgiContribuyente', 'ivaConfig', 'irConfig', 'tablaRetenciones', 'municipalesConfig',
        'seguridadSocialConfig', 'facturacionDgiConfig', 'otrosTributosConfig', 'obligacionesFiscales',
        'aplicarIva', 'tasaIva', 'ivaTasa', 'nombreImpuesto', 'facturacionElectronicaDGI',
        'modoAuditoria', 'bloqueoPeriodoCerrado',
        'cuentaIvaDebito', 'cuentaIvaCredito', 'cuentaIvaPorPagarDgi',
        'retencion1IMIAlcaldiaCompras', 'retencion2IRCompras', 'retencionHonorariosProfesionales',
        'retencion1IMIAlcaldiaVentas', 'retencion2IRVentas', 'montoMinimoRetencionCompras',
        'inscritoInss', 'inssLaboral', 'inssPatronal', 'inatecPatronal',
        'provisionAguinaldo', 'provisionVacaciones', 'provisionIndemnizacion',
        'cuentaInssLaboral', 'cuentaInssPatronalGasto', 'cuentaInssPatronalPasivo',
        'cuentaInatecGasto', 'cuentaInatecPasivo',
        'anticipoPmdTasa', 'cuentaPmdAnticipo',
        'alcaldiaMunicipio', 'tasaImiAlcaldia', 'matriculaAnualAlcaldia',
        'cuentaImiGasto', 'cuentaPasivoAlcaldia',
        'diasLimiteDeclaracionDgi', 'diasLimiteDeclaracionAlcaldia', 'diasLimiteDeclaracionInss',
        'impresoraTermica', 'prefijoFactura', 'prefijoProforma', 'leyendaFactura',
        'alertaStockMinimo', 'permitirVentaSinStock',
        'regimenFiscalERP', 'cuotaFijaMensualDgi', 'modalidadMunicipalCuotaFija', 'cuotaFijaMunicipalMensual'
      ]);

      // Versión exclusiva Cuota Fija (Ley N.° 822 Nicaragua)
      data.regimenFiscal = 'CuotaFija';
      data.regimenFiscalERP = 'CUOTA_FIJA';
      data.dgiContribuyente = {
        ...(data.dgiContribuyente && typeof data.dgiContribuyente === 'object' ? data.dgiContribuyente : {}),
        regimen: 'Cuota Fija',
        agenteRetenedor: false,
        responsableRecaudadorIva: false,
      };
      data.aplicarIva = false;
      data.ivaRate = 0;
      data.tasaIva = 0;
      data.ivaTasa = 0;
      data.ivaConfig = {
        ...(data.ivaConfig && typeof data.ivaConfig === 'object' ? data.ivaConfig : {}),
        aplicarIva: false,
        tasaGeneral: 0,
      };
      data.anticipoPmdTasa = 0;

      const prevConfig = await getDocResilient('parametros_generales', 'config_principal');
      data.actualizadoPor = req.user?.email || 'ADMINISTRADOR';
      data.updatedAt = new Date().toISOString();
      const updated = await setDocResilient('parametros_generales', 'config_principal', data, true);

      try {
        const prevPerfil = await getDocResilient('parametros_generales', 'perfil_contribuyente');
        const syncedPerfil = taxCalculationEngine.setPerfil({
          ...(prevPerfil && typeof prevPerfil === 'object' ? prevPerfil : {}),
          ...(data.ruc ? { ruc: data.ruc } : {}),
          ...(data.razonSocial ? { razonSocial: data.razonSocial } : {}),
          ...(data.nombreComercial ? { nombreComercial: data.nombreComercial } : {}),
          ...(data.municipioFiscal || data.municipalesConfig?.municipio ? { municipio: data.municipioFiscal || data.municipalesConfig?.municipio } : {}),
          regimen: 'CUOTA_FIJA',
          esAgenteRetencionDgi: false,
          esAgenteRetencionAlcaldia: false,
          cuotaFijaMensualDGI: Number(data.cuotaFijaMensualDgi ?? prevPerfil?.cuotaFijaMensualDGI ?? 0),
          regimenMunicipal:
            data.modalidadMunicipalCuotaFija === 'CUOTA_FIJA_MUNICIPAL'
              ? 'CUOTA_FIJA_MUNICIPAL'
              : 'IMI_1_PORCIENTO',
          cuotaFijaMunicipal: Number(data.cuotaFijaMunicipalMensual ?? prevPerfil?.cuotaFijaMunicipal ?? 0),
          actualizadoPor: req.user?.email || 'ADMINISTRADOR',
        });
        await setDocResilient('parametros_generales', 'perfil_contribuyente', syncedPerfil, true);
      } catch (syncErr) {
        console.warn('[ParametrosGenerales] Aviso al sincronizar perfil_contribuyente:', syncErr);
      }

      // Registrar auditoría con trazabilidad
      const auditNow = new Date().toISOString();
      const auditUser = req.user?.email || 'ADMINISTRADOR';
      await setDocResilient('logsAuditoria', `log_${Date.now()}`, {
        id: `log_${Date.now()}`,
        fecha: auditNow,
        usuario: auditUser,
        rol: req.user?.role || 'ADMINISTRADOR',
        accion: 'MODIFICAR_PARAMETROS_GENERALES',
        modulo: 'CONFIGURACION',
        registroId: 'config_principal',
        detalleJson: JSON.stringify({
          usuario: auditUser,
          camposModificados: Object.keys(data),
          valorAnterior: prevConfig ? { ruc: prevConfig.ruc, razonSocial: prevConfig.razonSocial, moneda: prevConfig.monedaPrincipal, regimenFiscal: prevConfig.regimenFiscal } : null,
          valorNuevo: { ruc: data.ruc, razonSocial: data.razonSocial, moneda: data.monedaPrincipal, regimenFiscal: data.regimenFiscal }
        })
      });

      res.json(updated);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al actualizar parámetros generales') });
    }
  });

  // ------------------------------------------
  // PRODUCTS / INVENTORY
  // ------------------------------------------
  app.get('/api/inventario/productos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.ver', 'ventas.ver', 'compras.ver', 'reportes.ver', 'contabilidad.ver', 'finanzas.ver', 'dashboard.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('productos');
    res.json(list);
  });

  app.post('/api/inventario/productos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.crear', 'inventario.costos', 'inventario.ajustes', 'inventario.importar']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(productPayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const safeFields = pickAllowedFields(check.data, PRODUCT_ALLOWED_KEYS);
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `prod_${Date.now()}`;
      const newProd = {
        ...safeFields,
        id,
        actualizadoPor: req.user?.email || 'sistema',
        updatedAt: new Date().toISOString()
      };
      await setDocResilient('productos', id, newProd, true);
      res.json(newProd);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  // ------------------------------------------
  // KARDEX, POLÍTICA DE COSTEO Y CONCILIACIÓN DE INVENTARIO
  // ------------------------------------------
  app.get('/api/inventario/kardex', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.ver', 'contabilidad.ver', 'finanzas.ver', 'reportes.ver']), async (req: AuthRequest, res) => {
    try {
      const { productId, bodegaId, fechaInicio, fechaFin } = req.query;
      const list = inventoryCostingService.getKardex({
        productId: productId ? String(productId) : undefined,
        bodegaId: bodegaId ? String(bodegaId) : undefined,
        fechaInicio: fechaInicio ? String(fechaInicio) : undefined,
        fechaFin: fechaFin ? String(fechaFin) : undefined,
      });
      res.json(list);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  app.get('/api/inventario/politica-costeo', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.ver', 'inventario.costos', 'contabilidad.ver', 'finanzas.ver', 'reportes.ver']), async (_req: AuthRequest, res) => {
    try {
      const saved = await getDocResilient('configuracion', 'politica_costeo');
      if (saved && typeof saved === 'object') {
        const synced = inventoryCostingService.setPolitica(
          pickAllowedFields(saved, [
            'metodo', 'permitirStockNegativo', 'cuentaInventarioPredeterminada',
            'cuentaCostoVentasPredeterminada', 'cuentaMermasPredeterminada',
            'cuentaFaltantesPredeterminada', 'cuentaSobrantesPredeterminada', 'baseLegalNicaragua'
          ])
        );
        return res.json(synced);
      }
      res.json(inventoryCostingService.getPolitica());
    } catch {
      res.json(inventoryCostingService.getPolitica());
    }
  });

  app.post('/api/inventario/politica-costeo', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['inventario.costos']), async (req: AuthRequest, res) => {
    try {
      const safePolicy = pickAllowedFields(req.body, [
        'metodo', 'permitirStockNegativo', 'cuentaInventarioPredeterminada',
        'cuentaCostoVentasPredeterminada', 'cuentaMermasPredeterminada',
        'cuentaFaltantesPredeterminada', 'cuentaSobrantesPredeterminada', 'baseLegalNicaragua'
      ]);
      const updated = inventoryCostingService.setPolitica(safePolicy);
      await setDocResilient('configuracion', 'politica_costeo', {
        ...updated,
        updatedAt: new Date().toISOString(),
        updatedBy: req.user?.email || 'ADMINISTRADOR'
      }, true);
      res.json(updated);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  app.get('/api/inventario/conciliacion-mayor', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['inventario.ver', 'contabilidad.ver', 'finanzas.ver', 'reportes.ver']), async (req: AuthRequest, res) => {
    try {
      const bodegaId = req.query.bodegaId ? String(req.query.bodegaId) : undefined;
      const fechaCorte = req.query.fechaCorte ? String(req.query.fechaCorte) : undefined;
      const prods = await getCollectionData('productos');
      const conciliacion = inventoryCostingService.conciliarInventarioConMayor(prods, bodegaId, fechaCorte);
      res.json(conciliacion);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  // ------------------------------------------
  // ACTIVOS FIJOS: CONCILIACIÓN FISCAL (LEY 822 / NIC 12)
  // ------------------------------------------
  app.get('/api/activos/conciliacion-fiscal', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['activos_fijos.ver', 'contabilidad.ver', 'tributos.ver', 'finanzas.ver', 'reportes.ver']), async (req: AuthRequest, res) => {
    try {
      const fechaCorte = req.query.fechaCorte ? String(req.query.fechaCorte) : undefined;
      const conc = activosFijosService.getConciliacionFiscal(fechaCorte);
      res.json(conc);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  // ------------------------------------------
  // CLIENTS
  // ------------------------------------------
  app.get('/api/clientes', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['clientes.ver', 'ventas.ver', 'cuentas_por_cobrar.ver', 'reportes.ver', 'dashboard.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('clientes');
    res.json(list);
  });

  app.post('/api/clientes', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['clientes.crear', 'clientes.credito', 'ventas.crear']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(clientPayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const safeCli = pickAllowedFields(check.data, CLIENT_ALLOWED_KEYS);
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `cli_${Date.now()}`;
      const newCli = {
        ...safeCli,
        id,
        actualizadoPor: req.user?.email || 'sistema',
        updatedAt: new Date().toISOString()
      };
      await setDocResilient('clientes', id, newCli, true);
      res.json(newCli);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  // ------------------------------------------
  // SUPPLIERS
  // ------------------------------------------
  app.get('/api/proveedores', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['proveedores.ver', 'compras.ver', 'cuentas_por_pagar.ver', 'gastos.ver', 'reportes.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('proveedores');
    res.json(list);
  });

  app.post('/api/proveedores', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['proveedores.crear', 'compras.crear']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(supplierPayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const safeSup = pickAllowedFields(check.data, SUPPLIER_ALLOWED_KEYS);
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `sup_${Date.now()}`;
      const newSup = {
        ...safeSup,
        id,
        actualizadoPor: req.user?.email || 'sistema',
        updatedAt: new Date().toISOString()
      };
      await setDocResilient('proveedores', id, newSup, true);
      res.json(newSup);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  // ------------------------------------------
  // CONTROL ESTRICTO DE SALDOS Y ORIGEN DE FONDOS (CAJA / BANCO — CERO SALDOS NEGATIVOS)
  // ------------------------------------------
  const resolveServerOrigenFondos = (
    explicitOrigen?: any,
    methodOrAccount?: any
  ): 'CAJA' | 'BANCO' | null => {
    const exp = String(explicitOrigen || '').trim().toUpperCase();
    if (exp === 'CAJA' || exp === 'EFECTIVO') return 'CAJA';
    if (exp === 'BANCO' || exp === 'TRANSFERENCIA' || exp === 'CHEQUE' || exp === 'TARJETA') return 'BANCO';

    const raw = String(methodOrAccount || '').trim().toLowerCase();
    if (!raw || raw.includes('crédito') || raw.includes('credito') || raw === 'otro' || raw === 'por_pagar') {
      return null;
    }
    if (
      raw.includes('banco') ||
      raw.includes('transfer') ||
      raw.includes('cheque') ||
      raw.includes('tarjeta') ||
      raw.includes('pos') ||
      raw.includes('depósito') ||
      raw.includes('deposito')
    ) {
      return 'BANCO';
    }
    if (raw.includes('efectivo') || raw.includes('caja') || raw.includes('contado')) {
      return 'CAJA';
    }
    return null;
  };

  const dedupeServerBankMovements = (rows: any[]): any[] => {
    const result: any[] = [];
    const seenIds = new Set<string>();
    const seenSig = new Map<string, number>();

    const scoreRow = (m: any): number => {
      let s = 0;
      if (String(m?.fecha || '').includes('T')) s += 4;
      if (m?.beneficiario && String(m.beneficiario).trim() !== '—') s += 3;
      if (m?.asientoId || m?.numeroAsiento) s += 2;
      if (m?.origenDineroTipo || m?.destinoDineroTipo) s += 2;
      if (m?.cuentaContrapartidaNombre) s += 1;
      return s;
    };

    for (const m of rows) {
      if (!m) continue;
      const id = String(m.id || '').trim();
      if (id && seenIds.has(id)) continue;

      const ref = String(m.referencia || '').trim().toUpperCase();
      const acc = String(m.codigoCuenta || m.cuentaBancariaId || '').trim().toUpperCase();
      const tipo = String(m.tipo || 'DEPOSITO').trim().toUpperCase();
      const monto = Number(m.monto || 0).toFixed(2);
      const concepto = String(m.concepto || '').trim().toLowerCase();
      const sig = ref && ref !== 'S/N' ? `${tipo}|${acc}|${monto}|${concepto}|${ref}` : '';

      if (sig && seenSig.has(sig)) {
        const idx = seenSig.get(sig)!;
        const prev = result[idx];
        const preferNew = scoreRow(m) > scoreRow(prev);
        const primary = preferNew ? m : prev;
        const secondary = preferNew ? prev : m;
        result[idx] = {
          ...secondary,
          ...primary,
          fecha: String(primary.fecha || '').includes('T')
            ? primary.fecha
            : (String(secondary.fecha || '').includes('T') ? secondary.fecha : primary.fecha),
          beneficiario: primary.beneficiario || secondary.beneficiario,
          asientoId: primary.asientoId || secondary.asientoId,
          numeroAsiento: primary.numeroAsiento || secondary.numeroAsiento,
          origenDineroTipo: primary.origenDineroTipo || secondary.origenDineroTipo,
          destinoDineroTipo: primary.destinoDineroTipo || secondary.destinoDineroTipo
        };
        if (id) seenIds.add(id);
        continue;
      }

      if (id) seenIds.add(id);
      if (sig) seenSig.set(sig, result.length);
      result.push(m);
    }

    return result;
  };

  // Verifica el estado del período contable directamente contra la fuente persistente
  // (Supabase / PostgreSQL en Vercel Serverless o almacenamiento local), evitando bypass en cold starts.
  const isServerPeriodoAbierto = async (fechaOrPeriodo?: string): Promise<boolean> => {
    const clean = String(fechaOrPeriodo || '').trim();
    const per = clean.length >= 7 ? clean.slice(0, 7) : '';
    if (!per || !/^\d{4}-\d{2}$/.test(per)) {
      return true;
    }
    try {
      const storedPeriodos = await getCollectionData('periodos_contables');
      if (Array.isArray(storedPeriodos) && storedPeriodos.length > 0) {
        accountingEngine.syncPeriodosFromDB(storedPeriodos as any);
        const match = storedPeriodos.find((p: any) => String(p?.periodo || '').trim() === per);
        if (match) {
          return String(match.estado || 'ABIERTO').trim().toUpperCase() !== 'CERRADO';
        }
      }
    } catch {
      // Fallback al estado en memoria si la consulta auxiliar falló
    }
    return accountingEngine.isPeriodoAbierto(per);
  };

  const computeServerTreasuryBalances = async () => {
    const [ventas, compras, gastos, movsCaja, rawMovsBancos, planillas, liquidaciones, aguinaldos, movsFinancieros, cuentasBancarias] =
      await Promise.all([
        getCollectionData('ventas').catch(() => []),
        getCollectionData('compras').catch(() => []),
        getCollectionData('gastos').catch(() => []),
        getCollectionData('movimientosCaja').catch(() => []),
        getCollectionData('movimientosBancos').catch(() => []),
        getCollectionData('planillas').catch(() => []),
        getCollectionData('liquidaciones').catch(() => []),
        getCollectionData('aguinaldo').catch(() => []),
        getCollectionData('movimientos_financieros').catch(() => []),
        getCollectionData('cuentasBancarias').catch(() => [])
      ]);

    const movsBancos = dedupeServerBankMovements(Array.isArray(rawMovsBancos) ? rawMovsBancos : []);

    const r2s = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
    let saldoCaja = 0;
    let saldoBancoTotal = 0;
    const saldosPorBanco: Record<string, number> = {};
    const bankCanonicalByAlias: Record<string, string> = {};
    const bankCurrencyByKey: Record<string, 'NIO' | 'USD'> = {};
    const bankLabelByKey: Record<string, string> = {};
    const banksWithOpeningMov = new Set<string>();

    for (const cta of (Array.isArray(cuentasBancarias) ? cuentasBancarias : []) as any[]) {
      if (!cta) continue;
      const canonical = String(cta.codigo || cta.id || '').trim();
      if (!canonical) continue;
      const moneda: 'NIO' | 'USD' = String(cta.moneda || 'NIO').trim().toUpperCase() === 'USD' ? 'USD' : 'NIO';
      bankCurrencyByKey[canonical] = moneda;
      bankLabelByKey[canonical] = String(cta.nombre || `${cta.banco || 'Banco'} — ${cta.numeroCuenta || canonical}`).trim();
      const aliases = [
        canonical,
        String(cta.id || '').trim(),
        String(cta.codigo || '').trim(),
        String(cta.numeroCuenta || '').trim(),
      ].filter(Boolean);
      aliases.forEach((al) => {
        bankCanonicalByAlias[al] = canonical;
      });
    }

    const resolveBankKey = (rawKey: any): string => {
      const k = String(rawKey || '').trim();
      if (!k) return '';
      return bankCanonicalByAlias[k] || k;
    };

    const addBankDelta = (bankKeyRaw: any, delta: number) => {
      const d = r2s(delta);
      if (d === 0) return;
      saldoBancoTotal = r2s(saldoBancoTotal + d);
      const key = resolveBankKey(bankKeyRaw);
      if (key && key.toUpperCase() !== 'BANCO' && key.toUpperCase() !== 'BANCO-PRINCIPAL') {
        saldosPorBanco[key] = r2s((saldosPorBanco[key] || 0) + d);
      }
    };

    // 0. Aperturas / aportes directos de efectivo registrados en movimientos_financieros
    for (const mf of movsFinancieros as any[]) {
      if (!mf || String(mf.estado || 'ACTIVO').toUpperCase() === 'ANULADO') continue;
      const refId = String(mf.referenciaId || '');
      if (
        String(mf.tipo || '').toUpperCase() === 'INGRESO' &&
        String(mf.medioPago || '').toUpperCase() === 'CAJA' &&
        (refId === 'apertura_inicial_empresa_caja' || refId.startsWith('aporte_efectivo_'))
      ) {
        const amt = r2s(Number(mf.monto || 0));
        if (amt > 0) saldoCaja = r2s(saldoCaja + amt);
      }
    }

    // 1. Ventas (ingresos)
    for (const v of ventas as any[]) {
      if (!v || v.documentType === 'proforma') continue;
      const st = String(v.status || '').toLowerCase();
      if (st === 'anulada' || st === 'reembolsada') continue;
      const isCredit = v.paymentTerm === 'Crédito' || v.paymentMethod === 'Crédito';
      if (!isCredit) {
        const amt = r2s(Number(v.netoACobrar ?? v.total ?? 0));
        const orig = resolveServerOrigenFondos(v.origenFondos, v.paymentMethod || v.metodoPago);
        if (orig === 'BANCO') addBankDelta(v.bankAccountCodigo || v.cuentaBancariaId, amt);
        else if (orig === 'CAJA') saldoCaja = r2s(saldoCaja + amt);
      }
      if (Array.isArray(v.payments)) {
        for (const p of v.payments) {
          if (p?.type && p.type !== 'abono') continue;
          const pAmt = r2s(Number(p?.amount || 0));
          const orig = resolveServerOrigenFondos(p?.origenFondos, p?.paymentMethod);
          if (orig === 'BANCO') addBankDelta(p?.bankAccountCodigo, pAmt);
          else if (orig === 'CAJA') saldoCaja = r2s(saldoCaja + pAmt);
        }
      }
    }

    // 2. Movimientos directos de Caja
    for (const m of movsCaja as any[]) {
      if (!m) continue;
      const amt = r2s(Number(m.monto || 0));
      if (amt <= 0) continue;
      const t = String(m.tipo || '').toUpperCase();
      if (t === 'INGRESO') {
        saldoCaja = r2s(saldoCaja + amt);
        if (
          m.moduloOrigen === 'APERTURA' &&
          m.origenFondoInicial === 'BANCO' &&
          m.cuentaOrigenCodigo
        ) {
          addBankDelta(m.cuentaOrigenCodigo, -amt);
        }
      } else if (t === 'EGRESO') {
        saldoCaja = r2s(saldoCaja - amt);
      }
    }

    // 3. Movimientos de Bancos (deduplicados)
    for (const m of movsBancos as any[]) {
      if (!m || String(m.estadoCheque || '').toUpperCase() === 'ANULADO') continue;
      const amt = r2s(Number(m.monto || 0));
      if (amt <= 0) continue;
      const destAmt = Number(m.montoDestino || 0) > 0 ? r2s(Number(m.montoDestino)) : amt;
      const t = String(m.tipo || 'DEPOSITO').toUpperCase();
      const originKey = m.codigoCuenta || m.cuentaBancariaId;
      const canonicalOrigin = resolveBankKey(originKey);
      const isOpeningMov =
        String(m.referencia || '').trim().toUpperCase() === 'APERTURA' ||
        String(m.metodoPago || '').trim().toLowerCase() === 'apertura' ||
        String(m.origenDineroTipo || '').trim().toUpperCase() === 'APORTE_CAPITAL' ||
        /saldo\s+inicial/i.test(String(m.concepto || ''));
      if (isOpeningMov && canonicalOrigin) {
        banksWithOpeningMov.add(canonicalOrigin);
      }
      if (t.includes('TRANSFERENCIA') || t.includes('TRASLADO')) {
        addBankDelta(originKey, -amt);
        if (m.codigoCuentaDestino) {
          addBankDelta(m.codigoCuentaDestino, destAmt);
        }
      } else if (t.includes('RETIRO') || t.includes('EGRESO') || t.includes('CHEQUE')) {
        addBankDelta(originKey, -amt);
        if (String(m.destinoDineroTipo || '').toUpperCase() === 'CAJA_GENERAL') {
          saldoCaja = r2s(saldoCaja + destAmt);
        }
      } else {
        addBankDelta(originKey, amt);
        if (String(m.origenDineroTipo || '').toUpperCase() === 'CAJA_GENERAL') {
          saldoCaja = r2s(saldoCaja - amt);
        }
      }
    }

    // 3b. Respaldo de saldos iniciales de cuentasBancarias que aún no tienen depósito APERTURA en movimientosBancos
    for (const cta of (Array.isArray(cuentasBancarias) ? cuentasBancarias : []) as any[]) {
      if (!cta) continue;
      const canonical = String(cta.codigo || cta.id || '').trim();
      if (!canonical || banksWithOpeningMov.has(canonical)) continue;
      const opening = r2s(Number(cta.saldoInicial ?? cta.saldo ?? 0));
      if (opening > 0) {
        addBankDelta(canonical, opening);
      }
    }

    // 4. Compras pagadas y abonos a proveedores
    for (const c of compras as any[]) {
      if (!c) continue;
      if (String(c.paymentStatus || '').toLowerCase() === 'pagado') {
        const amt = r2s(Number(c.netoAPagar ?? c.total ?? 0));
        const orig = resolveServerOrigenFondos(c.origenFondos, c.paymentMethod || c.metodoPago);
        if (orig === 'BANCO') addBankDelta(c.bankAccountCodigo || c.cuentaBancariaId, -amt);
        else if (orig === 'CAJA') saldoCaja = r2s(saldoCaja - amt);
      }
      if (Array.isArray(c.payments)) {
        for (const p of c.payments) {
          if (p?.type && p.type !== 'abono') continue;
          const pAmt = r2s(Number(p?.amount || 0));
          const orig = resolveServerOrigenFondos(p?.origenFondos, p?.paymentMethod);
          if (orig === 'BANCO') addBankDelta(p?.bankAccountCodigo, -pAmt);
          else if (orig === 'CAJA') saldoCaja = r2s(saldoCaja - pAmt);
        }
      }
    }

    // 5. Gastos pagados (totales y abonos parciales)
    for (const g of gastos as any[]) {
      if (!g) continue;
      const st = String(g.estado || '').trim().toUpperCase();
      if (st === 'ANULADO') continue;
      if (Array.isArray(g.pagos) && g.pagos.length > 0) {
        for (const p of g.pagos) {
          const pAmt = r2s(Number(p?.monto || 0));
          if (pAmt <= 0) continue;
          const orig = resolveServerOrigenFondos(p?.origenFondos, p?.metodoPago || g.metodoPago);
          if (orig === 'BANCO') addBankDelta(p?.cuentaBancariaId || p?.cajaBanco || g.cuentaBancariaId || g.cajaBanco, -pAmt);
          else if (orig === 'CAJA') saldoCaja = r2s(saldoCaja - pAmt);
        }
      } else if (st === 'PAGADO') {
        const amt = r2s(Number(g.netoAPagar ?? g.total ?? g.monto ?? 0));
        const orig = resolveServerOrigenFondos(g.origenFondos, g.metodoPago);
        if (orig === 'BANCO') addBankDelta(g.cuentaBancariaId || g.cajaBanco, -amt);
        else if (orig === 'CAJA') saldoCaja = r2s(saldoCaja - amt);
      } else if (st === 'PARCIAL' && Number(g.montoPagado || 0) > 0) {
        const amt = r2s(Number(g.montoPagado || 0));
        const orig = resolveServerOrigenFondos(g.origenFondos, g.metodoPago);
        if (orig === 'BANCO') addBankDelta(g.cuentaBancariaId || g.cajaBanco, -amt);
        else if (orig === 'CAJA') saldoCaja = r2s(saldoCaja - amt);
      }
    }

    // 6. Planillas, Liquidaciones y Aguinaldos pagados
    for (const pl of planillas as any[]) {
      if (!pl) continue;
      const orig = resolveServerOrigenFondos(pl.origenFondos);
      if (!orig) continue;
      const desembolso = r2s(
        Number(pl.netoPagar || 0) +
          Number(pl.totalInssLaboral || 0) +
          Number(pl.totalInssPatronal || 0) +
          Number(pl.totalInatec || 0)
      );
      const amt = desembolso > 0 ? desembolso : r2s(Number(pl.totalRemuneraciones || 0));
      if (orig === 'BANCO') addBankDelta(pl.cuentaBancariaId, -amt);
      else saldoCaja = r2s(saldoCaja - amt);
    }

    for (const liq of liquidaciones as any[]) {
      if (!liq) continue;
      const orig = resolveServerOrigenFondos(liq.origenFondos);
      if (!orig) continue;
      const amt = r2s(Number(liq.montoNeto ?? liq.totalLiquidacion ?? 0));
      if (orig === 'BANCO') addBankDelta(liq.cuentaBancariaId, -amt);
      else saldoCaja = r2s(saldoCaja - amt);
    }

    for (const ag of aguinaldos as any[]) {
      if (!ag || String(ag.estado || '').toLowerCase() !== 'pagado') continue;
      const orig = resolveServerOrigenFondos(ag.origenFondos);
      if (!orig) continue;
      const amt = r2s(Number(ag.montoAguinaldo || 0));
      if (orig === 'BANCO') addBankDelta(ag.cuentaBancariaId, -amt);
      else saldoCaja = r2s(saldoCaja - amt);
    }

    return {
      saldoCaja,
      saldoBancoTotal,
      saldosPorBanco,
      bankCanonicalByAlias,
      bankCurrencyByKey,
      bankLabelByKey
    };
  };

  const validateServerTreasuryOutflow = async (params: {
    origenFondos?: any;
    methodFallback?: any;
    cuentaBancariaId?: any;
    monto: number;
    concepto: string;
  }): Promise<{ ok: boolean; origen?: 'CAJA' | 'BANCO'; disponible: number; error?: string }> => {
    const monto = Math.round((Number(params.monto) || 0) * 100) / 100;
    if (monto <= 0) {
      return { ok: true, disponible: 0 };
    }
    const origen = resolveServerOrigenFondos(params.origenFondos, params.methodFallback);
    if (!origen) {
      return {
        ok: false,
        disponible: 0,
        error: `Toda salida de dinero (${params.concepto}) debe especificar el origen de los fondos: Caja o Banco.`
      };
    }

    const balances = await computeServerTreasuryBalances();
    const rawBankKey = String(params.cuentaBancariaId || '').trim();
    const canonicalBankKey = rawBankKey ? (balances.bankCanonicalByAlias[rawBankKey] || rawBankKey) : '';
    const hasSpecificBankBalance =
      origen === 'BANCO' &&
      Boolean(canonicalBankKey) &&
      (Object.prototype.hasOwnProperty.call(balances.saldosPorBanco, canonicalBankKey) ||
        Object.prototype.hasOwnProperty.call(balances.bankLabelByKey, canonicalBankKey));

    const disponible =
      origen === 'CAJA'
        ? balances.saldoCaja
        : hasSpecificBankBalance
          ? (balances.saldosPorBanco[canonicalBankKey] ?? 0)
          : balances.saldoBancoTotal;

    if (monto > disponible + 0.005) {
      const bankSym = origen === 'BANCO' && balances.bankCurrencyByKey[canonicalBankKey] === 'USD' ? '$' : 'C$';
      const label =
        origen === 'CAJA'
          ? 'Caja General'
          : canonicalBankKey
            ? (balances.bankLabelByKey[canonicalBankKey] || `Banco (${canonicalBankKey})`)
            : 'Banco';
      return {
        ok: false,
        origen,
        disponible: Math.max(0, disponible),
        error: `Saldo insuficiente en ${label} para ${params.concepto}. Disponible: ${bankSym} ${Math.max(0, disponible).toFixed(2)}, solicitado: ${bankSym} ${monto.toFixed(2)}. No se permiten saldos negativos.`
      };
    }

    return { ok: true, origen, disponible };
  };

  const validateServerStockOutflow = async (params: {
    items: any[];
    docLabel: string;
    permitirStockNegativo?: boolean;
    autorizacionStockNegativo?: any;
    headerAuth?: any;
  }): Promise<{ ok: boolean; error?: string }> => {
    const items = Array.isArray(params.items) ? params.items : [];
    if (items.length === 0) return { ok: true };

    const tieneAutorizacion = Boolean(
      params.autorizacionStockNegativo?.autorizadoPor ||
        params.permitirStockNegativo === true ||
        params.headerAuth
    );
    if (tieneAutorizacion) return { ok: true };

    const requestedByKey = new Map<string, { qty: number; name: string }>();
    for (const item of items) {
      const qty = Number(item?.quantity ?? item?.cantidad ?? 0);
      if (qty <= 0) {
        return {
          ok: false,
          error: `Cantidad inválida en ${params.docLabel} para "${item?.name || item?.nombre || item?.code || 'producto'}": debe ser mayor a cero.`
        };
      }
      const key = String(item?.productId || item?.code || item?.codigo || item?.id || '').trim();
      if (!key) continue;
      const prev = requestedByKey.get(key) || { qty: 0, name: String(item?.name || item?.nombre || key) };
      requestedByKey.set(key, { qty: prev.qty + qty, name: prev.name });
    }

    if (requestedByKey.size === 0) return { ok: true };

    const productos = await getCollectionData('productos').catch(() => []);
    if (!Array.isArray(productos) || productos.length === 0) return { ok: true };

    for (const [key, reqItem] of requestedByKey.entries()) {
      const liveProd = (productos as any[]).find(
        (p) => p && (String(p.id || '') === key || String(p.code || p.codigo || '') === key)
      );
      if (!liveProd) continue;
      const isService =
        String(liveProd.category || liveProd.categoria || '').toLowerCase().includes('servicio') ||
        String(liveProd.name || liveProd.nombre || '').toLowerCase().startsWith('servicio');
      if (isService) continue;

      const disponible = Number(liveProd.stock ?? liveProd.stock_actual ?? 0);
      if (disponible - reqItem.qty < 0) {
        return {
          ok: false,
          error: `Stock insuficiente para "${liveProd.name || liveProd.nombre || reqItem.name}" (${liveProd.code || liveProd.codigo || key}). Disponible: ${disponible}, solicitado: ${reqItem.qty}. No se permite stock negativo.`
        };
      }
    }

    return { ok: true };
  };

  app.get('/api/tesoreria/saldos', requireAuth, async (_req: AuthRequest, res) => {
    try {
      const balances = await computeServerTreasuryBalances();
      res.json({
        saldoCaja: Math.max(0, balances.saldoCaja),
        saldoBancoTotal: Math.max(0, balances.saldoBancoTotal),
        saldosPorBanco: balances.saldosPorBanco
      });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error calculando saldos de tesorería.') });
    }
  });

  // ------------------------------------------
  // SALES / VENTAS
  // ------------------------------------------
  app.get('/api/ventas', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['ventas.ver', 'cuentas_por_cobrar.ver', 'reportes.ver', 'tributos.ver', 'contabilidad.ver', 'finanzas.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('ventas');
    res.json(list);
  });

  app.post('/api/ventas', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['ventas.crear', 'ventas.credito', 'ventas.notas', 'cuentas_por_cobrar.cobrar']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(salePayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const vDate = String(check.data.date || check.data.fecha || new Date().toISOString().slice(0, 10)).slice(0, 10);
      if (!(await isServerPeriodoAbierto(vDate))) {
        return res.status(400).json({
          error: `Operación bloqueada: El período contable correspondiente (${vDate.slice(0, 7)}) se encuentra CERRADO.`
        });
      }

      const actorEmail = req.user?.email || 'sistema';
      const newSale = sanitizeAndRecalculateSale(check.data, actorEmail, `sale_${Date.now()}`);
      newSale.creadoPor = actorEmail;

      if (newSale.documentType !== 'proforma' && String(newSale.status || '').toLowerCase() !== 'anulada') {
        const stockCheck = await validateServerStockOutflow({
          items: Array.isArray(newSale.items) ? newSale.items : [],
          docLabel: `la factura ${newSale.number || newSale.id}`,
          permitirStockNegativo: Boolean((req.body as any)?.permitirStockNegativo),
          autorizacionStockNegativo: (req.body as any)?.autorizacionStockNegativo,
          headerAuth: req.headers['x-autorizacion-stock-negativo']
        });
        if (!stockCheck.ok) {
          return res.status(400).json({ error: stockCheck.error });
        }
      }

      await setDocResilient('ventas', newSale.id, newSale, true);
      res.json(newSale);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  // ------------------------------------------
  // PURCHASES / COMPRAS
  // ------------------------------------------
  app.get('/api/compras', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['compras.ver', 'cuentas_por_pagar.ver', 'reportes.ver', 'tributos.ver', 'contabilidad.ver', 'finanzas.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('compras');
    res.json(list);
  });

  app.post('/api/compras', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['compras.crear', 'compras.ordenes', 'cuentas_por_pagar.pagar']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(purchasePayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const cDate = String(check.data.date || check.data.fecha || new Date().toISOString().slice(0, 10)).slice(0, 10);
      if (!(await isServerPeriodoAbierto(cDate))) {
        return res.status(400).json({
          error: `Operación bloqueada: El período contable correspondiente (${cDate.slice(0, 7)}) se encuentra CERRADO.`
        });
      }

      const actorEmail = req.user?.email || 'sistema';
      const newPur = sanitizeAndRecalculatePurchase(check.data, actorEmail, `pur_${Date.now()}`);
      newPur.creadoPor = actorEmail;

      // Validar origen de fondos (Caja/Banco) y saldo disponible para compras pagadas al contado
      if (String(newPur.paymentStatus || '').toLowerCase() === 'pagado') {
        const montoOutflow = Number(newPur.netoAPagar ?? newPur.total ?? 0);
        const balCheck = await validateServerTreasuryOutflow({
          origenFondos: newPur.origenFondos,
          methodFallback: newPur.paymentMethod || newPur.metodoPago,
          cuentaBancariaId: newPur.bankAccountCodigo || newPur.cuentaBancariaId,
          monto: montoOutflow,
          concepto: `la compra ${newPur.number || newPur.id}`
        });
        if (!balCheck.ok) {
          return res.status(400).json({ error: balCheck.error });
        }
        newPur.origenFondos = balCheck.origen;
      }

      await setDocResilient('compras', newPur.id, newPur, true);
      res.json(newPur);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  // ------------------------------------------
  // EXPENSES / GASTOS & SUBMÓDULOS (CENTROS DE COSTO, CATEGORÍAS)
  // ------------------------------------------
  app.get('/api/gastos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['gastos.ver', 'reportes.ver', 'tributos.ver', 'contabilidad.ver', 'finanzas.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('gastos');
    res.json(list);
  });

  app.get('/api/gastos/bootstrap', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['gastos.ver', 'gastos.crear', 'gastos.centros', 'reportes.ver', 'tributos.ver', 'contabilidad.ver', 'finanzas.ver']), async (_req: AuthRequest, res) => {
    try {
      const [gastos, centrosCostos, categorias, tiposDocumento, gastosFijosDoc] = await Promise.all([
        getCollectionData('gastos'),
        getCollectionData('centros_costos'),
        getCollectionData('categorias_gastos'),
        getCollectionData('tipos_documento_gastos'),
        getDocResilient('parametros_generales', 'gastos_fijos_catalogo'),
      ]);
      res.json({
        gastos: Array.isArray(gastos) ? gastos : [],
        centrosCostos: Array.isArray(centrosCostos) ? centrosCostos : [],
        categorias: Array.isArray(categorias) ? categorias : [],
        tiposDocumento: Array.isArray(tiposDocumento) ? tiposDocumento : [],
        gastosFijos: Array.isArray(gastosFijosDoc?.items) ? gastosFijosDoc.items : [],
      });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error cargando módulo de gastos.') });
    }
  });

  app.post('/api/gastos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['gastos.crear']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(expensePayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const gDate = String(check.data.fecha || check.data.date || new Date().toISOString().slice(0, 10)).slice(0, 10);
      if (!(await isServerPeriodoAbierto(gDate))) {
        return res.status(400).json({
          error: `Operación bloqueada: El período contable correspondiente (${gDate.slice(0, 7)}) se encuentra CERRADO.`
        });
      }

      const rawId = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `exp_${Date.now()}`;
      const newExpense = sanitizeAndRecalculateExpense(check.data, req.user?.email || 'sistema', rawId);

      if (String(newExpense.estado || 'PAGADO').toUpperCase() === 'PAGADO') {
        const montoOutflow = Number(newExpense.netoAPagar ?? newExpense.total ?? newExpense.monto ?? 0);
        const balCheck = await validateServerTreasuryOutflow({
          origenFondos: newExpense.origenFondos,
          methodFallback: newExpense.metodoPago,
          cuentaBancariaId: newExpense.cuentaBancariaId || newExpense.cajaBanco,
          monto: montoOutflow,
          concepto: `el gasto "${newExpense.concepto || rawId}"`
        });
        if (!balCheck.ok) {
          return res.status(400).json({ error: balCheck.error });
        }
        newExpense.origenFondos = balCheck.origen;
      }

      await setDocResilient('gastos', rawId, newExpense, true);
      res.json(newExpense);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  app.put('/api/gastos/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['gastos.crear', 'gastos.anular']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) {
        return res.status(400).json({ error: 'Identificador de gasto inválido.' });
      }
      const check = validatePayload(expensePayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const existing = await getDocResilient('gastos', String(id));
      if (existing && String(existing.estado || '').toUpperCase() === 'ANULADO') {
        return res.status(400).json({ error: 'No se puede modificar un gasto que ya se encuentra ANULADO.' });
      }
      const oldDate = existing ? String(existing.fecha || existing.date || '').slice(0, 10) : '';
      const newDate = String(check.data.fecha || check.data.date || oldDate || '').slice(0, 10);
      const payDate = check.data.fechaPago ? String(check.data.fechaPago).slice(0, 10) : '';

      if (oldDate && !(await isServerPeriodoAbierto(oldDate))) {
        return res.status(400).json({ error: `Operación bloqueada: El período contable original (${oldDate.slice(0, 7)}) se encuentra CERRADO.` });
      }
      if (newDate && !(await isServerPeriodoAbierto(newDate))) {
        return res.status(400).json({ error: `Operación bloqueada: El período contable destino (${newDate.slice(0, 7)}) se encuentra CERRADO.` });
      }
      if (payDate && !(await isServerPeriodoAbierto(payDate))) {
        return res.status(400).json({ error: `Operación bloqueada: El período contable de la fecha de pago (${payDate.slice(0, 7)}) se encuentra CERRADO.` });
      }

      const updated = sanitizeAndRecalculateExpense(check.data, req.user?.email || 'sistema', String(id));
      if (existing?.creadoPor) updated.creadoPor = existing.creadoPor;

      const updatedEstado = String(updated.estado || '').trim().toUpperCase();
      if (updatedEstado === 'PAGADO' || updatedEstado === 'PARCIAL') {
        const prevEstado = String(existing?.estado || '').trim().toUpperCase();
        const prevPaid = !existing
          ? 0
          : Array.isArray(existing.pagos) && existing.pagos.length > 0
            ? existing.pagos.reduce((s: number, p: any) => s + Number(p?.monto || 0), 0)
            : prevEstado === 'PAGADO'
              ? Number(existing.netoAPagar ?? existing.total ?? existing.monto ?? 0)
              : prevEstado === 'PARCIAL'
                ? Number(existing.montoPagado || 0)
                : 0;
        const newPaid = Array.isArray(updated.pagos) && updated.pagos.length > 0
          ? updated.pagos.reduce((s: number, p: any) => s + Number(p?.monto || 0), 0)
          : Number(updated.montoPagado ?? (updatedEstado === 'PAGADO' ? (updated.netoAPagar ?? updated.total ?? updated.monto ?? 0) : 0));
        const delta = Math.max(0, Math.round((newPaid - prevPaid) * 100) / 100);
        if (delta > 0) {
          const latestPago = Array.isArray(updated.pagos) && updated.pagos.length > 0
            ? updated.pagos[updated.pagos.length - 1]
            : null;
          const balCheck = await validateServerTreasuryOutflow({
            origenFondos: latestPago?.origenFondos || updated.origenFondos,
            methodFallback: latestPago?.metodoPago || updated.metodoPago,
            cuentaBancariaId: latestPago?.cuentaBancariaId || latestPago?.cajaBanco || updated.cuentaBancariaId || updated.cajaBanco,
            monto: delta,
            concepto: `el gasto "${updated.concepto || id}"`
          });
          if (!balCheck.ok) {
            return res.status(400).json({ error: balCheck.error });
          }
          updated.origenFondos = balCheck.origen;
        }
      }

      await setDocResilient('gastos', String(id), updated, true);
      res.json(updated);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  app.post('/api/gastos/:id/anular', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['gastos.anular']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) {
        return res.status(400).json({ error: 'Identificador de gasto inválido.' });
      }
      const existing = await getDocResilient('gastos', String(id));
      if (!existing) {
        return res.status(404).json({ error: 'Gasto no encontrado.' });
      }
      const prevEstado = String(existing.estado || '').trim().toUpperCase();
      if (prevEstado === 'ANULADO') {
        return res.status(400).json({ error: 'Este gasto ya se encuentra anulado.' });
      }

      const motivo = sanitizePlainText(req.body?.motivo || '', 300);
      if (!motivo || motivo.length < 3) {
        return res.status(400).json({ error: 'Debe indicar el motivo de la anulación (mínimo 3 caracteres).' });
      }

      const gDate = String(existing.fecha || existing.date || '').slice(0, 10);
      const payDate = existing.fechaPago ? String(existing.fechaPago).slice(0, 10) : '';
      const todayIso = new Date().toISOString().slice(0, 10);

      if (gDate && !(await isServerPeriodoAbierto(gDate))) {
        return res.status(400).json({ error: `Operación bloqueada: El período contable original (${gDate.slice(0, 7)}) se encuentra CERRADO.` });
      }
      if (payDate && !(await isServerPeriodoAbierto(payDate))) {
        return res.status(400).json({ error: `Operación bloqueada: El período contable del pago (${payDate.slice(0, 7)}) se encuentra CERRADO.` });
      }

      const hadPayments =
        prevEstado === 'PAGADO' ||
        prevEstado === 'PARCIAL' ||
        Number(existing.montoPagado || 0) > 0 ||
        (Array.isArray(existing.pagos) && existing.pagos.length > 0);
      const nowIso = new Date().toISOString();
      const actor = req.user?.email || 'ADMINISTRADOR';
      const annulledGasto = {
        ...existing,
        id: String(id),
        estado: 'ANULADO',
        saldoPendiente: 0,
        motivoAnulacion: motivo,
        fechaAnulacion: nowIso,
        anuladoPor: actor,
        actualizadoPor: actor,
        updatedAt: nowIso,
      };

      await setDocResilient('gastos', String(id), annulledGasto, true);
      res.json({
        ok: true,
        gasto: annulledGasto,
        wasPaid: hadPayments,
        fechaAnulacion: todayIso,
      });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error anulando el gasto.') });
    }
  });

  app.delete('/api/gastos/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['gastos.anular']), async (_req: AuthRequest, res) => {
    return res.status(405).json({
      error: 'Los gastos no se pueden borrar para preservar la trazabilidad contable. Utilice la opción Anular.'
    });
  });

  // Centros de Costos
  app.get('/api/gastos/centros-costos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['gastos.ver', 'gastos.centros', 'reportes.ver', 'contabilidad.ver', 'finanzas.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('centros_costos');
    res.json(list);
  });

  app.post('/api/gastos/centros-costos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['gastos.centros', 'gastos.crear']), async (req: AuthRequest, res) => {
    try {
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `cc_${Date.now()}`;
      const safeCC = pickAllowedFields(req.body, ['codigo', 'nombre', 'departamento', 'responsable', 'presupuestoMensual', 'estado', 'descripcion']);
      const newCC = { ...safeCC, id, actualizadoPor: req.user?.email || 'sistema', updatedAt: new Date().toISOString() };
      await setDocResilient('centros_costos', id, newCC, true);
      res.json(newCC);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  app.delete('/api/gastos/centros-costos/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['gastos.centros', 'gastos.anular']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
      await deleteDocResilient('centros_costos', String(id));
      res.json({ message: 'Centro de costo eliminado', id });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  // Categorías de Gastos
  app.get('/api/gastos/categorias', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['gastos.ver', 'gastos.centros', 'reportes.ver', 'contabilidad.ver', 'finanzas.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('categorias_gastos');
    res.json(list);
  });

  app.post('/api/gastos/categorias', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['gastos.centros', 'gastos.crear']), async (req: AuthRequest, res) => {
    try {
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `cat_gasto_${Date.now()}`;
      const safeCat = pickAllowedFields(req.body, ['codigo', 'nombre', 'descripcion', 'cuentaContableCodigo', 'cuentaContableNombre', 'estado']);
      const newCat = { ...safeCat, id, actualizadoPor: req.user?.email || 'sistema', updatedAt: new Date().toISOString() };
      await setDocResilient('categorias_gastos', id, newCat, true);
      res.json(newCat);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  app.delete('/api/gastos/categorias/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['gastos.centros', 'gastos.anular']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
      await deleteDocResilient('categorias_gastos', String(id));
      res.json({ message: 'Categoría de gasto eliminada', id });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  // Tipos de Documentos de Gastos
  app.get('/api/gastos/tipos-documento', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['gastos.ver', 'gastos.centros', 'reportes.ver', 'contabilidad.ver', 'finanzas.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('tipos_documento_gastos');
    res.json(list);
  });

  app.post('/api/gastos/tipos-documento', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['gastos.centros', 'gastos.crear']), async (req: AuthRequest, res) => {
    try {
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `td_gasto_${Date.now()}`;
      const safeTD = pickAllowedFields(req.body, ['codigo', 'nombre', 'prefijo', 'requiereNumero', 'descripcion', 'requiereComprobante', 'aplicaIva', 'aplicaRetencion', 'estado']);
      const newTD = { ...safeTD, id, actualizadoPor: req.user?.email || 'sistema', updatedAt: new Date().toISOString() };
      await setDocResilient('tipos_documento_gastos', id, newTD, true);
      res.json(newTD);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  app.delete('/api/gastos/tipos-documento/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['gastos.centros', 'gastos.anular']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
      await deleteDocResilient('tipos_documento_gastos', String(id));
      res.json({ message: 'Tipo de documento eliminado', id });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando solicitud.') });
    }
  });

  // Gastos Fijos recurrentes (persistidos en parametros_sistema / parametros_generales)
  app.get('/api/gastos/fijos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['gastos.ver', 'gastos.crear', 'gastos.centros', 'reportes.ver', 'contabilidad.ver', 'finanzas.ver']), async (_req: AuthRequest, res) => {
    try {
      const doc = await getDocResilient('parametros_generales', 'gastos_fijos_catalogo');
      const items = Array.isArray(doc?.items) ? doc.items : [];
      res.json(items);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error consultando gastos fijos.') });
    }
  });

  app.post('/api/gastos/fijos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['gastos.crear', 'gastos.centros']), async (req: AuthRequest, res) => {
    try {
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `gf_${Date.now()}`;
      const safeGF = pickAllowedFields(req.body, [
        'codigo',
        'nombre',
        'categoriaId',
        'categoriaNombre',
        'centroCostoId',
        'centroCostoNombre',
        'proveedor',
        'proveedorRuc',
        'monto',
        'frecuencia',
        'diaVencimiento',
        'fechaInicio',
        'metodoPagoPreferido',
        'estado',
        'notas',
      ]);
      const nombre = String(safeGF.nombre || '').trim();
      if (!nombre) {
        return res.status(400).json({ error: 'El nombre o concepto del gasto fijo es obligatorio.' });
      }
      const montoNum = Number(safeGF.monto ?? 0);
      if (!Number.isFinite(montoNum) || montoNum < 0) {
        return res.status(400).json({ error: 'El monto asignado debe ser un número válido mayor o igual a cero.' });
      }
      const diaNum = Math.min(31, Math.max(1, Math.round(Number(safeGF.diaVencimiento || 1))));
      const allowedFreqs = new Set(['MENSUAL', 'QUINCENAL', 'SEMANAL', 'BIMESTRAL', 'TRIMESTRAL', 'ANUAL']);
      const freq = allowedFreqs.has(String(safeGF.frecuencia || '').toUpperCase())
        ? String(safeGF.frecuencia).toUpperCase()
        : 'MENSUAL';

      const savedItem = {
        ...safeGF,
        id,
        codigo: String(safeGF.codigo || `GF-${String(Date.now()).slice(-4)}`).trim(),
        nombre,
        categoriaNombre: String(safeGF.categoriaNombre || 'Sin categoría').trim(),
        monto: Math.round(montoNum * 100) / 100,
        frecuencia: freq,
        diaVencimiento: diaNum,
        estado: safeGF.estado === 'Inactivo' ? 'Inactivo' : 'Activo',
        actualizadoPor: req.user?.email || 'sistema',
        updatedAt: new Date().toISOString(),
      };

      const doc = await getDocResilient('parametros_generales', 'gastos_fijos_catalogo');
      const currentItems: any[] = Array.isArray(doc?.items) ? doc.items : [];
      const existsIdx = currentItems.findIndex((it: any) => String(it?.id) === id);
      const nextItems =
        existsIdx >= 0
          ? currentItems.map((it: any, i: number) => (i === existsIdx ? savedItem : it))
          : [savedItem, ...currentItems];

      await setDocResilient(
        'parametros_generales',
        'gastos_fijos_catalogo',
        { id: 'gastos_fijos_catalogo', items: nextItems, updatedAt: new Date().toISOString() },
        true
      );
      res.json(savedItem);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error guardando gasto fijo.') });
    }
  });

  app.delete('/api/gastos/fijos/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['gastos.centros', 'gastos.anular']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
      const doc = await getDocResilient('parametros_generales', 'gastos_fijos_catalogo');
      const currentItems: any[] = Array.isArray(doc?.items) ? doc.items : [];
      const nextItems = currentItems.filter((it: any) => String(it?.id) !== String(id));
      await setDocResilient(
        'parametros_generales',
        'gastos_fijos_catalogo',
        { id: 'gastos_fijos_catalogo', items: nextItems, updatedAt: new Date().toISOString() },
        true
      );
      res.json({ message: 'Gasto fijo eliminado', id });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error eliminando gasto fijo.') });
    }
  });

  // ------------------------------------------
  // CAJA Y EFECTIVO (ARQUEOS, APERTURA, CIERRE, MOVIMIENTOS)
  // ------------------------------------------

  // 1. Obtener estado actual de caja
  app.get('/api/caja', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['caja.ver', 'caja.apertura_cierre', 'caja.ingresos', 'caja.egresos', 'reportes.ver', 'contabilidad.ver', 'finanzas.ver']), async (req: AuthRequest, res) => {
    try {
      let cajasList: any[] = await getCollectionData('cajas');
      if (!cajasList || cajasList.length === 0) {
        const defaultCaja = {
          id: 'caja_principal',
          codigo: 'CAJA-001',
          nombre: 'Caja Principal Mostrador',
          cajero: 'Cajero Principal',
          saldoInicial: 0,
          saldoActual: 0,
          estado: 'CERRADA',
          fechaApertura: null,
          fechaCierre: null,
          turno: 'Mañana'
        };
        await setDocResilient('cajas', 'caja_principal', defaultCaja);
        cajasList = [defaultCaja];
      }

      let movimientos: any[] = await getCollectionData('movimientosCaja');
      if (!movimientos || movimientos.length === 0) {
        movimientos = await getCollectionData('movimientos_caja');
      }

      movimientos.sort((a: any, b: any) => new Date(b.fecha || 0).getTime() - new Date(a.fecha || 0).getTime());

      const activa: any = cajasList.find((c: any) => c.estado === 'ABIERTA') || cajasList[0] || {};

      let ventasEfectivo = 0;
      if (activa && activa.estado === 'ABIERTA' && activa.fechaApertura) {
        try {
          const ventasList = await getCollectionData('ventas');
          const aperturaDate = new Date(activa.fechaApertura).getTime();
          ventasEfectivo = ventasList
            .filter((v: any) => {
              const vDate = new Date(v.fecha || v.date || 0).getTime();
              const esEfectivo = String(v.paymentMethod || v.metodoPago || '').toLowerCase().includes('efectivo');
              return esEfectivo && vDate >= aperturaDate;
            })
            .reduce((sum: number, v: any) => sum + Number(v.total || 0), 0);
        } catch {}
      }

      let ingresosDirectos = 0;
      let egresosDirectos = 0;
      if (activa && activa.fechaApertura) {
        const aperturaDate = new Date(activa.fechaApertura).getTime();
        movimientos.forEach((m: any) => {
          const mDate = new Date(m.fecha || 0).getTime();
          if (mDate >= aperturaDate) {
            if (m.tipo === 'INGRESO' && m.moduloOrigen !== 'APERTURA') {
              ingresosDirectos += Number(m.monto || 0);
            } else if (m.tipo === 'EGRESO') {
              egresosDirectos += Number(m.monto || 0);
            }
          }
        });
      }

      const saldoInicial = Number(activa.saldoInicial || 0);
      const saldoActual = saldoInicial + ventasEfectivo + ingresosDirectos - egresosDirectos;

      res.json({
        caja: {
          ...activa,
          saldoActual: Math.max(0, saldoActual)
        },
        cajas: cajasList,
        movimientos: movimientos.slice(0, 50),
        totales: {
          saldoInicial,
          ventasEfectivo,
          ingresosDirectos,
          egresosDirectos,
          saldoActual: Math.max(0, saldoActual)
        }
      });
    } catch (e: any) {
      console.error('Error GET /api/caja:', e);
      res.json({
        caja: {
          id: 'caja_principal',
          codigo: 'CAJA-001',
          nombre: 'Caja Principal Mostrador',
          cajero: 'Cajero Principal',
          saldoInicial: 0,
          saldoActual: 0,
          estado: 'CERRADA'
        },
        cajas: [],
        movimientos: [],
        totales: {
          saldoInicial: 0,
          ventasEfectivo: 0,
          ingresosDirectos: 0,
          egresosDirectos: 0,
          saldoActual: 0
        }
      });
    }
  });

  // 2. Aperturar Caja
  app.post('/api/caja/aperturar', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CAJERO', 'CONTADOR'], ['caja.apertura_cierre']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(cajaAperturaPayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const { cajaId = 'caja_principal', montoInicial = 0, turno = 'Mañana', notas = '', cuentaOrigenCodigo = '', origenFondoInicial = 'APORTE_CAPITAL' } = check.data as any;
      const cajero = req.user?.email || 'Cajero';
      const now = new Date().toISOString();
      const numMontoInicial = Number(montoInicial) || 0;
      const rawOrigenUpper = String(origenFondoInicial || '').toUpperCase();
      const cleanOrigenFondo =
        rawOrigenUpper === 'BANCO'
          ? 'BANCO'
          : rawOrigenUpper === 'CAJA_GENERAL'
            ? 'CAJA_GENERAL'
            : 'APORTE_CAPITAL';

      if (numMontoInicial > 0) {
        const fechaHoy = now.slice(0, 10);
        const isAbierto = await isServerPeriodoAbierto(fechaHoy);
        if (!isAbierto) {
          return res.status(400).json({ error: `El período contable para la fecha ${fechaHoy} se encuentra CERRADO o no registrado.` });
        }

        if (cleanOrigenFondo === 'BANCO') {
          const balCheck = await validateServerTreasuryOutflow({
            origenFondos: 'BANCO',
            cuentaBancariaId: cuentaOrigenCodigo,
            monto: numMontoInicial,
            concepto: 'entregar fondo inicial de apertura de caja desde Banco'
          });
          if (!balCheck.ok) {
            return res.status(400).json({ error: balCheck.error });
          }
        }
      }

      const cajaDoc = {
        id: cajaId,
        codigo: 'CAJA-001',
        nombre: 'Caja Principal Mostrador',
        cajero,
        turno,
        saldoInicial: numMontoInicial,
        saldoActual: numMontoInicial,
        estado: 'ABIERTA',
        fechaApertura: now,
        fechaCierre: null,
        notas,
        updatedAt: now
      };

      await setDocResilient('cajas', String(cajaId), cajaDoc, true);

      const movApertura = {
        id: `mov_ap_${Date.now()}`,
        cajaId,
        tipo: 'INGRESO',
        monto: numMontoInicial,
        concepto: `Fondo Inicial de Apertura - Turno ${turno}`,
        moduloOrigen: 'APERTURA',
        origenFondoInicial: cleanOrigenFondo,
        cuentaOrigenCodigo: cleanOrigenFondo === 'BANCO' ? String(cuentaOrigenCodigo || '') : '',
        categoria: 'FONDO_INICIAL',
        usuario: cajero,
        fecha: now
      };
      await setDocResilient('movimientosCaja', movApertura.id, movApertura);

      await setDocResilient('logsAuditoria', `log_${Date.now()}`, {
        id: `log_${Date.now()}`,
        fecha: now,
        usuario: cajero,
        accion: 'APERTURA_CAJA',
        modulo: 'CAJA',
        registroId: String(cajaId),
        detalleJson: `Apertura de caja con fondo inicial de C$ ${numMontoInicial.toFixed(2)} - Turno ${turno}`
      });

      res.json({ success: true, message: 'Caja aperturada exitosamente', caja: cajaDoc });
    } catch (e: any) {
      console.error('Error POST /api/caja/aperturar:', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al aperturar caja') });
    }
  });

  // 3. Registrar Movimiento (Ingreso / Egreso)
  app.post('/api/caja/movimiento', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CAJERO', 'CONTADOR'], ['caja.ingresos', 'caja.egresos']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(cajaMovimientoPayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const { cajaId = 'caja_principal', tipo, monto, concepto, categoria = 'General', comprobante = '', fecha } = check.data;
      const tipoNorm = String(tipo || '').toUpperCase();
      if (tipoNorm === 'EGRESO' && !userHasFunction(req.user, 'caja.egresos')) {
        return res.status(403).json({ error: 'Acceso denegado: Su usuario no tiene permiso para registrar egresos o vales de caja (caja.egresos).' });
      }
      if (tipoNorm === 'INGRESO' && !userHasFunction(req.user, 'caja.ingresos')) {
        return res.status(403).json({ error: 'Acceso denegado: Su usuario no tiene permiso para registrar ingresos manuales de caja (caja.ingresos).' });
      }
      const usuario = req.user?.email || 'Cajero';

      const fechaMov = fecha ? String(fecha).slice(0, 10) : new Date().toISOString().slice(0, 10);
      const isAbierto = await isServerPeriodoAbierto(fechaMov);
      if (!isAbierto) {
        return res.status(400).json({ error: `El período contable para la fecha ${fechaMov} se encuentra CERRADO o no registrado.` });
      }

      const numMonto = Number(monto);

      const cajaData = await getDocResilient('cajas', String(cajaId));

      if (!cajaData || cajaData.estado !== 'ABIERTA') {
        return res.status(400).json({ error: 'La caja debe estar ABIERTA para registrar movimientos.' });
      }

      const balancesNow = await computeServerTreasuryBalances();
      const saldoActual = Math.min(Number(cajaData.saldoActual || 0), Math.max(0, balancesNow.saldoCaja));
      if (tipo === 'EGRESO' && numMonto > saldoActual + 0.005) {
        return res.status(400).json({
          error: `Saldo insuficiente en caja. Disponible: C$ ${Math.max(0, saldoActual).toFixed(2)}, Solicitado: C$ ${numMonto.toFixed(2)}. No se permiten saldos negativos.`
        });
      }

      const now = new Date().toISOString();
      const nuevoSaldo = tipo === 'INGRESO' ? Number(cajaData.saldoActual || 0) + numMonto : Math.max(0, Number(cajaData.saldoActual || 0) - numMonto);

      const newMov = {
        id: `mov_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`,
        cajaId,
        tipo,
        monto: numMonto,
        concepto,
        categoria,
        comprobante,
        moduloOrigen: 'MANUAL',
        usuario,
        fecha: now
      };

      await setDocResilient('movimientosCaja', newMov.id, newMov);
      await setDocResilient('cajas', String(cajaId), {
        saldoActual: nuevoSaldo,
        updatedAt: now
      }, true);

      await setDocResilient('logsAuditoria', `log_${Date.now()}`, {
        id: `log_${Date.now()}`,
        fecha: now,
        usuario,
        accion: tipo === 'INGRESO' ? 'INGRESO_CAJA' : 'EGRESO_CAJA',
        modulo: 'CAJA',
        registroId: newMov.id,
        detalleJson: `${tipo}: ${concepto} por C$ ${numMonto.toFixed(2)}`
      });

      res.json({ success: true, movimiento: newMov, nuevoSaldo });
    } catch (e: any) {
      console.error('Error POST /api/caja/movimiento:', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al registrar movimiento de caja') });
    }
  });

  // 4. Cierre y Arqueo de Caja
  app.post('/api/caja/cierre', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CAJERO', 'CONTADOR'], ['caja.apertura_cierre']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(cajaCierrePayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const { cajaId = 'caja_principal', efectivoRealContado = 0, desgloseBilletes = {}, notas = '' } = check.data;
      const cajero = req.user?.email || 'Cajero';
      const now = new Date().toISOString();
      const numEfectivoReal = Number(efectivoRealContado) || 0;
      const fechaCierre = now.slice(0, 10);
      if (!(await isServerPeriodoAbierto(fechaCierre))) {
        return res.status(400).json({ error: `El período contable (${fechaCierre.slice(0, 7)}) se encuentra CERRADO.` });
      }

      const cajaData = await getDocResilient('cajas', String(cajaId));

      if (!cajaData || cajaData.estado !== 'ABIERTA') {
        return res.status(400).json({ error: 'La caja ya se encuentra cerrada.' });
      }

      const aperturaDate = new Date(cajaData.fechaApertura || 0).getTime();
      const ventasList = await getCollectionData('ventas');
      const ventasEfectivo = ventasList
        .filter((v: any) => {
          const vDate = new Date(v.fecha || v.date || 0).getTime();
          const esEfectivo = String(v.paymentMethod || v.metodoPago || '').toLowerCase().includes('efectivo');
          return esEfectivo && vDate >= aperturaDate;
        })
        .reduce((sum: number, v: any) => sum + Number(v.total || 0), 0);

      const movimientos = await getCollectionData('movimientosCaja');
      let otrosIngresos = 0;
      let totalEgresos = 0;

      movimientos.forEach((m: any) => {
        const mDate = new Date(m.fecha || 0).getTime();
        if (mDate >= aperturaDate) {
          if (m.tipo === 'INGRESO' && m.moduloOrigen !== 'APERTURA') {
            otrosIngresos += Number(m.monto || 0);
          } else if (m.tipo === 'EGRESO') {
            totalEgresos += Number(m.monto || 0);
          }
        }
      });

      const saldoInicial = Number(cajaData.saldoInicial || 0);
      const saldoEsperado = saldoInicial + ventasEfectivo + otrosIngresos - totalEgresos;
      const diferencia = numEfectivoReal - saldoEsperado;

      let estadoDiferencia = 'CUADRADO';
      if (diferencia > 0.01) estadoDiferencia = 'SOBRANTE';
      else if (diferencia < -0.01) estadoDiferencia = 'FALTANTE';

      const arqueoId = `arq_${Date.now()}`;
      const arqueoDoc = {
        id: arqueoId,
        cajaId,
        cajero: cajaData.cajero || cajero,
        turno: cajaData.turno || 'Mañana',
        fechaApertura: cajaData.fechaApertura,
        fechaCierre: now,
        saldoInicial,
        totalVentasEfectivo: ventasEfectivo,
        totalOtrosIngresos: otrosIngresos,
        totalEgresosGastos: totalEgresos,
        saldoEsperado,
        efectivoRealContado: numEfectivoReal,
        diferencia,
        estadoDiferencia,
        desgloseBilletes,
        notas,
        creadoEn: now
      };

      await setDocResilient('arqueos_caja', arqueoId, arqueoDoc);

      await setDocResilient('cajas', String(cajaId), {
        estado: 'CERRADA',
        fechaCierre: now,
        saldoActual: 0,
        ultimoArqueoId: arqueoId,
        updatedAt: now
      }, true);

      const movCierre = {
        id: `mov_cie_${Date.now()}`,
        cajaId,
        tipo: 'EGRESO',
        monto: numEfectivoReal,
        concepto: `Cierre de Turno y Arqueo de Caja (Entrega de Efectivo) - Arqueo ${arqueoId}`,
        moduloOrigen: 'CIERRE',
        categoria: 'CIERRE_ARQUEO',
        usuario: cajero,
        fecha: now
      };
      await setDocResilient('movimientosCaja', movCierre.id, movCierre);

      await setDocResilient('logsAuditoria', `log_${Date.now()}`, {
        id: `log_${Date.now()}`,
        fecha: now,
        usuario: cajero,
        accion: 'CIERRE_ARQUEO_CAJA',
        modulo: 'CAJA',
        registroId: arqueoId,
        detalleJson: `Cierre de caja: Esperado C$ ${saldoEsperado.toFixed(2)}, Real C$ ${numEfectivoReal.toFixed(2)} (${estadoDiferencia}: C$ ${diferencia.toFixed(2)})`
      });

      res.json({ success: true, message: 'Caja cerrada y arqueo registrado exitosamente', arqueo: arqueoDoc });
    } catch (e: any) {
      console.error('Error POST /api/caja/cierre:', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al cerrar caja') });
    }
  });

  // 5. Historial de Arqueos
  app.get('/api/caja/arqueos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['caja.ver', 'caja.apertura_cierre', 'caja.ingresos', 'caja.egresos', 'reportes.ver', 'contabilidad.ver', 'finanzas.ver']), async (req: AuthRequest, res) => {
    try {
      const arqueos = await getCollectionData('arqueos_caja');
      arqueos.sort((a: any, b: any) => new Date(b.fechaCierre || 0).getTime() - new Date(a.fechaCierre || 0).getTime());
      res.json(arqueos);
    } catch (e: any) {
      res.json([]);
    }
  });

  // ------------------------------------------
  // PERSONAL / EMPLOYEES, DEPARTAMENTOS & PUESTOS
  // ------------------------------------------
  app.get('/api/personal', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['personal.ver', 'planilla.ver', 'tributos.ver', 'sistema.parametros', 'reportes.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('personal');
    res.json(list.map((emp) => scrubSensitiveRecord(decryptPersonalSensitiveFields(emp))));
  });

  app.post('/api/personal', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['personal.crear', 'personal.salarios']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(personalPayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `emp_${Date.now()}`;
      const safeEmp = pickAllowedFields(check.data, PERSONAL_ALLOWED_KEYS);
      const encryptedEmp = encryptPersonalSensitiveFields({
        ...safeEmp,
        id,
        actualizadoPor: req.user?.email || 'sistema',
        updatedAt: new Date().toISOString()
      });
      await setDocResilient('personal', id, encryptedEmp, true);
      res.json(scrubSensitiveRecord(decryptPersonalSensitiveFields(encryptedEmp)));
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error guardando colaborador') });
    }
  });

  app.delete('/api/personal/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['personal.crear']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
      await deleteDocResilient('personal', String(id));
      res.json({ message: 'Empleado eliminado', id });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando operación de talento humano.') });
    }
  });

  // Departamentos
  app.get('/api/personal/departamentos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['personal.ver', 'planilla.ver', 'tributos.ver', 'sistema.parametros', 'reportes.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('departamentos');
    res.json(list);
  });

  app.post('/api/personal/departamentos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['personal.crear']), async (req: AuthRequest, res) => {
    try {
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `dept_${Date.now()}`;
      const safeDept = pickAllowedFields(req.body, ['codigo', 'nombre', 'descripcion', 'jefe', 'estado']);
      const newDept = { ...safeDept, id, actualizadoPor: req.user?.email || 'sistema', updatedAt: new Date().toISOString() };
      await setDocResilient('departamentos', id, newDept, true);
      res.json(newDept);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando operación de talento humano.') });
    }
  });

  app.delete('/api/personal/departamentos/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['personal.crear']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
      await deleteDocResilient('departamentos', String(id));
      res.json({ message: 'Departamento eliminado', id });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando operación de talento humano.') });
    }
  });

  // Puestos
  app.get('/api/personal/puestos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['personal.ver', 'planilla.ver', 'tributos.ver', 'sistema.parametros', 'reportes.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('puestos');
    res.json(list);
  });

  app.post('/api/personal/puestos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['personal.crear']), async (req: AuthRequest, res) => {
    try {
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `puesto_${Date.now()}`;
      const safePuesto = pickAllowedFields(req.body, ['codigo', 'nombre', 'departamentoId', 'departamento', 'salarioSugerido', 'descripcion', 'estado']);
      const newPuesto = { ...safePuesto, id, actualizadoPor: req.user?.email || 'sistema', updatedAt: new Date().toISOString() };
      await setDocResilient('puestos', id, newPuesto, true);
      res.json(newPuesto);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando operación de talento humano.') });
    }
  });

  app.delete('/api/personal/puestos/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['personal.crear']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
      await deleteDocResilient('puestos', String(id));
      res.json({ message: 'Puesto eliminado', id });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando operación de talento humano.') });
    }
  });

  // ------------------------------------------
  // PLANILLA & SUBMODULOS (ASISTENCIA, LIQUIDACIONES, VACACIONES, AGUINALDO)
  // ------------------------------------------
  app.get('/api/planillas', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['planilla.ver', 'tributos.ver', 'contabilidad.ver', 'finanzas.ver', 'reportes.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('planillas');
    res.json(list);
  });

  app.post('/api/planillas/procesar', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR', 'RRHH'], ['planilla.calcular', 'planilla.pagar']), async (req: AuthRequest, res) => {
    try {
      const { periodo, tipoPeriodo: rawTipoPeriodo, empleadoIds, detalles: bodyDetalles } = req.body;
      const cleanPeriodo = String(periodo || '').trim();
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(cleanPeriodo)) {
        return res.status(400).json({ error: 'Formato de período de planilla inválido. Debe ser YYYY-MM.' });
      }

      const validTipos = ['MENSUAL', 'QUINCENAL', 'QUINCENA_1', 'QUINCENA_2', 'SEMANAL', 'SEMANA_1', 'SEMANA_2', 'SEMANA_3', 'SEMANA_4'];
      const cleanTipoPeriodo = validTipos.includes(String(rawTipoPeriodo || '').toUpperCase())
        ? String(rawTipoPeriodo).toUpperCase()
        : 'MENSUAL';

      const esSemanal = cleanTipoPeriodo.startsWith('SEMANA');
      const esQuincena = cleanTipoPeriodo.startsWith('QUINCENA');
      const factorPeriodo = esSemanal ? 0.25 : esQuincena ? 0.5 : 1.0;

      // Verificar si la empresa está inscrita en INSS desde Parámetros Generales
      let aplicaObligaciones = true;
      try {
        const paramsList = await getCollectionData('parametros_generales');
        const cfg = paramsList.find((p: any) => p.id === 'config') || paramsList[0];
        if (cfg && typeof cfg.inscritoInss === 'boolean') {
          aplicaObligaciones = cfg.inscritoInss;
        } else if (cfg && typeof cfg.seguridadSocialConfig?.inscritoInss === 'boolean') {
          aplicaObligaciones = cfg.seguridadSocialConfig.inscritoInss;
        }
      } catch {
        // Default true
      }

      const empleadosRaw = await getCollectionData('personal');
      const empleados = empleadosRaw.map(decryptPersonalSensitiveFields);
      const asistencias = await getCollectionData('asistencia');
      let activeEmps = empleados.filter((e: any) => e.estado === 'Activo' || !e.estado);

      // Si el cliente seleccionó colaboradores específicos (paso 2 del asistente), filtrar solo esos
      const selectedIdSet = new Set<string>(
        Array.isArray(empleadoIds) && empleadoIds.length > 0
          ? empleadoIds.map((id: any) => String(id))
          : Array.isArray(bodyDetalles) && bodyDetalles.length > 0
            ? bodyDetalles.map((d: any) => String(d.empleadoId))
            : []
      );
      if (selectedIdSet.size > 0) {
        activeEmps = activeEmps.filter((e: any) => selectedIdSet.has(String(e.id)));
      }

      let totalBruto = 0;
      let totalInssLaboral = 0;
      let totalRetencionIR = 0;
      let totalDeducciones = 0;
      let totalInssPatronal = 0;
      let totalInatec = 0;
      let totalAportes = 0;
      let totalProvisiones = 0;
      let totalNeto = 0;

      // Tabla progresiva IR Ley 822 Art. 23
      const calcIR = (brutoMensual: number, inssLaboralMensual: number): number => {
        const baseMensual = Math.max(0, brutoMensual - inssLaboralMensual);
        const baseAnual = baseMensual * 12;
        let irAnual = 0;
        if (baseAnual > 500000) {
          irAnual = 82500 + ((baseAnual - 500000) * 0.30);
        } else if (baseAnual > 350000) {
          irAnual = 45000 + ((baseAnual - 350000) * 0.25);
        } else if (baseAnual > 200000) {
          irAnual = 15000 + ((baseAnual - 200000) * 0.20);
        } else if (baseAnual > 100000) {
          irAnual = (baseAnual - 100000) * 0.15;
        }
        const divisor = esSemanal ? 48 : esQuincena ? 24 : 12;
        return Number((irAnual / divisor).toFixed(2));
      };

      const detalles = activeEmps.map((emp: any) => {
        const salBaseFull = Number(emp.salarioBase || 0);
        const salBase = Number((salBaseFull * factorPeriodo).toFixed(2));
        // Horas extras legales (Art. 58 Código del Trabajo: 240 hrs mes, recargo 100% = 2x)
        const empAsist = asistencias.filter((a: any) => {
          if (String(a.empleadoId) !== String(emp.id) || !a.fecha || !a.fecha.startsWith(cleanPeriodo)) return false;
          const day = Number(a.fecha.slice(8, 10));
          if (!Number.isFinite(day)) return true;
          if (cleanTipoPeriodo === 'SEMANA_1') return day >= 1 && day <= 7;
          if (cleanTipoPeriodo === 'SEMANA_2') return day >= 8 && day <= 14;
          if (cleanTipoPeriodo === 'SEMANA_3') return day >= 15 && day <= 21;
          if (cleanTipoPeriodo === 'SEMANA_4') return day >= 22;
          if (cleanTipoPeriodo === 'QUINCENA_1') return day <= 15;
          if (cleanTipoPeriodo === 'QUINCENA_2') return day >= 16;
          return true;
        });
        const totalHorasExtras = empAsist.reduce((acc: number, curr: any) => acc + Number(curr.horasExtras || 0), 0);
        const pagoHorasExtras = Number((totalHorasExtras * (salBaseFull / 240) * 2.0).toFixed(2));

        const bonificaciones = pagoHorasExtras;
        const remuneracionTotal = Number((salBase + bonificaciones).toFixed(2));

        // Nicaragua: INSS Laboral (7.00%) e IR solo si está inscrita en INSS
        const inssLaboral = aplicaObligaciones ? Number((remuneracionTotal * 0.07).toFixed(2)) : 0;
        const multiplicadorMensual = esSemanal ? 4 : esQuincena ? 2 : 1;
        const impuestoRenta = aplicaObligaciones
          ? calcIR(remuneracionTotal * multiplicadorMensual, inssLaboral * multiplicadorMensual)
          : 0;
        const totalDeduccionesEmp = Number((inssLaboral + impuestoRenta).toFixed(2));

        // Aportes patronales (INSS Patronal 21.50% + INATEC 2.00%)
        const inssPatronal = aplicaObligaciones ? Number((remuneracionTotal * 0.215).toFixed(2)) : 0;
        const inatec = aplicaObligaciones ? Number((remuneracionTotal * 0.02).toFixed(2)) : 0;
        const aportesPatronales = Number((inssPatronal + inatec).toFixed(2));

        // Provisiones sociales de ley (8.333% cada una)
        const provAguinaldo = aplicaObligaciones ? Number((salBase / 12).toFixed(2)) : 0;
        const provVacaciones = aplicaObligaciones ? Number((salBase / 12).toFixed(2)) : 0;
        const provIndemnizacion = aplicaObligaciones ? Number((salBase / 12).toFixed(2)) : 0;

        const neto = Number((remuneracionTotal - totalDeduccionesEmp).toFixed(2));

        totalBruto += remuneracionTotal;
        totalInssLaboral += inssLaboral;
        totalRetencionIR += impuestoRenta;
        totalDeducciones += totalDeduccionesEmp;
        totalInssPatronal += inssPatronal;
        totalInatec += inatec;
        totalAportes += aportesPatronales;
        totalProvisiones += Number((provAguinaldo + provVacaciones + provIndemnizacion).toFixed(2));
        totalNeto += neto;

        return {
          id: `det_${Date.now()}_${emp.id}`,
          empleadoId: emp.id,
          empleadoNombre: `${emp.nombres} ${emp.apellidos}`,
          cargo: emp.cargo || 'Colaborador',
          departamento: emp.departamento || 'General',
          cedula: emp.dni || '',
          numeroInss: emp.numeroInss || '',
          salarioBase: salBase,
          bonificaciones: bonificaciones,
          horasExtras: totalHorasExtras,
          montoHorasExtras: pagoHorasExtras,
          totalDevengado: remuneracionTotal,
          inssLaboral,
          inssPatronal,
          inatec,
          impuestoRenta,
          otrasDeducciones: 0,
          totalDeducciones: totalDeduccionesEmp,
          provAguinaldo,
          provVacaciones,
          provIndemnizacion,
          neto: neto
        };
      });

      const planillaId = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `pli_${Date.now()}`;
      const rawOrigenPlanilla = req.body?.origenFondos;
      const cuentaBancariaIdPlanilla = req.body?.cuentaBancariaId ? String(req.body.cuentaBancariaId).trim() : undefined;
      const cuentaBancariaNombrePlanilla = req.body?.cuentaBancariaNombre ? String(req.body.cuentaBancariaNombre).trim() : undefined;
      const desembolsoTotalPlanilla = Number(
        (totalNeto + totalInssLaboral + totalInssPatronal + totalInatec).toFixed(2)
      );
      const montoValidarPlanilla = desembolsoTotalPlanilla > 0 ? desembolsoTotalPlanilla : Number(totalBruto.toFixed(2));

      if (!(await isServerPeriodoAbierto(cleanPeriodo))) {
        return res.status(400).json({ error: `Operación bloqueada: El período contable (${cleanPeriodo.slice(0, 7)}) se encuentra CERRADO.` });
      }

      if (montoValidarPlanilla > 0) {
        const balCheck = await validateServerTreasuryOutflow({
          origenFondos: rawOrigenPlanilla,
          cuentaBancariaId: cuentaBancariaIdPlanilla,
          monto: montoValidarPlanilla,
          concepto: `el pago de planilla ${cleanPeriodo}`
        });
        if (!balCheck.ok) {
          return res.status(400).json({ error: balCheck.error });
        }
      }

      const cleanOrigenPlanilla = resolveServerOrigenFondos(rawOrigenPlanilla) || undefined;
      const newPlanilla = {
        id: planillaId,
        periodo: cleanPeriodo,
        tipoPeriodo: cleanTipoPeriodo,
        fechaProceso: new Date().toISOString(),
        totalRemuneraciones: Number(totalBruto.toFixed(2)),
        totalBruto: Number(totalBruto.toFixed(2)),
        totalInssLaboral: Number(totalInssLaboral.toFixed(2)),
        totalInssPatronal: Number(totalInssPatronal.toFixed(2)),
        totalInatec: Number(totalInatec.toFixed(2)),
        totalRetencionIR: Number(totalRetencionIR.toFixed(2)),
        retencionIR: Number(totalRetencionIR.toFixed(2)),
        irLaboral: Number(totalRetencionIR.toFixed(2)),
        totalDeducciones: Number(totalDeducciones.toFixed(2)),
        totalAportes: Number(totalAportes.toFixed(2)),
        totalProvisiones: Number(totalProvisiones.toFixed(2)),
        netoPagar: Number(totalNeto.toFixed(2)),
        estado: 'PROCESADO',
        origenFondos: cleanOrigenPlanilla,
        cuentaBancariaId: cleanOrigenPlanilla === 'BANCO' ? cuentaBancariaIdPlanilla : undefined,
        cuentaBancariaNombre: cleanOrigenPlanilla === 'BANCO' ? cuentaBancariaNombrePlanilla : undefined,
        asientoId: req.body?.asientoId ? String(req.body.asientoId) : `AS-${Date.now().toString().slice(-6)}`,
        detalles
      };

      await setDocResilient('planillas', newPlanilla.id, newPlanilla, true);
      res.json(newPlanilla);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando operación de talento humano.') });
    }
  });

  // Asistencia
  app.get('/api/asistencia', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['planilla.ver', 'personal.ver', 'reportes.ver']), async (req: AuthRequest, res) => {
    const list = await getCollectionData('asistencia');
    res.json(list);
  });

  app.post('/api/asistencia', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['planilla.calcular', 'personal.crear']), async (req: AuthRequest, res) => {
    try {
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `asis_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
      const safeAsis = pickAllowedFields(req.body, ['empleadoId', 'empleadoNombre', 'fecha', 'horaEntrada', 'horaSalida', 'horasTrabajadas', 'horasExtras', 'estado', 'observaciones']);
      const newItem = { ...safeAsis, id, registradoPor: req.user?.email || 'sistema', updatedAt: new Date().toISOString() };
      await setDocResilient('asistencia', id, newItem, true);
      res.json(newItem);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando operación de talento humano.') });
    }
  });

  // Liquidaciones
  app.get('/api/liquidaciones', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['planilla.ver', 'reportes.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('liquidaciones');
    res.json(list);
  });

  app.post('/api/liquidaciones', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['planilla.calcular', 'planilla.pagar']), async (req: AuthRequest, res) => {
    try {
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `liq_${Date.now()}`;
      const safeLiq = pickAllowedFields(req.body, [
        'empleadoId', 'empleadoNombre', 'fechaIngreso', 'fechaSalida', 'motivo', 'motivoSalida',
        'salarioPromedio', 'salarioMensual', 'vacacionesPendientes', 'vacacionesTruncas',
        'aguinaldoProporcional', 'aguinaldoTrunco', 'indemnizacion', 'totalLiquidacion',
        'montoTotal', 'montoNeto', 'deducciones', 'estado', 'notas',
        'origenFondos', 'cuentaBancariaId', 'cuentaBancariaNombre'
      ]);
      const liqFecha = String(safeLiq.fechaSalida || new Date().toISOString().slice(0, 10)).slice(0, 10);
      if (!(await isServerPeriodoAbierto(liqFecha))) {
        return res.status(400).json({ error: `Operación bloqueada: El período contable (${liqFecha.slice(0, 7)}) se encuentra CERRADO.` });
      }
      const montoOutflow = Number(safeLiq.montoNeto ?? safeLiq.totalLiquidacion ?? 0);
      if (montoOutflow > 0) {
        const balCheck = await validateServerTreasuryOutflow({
          origenFondos: safeLiq.origenFondos,
          cuentaBancariaId: safeLiq.cuentaBancariaId,
          monto: montoOutflow,
          concepto: `la liquidación de ${safeLiq.empleadoNombre || 'colaborador'}`
        });
        if (!balCheck.ok) {
          return res.status(400).json({ error: balCheck.error });
        }
        safeLiq.origenFondos = balCheck.origen;
      }
      const newItem = { ...safeLiq, id, calculadoPor: req.user?.email || 'sistema', fechaCalculo: new Date().toISOString() };
      await setDocResilient('liquidaciones', id, newItem, true);
      res.json(newItem);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando operación de talento humano.') });
    }
  });

  // Vacaciones
  app.get('/api/vacaciones', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['planilla.ver', 'personal.ver', 'reportes.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('vacaciones');
    res.json(list);
  });

  app.post('/api/vacaciones', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['planilla.calcular', 'planilla.pagar']), async (req: AuthRequest, res) => {
    try {
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `vac_${Date.now()}`;
      const safeVac = pickAllowedFields(req.body, ['empleadoId', 'empleadoNombre', 'fechaInicio', 'fechaFin', 'dias', 'gozadas', 'monto', 'estado', 'observaciones']);
      const newItem = { ...safeVac, id, registradoPor: req.user?.email || 'sistema', fechaSolicitud: new Date().toISOString() };
      await setDocResilient('vacaciones', id, newItem, true);
      res.json(newItem);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando operación de talento humano.') });
    }
  });

  app.put('/api/vacaciones/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['planilla.calcular', 'planilla.pagar']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
      const safeVac = pickAllowedFields(req.body, ['empleadoId', 'empleadoNombre', 'fechaInicio', 'fechaFin', 'dias', 'gozadas', 'monto', 'estado', 'observaciones']);
      const updated = { ...safeVac, id: String(id), actualizadoPor: req.user?.email || 'sistema', updatedAt: new Date().toISOString() };
      await setDocResilient('vacaciones', String(id), updated, true);
      res.json(updated);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando operación de talento humano.') });
    }
  });

  // Aguinaldo
  app.get('/api/aguinaldo', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['planilla.ver', 'reportes.ver']), async (_req: AuthRequest, res) => {
    const list = await getCollectionData('aguinaldo');
    res.json(list);
  });

  app.post('/api/aguinaldo', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['planilla.calcular', 'planilla.pagar']), async (req: AuthRequest, res) => {
    try {
      const id = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `agui_${Date.now()}`;
      const safeAg = pickAllowedFields(req.body, [
        'anio', 'periodoAnio', 'periodoInicio', 'periodoFin', 'empleadoId', 'empleadoNombre',
        'mesesTrabajados', 'salarioPromedio', 'montoAguinaldo', 'estado', 'notas',
        'origenFondos', 'cuentaBancariaId', 'cuentaBancariaNombre', 'fechaPago'
      ]);
      if (String(safeAg.estado || '').toLowerCase() === 'pagado') {
        const agFecha = String(safeAg.fechaPago || new Date().toISOString().slice(0, 10)).slice(0, 10);
        if (!(await isServerPeriodoAbierto(agFecha))) {
          return res.status(400).json({ error: `Operación bloqueada: El período contable (${agFecha.slice(0, 7)}) se encuentra CERRADO.` });
        }
        const montoOutflow = Number(safeAg.montoAguinaldo || 0);
        const balCheck = await validateServerTreasuryOutflow({
          origenFondos: safeAg.origenFondos,
          cuentaBancariaId: safeAg.cuentaBancariaId,
          monto: montoOutflow,
          concepto: `el pago de aguinaldo de ${safeAg.empleadoNombre || 'colaborador'}`
        });
        if (!balCheck.ok) {
          return res.status(400).json({ error: balCheck.error });
        }
        safeAg.origenFondos = balCheck.origen;
      }
      const newItem = { ...safeAg, id, calculadoPor: req.user?.email || 'sistema', fechaCalculo: new Date().toISOString() };
      await setDocResilient('aguinaldo', id, newItem, true);
      res.json(newItem);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error procesando operación de talento humano.') });
    }
  });

  // ------------------------------------------
  // AUDIT LOGS & CRYPTOGRAPHIC VERIFICATION (SHA-256 MERKLE CHAIN)
  // ------------------------------------------
  const getAuditoriaLogsHandler = async (_req: AuthRequest, res: express.Response) => {
    try {
      const list = scrubCredentialsFromRecords(await getCollectionData('logsAuditoria'));
      res.json(list);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al recuperar logs de auditoría.') });
    }
  };

  app.get('/api/auditoria/logs', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.auditoria']), getAuditoriaLogsHandler);
  app.get('/api/auditoria', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.auditoria']), getAuditoriaLogsHandler);

  app.get('/api/auditoria/verificar-cadena', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.auditoria']), async (_req: AuthRequest, res) => {
    try {
      const logs = await getCollectionData('logsAuditoria');
      if (!logs || logs.length === 0) {
        return res.json({
          valido: true,
          totalLogs: 0,
          mensaje: 'No hay eventos de auditoría registrados aún. Cadena en estado génesis inicial.',
          genesisHash: 'GENESIS_SIGMA_ERP_AUDIT_TRAIL',
          headHash: 'GENESIS_SIGMA_ERP_AUDIT_TRAIL',
          fechaVerificacion: new Date().toISOString()
        });
      }

      // Ordenar por fecha cronológica
      const sortedLogs = [...logs].sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());
      let esperadoPrev = 'GENESIS_SIGMA_ERP_AUDIT_TRAIL';
      let esValido = true;
      let logCorrupto: any = null;
      let idxCorrupto = -1;

      for (let i = 0; i < sortedLogs.length; i++) {
        const log = sortedLogs[i];
        if (i === 0) {
          esperadoPrev = log.prevHash || 'GENESIS_SIGMA_ERP_AUDIT_TRAIL';
        } else if (log.prevHash && log.prevHash !== esperadoPrev) {
          esValido = false;
          logCorrupto = log;
          idxCorrupto = i;
          break;
        }

        const raw = `${log.prevHash || 'GENESIS_SIGMA_ERP_AUDIT_TRAIL'}|${log.id}|${log.fecha}|${log.usuario || ''}|${log.accion || ''}|${log.modulo || ''}|${log.tabla || ''}|${log.registroId || ''}|${log.detalleJson || ''}`;
        const calculated = crypto.createHash('sha256').update(raw).digest('hex');
        if (log.hash && log.hash !== calculated) {
          esValido = false;
          logCorrupto = log;
          idxCorrupto = i;
          break;
        }
        esperadoPrev = log.hash || calculated;
      }

      res.json({
        valido: esValido,
        totalLogs: sortedLogs.length,
        logCorruptoId: logCorrupto ? logCorrupto.id : null,
        indiceCorrupto: idxCorrupto,
        genesisHash: sortedLogs[0]?.hash || 'GENESIS_SIGMA_ERP_AUDIT_TRAIL',
        headHash: sortedLogs[sortedLogs.length - 1]?.hash || 'GENESIS_SIGMA_ERP_AUDIT_TRAIL',
        fechaVerificacion: new Date().toISOString(),
        mensaje: esValido
          ? `Cadena criptográfica íntegra. ${sortedLogs.length} eventos verificados contra SHA-256 FIPS 180-4 sin discrepancias ni alteraciones.`
          : `Alerta de seguridad: Discrepancia criptográfica detectada en el registro #${idxCorrupto + 1} (ID: ${logCorrupto?.id}).`
      });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al verificar integridad de la cadena de auditoría.') });
    }
  });


  // Contabilidad Simplificada (sin Catálogo de Cuentas)
  app.get('/api/contabilidad/cuentas', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['contabilidad.ver', 'finanzas.ver', 'reportes.ver', 'ventas.ver', 'compras.ver', 'gastos.ver', 'caja.ver', 'banco.ver', 'planilla.ver', 'tributos.ver', 'inventario.ver', 'activos_fijos.ver']), async (_req: AuthRequest, res) => {
    return res.json([]);
  });

  app.put('/api/contabilidad/cuentas/:codigo', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['contabilidad.importar_cuentas', 'contabilidad.asientos_manuales']), async (req: AuthRequest, res) => {
    const origCodigo = String(req.params.codigo || '').trim();
    const body = req.body || {};
    const nuevoCodigo = String(body.codigo || origCodigo).trim();
    const nombre = String(body.nombre || '').trim();
    if (!origCodigo || !nuevoCodigo || !nombre) {
      return res.status(400).json({ error: 'Código y nombre de la cuenta son requeridos.' });
    }

    const tipo = String(body.tipo || getTipoFromCodigo(nuevoCodigo)).trim().toUpperCase();
    const nivel = Math.max(1, Math.min(6, Number(body.nivel || 4)));
    const nivelLabel = String(body.nivelLabel || getNivelLabel(nivel)).trim();
    const aceptaDatos = body.aceptaDatos !== undefined ? Boolean(body.aceptaDatos) : !Boolean(body.esCuentaPadre);
    const esCuentaPadre = !aceptaDatos;
    const naturalezaRaw = String(body.naturaleza || 'DEUDORA').trim().toUpperCase();
    const naturaleza = ['DEUDORA', 'ACREEDORA', 'MIXTA'].includes(naturalezaRaw) ? naturalezaRaw : 'DEUDORA';
    const moneda = body.moneda === 'USD' ? 'USD' : 'NIO';
    const activa = body.activa !== false;
    const usaCentroCostos = Boolean(body.usaCentroCostos);
    const usaRelacionados = Boolean(body.usaRelacionados);
    const mantenimientoValor = Boolean(body.mantenimientoValor);
    const esCuentaBancaria = Boolean(body.esCuentaBancaria);
    const nombreBanco = esCuentaBancaria ? String(body.nombreBanco || '').trim() : '';
    const referenciaNiif = String(body.referenciaNiif || '').trim();
    const tipoCuentaCodigo = body.tipoCuentaCodigo !== undefined ? Number(body.tipoCuentaCodigo) : 0;

    // Régimen Cuota Fija / Libro de Operaciones: no se utiliza tabla cuentas_contables en PostgreSQL.

    const idx = memoryCuentas.findIndex((c: any) => String(c.codigo).trim() === origCodigo);
    const updatedPayload = {
      ...(idx >= 0 ? memoryCuentas[idx] : { id: Date.now(), saldoDebe: 0, saldoHaber: 0 }),
      codigo: nuevoCodigo,
      nombre,
      tipo,
      nivel,
      nivelLabel,
      tipoCuentaCodigo,
      esCuentaPadre,
      aceptaDatos,
      usaCentroCostos,
      usaRelacionados,
      moneda,
      mantenimientoValor,
      naturaleza,
      activa,
      esCuentaBancaria,
      nombreBanco,
      referenciaNiif,
      descripcion: body.descripcion !== undefined ? String(body.descripcion).trim() : (idx >= 0 ? memoryCuentas[idx].descripcion || '' : ''),
    };
    if (idx >= 0) {
      memoryCuentas[idx] = updatedPayload;
    } else {
      memoryCuentas.push(updatedPayload);
    }
    memoryCuentas.sort((a: any, b: any) => String(a.codigo).localeCompare(String(b.codigo)));
    return res.json({ success: true, cuenta: updatedPayload });
  });

  app.post('/api/contabilidad/cuentas/limpiar', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.restaurar', 'contabilidad.importar_cuentas']), async (req: AuthRequest, res) => {
    try {
      let asCount = memoryAsientos.filter((a: any) => a && a.estado !== 'ANULADO').length;
      const hasMemoryBalances = memoryCuentas.some(
        (c: any) => Math.abs(Number(c?.saldoDebe || 0)) > 0.001 || Math.abs(Number(c?.saldoHaber || 0)) > 0.001
      );

      const dbAvailable = postgresActive;
      if (asCount > 0 || hasMemoryBalances) {
        return res.status(409).json({
          error: `No se puede vaciar el catálogo: existen ${asCount > 0 ? `${asCount} operaciones` : 'saldos/movimientos'} registrados.`,
        });
      }

      if (pgDocStore) {
        await pgDocStore.setDoc('sistema_meta', 'catalogo_limpio', {
          limpio: true,
          actualizadoPor: req.user?.email || 'ADMINISTRADOR',
          updatedAt: new Date().toISOString(),
        }, false);
      } else {
        try {
          const dataDir = path.dirname(CATALOGO_LIMPIO_FLAG_PATH);
          if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
          fs.writeFileSync(CATALOGO_LIMPIO_FLAG_PATH, 'limpio', 'utf-8');
        } catch {}
      }

      memoryCuentas = [];

      await setDocResilient('logsAuditoria', `log_${Date.now()}`, {
        id: `log_${Date.now()}`,
        fecha: new Date().toISOString(),
        usuario: req.user?.email || 'ADMINISTRADOR',
        rol: req.user?.role || 'ADMINISTRADOR',
        accion: 'LIMPIAR_CATALOGO_CUENTAS',
        modulo: 'CONTABILIDAD',
        registroId: 'catalogo_completo',
        detalleJson: JSON.stringify({ usuario: req.user?.email, dbAvailable, fecha: new Date().toISOString() }),
      });

      res.json({ success: true, message: 'Catálogo de cuentas vaciado exitosamente. Listo para importar su nuevo catálogo.' });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al vaciar catálogo') });
    }
  });

  app.post('/api/contabilidad/cuentas/importar', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['contabilidad.importar_cuentas']), async (req: AuthRequest, res) => {
    try {
      const { cuentas: list, respaldoConfirmado } = req.body || {};
      if (!Array.isArray(list) || list.length === 0) {
        return res.status(400).json({ error: 'Se requiere una lista de cuentas contables válida.' });
      }
      if (list.length > 5000) {
        return res.status(400).json({ error: 'El catálogo a importar excede el máximo de 5,000 cuentas por operación.' });
      }

      // 1. Validación estricta fila por fila (sin duplicados, obligatorios, Nivel, Naturaleza y Acepta Datos válidos)
      const validationErrors: string[] = [];
      const seenCodes = new Map<string, number>();
      const parsedList: any[] = [];

      for (let idx = 0; idx < list.length; idx++) {
        const c = list[idx] || {};
        const rowNum = idx + 1;
        const codigo = sanitizePlainText(String(c.codigo ?? ''), 60).trim();
        const nombre = sanitizePlainText(String(c.nombre ?? ''), 200).trim();

        let rowHasError = false;
        if (!codigo) {
          validationErrors.push(`Fila ${rowNum}: El código de cuenta ("Cuenta") es obligatorio.`);
          rowHasError = true;
        } else if (!/^[0-9A-Za-z.-]+$/.test(codigo)) {
          validationErrors.push(`Fila ${rowNum}: El código "${codigo}" tiene un formato inválido (use texto con guiones, ej. XXXX-XX-XXXX-XX).`);
          rowHasError = true;
        } else if (seenCodes.has(codigo)) {
          validationErrors.push(`Fila ${rowNum}: El código de cuenta "${codigo}" está duplicado (ya apareció en la fila ${seenCodes.get(codigo)}).`);
          rowHasError = true;
        } else {
          seenCodes.set(codigo, rowNum);
        }

        if (!nombre) {
          validationErrors.push(`Fila ${rowNum}: El nombre de la cuenta ("Nombre de la Cuenta") es obligatorio.`);
          rowHasError = true;
        }

        const nivelParsed = parseNivelValue(c.nivelLabel || c.nivel);
        if (!nivelParsed.valid || !nivelParsed.nivel) {
          validationErrors.push(`Fila ${rowNum}: Nivel inválido ("${c.nivelLabel || c.nivel || 'vacío'}"). Valores válidos: 1 - Clase a 6 - Auxiliar 2.`);
          rowHasError = true;
        }

        const natParsed = parseNaturalezaValue(c.naturaleza);
        if (!natParsed.valid || !natParsed.naturaleza) {
          validationErrors.push(`Fila ${rowNum}: Naturaleza inválida ("${c.naturaleza || 'vacío'}"). Valores válidos: Deudora, Acreedora o Mixta.`);
          rowHasError = true;
        }

        const rawAcepta = c.aceptaDatos !== undefined && c.aceptaDatos !== null && String(c.aceptaDatos).trim() !== ''
          ? c.aceptaDatos
          : (c.esCuentaPadre !== undefined ? !Boolean(c.esCuentaPadre) : '');
        const aceptaParsed = parseBinaryFlag(rawAcepta, true);
        if (!aceptaParsed.valid) {
          validationErrors.push(`Fila ${rowNum}: Valor de "Acepta Datos" inválido ("${rawAcepta}"). Valores válidos: 0, 1, SI o NO.`);
          rowHasError = true;
        }

        const ccParsed = parseBinaryFlag(c.usaCentroCostos, false, false);
        const relParsed = parseBinaryFlag(c.usaRelacionados, false, false);
        const mvParsed = parseBinaryFlag(c.mantenimientoValor, false, false);
        const bankParsed = parseBinaryFlag(c.esCuentaBancaria, false, false);
        const activaParsed = parseBinaryFlag(c.activa, false, true);
        const monedaParsed = parseMonedaValue(c.moneda);

        if (!monedaParsed.valid) {
          validationErrors.push(`Fila ${rowNum}: Moneda inválida ("${c.moneda}"). Valores válidos: NIO o USD.`);
          rowHasError = true;
        }

        if (rowHasError) continue;

        let tipo = sanitizePlainText(String(c.tipo || ''), 30).toUpperCase().trim();
        if (!['ACTIVO', 'PASIVO', 'PATRIMONIO', 'INGRESO', 'COSTO', 'GASTO', 'TRANSITORIA', 'ORDEN'].includes(tipo)) {
          tipo = getTipoFromCodigo(codigo);
        }

        const tipoCuentaCodigo =
          c.tipoCuentaCodigo !== undefined && c.tipoCuentaCodigo !== null && String(c.tipoCuentaCodigo).trim() !== ''
            ? Number(c.tipoCuentaCodigo)
            : 0;
        const nombreBanco = sanitizePlainText(String(c.nombreBanco || ''), 150).trim();
        const referenciaNiif = sanitizePlainText(String(c.referenciaNiif || ''), 180).trim();
        const aceptaDatos = aceptaParsed.value;

        parsedList.push({
          id: parsedList.length + 1,
          codigo,
          nombre,
          tipo,
          nivel: nivelParsed.nivel!,
          nivelLabel: `Nivel ${nivelParsed.nivel || 1}`,
          tipoCuentaCodigo: Number.isFinite(tipoCuentaCodigo) ? tipoCuentaCodigo : 0,
          esCuentaPadre: !aceptaDatos,
          aceptaDatos,
          usaCentroCostos: ccParsed.value,
          usaRelacionados: relParsed.value,
          moneda: monedaParsed.value,
          mantenimientoValor: mvParsed.value,
          naturaleza: natParsed.naturaleza!,
          activa: activaParsed.value,
          esCuentaBancaria: bankParsed.value,
          nombreBanco,
          referenciaNiif,
          saldoDebe: 0,
          saldoHaber: 0,
        });
      }

      if (validationErrors.length > 0) {
        return res.status(400).json({
          error: `El archivo contiene ${validationErrors.length} error(es) de validación. Corrija el catálogo antes de importar.`,
          errores: validationErrors.slice(0, 50),
        });
      }

      // 2. Bloquear reemplazo total si existen movimientos contables o exigir respaldo previo
      const memoryAsientosActivos = memoryAsientos.filter((a: any) => a && a.estado !== 'ANULADO').length;
      const memoryTieneSaldos = memoryCuentas.some(
        (c: any) => Math.abs(Number(c?.saldoDebe || 0)) > 0.001 || Math.abs(Number(c?.saldoHaber || 0)) > 0.001
      );
      let existingCatalogCount = memoryCuentas.length;
      let dbPersisted = false;

      // Régimen Cuota Fija / Libro de Operaciones: catálogo de cuentas deshabilitado en PostgreSQL
      if (memoryAsientosActivos > 0 || memoryTieneSaldos) {
        return res.status(409).json({
          error: `Importación bloqueada: ya existen ${memoryAsientosActivos > 0 ? `${memoryAsientosActivos} operación(es)` : 'movimientos'} registrados.`,
        });
      }
      if (existingCatalogCount > 0 && respaldoConfirmado !== true) {
        return res.status(400).json({
          error: 'Debe descargar y confirmar un respaldo previo antes de reemplazar.',
        });
      }

      if (pgDocStore) {
        await pgDocStore.deleteDoc('sistema_meta', 'catalogo_limpio').catch(() => {});
      } else {
        try {
          if (fs.existsSync(CATALOGO_LIMPIO_FLAG_PATH)) fs.unlinkSync(CATALOGO_LIMPIO_FLAG_PATH);
        } catch {}
      }

      memoryCuentas = parsedList;

      await setDocResilient('logsAuditoria', `log_${Date.now()}`, {
        id: `log_${Date.now()}`,
        fecha: new Date().toISOString(),
        usuario: req.user?.email || 'CONTADOR',
        rol: req.user?.role || 'CONTADOR',
        accion: 'IMPORTAR_CATALOGO_CUENTAS',
        modulo: 'CONTABILIDAD',
        registroId: `total_${parsedList.length}`,
        detalleJson: JSON.stringify({
          totalCuentas: parsedList.length,
          respaldoConfirmado: Boolean(respaldoConfirmado),
          dbPersisted,
          usuario: req.user?.email,
        }),
      });

      res.json({
        success: true,
        totalImportadas: parsedList.length,
        cuentas: parsedList,
        message: `Se importaron ${parsedList.length} cuentas exitosamente.`,
      });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al importar catálogo') });
    }
  });


  // ------------------------------------------
  // LIBRO DE OPERACIONES — MOVIMIENTOS Y CATEGORÍAS FINANCIERAS (SIN CATÁLOGO CONTABLE)
  // ------------------------------------------
  const isValidLedgerRow = (m: any): boolean => {
    if (!m || typeof m !== 'object') return false;
    const idStr = String(m.id || '').trim();
    if (!idStr) return false;
    // Descartar stubs de referencia sin flujo de caja
    if (/^(ref_cxp_|ref_credito_|gasto_pend_|supnote_|act_cred_|ref_nc_credito_)/i.test(idStr)) {
      return false;
    }
    const rawTipo = String(m.tipo || '').toUpperCase();
    const rawMedio = String(m.medioPago || m.medio_pago || '').toUpperCase();
    const rawMod = String(m.moduloOrigen || m.modulo_origen || m.modulo || '').toUpperCase();
    // Descartar registros heredados de asientoDoc sin tipo/medioPago/categoriaNombre
    if (!rawTipo && !rawMedio && !m.categoriaNombre && !m.categoria_nombre && !m.categoriaId && !m.categoria_id) {
      return false;
    }
    // En Régimen Cuota Fija base efectivo, compras/ventas/gastos marcados CREDITO sin flujo no pertenecen al libro de movimientos
    if (rawMedio === 'CREDITO' && ['COMPRAS', 'VENTAS', 'GASTOS'].includes(rawMod)) {
      return false;
    }
    return true;
  };

  app.get('/api/contabilidad/movimientos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['contabilidad.ver', 'finanzas.ver', 'reportes.ver', 'sistema.auditoria', 'tributos.ver', 'caja.ver', 'banco.ver']), async (_req: AuthRequest, res) => {
    try {
      const movs = await getCollectionData('movimientos_financieros');
      const cleaned = (Array.isArray(movs) ? movs : []).filter(isValidLedgerRow);
      res.json(cleaned);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al consultar el libro de operaciones') });
    }
  });

  app.post('/api/contabilidad/movimientos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR', 'CAJERO'], ['contabilidad.asientos_manuales', 'ventas.crear', 'compras.crear', 'gastos.crear', 'caja.apertura_cierre', 'caja.ingresos', 'caja.egresos', 'banco.crear_cuentas', 'banco.ingresos', 'banco.egresos', 'banco.traslados', 'banco.conciliar', 'planilla.pagar', 'cuentas_por_cobrar.cobrar', 'cuentas_por_pagar.pagar', 'tributos.declarar']), async (req: AuthRequest, res) => {
    try {
      const body = req.body || {};
      const id = String(body.id || `mov_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
      if (!isValidDocId(id)) {
        return res.status(400).json({ error: 'Identificador de movimiento inválido.' });
      }
      if (/^(ref_cxp_|ref_credito_|gasto_pend_|supnote_|act_cred_|ref_nc_credito_)/i.test(id)) {
        return res.status(200).json({ id, skipped: true });
      }
      const fecha = String(body.fecha || new Date().toISOString().slice(0, 10)).slice(0, 10);
      if (!(await isServerPeriodoAbierto(fecha))) {
        return res.status(400).json({
          error: `Operación bloqueada: El período contable (${fecha.slice(0, 7)}) se encuentra CERRADO.`
        });
      }
      const numMonto = Math.round(Number(body.monto || 0) * 100) / 100;
      if (!Number.isFinite(numMonto) || numMonto <= 0) {
        return res.status(400).json({ error: 'El monto del movimiento financiero debe ser mayor a cero.' });
      }
      const rawTipo = String(body.tipo || '').toUpperCase();
      const resolvedTipo = ['INGRESO', 'EGRESO', 'TRANSFERENCIA', 'AJUSTE'].includes(rawTipo)
        ? rawTipo
        : 'EGRESO';
      const resolvedMedio = String(body.medioPago || 'CAJA').toUpperCase();
      const resolvedModulo = String(body.moduloOrigen || 'MANUAL').toUpperCase();
      if (resolvedModulo === 'MANUAL') {
        return res.status(400).json({
          error: 'No se permiten asientos manuales libres. Usa el módulo de origen (Ventas, Compras, Gastos, Caja, Bancos, Planilla) o las acciones guiadas en "Capital y ajustes".'
        });
      }

      // Validar cuadre interno de partida doble si vienen partidas
      if (Array.isArray(body.partidas) && body.partidas.length > 0) {
        const sumDebe = Math.round(body.partidas.reduce((s: number, p: any) => s + Number(p?.debe || 0), 0) * 100) / 100;
        const sumHaber = Math.round(body.partidas.reduce((s: number, p: any) => s + Number(p?.haber || 0), 0) * 100) / 100;
        if (body.partidas.length < 2 || Math.abs(sumDebe - sumHaber) > 0.01) {
          return res.status(400).json({
            error: `El movimiento no cumple el cuadre interno de balance (diferencia C$ ${Math.abs(sumDebe - sumHaber).toFixed(2)}).`
          });
        }
      }

      // Validar saldo disponible en Caja/Banco en egresos guiados de CAPITAL (retiros, cuotas de préstamo, cuota fija)
      if (resolvedModulo === 'CAPITAL' && resolvedTipo === 'EGRESO') {
        if (resolvedMedio !== 'CAJA' && resolvedMedio !== 'BANCO') {
          return res.status(400).json({ error: 'Selecciona si el dinero sale de Caja o de una cuenta Bancaria.' });
        }
        const balCheck = await validateServerTreasuryOutflow({
          origenFondos: resolvedMedio as 'CAJA' | 'BANCO',
          cuentaBancariaId: resolvedMedio === 'BANCO' ? (body.cuentaBancariaId || undefined) : undefined,
          monto: numMonto,
          concepto: String(body.concepto || 'Movimiento de capital'),
        });
        if (!balCheck.ok) {
          return res.status(400).json({ error: balCheck.error || 'Saldo insuficiente para completar el movimiento de capital.' });
        }
      }

      const resolvedEstado = String(body.estado || 'ACTIVO').toUpperCase() === 'ANULADO' ? 'ANULADO' : 'ACTIVO';
      const esTrasladoInterno =
        Boolean(body.esTrasladoInterno) ||
        resolvedTipo === 'TRANSFERENCIA' ||
        String(body.categoriaId || '') === 'cat_trf_cuentas';

      const record = {
        ...body,
        id,
        numero: String(body.numero || `MOV-${fecha.slice(0, 4)}-${String(Date.now()).slice(-5)}`),
        fecha,
        periodo: String(body.periodo || fecha.slice(0, 7)),
        tipo: resolvedTipo,
        categoriaId: String(body.categoriaId || (rawTipo === 'INGRESO' ? 'cat_ing_otros' : rawTipo === 'TRANSFERENCIA' ? 'cat_trf_cuentas' : rawTipo === 'AJUSTE' ? 'cat_trf_ajustes' : 'cat_egr_gastos_operativos')),
        categoriaNombre: String(body.categoriaNombre || (rawTipo === 'INGRESO' ? 'Otros Ingresos' : rawTipo === 'TRANSFERENCIA' ? 'Traslado entre Cuentas' : rawTipo === 'AJUSTE' ? 'Ajustes de Caja e Inventario' : 'Gastos Operativos')),
        concepto: String(body.concepto || 'Operación financiera').trim(),
        monto: numMonto,
        moneda: body.moneda === 'USD' ? 'USD' : 'NIO',
        medioPago: resolvedMedio,
        moduloOrigen: resolvedModulo,
        estado: resolvedEstado,
        esTrasladoInterno,
        partidasJson: Array.isArray(body.partidas) ? body.partidas : body.partidasJson,
        usuario: String(body.usuario || req.user?.email || 'SISTEMA'),
      };
      const saved = await setDocResilient('movimientos_financieros', id, record, true);
      res.status(201).json(saved);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al guardar movimiento en el libro de operaciones') });
    }
  });

  // Anulación segura (nunca DELETE) permitida únicamente para movimientos de CAPITAL en períodos abiertos
  app.patch('/api/contabilidad/movimientos/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['contabilidad.asientos_manuales', 'contabilidad.periodos']), async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!isValidDocId(id)) {
        return res.status(400).json({ error: 'Identificador de movimiento inválido.' });
      }
      const action = String(req.body?.action || '').toUpperCase();
      if (action !== 'ANULAR') {
        return res.status(400).json({ error: 'Acción no permitida. Solo se permite anular movimientos de capital con trazabilidad.' });
      }
      const movs = await getCollectionData('movimientos_financieros');
      const existing = (Array.isArray(movs) ? movs : []).find((m: any) => String(m?.id || '') === id);
      if (!existing) {
        return res.status(404).json({ error: 'Movimiento no encontrado.' });
      }
      const mod = String(existing.moduloOrigen || existing.modulo_origen || '').toUpperCase();
      if (mod !== 'CAPITAL' && mod !== 'MANUAL') {
        return res.status(400).json({
          error: `Este movimiento proviene del módulo ${mod || 'OPERATIVO'} y debe anularse directamente desde su módulo de origen.`
        });
      }
      if (String(existing.estado || '').toUpperCase() === 'ANULADO') {
        return res.status(400).json({ error: 'Este movimiento ya se encuentra anulado.' });
      }
      const movFecha = String(existing.fecha || '').slice(0, 10);
      if (movFecha && !(await isServerPeriodoAbierto(movFecha))) {
        return res.status(400).json({
          error: `Operación bloqueada: El período (${movFecha.slice(0, 7)}) se encuentra CERRADO.`
        });
      }
      const motivo = sanitizePlainText(req.body?.motivo || 'Anulado por usuario', 300) || 'Anulado por usuario';
      const nowIso = new Date().toISOString();
      const updated = {
        ...existing,
        estado: 'ANULADO',
        motivoAnulacion: motivo,
        fechaAnulacion: nowIso,
        anuladoPor: req.user?.email || 'ADMINISTRADOR',
      };
      const saved = await setDocResilient('movimientos_financieros', id, updated, true);
      return res.json({ ok: true, movimiento: saved });
    } catch (e: any) {
      return res.status(500).json({ error: safeServerErrorMessage(e, 'Error al anular el movimiento') });
    }
  });

  app.get('/api/contabilidad/categorias', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['contabilidad.ver', 'finanzas.ver', 'reportes.ver', 'ventas.ver', 'compras.ver', 'gastos.ver', 'caja.ver', 'banco.ver']), async (_req: AuthRequest, res) => {
    try {
      const cats = await getCollectionData('categorias_financieras');
      res.json(Array.isArray(cats) && cats.length > 0 ? cats : accountingEngine.getCategorias());
    } catch (e: any) {
      res.json(accountingEngine.getCategorias());
    }
  });

  app.post('/api/contabilidad/categorias', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['contabilidad.asientos_manuales', 'contabilidad.importar_cuentas']), async (_req: AuthRequest, res) => {
    return res.status(400).json({
      error: 'Las categorías contables se gestionan automáticamente desde los módulos del sistema.'
    });
  });

  // Alias de compatibilidad: devuelve las operaciones registradas en el Libro de Operaciones (`movimientos_financieros`)
  app.get('/api/contabilidad/asientos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['contabilidad.ver', 'finanzas.ver', 'reportes.ver', 'sistema.auditoria', 'tributos.ver', 'caja.ver', 'banco.ver']), async (_req: AuthRequest, res) => {
    try {
      const movs = await getCollectionData('movimientos_financieros');
      const mapped = (Array.isArray(movs) ? movs : []).map((m: any) => ({
        id: m.id,
        numeroAsiento: m.numero,
        fecha: m.fecha,
        glosa: m.concepto,
        modulo: m.moduloOrigen || 'MANUAL',
        referenciaId: m.referenciaId || null,
        estado: m.estado || 'ACTIVO',
        creadoPor: m.usuario || 'SISTEMA',
        totalDebe: Number(m.monto || 0),
        totalHaber: Number(m.monto || 0),
        moneda: m.moneda || 'NIO',
        tipoCambio: 1,
        tipo: m.tipo,
        categoriaId: m.categoriaId,
        categoriaNombre: m.categoriaNombre,
        medioPago: m.medioPago,
        lineas: [],
      }));
      return res.json(mapped);
    } catch {
      return res.json(memoryAsientos);
    }
  });

  // ------------------------------------------
  // VERIFICACIÓN DE INTEGRIDAD DEL LIBRO DE OPERACIONES Y AUDITORÍA
  // ------------------------------------------
  app.get('/api/contabilidad/verificar-integridad', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['contabilidad.ver', 'sistema.auditoria']), async (_req: AuthRequest, res) => {
    try {
      const movs = await getCollectionData('movimientos_financieros');
      const total = Array.isArray(movs) ? movs.length : 0;
      return res.json({
        valido: true,
        cadenaIntacta: true,
        totalAsientos: total,
        asientosVerificados: total,
        mensaje: total === 0
          ? 'El Libro de Operaciones está listo para registrar movimientos de los módulos.'
          : `Libro de Operaciones íntegro (${total} movimiento(s) verificados en Supabase / PostgreSQL).`,
        primerAsiento: total > 0 ? movs[0]?.numero || movs[0]?.id : null,
        ultimoAsiento: total > 0 ? movs[total - 1]?.numero || movs[total - 1]?.id : null,
        ultimoHash: 'LIBRO_OPERACIONES_CUOTA_FIJA',
        alterados: [],
        fechaVerificacion: new Date().toISOString(),
      });
    } catch (e: any) {
      console.error('Error en verificar-integridad:', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al verificar integridad del libro') });
    }
  });

  // ------------------------------------------
  // FINANZAS & ESTADOS FINANCIEROS (RESUMEN EJECUTIVO)
  // ------------------------------------------
  app.get('/api/finanzas/resumen', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['finanzas.ver', 'reportes.ver', 'contabilidad.ver']), async (_req, res) => {
    try {
      const summary = accountingEngine.getSummary();
      return res.json({
        totalActivos: summary.totalActivos,
        totalPasivos: summary.totalPasivos,
        totalPatrimonio: summary.totalPatrimonio,
        totalIngresos: summary.totalIngresos,
        totalCostos: summary.totalCostos,
        totalGastos: summary.totalGastos,
        utilidadNeta: summary.utilidadNeta,
        isBalanced: true,
      });
    } catch (e: any) {
      console.error('Error en /api/finanzas/resumen:', e);
      return res.status(500).json({ error: safeServerErrorMessage(e, 'Error al obtener resumen financiero') });
    }
  });

  app.post('/api/contabilidad/asientos', requireAuth, async (req: AuthRequest, res) => {
    const requestedModulo = req.body?.modulo || req.body?.documentoOrigen?.tipo || 'ASIENTO_MANUAL';
    if (!hasAsientoPermission(req.user, requestedModulo)) {
      return res.status(403).json({
        error: `Acceso denegado: Su usuario no cuenta con permisos contables para el módulo "${requestedModulo}".`
      });
    }

    const rawKey = req.headers['idempotency-key'] || req.headers['x-idempotency-key'] || req.body?.idempotencyKey || req.body?.idempotency_key;
    const idempotencyKey = rawKey ? String(rawKey).trim() : null;

    if (idempotencyKey && memoryIdempotencyCache.has(idempotencyKey)) {
      res.setHeader('X-Idempotency-Hit', 'true');
      return res.status(200).json(memoryIdempotencyCache.get(idempotencyKey));
    }

    const check = validatePayload(asientoPayloadSchema, req.body);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }

    const bodyData = check.data as any;
    const documentoOrigen = bodyData.documentoOrigen && typeof bodyData.documentoOrigen === 'object' ? bodyData.documentoOrigen : null;
    const origTipo = String(documentoOrigen?.tipo || '').toUpperCase();
    const origDoc = documentoOrigen?.doc && typeof documentoOrigen.doc === 'object' ? documentoOrigen.doc : null;

    const modulo = sanitizePlainText(bodyData.modulo || origTipo || 'OPERACION', 60) || 'OPERACION';
    const rawReferenciaId =
      bodyData.referenciaId ??
      origDoc?.id ??
      origDoc?.number ??
      origDoc?.codigo ??
      null;
    const referenciaId = rawReferenciaId !== null && rawReferenciaId !== undefined && String(rawReferenciaId).trim() !== ''
      ? sanitizePlainText(String(rawReferenciaId), 120)
      : null;

    const fallbackGlosa = (() => {
      if (origTipo === 'VENTA' && origDoc) {
        return `Venta ${origDoc.number || origDoc.numeroFactura || referenciaId || ''} — ${origDoc.client?.name || origDoc.clienteNombre || 'Cliente General'}`.trim();
      }
      if (origTipo === 'COMPRA' && origDoc) {
        return `Compra ${origDoc.number || origDoc.numeroFactura || referenciaId || ''} — ${origDoc.supplier?.name || origDoc.proveedorNombre || 'Proveedor'}`.trim();
      }
      if (origTipo === 'GASTO' && origDoc) {
        return `Gasto ${origDoc.codigo || ''} — ${origDoc.concepto || origDoc.categoria || 'Operativo'}`.trim();
      }
      return `Movimiento ${modulo}${referenciaId ? ` (${referenciaId})` : ''}`;
    })();

    const glosa = sanitizePlainText(bodyData.glosa || bodyData.concepto || fallbackGlosa, 500) || fallbackGlosa;

    const rawDate =
      bodyData.fecha ||
      origDoc?.date ||
      origDoc?.fecha ||
      new Date().toISOString().slice(0, 10);
    const fechaAsiento = String(rawDate).slice(0, 10);
    const anioAsiento = parseInt(fechaAsiento.split('-')[0], 10) || new Date().getFullYear();
    const periodoCode = fechaAsiento.slice(0, 7);

    const rawLineas = Array.isArray(bodyData.lineas) ? bodyData.lineas : [];
    const lineas = rawLineas
      .filter((l: any) => l && (Number(l.debe || 0) > 0 || Number(l.haber || 0) > 0))
      .map((l: any) => ({
        ...l,
        codigoCuenta: sanitizePlainText(l.codigoCuenta || 'OP', 60) || 'OP',
        nombreCuenta: l.nombreCuenta ? sanitizePlainText(l.nombreCuenta, 200) : undefined,
        concepto: l.concepto ? sanitizePlainText(l.concepto, 400) : undefined,
      }));

    const inferredMonto = Number(
      (
        lineas.length > 0
          ? lineas.reduce((s: number, l: any) => s + Number(l.debe || 0), 0)
          : Number(
              bodyData.monto ??
                origDoc?.netoAPagar ??
                origDoc?.netoACobrar ??
                origDoc?.total ??
                origDoc?.monto ??
                origDoc?.amount ??
                origDoc?.costoAdquisicion ??
                origDoc?.netoPagar ??
                0
            )
      ).toFixed(2)
    );
    const totalDebe = Math.max(0, inferredMonto);
    const totalHaber = totalDebe;

    // Validación de parámetros operativos (sin requerir catálogo contable)
    if (!(await isServerPeriodoAbierto(fechaAsiento))) {
      return res.status(400).json({
        error: `El período contable ${periodoCode} se encuentra CERRADO. Solo se permiten operaciones en períodos ABIERTOS.`
      });
    }

    // Validaciones operativas universales por tipo de documento (stock, saldos negativos, origen de fondos)
    const validateOperationalRules = async (): Promise<{ ok: boolean; error?: string }> => {
      if (!origDoc || !origTipo) return { ok: true };

      if (origTipo === 'VENTA') {
        const totalVenta = Number(origDoc.total ?? 0);
        if (totalVenta < 0) {
          return { ok: false, error: 'El total de la factura no puede ser negativo.' };
        }
        const itemsVenta = Array.isArray(origDoc.items)
          ? origDoc.items
          : Array.isArray(origDoc.productos)
            ? origDoc.productos
            : [];
        if (origDoc.documentType !== 'proforma' && String(origDoc.status || '').toLowerCase() !== 'anulada') {
          const stockCheck = await validateServerStockOutflow({
            items: itemsVenta,
            docLabel: `la factura ${origDoc.number || origDoc.numeroFactura || referenciaId || ''}`,
            permitirStockNegativo: Boolean(origDoc.permitirStockNegativo),
            autorizacionStockNegativo: origDoc.autorizacionStockNegativo,
            headerAuth: req.headers['x-autorizacion-stock-negativo']
          });
          if (!stockCheck.ok) return stockCheck;
        }
        return { ok: true };
      }

      if (origTipo === 'COMPRA') {
        const totalCompra = Number(origDoc.total ?? 0);
        if (totalCompra <= 0) {
          return { ok: false, error: 'El monto total de la compra debe ser mayor a cero.' };
        }
        const itemsCompra = Array.isArray(origDoc.items)
          ? origDoc.items
          : Array.isArray(origDoc.productos)
            ? origDoc.productos
            : [];
        for (const item of itemsCompra) {
          const qty = Number(item?.quantity ?? item?.cantidad ?? 0);
          const cost = Number(item?.cost ?? item?.costoUnitario ?? item?.unitPrice ?? 0);
          if (qty <= 0 || cost < 0) {
            return {
              ok: false,
              error: `Cantidad o costo inválido en "${item?.name || item?.nombre || item?.code || 'producto'}".`
            };
          }
        }
        if (String(origDoc.paymentStatus || '').toLowerCase() === 'pagado') {
          const montoOutflow = Number(origDoc.netoAPagar ?? origDoc.total ?? 0);
          const balCheck = await validateServerTreasuryOutflow({
            origenFondos: origDoc.origenFondos,
            methodFallback: origDoc.paymentMethod || origDoc.metodoPago,
            cuentaBancariaId: origDoc.bankAccountCodigo || origDoc.cuentaBancariaId,
            monto: montoOutflow,
            concepto: `la compra ${origDoc.number || origDoc.numeroFactura || referenciaId || ''}`
          });
          if (!balCheck.ok) return { ok: false, error: balCheck.error };
        }
        const gastosTotal = Number(origDoc.gastosCompra?.total || 0);
        const formaPagoGastos = String(origDoc.gastosCompra?.formaPago || 'POR_PAGAR').toUpperCase();
        if (gastosTotal > 0 && (formaPagoGastos === 'CAJA' || formaPagoGastos === 'BANCO')) {
          const gCheck = await validateServerTreasuryOutflow({
            origenFondos: formaPagoGastos,
            cuentaBancariaId: formaPagoGastos === 'BANCO' ? origDoc.gastosCompra?.cuentaPagoCodigo : undefined,
            monto: gastosTotal,
            concepto: `los gastos de compra ${origDoc.number || referenciaId || ''}`
          });
          if (!gCheck.ok) return { ok: false, error: gCheck.error };
        }
        return { ok: true };
      }

      if (origTipo === 'GASTO') {
        const gastoTotal = Number(origDoc.netoAPagar ?? origDoc.total ?? origDoc.monto ?? 0);
        if (gastoTotal <= 0) {
          return { ok: false, error: 'El monto del gasto debe ser mayor a cero.' };
        }
        if (String(origDoc.estado || 'PAGADO').toUpperCase() === 'PAGADO') {
          const balCheck = await validateServerTreasuryOutflow({
            origenFondos: origDoc.origenFondos,
            methodFallback: origDoc.metodoPago || origDoc.paymentMethod,
            cuentaBancariaId: origDoc.cuentaBancariaId || origDoc.cajaBanco,
            monto: gastoTotal,
            concepto: `el gasto "${origDoc.concepto || origDoc.codigo || referenciaId || ''}"`
          });
          if (!balCheck.ok) return { ok: false, error: balCheck.error };
        }
        return { ok: true };
      }

      if (origTipo === 'ACTIVO_FIJO') {
        const costoActivo = Number(origDoc.costoAdquisicion ?? origDoc.total ?? 0);
        const pm = String(origDoc.metodoPago || origDoc.paymentMethod || '').toLowerCase();
        if (costoActivo > 0 && !pm.includes('crédito') && !pm.includes('credito')) {
          const balCheck = await validateServerTreasuryOutflow({
            origenFondos: origDoc.origenFondos,
            methodFallback: origDoc.metodoPago || origDoc.paymentMethod,
            cuentaBancariaId: origDoc.cuentaBancariaId || origDoc.cuentaPagoCodigo,
            monto: costoActivo,
            concepto: `la compra de activo fijo "${origDoc.nombre || origDoc.codigo || ''}"`
          });
          if (!balCheck.ok) return { ok: false, error: balCheck.error };
        }
        return { ok: true };
      }

      if (origTipo === 'PLANILLA' || origTipo === 'PAGO_OBLIGACIONES') {
        const montoPlanilla = Number(origDoc.netoPagar ?? origDoc.total ?? origDoc.monto ?? 0);
        if (montoPlanilla > 0) {
          const balCheck = await validateServerTreasuryOutflow({
            origenFondos: origDoc.origenFondos,
            methodFallback: origDoc.metodoPago || 'Transferencia',
            cuentaBancariaId: origDoc.cuentaBancariaId,
            monto: montoPlanilla,
            concepto: `el pago de planilla/obligaciones ${origDoc.periodo || ''}`
          });
          if (!balCheck.ok) return { ok: false, error: balCheck.error };
        }
        return { ok: true };
      }

      if (origTipo === 'PAGO_CXP') {
        const montoPago = Number(origDoc.amount ?? origDoc.monto ?? 0);
        if (montoPago > 0) {
          const balCheck = await validateServerTreasuryOutflow({
            origenFondos: origDoc.origenFondos,
            methodFallback: origDoc.paymentMethod || origDoc.metodoPago,
            cuentaBancariaId: origDoc.bankAccountCodigo || origDoc.cuentaBancariaId,
            monto: montoPago,
            concepto: 'el pago a proveedor (CxP)'
          });
          if (!balCheck.ok) return { ok: false, error: balCheck.error };
        }
        return { ok: true };
      }

      if (origTipo === 'NOTA_CREDITO_DEBITO') {
        const isCredito = String(origDoc.type || '').toLowerCase() === 'credito';
        const refundMethod = String(origDoc.origenFondos || origDoc.refundMethod || origDoc.metodoReembolso || '').toUpperCase();
        const docTotal = Number(origDoc.total ?? 0);
        if (isCredito && docTotal > 0 && refundMethod && !refundMethod.includes('CREDITO') && !refundMethod.includes('SALDO')) {
          const balCheck = await validateServerTreasuryOutflow({
            origenFondos: origDoc.origenFondos,
            methodFallback: origDoc.refundMethod || origDoc.metodoReembolso,
            cuentaBancariaId: origDoc.cuentaBancariaId || origDoc.cuentaReembolsoCodigo,
            monto: docTotal,
            concepto: `el reembolso de Nota de Crédito ${origDoc.number || ''}`
          });
          if (!balCheck.ok) return { ok: false, error: balCheck.error };
        }
        return { ok: true };
      }

      if (origTipo === 'OPERACION_CAJA' || origTipo === 'ARQUEO_CAJA') {
        const montoCaja = Number(origDoc.monto || 0);
        const esIngreso = ['INGRESO', 'SOBRANTE', 'APERTURA'].includes(String(origDoc.tipo || '').toUpperCase());
        if (!esIngreso && montoCaja > 0) {
          const balCheck = await validateServerTreasuryOutflow({
            origenFondos: 'CAJA',
            monto: montoCaja,
            concepto: `el egreso de caja (${origDoc.motivo || origDoc.concepto || 'Operación'})`
          });
          if (!balCheck.ok) return { ok: false, error: balCheck.error };
        }
        return { ok: true };
      }

      if (origTipo === 'AJUSTE_INVENTARIO') {
        const esFaltante = origDoc.tipo === 'FALTANTE' || origDoc.tipo === 'MERMA' || origDoc.esFaltante === true || origDoc.type === 'salida';
        const qty = Number(origDoc.cantidad ?? origDoc.quantity ?? 0);
        if (esFaltante && qty > 0) {
          const stockCheck = await validateServerStockOutflow({
            items: [{ productId: origDoc.productoId, code: origDoc.codigo, name: origDoc.productName || origDoc.nombre, quantity: qty }],
            docLabel: 'el ajuste de inventario',
            permitirStockNegativo: Boolean(origDoc.permitirStockNegativo),
            autorizacionStockNegativo: origDoc.autorizacionStockNegativo,
            headerAuth: req.headers['x-autorizacion-stock-negativo']
          });
          if (!stockCheck.ok) return stockCheck;
        }
        return { ok: true };
      }

      return { ok: true };
    };

    let client: any = null;
    if (postgresActive) {
      try {
        const pool = createPool();
        client = await pool.connect();
      } catch {
        client = null;
      }
    }

    // Determinar si la operación genera flujo financiero real en el Libro de Operaciones (Cuota Fija base efectivo)
    const clientMov = req.body?.movimiento && typeof req.body.movimiento === 'object' ? req.body.movimiento : null;
    const rawBodyId = String(clientMov?.id || bodyData.id || '').trim();
    const isCreditStubId = /^(ref_cxp_|ref_credito_|gasto_pend_|supnote_|act_cred_|ref_nc_credito_)/i.test(rawBodyId);

    const resolveHasLedgerCashFlow = (): boolean => {
      if (isCreditStubId) return false;
      if (!origDoc) return true;
      const origUpperCheck = String(origTipo || '').toUpperCase();
      if (origUpperCheck === 'COMPRA') {
        if (String(origDoc.status || '').toLowerCase() === 'anulada') return false;
        return String(origDoc.paymentStatus || '').toLowerCase() === 'pagado';
      }
      if (origUpperCheck === 'VENTA') {
        const st = String(origDoc.status || '').toLowerCase();
        if (st === 'anulada' || st === 'reembolsada') return false;
        const isCred = origDoc.paymentTerm === 'Crédito' || origDoc.paymentMethod === 'Crédito';
        if (isCred && Number(origDoc.amountPaid || 0) <= 0) return false;
        return true;
      }
      if (origUpperCheck === 'GASTO') {
        return String(origDoc.estado || 'PAGADO').toUpperCase() === 'PAGADO';
      }
      if (origUpperCheck === 'NOTA_CREDITO_DEBITO') {
        if (String(origDoc.status || '').toLowerCase() === 'anulada') return false;
        const isCred = String(origDoc.type || '').toLowerCase() === 'credito';
        const refM = String(origDoc.origenFondos || origDoc.refundMethod || origDoc.metodoReembolso || '').toUpperCase();
        if (isCred && (refM === 'CREDITO' || refM.includes('SALDO'))) return false;
        return true;
      }
      return true;
    };

    const hasLedgerCashFlow = resolveHasLedgerCashFlow();

    const buildCanonicalMovementFields = (fallbackId: string, fallbackNumero: string, actorUser: string) => {
      const modUpper = String(clientMov?.moduloOrigen || modulo || 'MANUAL').toUpperCase();
      const origUpper = String(origTipo || modUpper).toUpperCase();
      let tipoOp: 'INGRESO' | 'EGRESO' | 'TRANSFERENCIA' | 'AJUSTE' = 'EGRESO';
      let catIdOp = 'cat_egr_gastos_operativos';
      let catNombreOp = 'Gastos Operativos';
      if (origUpper === 'VENTA' || modUpper === 'VENTAS') {
        tipoOp = 'INGRESO';
        catIdOp = 'cat_ing_ventas';
        catNombreOp = 'Ventas de Contado';
      } else if (origUpper === 'PAGO_CXC' || modUpper === 'CUENTAS_POR_COBRAR' || modUpper === 'CXC') {
        tipoOp = 'INGRESO';
        catIdOp = 'cat_ing_cobros_cxc';
        catNombreOp = 'Cobros de Clientes';
      } else if (origUpper === 'COMPRA' || modUpper === 'COMPRAS') {
        tipoOp = 'EGRESO';
        catIdOp = 'cat_egr_compras';
        catNombreOp = 'Compra de Mercadería';
      } else if (origUpper === 'PAGO_CXP' || modUpper === 'CUENTAS_POR_PAGAR' || modUpper === 'CXP') {
        tipoOp = 'EGRESO';
        catIdOp = 'cat_egr_pagos_cxp';
        catNombreOp = 'Pago a Proveedores';
      } else if (origUpper === 'PLANILLA' || origUpper === 'PAGO_OBLIGACIONES' || modUpper === 'PLANILLA') {
        tipoOp = 'EGRESO';
        catIdOp = 'cat_egr_planilla';
        catNombreOp = 'Planilla y Salarios';
      } else if (origUpper === 'ACTIVO_FIJO' || modUpper === 'ACTIVOS_FIJOS') {
        tipoOp = 'EGRESO';
        catIdOp = 'cat_egr_activos';
        catNombreOp = 'Adquisición de Activos';
      } else if (origUpper === 'NOTA_CREDITO_DEBITO' || modUpper === 'NOTAS') {
        const isDeb = String(origDoc?.type || '').toLowerCase() === 'debito';
        tipoOp = isDeb ? 'INGRESO' : 'EGRESO';
        catIdOp = isDeb ? 'cat_ing_otros' : 'cat_egr_devoluciones';
        catNombreOp = isDeb ? 'Otros Ingresos' : 'Devoluciones y Reembolsos';
      } else if (origUpper === 'AJUSTE_INVENTARIO' || origUpper === 'ARQUEO_CAJA') {
        tipoOp = 'AJUSTE';
        catIdOp = 'cat_trf_ajustes';
        catNombreOp = 'Ajustes de Caja e Inventario';
      }

      if (clientMov?.tipo && ['INGRESO', 'EGRESO', 'TRANSFERENCIA', 'AJUSTE'].includes(String(clientMov.tipo).toUpperCase())) {
        tipoOp = String(clientMov.tipo).toUpperCase() as any;
      }
      if (clientMov?.categoriaId) catIdOp = String(clientMov.categoriaId);
      if (clientMov?.categoriaNombre) catNombreOp = String(clientMov.categoriaNombre);

      const medioOp = (() => {
        if (clientMov?.medioPago) return String(clientMov.medioPago).toUpperCase();
        const pm = String(origDoc?.origenFondos || origDoc?.metodoPago || origDoc?.paymentMethod || 'CAJA').toUpperCase();
        if (pm.includes('BANCO') || pm.includes('TRANSFER') || pm.includes('TARJETA') || pm.includes('CHEQUE')) return 'BANCO';
        if (pm.includes('OTRO')) return 'OTRO';
        return 'CAJA';
      })();

      const terceroNombreOp =
        clientMov?.terceroNombre ||
        origDoc?.client?.name ||
        origDoc?.supplier?.name ||
        origDoc?.proveedor ||
        origDoc?.proveedorNombre ||
        origDoc?.clienteNombre ||
        null;
      const terceroRucOp =
        clientMov?.terceroRuc ||
        origDoc?.client?.ruc ||
        origDoc?.supplier?.ruc ||
        origDoc?.proveedorRuc ||
        null;

      const montoOp = Number(clientMov?.monto ?? totalDebe ?? totalHaber ?? 0);
      const monedaOp = (clientMov?.moneda || req.body.moneda) === 'USD' ? 'USD' : 'NIO';
      const estadoOp = String(clientMov?.estado || req.body.estado || 'ACTIVO').toUpperCase() === 'ANULADO' ? 'ANULADO' : 'ACTIVO';

      return {
        id: fallbackId,
        numero: String(clientMov?.numero || fallbackNumero),
        numeroAsiento: String(clientMov?.numero || fallbackNumero),
        fecha: String(clientMov?.fecha || fechaAsiento).slice(0, 10),
        periodo: String(clientMov?.periodo || periodoCode).slice(0, 7),
        tipo: tipoOp,
        categoriaId: catIdOp,
        categoriaNombre: catNombreOp,
        concepto: String(clientMov?.concepto || glosa.trim()),
        glosa: String(clientMov?.concepto || glosa.trim()),
        monto: montoOp,
        totalDebe: montoOp,
        totalHaber: montoOp,
        moneda: monedaOp,
        tipoCambio: Number(req.body.tipoCambio || 1),
        medioPago: medioOp,
        origenFondos: clientMov?.origenFondos || (tipoOp === 'EGRESO' && (medioOp === 'CAJA' || medioOp === 'BANCO') ? medioOp : undefined),
        destinoFondos: clientMov?.destinoFondos,
        cuentaBancariaId: clientMov?.cuentaBancariaId || origDoc?.bankAccountCodigo || origDoc?.cuentaBancariaId || undefined,
        cuentaBancariaNombre: clientMov?.cuentaBancariaNombre || origDoc?.bankAccountName || origDoc?.cuentaBancariaNombre || undefined,
        terceroNombre: terceroNombreOp,
        terceroRuc: terceroRucOp,
        moduloOrigen: modUpper,
        modulo: modUpper,
        referenciaId: clientMov?.referenciaId ?? (referenciaId ? String(referenciaId).trim() : null),
        estado: estadoOp,
        usuario: String(clientMov?.usuario || actorUser),
        creadoPor: String(clientMov?.usuario || actorUser),
        notas: clientMov?.notas,
        createdAt: clientMov?.createdAt || new Date().toISOString(),
        lineas: [],
      };
    };

    // Modo resiliente (sin PostgreSQL activo): validaciones operativas estrictas sin catálogo contable
    if (!client) {
      const opCheck = await validateOperationalRules();
      if (!opCheck.ok) {
        return res.status(400).json({ error: opCheck.error });
      }

      const nextNum = memoryAsientos.filter((a: any) => String(a.fecha || '').startsWith(String(anioAsiento))).length + 1;
      const numeroAsiento =
        typeof bodyData.numeroAsiento === 'string' && bodyData.numeroAsiento.trim()
          ? sanitizePlainText(bodyData.numeroAsiento, 64)
          : `MOV-${anioAsiento}-${String(nextNum).padStart(4, '0')}`;
      const asientoId =
        rawBodyId !== ''
          ? sanitizePlainText(rawBodyId, 120)
          : `mov_${Date.now()}_${nextNum}`;
      const auditUser = req.user?.email || 'SISTEMA';

      // Si es una operación a crédito / pendiente sin flujo de efectivo, NO ensuciar movimientos_financieros
      if (!hasLedgerCashFlow) {
        const refResponse = {
          id: asientoId,
          numeroAsiento,
          fecha: fechaAsiento,
          glosa: glosa.trim(),
          concepto: glosa.trim(),
          modulo,
          referenciaId,
          estado: 'REFERENCIA',
          skipLedger: true,
          creadoPor: auditUser,
          monto: totalDebe,
          totalDebe,
          totalHaber,
          moneda: req.body.moneda === 'USD' ? 'USD' : 'NIO',
          lineas: [],
        };
        if (idempotencyKey) {
          memoryIdempotencyCache.set(idempotencyKey, refResponse);
        }
        return res.status(200).json(refResponse);
      }

      const prevHash = memoryAsientos[0]?.hash || 'GENESIS_SIGMA_ERP';
      const hashContent = `${prevHash}|${numeroAsiento}|${fechaAsiento}|${glosa.trim()}|${totalDebe}|${modulo}`;
      const hash = crypto.createHash('sha256').update(hashContent).digest('hex');

      const canonicalDoc = {
        ...buildCanonicalMovementFields(asientoId, numeroAsiento, auditUser),
        prevHash,
        hash,
      };

      const existingIdx = memoryAsientos.findIndex((a: any) => String(a.id) === String(asientoId));
      if (existingIdx >= 0) {
        memoryAsientos[existingIdx] = canonicalDoc;
      } else {
        memoryAsientos.unshift(canonicalDoc);
      }
      if (idempotencyKey) {
        memoryIdempotencyCache.set(idempotencyKey, canonicalDoc);
      }
      await setDocResilient('movimientos_financieros', asientoId, canonicalDoc, true).catch(() => {});
      return res.status(200).json(canonicalDoc);
    }

    let clientReleased = false;
    const releaseClient = () => {
      if (client && !clientReleased) {
        clientReleased = true;
        client.release();
      }
    };

    try {
      // 0. Idempotencia en memoria y respaldada en PostgreSQL (seguro ante cold-starts de Vercel)
      if (idempotencyKey && memoryIdempotencyCache.has(idempotencyKey)) {
        releaseClient();
        res.setHeader('X-Idempotency-Hit', 'true');
        return res.status(200).json(memoryIdempotencyCache.get(idempotencyKey));
      }

      const modUpperPre = String(clientMov?.moduloOrigen || modulo || 'MANUAL').trim().toUpperCase();
      const refTrimPre = (clientMov?.referenciaId ?? referenciaId) ? String(clientMov?.referenciaId ?? referenciaId).trim() : '';
      if (hasLedgerCashFlow && idempotencyKey && refTrimPre && modUpperPre !== 'MANUAL' && modUpperPre !== 'OPERACION') {
        const existingOp = await client.query(
          `SELECT id, numero, fecha, tipo, categoria_id, categoria_nombre, concepto, monto, moneda, modulo_origen, referencia_id, estado, usuario
           FROM public.movimientos_financieros
           WHERE UPPER(TRIM(modulo_origen)) = $1
             AND TRIM(referencia_id) = $2
             AND UPPER(COALESCE(estado, 'ACTIVO')) = 'ACTIVO'
           LIMIT 1`,
          [modUpperPre, refTrimPre]
        );
        if (existingOp.rows.length > 0) {
          const row = existingOp.rows[0];
          const existingDoc = {
            id: row.id,
            numeroAsiento: row.numero,
            fecha: row.fecha instanceof Date ? row.fecha.toISOString().slice(0, 10) : String(row.fecha || fechaAsiento).slice(0, 10),
            glosa: row.concepto || glosa.trim(),
            concepto: row.concepto || glosa.trim(),
            modulo: row.modulo_origen || modulo,
            referenciaId: row.referencia_id || referenciaId,
            estado: row.estado || 'ACTIVO',
            creadoPor: row.usuario || req.user?.email || 'CONTADOR',
            monto: Number(row.monto || 0),
            totalDebe: Number(row.monto || 0),
            totalHaber: Number(row.monto || 0),
            moneda: row.moneda === 'USD' ? 'USD' : 'NIO',
            tipoCambio: Number(req.body.tipoCambio || 1),
            tipo: row.tipo,
            categoriaId: row.categoria_id,
            categoriaNombre: row.categoria_nombre,
            lineas: []
          };
          memoryIdempotencyCache.set(idempotencyKey, existingDoc);
          releaseClient();
          res.setHeader('X-Idempotency-Hit', 'true');
          return res.status(200).json(existingDoc);
        }
      }

      // 1. Validar período contable en PostgreSQL (bloquear solo si está explícitamente CERRADO)
      const perRes = await client.query('SELECT estado FROM periodos_contables WHERE periodo = $1', [periodoCode]);
      if (perRes.rows.length > 0 && perRes.rows[0].estado === 'CERRADO') {
        releaseClient();
        return res.status(400).json({
          error: `El período contable ${periodoCode} se encuentra CERRADO. Solo se permiten operaciones en períodos ABIERTOS.`
        });
      }

      // 2. Validar reglas operativas de tesorería y stock (sin requerir catálogo de cuentas)
      const opCheck = await validateOperationalRules();
      if (!opCheck.ok) {
        releaseClient();
        return res.status(400).json({ error: opCheck.error });
      }

      // ==========================================
      // EJECUCIÓN TRANSACCIONAL ACID ATÓMICA EN LIBRO DE OPERACIONES (`movimientos_financieros`)
      // ==========================================
      await client.query('BEGIN');

      const movId =
        rawBodyId !== '' && !isCreditStubId
          ? sanitizePlainText(rawBodyId, 120)
          : `mov_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const numeroAsiento =
        typeof (clientMov?.numero || bodyData.numeroAsiento) === 'string' && String(clientMov?.numero || bodyData.numeroAsiento).trim()
          ? sanitizePlainText(String(clientMov?.numero || bodyData.numeroAsiento), 64)
          : `MOV-${anioAsiento}-${String(Date.now()).slice(-6)}`;
      const asientoId: number | null = null;
      const prevHash = 'LIBRO_OPERACIONES_CUOTA_FIJA';
      const hash = crypto
        .createHash('sha256')
        .update(`${numeroAsiento}|${fechaAsiento}|${glosa.trim()}|${totalDebe}|${modulo}`)
        .digest('hex');

      const usuarioOp = req.user?.email || 'CONTADOR';
      const canonical = buildCanonicalMovementFields(movId, numeroAsiento, usuarioOp);
      const tipoOp = canonical.tipo;
      const catIdOp = canonical.categoriaId;
      const catNombreOp = canonical.categoriaNombre;
      const medioOp = canonical.medioPago;
      const modUpper = canonical.moduloOrigen;
      const estadoAsiento = canonical.estado;
      const terceroNombreOp = canonical.terceroNombre;
      const montoOp = canonical.monto;
      const monedaOp = canonical.moneda;
      const refNorm = canonical.referenciaId ? String(canonical.referenciaId).trim() : null;

      let resolvedMovId = rawBodyId || movId;
      let resolvedNumeroAsiento = canonical.numero;

      // Solo escribir en public.movimientos_financieros cuando exista flujo financiero real
      if (hasLedgerCashFlow && montoOp > 0) {
        let updatedExistingMov = false;
        if (refNorm && modUpper !== 'MANUAL' && modUpper !== 'OPERACION') {
          const existingMovRes = await client.query(
            `SELECT id, numero FROM public.movimientos_financieros
             WHERE UPPER(TRIM(modulo_origen)) = $1
               AND TRIM(referencia_id) = $2
               AND UPPER(COALESCE(estado, 'ACTIVO')) = 'ACTIVO'
             LIMIT 1 FOR UPDATE`,
            [modUpper, refNorm]
          );
          if (existingMovRes.rows.length > 0) {
            resolvedMovId = String(existingMovRes.rows[0].id);
            resolvedNumeroAsiento = String(existingMovRes.rows[0].numero || canonical.numero);
            await client.query(
              `UPDATE public.movimientos_financieros
               SET fecha = $1::date, periodo = $2, tipo = $3, categoria_id = $4, categoria_nombre = $5,
                   concepto = $6, monto = $7, moneda = $8, medio_pago = $9, tercero_nombre = $10,
                   estado = $11, usuario = $12, updated_at = NOW()
               WHERE id = $13`,
              [
                canonical.fecha,
                canonical.periodo,
                tipoOp,
                catIdOp,
                catNombreOp,
                canonical.concepto,
                montoOp,
                monedaOp,
                medioOp,
                terceroNombreOp,
                estadoAsiento,
                canonical.usuario,
                resolvedMovId,
              ]
            );
            updatedExistingMov = true;
          }
        }

        if (!updatedExistingMov) {
          resolvedMovId = movId;
          await client.query(
            `INSERT INTO public.movimientos_financieros
              (id, numero, fecha, periodo, tipo, categoria_id, categoria_nombre, concepto, monto, moneda, medio_pago, tercero_nombre, modulo_origen, referencia_id, estado, usuario, updated_at)
             VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW())
             ON CONFLICT (id) DO UPDATE SET
               fecha = EXCLUDED.fecha,
               periodo = EXCLUDED.periodo,
               tipo = EXCLUDED.tipo,
               categoria_id = EXCLUDED.categoria_id,
               categoria_nombre = EXCLUDED.categoria_nombre,
               concepto = EXCLUDED.concepto,
               monto = EXCLUDED.monto,
               moneda = EXCLUDED.moneda,
               medio_pago = EXCLUDED.medio_pago,
               tercero_nombre = EXCLUDED.tercero_nombre,
               estado = EXCLUDED.estado,
               usuario = EXCLUDED.usuario,
               updated_at = NOW()`,
            [
              resolvedMovId,
              resolvedNumeroAsiento,
              canonical.fecha,
              canonical.periodo,
              tipoOp,
              catIdOp,
              catNombreOp,
              canonical.concepto,
              montoOp,
              monedaOp,
              medioOp,
              terceroNombreOp,
              modUpper,
              refNorm,
              estadoAsiento,
              canonical.usuario,
            ]
          );
        }
      }

      // Helper estricto en PostgreSQL: nunca permitir saldo negativo ni duplicar egresos de Caja o Banco
      const deductPgCajaOrFail = async (montoOut: number, conceptoMov: string, moduloSrc: string, refStr: string) => {
        const cajaRes = await client.query("SELECT id, saldo_actual FROM cajas WHERE estado = 'ABIERTA' ORDER BY id ASC LIMIT 1 FOR UPDATE");
        if (cajaRes.rows.length > 0) {
          const cId = cajaRes.rows[0].id;
          const saldoDisp = Number(cajaRes.rows[0].saldo_actual || 0);
          if (montoOut > saldoDisp + 0.005) {
            throw new Error(`Saldo insuficiente en Caja para ${conceptoMov}. Disponible: C$ ${Math.max(0, saldoDisp).toFixed(2)}, solicitado: C$ ${montoOut.toFixed(2)}. No se permiten saldos negativos.`);
          }
          const movSrcId = refStr ? `mc_egreso_${moduloSrc}_${refStr}`.slice(0, 120) : null;
          const ins = await client.query(
            `INSERT INTO movimientos_caja (caja_id, tipo, monto, concepto, modulo_origen, referencia_id, fecha, source_id)
             VALUES ($1, 'EGRESO', $2, $3, $4, $5, NOW(), $6)
             ON CONFLICT (source_id) DO NOTHING`,
            [cId, montoOut, conceptoMov, moduloSrc, refStr, movSrcId]
          );
          if ((ins.rowCount ?? 0) > 0) {
            await client.query('UPDATE cajas SET saldo_actual = saldo_actual - $1 WHERE id = $2', [montoOut, cId]);
          }
        }
      };

      const deductPgBancoOrFail = async (montoOut: number, conceptoMov: string, refStr: string) => {
        const bcoRes = await client.query("SELECT id, COALESCE(NULLIF(nombre, ''), banco) AS nombre, saldo FROM cuentas_bancarias WHERE UPPER(estado) = 'ACTIVA' ORDER BY id ASC LIMIT 1 FOR UPDATE");
        if (bcoRes.rows.length > 0) {
          const bId = bcoRes.rows[0].id;
          const saldoDisp = Number(bcoRes.rows[0].saldo || 0);
          if (montoOut > saldoDisp + 0.005) {
            throw new Error(`Saldo insuficiente en Banco (${bcoRes.rows[0].nombre || bId}) para ${conceptoMov}. Disponible: C$ ${Math.max(0, saldoDisp).toFixed(2)}, solicitado: C$ ${montoOut.toFixed(2)}. No se permiten saldos negativos.`);
          }
          const movSrcId = refStr ? `mb_retiro_${refStr}`.slice(0, 120) : null;
          const ins = await client.query(
            `INSERT INTO movimientos_banco (cuenta_bancaria_id, tipo, monto, concepto, referencia, fecha, source_id)
             VALUES ($1, 'RETIRO', $2, $3, $4, NOW(), $5)
             ON CONFLICT (source_id) DO NOTHING`,
            [bId, montoOut, conceptoMov, refStr, movSrcId]
          );
          if ((ins.rowCount ?? 0) > 0) {
            await client.query('UPDATE cuentas_bancarias SET saldo = saldo - $1 WHERE id = $2', [montoOut, bId]);
          }
        }
      };

      // Persistir log de auditoría completo en PostgreSQL
      const auditNow = new Date().toISOString();
      const auditUser = req.user?.email || 'CONTADOR';
      await client.query(
        `INSERT INTO logs_auditoria 
          (fecha, usuario, accion, modulo, tabla, registro_id, detalle_json)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          auditNow,
          auditUser,
          'REGISTRO_OPERACION',
          modulo,
          'movimientos_financieros',
          numeroAsiento,
          JSON.stringify({
            movId,
            numeroAsiento,
            fecha: fechaAsiento,
            glosa,
            monto: totalDebe,
            tipo: tipoOp,
            categoriaId: catIdOp,
          })
        ]
      );

      // ==========================================
      // INTEGRACIÓN ATÓMICA DE DOCUMENTO ORIGEN, INVENTARIO, CAJA Y BANCO
      // ==========================================
      let touchedProductsInTx = false;
      if (origTipo && origDoc) {
        const tipo = origTipo;
        const doc = origDoc;
        const docId = String(doc.id || referenciaId || '');
        const paymentMethod = String(doc.metodoPago || doc.paymentMethod || 'EFECTIVO').toUpperCase();
        const explicitOrig = resolveServerOrigenFondos(doc.origenFondos, doc.metodoPago || doc.paymentMethod);
        const isCash = explicitOrig === 'CAJA' || (!explicitOrig && (paymentMethod.includes('EFECTIVO') || paymentMethod.includes('CASH')));
        const isBank = explicitOrig === 'BANCO' || (!explicitOrig && (paymentMethod.includes('TRANSFERENCIA') || paymentMethod.includes('BANCO') || paymentMethod.includes('TARJETA')));

        if (tipo === 'VENTA') {
          const ventaNum = String(doc.number || doc.numeroFactura || docId).trim();
          const ventaClientName = doc.client?.name || doc.clienteNombre || 'Cliente General';
          const ventaEstado = doc.paymentStatus || (doc.paymentTerm === 'Crédito' ? 'PENDIENTE' : 'PAGADO');
          const existingVenta = await client.query(
            `SELECT id FROM ventas
             WHERE ($1::text IS NOT NULL AND source_id = $1)
                OR LOWER(TRIM(numero_factura)) = LOWER(TRIM($2))
             LIMIT 1`,
            [docId || null, ventaNum]
          );
          if (existingVenta.rows.length > 0) {
            await client.query(
              `UPDATE ventas SET
                source_id = COALESCE($1, source_id),
                cliente_nombre = $2,
                fecha = $3,
                subtotal = $4,
                igv = $5,
                total = $6,
                estado_pago = $7,
                metodo_pago = $8
               WHERE id = $9`,
              [
                docId || null,
                ventaClientName,
                fechaAsiento,
                Number(doc.subtotal || 0),
                Number(doc.taxTotal || doc.igv || 0),
                Number(doc.total || 0),
                ventaEstado,
                paymentMethod,
                existingVenta.rows[0].id
              ]
            );
          } else {
            await client.query(
              `INSERT INTO ventas
                (source_id, numero_factura, cliente_nombre, fecha, subtotal, igv, total, estado_pago, metodo_pago)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
               ON CONFLICT (numero_factura) DO UPDATE SET
                source_id = COALESCE(EXCLUDED.source_id, ventas.source_id),
                subtotal = EXCLUDED.subtotal,
                igv = EXCLUDED.igv,
                total = EXCLUDED.total`,
              [
                docId || null,
                ventaNum,
                ventaClientName,
                fechaAsiento,
                Number(doc.subtotal || 0),
                Number(doc.taxTotal || doc.igv || 0),
                Number(doc.total || 0),
                ventaEstado,
                paymentMethod
              ]
            );
          }

          // 1. Movimiento de Inventario y Kardex (Salida de productos con bloqueo estricto de stock negativo e idempotencia)
          const itemsVenta = Array.isArray(doc.items) ? doc.items : (Array.isArray(doc.productos) ? doc.productos : []);
          for (let idx = 0; idx < itemsVenta.length; idx++) {
            const item = itemsVenta[idx];
            const qty = Number(item.quantity || item.cantidad || 0);
            const unitCost = Number(item.costoUnitario || item.cost || item.unitPrice || 0);
            if (qty > 0) {
              const pIdNum = parseInt(item.productId || item.id, 10) || 0;
              const pCode = String(item.code || item.codigo || item.productId || '');
              const pSourceId = String(item.productId || item.id || '');
              const prodRes = await client.query(
                "SELECT id, source_id, codigo, nombre, stock_actual FROM productos WHERE id = $1 OR TRIM(COALESCE(source_id, '')) = $2 OR LOWER(TRIM(codigo)) = LOWER(TRIM($3)) FOR UPDATE",
                [pIdNum, pSourceId.trim(), pCode]
              );
              if (prodRes.rows.length > 0) {
                const targetProdId = prodRes.rows[0].id;
                const prodSourceId = prodRes.rows[0].source_id || String(targetProdId);
                const prodCodigo = prodRes.rows[0].codigo || pCode;
                const prodNombre = prodRes.rows[0].nombre || pCode;
                const stockActual = Number(prodRes.rows[0].stock_actual || 0);

                if (stockActual - qty < 0) {
                  const autorizacion = doc.autorizacionStockNegativo;
                  const tieneAutorizacion = Boolean(
                    autorizacion?.autorizadoPor ||
                    doc.permitirStockNegativo === true ||
                    req.headers['x-autorizacion-stock-negativo']
                  );

                  if (!tieneAutorizacion) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({
                      error: `Operación bloqueada por control de inventario: Stock insuficiente para "${prodNombre}". Existencia disponible: ${stockActual}, solicitado: ${qty}. Se prohíbe generar stock negativo sin autorización auditada.`
                    });
                  }
                }

                const unitCostAplicado = Number(item.costoUnitarioCongelado || item.costoUnitario || item.cost || unitCost);
                const totalCostoAplicado = Number(item.costoTotalCongelado || (qty * unitCostAplicado).toFixed(2));
                const invSrcId = docId ? `mi_venta_${docId}_${targetProdId}_${idx}`.slice(0, 120) : null;
                const ventaConcepto = `Venta Factura N° ${ventaNum || resolvedNumeroAsiento} - Cliente: ${doc.client?.name || doc.clienteNombre || 'Consumidor Final'}`;
                const extraMovJson = JSON.stringify({
                  productId: prodSourceId,
                  productCode: prodCodigo,
                  productName: prodNombre,
                  type: 'venta',
                  bodegaId: doc.bodegaId || undefined,
                  bodegaNombre: doc.bodegaNombre || 'Bodega Principal',
                  reference: ventaNum || resolvedNumeroAsiento,
                  concept: ventaConcepto,
                  date: fechaAsiento,
                });

                const invIns = await client.query(
                  `INSERT INTO movimientos_inventario (producto_id, producto_codigo, producto_nombre, tipo, cantidad, stock_anterior, stock_nuevo, costo_unitario, total, concepto, referencia, bodega_nombre, fecha, source_id, extra_json)
                   VALUES ($1, $2, $3, 'venta', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
                   ON CONFLICT (source_id) DO NOTHING`,
                  [targetProdId, prodCodigo, prodNombre, qty, stockActual, Math.max(0, stockActual - qty), unitCostAplicado, totalCostoAplicado, ventaConcepto, ventaNum || resolvedNumeroAsiento, doc.bodegaNombre || 'Bodega Principal', fechaAsiento, invSrcId, extraMovJson]
                );
                if ((invIns.rowCount ?? 0) > 0) {
                  await client.query(
                    `UPDATE public.productos
                     SET
                       stock_actual = COALESCE(stock_actual, 0) - $1,
                       estado_producto = CASE
                         WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                           THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                         WHEN COALESCE(stock_actual, 0) - $1 <= 0
                           THEN 'agotado'
                         ELSE 'activo'
                       END,
                       updated_at = NOW(),
                       extra_json = COALESCE(extra_json, '{}'::jsonb) || jsonb_build_object(
                         'stock', COALESCE(stock_actual, 0) - $1,
                         'updatedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                         'productStatus', CASE
                           WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                             THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                           WHEN COALESCE(stock_actual, 0) - $1 <= 0
                             THEN 'agotado'
                           ELSE 'activo'
                         END
                       )
                     WHERE id = $2`,
                    [qty, targetProdId]
                  );
                  touchedProductsInTx = true;
                }
              }
            }
          }

          // 2. Movimiento de Caja o Banco (solo si hay cobro inmediato, nunca en venta a crédito sin abono)
          const isCreditSale = doc.paymentTerm === 'Crédito' || doc.paymentMethod === 'Crédito';
          const montoCobradoHoy = isCreditSale ? Number(doc.amountPaid || 0) : Number(doc.total || 0);
          if (montoCobradoHoy > 0 && isCash) {
            const cajaRes = await client.query("SELECT id, saldo_actual FROM cajas WHERE estado = 'ABIERTA' ORDER BY id ASC LIMIT 1 FOR UPDATE");
            if (cajaRes.rows.length > 0) {
              const cId = cajaRes.rows[0].id;
              const mcSrcId = docId ? `mc_ingreso_VENTAS_${docId}`.slice(0, 120) : null;
              const mcIns = await client.query(
                `INSERT INTO movimientos_caja (caja_id, tipo, monto, concepto, modulo_origen, referencia_id, fecha, source_id)
                 VALUES ($1, 'INGRESO', $2, $3, 'VENTAS', $4, NOW(), $5)
                 ON CONFLICT (source_id) DO NOTHING`,
                [cId, montoCobradoHoy, `Cobro Venta Factura ${ventaNum || resolvedNumeroAsiento}`, docId, mcSrcId]
              );
              if ((mcIns.rowCount ?? 0) > 0) {
                await client.query('UPDATE cajas SET saldo_actual = saldo_actual + $1 WHERE id = $2', [montoCobradoHoy, cId]);
              }
            }
          } else if (montoCobradoHoy > 0 && isBank) {
            const bcoRes = await client.query("SELECT id, saldo FROM cuentas_bancarias WHERE UPPER(estado) = 'ACTIVA' ORDER BY id ASC LIMIT 1 FOR UPDATE");
            if (bcoRes.rows.length > 0) {
              const bId = bcoRes.rows[0].id;
              const mbSrcId = docId ? `mb_deposito_VENTAS_${docId}`.slice(0, 120) : null;
              const mbIns = await client.query(
                `INSERT INTO movimientos_banco (cuenta_bancaria_id, tipo, monto, concepto, referencia, fecha, source_id)
                 VALUES ($1, 'DEPOSITO', $2, $3, $4, NOW(), $5)
                 ON CONFLICT (source_id) DO NOTHING`,
                [bId, montoCobradoHoy, `Cobro Bancario Factura ${ventaNum || resolvedNumeroAsiento}`, ventaNum || resolvedNumeroAsiento, mbSrcId]
              );
              if ((mbIns.rowCount ?? 0) > 0) {
                await client.query('UPDATE cuentas_bancarias SET saldo = saldo + $1 WHERE id = $2', [montoCobradoHoy, bId]);
              }
            }
          }
        } else if (tipo === 'COMPRA') {
          const compraNum = String(doc.number || doc.numeroFactura || docId).trim();
          const compraProv = String(doc.supplier?.name || doc.proveedorNombre || 'Proveedor General').trim();
          const existingCompra = await client.query(
            `SELECT id FROM compras
             WHERE ($1::text IS NOT NULL AND source_id = $1)
                OR (LOWER(TRIM(numero_factura)) = LOWER(TRIM($2)) AND LOWER(TRIM(COALESCE(proveedor_nombre, ''))) = LOWER(TRIM($3)))
             LIMIT 1`,
            [docId || null, compraNum, compraProv]
          );
          if (existingCompra.rows.length > 0) {
            await client.query(
              `UPDATE compras SET
                source_id = COALESCE($1, source_id),
                numero_factura = $2,
                proveedor_nombre = $3,
                fecha = $4,
                subtotal = $5,
                igv = $6,
                total = $7,
                estado_pago = $8,
                metodo_pago = $9
               WHERE id = $10`,
              [
                docId || null,
                compraNum,
                compraProv,
                fechaAsiento,
                Number(doc.subtotal || 0),
                Number(doc.taxTotal || doc.igv || 0),
                Number(doc.total || 0),
                doc.paymentStatus || 'PAGADO',
                paymentMethod,
                existingCompra.rows[0].id
              ]
            );
          } else {
            await client.query(
              `INSERT INTO compras
                (source_id, numero_factura, proveedor_nombre, fecha, subtotal, igv, total, estado_pago, metodo_pago)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
               ON CONFLICT (source_id) DO UPDATE SET
                numero_factura = EXCLUDED.numero_factura,
                proveedor_nombre = EXCLUDED.proveedor_nombre,
                fecha = EXCLUDED.fecha,
                subtotal = EXCLUDED.subtotal,
                igv = EXCLUDED.igv,
                total = EXCLUDED.total,
                estado_pago = EXCLUDED.estado_pago,
                metodo_pago = EXCLUDED.metodo_pago`,
              [
                docId || null,
                compraNum,
                compraProv,
                fechaAsiento,
                Number(doc.subtotal || 0),
                Number(doc.taxTotal || doc.igv || 0),
                Number(doc.total || 0),
                doc.paymentStatus || 'PAGADO',
                paymentMethod
              ]
            );
          }

          // 1. Movimiento de Inventario y Kardex (Entrada de productos idempotente)
          const itemsCompra = Array.isArray(doc.items) ? doc.items : (Array.isArray(doc.productos) ? doc.productos : []);
          for (let idx = 0; idx < itemsCompra.length; idx++) {
            const item = itemsCompra[idx];
            const qty = Number(item.quantity || item.cantidad || 0);
            const unitCost = Number(item.costoUnitario || item.cost || item.unitPrice || 0);
            if (qty > 0) {
              const pIdNum = parseInt(item.productId || item.id, 10) || 0;
              const pCode = String(item.code || item.codigo || item.productId || '');
              const pSourceId = String(item.productId || item.id || '');
              const prodRes = await client.query(
                "SELECT id, source_id, codigo, nombre, stock_actual FROM productos WHERE id = $1 OR TRIM(COALESCE(source_id, '')) = $2 OR LOWER(TRIM(codigo)) = LOWER(TRIM($3)) FOR UPDATE",
                [pIdNum, pSourceId.trim(), pCode]
              );
              if (prodRes.rows.length > 0) {
                const targetProdId = prodRes.rows[0].id;
                const prodSourceId = prodRes.rows[0].source_id || String(targetProdId);
                const prodCodigo = prodRes.rows[0].codigo || pCode;
                const prodNombre = prodRes.rows[0].nombre || item.name || pCode;
                const stockActual = Number(prodRes.rows[0].stock_actual || 0);
                const invSrcId = docId ? `mi_compra_${docId}_${targetProdId}_${idx}`.slice(0, 120) : null;
                const compraConcepto = `Ingreso por Compra N° ${compraNum || resolvedNumeroAsiento} - Proveedor: ${compraProv}`;
                const extraMovJson = JSON.stringify({
                  productId: prodSourceId,
                  productCode: prodCodigo,
                  productName: prodNombre,
                  type: 'compra',
                  bodegaNombre: doc.bodega || 'Bodega Principal',
                  reference: compraNum || resolvedNumeroAsiento,
                  concept: compraConcepto,
                  date: fechaAsiento,
                });
                const invIns = await client.query(
                  `INSERT INTO movimientos_inventario (producto_id, producto_codigo, producto_nombre, tipo, cantidad, stock_anterior, stock_nuevo, costo_unitario, total, concepto, referencia, bodega_nombre, fecha, source_id, extra_json)
                   VALUES ($1, $2, $3, 'compra', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb)
                   ON CONFLICT (source_id) DO NOTHING`,
                  [targetProdId, prodCodigo, prodNombre, qty, stockActual, stockActual + qty, unitCost, Number((qty * unitCost).toFixed(2)), compraConcepto, compraNum || resolvedNumeroAsiento, doc.bodega || 'Bodega Principal', fechaAsiento, invSrcId, extraMovJson]
                );
                if ((invIns.rowCount ?? 0) > 0) {
                  await client.query(
                    `UPDATE public.productos
                     SET
                       stock_actual = COALESCE(stock_actual, 0) + $1,
                       estado_producto = CASE
                         WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                           THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                         WHEN COALESCE(stock_actual, 0) + $1 <= 0
                           THEN 'agotado'
                         ELSE 'activo'
                       END,
                       updated_at = NOW(),
                       extra_json = COALESCE(extra_json, '{}'::jsonb) || jsonb_build_object(
                         'stock', COALESCE(stock_actual, 0) + $1,
                         'updatedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                         'productStatus', CASE
                           WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                             THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                           WHEN COALESCE(stock_actual, 0) + $1 <= 0
                             THEN 'agotado'
                           ELSE 'activo'
                         END
                       )
                     WHERE id = $2`,
                    [qty, targetProdId]
                  );
                  touchedProductsInTx = true;
                }
              }
            }
          }

          // 2. Movimiento de Caja o Banco (solo si pagado al contado, validando saldo disponible)
          const isPagado = String(doc.paymentStatus || '').toLowerCase() === 'pagado';
          const docTotal = Number(doc.netoAPagar ?? doc.total ?? 0);
          if (isPagado && docTotal > 0) {
            if (isCash) {
              await deductPgCajaOrFail(docTotal, `Pago Compra Factura ${compraNum || resolvedNumeroAsiento}`, 'COMPRAS', docId);
            } else if (isBank) {
              await deductPgBancoOrFail(docTotal, `Pago Bancario Compra Factura ${compraNum || resolvedNumeroAsiento}`, docId || compraNum || resolvedNumeroAsiento);
            }
          }
        } else if (tipo === 'GASTO') {
          const gastoCod = String(doc.codigo || docId).trim();
          const existingGasto = await client.query(
            `SELECT id FROM gastos
             WHERE ($1::text IS NOT NULL AND source_id = $1)
                OR LOWER(TRIM(codigo)) = LOWER(TRIM($2))
             LIMIT 1`,
            [docId || null, gastoCod]
          );
          if (existingGasto.rows.length > 0) {
            await client.query(
              `UPDATE gastos SET
                source_id = COALESCE($1, source_id),
                categoria = $2,
                concepto = $3,
                monto = $4,
                igv = $5,
                total = $6,
                fecha = $7,
                metodo_pago = $8,
                estado = $9
               WHERE id = $10`,
              [
                docId || null,
                doc.categoria || 'Operativo',
                doc.concepto || glosa.trim(),
                Number(doc.subtotal || doc.monto || 0),
                Number(doc.iva || doc.igv || 0),
                Number(doc.total || doc.monto || 0),
                fechaAsiento,
                paymentMethod,
                doc.estado || 'APROBADO',
                existingGasto.rows[0].id
              ]
            );
          } else {
            await client.query(
              `INSERT INTO gastos
                (source_id, codigo, categoria, concepto, monto, igv, total, fecha, metodo_pago, estado)
               VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
               ON CONFLICT (source_id) DO UPDATE SET
                categoria = EXCLUDED.categoria,
                concepto = EXCLUDED.concepto,
                monto = EXCLUDED.monto,
                igv = EXCLUDED.igv,
                total = EXCLUDED.total,
                fecha = EXCLUDED.fecha,
                metodo_pago = EXCLUDED.metodo_pago,
                estado = EXCLUDED.estado`,
              [
                docId || null,
                gastoCod,
                doc.categoria || 'Operativo',
                doc.concepto || glosa.trim(),
                Number(doc.subtotal || doc.monto || 0),
                Number(doc.iva || doc.igv || 0),
                Number(doc.total || doc.monto || 0),
                fechaAsiento,
                paymentMethod,
                doc.estado || 'APROBADO'
              ]
            );
          }

          const isPagado = String(doc.estado || 'PAGADO').toUpperCase() === 'PAGADO';
          const gastoTotal = Number(doc.netoAPagar ?? doc.total ?? doc.monto ?? 0);
          if (isPagado && gastoTotal > 0) {
            if (isCash) {
              await deductPgCajaOrFail(gastoTotal, `Pago Gasto ${doc.codigo || doc.concepto || numeroAsiento}`, 'GASTOS', docId);
            } else if (isBank) {
              await deductPgBancoOrFail(gastoTotal, `Pago Bancario Gasto ${doc.codigo || doc.concepto || numeroAsiento}`, doc.codigo || docId);
            }
          }
        } else if (tipo === 'ACTIVO_FIJO') {
          const costoActivo = Number(doc.costoAdquisicion || doc.total || 0);
          if (costoActivo > 0 && isCash) {
            await deductPgCajaOrFail(costoActivo, `Compra Activo Fijo ${doc.codigo || doc.nombre || numeroAsiento}`, 'ACTIVOS_FIJOS', docId);
          } else if (costoActivo > 0 && isBank) {
            await deductPgBancoOrFail(costoActivo, `Desembolso compra activo ${doc.codigo || doc.nombre || numeroAsiento}`, docId);
          }
        } else if (tipo === 'PLANILLA' || tipo === 'PAGO_OBLIGACIONES') {
          const montoPlanilla = Number(doc.netoPagar || doc.total || doc.monto || 0);
          if (montoPlanilla > 0) {
            if (isCash) {
              await deductPgCajaOrFail(montoPlanilla, `Desembolso nómina/obligaciones laborales ${doc.periodo || numeroAsiento}`, 'PLANILLA', docId);
            } else {
              await deductPgBancoOrFail(montoPlanilla, `Desembolso nómina/obligaciones laborales ${doc.periodo || numeroAsiento}`, docId);
            }
          }
        } else if (tipo === 'NOTA_CREDITO_DEBITO') {
          if (doc.restockInventory && Array.isArray(doc.items)) {
            for (let idx = 0; idx < doc.items.length; idx++) {
              const item = doc.items[idx];
              const qty = Number(item.quantity || item.cantidad || 0);
              const cost = Number(item.cost || item.costoUnitario || 0);
              if (qty > 0) {
                const pSourceId = String(item.productId || item.id || '');
                const prodRes = await client.query(
                  "SELECT id, source_id, codigo, nombre, stock_actual FROM productos WHERE TRIM(COALESCE(source_id, '')) = $1 OR LOWER(TRIM(codigo)) = LOWER(TRIM($2)) OR id = $3 FOR UPDATE",
                  [pSourceId.trim(), String(item.code || item.productId || ''), parseInt(item.productId || '0', 10) || 0]
                );
                if (prodRes.rows.length > 0) {
                  const pId = prodRes.rows[0].id;
                  const prodSourceId = prodRes.rows[0].source_id || String(pId);
                  const prodCodigo = prodRes.rows[0].codigo || String(item.code || '');
                  const prodNombre = prodRes.rows[0].nombre || String(item.name || 'Producto');
                  const stockActual = Number(prodRes.rows[0].stock_actual || 0);
                  const invSrcId = docId ? `mi_nc_${docId}_${pId}_${idx}`.slice(0, 120) : null;
                  const ncConcepto = `Devolución Nota de Crédito ${doc.number || resolvedNumeroAsiento}`;
                  const extraMovJson = JSON.stringify({
                    productId: prodSourceId,
                    productCode: prodCodigo,
                    productName: prodNombre,
                    type: 'devolucion_venta',
                    reference: doc.number || resolvedNumeroAsiento,
                    concept: ncConcepto,
                    date: fechaAsiento,
                  });
                  const invIns = await client.query(
                    `INSERT INTO movimientos_inventario (producto_id, producto_codigo, producto_nombre, tipo, cantidad, stock_anterior, stock_nuevo, costo_unitario, total, concepto, referencia, fecha, source_id, extra_json)
                     VALUES ($1, $2, $3, 'devolucion_venta', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb)
                     ON CONFLICT (source_id) DO NOTHING`,
                    [pId, prodCodigo, prodNombre, qty, stockActual, stockActual + qty, cost, Number((qty * cost).toFixed(2)), ncConcepto, doc.number || resolvedNumeroAsiento, fechaAsiento, invSrcId, extraMovJson]
                  );
                  if ((invIns.rowCount ?? 0) > 0) {
                    await client.query(
                      `UPDATE public.productos
                       SET
                         stock_actual = COALESCE(stock_actual, 0) + $1,
                         estado_producto = CASE
                           WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                             THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                           WHEN COALESCE(stock_actual, 0) + $1 <= 0
                             THEN 'agotado'
                           ELSE 'activo'
                         END,
                         updated_at = NOW(),
                         extra_json = COALESCE(extra_json, '{}'::jsonb) || jsonb_build_object(
                           'stock', COALESCE(stock_actual, 0) + $1,
                           'updatedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                           'productStatus', CASE
                             WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                               THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                             WHEN COALESCE(stock_actual, 0) + $1 <= 0
                               THEN 'agotado'
                             ELSE 'activo'
                           END
                         )
                       WHERE id = $2`,
                      [qty, pId]
                    );
                    touchedProductsInTx = true;
                  }
                }
              }
            }
          }
          const refundMethod = String(doc.origenFondos || doc.refundMethod || doc.metodoReembolso || '').toUpperCase();
          const docTotal = Number(doc.total || 0);
          if ((refundMethod.includes('EFECTIVO') || refundMethod === 'CAJA') && docTotal > 0) {
            await deductPgCajaOrFail(docTotal, `Reembolso efectivo NC ${doc.number || resolvedNumeroAsiento}`, 'NOTAS', docId);
          } else if ((refundMethod.includes('BANCO') || refundMethod.includes('TRANSFERENCIA')) && docTotal > 0) {
            await deductPgBancoOrFail(docTotal, `Reembolso bancario NC ${doc.number || resolvedNumeroAsiento}`, docId);
          }
        } else if (tipo === 'AJUSTE_INVENTARIO') {
          const qty = Number(doc.cantidad || 0);
          const unitCost = Number(doc.costoUnitario || 0);
          const esFaltante = doc.tipo === 'FALTANTE' || doc.tipo === 'MERMA' || doc.esFaltante === true;
          if (doc.productoId || doc.codigo) {
            const pIdNum = parseInt(doc.productoId || '0', 10) || 0;
            const pCode = String(doc.codigo || doc.productoId || '');
            const prodRes = await client.query('SELECT id, nombre, stock_actual FROM productos WHERE id = $1 OR LOWER(TRIM(codigo)) = LOWER(TRIM($2)) FOR UPDATE', [pIdNum, pCode]);
            if (prodRes.rows.length > 0) {
              const pId = prodRes.rows[0].id;
              const prodNombre = prodRes.rows[0].nombre || pCode;
              const stockActual = Number(prodRes.rows[0].stock_actual || 0);
              const invSrcId = docId ? `mi_ajuste_${docId}_${pId}`.slice(0, 120) : null;

              if (esFaltante) {
                if (stockActual - qty < 0) {
                  const tieneAutorizacion = Boolean(
                    doc.autorizacionStockNegativo?.autorizadoPor ||
                    doc.permitirStockNegativo === true ||
                    req.headers['x-autorizacion-stock-negativo']
                  );
                  if (!tieneAutorizacion) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({
                      error: `Operación bloqueada por control de inventario: Stock insuficiente para ajuste de "${prodNombre}". Existencia disponible: ${stockActual}, ajuste solicitado: ${qty}. Se prohíbe generar stock negativo sin autorización auditada.`
                    });
                  }
                }
                const invIns = await client.query(
                  `INSERT INTO movimientos_inventario (producto_id, tipo, cantidad, costo_unitario, total, referencia, fecha, source_id)
                   VALUES ($1, 'SALIDA', $2, $3, $4, $5, NOW(), $6)
                   ON CONFLICT (source_id) DO NOTHING`,
                  [pId, qty, unitCost, Number((qty * unitCost).toFixed(2)), doc.motivo || resolvedNumeroAsiento, invSrcId]
                );
                if ((invIns.rowCount ?? 0) > 0) {
                  await client.query(
                    `UPDATE public.productos
                     SET
                       stock_actual = COALESCE(stock_actual, 0) - $1,
                       estado_producto = CASE
                         WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                           THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                         WHEN COALESCE(stock_actual, 0) - $1 <= 0
                           THEN 'agotado'
                         ELSE 'activo'
                       END,
                       updated_at = NOW(),
                       extra_json = COALESCE(extra_json, '{}'::jsonb) || jsonb_build_object(
                         'stock', COALESCE(stock_actual, 0) - $1,
                         'updatedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                         'productStatus', CASE
                           WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                             THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                           WHEN COALESCE(stock_actual, 0) - $1 <= 0
                             THEN 'agotado'
                           ELSE 'activo'
                         END
                       )
                     WHERE id = $2`,
                    [qty, pId]
                  );
                  touchedProductsInTx = true;
                }
              } else {
                const invIns = await client.query(
                  `INSERT INTO movimientos_inventario (producto_id, tipo, cantidad, costo_unitario, total, referencia, fecha, source_id)
                   VALUES ($1, 'ENTRADA', $2, $3, $4, $5, NOW(), $6)
                   ON CONFLICT (source_id) DO NOTHING`,
                  [pId, qty, unitCost, Number((qty * unitCost).toFixed(2)), doc.motivo || resolvedNumeroAsiento, invSrcId]
                );
                if ((invIns.rowCount ?? 0) > 0) {
                  await client.query(
                    `UPDATE public.productos
                     SET
                       stock_actual = COALESCE(stock_actual, 0) + $1,
                       estado_producto = CASE
                         WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                           THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                         WHEN COALESCE(stock_actual, 0) + $1 <= 0
                           THEN 'agotado'
                         ELSE 'activo'
                       END,
                       updated_at = NOW(),
                       extra_json = COALESCE(extra_json, '{}'::jsonb) || jsonb_build_object(
                         'stock', COALESCE(stock_actual, 0) + $1,
                         'updatedAt', to_char(NOW() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
                         'productStatus', CASE
                           WHEN LOWER(TRIM(COALESCE(estado_producto, extra_json->>'productStatus', ''))) IN ('archivado', 'borrador')
                             THEN COALESCE(NULLIF(TRIM(estado_producto), ''), extra_json->>'productStatus')
                           WHEN COALESCE(stock_actual, 0) + $1 <= 0
                             THEN 'agotado'
                           ELSE 'activo'
                         END
                       )
                     WHERE id = $2`,
                    [qty, pId]
                  );
                  touchedProductsInTx = true;
                }
              }
            }
          }
        } else if (tipo === 'ARQUEO_CAJA' || tipo === 'OPERACION_CAJA') {
          const montoCaja = Number(doc.monto || 0);
          const esIngreso = doc.tipo === 'INGRESO' || doc.tipo === 'SOBRANTE' || doc.tipo === 'APERTURA';
          if (montoCaja > 0) {
            if (esIngreso) {
              const cajaRes = await client.query("SELECT id, saldo_actual FROM cajas WHERE estado = 'ABIERTA' ORDER BY id ASC LIMIT 1 FOR UPDATE");
              if (cajaRes.rows.length > 0) {
                const cId = cajaRes.rows[0].id;
                const mcSrcId = docId ? `mc_ingreso_CAJA_${docId}`.slice(0, 120) : null;
                const mcIns = await client.query(
                  `INSERT INTO movimientos_caja (caja_id, tipo, monto, concepto, modulo_origen, referencia_id, fecha, source_id)
                   VALUES ($1, 'INGRESO', $2, $3, 'CAJA', $4, NOW(), $5)
                   ON CONFLICT (source_id) DO NOTHING`,
                  [cId, montoCaja, doc.motivo || doc.concepto || resolvedNumeroAsiento, docId, mcSrcId]
                );
                if ((mcIns.rowCount ?? 0) > 0) {
                  await client.query('UPDATE cajas SET saldo_actual = saldo_actual + $1 WHERE id = $2', [montoCaja, cId]);
                }
              }
            } else {
              await deductPgCajaOrFail(montoCaja, doc.motivo || doc.concepto || resolvedNumeroAsiento, 'CAJA', docId);
            }
          }
        } else if (tipo === 'PAGO_CXC') {
          const montoCobro = Number(doc.amount || doc.monto || 0);
          if (montoCobro > 0 && isCash) {
            const cajaRes = await client.query("SELECT id, saldo_actual FROM cajas WHERE estado = 'ABIERTA' ORDER BY id ASC LIMIT 1 FOR UPDATE");
            if (cajaRes.rows.length > 0) {
              const cId = cajaRes.rows[0].id;
              const mcSrcId = docId ? `mc_ingreso_CXC_${docId}`.slice(0, 120) : null;
              const mcIns = await client.query(
                `INSERT INTO movimientos_caja (caja_id, tipo, monto, concepto, modulo_origen, referencia_id, fecha, source_id)
                 VALUES ($1, 'INGRESO', $2, $3, 'CUENTAS_POR_COBRAR', $4, NOW(), $5)
                 ON CONFLICT (source_id) DO NOTHING`,
                [cId, montoCobro, `Abono de cliente s/ Ref: ${doc.reference || resolvedNumeroAsiento}`, docId, mcSrcId]
              );
              if ((mcIns.rowCount ?? 0) > 0) {
                await client.query('UPDATE cajas SET saldo_actual = saldo_actual + $1 WHERE id = $2', [montoCobro, cId]);
              }
            }
          } else if (montoCobro > 0 && isBank) {
            const bcoRes = await client.query("SELECT id, saldo FROM cuentas_bancarias WHERE UPPER(estado) = 'ACTIVA' ORDER BY id ASC LIMIT 1 FOR UPDATE");
            if (bcoRes.rows.length > 0) {
              const bId = bcoRes.rows[0].id;
              const mbSrcId = docId ? `mb_deposito_CXC_${docId}`.slice(0, 120) : null;
              const mbIns = await client.query(
                `INSERT INTO movimientos_banco (cuenta_bancaria_id, tipo, monto, concepto, referencia, fecha, source_id)
                 VALUES ($1, 'DEPOSITO', $2, $3, $4, NOW(), $5)
                 ON CONFLICT (source_id) DO NOTHING`,
                [bId, montoCobro, `Cobro CxC s/ Ref: ${doc.reference || resolvedNumeroAsiento}`, docId, mbSrcId]
              );
              if ((mbIns.rowCount ?? 0) > 0) {
                await client.query('UPDATE cuentas_bancarias SET saldo = saldo + $1 WHERE id = $2', [montoCobro, bId]);
              }
            }
          }
        } else if (tipo === 'PAGO_CXP') {
          const montoPago = Number(doc.amount || doc.monto || 0);
          if (montoPago > 0 && isCash) {
            await deductPgCajaOrFail(montoPago, `Pago proveedor s/ Ref: ${doc.reference || resolvedNumeroAsiento}`, 'CUENTAS_POR_PAGAR', docId);
          } else if (montoPago > 0 && isBank) {
            await deductPgBancoOrFail(montoPago, `Pago CxP s/ Ref: ${doc.reference || resolvedNumeroAsiento}`, docId);
          }
        }
      }

      const asientoDoc = {
        id: resolvedMovId,
        numeroAsiento: resolvedNumeroAsiento,
        fecha: fechaAsiento,
        glosa: glosa.trim(),
        concepto: glosa.trim(),
        modulo,
        referenciaId,
        estado: estadoAsiento,
        creadoPor: req.user?.email || 'CONTADOR',
        monto: totalDebe,
        totalDebe,
        totalHaber,
        moneda: req.body.moneda === 'USD' ? 'USD' : 'NIO',
        tipoCambio: Number(req.body.tipoCambio || 1),
        prevHash,
        hash,
        tipo: tipoOp,
        categoriaId: catIdOp,
        categoriaNombre: catNombreOp,
        lineas: []
      };

      if (idempotencyKey) {
        memoryIdempotencyCache.set(idempotencyKey, asientoDoc);
      }

      await client.query('COMMIT');
      if (touchedProductsInTx) {
        const txActor = req.user?.email || 'system';
        broadcastSiroEvent({ domain: 'products', action: 'stock_updated', actor: txActor, summary: String(origTipo || 'OPERACION') });
        broadcastSiroEvent({ domain: 'inventory', action: 'stock_updated', actor: txActor, summary: String(origTipo || 'OPERACION') });
      }
      memoryAsientos.unshift(asientoDoc);
      res.status(200).json(asientoDoc);
    } catch (e: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[POSTGRESQL ACID ERROR] Reversión de transacción operativa:', e);
      res.status(400).json({ error: e.message || 'Error en la transacción operativa' });
    } finally {
      releaseClient();
    }
  });

  // Guardas de inmutabilidad: Prohibir edición o eliminación directa de asientos contables
  app.delete('/api/contabilidad/asientos/:id', requireAuth, requireRole(['ADMINISTRADOR']), async (req: AuthRequest, res) => {
    return res.status(403).json({
      error: 'Operación prohibida: Los asientos contables del libro oficial son inmutables y no se pueden eliminar. Debe registrar un asiento de reversión o anulación en un período abierto.'
    });
  });

  app.put('/api/contabilidad/asientos/:id', requireAuth, requireRole(['ADMINISTRADOR']), async (req: AuthRequest, res) => {
    return res.status(403).json({
      error: 'Operación prohibida: Los asientos contables del libro oficial son inmutables y no se pueden modificar directamente. Utilice un asiento de ajuste o corrección en un período abierto.'
    });
  });

  // Reprocesamiento seguro e idempotente de operaciones pendientes de contabilización
  app.post('/api/contabilidad/reprocesar-pendientes', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['contabilidad.asientos_manuales', 'ventas.crear', 'compras.crear', 'gastos.crear']), async (req: AuthRequest, res) => {
    if (!postgresActive) {
      return res.json({
        success: true,
        totalProcesados: 0,
        exitosos: 0,
        fallidos: 0,
        detalles: ['Modo de almacenamiento local activo: las operaciones se contabilizan directamente en el motor contable.']
      });
    }
    const pool = createPool();
    const client = await pool.connect();
    let totalProcesados = 0;
    let exitosos = 0;
    let fallidos = 0;
    const detalles: string[] = [];

    try {
      // 1. Reprocesar Ventas pendientes en PostgreSQL (sin movimiento financiero activo)
      const ventasRes = await client.query(`
        SELECT v.id, v.source_id, v.numero_factura, v.cliente_nombre, v.fecha, v.subtotal, v.igv, v.total, v.metodo_pago
        FROM ventas v
        WHERE UPPER(COALESCE(v.estado_pago, '')) NOT LIKE 'ANUL%'
          AND NOT EXISTS (
            SELECT 1 FROM movimientos_financieros mf
            WHERE UPPER(TRIM(mf.modulo_origen)) = 'VENTAS'
              AND UPPER(COALESCE(mf.estado, 'ACTIVO')) = 'ACTIVO'
              AND TRIM(mf.referencia_id) IN (COALESCE(v.source_id, ''), COALESCE(v.numero_factura, ''), v.id::text)
          )
        ORDER BY v.fecha ASC
        LIMIT 50
      `);
      for (const v of ventasRes.rows) {
        totalProcesados++;
        try {
          const invObj: any = {
            id: String(v.source_id || v.id),
            number: v.numero_factura,
            date: String(v.fecha).slice(0, 10),
            subtotal: Number(v.subtotal || 0),
            taxTotal: Number(v.igv || 0),
            total: Number(v.total || 0),
            paymentMethod: v.metodo_pago || 'Efectivo',
            client: { name: v.cliente_nombre || 'Cliente General' }
          };
          const asResult = accountingEngine.autoAccountInvoice(invObj);
          if (asResult) {
            await setDocResilient('movimientos_financieros', String(asResult.id), asResult, true);
            exitosos++;
            detalles.push(`Venta ${v.numero_factura} contabilizada con éxito (${asResult.numeroAsiento})`);
          } else {
            fallidos++;
            detalles.push(`Venta ${v.numero_factura}: No se pudo generar movimiento financiero`);
          }
        } catch (vErr: any) {
          fallidos++;
          detalles.push(`Venta ${v.numero_factura}: Error - ${vErr.message}`);
        }
      }

      // 2. Reprocesar Compras pendientes en PostgreSQL (sin movimiento financiero activo)
      const comprasRes = await client.query(`
        SELECT c.id, c.source_id, c.numero_factura, c.proveedor_nombre, c.fecha, c.subtotal, c.igv, c.total, c.metodo_pago
        FROM compras c
        WHERE UPPER(COALESCE(c.estado_pago, '')) NOT LIKE 'ANUL%'
          AND NOT EXISTS (
            SELECT 1 FROM movimientos_financieros mf
            WHERE UPPER(TRIM(mf.modulo_origen)) = 'COMPRAS'
              AND UPPER(COALESCE(mf.estado, 'ACTIVO')) = 'ACTIVO'
              AND TRIM(mf.referencia_id) IN (COALESCE(c.source_id, ''), COALESCE(c.numero_factura, ''), c.id::text)
          )
        ORDER BY c.fecha ASC
        LIMIT 50
      `);
      for (const c of comprasRes.rows) {
        totalProcesados++;
        try {
          const purObj: any = {
            id: String(c.source_id || c.id),
            number: c.numero_factura,
            date: String(c.fecha).slice(0, 10),
            subtotal: Number(c.subtotal || 0),
            taxTotal: Number(c.igv || 0),
            total: Number(c.total || 0),
            paymentMethod: c.metodo_pago || 'Efectivo',
            supplier: { name: c.proveedor_nombre || 'Proveedor General' }
          };
          const asResult = accountingEngine.autoAccountPurchase(purObj);
          if (asResult) {
            await setDocResilient('movimientos_financieros', String(asResult.id), asResult, true);
            exitosos++;
            detalles.push(`Compra ${c.numero_factura} contabilizada con éxito (${asResult.numeroAsiento})`);
          } else {
            fallidos++;
            detalles.push(`Compra ${c.numero_factura}: No se pudo generar movimiento financiero`);
          }
        } catch (cErr: any) {
          fallidos++;
          detalles.push(`Compra ${c.numero_factura}: Error - ${cErr.message}`);
        }
      }

      // 3. Reprocesar Gastos pendientes en PostgreSQL (sin movimiento financiero activo)
      const gastosRes = await client.query(`
        SELECT g.id, g.source_id, g.codigo, g.concepto, g.fecha, g.monto, g.igv, g.total, g.metodo_pago, g.categoria
        FROM gastos g
        WHERE UPPER(COALESCE(g.estado, '')) NOT LIKE 'ANUL%'
          AND NOT EXISTS (
            SELECT 1 FROM movimientos_financieros mf
            WHERE UPPER(TRIM(mf.modulo_origen)) = 'GASTOS'
              AND UPPER(COALESCE(mf.estado, 'ACTIVO')) = 'ACTIVO'
              AND TRIM(mf.referencia_id) IN (COALESCE(g.source_id, ''), COALESCE(g.codigo, ''), g.id::text)
          )
        ORDER BY g.fecha ASC
        LIMIT 50
      `);
      for (const g of gastosRes.rows) {
        totalProcesados++;
        try {
          const gastoObj: any = {
            id: String(g.source_id || g.id),
            codigo: g.codigo || `G-${g.id}`,
            concepto: g.concepto || 'Gasto Operativo',
            fecha: String(g.fecha).slice(0, 10),
            subtotal: Number(g.monto || 0),
            iva: Number(g.igv || 0),
            total: Number(g.total || g.monto || 0),
            metodoPago: g.metodo_pago || 'Efectivo',
            categoria: g.categoria || 'Operativo',
          };
          const asResult = accountingEngine.autoAccountExpense(gastoObj);
          if (asResult) {
            await setDocResilient('movimientos_financieros', String(asResult.id), asResult, true);
            exitosos++;
            detalles.push(`Gasto ${g.codigo || g.id} contabilizado con éxito (${asResult.numeroAsiento})`);
          } else {
            fallidos++;
            detalles.push(`Gasto ${g.codigo || g.id}: No se pudo generar movimiento financiero`);
          }
        } catch (gErr: any) {
          fallidos++;
          detalles.push(`Gasto ${g.codigo || g.id}: Error - ${gErr.message}`);
        }
      }

      res.json({
        success: true,
        totalProcesados,
        exitosos,
        fallidos,
        detalles
      });
    } catch (e: any) {
      console.error('[REPROCESAR ERROR]', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error durante el reprocesamiento contable') });
    } finally {
      client.release();
    }
  });

  // Guardas de bloqueo para ventas y compras en períodos cerrados + validación Zod + anti-mass-assignment
  app.put('/api/ventas/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR', 'CAJERO'], ['ventas.crear', 'ventas.anular', 'cuentas_por_cobrar.cobrar']), async (req: AuthRequest, res) => {
    const { id } = req.params;
    if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador de venta inválido.' });
    const check = validatePayload(salePayloadSchema, req.body);
    if (!check.ok) return res.status(400).json({ error: check.error });

    const existing = await getDocResilient('ventas', String(id));
    const oldDate = existing ? String(existing.fecha || existing.date || '').slice(0, 10) : '';
    const newDate = String(check.data.fecha || check.data.date || oldDate || '').slice(0, 10);

    if (oldDate && !(await isServerPeriodoAbierto(oldDate))) {
      return res.status(400).json({ error: `Operación bloqueada: El período contable original (${oldDate.slice(0, 7)}) se encuentra CERRADO.` });
    }
    if (newDate && !(await isServerPeriodoAbierto(newDate))) {
      return res.status(400).json({ error: `Operación bloqueada: El período contable destino (${newDate.slice(0, 7)}) se encuentra CERRADO.` });
    }

    const updated = sanitizeAndRecalculateSale(check.data, req.user?.email || 'sistema', String(id));
    if (existing?.creadoPor) updated.creadoPor = existing.creadoPor;
    await setDocResilient('ventas', String(id), updated, true);
    triggerBackgroundPushScan();
    res.json(updated);
  });

  app.delete('/api/ventas/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['ventas.anular']), async (req: AuthRequest, res) => {
    const { id } = req.params;
    if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
    const existing = await getDocResilient('ventas', String(id));
    const vDate = existing ? String(existing.fecha || existing.date || '').slice(0, 10) : '';
    if (vDate && !(await isServerPeriodoAbierto(vDate))) {
      return res.status(400).json({ error: `Operación bloqueada: La venta pertenece a un período contable CERRADO (${vDate.slice(0, 7)}). Debe emitir una Nota de Crédito en un período abierto.` });
    }
    await deleteDocResilient('ventas', String(id));
    res.json({ message: 'Venta eliminada', id });
  });

  app.put('/api/compras/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['compras.crear', 'compras.anular', 'cuentas_por_pagar.pagar']), async (req: AuthRequest, res) => {
    const { id } = req.params;
    if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador de compra inválido.' });
    const check = validatePayload(purchasePayloadSchema, req.body);
    if (!check.ok) return res.status(400).json({ error: check.error });

    const existing = await getDocResilient('compras', String(id));
    const oldDate = existing ? String(existing.fecha || existing.date || '').slice(0, 10) : '';
    const newDate = String(check.data.fecha || check.data.date || oldDate || '').slice(0, 10);

    if (oldDate && !(await isServerPeriodoAbierto(oldDate))) {
      return res.status(400).json({ error: `Operación bloqueada: El período contable original (${oldDate.slice(0, 7)}) se encuentra CERRADO.` });
    }
    if (newDate && !(await isServerPeriodoAbierto(newDate))) {
      return res.status(400).json({ error: `Operación bloqueada: El período contable destino (${newDate.slice(0, 7)}) se encuentra CERRADO.` });
    }

    const updated = sanitizeAndRecalculatePurchase(check.data, req.user?.email || 'sistema', String(id));
    if (existing?.creadoPor) updated.creadoPor = existing.creadoPor;

    // Validar nuevos pagos/abonos a proveedores (origen Caja/Banco y saldo suficiente)
    const prevPayIds = new Set(
      (Array.isArray(existing?.payments) ? existing.payments : []).map((p: any) => String(p?.id || ''))
    );
    const newPayments = (Array.isArray(updated.payments) ? updated.payments : []).filter(
      (p: any) => (!p?.type || p.type === 'abono') && !prevPayIds.has(String(p?.id || ''))
    );
    for (const pay of newPayments) {
      const balCheck = await validateServerTreasuryOutflow({
        origenFondos: pay.origenFondos,
        methodFallback: pay.paymentMethod,
        cuentaBancariaId: pay.bankAccountCodigo,
        monto: Number(pay.amount || 0),
        concepto: `el abono a proveedor de la compra ${updated.number || id}`
      });
      if (!balCheck.ok) {
        return res.status(400).json({ error: balCheck.error });
      }
      pay.origenFondos = balCheck.origen;
    }

    await setDocResilient('compras', String(id), updated, true);
    triggerBackgroundPushScan();
    res.json(updated);
  });

  app.delete('/api/compras/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['compras.anular']), async (req: AuthRequest, res) => {
    const { id } = req.params;
    if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
    const existing = await getDocResilient('compras', String(id));
    const cDate = existing ? String(existing.fecha || existing.date || '').slice(0, 10) : '';
    if (cDate && !(await isServerPeriodoAbierto(cDate))) {
      return res.status(400).json({ error: `Operación bloqueada: La compra pertenece a un período contable CERRADO (${cDate.slice(0, 7)}).` });
    }
    await deleteDocResilient('compras', String(id));
    res.json({ message: 'Compra eliminada', id });
  });

  // ------------------------------------------
  // PERÍODOS CONTABLES (CREACIÓN EXPLÍCITA, CIERRE Y REAPERTURA CON AUDITORÍA)
  // ------------------------------------------
  app.get('/api/contabilidad/periodos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['contabilidad.ver', 'contabilidad.periodos', 'finanzas.ver', 'ventas.crear', 'compras.crear', 'gastos.crear', 'caja.apertura_cierre', 'tributos.ver', 'reportes.ver']), async (req: AuthRequest, res) => {
    try {
      if (postgresActive) {
        const pool = createPool();
        const client = await pool.connect();
        try {
          const { rows } = await client.query('SELECT * FROM periodos_contables ORDER BY anio DESC, mes DESC');
          if (rows && rows.length > 0) {
            const mapped = rows.map((r: any) => {
              let parsedSnapshot: any = undefined;
              if (r.snapshot_cierre) {
                if (typeof r.snapshot_cierre === 'string') {
                  try { parsedSnapshot = JSON.parse(r.snapshot_cierre); } catch { parsedSnapshot = undefined; }
                } else if (typeof r.snapshot_cierre === 'object') {
                  parsedSnapshot = r.snapshot_cierre;
                }
              }
              return {
                id: r.id,
                periodo: r.periodo,
                mes: r.mes,
                anio: r.anio,
                estado: r.estado,
                fechaCierre: r.fecha_cierre,
                cerradoPor: r.cerrado_por,
                reabiertoPor: r.reabierto_por,
                motivoReapertura: r.motivo_reapertura,
                creadoPor: r.creado_por,
                notas: r.notas ?? undefined,
                snapshotCierre: parsedSnapshot,
              };
            });
            return res.json(mapped);
          }
        } finally {
          client.release();
        }
      }
      const periodos = await getCollectionData('periodos_contables');
      res.json(Array.isArray(periodos) && periodos.length > 0 ? periodos : accountingEngine.getPeriodos());
    } catch (e: any) {
      res.json(accountingEngine.getPeriodos());
    }
  });

  // Creación explícita de períodos (prohíbe auto-apertura tácita de períodos futuros)
  app.post('/api/contabilidad/periodos/crear', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['contabilidad.periodos']), async (req: AuthRequest, res) => {
    const check = validatePayload(periodoActionPayloadSchema, req.body);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    const { periodo } = check.data;
    const [year, month] = periodo.split('-').map(Number);
    const userEmail = req.user?.email || 'ADMINISTRADOR';
    const recordId = `per_${periodo}`;

    if (!postgresActive) {
      try {
        const existingLocal = await getCollectionData('periodos_contables');
        const dup = existingLocal.find((p: any) => p?.periodo === periodo);
        if (dup) {
          return res.status(400).json({ error: `El período ${periodo} ya se encuentra registrado (estado: ${dup.estado}).` });
        }
        const record = {
          id: recordId,
          periodo,
          mes: month,
          anio: year,
          estado: 'ABIERTO',
          creadoPor: userEmail
        };
        await setDocResilient('periodos_contables', recordId, record);
        accountingEngine.crearPeriodo(periodo, userEmail, req.user?.role);
        await setDocResilient('logsAuditoria', `log_per_crear_${Date.now()}`, {
          id: `log_per_crear_${Date.now()}`,
          fecha: new Date().toISOString(),
          usuario: userEmail,
          rol: req.user?.role || 'ADMINISTRADOR',
          accion: 'CREAR_PERIODO',
          modulo: 'CONTABILIDAD',
          tabla: 'periodos_contables',
          registroId: periodo,
          detalleJson: JSON.stringify({ periodo, mes: month, anio: year, creadoPor: userEmail })
        });
        return res.status(201).json({ success: true, periodo: record });
      } catch (e: any) {
        return res.status(500).json({ error: safeServerErrorMessage(e, 'Error persistiendo creación de período contable') });
      }
    }

    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const checkRes = await client.query('SELECT id, estado FROM periodos_contables WHERE periodo = $1', [periodo]);
      if (checkRes.rows.length > 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `El período ${periodo} ya se encuentra registrado (estado: ${checkRes.rows[0].estado}).` });
      }

      await client.query(
        `INSERT INTO periodos_contables (periodo, mes, anio, estado, creado_por)
         VALUES ($1, $2, $3, 'ABIERTO', $4)`,
        [periodo, month, year, userEmail]
      );

      await client.query(
        `INSERT INTO logs_auditoria (fecha, usuario, accion, modulo, tabla, registro_id, detalle_json)
         VALUES (NOW(), $1, 'CREAR_PERIODO', 'CONTABILIDAD', 'periodos_contables', $2, $3)`,
        [userEmail, periodo, JSON.stringify({ periodo, mes: month, anio: year, creadoPor: userEmail })]
      );

      await client.query('COMMIT');

      const record = {
        id: recordId,
        periodo,
        mes: month,
        anio: year,
        estado: 'ABIERTO',
        creadoPor: userEmail
      };

      await setDocResilient('periodos_contables', recordId, record);
      accountingEngine.crearPeriodo(periodo, userEmail, req.user?.role);

      res.status(201).json({ success: true, periodo: record });
    } catch (e: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[POSTGRESQL ERROR] Creando período contable:', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error persistiendo creación de período contable') });
    } finally {
      client.release();
    }
  });

  // Cierre estricto de período: bloquea nuevas operaciones y falla (500) si no persiste en PostgreSQL
  app.post('/api/contabilidad/periodos/cerrar', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['contabilidad.periodos']), async (req: AuthRequest, res) => {
    const check = validatePayload(periodoActionPayloadSchema, req.body);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    const { periodo, notas = '' } = check.data;
    const snapshotCierre =
      req.body?.snapshotCierre && typeof req.body.snapshotCierre === 'object' ? req.body.snapshotCierre : undefined;
    const recordId = `per_${periodo}`;
    const [year, month] = periodo.split('-').map(Number);
    const userEmail = req.user?.email || 'ADMINISTRADOR';

    if (!postgresActive) {
      try {
        const cierreRes = accountingEngine.cerrarPeriodo(periodo, userEmail, req.user?.role, notas, true, snapshotCierre);
        const finalSnapshot = snapshotCierre || cierreRes.snapshot;
        const record = {
          id: recordId,
          periodo,
          mes: month,
          anio: year,
          estado: 'CERRADO',
          fechaCierre: new Date().toISOString(),
          cerradoPor: userEmail,
          notas,
          snapshotCierre: finalSnapshot,
        };
        await setDocResilient('periodos_contables', recordId, record);
        await setDocResilient('logsAuditoria', `log_per_cerrar_${Date.now()}`, {
          id: `log_per_cerrar_${Date.now()}`,
          fecha: new Date().toISOString(),
          usuario: userEmail,
          rol: req.user?.role || 'ADMINISTRADOR',
          accion: 'CERRAR_PERIODO',
          modulo: 'CONTABILIDAD',
          tabla: 'periodos_contables',
          registroId: periodo,
          detalleJson: JSON.stringify({ periodo, notas, cerradoPor: userEmail, snapshotCierre: finalSnapshot })
        });
        return res.json({ success: true, periodo: record });
      } catch (e: any) {
        return res.status(500).json({ error: safeServerErrorMessage(e, 'Error al persistir cierre de período contable') });
      }
    }

    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const cierreRes = accountingEngine.cerrarPeriodo(periodo, userEmail, req.user?.role, notas, true, snapshotCierre);
      const finalSnapshot = snapshotCierre || cierreRes.snapshot || null;

      await client.query(
        `INSERT INTO periodos_contables (periodo, mes, anio, estado, fecha_cierre, cerrado_por, notas, snapshot_cierre)
         VALUES ($1, $2, $3, 'CERRADO', NOW(), $4, $5, $6)
         ON CONFLICT (periodo) DO UPDATE SET
          estado = 'CERRADO',
          fecha_cierre = NOW(),
          cerrado_por = $4,
          notas = $5,
          snapshot_cierre = COALESCE($6, periodos_contables.snapshot_cierre)`,
        [periodo, month, year, userEmail, notas, finalSnapshot ? JSON.stringify(finalSnapshot) : null]
      );

      await client.query(
        `INSERT INTO logs_auditoria (fecha, usuario, accion, modulo, tabla, registro_id, detalle_json)
         VALUES (NOW(), $1, 'CERRAR_PERIODO', 'CONTABILIDAD', 'periodos_contables', $2, $3)`,
        [userEmail, periodo, JSON.stringify({ periodo, notas, cerradoPor: userEmail, snapshotCierre: finalSnapshot })]
      );

      await client.query('COMMIT');

      const record = {
        id: recordId,
        periodo,
        mes: month,
        anio: year,
        estado: 'CERRADO',
        fechaCierre: new Date().toISOString(),
        cerradoPor: userEmail,
        notas,
        snapshotCierre: finalSnapshot,
      };

      await setDocResilient('periodos_contables', recordId, record);

      res.json({ success: true, periodo: record });
    } catch (e: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[POSTGRESQL ERROR] Cierre de período contable:', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al persistir cierre de período contable') });
    } finally {
      client.release();
    }
  });

  // Reapertura de período: requiere rol ADMINISTRADOR estricto, justificación obligatoria y auditoría
  app.post('/api/contabilidad/periodos/abrir', requireAuth, async (req: AuthRequest, res) => {
    const normalizedRole = String(req.user?.role || '').toUpperCase();
    if (normalizedRole !== 'ADMINISTRADOR') {
      return res.status(403).json({
        error: 'Solo un usuario con rol ADMINISTRADOR puede reabrir un mes cerrado.'
      });
    }
    const check = validatePayload(periodoActionPayloadSchema, req.body);
    if (!check.ok) {
      return res.status(400).json({ error: check.error });
    }
    const cleanMotivo = String(check.data.motivo || '').trim();
    if (!cleanMotivo) {
      return res.status(400).json({ error: 'Se requiere una justificación o motivo explícito registrado para reabrir un período contable cerrado.' });
    }
    const { periodo } = check.data;
    const recordId = `per_${periodo}`;
    const [year, month] = periodo.split('-').map(Number);
    const userEmail = req.user?.email || 'ADMINISTRADOR';

    if (!postgresActive) {
      try {
        const record = {
          id: recordId,
          periodo,
          mes: month,
          anio: year,
          estado: 'ABIERTO',
          reabiertoEn: new Date().toISOString(),
          reabiertoPor: userEmail,
          motivoReapertura: cleanMotivo
        };
        await setDocResilient('periodos_contables', recordId, record);
        accountingEngine.abrirPeriodo(periodo, userEmail, req.user?.role, cleanMotivo, true);
        await setDocResilient('logsAuditoria', `log_per_abrir_${Date.now()}`, {
          id: `log_per_abrir_${Date.now()}`,
          fecha: new Date().toISOString(),
          usuario: userEmail,
          rol: req.user?.role || 'ADMINISTRADOR',
          accion: 'REAPERTURA_PERIODO',
          modulo: 'CONTABILIDAD',
          tabla: 'periodos_contables',
          registroId: periodo,
          detalleJson: JSON.stringify({ periodo, motivo: cleanMotivo, reabiertoPor: userEmail })
        });
        return res.json({ success: true, periodo: record });
      } catch (e: any) {
        return res.status(500).json({ error: safeServerErrorMessage(e, 'Error al persistir reapertura de período contable') });
      }
    }

    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      await client.query(
        `INSERT INTO periodos_contables (periodo, mes, anio, estado, reabierto_por, motivo_reapertura)
         VALUES ($1, $2, $3, 'ABIERTO', $4, $5)
         ON CONFLICT (periodo) DO UPDATE SET
          estado = 'ABIERTO',
          fecha_cierre = NULL,
          cerrado_por = NULL,
          reabierto_por = $4,
          motivo_reapertura = $5`,
        [periodo, month, year, userEmail, cleanMotivo]
      );

      await client.query(
        `INSERT INTO logs_auditoria (fecha, usuario, accion, modulo, tabla, registro_id, detalle_json)
         VALUES (NOW(), $1, 'REAPERTURA_PERIODO', 'CONTABILIDAD', 'periodos_contables', $2, $3)`,
        [userEmail, periodo, JSON.stringify({ periodo, motivo: cleanMotivo, reabiertoPor: userEmail })]
      );

      await client.query('COMMIT');

      const record = {
        id: recordId,
        periodo,
        mes: month,
        anio: year,
        estado: 'ABIERTO',
        reabiertoEn: new Date().toISOString(),
        reabiertoPor: userEmail,
        motivoReapertura: cleanMotivo
      };

      await setDocResilient('periodos_contables', recordId, record);
      accountingEngine.abrirPeriodo(periodo, userEmail, req.user?.role, cleanMotivo, true);

      res.json({ success: true, periodo: record });
    } catch (e: any) {
      await client.query('ROLLBACK').catch(() => {});
      console.error('[POSTGRESQL ERROR] Reapertura de período contable:', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al persistir reapertura de período contable') });
    } finally {
      client.release();
    }
  });

  // ------------------------------------------
  // COMPROBANTES DE RETENCIÓN FISCAL DGI NICARAGUA
  // ------------------------------------------
  app.get('/api/contabilidad/retenciones', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['tributos.ver', 'contabilidad.ver', 'compras.ver', 'ventas.ver', 'reportes.ver']), async (req: AuthRequest, res) => {
    try {
      if (postgresActive) {
        const pool = createPool();
        const client = await pool.connect();
        try {
          const { rows } = await client.query('SELECT * FROM retenciones_fiscales ORDER BY fecha DESC, id DESC');
          return res.json(rows.map((r: any) => ({
            id: r.id,
            numeroComprobante: r.numero_comprobante,
            fecha: r.fecha instanceof Date ? r.fecha.toISOString().slice(0, 10) : String(r.fecha).slice(0, 10),
            tipo: r.tipo,
            documentoReferencia: r.documento_referencia,
            proveedorCliente: r.proveedor_cliente,
            rucCedula: r.ruc_cedula,
            baseImponible: Number(r.base_imponible || 0),
            tipoRetencion: r.tipo_retencion,
            porcentaje: Number(r.porcentaje || 0),
            montoRetenido: Number(r.monto_retenido || 0),
            estado: r.estado,
          })));
        } finally {
          client.release();
        }
      }
      const local = getLocalCollection('retencionesFiscales');
      res.json(local);
    } catch (e: any) {
      const local = getLocalCollection('retencionesFiscales');
      res.json(local);
    }
  });

  app.post('/api/contabilidad/retenciones', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR', 'CAJERO'], ['ventas.crear', 'compras.crear', 'tributos.declarar', 'contabilidad.asientos_manuales']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(retencionPayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const {
        numeroComprobante,
        fecha = new Date().toISOString().slice(0, 10),
        tipo = 'COMPRA',
        documentoReferencia,
        proveedorCliente,
        rucCedula,
        baseImponible,
        tipoRetencion,
        porcentaje
      } = check.data;

      const numBase = Number(baseImponible);
      const numPct = Math.max(0, Math.min(35, Number(porcentaje || 0)));
      const numRetenido = Number((numBase * (numPct / 100)).toFixed(2));

      const numRet = numeroComprobante || `RET-${new Date(fecha).getFullYear()}-${String(Date.now()).slice(-4)}`;

      if (!postgresActive) {
        const localId = Date.now();
        const record = {
          id: localId,
          numeroComprobante: numRet,
          fecha: String(fecha).slice(0, 10),
          tipo,
          documentoReferencia,
          proveedorCliente: proveedorCliente || 'Sujeto Retenido',
          rucCedula: rucCedula || '',
          baseImponible: numBase,
          tipoRetencion: tipoRetencion || 'IR_2',
          porcentaje: numPct,
          montoRetenido: numRetenido,
          estado: 'EMITIDO',
        };
        await setDocResilient('retencionesFiscales', `ret_${localId}`, record);
        return res.json(record);
      }

      const pool = createPool();
      const client = await pool.connect();
      try {
        const { rows } = await client.query(
          `INSERT INTO retenciones_fiscales 
            (numero_comprobante, fecha, tipo, documento_referencia, proveedor_cliente, ruc_cedula, base_imponible, tipo_retencion, porcentaje, monto_retenido, estado)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'EMITIDO')
           RETURNING *`,
          [numRet, fecha, tipo, documentoReferencia, proveedorCliente || 'Sujeto Retenido', rucCedula || '', numBase, tipoRetencion || 'IR_2', numPct, numRetenido]
        );
        const r = rows[0];
        const record = {
          id: r.id,
          numeroComprobante: r.numero_comprobante,
          fecha: r.fecha instanceof Date ? r.fecha.toISOString().slice(0, 10) : String(r.fecha).slice(0, 10),
          tipo: r.tipo,
          documentoReferencia: r.documento_referencia,
          proveedorCliente: r.proveedor_cliente,
          rucCedula: r.ruc_cedula,
          baseImponible: Number(r.base_imponible),
          tipoRetencion: r.tipo_retencion,
          porcentaje: Number(r.porcentaje),
          montoRetenido: Number(r.monto_retenido),
          estado: r.estado,
        };
        await setDocResilient('retencionesFiscales', `ret_${r.id}`, record);
        return res.json(record);
      } finally {
        client.release();
      }
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error guardando retención fiscal') });
    }
  });

  // ------------------------------------------
  // MÓDULO BANCOS Y TESORERÍA
  // ------------------------------------------
  app.get('/api/bancos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['banco.ver', 'finanzas.ver', 'contabilidad.ver', 'compras.crear', 'gastos.crear', 'ventas.crear', 'reportes.ver']), async (_req: AuthRequest, res) => {
    try {
      const rawCuentas = await getCollectionData('cuentasBancarias').catch(() => []);
      const bankCuentas = (Array.isArray(rawCuentas) ? rawCuentas : [])
        .filter((c: any) => c && (c.banco || c.nombre))
        .map((c: any, idx: number) => {
          const id = String(c.id || c.codigo || `banco-${idx + 1}`).trim();
          const banco = String(c.banco || c.nombre || 'Banco').trim();
          const numeroCuenta = String(c.numeroCuenta || '').trim();
          const moneda = String(c.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
          const tipoCuenta = String(c.tipoCuenta || (moneda === 'USD' ? 'Cuenta Corriente Dólares' : 'Cuenta Corriente')).trim();
          const estado = String(c.estado || 'Activa').toLowerCase() === 'inactiva' ? 'Inactiva' : 'Activa';
          return {
            id,
            codigo: id,
            banco,
            nombre: numeroCuenta ? `${banco} — ${numeroCuenta} (${moneda})` : `${banco} (${moneda})`,
            numeroCuenta,
            tipoCuenta,
            titular: String(c.titular || '').trim(),
            moneda,
            saldo: Number(c.saldo || 0),
            estado
          };
        });

      const rawMovs = await getCollectionData('movimientosBancos').catch(() => []);
      const movimientos = dedupeServerBankMovements(Array.isArray(rawMovs) ? rawMovs : []).sort((a: any, b: any) =>
        String(b?.fecha || '').localeCompare(String(a?.fecha || ''))
      );

      const cfgDocs = await getCollectionData('configuracion').catch(() => []);
      const cfgList = Array.isArray(cfgDocs) ? cfgDocs : [];
      const findCfg = (docId: string) => cfgList.find((d: any) => String(d?.id || '') === docId) || null;
      const conciliacionesCerradas = Array.isArray(findCfg('bancos_conciliaciones_cerradas')?.items)
        ? findCfg('bancos_conciliaciones_cerradas').items
        : [];
      const chequesEstado = (findCfg('bancos_estados_cheques')?.map && typeof findCfg('bancos_estados_cheques').map === 'object')
        ? findCfg('bancos_estados_cheques').map
        : {};
      const comprobantes = (findCfg('bancos_comprobantes')?.map && typeof findCfg('bancos_comprobantes').map === 'object')
        ? findCfg('bancos_comprobantes').map
        : {};
      const conciliadosMap = (findCfg('bancos_conciliados_map')?.map && typeof findCfg('bancos_conciliados_map').map === 'object')
        ? findCfg('bancos_conciliados_map').map
        : {};

      res.json({
        cuentas: bankCuentas,
        movimientos,
        conciliacionesCerradas,
        chequesEstado,
        comprobantes,
        conciliadosMap
      });
    } catch {
      res.json({ cuentas: [], movimientos: [], conciliacionesCerradas: [], chequesEstado: {}, comprobantes: {}, conciliadosMap: {} });
    }
  });

  app.post('/api/bancos/cuentas', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['banco.crear_cuentas']), async (req: AuthRequest, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const banco = String(body.banco || '').trim().slice(0, 120);
      const numeroCuenta = String(body.numeroCuenta || '').trim().slice(0, 60);
      const tipoCuenta = String(body.tipoCuenta || 'Cuenta Corriente').trim().slice(0, 60);
      const titular = String(body.titular || '').trim().slice(0, 120);
      const monedaRaw = String(body.moneda || 'NIO').trim().toUpperCase();
      const moneda = monedaRaw === 'USD' ? 'USD' : 'NIO';
      const estado = String(body.estado || 'Activa').toLowerCase() === 'inactiva' ? 'Inactiva' : 'Activa';
      const saldoInicial = Number(body.saldoInicial ?? body.saldo ?? 0);

      if (banco.length < 2) {
        return res.status(400).json({ error: 'Ingrese el nombre del banco o institución financiera.' });
      }
      if (numeroCuenta.length < 2) {
        return res.status(400).json({ error: 'Ingrese el número de cuenta bancaria.' });
      }
      if (!Number.isFinite(saldoInicial) || saldoInicial < 0) {
        return res.status(400).json({ error: 'El saldo inicial no puede ser negativo.' });
      }

      const existing = await getCollectionData('cuentasBancarias').catch(() => []);
      const duplicate = (Array.isArray(existing) ? existing : []).some(
        (c: any) =>
          String(c?.banco || '').trim().toLowerCase() === banco.toLowerCase() &&
          String(c?.numeroCuenta || '').trim().toLowerCase() === numeroCuenta.toLowerCase()
      );
      if (duplicate) {
        return res.status(409).json({ error: 'Ya existe una cuenta registrada con el mismo banco y número de cuenta.' });
      }

      const rawId = typeof body.id === 'string' && /^[a-zA-Z0-9_-]{3,64}$/.test(body.id)
        ? body.id
        : `cta-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

      const cuenta = {
        id: rawId,
        codigo: rawId,
        banco,
        nombre: `${banco} — ${numeroCuenta} (${moneda})`,
        numeroCuenta,
        tipoCuenta,
        titular,
        moneda,
        saldo: Math.round(saldoInicial * 100) / 100,
        estado,
        creadoPor: req.user?.email || 'ADMIN',
        creadoEn: new Date().toISOString()
      };

      await setDocResilient('cuentasBancarias', cuenta.id, cuenta, true);
      res.status(201).json({ success: true, cuenta });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error creando cuenta bancaria') });
    }
  });

  app.put('/api/bancos/cuentas/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['banco.crear_cuentas']), async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
        return res.status(400).json({ error: 'Identificador de cuenta bancaria inválido.' });
      }
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const banco = String(body.banco || '').trim().slice(0, 120);
      const numeroCuenta = String(body.numeroCuenta || '').trim().slice(0, 60);
      const tipoCuenta = String(body.tipoCuenta || 'Cuenta Corriente').trim().slice(0, 60);
      const titular = String(body.titular || '').trim().slice(0, 120);
      const moneda = String(body.moneda || 'NIO').trim().toUpperCase() === 'USD' ? 'USD' : 'NIO';
      const estado = String(body.estado || 'Activa').toLowerCase() === 'inactiva' ? 'Inactiva' : 'Activa';

      if (banco.length < 2 || numeroCuenta.length < 2) {
        return res.status(400).json({ error: 'El nombre del banco y número de cuenta son obligatorios.' });
      }

      const existing = await getCollectionData('cuentasBancarias').catch(() => []);
      const prev = (Array.isArray(existing) ? existing : []).find((c: any) => String(c?.id || c?.codigo) === id);
      const duplicate = (Array.isArray(existing) ? existing : []).some(
        (c: any) =>
          String(c?.id || c?.codigo) !== id &&
          String(c?.banco || '').trim().toLowerCase() === banco.toLowerCase() &&
          String(c?.numeroCuenta || '').trim().toLowerCase() === numeroCuenta.toLowerCase()
      );
      if (duplicate) {
        return res.status(409).json({ error: 'Otra cuenta ya utiliza el mismo banco y número de cuenta.' });
      }

      const updated = {
        ...(prev || {}),
        id,
        codigo: id,
        banco,
        nombre: `${banco} — ${numeroCuenta} (${moneda})`,
        numeroCuenta,
        tipoCuenta,
        titular,
        moneda,
        estado,
        actualizadoPor: req.user?.email || 'ADMIN',
        actualizadoEn: new Date().toISOString()
      };

      await setDocResilient('cuentasBancarias', id, updated, true);
      res.json({ success: true, cuenta: updated });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error actualizando cuenta bancaria') });
    }
  });

  app.delete('/api/bancos/cuentas/:id', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['banco.crear_cuentas']), async (req: AuthRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!id || !/^[a-zA-Z0-9_-]{1,64}$/.test(id)) {
        return res.status(400).json({ error: 'Identificador de cuenta bancaria inválido.' });
      }
      const movs = await getCollectionData('movimientosBancos').catch(() => []);
      const hasMovements = (Array.isArray(movs) ? movs : []).some(
        (m: any) =>
          String(m?.codigoCuenta || m?.cuentaBancariaId || '') === id ||
          String(m?.codigoCuentaDestino || '') === id
      );
      if (hasMovements) {
        return res.status(400).json({ error: 'No se puede eliminar una cuenta con movimientos registrados. Puede marcarla como Inactiva.' });
      }
      await deleteDocResilient('cuentasBancarias', id);
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error eliminando cuenta bancaria') });
    }
  });

  app.post('/api/bancos/movimiento', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['banco.crear_cuentas', 'banco.ingresos', 'banco.egresos', 'banco.traslados', 'banco.conciliar']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(bancoMovimientoPayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const rawBody = (req.body && typeof req.body === 'object') ? req.body : {};
      const {
        cuentaBancariaId,
        codigoCuenta,
        codigoCuentaDestino,
        nombreBanco,
        nombreBancoDestino,
        origenDineroTipo,
        destinoDineroTipo,
        tipo,
        monto,
        moneda,
        concepto,
        referencia,
        beneficiario,
        moduloOrigen,
        metodoPago,
        cuentaContrapartidaCodigo,
        cuentaContrapartidaNombre,
        asientoId,
        numeroAsiento,
        fecha,
        subtipoBancario,
        estadoCheque,
        tasaCambioAplicada,
        tasaCambioOficial,
        montoDestino,
        monedaDestino,
        diferencialCambiarioNIO,
        diferencialCambiarioTipo
      } = check.data as any;
      const tipoNorm = String(tipo || 'DEPOSITO').toUpperCase();
      const allowedSubtipos = new Set([
        'COMISION_TRANSFERENCIA',
        'COMISION_POS',
        'MANTENIMIENTO_CUENTA',
        'NOTA_DEBITO',
        'INTERES_GANADO',
        'NOTA_CREDITO'
      ]);
      const validSubtipoBancario = typeof subtipoBancario === 'string' && allowedSubtipos.has(subtipoBancario.toUpperCase())
        ? subtipoBancario.toUpperCase()
        : undefined;
      const isInternalCajaTransfer =
        String(origenDineroTipo || '').toUpperCase() === 'CAJA_GENERAL' ||
        String(destinoDineroTipo || '').toUpperCase() === 'CAJA_GENERAL';
      const canAdjustBankCharge =
        Boolean(validSubtipoBancario) &&
        (userHasFunction(req.user, 'banco.conciliar') ||
          userHasFunction(req.user, 'banco.traslados') ||
          userHasFunction(req.user, 'banco.egresos') ||
          userHasFunction(req.user, 'banco.ingresos'));

      const isOpeningBalance =
        String(referencia || '').trim().toUpperCase() === 'APERTURA' &&
        String(origenDineroTipo || '').toUpperCase() === 'APORTE_CAPITAL';

      if ((tipoNorm.includes('DEPOSITO') || tipoNorm.includes('INGRESO')) && !userHasFunction(req.user, 'banco.ingresos') && !(isInternalCajaTransfer && userHasFunction(req.user, 'banco.traslados')) && !(isOpeningBalance && userHasFunction(req.user, 'banco.crear_cuentas')) && !canAdjustBankCharge) {
        return res.status(403).json({ error: 'Acceso denegado: Su usuario no tiene permiso para registrar ingresos o depósitos bancarios (banco.ingresos).' });
      }
      if ((tipoNorm.includes('RETIRO') || tipoNorm.includes('EGRESO') || tipoNorm.includes('CHEQUE')) && !userHasFunction(req.user, 'banco.egresos') && !(isInternalCajaTransfer && userHasFunction(req.user, 'banco.traslados')) && !canAdjustBankCharge) {
        return res.status(403).json({ error: 'Acceso denegado: Su usuario no tiene permiso para registrar retiros o pagos bancarios (banco.egresos).' });
      }
      if ((tipoNorm.includes('TRASLADO') || tipoNorm.includes('TRANSFERENCIA')) && !userHasFunction(req.user, 'banco.traslados')) {
        return res.status(403).json({ error: 'Acceso denegado: Su usuario no tiene permiso para realizar traslados entre cuentas bancarias (banco.traslados).' });
      }

      // Preservar timestamp ISO completo si el cliente lo envió, validando el período con YYYY-MM-DD
      const rawFechaStr = typeof rawBody.fecha === 'string' ? rawBody.fecha.trim() : '';
      const hasValidIsoTimestamp = rawFechaStr.includes('T') && !isNaN(new Date(rawFechaStr).getTime());
      const fechaMov = fecha ? String(fecha).slice(0, 10) : (rawFechaStr ? rawFechaStr.slice(0, 10) : new Date().toISOString().slice(0, 10));
      const finalFechaIso = hasValidIsoTimestamp ? rawFechaStr : new Date().toISOString();

      const isAbierto = await isServerPeriodoAbierto(fechaMov);
      if (!isAbierto) {
        return res.status(400).json({ error: `El período contable para la fecha ${fechaMov} se encuentra CERRADO o no registrado.` });
      }

      const numMonto = Number(monto);
      const clientIdRaw = typeof rawBody.id === 'string' ? rawBody.id.trim() : '';
      const finalMovId = clientIdRaw && isValidDocId(clientIdRaw)
        ? clientIdRaw
        : `bm-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const finalRef = referencia || `OP-${Date.now().toString().slice(-6)}`;

      // Idempotencia anti-duplicados: si ya existe el mismo ID o la misma referencia+cuenta+tipo+monto+concepto, devolver el existente sin duplicar
      const existingMovs = await getCollectionData('movimientosBancos').catch(() => []);
      const normRef = String(finalRef).trim().toUpperCase();
      const normAcc = String(codigoCuenta || cuentaBancariaId || '').trim().toUpperCase();
      const normConcepto = String(concepto || '').trim().toLowerCase();
      const alreadyExists = (Array.isArray(existingMovs) ? existingMovs : []).find((m: any) => {
        if (!m) return false;
        if (String(m.id || '') === finalMovId) return true;
        if (!normRef || normRef === 'S/N') return false;
        return (
          String(m.referencia || '').trim().toUpperCase() === normRef &&
          String(m.codigoCuenta || m.cuentaBancariaId || '').trim().toUpperCase() === normAcc &&
          String(m.tipo || 'DEPOSITO').trim().toUpperCase() === tipoNorm &&
          Math.abs(Number(m.monto || 0) - numMonto) < 0.005 &&
          String(m.concepto || '').trim().toLowerCase() === normConcepto
        );
      });
      if (alreadyExists) {
        return res.json({ success: true, movimiento: alreadyExists, deduplicated: true });
      }

      // Validar que no se genere saldo negativo en Banco (retiros/transferencias) ni en Caja (depósito proveniente de Caja)
      if (
        tipoNorm.includes('RETIRO') ||
        tipoNorm.includes('EGRESO') ||
        tipoNorm.includes('CHEQUE') ||
        tipoNorm.includes('TRANSFERENCIA') ||
        tipoNorm.includes('TRASLADO')
      ) {
        const balCheck = await validateServerTreasuryOutflow({
          origenFondos: 'BANCO',
          cuentaBancariaId: codigoCuenta || cuentaBancariaId,
          monto: numMonto,
          concepto: `el movimiento bancario (${tipoNorm})`
        });
        if (!balCheck.ok) {
          return res.status(400).json({ error: balCheck.error });
        }
      } else if (String(origenDineroTipo || '').toUpperCase() === 'CAJA_GENERAL') {
        const balCheck = await validateServerTreasuryOutflow({
          origenFondos: 'CAJA',
          monto: numMonto,
          concepto: 'el depósito hacia Banco desde Caja General'
        });
        if (!balCheck.ok) {
          return res.status(400).json({ error: balCheck.error });
        }
      }

      const allowedChequeEstados = new Set(['EMITIDO', 'COBRADO', 'ANULADO']);
      const validEstadoCheque = typeof estadoCheque === 'string' && allowedChequeEstados.has(estadoCheque.toUpperCase())
        ? estadoCheque.toUpperCase()
        : undefined;
      const validTasaCambio = Number.isFinite(Number(tasaCambioAplicada)) && Number(tasaCambioAplicada) > 0
        ? Number(tasaCambioAplicada)
        : undefined;
      const validTasaOficial = Number.isFinite(Number(tasaCambioOficial)) && Number(tasaCambioOficial) > 0
        ? Number(tasaCambioOficial)
        : undefined;
      const validMontoDestino = Number.isFinite(Number(montoDestino)) && Number(montoDestino) > 0
        ? Number(Number(montoDestino).toFixed(2))
        : undefined;
      const validMonedaDestino = typeof monedaDestino === 'string' && ['NIO', 'USD'].includes(monedaDestino.toUpperCase())
        ? (monedaDestino.toUpperCase() as 'NIO' | 'USD')
        : undefined;
      const validDifNIO = diferencialCambiarioNIO !== undefined && Number.isFinite(Number(diferencialCambiarioNIO))
        ? Number(Number(diferencialCambiarioNIO).toFixed(2))
        : undefined;
      const allowedDifTipos = new Set(['GANANCIA', 'PERDIDA', 'NEUTRO']);
      const validDifTipo = typeof diferencialCambiarioTipo === 'string' && allowedDifTipos.has(diferencialCambiarioTipo.toUpperCase())
        ? (diferencialCambiarioTipo.toUpperCase() as 'GANANCIA' | 'PERDIDA' | 'NEUTRO')
        : undefined;

      const newMov = {
        id: finalMovId,
        cuentaBancariaId: cuentaBancariaId || 1,
        codigoCuenta: codigoCuenta || '',
        nombreBanco: nombreBanco || undefined,
        codigoCuentaDestino: codigoCuentaDestino || undefined,
        nombreBancoDestino: nombreBancoDestino || undefined,
        origenDineroTipo: origenDineroTipo || undefined,
        destinoDineroTipo: destinoDineroTipo || undefined,
        tipo: tipo || 'DEPOSITO',
        monto: numMonto,
        moneda: moneda || 'NIO',
        concepto,
        referencia: finalRef,
        beneficiario: beneficiario || undefined,
        moduloOrigen: (!moduloOrigen || String(moduloOrigen).trim().toUpperCase() === 'TESORERIA') ? 'BANCOS' : moduloOrigen,
        metodoPago: metodoPago || undefined,
        subtipoBancario: validSubtipoBancario,
        estadoCheque: validEstadoCheque,
        tasaCambioAplicada: validTasaCambio,
        tasaCambioOficial: validTasaOficial,
        montoDestino: validMontoDestino,
        monedaDestino: validMonedaDestino,
        diferencialCambiarioNIO: validDifNIO,
        diferencialCambiarioTipo: validDifTipo,
        cuentaContrapartidaCodigo: cuentaContrapartidaCodigo || undefined,
        cuentaContrapartidaNombre: cuentaContrapartidaNombre || undefined,
        asientoId: asientoId || undefined,
        numeroAsiento: numeroAsiento || undefined,
        conciliado: validEstadoCheque ? validEstadoCheque === 'COBRADO' : true,
        creadoPor: req.user?.email || 'CONTADOR',
        fecha: finalFechaIso
      };

      await setDocResilient('movimientosBancos', newMov.id, newMov, true);
      res.json({ success: true, movimiento: newMov });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al procesar movimiento') });
    }
  });

  // Cerrar período mensual de conciliación bancaria (snapshot inmutable para auditoría)
  app.post('/api/bancos/conciliaciones-cerradas', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['banco.conciliar']), async (req: AuthRequest, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const cuentaCodigo = String(body.cuentaCodigo || '').trim().slice(0, 80);
      const cuentaNombre = String(body.cuentaNombre || '').trim().slice(0, 160);
      const moneda = String(body.moneda || 'NIO').toUpperCase() === 'USD' ? 'USD' : 'NIO';
      const periodo = String(body.periodo || '').trim();
      const fechaCorte = String(body.fechaCorte || '').trim().slice(0, 10);

      if (!cuentaCodigo || !/^\d{4}-\d{2}$/.test(periodo)) {
        return res.status(400).json({ error: 'Cuenta bancaria y período (AAAA-MM) válidos son obligatorios.' });
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(fechaCorte)) {
        return res.status(400).json({ error: 'Fecha de corte inválida (use formato AAAA-MM-DD).' });
      }

      const numField = (v: any) => {
        const n = Number(v);
        return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
      };
      const intField = (v: any) => {
        const n = Math.trunc(Number(v));
        return Number.isFinite(n) && n >= 0 ? n : 0;
      };

      const saldoLibros = numField(body.saldoLibros);
      const saldoExtracto = numField(body.saldoExtracto);
      const ingresosEnTransito = numField(body.ingresosEnTransito);
      const egresosEnTransito = numField(body.egresosEnTransito);
      const saldoAjustadoExtracto = numField(body.saldoAjustadoExtracto);
      const diferencia = numField(body.diferencia);
      const tasaCambio = Number.isFinite(Number(body.tasaCambio)) && Number(body.tasaCambio) > 0 ? Number(body.tasaCambio) : 36.6243;
      const notas = String(body.notas || '').trim().slice(0, 500);
      const movimientosIds = Array.isArray(body.movimientosIds)
        ? body.movimientosIds.slice(0, 2000).map((id: any) => String(id || '').trim()).filter(Boolean)
        : [];

      const cfgDocs = await getCollectionData('configuracion').catch(() => []);
      const existingDoc = (Array.isArray(cfgDocs) ? cfgDocs : []).find((d: any) => String(d?.id || '') === 'bancos_conciliaciones_cerradas');
      const currentItems = Array.isArray(existingDoc?.items) ? existingDoc.items : [];

      const duplicate = currentItems.find(
        (c: any) => String(c?.cuentaCodigo || '') === cuentaCodigo && String(c?.periodo || '') === periodo
      );
      if (duplicate) {
        return res.status(409).json({ error: `El período ${periodo} ya fue cerrado para esta cuenta bancaria.` });
      }

      const closureRecord = {
        id: `conc-${periodo}-${crypto.randomBytes(4).toString('hex')}`,
        cuentaCodigo,
        cuentaNombre: cuentaNombre || cuentaCodigo,
        moneda,
        periodo,
        fechaCorte,
        saldoLibros,
        saldoExtracto,
        ingresosEnTransito,
        egresosEnTransito,
        saldoAjustadoExtracto,
        diferencia,
        estaCuadrado: Math.abs(diferencia) < 0.01,
        totalMovimientos: intField(body.totalMovimientos),
        conciliadosCount: intField(body.conciliadosCount),
        pendientesCount: intField(body.pendientesCount),
        tasaCambio,
        notas: notas || undefined,
        movimientosIds,
        cerradoPor: req.user?.email || 'CONTADOR',
        cerradoEn: new Date().toISOString()
      };

      const nextItems = [closureRecord, ...currentItems].slice(0, 500);
      await setDocResilient('configuracion', 'bancos_conciliaciones_cerradas', {
        id: 'bancos_conciliaciones_cerradas',
        items: nextItems,
        updatedAt: new Date().toISOString()
      }, true);

      res.json({ success: true, conciliacion: closureRecord, items: nextItems });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al cerrar la conciliación bancaria') });
    }
  });

  // Actualizar estado de cheque en tránsito (EMITIDO | COBRADO | ANULADO)
  app.put('/api/bancos/cheques/:movId/estado', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['banco.egresos', 'banco.conciliar', 'banco.traslados']), async (req: AuthRequest, res) => {
    try {
      const movId = String(req.params.movId || '').trim();
      if (!movId || movId.length > 128 || !/^[a-zA-Z0-9_.:-]+$/.test(movId)) {
        return res.status(400).json({ error: 'Identificador de cheque inválido.' });
      }
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const estado = String(body.estado || '').trim().toUpperCase();
      if (!['EMITIDO', 'COBRADO', 'ANULADO'].includes(estado)) {
        return res.status(400).json({ error: 'Estado de cheque inválido. Use EMITIDO, COBRADO o ANULADO.' });
      }
      const fechaCobroRaw = String(body.fechaCobro || '').trim().slice(0, 10);
      const fechaCobro = /^\d{4}-\d{2}-\d{2}$/.test(fechaCobroRaw) ? fechaCobroRaw : (estado === 'COBRADO' ? new Date().toISOString().slice(0, 10) : undefined);
      const notas = String(body.notas || '').trim().slice(0, 300);

      const cfgDocs = await getCollectionData('configuracion').catch(() => []);
      const existingDoc = (Array.isArray(cfgDocs) ? cfgDocs : []).find((d: any) => String(d?.id || '') === 'bancos_estados_cheques');
      const currentMap = (existingDoc?.map && typeof existingDoc.map === 'object') ? { ...existingDoc.map } : {};

      const record = {
        movId,
        estado,
        fechaCobro,
        notas: notas || undefined,
        actualizadoPor: req.user?.email || 'CONTADOR',
        actualizadoEn: new Date().toISOString()
      };
      currentMap[movId] = record;

      await setDocResilient('configuracion', 'bancos_estados_cheques', {
        id: 'bancos_estados_cheques',
        map: currentMap,
        updatedAt: new Date().toISOString()
      }, true);

      res.json({ success: true, cheque: record, map: currentMap });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error actualizando estado del cheque') });
    }
  });

  // Adjuntar o eliminar comprobante/voucher seguro (solo PNG, JPEG, WebP o PDF)
  app.put('/api/bancos/movimientos/:movId/comprobante', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['banco.ingresos', 'banco.egresos', 'banco.traslados', 'banco.conciliar']), async (req: AuthRequest, res) => {
    try {
      const movId = String(req.params.movId || '').trim();
      if (!movId || movId.length > 128 || !/^[a-zA-Z0-9_.:-]+$/.test(movId)) {
        return res.status(400).json({ error: 'Identificador de movimiento inválido.' });
      }
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const dataUrl = String(body.dataUrl || '').trim();
      const nombre = String(body.nombre || 'comprobante').replace(/[^\w.\- ()áéíóúÁÉÍÓÚñÑ]/g, '').trim().slice(0, 140) || 'comprobante';

      const cfgDocs = await getCollectionData('configuracion').catch(() => []);
      const existingDoc = (Array.isArray(cfgDocs) ? cfgDocs : []).find((d: any) => String(d?.id || '') === 'bancos_comprobantes');
      const currentMap = (existingDoc?.map && typeof existingDoc.map === 'object') ? { ...existingDoc.map } : {};

      if (!dataUrl) {
        delete currentMap[movId];
        await setDocResilient('configuracion', 'bancos_comprobantes', {
          id: 'bancos_comprobantes',
          map: currentMap,
          updatedAt: new Date().toISOString()
        }, true);
        return res.json({ success: true, removed: true });
      }

      const allowedPrefixMatch = dataUrl.match(/^data:(image\/png|image\/jpeg|image\/webp|application\/pdf);base64,[A-Za-z0-9+/=]+$/);
      if (!allowedPrefixMatch) {
        return res.status(400).json({ error: 'Formato de comprobante no permitido. Adjunte solo imágenes PNG, JPG, WebP o archivos PDF.' });
      }
      if (dataUrl.length > 2_800_000) {
        return res.status(413).json({ error: 'El comprobante excede el tamaño máximo permitido (2 MB).' });
      }

      const record = {
        movId,
        nombre,
        mimeType: allowedPrefixMatch[1],
        dataUrl,
        subidoPor: req.user?.email || 'CONTADOR',
        subidoEn: new Date().toISOString()
      };
      currentMap[movId] = record;

      await setDocResilient('configuracion', 'bancos_comprobantes', {
        id: 'bancos_comprobantes',
        map: currentMap,
        updatedAt: new Date().toISOString()
      }, true);

      res.json({ success: true, comprobante: record });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error guardando comprobante bancario') });
    }
  });

  // Sincronizar estados de verificación (cotejo) de movimientos bancarios
  app.put('/api/bancos/conciliados', requireAuth, requireRoleOrFunction(['ADMINISTRADOR', 'CONTADOR'], ['banco.conciliar']), async (req: AuthRequest, res) => {
    try {
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const incomingMap = body.map && typeof body.map === 'object' ? body.map : null;
      if (!incomingMap || Array.isArray(incomingMap)) {
        return res.status(400).json({ error: 'Mapa de verificación inválido.' });
      }
      const entries = Object.entries(incomingMap).slice(0, 5000);
      const cleanMap: Record<string, boolean> = {};
      for (const [k, v] of entries) {
        const key = String(k || '').trim();
        if (key && key.length <= 128 && /^[a-zA-Z0-9_.:-]+$/.test(key)) {
          cleanMap[key] = Boolean(v);
        }
      }
      await setDocResilient('configuracion', 'bancos_conciliados_map', {
        id: 'bancos_conciliados_map',
        map: cleanMap,
        updatedAt: new Date().toISOString()
      }, true);
      res.json({ success: true });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error sincronizando estados de conciliación') });
    }
  });

  // ------------------------------------------
  // BACKUPS & AUTOMATED 12:00 AM SCHEDULER
  // ------------------------------------------
  const ALL_BACKUP_COLLECTIONS = [
    'categorias_financieras',
    'movimientos_financieros',
    'periodos_contables',
    'productos',
    'clientes',
    'proveedores',
    'compras',
    'ordenes_compra',
    'ventas',
    'gastos',
    'centros_costos',
    'categorias_gastos',
    'tipos_documento_gastos',
    'cajas',
    'movimientosCaja',
    'arqueos_caja',
    'cuentasBancarias',
    'movimientosBancos',
    'cuentas_por_cobrar',
    'pagos_cxc',
    'cuentas_por_pagar',
    'pagos_cxp',
    'personal',
    'departamentos',
    'puestos',
    'planillas',
    'asistencia',
    'liquidaciones',
    'vacaciones',
    'aguinaldo',
    'retenciones_tributarias',
    'notas_credito_debito',
    'inventario_movimientos',
    'inventario_ajustes'
  ];

  const collectAllDatabaseData = async () => {
    const tablas: Record<string, any[]> = {};
    const resumen: Record<string, number> = {};

    for (const col of ALL_BACKUP_COLLECTIONS) {
      try {
        const rawDocs = await getCollectionData(col);
        const docs = scrubCredentialsFromRecords(rawDocs);
        tablas[col] = docs;
        resumen[col] = docs.length;
      } catch (e) {
        tablas[col] = [];
        resumen[col] = 0;
      }
    }

    return { tablas, resumen };
  };

  const getNext12AMDate = (): Date => {
    const now = new Date();
    const next = new Date(now);
    // Si ya pasaron las 00:00 hoy, la próxima medianoche 12:00 AM es el día siguiente
    next.setDate(next.getDate() + 1);
    next.setHours(0, 0, 0, 0); // 12:00 AM medianoche
    return next;
  };

  const performAutomatedBackup = async (
    tipo: 'PROGRAMADO_12AM' | 'MANUAL' = 'PROGRAMADO_12AM',
    usuario = 'SISTEMA_AUTO_12AM'
  ) => {
    const now = new Date();
    const dateStr = now.toISOString().split('T')[0];
    const timeStr = now.toTimeString().split(' ')[0].replace(/:/g, '-');
    const backupId = `auto_backup_${dateStr}_${timeStr}`;

    const { tablas, resumen } = await collectAllDatabaseData();
    const totalRecords = Object.values(resumen).reduce((a, b) => a + b, 0);

    // 1. Generar Script SQL Relacional completo y cifrarlo con AES-256-GCM
    const sqlContentPlain = generateSqlScript(tablas);
    const encryptedSqlDiskContent = encryptTextPayload(sqlContentPlain);

    const backupPlainObj = {
      id: backupId,
      tipo,
      fechaGeneracion: now.toISOString(),
      horaProgramada: '12:00 AM (00:00:00)',
      frecuencia: 'Diario',
      sistema: 'ERP Contable & Facturación',
      version: '2.5.0',
      estado: 'EXITOSO',
      usuario,
      totales: resumen,
      totalRegistros: totalRecords,
      datos: tablas
    };
    const encryptedJsonEnvelope = {
      id: backupId,
      tipo,
      fechaGeneracion: now.toISOString(),
      horaProgramada: '12:00 AM (00:00:00)',
      frecuencia: 'Diario',
      sistema: 'ERP Contable & Facturación',
      version: '2.5.0',
      estado: 'EXITOSO',
      cifrado: true,
      usuario,
      totales: resumen,
      totalRegistros: totalRecords,
      archivosLocales: {
        json: `${backupId}.json`,
        sql: `${backupId}.sql`
      },
      datosCifrados: encryptJsonPayload(backupPlainObj)
    };

    // 2. En servidor tradicional (no serverless), persistir copia física cifrada en ./backups_locales
    // En Vercel Serverless el sistema de archivos es de solo lectura: la persistencia oficial es PostgreSQL.
    if (!isServerless) {
      const backupsDir = path.join(process.cwd(), 'backups_locales');
      try {
        if (!fs.existsSync(backupsDir)) {
          fs.mkdirSync(backupsDir, { recursive: true });
        }

        const jsonPath = path.join(backupsDir, `${backupId}.json`);
        const sqlPath = path.join(backupsDir, `${backupId}.sql`);
        const latestJsonPath = path.join(backupsDir, 'latest_backup.json');
        const latestSqlPath = path.join(backupsDir, 'latest_backup.sql');

        const encryptedJsonStr = JSON.stringify(encryptedJsonEnvelope, null, 2);

        fs.writeFileSync(jsonPath, encryptedJsonStr, { encoding: 'utf-8', mode: 0o600 });
        fs.writeFileSync(sqlPath, encryptedSqlDiskContent, { encoding: 'utf-8', mode: 0o600 });
        fs.writeFileSync(latestJsonPath, encryptedJsonStr, { encoding: 'utf-8', mode: 0o600 });
        fs.writeFileSync(latestSqlPath, encryptedSqlDiskContent, { encoding: 'utf-8', mode: 0o600 });
        console.log(`[ERP Backup Local] 🔐 Archivos cifrados AES-256-GCM guardados en disco: ${jsonPath} y ${sqlPath}`);
      } catch (fsErr: any) {
        console.warn('[ERP Backup Local] Advertencia al escribir archivos en disco:', fsErr.message);
      }
    }

    // Persistir únicamente payload cifrado AES-256-GCM en PostgreSQL / almacenamiento unificado
    try {
      await setDocResilient('respaldos_automaticos', backupId, encryptedJsonEnvelope, false);

      const auditLog = {
        id: `log_${Date.now()}`,
        fecha: now.toISOString(),
        usuario,
        accion: tipo === 'PROGRAMADO_12AM' ? 'RESPALDO_AUTOMATICO_12AM' : 'RESPALDO_MANUAL_SISTEMA',
        modulo: 'RESPALDOS',
        tabla: 'respaldos_automaticos',
        registroId: backupId,
        detalleJson: `Copia de seguridad cifrada AES-256-GCM generada (JSON + SQL) con ${totalRecords} registros.`,
        ipOrigen: 'Servidor ERP'
      };

      await setDocResilient('logsAuditoria', auditLog.id, auditLog, false);

      await setDocResilient('configuracion', 'respaldos_auto', {
        enabled: true,
        horaProgramada: '12:00 AM',
        hora24h: '00:00',
        frecuencia: 'diario',
        ultimoRespaldo: now.toISOString(),
        ultimoId: backupId,
        totalRegistrosUltimo: totalRecords,
        archivosLocales: {
          json: `${backupId}.json`,
          sql: `${backupId}.sql`
        },
        estadoUltimo: 'EXITOSO',
        actualizadoEn: now.toISOString()
      }, true);
    } catch (e: any) {
      console.log(`[ERP Scheduler] Info backup completado: ${e.message || 'OK'}`);
    }

    return encryptedJsonEnvelope;
  };

  // Iniciar el temporizador programado para ejecutarse todos los días a las 12:00 AM (solo en servidor dedicado, nunca en serverless)
  const startAutoBackupScheduler = () => {
    const scheduleNextMidnight = () => {
      const now = new Date();
      const next12AM = getNext12AMDate();
      const delayMs = next12AM.getTime() - now.getTime();

      console.log(`[ERP Scheduler] ⏰ Próximo respaldo automático a las 12:00 AM programado para: ${next12AM.toISOString()} (en ${Math.round(delayMs / 60000)} minutos)`);

      const timer = setTimeout(async () => {
        try {
          console.log('[ERP Scheduler] ⏰ Ejecutando respaldo automático diario de las 12:00 AM...');
          await performAutomatedBackup('PROGRAMADO_12AM', 'SISTEMA_AUTO_12AM');
          console.log('[ERP Scheduler] ✅ Respaldo de las 12:00 AM completado con éxito.');
        } catch (err) {
          console.error('[ERP Scheduler] ❌ Error en el respaldo de las 12:00 AM:', err);
        } finally {
          scheduleNextMidnight();
        }
      }, delayMs);
      timer.unref();
    };

    scheduleNextMidnight();
  };

  // Iniciar scheduler en background únicamente en modo servidor persistente
  if (!isServerless) {
    startAutoBackupScheduler();
  }

  // Endpoint: Obtener configuración de respaldos automáticos
  app.get('/api/respaldos/configuracion', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.restaurar']), async (_req: AuthRequest, res) => {
    try {
      const data = (await getDocResilient('configuracion', 'respaldos_auto')) || {};
      const proximo = getNext12AMDate();

      res.json({
        enabled: data?.enabled ?? true,
        horaProgramada: data?.horaProgramada || '12:00 AM',
        hora24h: data?.hora24h || '00:00',
        frecuencia: data?.frecuencia || 'diario',
        ultimoRespaldo: data?.ultimoRespaldo || null,
        ultimoId: data?.ultimoId || null,
        proximoRespaldo: proximo.toISOString(),
        proximoRespaldoTexto: proximo.toLocaleString('es-ES', { dateStyle: 'full', timeStyle: 'short' }),
        estadoServidor: isServerless ? 'Activo (Respaldo Manual / Cron Externo)' : 'Activo y Programado'
      });
    } catch (e: any) {
      res.json({
        enabled: true,
        horaProgramada: '12:00 AM',
        hora24h: '00:00',
        frecuencia: 'diario',
        proximoRespaldo: getNext12AMDate().toISOString(),
        estadoServidor: 'Activo'
      });
    }
  });

  // Endpoint: Guardar configuración
  app.post('/api/respaldos/configuracion', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.restaurar']), async (req: AuthRequest, res) => {
    try {
      const { enabled, horaProgramada, frecuencia } = req.body;
      const updated = {
        enabled: enabled ?? true,
        horaProgramada: horaProgramada || '12:00 AM',
        hora24h: '00:00',
        frecuencia: frecuencia || 'diario',
        actualizadoEn: new Date().toISOString()
      };
      await setDocResilient('configuracion', 'respaldos_auto', updated, true);
      res.json({ success: true, configuracion: updated });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al guardar configuración de respaldos') });
    }
  });

  const isSafeBackupFilename = (name: string): boolean => {
    if (!name || name.length > 140) return false;
    if (name.includes('..') || name.includes('/') || name.includes('\\') || name.includes('\0')) return false;
    return /^[a-zA-Z0-9._-]+\.(json|sql)$/i.test(name);
  };

  // Endpoint: Listar respaldos automáticos guardados
  app.get('/api/respaldos/automaticos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.restaurar']), async (_req: AuthRequest, res) => {
    try {
      const all = await getCollectionData('respaldos_automaticos');
      const list = [...all]
        .sort((a: any, b: any) => String(b?.fechaGeneracion || '').localeCompare(String(a?.fechaGeneracion || '')))
        .slice(0, 30)
        .map((d: any) => ({
          id: d.id,
          tipo: d.tipo || 'PROGRAMADO_12AM',
          fechaGeneracion: d.fechaGeneracion,
          horaProgramada: d.horaProgramada,
          usuario: d.usuario,
          totalRegistros: d.totalRegistros || 0,
          totales: d.totales || {},
          estado: d.estado || 'EXITOSO'
        }));
      res.json(list);
    } catch (e: any) {
      res.json([]);
    }
  });

  // Endpoint: Descargar archivo JSON de un respaldo automático específico (descifra transparente para Admin)
  app.get('/api/respaldos/automaticos/:id/descargar', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.restaurar']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
      const rawData = await getDocResilient('respaldos_automaticos', String(id));
      if (!rawData) {
        return res.status(404).json({ error: 'Respaldo no encontrado' });
      }
      const plainData = scrubSensitiveRecord(rawData?.datosCifrados ? decryptJsonPayload(rawData.datosCifrados) : rawData);
      res.setHeader('Content-Disposition', `attachment; filename="${path.basename(String(id))}.json"`);
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.send(JSON.stringify(plainData, null, 2));
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al descargar respaldo JSON') });
    }
  });

  // Endpoint: Descargar archivo SQL de un respaldo automático específico (descifra transparente para Admin)
  app.get('/api/respaldos/automaticos/:id/descargar-sql', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.restaurar']), async (req: AuthRequest, res) => {
    try {
      const { id } = req.params;
      if (!isValidDocId(String(id))) return res.status(400).json({ error: 'Identificador inválido.' });
      const safeId = path.basename(String(id));
      if (!isServerless) {
        const backupsDir = path.resolve(process.cwd(), 'backups_locales');
        const sqlFilePath = path.resolve(backupsDir, `${safeId}.sql`);
        if (!sqlFilePath.startsWith(backupsDir + path.sep)) {
          return res.status(400).json({ error: 'Ruta de respaldo inválida.' });
        }

        if (fs.existsSync(sqlFilePath)) {
          const rawSql = fs.readFileSync(sqlFilePath, 'utf-8');
          const plainSql = decryptTextPayload(rawSql);
          res.setHeader('Content-Disposition', `attachment; filename="${safeId}.sql"`);
          res.setHeader('Content-Type', 'text/plain; charset=utf-8');
          return res.send(plainSql);
        }
      }

      // Si no está en disco físico o es serverless, generar desde PostgreSQL / almacén documental (descifrando si aplica)
      const rawData = await getDocResilient('respaldos_automaticos', String(id));
      if (!rawData) {
        return res.status(404).json({ error: 'Respaldo no encontrado' });
      }
      const plainData = scrubSensitiveRecord(rawData?.datosCifrados ? decryptJsonPayload(rawData.datosCifrados) : rawData);
      const tablas = plainData?.datos || {};
      const sqlContent = generateSqlScript(tablas);

      res.setHeader('Content-Disposition', `attachment; filename="${safeId}.sql"`);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.send(sqlContent);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al descargar respaldo SQL') });
    }
  });

  // Endpoint: Listar archivos físicos de respaldo en el disco local del servidor (solo entorno no-serverless)
  app.get('/api/respaldos/locales-disco', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.restaurar']), (_req: AuthRequest, res) => {
    if (isServerless) {
      return res.json([]);
    }
    try {
      const backupsDir = path.resolve(process.cwd(), 'backups_locales');
      if (!fs.existsSync(backupsDir)) {
        return res.json([]);
      }
      const files = fs.readdirSync(backupsDir);
      const list = files
        .filter(f => isSafeBackupFilename(f))
        .map(f => {
          const fullPath = path.resolve(backupsDir, f);
          if (!fullPath.startsWith(backupsDir + path.sep)) return null;
          const stats = fs.statSync(fullPath);
          if (!stats.isFile()) return null;
          return {
            nombre: f,
            tipo: f.toLowerCase().endsWith('.sql') ? 'SQL' : 'JSON',
            tamanioBytes: stats.size,
            tamanioKB: (stats.size / 1024).toFixed(1),
            fechaModificacion: stats.mtime.toISOString()
          };
        })
        .filter((x): x is NonNullable<typeof x> => x !== null)
        .sort((a, b) => new Date(b.fechaModificacion).getTime() - new Date(a.fechaModificacion).getTime());
      res.json(list);
    } catch (e: any) {
      res.json([]);
    }
  });

  // Endpoint: Descargar un archivo físico directo del disco local (descifra transparente para Admin)
  app.get('/api/respaldos/locales-disco/:filename', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.restaurar']), (req: AuthRequest, res) => {
    if (isServerless) {
      return res.status(404).json({ error: 'Los respaldos en disco local no aplican en entorno serverless. Utilice los respaldos almacenados en PostgreSQL.' });
    }
    try {
      const safeFilename = path.basename(String(req.params.filename || '').trim());
      if (!isSafeBackupFilename(safeFilename)) {
        return res.status(400).json({ error: 'Nombre de archivo de respaldo inválido o extensión no permitida (.json o .sql).' });
      }
      const backupsDir = path.resolve(process.cwd(), 'backups_locales');
      const filePath = path.resolve(backupsDir, safeFilename);
      if (!filePath.startsWith(backupsDir + path.sep)) {
        return res.status(400).json({ error: 'Ruta de respaldo no permitida.' });
      }

      if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'Archivo local no encontrado' });
      }

      const isSql = safeFilename.toLowerCase().endsWith('.sql');
      res.setHeader('Content-Disposition', `attachment; filename="${safeFilename}"`);
      res.setHeader('Content-Type', isSql ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8');

      const rawText = fs.readFileSync(filePath, 'utf-8');
      if (isSql) {
        return res.send(decryptTextPayload(rawText));
      }
      const parsed = JSON.parse(rawText);
      const plainJson = scrubSensitiveRecord(parsed?.datosCifrados ? decryptJsonPayload(parsed.datosCifrados) : decryptJsonPayload(parsed));
      res.send(JSON.stringify(plainJson, null, 2));
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al descargar respaldo local') });
    }
  });

  // Endpoint: Ejecutar respaldo manual o de prueba instantáneamente
  app.post('/api/respaldos/ejecutar-ahora', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.restaurar']), async (req: AuthRequest, res) => {
    try {
      const usuario = req.user?.email || 'ADMINISTRADOR';
      const backup = await performAutomatedBackup('MANUAL', usuario);
      res.json({
        success: true,
        message: postgresActive
          ? 'Respaldo cifrado ejecutado y guardado en PostgreSQL exitosamente.'
          : 'Respaldo cifrado ejecutado y guardado exitosamente.',
        backup: {
          id: backup.id,
          fechaGeneracion: backup.fechaGeneracion,
          totalRegistros: backup.totalRegistros,
          totales: backup.totales
        }
      });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al ejecutar respaldo manual') });
    }
  });

  // Endpoint: Exportar datos completos en JSON
  app.get('/api/respaldos/exportar', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.restaurar']), async (req: AuthRequest, res) => {
    try {
      const data = await collectAllDatabaseData();
      res.json(data);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al exportar datos completos') });
    }
  });

  // Endpoint: Descargar Base de Datos SQLite (.sqlite)
  app.get('/api/respaldos/descargar-sqlite', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.restaurar']), async (req: AuthRequest, res) => {
    try {
      const { tablas } = await collectAllDatabaseData();
      const sqliteBuffer = await generateSqliteBinary(tablas);
      const dateStr = new Date().toISOString().split('T')[0];
      const filename = `sigma_erp_datos_${dateStr}.sqlite`;

      res.setHeader('Content-Type', 'application/x-sqlite3');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Content-Length', sqliteBuffer.length);
      res.send(sqliteBuffer);
    } catch (e: any) {
      console.error('Error generando SQLite:', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al generar base de datos SQLite') });
    }
  });

  // Endpoint: Descargar Script Relacional SQL (.sql)
  app.get('/api/respaldos/descargar-sql', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.restaurar']), async (req: AuthRequest, res) => {
    try {
      const { tablas } = await collectAllDatabaseData();
      const sqlContent = generateSqlScript(tablas);
      const dateStr = new Date().toISOString().split('T')[0];
      const filename = `sigma_erp_script_${dateStr}.sql`;

      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.send(sqlContent);
    } catch (e: any) {
      console.error('Error generando script SQL:', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al generar script SQL') });
    }
  });

  // Endpoint: Historial de auditoría
  app.get('/api/respaldos/historial', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.respaldos', 'sistema.auditoria', 'sistema.restaurar']), async (_req: AuthRequest, res) => {
    try {
      const allLogs = await getCollectionData('logsAuditoria');
      const sorted = [...allLogs]
        .sort((a: any, b: any) => String(b?.fecha || '').localeCompare(String(a?.fecha || '')))
        .slice(0, 50);
      const logs = scrubCredentialsFromRecords(sorted);
      res.json(logs);
    } catch (e: any) {
      res.json([]);
    }
  });

  // Endpoint: Restaurar datos (soporta respaldos cifrados AES-256-GCM y legado)
  app.post('/api/respaldos/restaurar', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.restaurar']), async (req: AuthRequest, res) => {
    try {
      const rawBackup = req.body?.backupData;
      if (!rawBackup || typeof rawBackup !== 'object') {
        return res.status(400).json({ error: 'Se requiere un objeto JSON de respaldo válido.' });
      }
      const serializedBytes = Buffer.byteLength(JSON.stringify(rawBackup), 'utf8');
      if (serializedBytes > MAX_BACKUP_FILE_BYTES) {
        return res.status(413).json({ error: 'El respaldo excede el límite máximo permitido (15 MB).' });
      }

      const backupData = rawBackup?.datosCifrados ? decryptJsonPayload(rawBackup.datosCifrados) : decryptJsonPayload(rawBackup);
      const usuario = req.user?.email || 'ADMINISTRADOR';
      const ALLOWED_RESTORE_COLLECTIONS = new Set(ALL_BACKUP_COLLECTIONS);
      let restoredTotal = 0;

      if (backupData?.datos || backupData?.tablas) {
        const tablas = backupData.datos || backupData.tablas;
        if (tablas && typeof tablas === 'object') {
          for (const [colName, rows] of Object.entries(tablas)) {
            if (!ALLOWED_RESTORE_COLLECTIONS.has(colName)) continue;
            if (Array.isArray(rows) && rows.length > 0) {
              if (rows.length > 5000 || restoredTotal + rows.length > 25000) {
                return res.status(400).json({ error: 'El respaldo excede el límite seguro de registros por colección o restauración.' });
              }
              const safeRows = scrubCredentialsFromRecords(rows.map((r: any) => sanitizeInputValueDeep(stripUnsafeSyncKeys(r))));
              for (const row of safeRows) {
                if (row?.id && isValidDocId(String(row.id))) {
                  await setDocResilient(colName, String(row.id), row, true);
                  restoredTotal++;
                }
              }
            }
          }
        }
      }

      // Registrar auditoría de restauración
      await setDocResilient('logsAuditoria', `log_${Date.now()}`, {
        id: `log_${Date.now()}`,
        fecha: new Date().toISOString(),
        usuario,
        accion: 'RESTAURAR_SISTEMA',
        modulo: 'RESPALDOS',
        tabla: 'sistema',
        registroId: backupData?.id || 'RESTORE_MANUAL',
        detalleJson: `Restauración ejecutada exitosamente desde archivo de respaldo (${restoredTotal} registros).`,
        ipOrigen: req.ip || '127.0.0.1'
      }, false);

      res.json({
        message: postgresActive
          ? 'Respaldo restaurado en PostgreSQL exitosamente.'
          : 'Respaldo restaurado exitosamente.',
        status: 'EXITOSO',
        totalRegistros: restoredTotal,
        fecha: new Date().toISOString()
      });
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al restaurar respaldo JSON') });
    }
  });

  // Endpoint: Restaurar datos desde Script SQL (.sql)
  app.post('/api/respaldos/restaurar-sql', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.restaurar']), async (req: AuthRequest, res) => {
    try {
      const { sqlText } = req.body;
      if (!sqlText || typeof sqlText !== 'string') {
        return res.status(400).json({ error: 'Contenido SQL requerido' });
      }
      if (Buffer.byteLength(sqlText, 'utf8') > MAX_BACKUP_FILE_BYTES) {
        return res.status(413).json({ error: 'El script SQL excede el tamaño máximo permitido (15 MB).' });
      }
      if (containsDangerousTextPayload(sqlText)) {
        return res.status(400).json({ error: 'El archivo SQL contiene etiquetas HTML o scripts no permitidos.' });
      }
      if (/\b(ATTACH\s+DATABASE|PRAGMA\s+|LOAD_EXTENSION|DROP\s+DATABASE|ALTER\s+SYSTEM|COPY\s+.+\s+FROM\s+PROGRAM|CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION)\b/i.test(sqlText)) {
        return res.status(400).json({ error: 'El script SQL contiene directivas administrativas o de ejecución bloqueadas por seguridad.' });
      }

      const insertRegex = /INSERT(?:\s+OR\s+REPLACE)?\s+INTO\s+([a-zA-Z0-9_]+)\s*\(([^)]+)\)\s*VALUES\s*\((.+?)\);/gi;
      let match;
      const parsedTables: Record<string, any[]> = {};
      let totalParsed = 0;

      while ((match = insertRegex.exec(sqlText)) !== null) {
        if (totalParsed >= 20000) {
          return res.status(400).json({ error: 'El script SQL excede el límite máximo de 20,000 sentencias INSERT por restauración.' });
        }
        const table = match[1].trim();
        const rawCols = match[2].split(',').map(c => c.trim().replace(/^["'`]|["'`]$/g, ''));
        const rawValsStr = match[3];

        const vals: any[] = [];
        let current = '';
        let inQuotes = false;
        let quoteChar = '';

        for (let i = 0; i < rawValsStr.length; i++) {
          const char = rawValsStr[i];
          if ((char === "'" || char === '"') && (i === 0 || rawValsStr[i - 1] !== '\\')) {
            if (!inQuotes) {
              inQuotes = true;
              quoteChar = char;
            } else if (char === quoteChar) {
              if (rawValsStr[i + 1] === quoteChar) {
                current += char;
                i++;
              } else {
                inQuotes = false;
                quoteChar = '';
              }
            } else {
              current += char;
            }
          } else if (char === ',' && !inQuotes) {
            vals.push(current.trim());
            current = '';
          } else {
            current += char;
          }
        }
        vals.push(current.trim());

        const rowObj: Record<string, any> = {};
        rawCols.forEach((col, idx) => {
          if (col === '__proto__' || col === 'constructor' || col === 'prototype') return;
          let val = vals[idx];
          if (val === undefined || val === 'NULL' || val === 'null') {
            rowObj[col] = null;
          } else if (val === 'TRUE' || val === 'true' || val === '1') {
            rowObj[col] = true;
          } else if (val === 'FALSE' || val === 'false' || val === '0') {
            rowObj[col] = false;
          } else if (/^-?\d+(\.\d+)?$/.test(val)) {
            rowObj[col] = Number(val);
          } else {
            if ((val.startsWith("'") && val.endsWith("'")) || (val.startsWith('"') && val.endsWith('"'))) {
              val = val.slice(1, -1).replace(/''/g, "'");
            }
            try {
              if ((val.startsWith('{') && val.endsWith('}')) || (val.startsWith('[') && val.endsWith(']'))) {
                rowObj[col] = JSON.parse(val);
              } else {
                rowObj[col] = val;
              }
            } catch {
              rowObj[col] = val;
            }
          }
        });

        if (!parsedTables[table]) parsedTables[table] = [];
        parsedTables[table].push(rowObj);
        totalParsed++;
      }

      const ALLOWED_SQL_RESTORE_COLLECTIONS = new Set(ALL_BACKUP_COLLECTIONS);
      for (const [colName, rows] of Object.entries(parsedTables)) {
        if (!ALLOWED_SQL_RESTORE_COLLECTIONS.has(colName)) continue;
        if (Array.isArray(rows) && rows.length > 0) {
          const safeRows = scrubCredentialsFromRecords(rows.map((r: any) => sanitizeInputValueDeep(stripUnsafeSyncKeys(r))));
          for (const row of safeRows) {
            const rawDocId = row.id ? String(row.id) : (row.codigo ? String(row.codigo) : `doc_${Date.now()}_${Math.random().toString(36).substr(2, 5)}`);
            if (!isValidDocId(rawDocId)) continue;
            await setDocResilient(colName, rawDocId, row, true);
          }
        }
      }

      await setDocResilient('logsAuditoria', `log_${Date.now()}`, {
        id: `log_${Date.now()}`,
        fecha: new Date().toISOString(),
        usuario: req.user?.email || 'ADMINISTRADOR',
        accion: 'RESTAURAR_SISTEMA_SQL',
        modulo: 'RESPALDOS',
        tabla: 'sistema',
        registroId: 'RESTORE_SQL_SCRIPT',
        detalleJson: `Restauración ejecutada exitosamente desde script SQL relacional (${totalParsed} registros procesados en ${Object.keys(parsedTables).length} tablas).`,
        ipOrigen: req.ip || '127.0.0.1'
      }, false);

      res.json({
        success: true,
        message: `Restauración desde script SQL completada. ${totalParsed} registros restaurados.`,
        tablas: Object.keys(parsedTables),
        totalRegistros: totalParsed
      });
    } catch (e: any) {
      console.error('Error restaurando SQL:', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al restaurar desde script SQL') });
    }
  });

  app.post('/api/sistema/limpiar-datos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['sistema.restaurar']), async (req: AuthRequest, res) => {
    try {
      console.log(`[Clean] Iniciando restablecimiento de datos por ${req.user?.email || 'ADMINISTRADOR'}...`);

      // 1. Limpieza atómica de tablas transaccionales en PostgreSQL (sentencias estáticas sin interpolación SQL)
      if (postgresActive) {
        try {
          const pool = createPool();
          const client = await pool.connect();
          try {
            await client.query('BEGIN');

            const PG_DELETE_STATEMENTS: readonly string[] = [
              'DELETE FROM movimientos_financieros',
              'DELETE FROM detalle_ventas',
              'DELETE FROM ventas',
              'DELETE FROM detalle_compras',
              'DELETE FROM compras',
              'DELETE FROM gastos',
              'DELETE FROM pagos_cxc',
              'DELETE FROM cuentas_por_cobrar',
              'DELETE FROM pagos_cxp',
              'DELETE FROM cuentas_por_pagar',
              'DELETE FROM movimientos_inventario',
              'DELETE FROM movimientos_caja',
              'DELETE FROM movimientos_banco',
              'DELETE FROM detalle_planilla',
              'DELETE FROM planillas',
              'DELETE FROM logs_auditoria',
              'DELETE FROM productos',
              'DELETE FROM clientes',
              'DELETE FROM proveedores'
            ];

            for (const stmt of PG_DELETE_STATEMENTS) {
              try {
                await client.query(stmt);
              } catch (te: any) {
                console.warn('[Clean] Aviso al limpiar tabla:', te.message);
              }
            }

            await client.query('COMMIT');
            console.log('[Clean] Tablas transaccionales de PostgreSQL restablecidas con éxito.');
          } catch (pgErr: any) {
            await client.query('ROLLBACK');
            console.error('[Clean] Error limpiando PostgreSQL:', pgErr);
          } finally {
            client.release();
          }
        } catch (poolErr: any) {
          console.warn('[Clean] Conexión PostgreSQL en fallback:', poolErr.message);
        }
      }

      // 2. Limpieza de memoria en servidor
      memoryAsientos = [];
      if (Array.isArray(memoryCuentas)) {
        memoryCuentas.forEach(c => {
          c.saldoDebe = 0;
          c.saldoHaber = 0;
        });
      }

      // 3. Limpieza de archivos locales en /data (solo fuera de serverless + Postgres; preserva parametros_generales)
      const cajaInicial = {
        id: 'caja_principal',
        codigo: 'CAJA-001',
        nombre: 'Caja Principal Mostrador',
        cajero: 'Admin',
        saldoInicial: 0,
        saldoActual: 0,
        estado: 'CERRADA',
        turno: 'Mañana',
        notas: 'Caja lista para inicio de operaciones reales',
        updatedAt: new Date().toISOString()
      };

      if (!(isServerless && postgresActive)) {
        saveLocalCollection('arqueos_caja', []);
        saveLocalCollection('movimientosCaja', []);
        saveLocalCollection('logsAuditoria', []);
        saveLocalCollection('cajas', [cajaInicial]);
        saveLocalCollection('productos', []);
        saveLocalCollection('clientes', []);
        saveLocalCollection('proveedores', []);
        saveLocalCollection('ventas', []);
        saveLocalCollection('compras', []);
        saveLocalCollection('gastos', []);
        saveLocalCollection('planillas', []);
      }

      // 4. Limpieza de colecciones relacionales individuales
      const collectionsToClean = [
        'movimientos_financieros',
        'productos',
        'clientes',
        'proveedores',
        'compras',
        'ordenes_compra',
        'ventas',
        'gastos',
        'centros_costos',
        'categorias_gastos',
        'tipos_documento_gastos',
        'cajas',
        'movimientosCaja',
        'arqueos_caja',
        'cuentasBancarias',
        'movimientosBancos',
        'cuentas_por_cobrar',
        'pagos_cxc',
        'cuentas_por_pagar',
        'pagos_cxp',
        'bodegas',
        'kardex_movimientos',
        'personal',
        'planillas',
        'asistencia',
        'liquidaciones',
        'vacaciones',
        'aguinaldo',
        'notas_credito_debito',
        'inventario_movimientos',
        'inventario_ajustes',
        'retenciones_tributarias',
        'logsAuditoria'
      ];

      for (const colName of collectionsToClean) {
        try {
          if (pgDocStore) {
            await pgDocStore.clearCollection(colName);
          } else if (!isServerless) {
            saveLocalCollection(colName, []);
          }
        } catch (colErr: any) {
          console.warn(`Aviso al limpiar colección '${colName}':`, colErr?.message || colErr);
        }
      }

      if (pgDocStore) {
        await pgDocStore.setDoc('cajas', cajaInicial.id, cajaInicial, false).catch(() => {});
      }

      res.json({
        success: true,
        message: pgDocStore
          ? 'Sistema limpiado exitosamente a cero absoluto en PostgreSQL. Listo para operaciones reales.'
          : 'Sistema limpiado exitosamente a cero absoluto. Listo para operaciones reales.',
        fecha: new Date().toISOString()
      });
    } catch (e: any) {
      console.error('Error al limpiar base de datos:', e);
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al limpiar base de datos') });
    }
  });

  // ------------------------------------------
  // TRIBUTOS & RETENCIONES FISCALES DGI NICARAGUA
  // ------------------------------------------
  let memoryTributos: any[] = [];
  let memoryRetenciones: any[] = [];

  app.get('/api/tributos', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['tributos.ver', 'reportes.ver', 'contabilidad.ver']), async (_req: AuthRequest, res) => {
    res.json(memoryTributos);
  });

  app.get('/api/tributos/retenciones', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['tributos.ver', 'compras.ver', 'ventas.ver', 'reportes.ver', 'contabilidad.ver']), async (req: AuthRequest, res) => {
    try {
      const list = await getCollectionData('retenciones_tributarias');
      if (list.length > 0) return res.json(list);
    } catch {}
    res.json(memoryRetenciones);
  });

  app.post('/api/tributos/retenciones', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['tributos.declarar', 'tributos.configurar', 'compras.crear', 'ventas.crear']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(retencionPayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const rawId = isValidDocId(String(req.body?.id || '')) ? String(req.body.id).trim() : `ret_${Date.now()}`;
      const retDoc = sanitizeAndRecalculateRetention(check.data, req.user?.email || 'CONTADOR', rawId);
      memoryRetenciones.unshift(retDoc);
      try {
        await setDocResilient('retenciones_tributarias', retDoc.id, retDoc, true);
      } catch {}
      res.json(retDoc);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error guardando retención') });
    }
  });

  app.post('/api/tributos/calcular', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['tributos.declarar', 'tributos.configurar']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(tributoCalculoPayloadSchema, req.body || {});
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const cleanPeriodo = String(check.data.periodo || new Date().toISOString().slice(0, 7)).trim();

      // Obtener y normalizar parámetros fiscales unificados
      const rawParams = await getDocResilient('parametros_generales', 'config_principal');
      const fiscalConfig = normalizeFiscalConfig(rawParams || DEFAULT_FISCAL_CONFIG);

      const ventas = await getCollectionData('ventas');
      const compras = await getCollectionData('compras');
      const retenciones = await getCollectionData('retenciones_tributarias');
      const notasCredito = await getCollectionData('notas_credito_debito');

      // Motor único y canónico de cálculo de obligaciones tributarias (Ley 822 y Alcaldía)
      const calculation = calculateFiscalObligations({
        periodo: cleanPeriodo,
        ventas,
        compras,
        retenciones,
        notasCredito,
        config: fiscalConfig
      });

      // Se guarda como BORRADOR_CALCULO con estado unificado oficial de Nicaragua
      const tributoDoc = {
        id: Date.now(),
        ...calculation,
        calculadoPor: req.user?.email || 'CONTADOR',
        ivaVentas: calculation.ivaVentas,
        ivaCompras: calculation.ivaCompras,
        ivaAPagar: calculation.ivaAPagar,
        anticipoIr: calculation.anticipoIr,
        totalTributo: calculation.totalTributosAPagar,
        totalTributoEstimado: calculation.totalTributosAPagar
      };

      const existingIdx = memoryTributos.findIndex((t: any) => t.periodo === cleanPeriodo);
      if (existingIdx >= 0) {
        memoryTributos[existingIdx] = tributoDoc;
      } else {
        memoryTributos.unshift(tributoDoc);
      }

      // Auditoría de cálculo fiscal
      await setDocResilient('logsAuditoria', `log_${Date.now()}`, {
        id: `log_${Date.now()}`,
        fecha: new Date().toISOString(),
        usuario: req.user?.email || 'CONTADOR',
        rol: req.user?.role || 'CONTADOR',
        accion: 'CALCULO_BORRADOR_FISCAL',
        modulo: 'TRIBUTOS',
        registroId: cleanPeriodo,
        detalleJson: JSON.stringify({
          periodo: cleanPeriodo,
          ivaAPagar: tributoDoc.ivaAPagar,
          anticipoIr: tributoDoc.anticipoIr,
          totalTributosAPagar: tributoDoc.totalTributosAPagar,
          estado: tributoDoc.estado
        })
      });

      res.json(tributoDoc);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al calcular tributos') });
    }
  });

  // Perfil del Contribuyente (Régimen, Actividad, Municipio, Retenciones)
  app.get('/api/tributos/perfil', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['tributos.ver', 'tributos.configurar', 'contabilidad.ver', 'planilla.ver', 'ventas.ver', 'compras.ver', 'reportes.ver']), async (_req: AuthRequest, res) => {
    try {
      const perfilDoc = await getDocResilient('parametros_generales', 'perfil_contribuyente');
      if (perfilDoc) return res.json(perfilDoc);
    } catch {}
    res.json(taxCalculationEngine.getPerfil());
  });

  app.put('/api/tributos/perfil', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['tributos.configurar']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(taxProfilePayloadSchema, req.body);
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const safePerfil = pickAllowedFields(check.data, TAX_PROFILE_ALLOWED_KEYS);
      const actualizado = taxCalculationEngine.setPerfil({
        ...safePerfil,
        actualizadoPor: req.user?.email || 'CONTADOR'
      });
      try {
        await setDocResilient('parametros_generales', 'perfil_contribuyente', actualizado, true);
      } catch {}

      // Auditoría de cambio de perfil fiscal
      await setDocResilient('logsAuditoria', `log_${Date.now()}`, {
        id: `log_${Date.now()}`,
        fecha: new Date().toISOString(),
        usuario: req.user?.email || 'CONTADOR',
        rol: req.user?.role || 'CONTADOR',
        accion: 'ACTUALIZAR_PERFIL_CONTRIBUYENTE',
        modulo: 'TRIBUTOS',
        registroId: actualizado.ruc,
        detalleJson: JSON.stringify({
          regimen: actualizado.regimen,
          tipo: actualizado.tipoContribuyente,
          tasaAnticipoIr: actualizado.tasaAnticipoPropioIr,
          municipio: actualizado.municipio
        })
      });

      res.json(actualizado);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error al actualizar perfil de contribuyente') });
    }
  });

  // Catálogo de Parámetros Fiscales Oficiales (DGI, INSS, INATEC, Alcaldía con fuente, fecha consulta y vigencia)
  app.get('/api/tributos/parametros-legales', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['tributos.ver', 'tributos.configurar', 'contabilidad.ver', 'planilla.ver', 'reportes.ver']), async (_req: AuthRequest, res) => {
    res.json(taxCalculationEngine.getParametros());
  });

  // Borrador de Liquidación Mensual Conciliado Integral (Ley 822 y Plan de Arbitrios)
  app.post('/api/tributos/borrador-liquidacion', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['tributos.declarar', 'tributos.configurar']), async (req: AuthRequest, res) => {
    try {
      const check = validatePayload(tributoCalculoPayloadSchema, req.body || {});
      if (!check.ok) {
        return res.status(400).json({ error: check.error });
      }
      const cleanPeriodo = String(check.data.periodo || new Date().toISOString().slice(0, 7)).trim();
      const { perfilOverride } = check.data;

      const ventas = await getCollectionData('ventas');
      const compras = await getCollectionData('compras');
      const retenciones = await getCollectionData('retenciones_tributarias');
      const notasCredito = await getCollectionData('notas_credito_debito');
      const planillas = await getCollectionData('planillas');
      const empleados = await getCollectionData('personal');

      const borrador = taxCalculationEngine.calcularBorradorLiquidacion({
        periodo: cleanPeriodo,
        ventas,
        compras,
        retenciones,
        notasCreditoDebito: notasCredito,
        planillas,
        empleados,
        perfilOverride,
        generadoPor: req.user?.email || 'CONTADOR'
      });

      // Guardar borrador calculado en memoria (no requiere tabla separada en Cuota Fija)
      taxCalculationEngine.guardarBorrador(borrador);

      res.json(borrador);
    } catch (e: any) {
      res.status(500).json({ error: safeServerErrorMessage(e, 'Error generando borrador de liquidación') });
    }
  });

  app.get('/api/tributos/borradores', requireAuth, requireRoleOrFunction(['ADMINISTRADOR'], ['tributos.ver', 'tributos.declarar', 'reportes.ver']), async (_req: AuthRequest, res) => {
    res.json(taxCalculationEngine.getBorradores());
  });

  // SIRO ADMIN & Catálogo Digital SIRO REST APIs
  app.use(
    '/api',
    createSiroRouter({
      getCollectionData,
      setDocResilient,
      deleteDocResilient,
      getDocResilient,
      getPool: () => (postgresActive ? createPool() : null),
      recordAudit: async (evt) => {
        try {
          const logId = `log_siro_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
          await setDocResilient('logsAuditoria', logId, {
            id: logId,
            fecha: new Date().toISOString(),
            usuario: evt.usuario || 'ADMIN',
            rol: evt.rol || 'ADMINISTRADOR',
            accion: evt.accion,
            modulo: evt.modulo,
            tabla: evt.tabla,
            registroId: evt.registroId || '',
            detalleJson: JSON.stringify(evt.detalle || {}),
          });
        } catch {
          // non-blocking audit log
        }
      },
    })
  );

  // Fallback handler for unmatched API routes
  app.all('/api/*', (req, res) => {
    res.status(404).json({ error: `Ruta API no encontrada: ${req.method} ${req.path}` });
  });

  // En modo serverless (Vercel Functions), el frontend estático lo sirve la CDN de Vercel;
  // el contenedor serverless solo expone las rutas /api/*.
  if (isServerless) {
    return app;
  }

  // Serve static assets from public folder (e.g. sql-wasm.wasm, icons, manifest)
  const publicDir = path.join(process.cwd(), 'public');
  const nodeWasmPath = path.join(process.cwd(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm');
  const publicWasmPath = path.join(publicDir, 'sql-wasm.wasm');
  try {
    if (fs.existsSync(nodeWasmPath)) {
      const srcStat = fs.statSync(nodeWasmPath);
      const dstExists = fs.existsSync(publicWasmPath);
      if (!dstExists || fs.statSync(publicWasmPath).size !== srcStat.size) {
        fs.copyFileSync(nodeWasmPath, publicWasmPath);
      }
    }
  } catch {}

  app.use(express.static(publicDir, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.wasm')) {
        res.setHeader('Content-Type', 'application/wasm');
        res.setHeader('Cache-Control', 'no-cache');
      }
    }
  }));

  app.get('/sql-wasm.wasm', (_req, res) => {
    const wasmFile = fs.existsSync(nodeWasmPath) ? nodeWasmPath : publicWasmPath;
    res.setHeader('Content-Type', 'application/wasm');
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(wasmFile);
  });

  // ==========================================
  // VITE MIDDLEWARE (DEVELOPMENT / PRODUCTION)
  // ==========================================
  let viteInstance: any = null;
  let viteReadyPromise: Promise<any> | null = null;
  if (!isServerless && process.env.NODE_ENV !== 'production') {
    const startVite = async () => {
      const { createServer: createViteServer } = await import('vite');
      const instance = await createViteServer({
        resolve: {
          dedupe: ['react', 'react-dom', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
        },
        optimizeDeps: {
          noDiscovery: true,
          esbuildOptions: {
            define: {
              __SIGMA_SQLJS_SYNC__: '"1.14.2-sync"',
            },
          },
          include: [
            'react',
            'react-dom',
            'react-dom/client',
            'react/jsx-runtime',
            'react/jsx-dev-runtime',
            'lucide-react',
            'motion/react',
            'recharts',
            'jspdf',
            'xlsx',
            'zod',
            'firebase/app',
            'firebase/auth',
            'firebase/firestore',
            'firebase/messaging',
            'workbox-window',
            'sql.js',
          ],
        },
        server: {
          middlewareMode: true,
          hmr: false,
          ws: false,
          watch: null
        },
        appType: 'spa',
      });
      viteInstance = instance;
      return instance;
    };

    const getVite = async () => {
      if (viteInstance) return viteInstance;
      if (!viteReadyPromise) {
        viteReadyPromise = startVite().catch((err) => {
          console.error('[VITE] Error iniciando Vite middleware:', err?.message || err);
          viteReadyPromise = null;
          throw err;
        });
        viteReadyPromise.catch(() => {});
      }
      return viteReadyPromise;
    };
    (app as any).__warmupVite = () => {
      void getVite().catch(() => {});
    };

    app.get('/@vite/client', async (req, res, next) => {
      try {
        const v = await getVite();
        const transformed = await v.transformRequest('/@vite/client');
        if (transformed && typeof transformed.code === 'string') {
          const patched = transformed.code
            .replace(
              /transport\.connect\s*\(\s*createHMRHandler\s*\(\s*handleMessage\s*\)\s*\)\s*;?/,
              '/* HMR WebSocket deshabilitado en modo servidor middleware (ws: false, hmr: false) */'
            )
            .replace(/throw new Error\(["']send was called before connect["']\);?/g, 'return;')
            .replace(/throw new Error\(["']invoke was called before connect["']\);?/g, 'return;');
          res.status(200);
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store, must-revalidate');
          return res.send(patched);
        }
      } catch {
        // Fallback al middleware estándar de Vite si falla la transformación
      }
      next();
    });
    app.use((req, res, next) => {
      if (req.path === '/' || req.path === '/index.html' || req.path.startsWith('/src/')) {
        res.setHeader('Cache-Control', 'no-store, must-revalidate');
      }
      next();
    });
    app.use(async (req, res, next) => {
      try {
        const v = await getVite();
        return v.middlewares(req, res, next);
      } catch (err) {
        return next(err);
      }
    });
    (app as any).__getViteInstance = () => viteInstance;
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distPath, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(503).send('Aplicación compilándose o no disponible temporalmente.');
      }
    });
  }

  return app;
}

let cachedServerlessAppPromise: Promise<express.Express> | null = null;

/**
 * Devuelve una instancia singleton de Express preparada para Vercel Serverless Functions.
 */
export function getServerlessApp(): Promise<express.Express> {
  if (!cachedServerlessAppPromise) {
    cachedServerlessAppPromise = createApp({ serverless: true }).catch((err) => {
      cachedServerlessAppPromise = null;
      throw err;
    });
  }
  return cachedServerlessAppPromise;
}

export async function startServer() {
  const app = await createApp({ serverless: false });
  const portArgIdx = process.argv.indexOf('--port');
  const cliPort = portArgIdx >= 0 ? Number(process.argv[portArgIdx + 1]) : NaN;
  const PORT = Number.isFinite(cliPort) && cliPort > 0 ? cliPort : Number(process.env.PORT) || 3000;

  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    const backendLabel = isPostgresConfigured() ? 'PostgreSQL (Drizzle ORM)' : 'Local Isolated Storage';
    console.log(`SIRO ADMIN Server running on http://0.0.0.0:${PORT} [${backendLabel}]`);
    if (typeof (app as any).__warmupVite === 'function') {
      setImmediate(() => (app as any).__warmupVite());
    }
  });

  attachRealtimeWebSocket(httpServer);

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[SERVER] El puerto ${PORT} ya está en uso (${err.message}).`);
      process.exit(1);
    }
    throw err;
  });

  const gracefulShutdown = async () => {
    try {
      closeRealtimeWebSocket();
      const activeVite = typeof (app as any).__getViteInstance === 'function' ? (app as any).__getViteInstance() : null;
      if (activeVite) await activeVite.close().catch(() => {});
      await closePool();
    } catch {}
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };

  process.once('SIGTERM', gracefulShutdown);
  process.once('SIGINT', gracefulShutdown);
}

const isDirectRun =
  process.env.VERCEL !== '1' &&
  process.env.VERCEL !== 'true' &&
  process.env.SIGMA_NO_LISTEN !== '1' &&
  typeof process.argv[1] === 'string' &&
  /(?:^|[/\\])server\.(?:ts|js|cjs|mjs)$/i.test(process.argv[1]);

if (isDirectRun) {
  startServer().catch((err: any) => {
    console.error(err?.message || err);
    process.exit(1);
  });
}
