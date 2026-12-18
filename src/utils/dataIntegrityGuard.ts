import type {
  Client,
  CreditDebitNote,
  InventoryAdjustment,
  InventoryMovement,
  Invoice,
  Product,
  Purchase,
  PurchaseOrder,
  Supplier,
} from '../types';

export type DiscrepancySeverity = 'warning' | 'error';

export type DiscrepancyType =
  | 'orphaned_invoice_product'
  | 'orphaned_invoice_client'
  | 'orphaned_purchase_product'
  | 'orphaned_purchase_supplier'
  | 'orphaned_purchase_order_link'
  | 'orphaned_purchase_order_product'
  | 'orphaned_purchase_order_supplier'
  | 'orphaned_purchase_order_purchase'
  | 'orphaned_credit_note_invoice'
  | 'orphaned_credit_note_product'
  | 'orphaned_movement_product'
  | 'orphaned_movement_invoice'
  | 'orphaned_movement_purchase'
  | 'orphaned_adjustment_product'
  | 'duplicate_record_id'
  | 'corrupted_storage';

export interface IntegrityDiscrepancy {
  type: DiscrepancyType;
  severity: DiscrepancySeverity;
  sourceStorageKey: string;
  sourceRecordId: string;
  sourceDocumentNumber?: string;
  targetStorageKey: string;
  missingReferenceId: string;
  message: string;
}

export interface IntegrityCheckReport {
  checkedAt: string;
  totalDiscrepancies: number;
  summaryByType: Partial<Record<DiscrepancyType, number>>;
  counts: {
    products: number;
    invoices: number;
    purchases: number;
    purchaseOrders: number;
    creditDebitNotes: number;
    clients: number;
    suppliers: number;
    inventoryMovements: number;
    inventoryAdjustments: number;
  };
  discrepancies: IntegrityDiscrepancy[];
}

export interface StorageLike {
  getItem(key: string): string | null;
}

export interface LoggerLike {
  groupCollapsed?: (...args: any[]) => void;
  groupEnd?: () => void;
  table?: (tabularData: any, properties?: string[]) => void;
  warn: (...args: any[]) => void;
  info?: (...args: any[]) => void;
}

export interface DataIntegrityGuardOptions {
  intervalMs?: number;
  initialDelayMs?: number;
  storage?: StorageLike;
  logger?: LoggerLike;
  logCleanResolution?: boolean;
}

export const INTEGRITY_STORAGE_KEYS = {
  products: 'pos_products',
  invoices: 'pos_invoices',
  purchases: 'pos_purchases',
  purchaseOrders: 'pos_purchase_orders',
  creditDebitNotes: 'pos_credit_debit_notes',
  clients: 'pos_clients',
  suppliers: 'pos_suppliers',
  inventoryMovements: 'inv_movements',
  inventoryAdjustments: 'inv_adjustments',
} as const;

const DEFAULT_INTERVAL_MS = 60_000;
const DEFAULT_INITIAL_DELAY_MS = 2_500;

function normalizeRef(val: unknown): string {
  return typeof val === 'string' || typeof val === 'number' ? String(val).trim() : '';
}

function safeReadArray<T>(
  storage: StorageLike,
  key: string,
  discrepancies: IntegrityDiscrepancy[]
): T[] {
  let raw: string | null = null;
  try {
    raw = storage.getItem(key);
  } catch (err: any) {
    discrepancies.push({
      type: 'corrupted_storage',
      severity: 'error',
      sourceStorageKey: key,
      sourceRecordId: key,
      targetStorageKey: key,
      missingReferenceId: 'storage_read_error',
      message: `No se pudo leer la clave "${key}" de localStorage: ${err?.message || 'error desconocido'}.`,
    });
    return [];
  }

  if (raw === null || raw.trim() === '') return [];

  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      discrepancies.push({
        type: 'corrupted_storage',
        severity: 'error',
        sourceStorageKey: key,
        sourceRecordId: key,
        targetStorageKey: key,
        missingReferenceId: 'expected_array',
        message: `La clave "${key}" en localStorage no contiene un arreglo válido.`,
      });
      return [];
    }
    return parsed as T[];
  } catch {
    discrepancies.push({
      type: 'corrupted_storage',
      severity: 'error',
      sourceStorageKey: key,
      sourceRecordId: key,
      targetStorageKey: key,
      missingReferenceId: 'invalid_json',
      message: `JSON corrupto detectado en localStorage["${key}"].`,
    });
    return [];
  }
}

function collectUniqueIds<T extends { id?: string }>(
  records: T[],
  storageKey: string,
  discrepancies: IntegrityDiscrepancy[]
): Set<string> {
  const seen = new Set<string>();
  for (const record of records) {
    const id = normalizeRef(record?.id);
    if (!id) continue;
    if (seen.has(id)) {
      discrepancies.push({
        type: 'duplicate_record_id',
        severity: 'error',
        sourceStorageKey: storageKey,
        sourceRecordId: id,
        targetStorageKey: storageKey,
        missingReferenceId: id,
        message: `ID duplicado "${id}" detectado dentro de "${storageKey}".`,
      });
    } else {
      seen.add(id);
    }
  }
  return seen;
}

function buildDiscrepancyFingerprint(discrepancies: IntegrityDiscrepancy[]): string {
  if (discrepancies.length === 0) return 'CLEAN';
  return discrepancies
    .map(
      d =>
        `${d.type}|${d.sourceStorageKey}|${d.sourceRecordId}|${d.targetStorageKey}|${d.missingReferenceId}`
    )
    .sort()
    .join('||');
}

/**
 * Utilidad de auditoría periódica de integridad referencial sobre el estado en localStorage.
 * Cruza IDs de facturas, compras, órdenes de compra, notas de crédito/débito, movimientos de
 * inventario y catálogo de productos para detectar registros huérfanos y registrarlos en consola.
 */
export class DataIntegrityGuard {
  private intervalHandle: ReturnType<typeof setInterval> | null = null;
  private initialTimeoutHandle: ReturnType<typeof setTimeout> | null = null;
  private lastReport: IntegrityCheckReport | null = null;
  private lastFingerprint: string | null = null;
  private readonly defaultIntervalMs: number;
  private readonly defaultInitialDelayMs: number;
  private readonly customStorage?: StorageLike;
  private readonly logger: LoggerLike;
  private readonly logCleanResolution: boolean;

  constructor(options: DataIntegrityGuardOptions = {}) {
    this.defaultIntervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.defaultInitialDelayMs = options.initialDelayMs ?? DEFAULT_INITIAL_DELAY_MS;
    this.customStorage = options.storage;
    this.logger = options.logger ?? console;
    this.logCleanResolution = options.logCleanResolution ?? true;
  }

  private resolveStorage(override?: StorageLike): StorageLike | null {
    if (override) return override;
    if (this.customStorage) return this.customStorage;
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
    return null;
  }

  /**
   * Ejecuta una inspección completa de integridad referencial en localStorage y devuelve el reporte.
   */
  public check(storageOverride?: StorageLike): IntegrityCheckReport {
    const storage = this.resolveStorage(storageOverride);
    const checkedAt = new Date().toISOString();
    const discrepancies: IntegrityDiscrepancy[] = [];

    if (!storage) {
      const emptyReport: IntegrityCheckReport = {
        checkedAt,
        totalDiscrepancies: 0,
        summaryByType: {},
        counts: {
          products: 0,
          invoices: 0,
          purchases: 0,
          purchaseOrders: 0,
          creditDebitNotes: 0,
          clients: 0,
          suppliers: 0,
          inventoryMovements: 0,
          inventoryAdjustments: 0,
        },
        discrepancies: [],
      };
      this.lastReport = emptyReport;
      return emptyReport;
    }

    const products = safeReadArray<Product>(storage, INTEGRITY_STORAGE_KEYS.products, discrepancies);
    const invoices = safeReadArray<Invoice>(storage, INTEGRITY_STORAGE_KEYS.invoices, discrepancies);
    const purchases = safeReadArray<Purchase>(storage, INTEGRITY_STORAGE_KEYS.purchases, discrepancies);
    const purchaseOrders = safeReadArray<PurchaseOrder>(storage, INTEGRITY_STORAGE_KEYS.purchaseOrders, discrepancies);
    const creditDebitNotes = safeReadArray<CreditDebitNote>(storage, INTEGRITY_STORAGE_KEYS.creditDebitNotes, discrepancies);
    const clients = safeReadArray<Client>(storage, INTEGRITY_STORAGE_KEYS.clients, discrepancies);
    const suppliers = safeReadArray<Supplier>(storage, INTEGRITY_STORAGE_KEYS.suppliers, discrepancies);
    const inventoryMovements = safeReadArray<InventoryMovement>(storage, INTEGRITY_STORAGE_KEYS.inventoryMovements, discrepancies);
    const inventoryAdjustments = safeReadArray<InventoryAdjustment>(storage, INTEGRITY_STORAGE_KEYS.inventoryAdjustments, discrepancies);

    // 1. Índices canónicos + detección de IDs duplicados
    const productIds = collectUniqueIds(products, INTEGRITY_STORAGE_KEYS.products, discrepancies);
    const invoiceIds = collectUniqueIds(invoices, INTEGRITY_STORAGE_KEYS.invoices, discrepancies);
    const purchaseIds = collectUniqueIds(purchases, INTEGRITY_STORAGE_KEYS.purchases, discrepancies);
    const purchaseOrderIds = collectUniqueIds(purchaseOrders, INTEGRITY_STORAGE_KEYS.purchaseOrders, discrepancies);
    const clientIds = collectUniqueIds(clients, INTEGRITY_STORAGE_KEYS.clients, discrepancies);
    const supplierIds = collectUniqueIds(suppliers, INTEGRITY_STORAGE_KEYS.suppliers, discrepancies);

    const invoiceRefs = new Set<string>(invoiceIds);
    for (const inv of invoices) {
      const num = normalizeRef(inv?.number);
      if (num) invoiceRefs.add(num);
    }

    const purchaseRefs = new Set<string>(purchaseIds);
    for (const pur of purchases) {
      const num = normalizeRef(pur?.number);
      if (num) purchaseRefs.add(num);
    }

    // 2. Cruce de Facturas -> Productos y Clientes
    for (const invoice of invoices) {
      const invId = normalizeRef(invoice?.id) || '(sin-id)';
      const invNum = normalizeRef(invoice?.number) || undefined;

      const clientId = normalizeRef(invoice?.client?.id);
      if (clientId && clientIds.size > 0 && !clientIds.has(clientId)) {
        discrepancies.push({
          type: 'orphaned_invoice_client',
          severity: 'warning',
          sourceStorageKey: INTEGRITY_STORAGE_KEYS.invoices,
          sourceRecordId: invId,
          sourceDocumentNumber: invNum,
          targetStorageKey: INTEGRITY_STORAGE_KEYS.clients,
          missingReferenceId: clientId,
          message: `Factura ${invNum || invId} referencia al cliente huérfano "${clientId}" ausente en pos_clients.`,
        });
      }

      const items = Array.isArray(invoice?.items) ? invoice.items : [];
      for (const item of items) {
        const prodId = normalizeRef(item?.productId);
        if (!prodId || !productIds.has(prodId)) {
          discrepancies.push({
            type: 'orphaned_invoice_product',
            severity: 'warning',
            sourceStorageKey: INTEGRITY_STORAGE_KEYS.invoices,
            sourceRecordId: invId,
            sourceDocumentNumber: invNum,
            targetStorageKey: INTEGRITY_STORAGE_KEYS.products,
            missingReferenceId: prodId || '(vacio)',
            message: `Factura ${invNum || invId} contiene producto huérfano "${prodId || '(sin productId)'}" ausente en pos_products.`,
          });
        }
      }
    }

    // 3. Cruce de Compras -> Productos, Proveedores y Órdenes de Compra
    for (const purchase of purchases) {
      const purId = normalizeRef(purchase?.id) || '(sin-id)';
      const purNum = normalizeRef(purchase?.number) || undefined;

      const supplierId = normalizeRef(purchase?.supplier?.id);
      if (supplierId && supplierIds.size > 0 && !supplierIds.has(supplierId)) {
        discrepancies.push({
          type: 'orphaned_purchase_supplier',
          severity: 'warning',
          sourceStorageKey: INTEGRITY_STORAGE_KEYS.purchases,
          sourceRecordId: purId,
          sourceDocumentNumber: purNum,
          targetStorageKey: INTEGRITY_STORAGE_KEYS.suppliers,
          missingReferenceId: supplierId,
          message: `Compra ${purNum || purId} referencia al proveedor huérfano "${supplierId}" ausente en pos_suppliers.`,
        });
      }

      const linkedOrderId = normalizeRef(purchase?.linkedOrderId);
      if (linkedOrderId && !purchaseOrderIds.has(linkedOrderId)) {
        discrepancies.push({
          type: 'orphaned_purchase_order_link',
          severity: 'warning',
          sourceStorageKey: INTEGRITY_STORAGE_KEYS.purchases,
          sourceRecordId: purId,
          sourceDocumentNumber: purNum,
          targetStorageKey: INTEGRITY_STORAGE_KEYS.purchaseOrders,
          missingReferenceId: linkedOrderId,
          message: `Compra ${purNum || purId} referencia la orden de compra huérfana "${linkedOrderId}" ausente en pos_purchase_orders.`,
        });
      }

      const items = Array.isArray(purchase?.items) ? purchase.items : [];
      for (const item of items) {
        const prodId = normalizeRef(item?.productId);
        if (!prodId || !productIds.has(prodId)) {
          discrepancies.push({
            type: 'orphaned_purchase_product',
            severity: 'warning',
            sourceStorageKey: INTEGRITY_STORAGE_KEYS.purchases,
            sourceRecordId: purId,
            sourceDocumentNumber: purNum,
            targetStorageKey: INTEGRITY_STORAGE_KEYS.products,
            missingReferenceId: prodId || '(vacio)',
            message: `Compra ${purNum || purId} contiene producto huérfano "${prodId || '(sin productId)'}" ausente en pos_products.`,
          });
        }
      }
    }

    // 4. Cruce de Órdenes de Compra -> Productos, Proveedores y Compra vinculada
    for (const order of purchaseOrders) {
      const orderId = normalizeRef(order?.id) || '(sin-id)';
      const orderNum = normalizeRef(order?.orderNumber) || undefined;

      const supplierId = normalizeRef(order?.supplier?.id);
      if (supplierId && supplierIds.size > 0 && !supplierIds.has(supplierId)) {
        discrepancies.push({
          type: 'orphaned_purchase_order_supplier',
          severity: 'warning',
          sourceStorageKey: INTEGRITY_STORAGE_KEYS.purchaseOrders,
          sourceRecordId: orderId,
          sourceDocumentNumber: orderNum,
          targetStorageKey: INTEGRITY_STORAGE_KEYS.suppliers,
          missingReferenceId: supplierId,
          message: `Orden de compra ${orderNum || orderId} referencia al proveedor huérfano "${supplierId}".`,
        });
      }

      const linkedPurchaseId = normalizeRef(order?.linkedPurchaseId);
      if (linkedPurchaseId && !purchaseIds.has(linkedPurchaseId)) {
        discrepancies.push({
          type: 'orphaned_purchase_order_purchase',
          severity: 'warning',
          sourceStorageKey: INTEGRITY_STORAGE_KEYS.purchaseOrders,
          sourceRecordId: orderId,
          sourceDocumentNumber: orderNum,
          targetStorageKey: INTEGRITY_STORAGE_KEYS.purchases,
          missingReferenceId: linkedPurchaseId,
          message: `Orden de compra ${orderNum || orderId} apunta a la compra huérfana "${linkedPurchaseId}" ausente en pos_purchases.`,
        });
      }

      const items = Array.isArray(order?.items) ? order.items : [];
      for (const item of items) {
        const prodId = normalizeRef(item?.productId);
        if (!prodId || !productIds.has(prodId)) {
          discrepancies.push({
            type: 'orphaned_purchase_order_product',
            severity: 'warning',
            sourceStorageKey: INTEGRITY_STORAGE_KEYS.purchaseOrders,
            sourceRecordId: orderId,
            sourceDocumentNumber: orderNum,
            targetStorageKey: INTEGRITY_STORAGE_KEYS.products,
            missingReferenceId: prodId || '(vacio)',
            message: `Orden de compra ${orderNum || orderId} contiene producto huérfano "${prodId || '(sin productId)'}".`,
          });
        }
      }
    }

    // 5. Cruce de Notas de Crédito/Débito -> Facturas y Productos
    for (const note of creditDebitNotes) {
      const noteId = normalizeRef(note?.id) || '(sin-id)';
      const noteNum = normalizeRef(note?.number) || undefined;
      const invoiceId = normalizeRef(note?.invoiceId);

      if (!invoiceId || !invoiceIds.has(invoiceId)) {
        discrepancies.push({
          type: 'orphaned_credit_note_invoice',
          severity: 'error',
          sourceStorageKey: INTEGRITY_STORAGE_KEYS.creditDebitNotes,
          sourceRecordId: noteId,
          sourceDocumentNumber: noteNum,
          targetStorageKey: INTEGRITY_STORAGE_KEYS.invoices,
          missingReferenceId: invoiceId || '(vacio)',
          message: `Nota ${noteNum || noteId} referencia a la factura huérfana "${invoiceId || '(sin invoiceId)'}" ausente en pos_invoices.`,
        });
      }

      const items = Array.isArray(note?.items) ? note.items : [];
      for (const item of items) {
        const prodId = normalizeRef(item?.productId);
        if (prodId && !productIds.has(prodId)) {
          discrepancies.push({
            type: 'orphaned_credit_note_product',
            severity: 'warning',
            sourceStorageKey: INTEGRITY_STORAGE_KEYS.creditDebitNotes,
            sourceRecordId: noteId,
            sourceDocumentNumber: noteNum,
            targetStorageKey: INTEGRITY_STORAGE_KEYS.products,
            missingReferenceId: prodId,
            message: `Nota ${noteNum || noteId} contiene producto huérfano "${prodId}" ausente en pos_products.`,
          });
        }
      }
    }

    // 6. Cruce de Movimientos de Inventario (Kardex) -> Productos, Facturas y Compras
    for (const mov of inventoryMovements) {
      const movId = normalizeRef(mov?.id) || '(sin-id)';
      const prodId = normalizeRef(mov?.productId);
      const ref = normalizeRef(mov?.reference);

      if (!prodId || !productIds.has(prodId)) {
        discrepancies.push({
          type: 'orphaned_movement_product',
          severity: 'warning',
          sourceStorageKey: INTEGRITY_STORAGE_KEYS.inventoryMovements,
          sourceRecordId: movId,
          sourceDocumentNumber: ref || undefined,
          targetStorageKey: INTEGRITY_STORAGE_KEYS.products,
          missingReferenceId: prodId || '(vacio)',
          message: `Movimiento de inventario ${movId} referencia al producto huérfano "${prodId || '(sin productId)'}".`,
        });
      }

      if (ref && (mov?.type === 'venta' || mov?.type === 'devolucion_venta') && !invoiceRefs.has(ref)) {
        discrepancies.push({
          type: 'orphaned_movement_invoice',
          severity: 'warning',
          sourceStorageKey: INTEGRITY_STORAGE_KEYS.inventoryMovements,
          sourceRecordId: movId,
          sourceDocumentNumber: ref,
          targetStorageKey: INTEGRITY_STORAGE_KEYS.invoices,
          missingReferenceId: ref,
          message: `Movimiento de venta ${movId} apunta a la factura huérfana "${ref}" ausente en pos_invoices.`,
        });
      }

      if (ref && (mov?.type === 'compra' || mov?.type === 'devolucion_compra') && !purchaseRefs.has(ref)) {
        discrepancies.push({
          type: 'orphaned_movement_purchase',
          severity: 'warning',
          sourceStorageKey: INTEGRITY_STORAGE_KEYS.inventoryMovements,
          sourceRecordId: movId,
          sourceDocumentNumber: ref,
          targetStorageKey: INTEGRITY_STORAGE_KEYS.purchases,
          missingReferenceId: ref,
          message: `Movimiento de compra ${movId} apunta a la compra huérfana "${ref}" ausente en pos_purchases.`,
        });
      }
    }

    // 7. Cruce de Ajustes de Inventario -> Productos
    for (const adj of inventoryAdjustments) {
      const adjId = normalizeRef(adj?.id) || '(sin-id)';
      const adjCode = normalizeRef(adj?.code) || undefined;
      const prodId = normalizeRef(adj?.productId);

      if (!prodId || !productIds.has(prodId)) {
        discrepancies.push({
          type: 'orphaned_adjustment_product',
          severity: 'warning',
          sourceStorageKey: INTEGRITY_STORAGE_KEYS.inventoryAdjustments,
          sourceRecordId: adjId,
          sourceDocumentNumber: adjCode,
          targetStorageKey: INTEGRITY_STORAGE_KEYS.products,
          missingReferenceId: prodId || '(vacio)',
          message: `Ajuste de inventario ${adjCode || adjId} referencia al producto huérfano "${prodId || '(sin productId)'}".`,
        });
      }
    }

    const summaryByType: Partial<Record<DiscrepancyType, number>> = {};
    for (const d of discrepancies) {
      summaryByType[d.type] = (summaryByType[d.type] || 0) + 1;
    }

    const report: IntegrityCheckReport = {
      checkedAt,
      totalDiscrepancies: discrepancies.length,
      summaryByType,
      counts: {
        products: products.length,
        invoices: invoices.length,
        purchases: purchases.length,
        purchaseOrders: purchaseOrders.length,
        creditDebitNotes: creditDebitNotes.length,
        clients: clients.length,
        suppliers: suppliers.length,
        inventoryMovements: inventoryMovements.length,
        inventoryAdjustments: inventoryAdjustments.length,
      },
      discrepancies,
    };

    this.lastReport = report;
    return report;
  }

  /**
   * Ejecuta la verificación y registra discrepancias en la consola del navegador.
   * Por defecto evita repetir el mismo bloque de advertencias si el conjunto de discrepancias no cambió.
   */
  public runCheck(options?: { forceLog?: boolean; storage?: StorageLike }): IntegrityCheckReport {
    const report = this.check(options?.storage);
    const fingerprint = buildDiscrepancyFingerprint(report.discrepancies);
    const changed = fingerprint !== this.lastFingerprint;

    if (report.totalDiscrepancies > 0) {
      if (options?.forceLog || changed) {
        this.logDiscrepancies(report);
      }
    } else if (this.logCleanResolution && this.lastFingerprint && this.lastFingerprint !== 'CLEAN') {
      this.logger.info?.(
        `[DataIntegrityGuard] Integridad restaurada (${report.checkedAt}): 0 registros huérfanos detectados.`
      );
    }

    this.lastFingerprint = fingerprint;
    return report;
  }

  private logDiscrepancies(report: IntegrityCheckReport): void {
    const header = `[DataIntegrityGuard] ${report.totalDiscrepancies} discrepancia(s) de integridad detectada(s) en localStorage (${report.checkedAt})`;
    if (typeof this.logger.groupCollapsed === 'function') {
      this.logger.groupCollapsed(header);
      this.logger.warn('Resumen por tipo:', report.summaryByType);
      if (typeof this.logger.table === 'function') {
        this.logger.table(
          report.discrepancies.map(d => ({
            tipo: d.type,
            severidad: d.severity,
            origen: d.sourceStorageKey,
            registro: d.sourceDocumentNumber || d.sourceRecordId,
            destino: d.targetStorageKey,
            idFaltante: d.missingReferenceId,
          }))
        );
      } else {
        this.logger.warn(report.discrepancies);
      }
      this.logger.groupEnd?.();
    } else {
      this.logger.warn(header, {
        summaryByType: report.summaryByType,
        discrepancies: report.discrepancies,
      });
    }
  }

  /**
   * Inicia la verificación periódica en segundo plano.
   */
  public start(intervalMs?: number, initialDelayMs?: number): void {
    if (this.intervalHandle !== null || this.initialTimeoutHandle !== null) {
      return;
    }

    const effectiveInterval = Math.max(1_000, intervalMs ?? this.defaultIntervalMs);
    const effectiveDelay = Math.max(0, initialDelayMs ?? this.defaultInitialDelayMs);

    if (effectiveDelay === 0) {
      this.runCheck();
    } else {
      this.initialTimeoutHandle = setTimeout(() => {
        this.initialTimeoutHandle = null;
        this.runCheck();
      }, effectiveDelay);
    }

    this.intervalHandle = setInterval(() => {
      this.runCheck();
    }, effectiveInterval);
  }

  /**
   * Detiene la verificación periódica.
   */
  public stop(): void {
    if (this.initialTimeoutHandle !== null) {
      clearTimeout(this.initialTimeoutHandle);
      this.initialTimeoutHandle = null;
    }
    if (this.intervalHandle !== null) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }
  }

  public isRunning(): boolean {
    return this.intervalHandle !== null || this.initialTimeoutHandle !== null;
  }

  public getLastReport(): IntegrityCheckReport | null {
    return this.lastReport;
  }
}

export const dataIntegrityGuard = new DataIntegrityGuard();

declare global {
  interface Window {
    __dataIntegrityGuard?: DataIntegrityGuard;
  }
}
