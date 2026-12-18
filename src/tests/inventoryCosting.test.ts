import assert from 'node:assert';
import { inventoryCostingService } from '../services/inventoryCostingService';
import { accountingEngine } from '../services/accountingEngine';
import { Product, InvoiceItem, Invoice, CreditDebitNote } from '../types';
import { hoyLocal } from '../utils/dateUtils';

console.log('=== INICIANDO PRUEBAS DE COSTEO DE INVENTARIO, KARDEX Y CONCILIACIÓN ===');

// 1. Verificación de Política de Costeo Configurable
console.log('\n--- 1. POLÍTICA DE COSTEO CONFIGURABLE ---');
const polInicial = inventoryCostingService.getPolitica();
assert.strictEqual(polInicial.metodo, 'PROMEDIO_PONDERADO', 'Método inicial debe ser Promedio Ponderado');
assert.strictEqual(polInicial.permitirStockNegativo, false, 'Por defecto el stock negativo está estrictamente bloqueado');
console.log('  [PASS] Política predeterminada: Promedio Ponderado y bloqueo de negativos activo.');

// Cambiar método a PEPS
inventoryCostingService.setMetodoCosteo('PEPS');
assert.strictEqual(inventoryCostingService.getPolitica().metodo, 'PEPS', 'Método actualizado a PEPS');
console.log('  [PASS] Cambio de método a PEPS configurable verificado.');

// Revertir a Promedio Ponderado
inventoryCostingService.setMetodoCosteo('PROMEDIO_PONDERADO');
assert.strictEqual(inventoryCostingService.getPolitica().metodo, 'PROMEDIO_PONDERADO', 'Método revertido a Promedio Ponderado');

// 2. Registro de Compras en Kardex por Bodega
console.log('\n--- 2. ENTRADAS DE COMPRA EN KARDEX POR BODEGA ---');
const testProduct: Product = {
  id: 'prod-cost-01',
  code: 'PROD-C01',
  name: 'Bebida Energética 500ml',
  price: 50,
  cost: 25,
  stock: 0,
  minStock: 5,
  category: 'Bebidas'
};

// Compra 1: 100 unidades a C$ 20.00 en Bodega Principal
const movsCompra1 = inventoryCostingService.registrarEntradaPorCompra({
  id: 'cmp-001',
  number: 'FAC-PROV-100',
  date: '2026-02-01',
  supplierName: 'Distribuidora Central',
  bodegaId: 'bod-01',
  items: [{ productId: testProduct.id, name: testProduct.name, code: testProduct.code, quantity: 100, cost: 20 }]
});
assert.strictEqual(movsCompra1.length, 1, 'Movimiento de compra registrado');
assert.strictEqual(movsCompra1[0].newStock, 100, 'Stock resultante en Kardex es 100');
assert.strictEqual(movsCompra1[0].unitCost, 20, 'Costo unitario es 20');
console.log('  [PASS] Compra 1: 100 unids a C$ 20.00 ingresadas en Bodega bod-01.');

// Compra 2: 100 unidades a C$ 30.00 en la misma Bodega
const movsCompra2 = inventoryCostingService.registrarEntradaPorCompra({
  id: 'cmp-002',
  number: 'FAC-PROV-101',
  date: '2026-02-05',
  supplierName: 'Distribuidora Central',
  bodegaId: 'bod-01',
  items: [{ productId: testProduct.id, name: testProduct.name, code: testProduct.code, quantity: 100, cost: 30 }]
});
assert.strictEqual(movsCompra2[0].newStock, 200, 'Stock acumulado es 200');
// Costo promedio móvil: (100*20 + 100*30) / 200 = 5000 / 200 = 25.00
const kardexActual = inventoryCostingService.getStockYKardexActual(testProduct.id, 'bod-01');
assert.strictEqual(kardexActual.stock, 200, 'Existencia física en bodega es 200');
assert.strictEqual(kardexActual.costoPromedio, 25, 'Costo promedio ponderado calculado en C$ 25.00');
console.log(`  [PASS] Costo promedio móvil exacto: 200 unids a C$ ${kardexActual.costoPromedio.toFixed(2)} (Total: C$ ${kardexActual.valorTotal.toFixed(2)}).`);

// 3. Congelación de Costo en Venta (Inmutabilidad por venta emitida)
console.log('\n--- 3. CONGELACIÓN DE COSTO EN VENTA Y LIBRO DIARIO ---');
const itemsVenta: InvoiceItem[] = [
  {
    productId: testProduct.id,
    code: testProduct.code,
    name: testProduct.name,
    quantity: 40,
    price: 50,
    subtotal: 2000
  }
];

// Calcular y congelar costo de venta
const calculoCosteo = inventoryCostingService.calcularYCongelarCostoVenta(itemsVenta, 'bod-01');
assert.strictEqual(calculoCosteo.costoTotalVenta, 1000, 'Costo total congelado: 40 unids * C$ 25.00 = C$ 1,000.00');
assert.strictEqual(calculoCosteo.itemsCongelados[0].costoUnitarioCongelado, 25, 'Costo unitario congelado es 25.00');
assert.strictEqual(calculoCosteo.itemsCongelados[0].costoCongelado, true, 'Bandera costoCongelado activa');
console.log('  [PASS] Costo de venta congelado exactamente en C$ 1,000.00.');

// Crear factura con costo congelado
const testInvoice: Invoice = {
  id: 'inv-test-cost-01',
  number: 'FAC-0099',
  date: hoyLocal(),
  client: { id: 'cli-01', name: 'Cliente Frecuente', ruc: 'J0310000000001', phone: '2222-0000', email: '', address: 'Managua' },
  items: calculoCosteo.itemsCongelados,
  subtotal: 2000,
  taxTotal: 300,
  total: 2300,
  costoTotalVenta: calculoCosteo.costoTotalVenta,
  costoCongelado: true,
  bodegaId: 'bod-01',
  paymentMethod: 'Efectivo'
};

// Registrar salida en Kardex
const movsVenta = inventoryCostingService.registrarSalidaPorVenta(testInvoice);
assert.strictEqual(movsVenta.length, 1, 'Movimiento de salida por venta generado');
assert.strictEqual(movsVenta[0].newStock, 160, 'Stock restante en bodega es 160');
assert.strictEqual(movsVenta[0].unitCost, 25, 'Costo de salida congelado en 25');
console.log('  [PASS] Salida de Kardex registrada: 160 unids remanentes en bodega.');

// Validar que el motor simplificado registra el ingreso de la venta y el costo congelado se refleja en resultados
accountingEngine.clearAllData();
const asientoVenta = accountingEngine.autoAccountInvoice(testInvoice);
assert.ok(asientoVenta !== null, 'Movimiento de venta generado en libro simplificado');
const resultadoConCosto = accountingEngine.getResultadoPeriodo({
  startDate: hoyLocal(),
  endDate: hoyLocal(),
  invoices: [testInvoice],
});
assert.strictEqual(resultadoConCosto.costoMercaderiaVendida, 1000, 'Costo de Ventas refleja exactamente C$ 1,000.00 congelado');
console.log('  [PASS] Motor simplificado respetó el costo congelado de la venta.');

// 4. Devolución s/ Venta y Reingreso al Costo Congelado Original
console.log('\n--- 4. RESTITUCIÓN DE COSTO CONGELADO EN NOTAS DE CRÉDITO ---');
const testNC: CreditDebitNote = {
  id: 'nc-test-cost-01',
  number: 'NC-0099',
  type: 'credito',
  date: hoyLocal(),
  invoiceId: testInvoice.id,
  invoiceNumber: testInvoice.number,
  client: testInvoice.client,
  reason: 'Devolución de 10 unidades por cliente',
  status: 'activa',
  subtotal: 500,
  taxTotal: 75,
  total: 575,
  restockInventory: true,
  items: [
    {
      id: 'nc-it-01',
      productId: testProduct.id,
      name: testProduct.name,
      description: testProduct.name,
      quantity: 10,
      price: 50,
      unitPrice: 50,
      subtotal: 500,
      tax: 75,
      total: 575
    }
  ]
};

const calculoDevolucion = inventoryCostingService.calcularYCongelarCostoDevolucion(testNC, testInvoice);
assert.strictEqual(calculoDevolucion.costoUnitarioAplicado, 25, 'Costo unitario recuperado de la venta original es 25');
assert.strictEqual(calculoDevolucion.costoTotalReintegrado, 250, 'Costo total reintegrado: 10 * 25 = 250');

const movsNC = inventoryCostingService.registrarDevolucionVentaEnKardex(testNC, calculoDevolucion.costoUnitarioAplicado);
assert.strictEqual(movsNC.length, 1, 'Movimiento de devolución registrado en Kardex');
assert.strictEqual(movsNC[0].newStock, 170, 'Stock restaurado en bodega a 170');
console.log('  [PASS] Costo congelado original restituido en devolución: 170 unids en Kardex.');

// 5. Bloqueo Estricto de Stock Negativo y Excepción Auditada
console.log('\n--- 5. BLOQUEO DE STOCK NEGATIVO Y AUTORIZACIÓN AUDITADA ---');
// Intento de venta de 500 unidades cuando solo hay 170 en stock
const itemsExcedentes: InvoiceItem[] = [
  {
    productId: testProduct.id,
    code: testProduct.code,
    name: testProduct.name,
    quantity: 500,
    price: 50,
    subtotal: 25000
  }
];

let bloqueoDisparado = false;
try {
  inventoryCostingService.calcularYCongelarCostoVenta(itemsExcedentes, 'bod-01');
} catch (e: any) {
  bloqueoDisparado = true;
  assert.ok(e.message.includes('Stock insuficiente') || e.message.includes('bloqueada'), 'Mensaje claro de stock insuficiente');
}
assert.strictEqual(bloqueoDisparado, true, 'La salida con stock insuficiente fue BLOQUEADA');
console.log('  [PASS] Salida no autorizada con stock insuficiente fue bloqueada con éxito.');

// Excepción autorizada por supervisor
const autorizacionValida = {
  autorizadoPor: 'Gerente General (Ing. Roberto Silva)',
  motivo: 'Entrega diferida programada contra pedido de importación',
  fecha: hoyLocal(),
  supervisorRol: 'Administrador'
};

const ventaConAutorizacion = inventoryCostingService.calcularYCongelarCostoVenta(itemsExcedentes, 'bod-01', autorizacionValida);
assert.ok(ventaConAutorizacion.costoTotalVenta > 0, 'Costo calculado bajo excepción autorizada');
console.log('  [PASS] Excepción autorizada y auditada procesada correctamente.');

// 6. Conciliación de Existencias Físicas con el Libro Mayor
console.log('\n--- 6. CONCILIACIÓN FÍSICA VS. LIBRO MAYOR ---');
const conciliacion = inventoryCostingService.conciliarInventarioConMayor([testProduct], 'bod-01');
assert.ok(conciliacion.totalProductos >= 1, 'Total de productos evaluados >= 1');
assert.ok(conciliacion.cuentaContableCodigo === 'KARDEX', 'Conciliación Kardex evaluada sin catálogo de cuentas');
assert.ok(conciliacion.detallesPorProducto.length >= 1, 'Detalle por producto disponible');
console.log(`  [PASS] Cédula de conciliación generada: Valor Kardex C$ ${conciliacion.valorInventarioKardex.toFixed(2)}, Mayor C$ ${conciliacion.saldoContableMayor.toFixed(2)}.`);

console.log('\n========================================================');
console.log(' TODAS LAS PRUEBAS DE COSTEO Y KARDEX PASARON CON ÉXITO');
console.log('========================================================\n');

if (typeof process !== 'undefined') {
  process.exit(0);
}
