import { Request, Response, NextFunction } from 'express';
import { adminAuth, isFirebaseAdminConfigured } from '../lib/firebase-admin';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { getUserByEmail, getUserById, SystemUserRecord } from '../services/userService';
import { getDefaultFunctionPermissionsForRole } from '../lib/permissionsCatalog';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  role: string;
  name?: string;
  permissions?: Record<string, boolean>;
  functionPermissions?: Record<string, boolean>;
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

export const TOKEN_ISSUER = 'sigma-erp';
export const TOKEN_AUDIENCE = 'sigma-erp-client';
export const SESSION_COOKIE_NAME = 'sigma_erp_session';
export const CSRF_COOKIE_NAME = 'sigma_erp_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';

// Runtime secret storage ONLY for non-production local/dev environments
let inMemoryRuntimeSecret: string | null = null;
let inMemoryRuntimeEncryptionKey: string | null = null;
let loggedGeneratedSecretNotice = false;
let loggedGeneratedEncKeyNotice = false;

function getOrCreateRuntimeSecret(): string {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('[FATAL SECURITY] No se permite generar SESSION_SECRET efímero en producción.');
  }
  if (inMemoryRuntimeSecret) return inMemoryRuntimeSecret;

  const baseDataDir = process.env.SIGMA_DATA_DIR || path.join(process.cwd(), 'data');
  const secretFilePath = path.join(baseDataDir, '.runtime_session_secret');
  try {
    if (fs.existsSync(secretFilePath)) {
      const existing = fs.readFileSync(secretFilePath, 'utf-8').trim();
      if (existing.length >= 64) {
        inMemoryRuntimeSecret = existing;
        return inMemoryRuntimeSecret;
      }
    }
  } catch {
    // Ignore read failure and fall back to ephemeral CSPRNG secret in dev
  }

  const generated = crypto.randomBytes(32).toString('hex');
  inMemoryRuntimeSecret = generated;

  try {
    const dataDir = path.dirname(secretFilePath);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(secretFilePath, generated, { encoding: 'utf-8', mode: 0o600 });
  } catch {
    // Container filesystem may be ephemeral or read-only
  }

  if (!loggedGeneratedSecretNotice) {
    loggedGeneratedSecretNotice = true;
    console.warn('[SECURITY] Entorno no productivo: SESSION_SECRET no configurado; usando clave temporal de desarrollo.');
  }

  return inMemoryRuntimeSecret;
}

function getOrCreateRuntimeEncryptionKey(): string {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('[FATAL SECURITY] No se permite generar ENCRYPTION_KEY efímera en producción.');
  }
  if (inMemoryRuntimeEncryptionKey) return inMemoryRuntimeEncryptionKey;

  const baseDataDir = process.env.SIGMA_DATA_DIR || path.join(process.cwd(), 'data');
  const encFilePath = path.join(baseDataDir, '.runtime_encryption_key');
  try {
    if (fs.existsSync(encFilePath)) {
      const existing = fs.readFileSync(encFilePath, 'utf-8').trim();
      if (existing.length >= 64) {
        inMemoryRuntimeEncryptionKey = existing;
        process.env.__SIGMA_RUNTIME_ENCRYPTION_KEY = existing;
        return inMemoryRuntimeEncryptionKey;
      }
    }
  } catch {
    // Ignore read failure and fall back to ephemeral CSPRNG key in dev
  }

  const generated = crypto.randomBytes(32).toString('hex');
  inMemoryRuntimeEncryptionKey = generated;
  process.env.__SIGMA_RUNTIME_ENCRYPTION_KEY = generated;

  try {
    const dataDir = path.dirname(encFilePath);
    if (!fs.existsSync(dataDir)) {
      fs.mkdirSync(dataDir, { recursive: true });
    }
    fs.writeFileSync(encFilePath, generated, { encoding: 'utf-8', mode: 0o600 });
  } catch {
    // Ephemeral / read-only filesystem fallback
  }

  if (!loggedGeneratedEncKeyNotice) {
    loggedGeneratedEncKeyNotice = true;
    console.warn('[SECURITY] Entorno no productivo: ENCRYPTION_KEY no configurada; usando clave AES-256-GCM temporal de desarrollo.');
  }

  return inMemoryRuntimeEncryptionKey;
}

/**
 * Validates server encryption key.
 * In production (NODE_ENV=production), FAILS CLOSED if ENCRYPTION_KEY is missing, <32 chars, or weak.
 */
export function assertEncryptionKeyConfigured(): void {
  const isProduction = process.env.NODE_ENV === 'production';
  const envKey = process.env.ENCRYPTION_KEY;

  const weakKeys = [
    'erp_contable_default_secret_key',
    'default_secret',
    'encryption_key',
    '12345678901234567890123456789012',
    'secret123',
    'changeme'
  ];

  if (!envKey || !envKey.trim()) {
    if (isProduction) {
      const errorMsg = '[FATAL SECURITY] En producción, la variable de entorno ENCRYPTION_KEY es obligatoria (>= 32 caracteres). El servidor no puede iniciar.';
      console.error(errorMsg);
      throw new Error(errorMsg);
    }
    getOrCreateRuntimeEncryptionKey();
    return;
  }

  if (isProduction) {
    if (envKey.trim().length < 32) {
      const errorMsg = '[FATAL SECURITY] En producción, ENCRYPTION_KEY debe tener al menos 32 caracteres de alta entropía. El servidor no puede iniciar.';
      console.error(errorMsg);
      throw new Error(errorMsg);
    }
    const cleanKey = envKey.trim().toLowerCase();
    if (weakKeys.some(w => cleanKey.includes(w)) || new Set(cleanKey).size < 10) {
      const errorMsg = '[FATAL SECURITY] En producción, ENCRYPTION_KEY es demasiado débil o predecible. El servidor no puede iniciar.';
      console.error(errorMsg);
      throw new Error(errorMsg);
    }
  }
}

/**
 * Validates server session & encryption secrets.
 * In production (NODE_ENV=production), FAILS CLOSED if SESSION_SECRET or ENCRYPTION_KEY is missing, <32 chars, or weak.
 */
export function assertServerSecretConfigured(): void {
  const isProduction = process.env.NODE_ENV === 'production';
  const envSecret = process.env.SESSION_SECRET;

  const weakSecrets = [
    'secret',
    'secret123',
    'admin123',
    'session_secret',
    '12345678901234567890123456789012',
    'default_session_secret_for_sigma_erp',
    'changeme'
  ];

  assertEncryptionKeyConfigured();

  if (!envSecret || !envSecret.trim()) {
    if (isProduction) {
      const errorMsg = '[FATAL SECURITY] En producción, la variable de entorno SESSION_SECRET es obligatoria (>= 32 caracteres). El servidor no puede iniciar.';
      console.error(errorMsg);
      throw new Error(errorMsg);
    }
    getOrCreateRuntimeSecret();
    return;
  }

  if (isProduction) {
    if (envSecret.trim().length < 32) {
      const errorMsg = '[FATAL SECURITY] En producción, SESSION_SECRET debe tener al menos 32 caracteres de alta entropía. El servidor no puede iniciar.';
      console.error(errorMsg);
      throw new Error(errorMsg);
    }
    const cleanSecret = envSecret.trim().toLowerCase();
    if (weakSecrets.some(w => cleanSecret.includes(w)) || new Set(cleanSecret).size < 10) {
      const errorMsg = '[FATAL SECURITY] En producción, SESSION_SECRET es demasiado débil o predecible. Debe ser una clave criptográfica de alta entropía. El servidor no puede iniciar.';
      console.error(errorMsg);
      throw new Error(errorMsg);
    }
  }
}

export function getSessionSecret(): string {
  assertServerSecretConfigured();

  const envSecret = process.env.SESSION_SECRET?.trim() || '';
  if (process.env.NODE_ENV === 'production') {
    if (envSecret.length < 32) {
      throw new Error('[FATAL SECURITY] SESSION_SECRET inválida o ausente en producción.');
    }
    return envSecret;
  }

  if (envSecret.length >= 16) {
    return envSecret;
  }

  return getOrCreateRuntimeSecret();
}

export function parseCookieValue(cookieHeader: string | undefined, cookieName: string): string | null {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const pairs = cookieHeader.split(';');
  for (const rawPair of pairs) {
    const eqIdx = rawPair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = rawPair.slice(0, eqIdx).trim();
    if (name === cookieName) {
      const rawVal = rawPair.slice(eqIdx + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }
  return null;
}

function isLocalHostname(host: string): boolean {
  const clean = host.trim().toLowerCase();
  return (
    !clean ||
    clean.startsWith('localhost') ||
    clean.startsWith('127.0.0.1') ||
    clean.startsWith('[::1]')
  );
}

function getEffectiveHost(req: Request): string {
  const trustProxy = Boolean(req.app?.get('trust proxy'));
  if (trustProxy) {
    const rawForwarded = req.headers['x-forwarded-host'];
    const forwarded = (Array.isArray(rawForwarded) ? rawForwarded[0] : String(rawForwarded || ''))
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (forwarded) return forwarded;
  }
  return String(req.headers.host || '').trim().toLowerCase();
}

function isAiStudioHttpsPreviewRequest(req: Request, effectiveHost: string): boolean {
  if (process.env.NODE_ENV === 'production') return false;
  if (!process.env.K_SERVICE) return false;
  const originIsHttps =
    typeof req.headers.origin === 'string' &&
    req.headers.origin.toLowerCase().startsWith('https://');
  const refererIsHttps =
    typeof req.headers.referer === 'string' &&
    req.headers.referer.toLowerCase().startsWith('https://');
  const isLocalHost = isLocalHostname(effectiveHost);
  return req.secure || req.protocol === 'https' || originIsHttps || refererIsHttps || !isLocalHost;
}

export function shouldUseSecureCookies(req: Request): boolean {
  if (process.env.FORCE_HTTPS === 'true') return true;
  if (req.secure || req.protocol === 'https') return true;
  const effectiveHost = getEffectiveHost(req);
  if (isAiStudioHttpsPreviewRequest(req, effectiveHost)) {
    return true;
  }
  const isLocalHost = isLocalHostname(effectiveHost);
  if (process.env.NODE_ENV === 'production' && !isLocalHost) {
    return true;
  }
  const originIsHttps =
    typeof req.headers.origin === 'string' &&
    req.headers.origin.toLowerCase().startsWith('https://');
  const refererIsHttps =
    typeof req.headers.referer === 'string' &&
    req.headers.referer.toLowerCase().startsWith('https://');
  if (!isLocalHost && (originIsHttps || refererIsHttps || Boolean(process.env.K_SERVICE))) {
    return true;
  }
  return false;
}

function getCookieSecurityAttributes(req: Request): {
  sameSite: 'Strict' | 'None';
  secure: boolean;
  partitioned: boolean;
} {
  // En producción la app corre standalone (X-Frame-Options: DENY, frame-ancestors 'none'):
  // SameSite=Strict es obligatorio e inmutable.
  if (process.env.NODE_ENV === 'production') {
    return {
      sameSite: 'Strict',
      secure: shouldUseSecureCookies(req),
      partitioned: false
    };
  }

  // En vista previa de desarrollo HTTPS embebida en iframe (ej. AI Studio preview en *.run.app),
  // nginx reescribe Host a localhost:3000 y coloca el host público en X-Forwarded-Host.
  // Los navegadores bloquean cookies SameSite=Strict en contextos cross-site iframe, por lo que
  // fuera de producción y sobre HTTPS remoto se emite SameSite=None; Secure; Partitioned (CHIPS).
  const effectiveHost = getEffectiveHost(req);
  const isLocalHost = isLocalHostname(effectiveHost);
  const secure = shouldUseSecureCookies(req);
  if (isAiStudioHttpsPreviewRequest(req, effectiveHost) || (!isLocalHost && secure)) {
    return {
      sameSite: 'None',
      secure: true,
      partitioned: true
    };
  }

  return {
    sameSite: 'Strict',
    secure,
    partitioned: false
  };
}

export function buildSessionCookieHeader(req: Request, token: string, maxAgeSeconds = 24 * 60 * 60): string {
  const attrs = getCookieSecurityAttributes(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${attrs.sameSite}`,
    `Max-Age=${maxAgeSeconds}`
  ];
  if (attrs.secure) {
    parts.push('Secure');
  }
  if (attrs.partitioned) {
    parts.push('Partitioned');
  }
  return parts.join('; ');
}

export function buildClearSessionCookieHeader(req: Request): string {
  const attrs = getCookieSecurityAttributes(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    `SameSite=${attrs.sameSite}`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  ];
  if (attrs.secure) {
    parts.push('Secure');
  }
  if (attrs.partitioned) {
    parts.push('Partitioned');
  }
  return parts.join('; ');
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function buildCsrfCookieHeader(req: Request, csrfToken: string, maxAgeSeconds = 24 * 60 * 60): string {
  const attrs = getCookieSecurityAttributes(req);
  const parts = [
    `${CSRF_COOKIE_NAME}=${encodeURIComponent(csrfToken)}`,
    'Path=/',
    `SameSite=${attrs.sameSite}`,
    `Max-Age=${maxAgeSeconds}`
  ];
  if (attrs.secure) {
    parts.push('Secure');
  }
  if (attrs.partitioned) {
    parts.push('Partitioned');
  }
  return parts.join('; ');
}

export function buildClearCsrfCookieHeader(req: Request): string {
  const attrs = getCookieSecurityAttributes(req);
  const parts = [
    `${CSRF_COOKIE_NAME}=`,
    'Path=/',
    `SameSite=${attrs.sameSite}`,
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT'
  ];
  if (attrs.secure) {
    parts.push('Secure');
  }
  if (attrs.partitioned) {
    parts.push('Partitioned');
  }
  return parts.join('; ');
}

const CSRF_SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const CSRF_EXEMPT_PATHS = new Set([
  '/api/auth/login',
  '/api/auth/setup-initial-admin',
  '/api/auth/init-token'
]);

/**
 * Protección CSRF (Double-Submit Cookie + SameSite=Strict).
 * Exige que toda petición mutadora autenticada por cookie incluya la cabecera
 * X-CSRF-Token exactamente igual a la cookie sigma_erp_csrf (comparación en tiempo constante).
 */
export function csrfProtectionMiddleware(req: Request, res: Response, next: NextFunction) {
  if (CSRF_SAFE_METHODS.has(req.method.toUpperCase())) {
    return next();
  }

  const reqPath = (req.originalUrl || req.url || '').split('?')[0];
  if (CSRF_EXEMPT_PATHS.has(reqPath)) {
    return next();
  }

  // Si la solicitud usa cookie de sesión (flujo estándar del navegador), el token CSRF es obligatorio
  const hasSessionCookie = Boolean(parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME));
  const csrfCookie = parseCookieValue(req.headers.cookie, CSRF_COOKIE_NAME);
  const csrfHeaderRaw = req.headers[CSRF_HEADER_NAME];
  const csrfHeader = Array.isArray(csrfHeaderRaw) ? csrfHeaderRaw[0] : String(csrfHeaderRaw || '').trim();

  if (hasSessionCookie || csrfCookie) {
    if (!csrfCookie || !csrfHeader) {
      return res.status(403).json({
        error: 'Solicitud bloqueada por protección CSRF: falta el token de verificación.'
      });
    }
    const cookieBuf = Buffer.from(csrfCookie, 'utf8');
    const headerBuf = Buffer.from(csrfHeader, 'utf8');
    if (cookieBuf.length !== headerBuf.length || !crypto.timingSafeEqual(cookieBuf, headerBuf)) {
      return res.status(403).json({
        error: 'Solicitud bloqueada por protección CSRF: token inválido.'
      });
    }
  }

  next();
}

/**
 * Signs a tamper-proof session JWT with strict iss, aud, iat, exp, alg=HS256
 */
export function signSessionToken(payload: { uid?: string; email: string; role?: string; exp?: number }): string {
  const secret = getSessionSecret();
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const exp = payload.exp !== undefined ? payload.exp : (now + (24 * 60 * 60)); // 24 hours

  const cleanEmail = payload.email.trim().toLowerCase();
  const body = Buffer.from(JSON.stringify({
    sub: payload.uid || cleanEmail,
    email: cleanEmail,
    iss: TOKEN_ISSUER,
    aud: TOKEN_AUDIENCE,
    iat: now,
    exp
  })).toString('base64url');

  const signature = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${signature}`;
}

/**
 * Verifies a server-signed session token.
 * Validates signature, alg, exp, iss, aud, and fetches role/permissions strictly
 * from the server-controlled user registry (never trusting client-supplied claims).
 */
export function verifySessionToken(token: string): AuthenticatedUser | null {
  try {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;

    const [headerB64, bodyB64, signature] = parts;
    const secret = getSessionSecret();
    const expectedSig = crypto.createHmac('sha256', secret).update(`${headerB64}.${bodyB64}`).digest('base64url');

    // Timing-safe comparison to prevent timing attacks
    const sigBuf = Buffer.from(signature);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }

    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    if (header.alg !== 'HS256' || header.typ !== 'JWT') {
      return null;
    }

    const body = JSON.parse(Buffer.from(bodyB64, 'base64url').toString('utf8'));
    const now = Math.floor(Date.now() / 1000);

    // Validate claims
    if (!body.exp || body.exp < now) return null;
    if (body.iss !== TOKEN_ISSUER) return null;
    if (body.aud !== TOKEN_AUDIENCE) return null;

    const uid = String(body.uid || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    if (!uid && !email) return null;

    // Retrieve role and permissions strictly from server source of truth by immutable uid first
    const userRecord: SystemUserRecord | null =
      (uid ? getUserById(uid) : null) || (email ? getUserByEmail(email) : null);
    if (!userRecord || userRecord.status !== 'Activo') {
      return null;
    }

    return {
      uid: userRecord.id,
      email: userRecord.email,
      name: userRecord.name,
      role: userRecord.role.toUpperCase(),
      permissions: userRecord.permissions || {},
      functionPermissions: userRecord.functionPermissions || getDefaultFunctionPermissionsForRole(userRecord.role)
    };
  } catch {
    return null;
  }
}

/**
 * Authentication Middleware:
 * Accepts either Authorization: Bearer <token> OR HttpOnly cookie `sigma_erp_session`.
 * Rejects with 401 if token is missing, invalid, or expired.
 * Never creates a dummy admin session or accepts client-forged roles.
 */
export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  let token = '';
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split('Bearer ')[1]?.trim() || '';
  }
  if (!token) {
    token = parseCookieValue(req.headers.cookie, SESSION_COOKIE_NAME) || '';
  }

  if (!token) {
    return res.status(401).json({
      error: 'No autorizado: Se requiere sesión activa o token de autenticación válido.'
    });
  }

  // 1. Attempt: Verify server-signed session token first (primary auth)
  const sessionUser = verifySessionToken(token);
  if (sessionUser) {
    req.user = sessionUser;
    return next();
  }

  // 2. Fallback opcional: Verificar Firebase Auth ID Token solo si Firebase Admin fue habilitado explícitamente
  if (isFirebaseAdminConfigured && adminAuth) {
    try {
      const decodedToken = await adminAuth.verifyIdToken(token);
      const email = (decodedToken.email || '').toLowerCase();
      const userRecord = getUserByEmail(email);

      if (!userRecord || userRecord.status !== 'Activo') {
        return res.status(403).json({
          error: 'Acceso denegado: El usuario autenticado no está registrado en el sistema ERP o su cuenta está inactiva.'
        });
      }

      req.user = {
        uid: userRecord.id,
        email,
        name: userRecord.name,
        role: userRecord.role.toUpperCase(),
        permissions: userRecord.permissions || {},
        functionPermissions: userRecord.functionPermissions || getDefaultFunctionPermissionsForRole(userRecord.role)
      };
      return next();
    } catch {
      // Token inválido o expirado — rechazar abajo con 401
    }
  }

  // Token inválido o expirado - rechazar estrictamente con 401
  return res.status(401).json({
    error: 'No autorizado: Token de autenticación o cookie de sesión inválidos o expirados'
  });
};

/**
 * Role-Based Access Control (RBAC) Middleware:
 * Ensures the authenticated user has one of the required roles.
 */
export const requireRole = (allowedRoles: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'No autorizado: Sesión no autenticada' });
    }

    const userRole = (req.user.role || '').toUpperCase();
    const isAllowed = allowedRoles.map(r => r.toUpperCase()).includes(userRole);

    if (!isAllowed) {
      return res.status(403).json({
        error: `Acceso denegado: El rol "${req.user.role}" no tiene permisos para esta acción. Roles requeridos: ${allowedRoles.join(', ')}`
      });
    }

    next();
  };
};

/**
 * Granular Permission Check Middleware
 */
export const requirePermission = (permissionKey: string) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'No autorizado: Sesión no autenticada' });
    }

    // Administrators always have full permissions
    if (req.user.role?.toUpperCase() === 'ADMINISTRADOR') {
      return next();
    }

    if (req.user.permissions && req.user.permissions[permissionKey]) {
      return next();
    }

    return res.status(403).json({
      error: `Acceso denegado: Se requiere el permiso específico "${permissionKey}"`
    });
  };
};

/**
 * Checks whether the authenticated user is ADMINISTRADOR or holds at least one matching granular function permission.
 * Custom unchecked functionPermissions on non-admin roles (like CAJERO or CONTADOR) are strictly enforced.
 */
export const requireRoleOrFunction = (_allowedRoles: string[], requiredFunctions: string[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'No autorizado: Sesión no autenticada' });
    }

    const userRole = (req.user.role || '').toUpperCase();
    if (userRole === 'ADMINISTRADOR') {
      return next();
    }

    const fnPerms =
      req.user.functionPermissions && Object.keys(req.user.functionPermissions).length > 0
        ? req.user.functionPermissions
        : getDefaultFunctionPermissionsForRole(userRole);

    if (requiredFunctions.some(fnKey => Boolean(fnPerms[fnKey]))) {
      return next();
    }

    return res.status(403).json({
      error: `Acceso denegado: Su usuario no cuenta con el permiso requerido (${requiredFunctions.join(' o ')}) para realizar esta operación.`
    });
  };
};

export function userHasFunction(user: AuthenticatedUser | undefined, ...requiredFunctions: string[]): boolean {
  if (!user) return false;
  const role = (user.role || '').toUpperCase();
  if (role === 'ADMINISTRADOR') return true;
  const fn =
    user.functionPermissions && Object.keys(user.functionPermissions).length > 0
      ? user.functionPermissions
      : getDefaultFunctionPermissionsForRole(role);
  return requiredFunctions.some(k => Boolean(fn[k]));
}

/**
 * Verifies permission to post journal entries strictly against granular functionPermissions.
 */
export function hasAsientoPermission(user: AuthenticatedUser | undefined, modulo: string | undefined): boolean {
  if (!user) return false;
  const role = (user.role || '').toUpperCase();
  if (role === 'ADMINISTRADOR') return true;

  const fn =
    user.functionPermissions && Object.keys(user.functionPermissions).length > 0
      ? user.functionPermissions
      : getDefaultFunctionPermissionsForRole(role);
  const perms = user.permissions || {};
  const mod = String(modulo || 'ASIENTO_MANUAL').trim().toUpperCase();

  if (mod === 'ASIENTO_MANUAL' || mod === 'CONTABILIDAD' || mod === 'CIERRE_ANUAL' || mod === 'REVALUACION_CAMBIARIA') {
    return Boolean(fn['contabilidad.asientos_manuales'] || fn['contabilidad.periodos'] || perms.asientosManuales);
  }
  if (mod === 'VENTA' || mod === 'VENTAS' || mod === 'POS') {
    return Boolean(
      fn['ventas.crear'] ||
      fn['ventas.credito'] ||
      fn['ventas.notas'] ||
      fn['ventas.anular'] ||
      fn['cuentas_por_cobrar.cobrar']
    );
  }
  if (mod === 'NOTAS' || mod === 'NOTAS_CREDITO' || mod === 'NOTAS_DEBITO') {
    return Boolean(fn['ventas.notas'] || fn['ventas.anular'] || fn['compras.anular']);
  }
  if (mod === 'COMPRA' || mod === 'COMPRAS') {
    return Boolean(fn['compras.crear'] || fn['compras.ordenes'] || fn['compras.anular'] || fn['cuentas_por_pagar.pagar']);
  }
  if (mod === 'GASTO' || mod === 'GASTOS') {
    return Boolean(fn['gastos.crear'] || fn['gastos.anular']);
  }
  if (mod === 'CUENTAS_POR_COBRAR') {
    return Boolean(fn['cuentas_por_cobrar.cobrar'] || fn['ventas.crear']);
  }
  if (mod === 'CUENTAS_POR_PAGAR') {
    return Boolean(fn['cuentas_por_pagar.pagar'] || fn['compras.crear']);
  }
  if (mod === 'CAJA') {
    return Boolean(fn['caja.apertura_cierre'] || fn['caja.ingresos'] || fn['caja.egresos']);
  }
  if (mod === 'BANCO' || mod === 'BANCOS') {
    return Boolean(fn['banco.crear_cuentas'] || fn['banco.ingresos'] || fn['banco.egresos'] || fn['banco.traslados'] || fn['banco.conciliar']);
  }
  if (mod === 'INVENTARIO') {
    return Boolean(fn['inventario.ajustes'] || fn['inventario.crear'] || fn['inventario.costos']);
  }
  if (mod === 'ACTIVOS_FIJOS') {
    return Boolean(fn['activos_fijos.crear'] || fn['activos_fijos.depreciar'] || fn['activos_fijos.baja_venta']);
  }
  if (mod === 'PLANILLA' || mod === 'NOMINA') {
    return Boolean(fn['planilla.calcular'] || fn['planilla.pagar']);
  }
  if (mod === 'IMPUESTOS' || mod === 'TRIBUTOS') {
    return Boolean(fn['tributos.declarar'] || fn['tributos.configurar']);
  }
  return false;
}
