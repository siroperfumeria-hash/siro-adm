import { syncWorker } from '../services/backgroundSyncWorker';
import { sqliteSyncEngine } from '../services/sqliteSyncService';
import { accountingEngine } from '../services/accountingEngine';
import { authHeaders, hasActiveSession } from '../utils/safeFetch';

export type StorageMode = 'hybrid' | 'local' | 'cloud';

export interface StorageStatus {
  mode: StorageMode;
  online: boolean;
  lastSynced: Date | null;
  syncing: boolean;
  error: string | null;
}

const STORAGE_MODE_KEY = 'erp_storage_mode';

export function getStorageMode(): StorageMode {
  try {
    const saved = localStorage.getItem(STORAGE_MODE_KEY);
    if (saved === 'local' || saved === 'cloud' || saved === 'hybrid') {
      return saved as StorageMode;
    }
  } catch {}
  return 'hybrid'; // Default to Hybrid (Local + Authenticated Backend Cloud Sync)
}

export function setStorageMode(mode: StorageMode) {
  try {
    localStorage.setItem(STORAGE_MODE_KEY, mode);
  } catch {}
}

// Local Storage Helper
export function getLocalData<T>(key: string, defaultValue: T): T {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : defaultValue;
  } catch {
    return defaultValue;
  }
}

export function setLocalData<T>(key: string, value: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (e) {
    console.error(`Error writing local key ${key}:`, e);
  }
}

// Authenticated Backend Sync Helper for a collection (replaces direct client Firestore onSnapshot)
export function subscribeToCollection<T extends { id: string }>(
  collectionName: string,
  onUpdate: (data: T[]) => void,
  onError?: (err: Error) => void
) {
  let active = true;

  const pullCollection = async () => {
    if (!active || getStorageMode() === 'local' || !hasActiveSession()) return;
    try {
      const items = await fetchAllFromCloud<T>(collectionName);
      if (active && Array.isArray(items)) {
        onUpdate(items);
      }
    } catch (err: any) {
      if (onError) onError(err instanceof Error ? err : new Error(String(err)));
    }
  };

  void pullCollection();
  const timer = setInterval(pullCollection, 30000);

  return () => {
    active = false;
    clearInterval(timer);
  };
}

// Save single item to local SQLite and queue for authenticated backend sync
export async function saveItemToCloud<T extends { id: string | number }>(
  collectionName: string,
  item: T
): Promise<boolean> {
  const cleanItem = sanitizeForFirestore(item);
  // Always persist to local SQLite (in browser / Electron)
  if (typeof window !== 'undefined') {
    sqliteSyncEngine.saveRecord(collectionName, String(item.id), cleanItem).catch(() => {});
  }

  if (getStorageMode() === 'local') return true;
  syncWorker.queueMutation(collectionName, 'UPSERT', String(item.id), cleanItem);
  return true;
}

// Delete item from local SQLite and queue for authenticated backend sync
export async function deleteItemFromCloud(
  collectionName: string,
  id: string | number
): Promise<boolean> {
  // Delete from local SQLite (in browser / Electron)
  if (typeof window !== 'undefined') {
    sqliteSyncEngine.deleteRecord(collectionName, String(id)).catch(() => {});
  }

  if (getStorageMode() === 'local') return true;
  syncWorker.queueMutation(collectionName, 'DELETE', String(id));
  return true;
}

/**
 * Recursively cleans and strips all undefined values from an object or array.
 * Firebase Firestore throws "Unsupported field value: undefined" if any field is undefined.
 */
export function sanitizeForFirestore<T>(data: T): T {
  if (data === null || data === undefined) return null as any;
  if (typeof data !== 'object') return data;
  if (data instanceof Date) return data as any;

  try {
    const jsonStr = JSON.stringify(data, (_key, val) => {
      if (val === undefined || typeof val === 'function' || typeof val === 'symbol') {
        return undefined; // Stripped by JSON.stringify
      }
      return val;
    });
    if (jsonStr !== undefined) {
      const parsed = JSON.parse(jsonStr);
      // Extra safety check for arrays
      if (Array.isArray(parsed)) {
        return parsed.filter((x: any) => x !== undefined && x !== null) as any;
      }
      return parsed;
    }
  } catch {}

  if (Array.isArray(data)) {
    return (data as any[])
      .filter((item) => item !== undefined && typeof item !== 'function')
      .map((item) => sanitizeForFirestore(item)) as any;
  }

  const cleaned: Record<string, any> = {};
  for (const [key, val] of Object.entries(data as Record<string, any>)) {
    if (val !== undefined && typeof val !== 'function' && typeof val !== 'symbol') {
      const cleanedVal = sanitizeForFirestore(val);
      if (cleanedVal !== undefined) {
        cleaned[key] = cleanedVal;
      }
    }
  }
  return cleaned as T;
}

// Bulk sync items from Local to Cloud via authenticated /api/sync/batch
export async function syncAllLocalToCloud(
  collectionName: string,
  items: Array<{ id: string }>
): Promise<number> {
  if (!items || items.length === 0) return 0;
  if (getStorageMode() === 'local' || !hasActiveSession()) return 0;

  try {
    let totalSynced = 0;
    const CHUNK_SIZE = 200;

    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
      const chunk = items.slice(i, i + CHUNK_SIZE).filter(it => it && it.id);
      if (chunk.length === 0) continue;

      const mutations = chunk.map((item, idx) => ({
        id: `bulk_${collectionName}_${i + idx}`,
        collectionName,
        operation: 'UPSERT',
        docId: String(item.id),
        data: sanitizeForFirestore(item)
      }));

      const res = await fetch('/api/sync/batch', {
        method: 'POST',
        credentials: 'same-origin',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ mutations })
      });

      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }

      const data = await res.json().catch(() => null);
      totalSynced += Number(data?.syncedCount || 0);
    }

    return totalSynced;
  } catch (e) {
    console.warn(`Error bulk syncing '${collectionName}' via backend API:`, e);
    return 0;
  }
}

// Bulk fetch items from Cloud to Local via authenticated /api/sync/collection/:name
export async function fetchAllFromCloud<T extends { id: string }>(
  collectionName: string
): Promise<T[]> {
  if (getStorageMode() === 'local' || !hasActiveSession()) return [];
  try {
    const res = await fetch(`/api/sync/collection/${encodeURIComponent(collectionName)}`, {
      credentials: 'same-origin',
      headers: authHeaders()
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    return Array.isArray(data?.items) ? (data.items as T[]) : [];
  } catch (e) {
    console.warn(`Error fetching cloud items for '${collectionName}':`, e);
    return [];
  }
}

// Vaciar por completo todas las colecciones vía endpoint administrativo y reiniciar almacenamiento local
export async function clearEntireCloudAndLocalDatabase(): Promise<{ totalDeleted: number; collections: string[] }> {
  const collectionsToClear = [
    'productos',
    'clientes',
    'ventas',
    'proveedores',
    'compras',
    'ordenes_compra',
    'notas_credito_debito',
    'movimientos_inventario',
    'ajustes_inventario',
    'auditoria',
    'movimientos_financieros',
    'periodos_contables',
    'retenciones_tributarias',
    'pos_settings',
    'items'
  ];

  let totalDeleted = 0;
  try {
    const res = await fetch('/api/sistema/limpiar-datos', {
      method: 'POST',
      headers: authHeaders()
    });
    if (res.ok) {
      totalDeleted = collectionsToClear.length;
    }
  } catch (err) {
    console.warn('Aviso al invocar endpoint del servidor /api/sistema/limpiar-datos:', err);
  }

  // Limpiar libro contable en memoria y caché local
  try {
    accountingEngine.clearAllData();
  } catch (err) {
    console.warn('Aviso al limpiar motor contable:', err);
  }

  // Limpiar cola del worker
  syncWorker.clearPendingQueue();

  // Limpiar llaves locales de datos
  const localKeys = [
    'pos_products',
    'pos_clients',
    'pos_suppliers',
    'pos_purchases',
    'pos_purchase_orders',
    'pos_invoices',
    'pos_credit_debit_notes',
    'pos_temporary_sales',
    'inv_movements',
    'inv_adjustments',
    'inv_subcategories',
    'erp_cash_register_state_v1',
    'erp_bank_reconciliations_v1',
    'erp_asientos_contables_v2',
    'erp_auditoria_contable_v2'
  ];

  localKeys.forEach((k) => {
    try {
      localStorage.setItem(k, JSON.stringify([]));
    } catch {}
  });

  return { totalDeleted, collections: collectionsToClear };
}
