import { authHeaders } from '../utils/safeFetch';

export async function siroApiFetch<T = any>(
  url: string,
  options?: RequestInit
): Promise<T> {
  const method = String(options?.method || 'GET').toUpperCase();
  const baseHeaders: Record<string, string> = {};
  if (method !== 'GET' && method !== 'HEAD' && options?.body !== undefined && !(options.body instanceof FormData)) {
    baseHeaders['Content-Type'] = 'application/json';
  }
  const mergedHeaders = {
    ...baseHeaders,
    ...authHeaders(options?.headers),
  };

  const res = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...options,
    headers: mergedHeaders,
  });

  const text = await res.text().catch(() => '');
  let parsed: any = null;
  if (text && text.trim()) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    const errMsg =
      (parsed && typeof parsed.error === 'string' && parsed.error.trim()) ||
      `Error HTTP ${res.status} en ${url}`;
    const err: any = new Error(errMsg);
    err.status = res.status;
    err.data = parsed;
    throw err;
  }

  return (parsed !== null ? parsed : text) as T;
}

export async function uploadSiroImageFile(file: File): Promise<string> {
  const allowed = ['image/png', 'image/jpeg', 'image/jpg'];
  const lowerName = String(file.name || '').toLowerCase();
  const hasAllowedExt =
    lowerName.endsWith('.png') || lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg');
  if (!allowed.includes(file.type) && !(file.type === '' && hasAllowedExt)) {
    throw new Error('Solo se permiten imágenes en formato PNG o JPG/JPEG.');
  }
  if (file.size === 0 || file.size > 2 * 1024 * 1024) {
    throw new Error('La imagen debe pesar entre 1 byte y 2 MB.');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'));
    reader.readAsDataURL(file);
  });

  const res = await siroApiFetch<{ ok: boolean; imageUrl: string }>('/api/siro/products/upload-image', {
    method: 'POST',
    body: JSON.stringify({ dataUrl, filename: file.name }),
  });
  return res.imageUrl;
}
