/**
 * Sanitizador integral de contenido para exportaciones (CSV / Excel),
 * salidas HTML de impresión (anti-XSS) y campos de texto libre.
 *
 * - CSV / Excel Formula Injection: neutraliza celdas que comienzan con
 *   '=', '+', '-', '@', '\t', '\r', '\n', '|' (incluso tras espacios en blanco)
 *   anteponiendo un apóstrofe (') para forzar texto plano en Excel/LibreOffice/Sheets.
 * - HTML / XSS: escapa caracteres especiales HTML antes de interpolar en plantillas.
 */

const FORMULA_TRIGGER_RE = /^[\s]*[=+\-@\t\r\n|]/;
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

/**
 * Limpia caracteres de control peligrosos (null bytes, etc.) preservando saltos de línea estándar.
 */
export function stripControlChars(value: string): string {
  return value.replace(CONTROL_CHARS_RE, '');
}

/**
 * Sanitiza una cadena de texto libre para prevenir inyección HTML/Script (XSS).
 */
export function sanitizePlainText(value: unknown, maxLength = 2000): string {
  if (value === null || value === undefined) return '';
  let text = stripControlChars(String(value));
  text = text
    .replace(/<\s*script[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, '')
    .replace(/<\s*\/?\s*(script|iframe|object|embed|svg|style|link|meta|base)[^>]*>/gi, '')
    .replace(/javascript\s*:/gi, '')
    .replace(/vbscript\s*:/gi, '')
    .replace(/data\s*:\s*text\/html/gi, '')
    .replace(/\son[a-z]+\s*=/gi, ' ');
  return text.length > maxLength ? text.slice(0, maxLength) : text;
}

/**
 * Escapa texto para interpolación segura dentro de HTML/document.write.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return stripControlChars(String(value))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sanitiza una celda individual para hojas de cálculo (Excel / CSV).
 * Si comienza con un carácter disparador de fórmula, antepone un apóstrofe (').
 */
export function sanitizeSpreadsheetCell(value: any): any {
  if (value === null || value === undefined) {
    return value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    const clean = stripControlChars(value);
    if (clean.length > 0 && FORMULA_TRIGGER_RE.test(clean)) {
      return `'${clean}`;
    }
    return clean;
  }

  if (typeof value === 'object') {
    if (Array.isArray(value)) {
      return value.map(sanitizeSpreadsheetCell);
    }
    const sanitizedObj: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      sanitizedObj[k] = sanitizeSpreadsheetCell(v);
    }
    return sanitizedObj;
  }

  return value;
}

/**
 * Sanitiza una matriz 2D (array of arrays) para XLSX.utils.aoa_to_sheet.
 */
export function sanitizeSpreadsheetMatrix(rows: any[][]): any[][] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => (Array.isArray(row) ? row.map(sanitizeSpreadsheetCell) : []));
}

/**
 * Sanitiza y formatea una celda para descarga CSV segura (anti Formula Injection + RFC 4180).
 */
export function sanitizeCsvCell(value: unknown, alwaysQuote = false): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  const safeVal = String(sanitizeSpreadsheetCell(String(value)));
  const escaped = safeVal.replace(/"/g, '""');
  if (alwaysQuote || /[",\r\n]/.test(safeVal)) {
    return `"${escaped}"`;
  }
  return escaped;
}

/**
 * Construye una línea CSV segura a partir de un arreglo de celdas.
 */
export function buildSafeCsvLine(cells: unknown[], alwaysQuoteStrings = false): string {
  return cells
    .map((cell) => sanitizeCsvCell(cell, alwaysQuoteStrings && typeof cell === 'string'))
    .join(',');
}

/**
 * Sanitiza un array de objetos para exportación segura a XLSX o CSV.
 */
export function sanitizeExportRows<T extends Record<string, any>>(rows: T[]): T[] {
  if (!Array.isArray(rows)) return [];
  return rows.map((row) => {
    const cleanRow: Record<string, any> = {};
    for (const [key, val] of Object.entries(row)) {
      cleanRow[key] = sanitizeSpreadsheetCell(val);
    }
    return cleanRow as T;
  });
}
