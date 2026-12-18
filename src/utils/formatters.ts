/**
 * Utilidades de formato numérico contable estándar internacional.
 * Formato contable:
 * - Separador de miles: coma (,)
 * - Separador decimal: punto (.)
 * - Decimales: 2 fijos (ejemplo: 10,000.00 | 1,250.50 | 0.00)
 */

export function formatMoney(val: number | string | null | undefined): string {
  if (val === null || val === undefined || val === '') return '0.00';
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(/,/g, ''));
  if (isNaN(num)) return '0.00';
  return num.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatCurrency(
  val: number | string | null | undefined, 
  currency: string = 'C$'
): string {
  const formatted = formatMoney(val);
  return `${currency} ${formatted}`;
}

export function formatAccounting(
  val: number | string | null | undefined,
  currency?: string
): string {
  if (val === null || val === undefined || val === '') {
    return currency ? `${currency} 0.00` : '0.00';
  }
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(/,/g, ''));
  if (isNaN(num)) return currency ? `${currency} 0.00` : '0.00';
  
  const absFormatted = Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  if (num < 0) {
    return currency ? `(${currency} ${absFormatted})` : `(${absFormatted})`;
  }
  return currency ? `${currency} ${absFormatted}` : absFormatted;
}

export function formatQty(val: number | string | null | undefined, maxDecimals: number = 2): string {
  if (val === null || val === undefined || val === '') return '0';
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(/,/g, ''));
  if (isNaN(num)) return '0';
  return num.toLocaleString('en-US', {
    maximumFractionDigits: maxDecimals,
  });
}
