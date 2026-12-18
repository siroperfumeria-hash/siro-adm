import type { IncomingMessage, ServerResponse } from 'http';
import { getServerlessApp } from '../../server';

/**
 * Normaliza req.url para garantizar que Express siempre reciba la ruta original bajo /api/*
 * cuando Vercel redirige /api/(.*) hacia /api (api/index.js).
 */
function normalizeApiRequestUrl(req: IncomingMessage): void {
  const currentUrl = typeof req.url === 'string' ? req.url : '/api';

  // Si Vercel conservó la ruta original (ej. /api/auth/setup-status), no modificarla
  if (currentUrl.startsWith('/api/') && !currentUrl.startsWith('/api/index')) {
    return;
  }

  // Fallback defensivo si algún proxy/runtime reescribió req.url a /api o /api/index
  const rawForwarded =
    req.headers['x-forwarded-uri'] ||
    req.headers['x-invoke-path'] ||
    req.headers['x-vercel-original-url'];
  const forwarded = Array.isArray(rawForwarded) ? rawForwarded[0] : rawForwarded;
  if (typeof forwarded === 'string' && forwarded.startsWith('/api/')) {
    req.url = forwarded;
    return;
  }

  if (!currentUrl.startsWith('/api')) {
    req.url = `/api${currentUrl.startsWith('/') ? currentUrl : `/${currentUrl}`}`;
  }
}

/**
 * Handler oficial Vercel Serverless Function para Sigma ERP (/api/*).
 * Se empaqueta con esbuild en api/_server.cjs (formato CJS autocontenido) para
 * evitar errores ERR_MODULE_NOT_FOUND en entornos Node.js con "type": "module".
 */
export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {
    normalizeApiRequestUrl(req);
    const app = await getServerlessApp();
    await new Promise<void>((resolve, reject) => {
      res.once('finish', () => resolve());
      res.once('close', () => resolve());
      app(req as any, res as any, (err?: any) => {
        if (err) reject(err);
        else resolve();
      });
    });
  } catch (err: any) {
    const message = String(err?.message || 'Error interno de inicialización del backend.');
    console.error('[Vercel API Handler] Startup/Request Error:', message);
    if (!res.headersSent) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      let safeHint = 'Servicio temporalmente no disponible. Revise los registros de Vercel Functions.';
      if (/SESSION_SECRET|ENCRYPTION_KEY/i.test(message)) {
        safeHint = 'Faltan o son débiles SESSION_SECRET / ENCRYPTION_KEY en Vercel (mínimo 32 caracteres aleatorios de alta entropía).';
      } else if (/DATABASE_URL|SQL_HOST/i.test(message)) {
        safeHint = 'Falta configurar DATABASE_URL de Supabase en las variables de entorno de Vercel.';
      } else if (/SELF_SIGNED_CERT|certificate|SSL|TLS/i.test(message)) {
        safeHint = 'Error de certificado SSL al conectar con PostgreSQL/Supabase. Configure PG_SSL=true y PG_SSL_REJECT_UNAUTHORIZED=false en Vercel.';
      }
      res.end(JSON.stringify({ error: safeHint }));
    }
  }
}
