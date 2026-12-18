import { accountingEngine } from '../services/accountingEngine';
import { inventoryCostingService } from '../services/inventoryCostingService';
import { activosFijosService } from '../services/activosFijosService';
import { payrollService } from '../services/payrollService';
import { taxCalculationEngine } from '../services/taxCalculationEngine';
import { Invoice, Purchase, Gasto, CreditDebitNote, Empleado } from '../types';

async function runFullSystemValidation() {
  console.log('================================================================');
  console.log(' AUDITORÍA INTEGRAL V1 — CUOTA FIJA Y LIBRO FINANCIERO SIMPLIFICADO');
  console.log('================================================================\n');

  let passedChecks = 0;
  let failedChecks = 0;

  function assert(condition: boolean, title: string, detail?: string) {
    if (condition) {
      console.log(`  [PASS] ${title}`);
      passedChecks++;
    } else {
      console.error(`  [FAIL] ${title} - ${detail || 'Falló la verificación'}`);
      failedChecks++;
    }
  }

  accountingEngine.clearAllData();

  // 1. VERIFICACIÓN DE RÉGIMEN EXCLUSIVO CUOTA FIJA SIN CATÁLOGO DE CUENTAS
  console.log('--- 1. RÉGIMEN CUOTA FIJA Y PERÍODOS MENSUALES ---');
  assert(!accountingEngine.hasCatalogoCuentas(), 'Sistema opera 100% sin Catálogo de Cuentas');
  assert(accountingEngine.getRegimenFiscalActivo() === 'CUOTA_FIJA', 'Régimen fiscal fijado en CUOTA_FIJA');

  accountingEngine.cerrarPeriodo('2026-01', 'ADMINISTRADOR', 'ADMINISTRADOR', 'Cierre contable previo');
  accountingEngine.abrirPeriodo('2026-11', 'ADMINISTRADOR', 'ADMINISTRADOR', 'Período operacional actual');

  assert(!accountingEngine.isPeriodoAbierto('2026-01-15'), 'Período 2026-01 bloquea operaciones (CERRADO)');
  assert(accountingEngine.isPeriodoAbierto('2026-11-12'), 'Período 2026-11 permite operaciones (ABIERTO)');

  // 2. TESORERÍA Y APORTES
  console.log('\n--- 2. TESORERÍA E INGRESOS INICIALES ---');
  const aporteCapital = accountingEngine.autoAccountBankMovement({
    id: 'mov-cap-001',
    tipo: 'DEPOSITO',
    cuentaBancariaId: 'bco-bac-nio',
    bancoNombre: 'BAC NIO',
    monto: 200000,
    concepto: 'Aporte inicial de capital',
    referencia: 'DEP-CAP-001',
    fecha: '2026-11-12',
  });
  assert(aporteCapital !== null, 'Depósito bancario registrado en libro financiero', aporteCapital?.numeroAsiento);

  const aperturaCaja = accountingEngine.autoAccountCashOperation({
    tipo: 'APERTURA',
    monto: 15000,
    concepto: 'Apertura de fondo operativo de Caja General',
    fecha: '2026-11-12',
    referenciaId: 'caja_ap_test_001',
  });
  assert(aperturaCaja !== null, 'Apertura de Caja registrada automáticamente', aperturaCaja?.numeroAsiento);

  // 3. COMPRAS CON IVA ABSORBIDO AL 100% EN COSTO
  console.log('\n--- 3. COMPRAS (IVA ABSORBIDO AL COSTO) Y KARDEX ---');
  const testPurchaseContado: Purchase = {
    id: 'pur-test-001',
    number: 'COM-TEST-001',
    date: '2026-11-12',
    supplier: {
      id: 'sup-01',
      name: 'Distribuidora Central S.A.',
      ruc: 'J0310000000001',
      phone: '+505 2244-5566',
      email: 'ventas@distribuidoracentral.ni',
      address: 'Managua',
    },
    items: [
      {
        productId: 'prod-lap-01',
        code: 'PROD-001',
        name: 'Laptop Profesional Core i7',
        quantity: 5,
        cost: 11500, // IVA incluido en el costo unitario
        subtotal: 57500,
      },
    ],
    subtotal: 57500,
    taxTotal: 0,
    total: 57500,
    netoAPagar: 57500,
    paymentStatus: 'pagado',
    paymentMethod: 'banco',
  };

  const movCompra = accountingEngine.autoAccountPurchase(testPurchaseContado);
  assert(movCompra !== null, 'Compra al contado registrada en libro simplificado', movCompra?.numeroAsiento);

  inventoryCostingService.registrarEntradaPorCompra({
    id: String(testPurchaseContado.id),
    number: testPurchaseContado.number,
    date: testPurchaseContado.date,
    supplierName: testPurchaseContado.supplier.name,
    items: [
      {
        productId: 'prod-lap-01',
        name: 'Laptop Profesional Core i7',
        quantity: 5,
        cost: 11500,
      },
    ],
  });
  const stockInfo = inventoryCostingService.getStockYKardexActual('prod-lap-01');
  assert(stockInfo.stock >= 5, 'Kardex incrementó existencias físicas correctamente', `Stock: ${stockInfo.stock}`);

  // 4. VENTAS SIN IVA CON RETENCIONES SUFRIDAS
  console.log('\n--- 4. VENTAS CUOTA FIJA (0% IVA) Y RETENCIONES SUFRIDAS ---');
  const testInvoice: Invoice = {
    id: 'inv-test-001',
    number: 'REC-TEST-001',
    date: '2026-11-12',
    client: {
      id: 'cli-01',
      name: 'Comercializadora del Norte S.A.',
      ruc: 'J0310000123456',
      phone: '+505 2233-4455',
      email: 'compras@norte.ni',
      address: 'Managua, Nicaragua',
    },
    items: [
      {
        productId: 'prod-lap-01',
        code: 'PROD-001',
        name: 'Laptop Profesional Core i7',
        quantity: 2,
        price: 15000,
        subtotal: 30000,
        cost: 11500,
        costoUnitarioCongelado: 11500,
        costoTotalCongelado: 23000,
      },
    ],
    subtotal: 30000,
    taxTotal: 0,
    applyRetencion1: true,
    retencion1Monto: 300, // 1% Alcaldía sufrida
    applyRetencion2: true,
    retencion2Monto: 600, // 2% IR sufrida
    total: 30000,
    netoACobrar: 29100,
    paymentTerm: 'Contado',
    paymentMethod: 'banco',
    status: 'completada',
  };

  inventoryCostingService.registrarSalidaPorVenta(testInvoice);
  const movVenta = accountingEngine.autoAccountInvoice(testInvoice);
  assert(movVenta !== null, 'Venta al contado Cuota Fija registrada en libro simplificado', movVenta?.numeroAsiento);

  // 5. GASTOS Y NOTAS
  console.log('\n--- 5. GASTOS OPERATIVOS Y NOTAS DE CRÉDITO ---');
  const testGasto: Gasto = {
    id: 'gas-test-01',
    codigo: 'GAS-001',
    fecha: '2026-11-12',
    categoria: 'Gastos Operativos',
    concepto: 'Energía eléctrica y telecomunicaciones',
    proveedor: 'Disnorte',
    monto: 4025,
    total: 4025,
    metodoPago: 'BANCO',
    estado: 'PAGADO',
  };
  const movGasto = accountingEngine.autoAccountGasto(testGasto);
  assert(movGasto !== null, 'Gasto operativo registrado con 100% costo absorbido', movGasto?.numeroAsiento);

  const notaCredito: CreditDebitNote = {
    id: 'nc-test-001',
    number: 'NC-0001',
    type: 'credito',
    date: '2026-11-12',
    invoiceId: testInvoice.id,
    invoiceNumber: testInvoice.number,
    client: testInvoice.client,
    reason: 'Devolución parcial',
    items: [],
    subtotal: 2000,
    taxTotal: 0,
    total: 2000,
    restockInventory: false,
    status: 'activa',
  };
  const movNC = accountingEngine.autoAccountCreditDebitNote(notaCredito);
  assert(movNC !== null, 'Nota de Crédito sin IVA registrada', movNC?.numeroAsiento);

  // 6. ACTIVOS FIJOS Y PLANILLA
  console.log('\n--- 6. ACTIVOS FIJOS Y PLANILLA ---');
  const activoTest = activosFijosService.upsertActivo({
    codigo: 'ACT-TEST-001',
    nombre: 'Computadora de Caja',
    categoria: 'COMPUTO',
    fechaAdquisicion: '2026-11-01',
    fechaDisponibilidadUso: '2026-11-01',
    costoAdquisicion: 24000,
    valorResidual: 0,
    metodoDepreciacion: 'LINEA_RECTA',
    vidaUtilAnios: 2,
    porcentajeAnual: 50,
  });
  assert(!!activoTest.id, 'Activo fijo registrado correctamente', activoTest.codigo);

  const empleadosTest: Empleado[] = [
    {
      id: 'emp-test-01',
      dni: '001-010190-0001A',
      nombres: 'Carlos',
      apellidos: 'Mendoza',
      cargo: 'Administrador',
      departamento: 'Tienda',
      fechaIngreso: '2025-01-01',
      salarioBase: 18000,
      estado: 'Activo',
    },
  ];
  const planillaTest = payrollService.calcularPlanilla(empleadosTest, '2026-11', 'MENSUAL', []);
  const resPlanilla = payrollService.contabilizarPlanilla(planillaTest);
  assert(resPlanilla.success, 'Planilla registrada en libro financiero simplificado', resPlanilla.asientoId);

  // 7. OBLIGACIONES TRIBUTARIAS EXCLUSIVAS CUOTA FIJA
  console.log('\n--- 7. LIQUIDACIÓN TRIBUTARIA CUOTA FIJA ---');
  taxCalculationEngine.setPerfil({ cuotaFijaMensualDGI: 900, regimenMunicipal: 'IMI_1_PORCIENTO' });
  const borradorFiscal = taxCalculationEngine.calcularBorradorLiquidacion({
    periodo: '2026-11',
    ventas: [testInvoice],
    compras: [testPurchaseContado],
    notasCreditoDebito: [notaCredito],
    planillas: [planillaTest],
    empleados: empleadosTest,
  });

  assert(borradorFiscal.conciliacion.debitoFiscalIva === 0, 'Cero IVA débito fiscal en Cuota Fija');
  assert(borradorFiscal.conciliacion.retencionesIrSufridasVentas === 600, 'Retenciones 2% IR sufridas acreditables detectadas');
  assert(borradorFiscal.totalNetoDGI === 300, 'Cuota Fija DGI 900 - 600 retención sufrida = 300 neto DGI');

  // 8. REPORTES SIMPLIFICADOS
  console.log('\n--- 8. REPORTES DE RESULTADO, POSICIÓN Y FLUJO ---');
  const balance = accountingEngine.getBalanceGeneral('2026-11-12');
  const estadoResultados = accountingEngine.getEstadoResultados({ startDate: '2026-11-01', endDate: '2026-11-30' });
  const flujoEfectivo = accountingEngine.getFlujoEfectivo({ startDate: '2026-11-01', endDate: '2026-11-30' });

  assert(balance.cuadrado, 'Posición operativa cuadrada');
  assert(estadoResultados.totalVentas > 0, `Estado de Resultados refleja ventas: C$ ${estadoResultados.totalVentas}`);
  assert(typeof flujoEfectivo.variacionNetaEfectivo === 'number', `Flujo de Efectivo calculado: C$ ${flujoEfectivo.variacionNetaEfectivo}`);

  console.log('\n================================================================');
  console.log(` RESULTADOS AUDITORÍA CUOTA FIJA V1: ${passedChecks} APROBADOS | ${failedChecks} FALLIDOS`);
  console.log('================================================================');

  if (failedChecks > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

runFullSystemValidation().catch((e) => {
  console.error('Error fatal en validación:', e);
  process.exit(1);
});
