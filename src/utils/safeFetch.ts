/**
 * Utilidad segura de peticiones HTTP para Sigma ERP (Fase 1 - Sesión por Cookie HttpOnly + CSRF).
 * - NUNCA almacena ni lee tokens de sesión en localStorage/sessionStorage.
 * - La autenticación viaja exclusivamente mediante cookie HttpOnly (sigma_erp_session)
 *   enviada automáticamente por el navegador con credentials: 'same-origin'.
 * - Toda petición mutadora (POST/PUT/PATCH/DELETE) incluye la cabecera X-CSRF-Token
 *   obtenida de la cookie de doble envío (sigma_erp_csrf).
 */

const CSRF_COOKIE_NAME = 'sigma_erp_csrf';
const CSRF_HEADER_NAME = 'X-CSRF-Token';
const LEGACY_TOKEN_KEYS = ['erp_auth_token', 'firebase_id_token'];

let sessionAuthenticated = false;
let fetchGuardInstalled = false;

function purgeLegacyLocalStorageTokens(): void {
  if (typeof window === 'undefined') return;
  try {
    for (const key of LEGACY_TOKEN_KEYS) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage restriction errors
  }
}

// Purgar cualquier token legado en localStorage al cargar el módulo
purgeLegacyLocalStorageTokens();

export function hasActiveSession(): boolean {
  return sessionAuthenticated;
}

export function setSessionAuthenticated(active: boolean): void {
  sessionAuthenticated = Boolean(active);
  purgeLegacyLocalStorageTokens();
}

/**
 * Mantenido solo por compatibilidad de firma. Nunca almacena ni devuelve tokens desde localStorage.
 */
export function getStoredAuthToken(): string | null {
  purgeLegacyLocalStorageTokens();
  return null;
}

export function setStoredAuthToken(_token: string): void {
  // Prohibido guardar tokens en localStorage; solo actualiza bandera en memoria
  purgeLegacyLocalStorageTokens();
  sessionAuthenticated = true;
}

export function clearStoredAuthToken(): void {
  sessionAuthenticated = false;
  purgeLegacyLocalStorageTokens();
}

export function getCsrfToken(): string | null {
  if (typeof document === 'undefined' || !document.cookie) return null;
  const pairs = document.cookie.split(';');
  for (const rawPair of pairs) {
    const eqIdx = rawPair.indexOf('=');
    if (eqIdx <= 0) continue;
    const name = rawPair.slice(0, eqIdx).trim();
    if (name === CSRF_COOKIE_NAME) {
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

/**
 * Devuelve un diccionario plano de cabeceras con X-CSRF-Token adjunto cuando aplica.
 * Al devolver Record<string, string>, funciona tanto en headers: authHeaders(...)
 * como en spreads ({ 'Content-Type': 'application/json', ...authHeaders() }).
 * No incluye cabeceras Authorization: Bearer (la sesión reside en cookie HttpOnly).
 */
export function authHeaders(extraHeaders?: HeadersInit): Record<string, string> {
  const result: Record<string, string> = {};
  if (extraHeaders) {
    const normalized = new Headers(extraHeaders);
    normalized.forEach((value, key) => {
      result[key] = value;
    });
  }
  const csrf = getCsrfToken();
  const hasCsrfHeader = Object.keys(result).some(k => k.toLowerCase() === CSRF_HEADER_NAME.toLowerCase());
  if (csrf && !hasCsrfHeader) {
    result[CSRF_HEADER_NAME] = csrf;
  }
  return result;
}

function isSameOriginApiUrl(input: RequestInfo | URL): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const rawUrl =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;
    if (rawUrl.startsWith('/api/') || rawUrl === '/api') return true;
    const parsed = new URL(rawUrl, window.location.origin);
    return parsed.origin === window.location.origin && parsed.pathname.startsWith('/api');
  } catch {
    return false;
  }
}

/**
 * Instala un interceptor global ligero sobre window.fetch cuando el entorno permite
 * envolverlo de forma segura. Si window.fetch es un getter de solo lectura (ej. iframes
 * con proxy de red), omite el parche sin fallar y las llamadas usan authHeaders() +
 * credentials: 'same-origin' por defecto.
 */
export function installCookieCsrfFetchGuard(): void {
  if (fetchGuardInstalled || typeof window === 'undefined' || typeof window.fetch !== 'function') {
    return;
  }
  fetchGuardInstalled = true;

  try {
    const nativeFetch = window.fetch.bind(window);
    const wrappedFetch: typeof window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
      if (!isSameOriginApiUrl(input)) {
        return nativeFetch(input, init);
      }

      const method = (
        init?.method ||
        (typeof Request !== 'undefined' && input instanceof Request ? input.method : 'GET')
      ).toUpperCase();

      const headers = new Headers(
        init?.headers ||
          (typeof Request !== 'undefined' && input instanceof Request ? input.headers : undefined)
      );

      if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
        const csrf = getCsrfToken();
        if (csrf && !headers.has(CSRF_HEADER_NAME)) {
          headers.set(CSRF_HEADER_NAME, csrf);
        }
      }

      const nextInit: RequestInit = {
        ...init,
        credentials: init?.credentials || 'same-origin',
        headers,
      };

      return nativeFetch(input, nextInit);
    };

    const descriptor = Object.getOwnPropertyDescriptor(window, 'fetch');
    if (!descriptor || descriptor.writable) {
      window.fetch = wrappedFetch;
    } else if (descriptor.configurable) {
      Object.defineProperty(window, 'fetch', {
        value: wrappedFetch,
        writable: true,
        configurable: true,
      });
    }
  } catch {
    // Entorno con window.fetch no configurable/solo lectura: authHeaders() ya adjunta X-CSRF-Token
  }
}

export async function safeFetchJson<T = any>(
  url: string,
  options?: RequestInit
): Promise<T | null> {
  try {
    const method = (options?.method || 'GET').toUpperCase();
    const headers = new Headers(options?.headers || {});

    if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
      const csrf = getCsrfToken();
      if (csrf && !headers.has(CSRF_HEADER_NAME)) {
        headers.set(CSRF_HEADER_NAME, csrf);
      }
    }

    const res = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers,
    });

    if (!res.ok) {
      return null;
    }

    const contentType = res.headers.get('content-type') || '';
    if (!contentType.toLowerCase().includes('application/json')) {
      return null;
    }

    const text = await res.text();
    if (!text || !text.trim()) {
      return null;
    }

    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}
