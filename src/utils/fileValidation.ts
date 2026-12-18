/**
 * Validación estricta de archivos cargados o importados (cliente y servidor).
 * Verifica extensiones permitidas, tipos MIME, tamaño máximo y firmas/contenido sospechoso.
 */

export const MAX_BACKUP_FILE_BYTES = 15 * 1024 * 1024; // 15 MB
export const MAX_SPREADSHEET_FILE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMAGE_FILE_BYTES = 3 * 1024 * 1024; // 3 MB

const BLOCKED_EXTENSIONS = new Set([
  'exe', 'bat', 'cmd', 'sh', 'ps1', 'vbs', 'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx',
  'html', 'htm', 'svg', 'php', 'py', 'rb', 'jar', 'dll', 'so', 'msi', 'com', 'scr', 'pif'
]);

const BLOCKED_MIMES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'application/javascript',
  'text/javascript',
  'application/x-javascript',
  'application/x-msdownload',
  'application/x-sh',
  'application/x-bat',
  'application/x-httpd-php'
]);

export const BACKUP_ALLOWED_EXTENSIONS = ['json', 'sql'] as const;
export const SPREADSHEET_ALLOWED_EXTENSIONS = ['xlsx', 'xls', 'csv'] as const;
export const SPREADSHEET_OR_JSON_ALLOWED_EXTENSIONS = ['xlsx', 'xls', 'csv', 'json'] as const;
export const IMAGE_ALLOWED_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp'] as const;

export const BACKUP_ALLOWED_MIMES = [
  'application/json',
  'text/json',
  'application/sql',
  'text/x-sql',
  'application/x-sql',
  'text/plain',
  ''
];

export const SPREADSHEET_ALLOWED_MIMES = [
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
  'text/csv',
  'application/csv',
  'text/plain',
  'application/json',
  'text/json',
  ''
];

export const IMAGE_ALLOWED_MIMES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp'
];

export interface FileValidationResult {
  ok: boolean;
  error?: string;
  extension?: string;
}

export function extractSafeExtension(filename: string): string {
  const cleanName = String(filename || '').trim();
  const base = cleanName.split(/[\\/]/).pop() || '';
  const parts = base.toLowerCase().split('.');
  if (parts.length < 2) return '';
  return parts[parts.length - 1];
}

export function hasSuspiciousDoubleExtension(filename: string): boolean {
  const cleanName = String(filename || '').trim();
  const base = cleanName.split(/[\\/]/).pop() || '';
  const parts = base.toLowerCase().split('.');
  if (parts.length <= 2) return false;
  // Rechazar si algún segmento intermedio o final es una extensión ejecutable/script/HTML
  return parts.slice(1).some((ext) => BLOCKED_EXTENSIONS.has(ext));
}

export function validateUploadedFile(
  file: { name: string; size: number; type?: string },
  options: {
    allowedExtensions: readonly string[];
    allowedMimeTypes: readonly string[];
    maxBytes: number;
    requireMime?: boolean;
  }
): FileValidationResult {
  if (!file || !file.name) {
    return { ok: false, error: 'Archivo inválido o sin nombre.' };
  }

  if (file.name.includes('..') || file.name.includes('\0')) {
    return { ok: false, error: 'El nombre del archivo contiene caracteres no permitidos.' };
  }

  if (hasSuspiciousDoubleExtension(file.name)) {
    return { ok: false, error: 'Archivo rechazado por contener una extensión peligrosa o doble extensión sospechosa.' };
  }

  const ext = extractSafeExtension(file.name);
  if (!ext || !options.allowedExtensions.includes(ext)) {
    return {
      ok: false,
      error: `Extensión no permitida (.${ext || 'desconocida'}). Solo se admiten: ${options.allowedExtensions.map((e) => '.' + e).join(', ')}.`
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return { ok: false, error: 'El archivo seleccionado está vacío (0 bytes).' };
  }

  if (file.size > options.maxBytes) {
    const maxMb = (options.maxBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
    return {
      ok: false,
      error: `El archivo excede el tamaño máximo permitido de ${maxMb} MB.`
    };
  }

  const mime = String(file.type || '').trim().toLowerCase();
  if (mime && BLOCKED_MIMES.has(mime)) {
    return { ok: false, error: `Tipo MIME bloqueado por seguridad (${mime}).` };
  }

  if (options.requireMime && !mime) {
    return { ok: false, error: 'El archivo debe declarar un tipo MIME válido.' };
  }

  if (mime && !options.allowedMimeTypes.includes(mime)) {
    // Algunos sistemas reportan application/octet-stream para .xlsx/.sql/.sqlite; verificar coherencia
    if (mime === 'application/octet-stream' && ['xlsx', 'xls', 'sql'].includes(ext)) {
      return { ok: true, extension: ext };
    }
    return {
      ok: false,
      error: `Tipo MIME no permitido (${mime}) para archivos .${ext}.`
    };
  }

  return { ok: true, extension: ext };
}

/**
 * Valida que un Data URL de imagen corresponda únicamente a PNG, JPEG o WEBP real (sin SVG/HTML).
 */
export function isSafeRasterImageDataUrl(dataUrl: string, maxLengthBytes = 4_500_000): boolean {
  if (!dataUrl || typeof dataUrl !== 'string') return false;
  if (dataUrl.length > maxLengthBytes) return false;
  return /^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl.trim());
}

/**
 * Valida la firma mágica de un archivo binario (PNG, JPEG, WEBP, XLS, XLSX/ZIP).
 */
export function hasValidBinaryMagicBytes(buffer: ArrayBuffer, ext: string): boolean {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 4) return false;

  if (ext === 'xlsx') {
    // ZIP/OOXML magic: PK\x03\x04
    return bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05);
  }
  if (ext === 'xls') {
    // OLE2 Compound Document magic D0 CF 11 E0 (o CSV/XML texto en .xls legado)
    const isOle2 = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
    return isOle2;
  }
  if (ext === 'png') {
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  }
  if (ext === 'jpg' || ext === 'jpeg') {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (ext === 'webp') {
    // RIFF....WEBP
    return bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
  }
  return true;
}

/**
 * Detecta contenido HTML/script malicioso disfrazado en archivos .json, .sql o .csv.
 */
export function containsDangerousTextPayload(text: string): boolean {
  if (!text) return false;
  const head = text.slice(0, 4096).trim().toLowerCase();
  if (head.startsWith('<!doctype html') || head.startsWith('<html') || head.startsWith('<svg')) {
    return true;
  }
  return /<\s*script[\s>]/i.test(text);
}
