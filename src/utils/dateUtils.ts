/**
 * Date and Rounding Utilities for Accounting in Nicaragua (America/Managua, UTC-6)
 */

/**
 * Returns the current date in YYYY-MM-DD format based on America/Managua timezone.
 * Never uses toISOString() to prevent UTC day shifting.
 */
export function hoyLocal(): string {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Managua',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return formatter.format(new Date());
  } catch (e) {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }
}

/**
 * Parses the 4-digit year directly from a date string (YYYY-MM-DD or ISO string)
 * without using new Date(string) to prevent timezone skew.
 */
export function anioDe(fechaStr?: string): number {
  if (!fechaStr) {
    fechaStr = hoyLocal();
  }
  const clean = String(fechaStr).trim();
  const match = clean.match(/^(\d{4})/);
  if (match) {
    return parseInt(match[1], 10);
  }
  return new Date().getFullYear();
}

/**
 * Parses the 2-digit month directly from a date string without timezone skew.
 */
export function mesDe(fechaStr?: string): number {
  if (!fechaStr) {
    fechaStr = hoyLocal();
  }
  const clean = String(fechaStr).trim();
  const match = clean.match(/^\d{4}-(\d{2})/);
  if (match) {
    return parseInt(match[1], 10);
  }
  return new Date().getMonth() + 1;
}

/**
 * Returns the accounting period in YYYY-MM format from a date string.
 */
export function periodoDe(fechaStr?: string): string {
  if (!fechaStr) {
    fechaStr = hoyLocal();
  }
  const clean = String(fechaStr).trim();
  const match = clean.match(/^(\d{4}-\d{2})/);
  if (match) {
    return match[1];
  }
  const y = anioDe(fechaStr);
  const m = String(mesDe(fechaStr)).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Rounds a number to exactly two decimal places.
 */
export function r2(num: number | string | null | undefined): number {
  const val = Number(num || 0);
  if (isNaN(val)) return 0;
  return Math.round((val + Number.EPSILON) * 100) / 100;
}
