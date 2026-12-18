import {
  DataIntegrityGuard,
  INTEGRITY_STORAGE_KEYS,
  type LoggerLike,
  type StorageLike,
} from '../utils/dataIntegrityGuard';

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL: ${label}`);
    failed++;
  }
}

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  clear(): void {
    this.map.clear();
  }
}

class SpyLogger implements LoggerLike {
  public groupCalls = 0;
  public warnCalls = 0;
  public tableCalls = 0;
  public infoCalls = 0;
  public lastTable: any[] | null = null;

  groupCollapsed(): void {
    this.groupCalls++;
  }
  groupEnd(): void {}
  warn(): void {
    this.warnCalls++;
  }
  table(data: any): void {
    this.tableCalls++;
    this.lastTable = Array.isArray(data) ? data : null;
  }
  info(): void {
    this.infoCalls++;
  }
}

async function runTests() {
  console.log('===================================================================');
  console.log('  PRUEBAS UNITARIAS - DATA INTEGRITY GUARD (localStorage)          ');
  console.log('===================================================================\n');

  const storage = new MemoryStorage();
  const logger = new SpyLogger();
  const guard = new DataIntegrityGuard({
    storage,
    logger,
    intervalMs: 1_000,
    initialDelayMs: 0,
  });

  // 1. Estado relacional limpio -> 0 discrepancias
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.products,
    JSON.stringify([
      { id: 'prod_1', code: 'P-001', name: 'Cemento', price: 350, cost: 280, stock: 10, minStock: 2, category: 'General' },
    ])
  );
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.clients,
    JSON.stringify([
      { id: 'cli_1', name: 'Cliente Uno', ruc: 'J0310000000001', phone: '', email: '', address: '' },
    ])
  );
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.suppliers,
    JSON.stringify([
      { id: 'sup_1', name: 'Proveedor Uno', ruc: 'J0310000000002', phone: '', email: '', address: '' },
    ])
  );
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.invoices,
    JSON.stringify([
      {
        id: 'inv_1',
        number: 'FAC-0001',
        date: '2026-12-03',
        client: { id: 'cli_1', name: 'Cliente Uno' },
        items: [{ productId: 'prod_1', code: 'P-001', name: 'Cemento', quantity: 2, price: 350, subtotal: 700 }],
        subtotal: 700,
        taxTotal: 0,
        total: 700,
        paymentMethod: 'Efectivo',
      },
    ])
  );
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.purchases,
    JSON.stringify([
      {
        id: 'pur_1',
        number: 'COM-0001',
        date: '2026-12-03',
        supplier: { id: 'sup_1', name: 'Proveedor Uno' },
        items: [{ productId: 'prod_1', code: 'P-001', name: 'Cemento', quantity: 5, cost: 280, subtotal: 1400 }],
        subtotal: 1400,
        taxTotal: 0,
        total: 1400,
        paymentStatus: 'pagado',
        paymentMethod: 'Efectivo',
      },
    ])
  );
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.inventoryMovements,
    JSON.stringify([
      { id: 'mov_1', date: '2026-12-03', productId: 'prod_1', productName: 'Cemento', productCode: 'P-001', type: 'venta', quantity: 2, previousStock: 12, newStock: 10, unitCost: 280, totalValue: 560, concept: 'Venta', reference: 'FAC-0001' },
      { id: 'mov_2', date: '2026-12-03', productId: 'prod_1', productName: 'Cemento', productCode: 'P-001', type: 'compra', quantity: 5, previousStock: 7, newStock: 12, unitCost: 280, totalValue: 1400, concept: 'Compra', reference: 'COM-0001' },
    ])
  );

  const cleanReport = guard.runCheck();
  assert(cleanReport.totalDiscrepancies === 0, 'Estado íntegro reporta 0 discrepancias');
  assert(logger.warnCalls === 0 && logger.groupCalls === 0, 'Sin discrepancias no ensucia la consola con advertencias');

  // 2. Introducir registros huérfanos en facturas, compras, órdenes, notas, movimientos y ajustes
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.invoices,
    JSON.stringify([
      {
        id: 'inv_1',
        number: 'FAC-0001',
        date: '2026-12-03',
        client: { id: 'cli_deleted', name: 'Cliente Borrado' },
        items: [{ productId: 'prod_missing_sale', code: 'X-1', name: 'Borrado', quantity: 1, price: 100, subtotal: 100 }],
        subtotal: 100,
        taxTotal: 0,
        total: 100,
        paymentMethod: 'Efectivo',
      },
    ])
  );
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.purchases,
    JSON.stringify([
      {
        id: 'pur_1',
        number: 'COM-0001',
        date: '2026-12-03',
        supplier: { id: 'sup_deleted', name: 'Proveedor Borrado' },
        linkedOrderId: 'po_missing',
        items: [{ productId: 'prod_missing_buy', code: 'X-2', name: 'Borrado', quantity: 3, cost: 50, subtotal: 150 }],
        subtotal: 150,
        taxTotal: 0,
        total: 150,
        paymentStatus: 'pagado',
        paymentMethod: 'Efectivo',
      },
    ])
  );
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.creditDebitNotes,
    JSON.stringify([
      {
        id: 'nc_1',
        number: 'NC-0001',
        type: 'credito',
        date: '2026-12-03',
        invoiceId: 'inv_deleted_999',
        invoiceNumber: 'FAC-9999',
        client: { id: 'cli_1', name: 'Cliente Uno' },
        reason: 'Devolución',
        items: [{ id: 'nci_1', productId: 'prod_missing_nc', name: 'X', quantity: 1, price: 10, subtotal: 10 }],
        subtotal: 10,
        taxTotal: 0,
        total: 10,
        status: 'activa',
      },
    ])
  );
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.inventoryMovements,
    JSON.stringify([
      { id: 'mov_orphan_1', date: '2026-12-03', productId: 'prod_deleted_kardex', productName: 'X', productCode: 'X', type: 'venta', quantity: 1, previousStock: 1, newStock: 0, unitCost: 10, totalValue: 10, concept: 'Venta', reference: 'FAC-9999' },
      { id: 'mov_orphan_2', date: '2026-12-03', productId: 'prod_1', productName: 'Cemento', productCode: 'P-001', type: 'compra', quantity: 1, previousStock: 1, newStock: 2, unitCost: 10, totalValue: 10, concept: 'Compra', reference: 'COM-9999' },
    ])
  );
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.inventoryAdjustments,
    JSON.stringify([
      { id: 'adj_1', date: '2026-12-03', code: 'AJ-01', productId: 'prod_deleted_adj', productName: 'X', productCode: 'X', type: 'salida', reason: 'perdida', quantity: 1, unitCost: 10, totalCost: 10 },
    ])
  );

  const orphanReport = guard.runCheck();
  assert(orphanReport.summaryByType.orphaned_invoice_product === 1, 'Detecta producto huérfano en pos_invoices');
  assert(orphanReport.summaryByType.orphaned_invoice_client === 1, 'Detecta cliente huérfano en pos_invoices');
  assert(orphanReport.summaryByType.orphaned_purchase_product === 1, 'Detecta producto huérfano en pos_purchases');
  assert(orphanReport.summaryByType.orphaned_purchase_supplier === 1, 'Detecta proveedor huérfano en pos_purchases');
  assert(orphanReport.summaryByType.orphaned_purchase_order_link === 1, 'Detecta orden vinculada huérfana en pos_purchases');
  assert(orphanReport.summaryByType.orphaned_credit_note_invoice === 1, 'Detecta factura huérfana en pos_credit_debit_notes');
  assert(orphanReport.summaryByType.orphaned_credit_note_product === 1, 'Detecta producto huérfano en pos_credit_debit_notes');
  assert(orphanReport.summaryByType.orphaned_movement_product === 1, 'Detecta producto huérfano en inv_movements');
  assert(orphanReport.summaryByType.orphaned_movement_invoice === 1, 'Detecta factura huérfana referenciada por inv_movements');
  assert(orphanReport.summaryByType.orphaned_movement_purchase === 1, 'Detecta compra huérfana referenciada por inv_movements');
  assert(orphanReport.summaryByType.orphaned_adjustment_product === 1, 'Detecta producto huérfano en inv_adjustments');
  assert(logger.groupCalls === 1 && logger.tableCalls === 1, 'Registra automáticamente las discrepancias en consola con tabla estructurada');

  // 3. Deduplicación de logs: segunda ejecución sin cambios NO repite spam en consola
  guard.runCheck();
  assert(logger.groupCalls === 1, 'Deduplica logs repetidos cuando el conjunto de discrepancias no cambia');

  // 4. Detección de JSON corrupto e IDs duplicados
  storage.setItem(INTEGRITY_STORAGE_KEYS.purchaseOrders, '{json-corrupto');
  storage.setItem(
    INTEGRITY_STORAGE_KEYS.products,
    JSON.stringify([
      { id: 'prod_1', code: 'P-001', name: 'A', price: 10, cost: 5, stock: 1, minStock: 0, category: 'General' },
      { id: 'prod_1', code: 'P-001-DUP', name: 'B', price: 10, cost: 5, stock: 1, minStock: 0, category: 'General' },
    ])
  );
  const corruptReport = guard.runCheck();
  assert(corruptReport.summaryByType.corrupted_storage === 1, 'Detecta JSON corrupto en localStorage sin lanzar excepción');
  assert(corruptReport.summaryByType.duplicate_record_id === 1, 'Detecta IDs duplicados en pos_products');
  assert(logger.groupCalls === 2, 'Vuelve a registrar en consola cuando aparecen nuevas discrepancias');

  // 5. Resolución limpia registra confirmación info y ciclo start/stop funciona
  storage.clear();
  guard.runCheck();
  assert(logger.infoCalls === 1, 'Registra mensaje informativo cuando las discrepancias quedan en 0');

  guard.start(5_000, 100);
  assert(guard.isRunning() === true, 'start() activa la verificación periódica');
  guard.stop();
  assert(guard.isRunning() === false, 'stop() detiene limpiamente la verificación periódica');

  console.log('\n===================================================================');
  console.log(`  DATA INTEGRITY GUARD RESULTADO: ${passed} PASARON, ${failed} FALLARON`);
  console.log('===================================================================');
  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch(err => {
  console.error('Error fatal en dataIntegrityGuard.test.ts:', err);
  process.exit(1);
});
