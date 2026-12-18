import { Product, RegimenFiscalERP } from '../types';
export type { RegimenFiscalERP };

/**
 * Indica si la empresa opera en modalidad Multi-Sucursal según Parámetros Generales.
 */
export function isMultiSucursalEnabled(params?: any): boolean {
  let cfg = params;
  if (!cfg && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem('erp_parametros_generales');
      if (raw) cfg = JSON.parse(raw);
    } catch {}
  }
  if (!cfg || typeof cfg !== 'object') return false;
  if (typeof cfg.esMultiSucursal === 'boolean') return cfg.esMultiSucursal;
  return Array.isArray(cfg.sucursales) && cfg.sucursales.length > 1;
}

/**
 * Obtiene las sucursales reales configuradas en el sistema (Parámetros Generales).
 * Si la empresa NO es multi-sucursal, retorna únicamente la Casa Matriz.
 */
export function getSystemBranches(): string[] {
  const branches: string[] = [];

  try {
    const raw = localStorage.getItem('erp_parametros_generales');
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.sucursales) && parsed.sucursales.length > 0) {
        const multi = typeof parsed.esMultiSucursal === 'boolean'
          ? parsed.esMultiSucursal
          : parsed.sucursales.length > 1;
        const source = multi ? parsed.sucursales : [parsed.sucursales[0]];
        source.forEach((s: any) => {
          const name = s?.nombre || s?.sucursalNombre || s?.codigo;
          if (name && typeof name === 'string' && name.trim()) {
            branches.push(name.trim());
          }
        });
      }
    }
  } catch {}

  const unique = Array.from(new Set(branches));
  return unique.length > 0 ? unique : ['Casa Matriz Managua'];
}

/**
 * Obtiene las bodegas reales configuradas en el sistema (Inventario y Parámetros).
 * Si se indica una sucursal y la empresa es multi-sucursal, prioriza las bodegas asignadas a esa sucursal.
 */
export function getSystemWarehouses(products?: Product[], branchNameOrCode?: string): string[] {
  const warehouses: string[] = [];

  // 1. Si se solicitó por sucursal específica en modo multi-sucursal
  if (branchNameOrCode && typeof localStorage !== 'undefined') {
    try {
      const paramsRaw = localStorage.getItem('erp_parametros_generales');
      if (paramsRaw) {
        const parsed = JSON.parse(paramsRaw);
        const multi = isMultiSucursalEnabled(parsed);
        if (multi && Array.isArray(parsed.sucursales)) {
          const target = branchNameOrCode.trim().toLowerCase();
          const match = parsed.sucursales.find((s: any) =>
            String(s?.nombre || '').trim().toLowerCase() === target ||
            String(s?.codigo || '').trim().toLowerCase() === target
          );
          if (match) {
            const assignedCodes: string[] = Array.isArray(match.bodegasAsignadas) && match.bodegasAsignadas.length > 0
              ? match.bodegasAsignadas
              : String(match.bodegaAsociada || '')
                  .split(',')
                  .map((v: string) => v.trim())
                  .filter(Boolean);
            const allBodegas: any[] = Array.isArray(parsed.bodegas) ? parsed.bodegas : [];
            assignedCodes.forEach(code => {
              const found = allBodegas.find(b => String(b?.codigo || '').trim() === code);
              warehouses.push(found?.nombre ? String(found.nombre).trim() : code);
            });
            if (warehouses.length > 0) {
              return Array.from(new Set(warehouses));
            }
          }
        }
      }
    } catch {}
  }

  // 2. Desde Parámetros Generales (erp_parametros_generales)
  try {
    const paramsRaw = localStorage.getItem('erp_parametros_generales');
    if (paramsRaw) {
      const parsed = JSON.parse(paramsRaw);
      if (Array.isArray(parsed.bodegas) && parsed.bodegas.length > 0) {
        parsed.forEach((b: any) => {
          if (b.nombre && typeof b.nombre === 'string') {
            warehouses.push(b.nombre.trim());
          }
        });
      }
    }
  } catch {}

  // 3. Desde el módulo de Inventario (inv_bodegas)
  try {
    const invBodegasRaw = localStorage.getItem('inv_bodegas');
    if (invBodegasRaw) {
      const parsed = JSON.parse(invBodegasRaw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        parsed.forEach((b: any) => {
          if (b.status !== 'Inactiva' && b.name && typeof b.name === 'string') {
            warehouses.push(b.name.trim());
          }
        });
      }
    }
  } catch {}

  // 4. Desde productos existentes en el catálogo
  if (Array.isArray(products)) {
    products.forEach((p) => {
      if (p.bodega && typeof p.bodega === 'string' && p.bodega.trim()) {
        warehouses.push(p.bodega.trim());
      }
    });
  }

  const unique = Array.from(new Set(warehouses));
  return unique.length > 0 ? unique : ['Bodega Principal'];
}

/**
 * Obtiene los usuarios reales dados de alta en el sistema (Usuarios y Usuario en sesión).
 * Retorna únicamente el personal activo del sistema, sin nombres genéricos o ficticios.
 */
export function getSystemReceivers(): string[] {
  const receivers: string[] = [];

  // 1. Usuario activo en sesión
  try {
    const currUserRaw = localStorage.getItem('erp_current_user');
    if (currUserRaw) {
      const curr = JSON.parse(currUserRaw);
      if (curr && (curr.name || curr.username)) {
        const displayName = curr.name || curr.username;
        const label = curr.role ? `${displayName} (${curr.role})` : displayName;
        receivers.push(label);
      }
    }
  } catch {}

  // 2. Usuarios registrados en el sistema (erp_system_users)
  try {
    const usersRaw = localStorage.getItem('erp_system_users');
    if (usersRaw) {
      const parsed = JSON.parse(usersRaw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        parsed.forEach((u: any) => {
          if (u.status !== 'Inactivo' && (u.name || u.username)) {
            const displayName = u.name || u.username;
            const label = u.role ? `${displayName} (${u.role})` : displayName;
            if (!receivers.includes(label)) {
              receivers.push(label);
            }
          }
        });
      }
    }
  } catch {}

  const unique = Array.from(new Set(receivers));
  return unique.length > 0 ? unique : ['Usuario Administrador'];
}

export const CUOTA_FIJA_LEYENDA_LEGAL =
  'Contribuyente del Régimen Simplificado de Cuota Fija — No traslada IVA';

/**
 * Esta versión del ERP opera exclusivamente bajo Régimen Simplificado de Cuota Fija (Ley N.° 822 Arts. 245–259).
 */
export function isRegimenSimplificado(_params?: any): boolean {
  return true;
}

/**
 * Retorna siempre 'CUOTA_FIJA' como régimen fiscal único del sistema.
 */
export function getRegimenFiscalERP(_params?: any): RegimenFiscalERP {
  return 'CUOTA_FIJA';
}

/**
 * Retorna 'CuotaFija' para compatibilidad con componentes heredados.
 */
export function getActiveRegimenFiscal(_params?: any): 'CuotaFija' {
  return 'CuotaFija';
}

export interface OperationalBankAccountOption {
  id: string;
  codigo: string;
  nombre: string;
  banco: string;
  numeroCuenta: string;
  tipoCuenta?: string;
  titular?: string;
  moneda: string;
  estado?: string;
  saldo: number;
}

const mapRawBankAccount = (acc: any, idx: number): OperationalBankAccountOption => {
  const id = String(acc.id ?? acc.codigo ?? `banco-${idx + 1}`).trim();
  const banco = String(acc.banco || acc.nombre || 'Banco').trim();
  const numeroCuenta = String(acc.numeroCuenta || '').trim();
  const tipoCuenta = String(acc.tipoCuenta || 'Cuenta Corriente').trim();
  const titular = String(acc.titular || '').trim();
  const moneda = String(acc.moneda || 'NIO').trim().toUpperCase() === 'USD' ? 'USD' : 'NIO';
  const estado = String(acc.estado || 'Activa').toLowerCase() === 'inactiva' ? 'Inactiva' : 'Activa';
  const nombre = numeroCuenta ? `${banco} — ${numeroCuenta} (${moneda})` : `${banco} (${moneda})`;
  return {
    id,
    codigo: id,
    nombre,
    banco,
    numeroCuenta,
    tipoCuenta,
    titular,
    moneda,
    estado,
    saldo: Number(acc.saldo || 0),
  };
};

/**
 * Obtiene todas las cuentas bancarias registradas en el módulo de Bancos (activas e inactivas).
 */
export function getAllStoredBankAccounts(): OperationalBankAccountOption[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem('erp_cuentas_bancarias');
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(Boolean).map(mapRawBankAccount);
  } catch {
    return [];
  }
}

/**
 * Persiste las cuentas bancarias en localStorage y notifica a todos los módulos del sistema.
 */
export function saveStoredBankAccounts(accounts: OperationalBankAccountOption[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem('erp_cuentas_bancarias', JSON.stringify(accounts));
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event('erp_settings_updated'));
    }
  } catch {}
}

/**
 * Obtiene las cuentas bancarias reales activas directamente del módulo de Bancos (erp_cuentas_bancarias),
 * sin depender de ningún catálogo de cuentas contables.
 */
export function getOperationalBankAccounts(): OperationalBankAccountOption[] {
  return getAllStoredBankAccounts().filter(
    (acc) => String(acc.estado || 'Activa').toLowerCase() !== 'inactiva'
  );
}

export const DEFAULT_EXCHANGE_RATE = 36.6243;

/**
 * Obtiene la tasa de cambio oficial (C$ por USD $1) configurada en Parámetros Generales.
 */
export function getSystemExchangeRate(params?: any): number {
  let cfg = params;
  if (!cfg && typeof localStorage !== 'undefined') {
    try {
      const raw =
        localStorage.getItem('erp_parametros_generales') ||
        localStorage.getItem('erp_parametros_empresa');
      if (raw) cfg = JSON.parse(raw);
    } catch {}
  }
  if (cfg && typeof cfg === 'object') {
    const candidate = Number(cfg.tipoCambio ?? cfg.tasaCambio ?? cfg.exchangeRate);
    if (Number.isFinite(candidate) && candidate > 0) {
      return candidate;
    }
  }
  return DEFAULT_EXCHANGE_RATE;
}



