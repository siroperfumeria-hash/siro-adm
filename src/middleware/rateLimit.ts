import type { Request, Response, NextFunction } from 'express';
import type { AuthRequest } from './auth';

/**
 * Extrae la IP del cliente confiando estrictamente en Express (`req.ip`),
 * que solo considera X-Forwarded-For cuando `app.set('trust proxy', ...)` está
 * configurado explícitamente en server.ts. Nunca confía a ciegas en cabeceras crudas.
 */
export function getClientIp(req: Request): string {
  const resolvedIp = String(req.ip || req.socket?.remoteAddress || '127.0.0.1')
    .replace(/^::ffff:/, '')
    .trim();
  return resolvedIp && resolvedIp.length <= 64 ? resolvedIp : '127.0.0.1';
}

interface RateBucket {
  count: number;
  resetTime: number;
}

const rateBuckets = new Map<string, RateBucket>();

interface PenaltyEntry {
  strikes: number;
  blockedUntil: number;
}

const ipPenalties = new Map<string, PenaltyEntry>();

// Limpieza periódica en memoria (cada 5 minutos)
setInterval(() => {
  const now = Date.now();
  for (const [k, v] of rateBuckets.entries()) {
    if (now > v.resetTime) rateBuckets.delete(k);
  }
  for (const [k, v] of ipPenalties.entries()) {
    if (now > v.blockedUntil && v.blockedUntil !== 0 && now - v.blockedUntil > 15 * 60 * 1000) {
      ipPenalties.delete(k);
    }
  }
}, 5 * 60 * 1000).unref();

export interface RateLimiterOptions {
  scope: string;
  windowMs: number;
  maxRequests: number;
  skipLocalhost?: boolean;
  keyByUser?: boolean;
  errorMessage?: string;
}

/**
 * Rate limiter granular con cabeceras estándar RateLimit-* y Retry-After.
 * En rutas críticas (auth, verify-pin, respaldos) NO omite localhost.
 */
export function createRateLimiter(options: RateLimiterOptions) {
  const {
    scope,
    windowMs,
    maxRequests,
    skipLocalhost = false,
    keyByUser = false,
    errorMessage = 'Límite de solicitudes excedido por seguridad.'
  } = options;

  return (req: Request, res: Response, next: NextFunction) => {
    const ip = getClientIp(req);
    if (skipLocalhost && (ip === '127.0.0.1' || ip === '::1' || ip === 'localhost')) {
      return next();
    }

    const authUser = keyByUser ? (req as AuthRequest).user?.email || 'anon' : '';
    const key = authUser ? `${scope}:${ip}:${authUser}` : `${scope}:${ip}`;
    const now = Date.now();

    let bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetTime) {
      bucket = { count: 0, resetTime: now + windowMs };
    }

    bucket.count += 1;
    rateBuckets.set(key, bucket);

    const remaining = Math.max(0, maxRequests - bucket.count);
    const resetSec = Math.max(1, Math.ceil((bucket.resetTime - now) / 1000));

    res.setHeader('RateLimit-Limit', String(maxRequests));
    res.setHeader('RateLimit-Remaining', String(remaining));
    res.setHeader('RateLimit-Reset', String(resetSec));

    if (bucket.count > maxRequests) {
      res.setHeader('Retry-After', String(resetSec));
      return res.status(429).json({
        error: `${errorMessage} Reintente en ${resetSec} segundos.`
      });
    }

    next();
  };
}

// Limitadores especializados (Punto 11)
export const authLoginLimiter = createRateLimiter({
  scope: 'auth_login',
  windowMs: 5 * 60 * 1000,
  maxRequests: 15,
  skipLocalhost: false,
  errorMessage: 'Demasiados intentos de autenticación desde esta dirección.'
});

export const pinVerifyLimiter = createRateLimiter({
  scope: 'pin_verify',
  windowMs: 5 * 60 * 1000,
  maxRequests: 10,
  skipLocalhost: false,
  keyByUser: true,
  errorMessage: 'Demasiados intentos de validación de PIN.'
});

export const backupExportLimiter = createRateLimiter({
  scope: 'backup_export',
  windowMs: 5 * 60 * 1000,
  maxRequests: 25,
  skipLocalhost: false,
  keyByUser: true,
  errorMessage: 'Se alcanzó el límite temporal de generación y descarga de respaldos.'
});

export const globalApiLimiter = createRateLimiter({
  scope: 'global_api',
  windowMs: 60 * 1000,
  maxRequests: 3000,
  skipLocalhost: true,
  errorMessage: 'Límite global de solicitudes API excedido.'
});

// =========================================================================
// PROTECCIÓN ANTI-BOTS, SCANNERS Y FUERZA BRUTA PROGRESIVA (Punto 12)
// =========================================================================
const MALICIOUS_BOT_UA_PATTERNS = [
  /sqlmap/i,
  /nikto/i,
  /nmap/i,
  /hydra/i,
  /masscan/i,
  /zgrab/i,
  /gobuster/i,
  /dirbuster/i,
  /wfuzz/i,
  /ffuf/i,
  /acunetix/i,
  /nessus/i,
  /havij/i,
  /burpsuite/i,
  /scrapy/i,
  /nuclei/i
];

const HONEYPOT_FIELDS = ['website', 'homepage', 'url', 'botTrap', 'hp_trap', 'companyWebsite'];

export function recordAuthAbuseStrike(req: Request, weight = 1): { blocked: boolean; retryAfterSec: number } {
  const ip = getClientIp(req);
  const now = Date.now();
  const entry = ipPenalties.get(ip) || { strikes: 0, blockedUntil: 0 };
  entry.strikes += weight;

  let cooldownMs = 0;
  if (entry.strikes >= 12) cooldownMs = 15 * 60 * 1000;
  else if (entry.strikes >= 8) cooldownMs = 60 * 1000;
  else if (entry.strikes >= 5) cooldownMs = 15 * 1000;
  else if (entry.strikes >= 3) cooldownMs = 3 * 1000;

  if (cooldownMs > 0) {
    entry.blockedUntil = now + cooldownMs;
  }

  ipPenalties.set(ip, entry);
  return {
    blocked: entry.blockedUntil > now,
    retryAfterSec: Math.max(0, Math.ceil((entry.blockedUntil - now) / 1000))
  };
}

export function clearAuthAbuseStrikes(req: Request): void {
  const ip = getClientIp(req);
  ipPenalties.delete(ip);
}

/**
 * Middleware anti-automatización para endpoints públicos de autenticación y formularios:
 * 1. Cooldown progresivo por IP ante fallos repetidos
 * 2. Bloqueo de User-Agents de scanners/herramientas de ataque y POST sin User-Agent
 * 3. Verificación de campos Honeypot ocultos
 * 4. Validación temporal mínima cuando el formulario web reporta timestamp de renderizado
 * 5. Validación de Origin cruzado en navegadores cuando el header Origin está presente
 */
export function botProtectionMiddleware(req: Request, res: Response, next: NextFunction) {
  const ip = getClientIp(req);
  const now = Date.now();

  // 1. Verificar bloqueo progresivo activo por IP
  const penalty = ipPenalties.get(ip);
  if (penalty && penalty.blockedUntil > now) {
    const retryAfterSec = Math.max(1, Math.ceil((penalty.blockedUntil - now) / 1000));
    res.setHeader('Retry-After', String(retryAfterSec));
    return res.status(429).json({
      error: `Actividad automatizada o fallos reiterados detectados. Espere ${retryAfterSec} segundos.`
    });
  }

  // 2. Verificar User-Agent de scanners automatizados o ausente en POST
  const userAgent = String(req.headers['user-agent'] || '').trim();
  if (req.method === 'POST' && !userAgent) {
    recordAuthAbuseStrike(req, 2);
    return res.status(403).json({
      error: 'Solicitud bloqueada por política anti-automatización (cliente no identificado).'
    });
  }
  if (userAgent && MALICIOUS_BOT_UA_PATTERNS.some((re) => re.test(userAgent))) {
    recordAuthAbuseStrike(req, 6);
    return res.status(403).json({
      error: 'Cliente bloqueado por detección de escáner automatizado.'
    });
  }

  // 3. Verificar Origin cruzado si viene desde navegador (soportando proxies inversos y APP_URL/ALLOWED_ORIGINS)
  const origin = req.headers.origin ? String(req.headers.origin).trim() : '';
  const host = String(req.headers.host || '').trim().toLowerCase();
  const proxyTrusted = Boolean(req.app && req.app.get('trust proxy'));
  const forwardedHostRaw = proxyTrusted
    ? String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase()
    : '';

  if (origin && origin !== 'null' && !origin.startsWith('file://')) {
    try {
      const originUrl = new URL(origin);
      const originHost = originUrl.host.toLowerCase();
      const allowedHosts = new Set<string>();
      if (host) allowedHosts.add(host);
      if (forwardedHostRaw) allowedHosts.add(forwardedHostRaw);

      for (const envUrl of [process.env.APP_URL || '', ...(process.env.ALLOWED_ORIGINS || '').split(',')]) {
        const cleanEnv = envUrl.trim();
        if (!cleanEnv) continue;
        try {
          allowedHosts.add(new URL(cleanEnv).host.toLowerCase());
        } catch {
          allowedHosts.add(cleanEnv.replace(/^https?:\/\//i, '').replace(/\/.*$/, '').toLowerCase());
        }
      }

      const hostNameOnly = host.split(':')[0];
      const originHostNameOnly = originHost.split(':')[0];
      const isLocalPair =
        (hostNameOnly === 'localhost' || hostNameOnly === '127.0.0.1') &&
        (originHostNameOnly === 'localhost' || originHostNameOnly === '127.0.0.1');

      if (allowedHosts.size > 0 && !allowedHosts.has(originHost) && !isLocalPair) {
        recordAuthAbuseStrike(req, 3);
        return res.status(403).json({
          error: 'Origen de solicitud no autorizado.'
        });
      }
    } catch {
      return res.status(403).json({ error: 'Cabecera Origin inválida.' });
    }
  }

  // 4. Trampa Honeypot en cuerpo JSON
  if (req.body && typeof req.body === 'object') {
    for (const hp of HONEYPOT_FIELDS) {
      const val = (req.body as Record<string, unknown>)[hp];
      if (val !== undefined && val !== null && String(val).trim() !== '') {
        recordAuthAbuseStrike(req, 8);
        return res.status(403).json({
          error: 'Envío rechazado por detección de bot automatizado.'
        });
      }
    }

    // 5. Detección de envío instantáneo sub-humano si el formulario envió _t
    const renderedAt = Number((req.body as Record<string, unknown>)._t);
    if (Number.isFinite(renderedAt) && renderedAt > 0) {
      const elapsed = now - renderedAt;
      if (elapsed >= 0 && elapsed < 250) {
        recordAuthAbuseStrike(req, 4);
        return res.status(429).json({
          error: 'Envío demasiado rápido detectado. Intente nuevamente en unos segundos.'
        });
      }
    }
  }

  next();
}
