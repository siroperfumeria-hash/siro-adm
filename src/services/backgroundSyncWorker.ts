import { getStorageMode, StorageMode, sanitizeForFirestore } from '../lib/storageService';
import { authHeaders, hasActiveSession } from '../utils/safeFetch';

export type SyncOperationType = 'UPSERT' | 'DELETE';

export interface SyncMutation {
  id: string;
  collectionName: string;
  operation: SyncOperationType;
  docId: string;
  data?: any;
  timestamp: number;
  retries: number;
  error?: string;
}

export interface SyncWorkerStatus {
  status: 'idle' | 'syncing' | 'offline' | 'error';
  isOnline: boolean;
  pendingCount: number;
  lastSyncedAt: Date | null;
  totalSyncedCount: number;
  failedCount: number;
  lastError: string | null;
  mode: StorageMode;
}

const QUEUE_STORAGE_KEY = 'erp_sync_mutation_queue_v1';
const STATS_STORAGE_KEY = 'erp_sync_worker_stats_v1';
const BATCH_SIZE = 250;
const MAX_RETRIES = 5;
const DEBOUNCE_FLUSH_MS = 600;
const HEARTBEAT_INTERVAL_MS = 15000;
const REMOTE_POLL_INTERVAL_MS = 30000;

class BackgroundSyncWorker {
  private queue: SyncMutation[] = [];
  private isProcessing: boolean = false;
  private isOnline: boolean = typeof navigator !== 'undefined' ? navigator.onLine : true;
  private debounceTimer: any = null;
  private heartbeatTimer: any = null;
  private lastSyncedAt: Date | null = null;
  private totalSyncedCount: number = 0;
  private failedCount: number = 0;
  private lastError: string | null = null;

  // Listeners for UI state
  private statusListeners: Set<(status: SyncWorkerStatus) => void> = new Set();
  private remoteUpdateListeners: Set<(collectionName: string, items: any[]) => void> = new Set();

  // Active remote polling coalesced into a single batched /api/sync/collections call
  private watchedCollections: Set<string> = new Set();
  private pendingInitialBatch: Set<string> = new Set();
  private initialBatchTimer: any = null;
  private remotePollTimer: any = null;
  private isPullingRemote: boolean = false;
  private batchEndpointSupported: boolean = true;
  // Cache of previous snapshots to detect local diffs
  private stateSnapshots: Map<string, Map<string, string>> = new Map();

  constructor() {
    this.loadState();
    this.initEventListeners();
    this.startHeartbeat();
  }

  // -------------------------------------------------------------
  // INITIALIZATION & PERSISTENCE
  // -------------------------------------------------------------
  private loadState() {
    try {
      const savedQueue = localStorage.getItem(QUEUE_STORAGE_KEY);
      if (savedQueue) {
        const parsed = JSON.parse(savedQueue);
        if (Array.isArray(parsed)) {
          const valid = parsed.filter(m => (m.retries || 0) < MAX_RETRIES);
          this.queue = valid.map(m => ({
            ...m,
            data: m.data ? sanitizeForFirestore(m.data) : undefined,
            error: undefined
          }));
          try {
            localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(this.queue));
          } catch {}
        }
      }
    } catch {
      this.queue = [];
    }

    try {
      const savedStats = localStorage.getItem(STATS_STORAGE_KEY);
      if (savedStats) {
        const stats = JSON.parse(savedStats);
        this.lastSyncedAt = stats.lastSyncedAt ? new Date(stats.lastSyncedAt) : null;
        this.totalSyncedCount = stats.totalSyncedCount || 0;
      }
    } catch {}
  }

  private saveQueue() {
    try {
      localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(this.queue));
    } catch (e) {
      console.warn('BackgroundSyncWorker: No se pudo persistir la cola en localStorage:', e);
    }
    this.notifyStatusListeners();
  }

  private saveStats() {
    try {
      localStorage.setItem(STATS_STORAGE_KEY, JSON.stringify({
        lastSyncedAt: this.lastSyncedAt?.toISOString() || null,
        totalSyncedCount: this.totalSyncedCount
      }));
    } catch {}
  }

  private initEventListeners() {
    if (typeof window === 'undefined') return;

    window.addEventListener('online', () => {
      this.isOnline = true;
      this.lastError = null;
      this.notifyStatusListeners();
      this.triggerDebouncedFlush(100);
    });

    window.addEventListener('offline', () => {
      this.isOnline = false;
      this.notifyStatusListeners();
    });

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.isOnline) {
        this.triggerDebouncedFlush(300);
      } else if (document.visibilityState === 'hidden' && this.queue.length > 0) {
        this.flushOnUnload();
      }
    });

    window.addEventListener('pagehide', () => {
      this.flushOnUnload();
    });

    window.addEventListener('beforeunload', () => {
      this.flushOnUnload();
    });
  }

  /**
   * Envía mutaciones pendientes con `keepalive: true` al cerrar o recargar la pestaña,
   * garantizando que los cambios recientes no queden atrapados en localStorage en Vercel.
   */
  private flushOnUnload(): void {
    const mode = getStorageMode();
    if (mode === 'local' || !this.isOnline || this.queue.length === 0 || !hasActiveSession()) {
      return;
    }
    try {
      const batchItems = this.queue.slice(0, 50);
      const mutationsPayload = batchItems.map(mutation => ({
        id: mutation.id,
        collectionName: mutation.collectionName,
        operation: mutation.operation,
        docId: mutation.docId,
        data:
          mutation.operation === 'UPSERT'
            ? sanitizeForFirestore({
                ...(mutation.data || {}),
                _lastModified: mutation.timestamp || Date.now()
              })
            : undefined
      }));
      const body = JSON.stringify({ mutations: mutationsPayload });
      // El límite estándar de keepalive en navegadores es ~64 KB
      if (body.length > 58_000) return;

      void fetch('/api/sync/batch', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        cache: 'no-store',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body
      }).catch(() => {});
    } catch {
      // Silencioso al descargar la pestaña; la cola persiste en localStorage para reintento
    }
  }

  private startHeartbeat() {
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.heartbeatTimer = setInterval(() => {
      if (this.isOnline && this.queue.length > 0 && !this.isProcessing) {
        this.processQueue();
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  // -------------------------------------------------------------
  // CHANGE DETECTION & MUTATION QUEUING
  // -------------------------------------------------------------

  public queueMutation(
    collectionName: string,
    operation: SyncOperationType,
    docId: string,
    data?: any
  ): void {
    const stringId = String(docId);
    if (!stringId) return;

    const existingIndex = this.queue.findIndex(
      m => m.collectionName === collectionName && m.docId === stringId
    );

    const now = Date.now();
    const cleanData = data ? sanitizeForFirestore(data) : undefined;
    const mutationData = cleanData ? { ...cleanData, _lastModified: now } : undefined;

    if (existingIndex >= 0) {
      const existing = this.queue[existingIndex];
      if (operation === 'DELETE') {
        this.queue[existingIndex] = {
          ...existing,
          operation: 'DELETE',
          data: undefined,
          timestamp: now
        };
      } else {
        this.queue[existingIndex] = {
          ...existing,
          operation: 'UPSERT',
          data: mutationData,
          timestamp: now
        };
      }
    } else {
      this.queue.push({
        id: `mut_${now}_${Math.random().toString(36).substring(2, 9)}`,
        collectionName,
        operation,
        docId: stringId,
        data: mutationData,
        timestamp: now,
        retries: 0
      });
    }

    this.saveQueue();
    this.triggerDebouncedFlush();
  }

  public observeStateChange<T extends { id: string | number }>(
    collectionName: string,
    currentItems: T[]
  ): void {
    const currentMap = new Map<string, string>();
    const currentItemMap = new Map<string, T>();

    for (const item of currentItems) {
      if (!item || !item.id) continue;
      const idStr = String(item.id);
      const fingerprint = JSON.stringify(item);
      currentMap.set(idStr, fingerprint);
      currentItemMap.set(idStr, item);
    }

    const prevMap = this.stateSnapshots.get(collectionName);

    if (!prevMap) {
      this.stateSnapshots.set(collectionName, currentMap);
      return;
    }

    currentMap.forEach((fingerprint, idStr) => {
      const prevFingerprint = prevMap.get(idStr);
      if (!prevFingerprint) {
        this.queueMutation(collectionName, 'UPSERT', idStr, currentItemMap.get(idStr));
      } else if (prevFingerprint !== fingerprint) {
        this.queueMutation(collectionName, 'UPSERT', idStr, currentItemMap.get(idStr));
      }
    });

    prevMap.forEach((_, idStr) => {
      if (!currentMap.has(idStr)) {
        this.queueMutation(collectionName, 'DELETE', idStr);
      }
    });

    this.stateSnapshots.set(collectionName, currentMap);
  }

  public getPendingDocIds(collectionName: string): Set<string> {
    const ids = new Set<string>();
    for (const m of this.queue) {
      if (m.collectionName === collectionName && m.operation === 'UPSERT') {
        ids.add(String(m.docId));
      }
    }
    return ids;
  }

  public getPendingDeleteIds(collectionName: string): Set<string> {
    const ids = new Set<string>();
    for (const m of this.queue) {
      if (m.collectionName === collectionName && m.operation === 'DELETE') {
        ids.add(String(m.docId));
      }
    }
    return ids;
  }

  public syncSnapshotFromRemote<T extends { id: string | number }>(
    collectionName: string,
    items: T[]
  ): void {
    const nextMap = new Map<string, string>();
    for (const item of items) {
      if (!item || !item.id) continue;
      nextMap.set(String(item.id), JSON.stringify(item));
    }
    this.stateSnapshots.set(collectionName, nextMap);
  }

  // -------------------------------------------------------------
  // QUEUE PROCESSING & AUTHENTICATED BACKEND SYNCHRONIZATION
  // -------------------------------------------------------------

  private triggerDebouncedFlush(delayMs: number = DEBOUNCE_FLUSH_MS) {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      this.processQueue();
    }, delayMs);
  }

  public async forceSyncNow(): Promise<{ synced: number; remaining: number }> {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    return await this.processQueue();
  }

  private async processQueue(): Promise<{ synced: number; remaining: number }> {
    const mode = getStorageMode();
    // No sincronizar con nube si está en modo exclusivo local
    if (mode === 'local') {
      this.notifyStatusListeners();
      return { synced: 0, remaining: this.queue.length };
    }

    // Si está offline o aún no existe sesión activa, conservar cola intacta sin quemar reintentos
    if (!this.isOnline || this.queue.length === 0 || this.isProcessing || !hasActiveSession()) {
      this.notifyStatusListeners();
      return { synced: 0, remaining: this.queue.length };
    }

    this.isProcessing = true;
    this.lastError = null;
    this.notifyStatusListeners();

    let batchSynced = 0;

    try {
      const batchItems = this.queue.slice(0, BATCH_SIZE);
      const mutationsPayload = batchItems.map(mutation => ({
        id: mutation.id,
        collectionName: mutation.collectionName,
        operation: mutation.operation,
        docId: mutation.docId,
        data:
          mutation.operation === 'UPSERT'
            ? sanitizeForFirestore({
                ...(mutation.data || {}),
                _lastModified: mutation.timestamp || Date.now()
              })
            : undefined
      }));

      const res = await fetch('/api/sync/batch', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ mutations: mutationsPayload })
      });

      if (res.status === 401) {
        // Sesión expirada o no iniciada: mantener cola segura para sincronizar al autenticar
        this.lastError = 'Sesión requerida para sincronizar en nube.';
        this.notifyStatusListeners();
        return { synced: 0, remaining: this.queue.length };
      }

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.error || `Error HTTP ${res.status} al sincronizar`);
      }

      const syncedIds = new Set<string>(Array.isArray(data?.syncedIds) ? data.syncedIds : []);
      const failedList: Array<{ id?: string; error?: string }> = Array.isArray(data?.failed) ? data.failed : [];
      const failedMap = new Map<string, string>();
      failedList.forEach(f => {
        if (f?.id) failedMap.set(String(f.id), f.error || 'Error al sincronizar');
      });

      if (syncedIds.size > 0) {
        this.queue = this.queue.filter(m => !syncedIds.has(m.id));
        batchSynced = syncedIds.size;
        this.totalSyncedCount += batchSynced;
        this.lastSyncedAt = new Date();
        this.saveStats();
      }

      if (failedMap.size > 0) {
        this.queue.forEach(m => {
          if (failedMap.has(m.id)) {
            m.retries++;
            m.error = failedMap.get(m.id);
          }
        });
      }

      const deadItems = this.queue.filter(m => m.retries >= MAX_RETRIES);
      if (deadItems.length > 0) {
        this.failedCount += deadItems.length;
        this.queue = this.queue.filter(m => m.retries < MAX_RETRIES);
      }

      this.saveQueue();
    } catch (err: any) {
      this.lastError = err?.message || 'Error de red al sincronizar con servidor';

      // En Electron / modo offline sin servidor alcanzable, no incrementar retries por fallos de red transitorios
      const isNetworkDown =
        err instanceof TypeError ||
        (typeof navigator !== 'undefined' && !navigator.onLine);

      if (!isNetworkDown) {
        const attempted = this.queue.slice(0, BATCH_SIZE);
        attempted.forEach(m => {
          m.retries++;
          m.error = this.lastError || undefined;
        });
        const deadItems = this.queue.filter(m => m.retries >= MAX_RETRIES);
        if (deadItems.length > 0) {
          this.failedCount += deadItems.length;
        }
        this.queue = this.queue.filter(m => m.retries < MAX_RETRIES);
        this.saveQueue();
      }
    } finally {
      this.isProcessing = false;
      this.notifyStatusListeners();

      if (this.queue.length > 0 && !this.lastError && this.isOnline && hasActiveSession()) {
        setTimeout(() => this.processQueue(), 200);
      }
    }

    return { synced: batchSynced, remaining: this.queue.length };
  }

  // -------------------------------------------------------------
  // POLLING BIDIRECCIONAL AUTENTICADO (BACKEND -> LOCAL)
  // -------------------------------------------------------------

  private dispatchRemoteItems(collectionName: string, remoteItems: any[]): void {
    this.remoteUpdateListeners.forEach(listener => {
      try {
        listener(collectionName, remoteItems);
      } catch (err) {
        console.warn(`Error en listener remoto para ${collectionName}:`, err);
      }
    });
  }

  private async pullSingleCollectionFallback(collectionName: string): Promise<void> {
    try {
      const res = await fetch(`/api/sync/collection/${encodeURIComponent(collectionName)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: authHeaders({ 'Cache-Control': 'no-cache' })
      });
      if (!res.ok) return;
      const data = await res.json().catch(() => null);
      const remoteItems = Array.isArray(data?.items) ? data.items : null;
      if (remoteItems) {
        this.dispatchRemoteItems(collectionName, remoteItems);
      }
    } catch {
      // Silencioso en modo offline / Electron standalone
    }
  }

  private async pullCollectionsBatch(collectionNames: string[]): Promise<void> {
    if (collectionNames.length === 0) return;
    if (getStorageMode() === 'local' || !this.isOnline || !hasActiveSession()) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (this.isPullingRemote) return;

    this.isPullingRemote = true;
    try {
      if (this.batchEndpointSupported && collectionNames.length > 1) {
        const res = await fetch(`/api/sync/collections?names=${encodeURIComponent(collectionNames.join(','))}`, {
          credentials: 'same-origin',
          cache: 'no-store',
          headers: authHeaders({ 'Cache-Control': 'no-cache' })
        });

        if (res.status === 404) {
          this.batchEndpointSupported = false;
        } else if (res.ok) {
          const data = await res.json().catch(() => null);
          const map = data?.collections;
          if (map && typeof map === 'object') {
            for (const colName of collectionNames) {
              const items = map[colName];
              if (Array.isArray(items)) {
                this.dispatchRemoteItems(colName, items);
              }
            }
          }
          return;
        } else {
          return;
        }
      }

      // Fallback acotado (máx. 3 en paralelo) para 1 sola colección o servidor legacy
      const CHUNK = 3;
      for (let i = 0; i < collectionNames.length; i += CHUNK) {
        await Promise.allSettled(
          collectionNames.slice(i, i + CHUNK).map(name => this.pullSingleCollectionFallback(name))
        );
      }
    } catch {
      // Silencioso en modo offline / Electron standalone
    } finally {
      this.isPullingRemote = false;
    }
  }

  private ensureRemotePollTimer(): void {
    if (this.remotePollTimer || this.watchedCollections.size === 0) return;
    this.remotePollTimer = setInterval(() => {
      if (this.watchedCollections.size === 0) return;
      void this.pullCollectionsBatch(Array.from(this.watchedCollections));
    }, REMOTE_POLL_INTERVAL_MS);
  }

  public watchRemoteCollection(collectionName: string): void {
    if (this.watchedCollections.has(collectionName)) return;

    this.watchedCollections.add(collectionName);
    this.pendingInitialBatch.add(collectionName);
    this.ensureRemotePollTimer();

    if (this.initialBatchTimer) clearTimeout(this.initialBatchTimer);
    this.initialBatchTimer = setTimeout(() => {
      this.initialBatchTimer = null;
      const batch = Array.from(this.pendingInitialBatch);
      this.pendingInitialBatch.clear();
      if (batch.length > 0) {
        void this.pullCollectionsBatch(batch);
      }
    }, 35);
  }

  public async pullAllWatchedNow(): Promise<void> {
    if (getStorageMode() === 'local' || !this.isOnline || !hasActiveSession()) return;
    const names = Array.from(this.watchedCollections);
    if (names.length === 0) return;
    await this.pullCollectionsBatch(names);
  }

  public unwatchAll(): void {
    if (this.initialBatchTimer) {
      clearTimeout(this.initialBatchTimer);
      this.initialBatchTimer = null;
    }
    if (this.remotePollTimer) {
      clearInterval(this.remotePollTimer);
      this.remotePollTimer = null;
    }
    this.pendingInitialBatch.clear();
    this.watchedCollections.clear();
  }

  // -------------------------------------------------------------
  // STATUS & SUBSCRIPTION HOOKS
  // -------------------------------------------------------------

  public getStatus(): SyncWorkerStatus {
    const mode = getStorageMode();
    let currentStatus: SyncWorkerStatus['status'] = 'idle';

    if (!this.isOnline) {
      currentStatus = 'offline';
    } else if (this.isProcessing) {
      currentStatus = 'syncing';
    } else if (this.lastError) {
      currentStatus = 'error';
    }

    return {
      status: currentStatus,
      isOnline: this.isOnline,
      pendingCount: this.queue.length,
      lastSyncedAt: this.lastSyncedAt,
      totalSyncedCount: this.totalSyncedCount,
      failedCount: this.failedCount,
      lastError: this.lastError,
      mode
    };
  }

  public subscribeStatus(listener: (status: SyncWorkerStatus) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.getStatus());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  public subscribeRemoteUpdates(
    listener: (collectionName: string, items: any[]) => void
  ): () => void {
    this.remoteUpdateListeners.add(listener);
    return () => {
      this.remoteUpdateListeners.delete(listener);
    };
  }

  private notifyStatusListeners() {
    const status = this.getStatus();
    this.statusListeners.forEach(l => {
      try {
        l(status);
      } catch {}
    });
  }

  public clearPendingQueue(): void {
    this.queue = [];
    this.saveQueue();
  }
}

export const syncWorker = new BackgroundSyncWorker();
