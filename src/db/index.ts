import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema';

declare global {
  var _postgresPool: Pool | undefined;
}

const SUPABASE_PG_HOSTS = [
  'supabase.co',
  'supabase.com',
];

const MANAGED_CLOUD_PG_HOSTS = [
  ...SUPABASE_PG_HOSTS,
  'neon.tech',
  'render.com',
  'railway.app',
  'rlwy.net',
  'aivencloud.com',
  'elephantsql.com',
];

function isVercelRuntime(): boolean {
  return process.env.VERCEL === '1' || process.env.VERCEL === 'true';
}

function isHostMatching(host: string, domains: string[]): boolean {
  const normalized = host.trim().toLowerCase();
  return domains.some(domain => normalized === domain || normalized.endsWith(`.${domain}`));
}

function isLocalhost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

/**
 * Indica si existen variables de conexión PostgreSQL configuradas (DATABASE_URL o SQL_*).
 */
export function isPostgresConfigured(): boolean {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) return true;

  const host = process.env.SQL_HOST?.trim();
  const user = process.env.SQL_USER?.trim();
  const password = process.env.SQL_PASSWORD?.trim();
  const database = process.env.SQL_DB_NAME?.trim();
  return Boolean(host && user && password && database);
}

/**
 * Resuelve la configuración TLS/SSL para PostgreSQL (Supabase Pooler, Vercel Serverless, Neon, local).
 * - PG_SSL="false" o sslmode=disable desactivan explícitamente SSL (útil solo para Postgres local sin TLS).
 * - PG_SSL="true", URLs con sslmode=require|verify-ca|verify-full|prefer|no-verify, ssl=true, hosts cloud
 *   gestionados (Supabase, Neon, etc.) o ejecución en Vercel con host remoto activan SSL.
 * - Para Supabase (*.supabase.co / *.supabase.com / *.pooler.supabase.com) y Vercel Serverless, usa por defecto
 *   `{ rejectUnauthorized: false }` para evitar fallos `self-signed certificate in certificate chain` en el pooler
 *   (puerto 6543), salvo que se fuerce `PG_SSL_REJECT_UNAUTHORIZED="true"` o `sslmode=verify-ca|verify-full`.
 */
export function resolvePgSslConfig(connectionString?: string): PoolConfig['ssl'] {
  const rawPgSsl = (process.env.PG_SSL || '').trim().toLowerCase();
  if (rawPgSsl === 'false' || rawPgSsl === '0') {
    return false;
  }

  const onVercel = isVercelRuntime();
  let shouldEnableSsl = rawPgSsl === 'true' || rawPgSsl === '1';
  let urlRejectUnauthorized: boolean | undefined;
  let isSupabaseTarget = false;
  let isRemoteHost = false;

  const envSqlHost = (process.env.SQL_HOST || '').trim().toLowerCase();
  if (envSqlHost) {
    if (isHostMatching(envSqlHost, SUPABASE_PG_HOSTS)) {
      isSupabaseTarget = true;
      shouldEnableSsl = true;
    } else if (isHostMatching(envSqlHost, MANAGED_CLOUD_PG_HOSTS)) {
      shouldEnableSsl = true;
    }
    if (!isLocalhost(envSqlHost)) {
      isRemoteHost = true;
    }
  }

  if (connectionString) {
    let parsedOk = false;
    try {
      const parsed = new URL(connectionString);
      parsedOk = true;
      let sslMode = '';
      let sslFlag = '';
      for (const [k, v] of parsed.searchParams.entries()) {
        const keyLower = k.toLowerCase();
        if (keyLower === 'sslmode') sslMode = v.trim().toLowerCase();
        if (keyLower === 'ssl') sslFlag = v.trim().toLowerCase();
      }
      const host = parsed.hostname.toLowerCase();

      if (sslMode === 'disable' || sslFlag === 'false' || sslFlag === '0') {
        return false;
      }
      if (
        sslMode === 'require' ||
        sslMode === 'prefer' ||
        sslMode === 'verify-ca' ||
        sslMode === 'verify-full' ||
        sslMode === 'no-verify' ||
        sslFlag === 'true' ||
        sslFlag === '1' ||
        sslFlag === 'no-verify'
      ) {
        shouldEnableSsl = true;
        if (sslMode === 'verify-ca' || sslMode === 'verify-full') {
          urlRejectUnauthorized = true;
        } else if (sslMode === 'no-verify' || sslFlag === 'no-verify') {
          urlRejectUnauthorized = false;
        }
      }
      if (isHostMatching(host, SUPABASE_PG_HOSTS)) {
        isSupabaseTarget = true;
        shouldEnableSsl = true;
      }
      if (isHostMatching(host, MANAGED_CLOUD_PG_HOSTS)) {
        shouldEnableSsl = true;
      }
      if (host && !isLocalhost(host)) {
        isRemoteHost = true;
      }
    } catch {
      // Fallback por regex si la cadena no es parseable por new URL()
    }

    if (!parsedOk) {
      if (/[?&]sslmode=disable(?:&|$)/i.test(connectionString) || /[?&]ssl=(?:false|0)(?:&|$)/i.test(connectionString)) {
        return false;
      }
      if (/[?&]sslmode=(?:verify-ca|verify-full)(?:&|$)/i.test(connectionString)) {
        shouldEnableSsl = true;
        urlRejectUnauthorized = true;
      } else if (/[?&]sslmode=(?:require|prefer|no-verify)(?:&|$)/i.test(connectionString) || /[?&]ssl=(?:true|1|no-verify)(?:&|$)/i.test(connectionString)) {
        shouldEnableSsl = true;
      }
      if (/supabase\.(?:co|com)/i.test(connectionString)) {
        isSupabaseTarget = true;
        shouldEnableSsl = true;
      } else if (MANAGED_CLOUD_PG_HOSTS.some(domain => connectionString.toLowerCase().includes(domain))) {
        shouldEnableSsl = true;
      }
      if (!/@(?:localhost|127\.0\.0\.1|\[::1\])(?::|\/|$)/i.test(connectionString)) {
        isRemoteHost = true;
      }
    }
  }

  if (onVercel && isRemoteHost) {
    shouldEnableSsl = true;
  }

  if (!shouldEnableSsl) {
    return undefined;
  }

  const rawReject = (process.env.PG_SSL_REJECT_UNAUTHORIZED || '').trim().toLowerCase();
  // En Supabase Pooler (puerto 6543) y Vercel Serverless, usar rejectUnauthorized: false por defecto
  // para evitar `self-signed certificate in certificate chain`, salvo verificación estricta explícita.
  const defaultRejectUnauthorized = (isSupabaseTarget || onVercel) ? false : true;
  let rejectUnauthorized = urlRejectUnauthorized ?? defaultRejectUnauthorized;
  if (rawReject === 'false' || rawReject === '0') {
    rejectUnauthorized = false;
  } else if (rawReject === 'true' || rawReject === '1') {
    rejectUnauthorized = true;
  }

  return { rejectUnauthorized };
}

function resolvePoolMax(): number {
  const explicit = Number(process.env.PG_POOL_MAX);
  if (Number.isFinite(explicit) && explicit >= 1 && explicit <= 100) {
    return Math.floor(explicit);
  }
  // En entornos serverless (Vercel) limitar conexiones por instancia para proteger el pooler de Supabase
  if (isVercelRuntime()) {
    return 5;
  }
  return 15;
}

const PG_SSL_URL_PARAMS = new Set(['sslmode', 'ssl', 'uselibpqcompat']);

function stripSslParamsFromConnectionString(connectionString: string): string {
  try {
    const parsed = new URL(connectionString);
    let mutated = false;
    for (const key of Array.from(parsed.searchParams.keys())) {
      if (PG_SSL_URL_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
        mutated = true;
      }
    }
    return mutated ? parsed.toString() : connectionString;
  } catch {
    // Fallback por regex si la URL contiene caracteres especiales sin escapar
    const [base, query] = connectionString.split('?');
    if (!query) return connectionString;
    const kept = query
      .split('&')
      .filter(part => {
        const paramName = (part.split('=')[0] || '').trim().toLowerCase();
        return paramName && !PG_SSL_URL_PARAMS.has(paramName);
      });
    return kept.length > 0 ? `${base}?${kept.join('&')}` : base;
  }
}

export function assertDatabaseConfigConfigured(): PoolConfig {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const isServerless = isVercelRuntime();
  const max = resolvePoolMax();
  const idleTimeoutMillis = isServerless ? 10000 : 30000;

  if (databaseUrl) {
    const ssl = resolvePgSslConfig(databaseUrl);
    // Eliminar sslmode/ssl/uselibpqcompat de la URL tras resolver `ssl` explícitamente:
    // pg v8.22 sobrescribe `ssl.rejectUnauthorized` si `sslmode=require` o `ssl=true` permanecen en connectionString.
    const normalizedConnectionString = ssl !== undefined
      ? stripSslParamsFromConnectionString(databaseUrl)
      : databaseUrl;
    return {
      connectionString: normalizedConnectionString,
      ...(ssl !== undefined ? { ssl } : {}),
      max,
      idleTimeoutMillis,
      connectionTimeoutMillis: 15000,
      allowExitOnIdle: isServerless,
    };
  }

  const host = process.env.SQL_HOST?.trim();
  const user = process.env.SQL_USER?.trim();
  const password = process.env.SQL_PASSWORD?.trim();
  const database = process.env.SQL_DB_NAME?.trim();
  const rawPort = Number(process.env.SQL_PORT);
  const port = Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 5432;

  const missing: string[] = [];
  if (!host) missing.push('SQL_HOST');
  if (!user) missing.push('SQL_USER');
  if (!password) missing.push('SQL_PASSWORD');
  if (!database) missing.push('SQL_DB_NAME');

  if (missing.length > 0) {
    const scopeMsg =
      process.env.NODE_ENV === 'production'
        ? '[FATAL SECURITY] Faltan variables de conexión PostgreSQL obligatorias en producción'
        : '[DB] Variables de conexión PostgreSQL no configuradas';
    throw new Error(`${scopeMsg}: ${missing.join(', ')} (o configure DATABASE_URL).`);
  }

  const ssl = resolvePgSslConfig();
  return {
    host,
    port,
    user,
    password,
    database,
    ...(ssl !== undefined ? { ssl } : {}),
    max,
    idleTimeoutMillis,
    connectionTimeoutMillis: 15000,
    allowExitOnIdle: isServerless,
  };
}

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    const config = assertDatabaseConfigConfigured();
    global._postgresPool = new Pool(config);

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

export const closePool = async (): Promise<void> => {
  if (global._postgresPool) {
    const pool = global._postgresPool;
    global._postgresPool = undefined;
    await pool.end().catch(() => {});
  }
};

export const getDb = () => drizzle(createPool(), { schema });
