import type { Database } from 'sql.js';
import { SQLITE_ACCOUNTING_DDL } from '../lib/sqliteExport';
import { getStorageMode, sanitizeForFirestore } from '../lib/storageService';
import { authHeaders, hasActiveSession } from '../utils/safeFetch';

export interface SqliteSyncStatus {
  isElectron: boolean;
  isOnline: boolean;
  pendingOutboxCount: number;
  lastSyncTime: Date | null;
  dbPath?: string;
  dbSizeBytes?: number;
  syncing: boolean;
  lastError: string | null;
}

// Interfaz para la API de Electron expuesta en el contextBridge
interface ElectronAPI {
  isElectron: boolean;
  saveSqliteFile: (buffer: ArrayBuffer | Uint8Array) => Promise<{ success: boolean; path?: string; error?: string }>;
  loadSqliteFile: () => Promise<{ success: boolean; data?: Uint8Array | null; path?: string; error?: string }>;
  getSqliteInfo: () => Promise<{ exists: boolean; path: string; directory: string; sizeBytes: number; lastModified: string | null; isElectron: boolean }>;
  openSqliteFolder: () => Promise<{ success: boolean }>;
  onTriggerSync: (cb: () => void) => void;
}

declare global {
  interface Window {
    electronAPI?: ElectronAPI;
  }
}

class SqliteSyncService {
  private db: Database | null = null;
  private SQL: any = null;
  private isInitialized = false;
  private isElectron = typeof window !== 'undefined' && Boolean(window.electronAPI?.isElectron);
  private isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private isSyncing = false;
  private lastSyncTime: Date | null = null;
  private lastError: string | null = null;
  private dbPath: string = '';
  private dbSizeBytes: number = 0;
  private statusListeners = new Set<(status: SqliteSyncStatus) => void>();
  private remotePollTimer: any = null;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => {
        this.isOnline = true;
        this.notifyStatus();
        this.flushOutboxToFirestore();
      });

      window.addEventListener('offline', () => {
        this.isOnline = false;
        this.notifyStatus();
      });

      if (window.electronAPI?.onTriggerSync) {
        window.electronAPI.onTriggerSync(() => {
          this.flushOutboxToFirestore();
        });
      }
    }
  }

  // -------------------------------------------------------------
  // INICIALIZACIÓN DE SQLITE (ELECTRON U OPCIONAL EN NAVEGADOR)
  // -------------------------------------------------------------
  public async init(): Promise<void> {
    if (this.isInitialized && this.db) return;
    if (typeof window === 'undefined') return;

    // En modo web puro (sin Electron), la persistencia oficial corre 100% contra PostgreSQL vía /api/*.
    // Evitamos cargar sql-wasm.wasm en navegador para prevenir errores de runtime y ahorro de ancho de banda.
    if (!this.isElectron) {
      this.isInitialized = true;
      this.lastError = null;
      this.notifyStatus();
      return;
    }

    try {
      let wasmBinary: ArrayBuffer | null = null;
      try {
        const localResp = await fetch('/sql-wasm.wasm');
        if (localResp.ok) {
          const contentType = localResp.headers.get('content-type') || '';
          if (!contentType.includes('text/html')) {
            wasmBinary = await localResp.arrayBuffer();
          }
        }
      } catch {
        // Sin WASM local disponible
      }

      const sqlConfig: any = {};
      if (wasmBinary) {
        sqlConfig.wasmBinary = wasmBinary;
      } else {
        sqlConfig.locateFile = () => `/sql-wasm.wasm`;
      }

      const sqlJsModule: any = await import('sql.js');
      const initSqlJs = sqlJsModule?.default || sqlJsModule;
      this.SQL = await initSqlJs(sqlConfig);

      let loadedBinary: Uint8Array | null = null;

      // 1. Intentar cargar desde el disco local vía Electron si está disponible
      if (window.electronAPI?.loadSqliteFile) {
        try {
          const res = await window.electronAPI.loadSqliteFile();
          if (res.success && res.data) {
            loadedBinary = new Uint8Array(res.data);
            this.dbPath = res.path || '';
            console.log('[SQLite Engine] Base de datos cargada desde archivo local Electron:', this.dbPath);
          }
        } catch (e) {
          console.warn('[SQLite Engine] No se pudo leer archivo de Electron:', e);
        }
      }

      // 2. Si no es Electron o no había archivo en disco, revisar almacenamiento local web
      if (!loadedBinary && typeof localStorage !== 'undefined') {
        const cachedBase64 = localStorage.getItem('erp_sqlite_binary_cache');
        if (cachedBase64) {
          try {
            const binaryString = atob(cachedBase64);
            const bytes = new Uint8Array(binaryString.length);
            for (let i = 0; i < binaryString.length; i++) {
              bytes[i] = binaryString.charCodeAt(i);
            }
            loadedBinary = bytes;
          } catch {}
        }
      }

      // 3. Instanciar la base de datos SQLite
      if (loadedBinary && loadedBinary.length > 0) {
        this.db = new this.SQL.Database(loadedBinary);
      } else {
        this.db = new this.SQL.Database();
      }

      // 4. Asegurar esquema relacional DDL y tabla de outbox
      this.ensureSchema();

      this.isInitialized = true;
      this.updateDbStats();
      this.notifyStatus();

      // 5. Iniciar sincronización de salida autenticada si hay conexión y sesión
      if (this.isOnline && hasActiveSession()) {
        this.flushOutboxToFirestore();
        this.startRealtimeCloudSubscriptions();
      }
    } catch (err: any) {
      // Fallo no bloqueante en entorno web: PostgreSQL vía API sigue siendo la fuente de verdad
      this.isInitialized = true;
      this.db = null;
      this.lastError = this.isElectron ? (err?.message || 'Error inicializando SQLite') : null;
      this.notifyStatus();
    }
  }

  // -------------------------------------------------------------
  // TABLAS Y ESQUEMA RELACIONAL
  // -------------------------------------------------------------
  private ensureSchema(): void {
    if (!this.db) return;

    try {
      this.db.run(SQLITE_ACCOUNTING_DDL);

      this.db.run(`
        CREATE TABLE IF NOT EXISTS sync_outbox (
          id TEXT PRIMARY KEY,
          collection_name TEXT NOT NULL,
          operation TEXT NOT NULL CHECK(operation IN ('UPSERT', 'DELETE')),
          doc_id TEXT NOT NULL,
          payload_json TEXT,
          created_at TEXT DEFAULT (datetime('now')),
          attempts INTEGER DEFAULT 0
        );
        CREATE INDEX IF NOT EXISTS idx_outbox_created ON sync_outbox(created_at);
      `);
    } catch (e) {
      console.error('[SQLite Engine] Error configurando tablas:', e);
    }
  }

  // -------------------------------------------------------------
  // GUARDAR CAMBIOS LOCALES EN SQLITE Y ENCOLAR PARA SYNC
  // -------------------------------------------------------------
  public async saveRecord(collectionName: string, docId: string, data: any): Promise<void> {
    await this.init();
    if (!this.db) return;

    try {
      const outboxId = `out_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      const payloadStr = JSON.stringify(data);

      this.db.run(
        `INSERT OR REPLACE INTO sync_outbox (id, collection_name, operation, doc_id, payload_json, created_at, attempts)
         VALUES (?, ?, 'UPSERT', ?, ?, datetime('now'), 0)`,
        [outboxId, collectionName, String(docId), payloadStr]
      );

      await this.persistDatabaseToStorage();

      if (this.isOnline && getStorageMode() !== 'local' && hasActiveSession()) {
        this.flushOutboxToFirestore();
      }
    } catch (err: any) {
      console.error(`[SQLite Engine] Error guardando registro en ${collectionName}:`, err);
    }
  }

  public async deleteRecord(collectionName: string, docId: string): Promise<void> {
    await this.init();
    if (!this.db) return;

    try {
      const outboxId = `out_del_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
      this.db.run(
        `INSERT OR REPLACE INTO sync_outbox (id, collection_name, operation, doc_id, payload_json, created_at, attempts)
         VALUES (?, ?, 'DELETE', ?, NULL, datetime('now'), 0)`,
        [outboxId, collectionName, String(docId)]
      );

      await this.persistDatabaseToStorage();

      if (this.isOnline && getStorageMode() !== 'local' && hasActiveSession()) {
        this.flushOutboxToFirestore();
      }
    } catch (err: any) {
      console.error(`[SQLite Engine] Error encolando eliminación en ${collectionName}:`, err);
    }
  }

  // -------------------------------------------------------------
  // SINCRONIZACIÓN LOCAL (SQLITE) -> BACKEND (/api/sync/batch) -> FIRESTORE
  // -------------------------------------------------------------
  public async flushOutboxToFirestore(): Promise<{ synced: number; remaining: number }> {
    if (!this.isOnline || !this.db || this.isSyncing || getStorageMode() === 'local' || !hasActiveSession()) {
      return { synced: 0, remaining: this.getPendingOutboxCount() };
    }

    this.isSyncing = true;
    this.notifyStatus();

    let synced = 0;
    try {
      const res = this.db.exec(
        'SELECT id, collection_name, operation, doc_id, payload_json FROM sync_outbox ORDER BY created_at ASC LIMIT 50'
      );

      if (res && res.length > 0 && res[0].values.length > 0) {
        const rows = res[0].values;
        const mutations: any[] = [];

        for (const row of rows) {
          const [outboxId, colName, op, docId, payloadJson] = row;
          try {
            const parsedData =
              op !== 'DELETE' && payloadJson
                ? sanitizeForFirestore(JSON.parse(String(payloadJson)))
                : undefined;
            mutations.push({
              id: String(outboxId),
              collectionName: String(colName),
              operation: String(op).toUpperCase(),
              docId: String(docId),
              data: parsedData
            });
          } catch {
            this.db.run('DELETE FROM sync_outbox WHERE id = ?', [outboxId]);
          }
        }

        if (mutations.length > 0) {
          const apiRes = await fetch('/api/sync/batch', {
            method: 'POST',
            credentials: 'same-origin',
            headers: authHeaders({ 'Content-Type': 'application/json' }),
            body: JSON.stringify({ mutations })
          });

          if (apiRes.status === 401) {
            this.lastError = 'Sesión requerida para sincronizar SQLite';
            return { synced: 0, remaining: this.getPendingOutboxCount() };
          }

          const data = await apiRes.json().catch(() => null);
          if (!apiRes.ok) {
            throw new Error(data?.error || `HTTP ${apiRes.status}`);
          }

          const syncedIds: string[] = Array.isArray(data?.syncedIds) ? data.syncedIds : [];
          for (const outboxId of syncedIds) {
            this.db.run('DELETE FROM sync_outbox WHERE id = ?', [outboxId]);
            synced++;
          }

          const failedList: Array<{ id?: string }> = Array.isArray(data?.failed) ? data.failed : [];
          for (const f of failedList) {
            if (f?.id) {
              this.db.run('UPDATE sync_outbox SET attempts = attempts + 1 WHERE id = ?', [f.id]);
            }
          }
        }

        if (synced > 0) {
          this.lastSyncTime = new Date();
          this.lastError = null;
          await this.persistDatabaseToStorage();
        }
      }
    } catch (err: any) {
      // En modo offline Electron, no marcar error fatal si no hay servidor alcanzable
      this.lastError = err?.message || 'Error de sincronización';
    } finally {
      this.isSyncing = false;
      this.notifyStatus();
    }

    return { synced, remaining: this.getPendingOutboxCount() };
  }

  // -------------------------------------------------------------
  // SINCRONIZACIÓN REMOTA: BACKEND -> LOCAL (SQLITE)
  // -------------------------------------------------------------
  private startRealtimeCloudSubscriptions(): void {
    if (this.remotePollTimer) return;

    const monitoredCollections = [
      'cuentas_contables'
    ];

    const pullCollections = async () => {
      if (!this.isOnline || getStorageMode() === 'local' || !hasActiveSession()) return;
      for (const colName of monitoredCollections) {
        try {
          const res = await fetch(`/api/sync/collection/${encodeURIComponent(colName)}`, {
            credentials: 'same-origin',
            headers: authHeaders()
          });
          if (!res.ok) continue;
          const data = await res.json().catch(() => null);
          const items = Array.isArray(data?.items) ? data.items : [];
          items.forEach((docItem: any) => this.ingestCloudDocToSqlite(colName, docItem));
        } catch {}
      }
    };

    void pullCollections();
    this.remotePollTimer = setInterval(pullCollections, 60000);
  }

  private ingestCloudDocToSqlite(collectionName: string, data: any): void {
    if (!this.db) return;
    try {
      if (collectionName === 'cuentas_contables' && data.codigo) {
        this.db.run(
          `INSERT OR REPLACE INTO cuentas_contables (codigo, nombre, tipo, nivel, es_cuenta_padre, saldo_debe, saldo_haber)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            String(data.codigo),
            String(data.nombre || ''),
            String(data.tipo || 'ACTIVO'),
            Number(data.nivel || 4),
            data.esCuentaPadre ? 1 : 0,
            Number(data.saldoDebe || 0),
            Number(data.saldoHaber || 0)
          ]
        );
      }
    } catch {}
  }

  // -------------------------------------------------------------
  // PERSISTENCIA DEL ARCHIVO .SQLITE
  // -------------------------------------------------------------
  private async persistDatabaseToStorage(): Promise<void> {
    if (!this.db) return;

    try {
      const binary = this.db.export();
      this.dbSizeBytes = binary.length;

      if (typeof window !== 'undefined' && window.electronAPI?.saveSqliteFile) {
        const res = await window.electronAPI.saveSqliteFile(binary);
        if (res.success && res.path) {
          this.dbPath = res.path;
        }
      }

      if (typeof localStorage !== 'undefined' && binary.length < 4 * 1024 * 1024) {
        let binaryString = '';
        for (let i = 0; i < binary.length; i++) {
          binaryString += String.fromCharCode(binary[i]);
        }
        localStorage.setItem('erp_sqlite_binary_cache', btoa(binaryString));
      }
    } catch (e) {
      console.warn('[SQLite Engine] Error guardando archivo SQLite:', e);
    }
  }

  private updateDbStats(): void {
    if (!this.db) return;
    try {
      const bin = this.db.export();
      this.dbSizeBytes = bin.length;
    } catch {}
  }

  public exportBinary(): Uint8Array | null {
    if (!this.db) return null;
    return this.db.export();
  }

  public getPendingOutboxCount(): number {
    if (!this.db) return 0;
    try {
      const res = this.db.exec('SELECT COUNT(*) FROM sync_outbox');
      if (res && res[0]?.values[0]) {
        return Number(res[0].values[0][0]);
      }
    } catch {}
    return 0;
  }

  public getStatus(): SqliteSyncStatus {
    return {
      isElectron: this.isElectron,
      isOnline: this.isOnline,
      pendingOutboxCount: this.getPendingOutboxCount(),
      lastSyncTime: this.lastSyncTime,
      dbPath: this.dbPath,
      dbSizeBytes: this.dbSizeBytes,
      syncing: this.isSyncing,
      lastError: this.lastError
    };
  }

  public subscribeStatus(listener: (status: SqliteSyncStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private notifyStatus(): void {
    const status = this.getStatus();
    this.statusListeners.forEach((fn) => fn(status));
  }
}

export const sqliteSyncEngine = new SqliteSyncService();
