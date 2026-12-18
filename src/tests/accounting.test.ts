import assert from 'node:assert';
import {
  accountingEngine,
  CUOTA_FIJA_LIMITS,
  validatePartidasCuadre,
} from '../services/accountingEngine';
import type { Invoice, Planilla, Purchase } from '../types';

// Mock localStorage for Node execution
const storageMock: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (k: string) => storageMock[k] ?? null,
  setItem: (k: string, v: string) => { storageMock[k] = String(v); },
  removeItem: (k: string) => { delete storageMock[k]; },
  clear: () => { Object.keys(storageMock).forEach((k) => delete storageMock[k]); },
};

function assertAllMovementsBalanced() {
  const movs = accountingEngine.getMovimientos({ incluirAnulados: true });
  assert(movs.length > 0, 'Debe existir al menos un movimiento para validar cuadre');
  for (const m of movs) {
    const partidas = accountingEngine.getPartidasAmigables(m);
    assert(partidas.length >= 2, `Movimiento ${m.numero} (${m.concepto}) debe tener al menos 2 partidas`);
    const check = validatePartidasCuadre(partidas);
    assert.strictEqual(
      check.ok,
      true,
      `Movimiento ${m.numero} (${m.concepto}) no cuadra internamente: Debe=${check.totalDebe}, Haber=${check.totalHaber}`
    );
  }
}

function runLegacyCompatibilityTests() {
  console.log('=== 1. Pruebas de Compatibilidad (Motor Simplificado · Sin Catálogo de Cuentas) ===');
  accountingEngine.clearAllData();
  (globalThis as any).localStorage.clear();

  // 1. Verificar ausencia total de catálogo de cuentas
  assert.strictEqual(accountingEngine.hasCatalogoCuentas(), false, 'No debe existir catálogo de cuentas');
  assert.strictEqual(accountingEngine.getCuentas().length, 0, 'getCuentas() debe retornar vacío');
  assert.strictEqual(accountingEngine.getRegimenFiscalActivo(), 'CUOTA_FIJA', 'Régimen siempre CUOTA_FIJA');

  // 2. Categorías por defecto y creación de categoría personalizada
  const cats = accountingEngine.getCategorias();
  assert(cats.length >= 10, 'Debe contar con categorías financieras predeterminadas');
  const savedCat = accountingEngine.saveCategoria({
    nombre: 'Empaques y Bolsas',
    tipo: 'EGRESO',
    descripcion: 'Material de empaque para entregas',
  });
  assert(savedCat.ok && savedCat.categoria && savedCat.categoria.nombre === 'Empaques y Bolsas', 'Debe crear categoría personalizada');

  // 3. Registro automático de factura de venta Cuota Fija (sin IVA)
  const ventaRef = accountingEngine.autoAccountInvoice({
    id: 'inv-cf-1',
    number: 'REC-0001',
    date: '2026-04-10',
    subtotal: 2500,
    taxTotal: 0,
    total: 2500,
    paymentMethod: 'Efectivo',
    paymentTerm: 'Contado',
    status: 'completada',
    client: { id: 'c1', name: 'Cliente Mostrador', ruc: 'CF', phone: '', email: '', address: '' },
    items: [],
  });
  assert(ventaRef && ventaRef.id, 'Debe registrar ingreso por venta');
  const movVenta = accountingEngine.getMovimientos().find((m) => m.id === ventaRef.id);
  assert(movVenta && movVenta.tipo === 'INGRESO' && movVenta.monto === 2500, 'Movimiento de venta debe ser INGRESO de 2500');

  // 4. Registro automático de compra (absorbiendo 100% del total en costo)
  accountingEngine.registrarMovimientoManual({
    fecha: '2026-04-01',
    tipo: 'INGRESO',
    categoriaId: 'cat_ing_aportes',
    concepto: 'Aporte inicial en banco para operaciones',
    monto: 10000,
    medioPago: 'BANCO',
  });
  const compraRef = accountingEngine.autoAccountPurchase({
    id: 'pur-cf-1',
    number: 'COM-0001',
    date: '2026-04-11',
    subtotal: 1000,
    taxTotal: 150,
    total: 1150,
    paymentMethod: 'Transferencia',
    paymentStatus: 'pagado',
    supplier: { id: 's1', name: 'Distribuidora Central', ruc: 'J031000', phone: '', email: '', address: '' },
    items: [],
  });
  assert(compraRef && compraRef.id, 'Debe registrar egreso por compra');
  const movCompra = accountingEngine.getMovimientos().find((m) => m.id === compraRef.id);
  assert(movCompra && movCompra.tipo === 'EGRESO' && movCompra.monto === 1150, 'Debe absorber 100% total incluyendo IVA de compra');

  // 5. Registro de gasto operativo y pago de impuesto Cuota Fija
  const gastoRef = accountingEngine.autoAccountGasto({
    id: 'gas-cf-1',
    codigo: 'GAS-001',
    concepto: 'Energía eléctrica tienda',
    fecha: '2026-04-12',
    categoria: 'Servicios Básicos',
    monto: 450,
    total: 450,
    metodoPago: 'EFECTIVO',
    estado: 'PAGADO',
  });
  assert(gastoRef && gastoRef.id, 'Debe registrar gasto operativo');

  const pagoImpRes = accountingEngine.autoAccountPagoImpuestosCuotaFija({
    periodo: '2026-04',
    fecha: '2026-04-15',
    cuotaDgiPagadaEfectivo: 300,
    imiPagadoEfectivo: 25,
    medioPago: 'BANCO',
    referencia: 'DGI-0426',
  });
  assert(pagoImpRes.ok && pagoImpRes.movimientos.length === 2, 'Debe registrar pagos separados DGI y Alcaldía');

  // 6. Reporte de Resultado del Período (compatibilidad)
  const res = accountingEngine.getResultadoPeriodo({
    startDate: '2026-04-01',
    endDate: '2026-04-30',
  });
  assert.strictEqual(res.totalIngresos, 2500, 'Total ingresos debe ser 2500');
  assert.strictEqual(res.costoMercaderiaVendida, 1150, 'Costo/compras del período debe ser 1150');
  assert.strictEqual(res.totalEgresosOperativos, 775, 'Egresos operativos deben ser 450 + 300 + 25 = 775');
  assert.strictEqual(res.utilidadNeta, 575, 'Utilidad neta debe ser 2500 - 1150 - 775 = 575');

  // 7. Cierre y bloqueo de período mensual
  accountingEngine.cerrarPeriodo('2026-04', 'ADMIN', 'ADMINISTRADOR', 'Cierre de prueba');
  assert.strictEqual(accountingEngine.isPeriodoAbierto('2026-04-20'), false, 'Período cerrado debe bloquear nuevos registros');
  const blockedRes = accountingEngine.registrarMovimientoManual({
    fecha: '2026-04-20',
    tipo: 'EGRESO',
    categoriaId: savedCat.categoria!.id,
    concepto: 'Intento en mes cerrado',
    monto: 100,
    medioPago: 'CAJA',
  });
  assert.strictEqual(blockedRes.ok, false, 'Debe rechazar movimiento manual en período cerrado');

  accountingEngine.abrirPeriodo('2026-04', 'ADMIN', 'ADMINISTRADOR', 'Reapertura prueba');
  assert.strictEqual(accountingEngine.isPeriodoAbierto('2026-04-20'), true, 'Debe reabrir período');

  // 8. Anulación de movimiento
  const anulado = accountingEngine.anularMovimiento(gastoRef.id, 'Duplicado', 'ADMIN');
  assert.strictEqual(anulado.ok, true, 'Anulación debe completarse con éxito');
  const resPostAnul = accountingEngine.getResultadoPeriodo({
    startDate: '2026-04-01',
    endDate: '2026-04-30',
  });
  assert.strictEqual(resPostAnul.utilidadNeta, 1025, 'Utilidad debe actualizarse tras anular egreso de 450');

  assertAllMovementsBalanced();
}

function runInvisibleAccountingTests() {
  console.log('=== 2. Pruebas Contabilidad Invisible (Rubros Fijos + 6 Submódulos · Cuota Fija Nicaragua) ===');
  accountingEngine.clearAllData();
  (globalThis as any).localStorage.clear();

  const periodo = '2026-05';

  // 1. Aporte inicial del dueño (+CAJA / +CAPITAL_APORTADO)
  const aporteCaja = accountingEngine.registrarMovimientoCapital({
    subtipo: 'APORTE_DUENO',
    fecha: '2026-05-01',
    monto: 15000,
    medioPago: 'CAJA',
    concepto: 'Aporte inicial de capital en efectivo',
    usuario: 'Dueño',
  });
  assert.strictEqual(aporteCaja.ok, true, 'Debe registrar aporte inicial en Caja');
  assert(aporteCaja.movimiento?.partidas?.some((p) => p.rubro === 'CAPITAL_APORTADO'), 'Debe impactar CAPITAL_APORTADO');

  // 2. Préstamo recibido en Banco (+BANCO / +PRESTAMOS_POR_PAGAR — NO es venta)
  const prestamo = accountingEngine.registrarMovimientoCapital({
    subtipo: 'PRESTAMO_RECIBIDO',
    fecha: '2026-05-02',
    monto: 20000,
    medioPago: 'BANCO',
    concepto: 'Préstamo capital de trabajo',
    terceroNombre: 'Banco Lafise',
    usuario: 'Dueño',
  });
  assert.strictEqual(prestamo.ok, true, 'Debe registrar préstamo recibido');
  assert(prestamo.movimiento?.partidas?.some((p) => p.rubro === 'PRESTAMOS_POR_PAGAR'), 'Debe impactar PRESTAMOS_POR_PAGAR');

  // 3. Traslado interno Caja -> Banco (neutro en flujo operativo)
  const traslado = accountingEngine.autoAccountBankMovement({
    id: 'trf-1',
    fecha: '2026-05-03',
    tipo: 'TRANSFERENCIA',
    monto: 5000,
    concepto: 'Depósito de efectivo de caja a banco',
    referencia: 'DEP-500',
    cuentaBancariaId: 'bco-1',
    bancoNombre: 'Lafise NIO',
    origenDineroTipo: 'CAJA',
    destinoDineroTipo: 'BANCO',
  });
  assert(traslado && traslado.id, 'Debe registrar traslado interno Caja -> Banco');
  const movTraslado = accountingEngine.getMovimientos().find((m) => m.id === traslado.id);
  assert.strictEqual(movTraslado?.esTrasladoInterno, true, 'Traslado interno debe marcarse esTrasladoInterno=true');

  // 4. Compra de mercadería al contado (+INVENTARIO, -BANCO — NO reduce ganancia neta todavía)
  const compraContado: Purchase = {
    id: 'pur-inv-1',
    number: 'COM-100',
    date: '2026-05-04',
    subtotal: 8000,
    taxTotal: 1200,
    total: 9200,
    paymentMethod: 'Transferencia',
    paymentStatus: 'pagado',
    supplier: { id: 'sup-1', name: 'Mayorista Norte', ruc: 'J031', phone: '', email: '', address: '' },
    items: [],
  };
  const compraRef = accountingEngine.autoAccountPurchase(compraContado);
  assert(compraRef && compraRef.id, 'Debe registrar compra de mercadería');

  // 5. Venta de contado con costo de venta y retención (sin IVA en Cuota Fija)
  const invContado: Invoice = {
    id: 'inv-v-1',
    number: 'FAC-101',
    date: '2026-05-05',
    subtotal: 12000,
    taxTotal: 0,
    total: 12000,
    costoTotalVenta: 6000,
    retencion1Monto: 240, // 2% IR retenido por cliente
    retencion2Monto: 120, // 1% IMI retenido
    paymentMethod: 'Efectivo',
    paymentTerm: 'Contado',
    status: 'completada',
    client: { id: 'cli-1', name: 'Empresa ABC', ruc: 'J001', phone: '', email: '', address: '' },
    items: [],
  };
  const venta1 = accountingEngine.autoAccountInvoice(invContado);
  assert(venta1 && venta1.id, 'Debe registrar venta de contado');
  const movVenta1 = accountingEngine.getMovimientos().find((m) => m.id === venta1.id)!;
  assert(movVenta1.partidas?.some((p) => p.rubro === 'COSTO_VENTA' && p.monto === 6000), 'Venta debe registrar COSTO_VENTA');
  assert(movVenta1.partidas?.some((p) => p.rubro === 'INVENTARIO' && p.monto === 6000), 'Venta debe rebajar INVENTARIO');
  assert(movVenta1.partidas?.some((p) => p.rubro === 'RETENCIONES_A_FAVOR' && p.monto === 360), 'Venta debe registrar RETENCIONES_A_FAVOR');

  // 6. Venta al crédito + Cobro CxC con retención (Cobro NO debe volver a sumar a Ventas)
  const invCredito: Invoice = {
    id: 'inv-v-2',
    number: 'FAC-102',
    date: '2026-05-06',
    subtotal: 5000,
    taxTotal: 0,
    total: 5000,
    costoTotalVenta: 2500,
    paymentMethod: 'Crédito',
    paymentTerm: 'Crédito',
    paymentStatus: 'pendiente',
    status: 'completada',
    client: { id: 'cli-2', name: 'Ferretería Sur', ruc: 'J002', phone: '', email: '', address: '' },
    items: [],
    payments: [
      {
        id: 'pay-cxc-1',
        date: '2026-05-10',
        amount: 3000,
        paymentMethod: 'Transferencia',
        reference: 'TRF-900',
        retencion1Monto: 60,
        retencion2Monto: 30,
      },
    ],
  };
  const cobroCxC = accountingEngine.autoAccountReceivablePayment(invCredito, invCredito.payments![0]);
  assert(cobroCxC && cobroCxC.id, 'Debe registrar cobro de CxC');
  const movCobro = accountingEngine.getMovimientos().find((m) => m.id === cobroCxC.id)!;
  assert(movCobro.partidas?.some((p) => p.rubro === 'RETENCIONES_A_FAVOR' && p.monto === 90), 'Cobro CxC debe registrar retenciones a favor');

  // 7. Gasto operativo por categoría simple
  accountingEngine.autoAccountGasto({
    id: 'gas-inv-1',
    codigo: 'GAS-101',
    concepto: 'Alquiler del local mes Mayo',
    fecha: '2026-05-08',
    categoria: 'Alquiler',
    monto: 2000,
    total: 2000,
    metodoPago: 'BANCO',
    estado: 'PAGADO',
  });

  // 8. Planilla: primero aprobación (+GASTOS_PLANILLA, +PLANILLA_POR_PAGAR), luego pago (-BANCO, -PLANILLA_POR_PAGAR)
  const planillaMayo: Planilla = {
    id: 'pla-2026-05',
    periodo: '2026-05',
    tipoPeriodo: 'Mensual',
    fechaProceso: '2026-05-15',
    estado: 'APROBADA',
    totalRemuneraciones: 3000,
    totalInssLaboral: 210,
    totalRetencionIR: 0,
    totalOtrasDeducciones: 0,
    totalDeducciones: 210,
    totalAportes: 705,
    netoPagar: 2790,
    totalInssPatronal: 645,
    totalInatec: 60,
    detalles: [],
    origenFondos: 'BANCO',
  };
  const aprobRef = accountingEngine.autoAccountPayrollApproval(planillaMayo);
  assert(aprobRef && aprobRef.id, 'Debe registrar aprobación de planilla');

  // Antes de pagar la planilla, el Balance debe reflejar planillaPendiente = 3705 (2790 + 210 + 645 + 60)
  const balAntesPagoPlanilla = accountingEngine.getBalanceNegocio({
    fechaCorte: '2026-05-15',
    invoices: [invContado, invCredito],
    purchases: [compraContado],
    products: [{ id: 'p1', cost: 100, stock: 50 }], // Inventario = 5,000
  });
  assert.strictEqual(balAntesPagoPlanilla.planillaPendiente, 3705, 'Planilla aprobada sin pagar debe aparecer en Lo que debo');

  // Ahora pagamos la planilla (NO debe duplicar el gasto en Estado de Resultados)
  planillaMayo.estado = 'PAGADA';
  const pagoPlaRef = accountingEngine.autoAccountPayroll(planillaMayo, { skipBalanceCheck: true });
  assert(pagoPlaRef && pagoPlaRef.id, 'Debe registrar pago efectivo de planilla');

  // 9. Merma de inventario
  const mermaRef = accountingEngine.autoAccountInventoryAdjustment({
    id: 'aju-1',
    fecha: '2026-05-16',
    productName: 'Cemento Gris',
    type: 'salida',
    totalCost: 300,
    reason: 'Bolsas rotas por humedad',
  });
  assert(mermaRef && mermaRef.id, 'Debe registrar merma de inventario');

  // 10. Retiro del dueño (NO infla gastos operativos)
  const retiro = accountingEngine.registrarMovimientoCapital({
    subtipo: 'RETIRO_DUENO',
    fecha: '2026-05-18',
    monto: 1500,
    medioPago: 'CAJA',
    concepto: 'Retiro personal del propietario',
    usuario: 'Dueño',
  });
  assert.strictEqual(retiro.ok, true, 'Debe registrar retiro del dueño');

  // 11. Pago de cuota de préstamo: C$ 1,000 capital + C$ 250 intereses
  const pagoPrestamo = accountingEngine.registrarMovimientoCapital({
    subtipo: 'PAGO_PRESTAMO',
    fecha: '2026-05-20',
    monto: 1250,
    montoCapital: 1000,
    montoInteres: 250,
    medioPago: 'BANCO',
    concepto: 'Cuota #1 Banco Lafise',
    terceroNombre: 'Banco Lafise',
    usuario: 'Dueño',
  });
  assert.strictEqual(pagoPrestamo.ok, true, 'Debe registrar pago de cuota de préstamo');

  // 12. Pago de Cuota Fija DGI
  const cuotaFija = accountingEngine.registrarMovimientoCapital({
    subtipo: 'PAGO_CUOTA_FIJA',
    fecha: '2026-05-25',
    monto: 500,
    medioPago: 'BANCO',
    periodoFiscal: '2026-05',
    referencia: 'DGI-0526',
    usuario: 'Dueño',
  });
  assert.strictEqual(cuotaFija.ok, true, 'Debe registrar pago de Cuota Fija DGI');

  // Verificar que ABSOLUTAMENTE TODOS los movimientos cuadran en partida doble
  assertAllMovementsBalanced();

  // === VERIFICACIÓN PESTAÑA 1: "¿Cuánto gané?" (Estado de Resultados) ===
  const er = accountingEngine.getEstadoResultadosNegocio({
    startDate: '2026-05-01',
    endDate: '2026-05-31',
    invoices: [invContado, invCredito],
  });
  // Ventas: 12,000 (contado) + 5,000 (crédito) = 17,000 (cobro CxC y préstamo NO inflan ventas)
  assert.strictEqual(er.ventasTotales, 17000, 'Ventas totales deben ser 17,000 (sin duplicar cobros CxC ni préstamos)');
  // Costo de venta: 6,000 + 2,500 = 8,500 (la compra de 9,200 va a inventario, NO a costo hasta venderse)
  assert.strictEqual(er.costoMercaderiaVendida, 8500, 'Costo de mercadería vendida debe ser 8,500');
  assert.strictEqual(er.gananciaBruta, 8500, 'Ganancia bruta debe ser 8,500');
  // Gastos: Alquiler (2,000) + Planilla (3,705 UNA sola vez) + Cuota Fija (500) + Interés préstamo (250) + Merma (300) = 6,755
  // Retiro del dueño (1,500) y abono capital préstamo (1,000) NO son gastos.
  assert.strictEqual(er.gastosOperativos, 2000, 'Gastos operativos deben ser 2,000');
  assert.strictEqual(er.gastosPlanilla, 3705, 'Planilla no debe duplicarse al aprobar y luego pagar');
  assert.strictEqual(er.gastosImpuestos, 500, 'Cuota Fija DGI debe ser 500');
  assert.strictEqual(er.interesesYOtrosGastos, 250, 'Solo intereses del préstamo (250) van a gastos');
  assert.strictEqual(er.ajustesInventario, 300, 'Merma de inventario debe ser 300');
  assert.strictEqual(er.totalGastosNegocio, 6755, 'Total gastos del negocio debe ser 6,755');
  assert.strictEqual(er.gananciaNetaReal, 1745, 'Ganancia neta real debe ser 8,500 - 6,755 = 1,745');

  // === VERIFICACIÓN PESTAÑA 2: "¿Qué tengo y qué debo?" (Balance General) ===
  const bal = accountingEngine.getBalanceNegocio({
    fechaCorte: '2026-05-31',
    invoices: [invContado, invCredito],
    purchases: [compraContado],
    products: [{ id: 'p1', cost: 100, stock: 50 }], // Inventario = 5,000
  });
  assert.strictEqual(bal.cuadra, true, 'El Balance General debe cuadrar exactamente');
  assert.strictEqual(bal.valorInventario, 5000, 'Valor de inventario debe ser 5,000');
  assert.strictEqual(bal.cuentasPorCobrar, 2000, 'CxC pendiente debe ser 5,000 - 3,000 = 2,000');
  assert.strictEqual(bal.retencionesAFavor, 450, 'Retenciones a favor deben ser 360 + 90 = 450');
  assert.strictEqual(bal.planillaPendiente, 0, 'Planilla pagada debe dejar planillaPendiente en 0');
  assert.strictEqual(bal.prestamosPorPagar, 19000, 'Préstamos por pagar debe ser 20,000 - 1,000 = 19,000');
  assert.strictEqual(bal.capitalAportado, 15000, 'Capital aportado debe ser 15,000');
  assert.strictEqual(bal.retirosDueno, 1500, 'Retiros del dueño debe ser 1,500');
  assert.strictEqual(
    Math.abs(bal.valorRealNegocio - (bal.totalLoQueTengo - bal.totalLoQueDebo)) <= 0.01,
    true,
    'Valor real del negocio = Lo que tengo - Lo que debo'
  );
  assert.strictEqual(
    Math.abs(bal.capitalAportado + bal.gananciaAcumulada - bal.retirosDueno - bal.valorRealNegocio) <= 0.01,
    true,
    'Patrimonio debe cuadrar con Capital + Ganancia Acumulada - Retiros'
  );

  // === VERIFICACIÓN PESTAÑA 3: "Flujo de dinero" ===
  const flujo = accountingEngine.getFlujoDineroNegocio({
    startDate: '2026-05-01',
    endDate: '2026-05-31',
    invoices: [invContado, invCredito],
  });
  assert.strictEqual(flujo.trasladosInternosExcluidos, 1, 'Debe excluir el traslado interno Caja -> Banco');
  assert.strictEqual(flujo.montoTrasladosInternos, 5000, 'Debe reportar monto excluido de 5,000');
  // Entradas reales: Aporte (15,000) + Préstamo (20,000) + Venta contado neta (11,640) + Cobro CxC neto (2,910) = 49,550
  assert.strictEqual(flujo.entradas.aportesYPrestamos, 35000, 'Aportes y préstamos deben ser 35,000');
  assert.strictEqual(flujo.entradas.ventasContado, 11640, 'Venta contado neta de retenciones debe ser 11,640');
  assert.strictEqual(flujo.entradas.cobrosCxC, 2910, 'Cobro CxC neto de retenciones debe ser 2,910');
  // Salidas reales: Compra (9,200) + Alquiler (2,000) + Planilla (3,705) + Retiro (1,500) + Cuota préstamo (1,250) + Cuota Fija (500)
  assert.strictEqual(flujo.salidas.comprasContado, 9200, 'Compras contado deben ser 9,200');
  assert.strictEqual(flujo.salidas.gastosPagados, 2000, 'Gastos pagados deben ser 2,000');
  assert.strictEqual(flujo.salidas.planillaPagada, 3705, 'Planilla pagada debe ser 3,705');
  assert.strictEqual(flujo.salidas.retirosYCuotasPrestamo, 2750, 'Retiros y cuotas de préstamo deben ser 2,750');
  assert.strictEqual(flujo.salidas.impuestosPagados, 500, 'Impuestos pagados deben ser 500');

  // === VERIFICACIÓN PESTAÑA 6: Checklist, Cierre con Snapshot, Bloqueo y Topes Cuota Fija ===
  const checklist = accountingEngine.getChecklistCierreMes({
    periodo,
    invoices: [invContado, invCredito],
    purchases: [compraContado],
  });
  assert.strictEqual(checklist.find((c) => c.id === 'cuadre_interno')?.estado, 'OK', 'Checklist cuadre interno debe estar OK');
  assert.strictEqual(checklist.find((c) => c.id === 'cuota_fija_dgi')?.estado, 'OK', 'Checklist Cuota Fija DGI debe estar OK');

  // Topes legales Cuota Fija Nicaragua: SEGURO, ALERTA (>=80%), EXCEDIDO (>100%)
  const cfSeguro = accountingEngine.getResumenCuotaFija({
    periodo,
    invoices: [invContado, invCredito],
    products: [{ id: 'p1', cost: 100, stock: 50 }],
  });
  assert.strictEqual(cfSeguro.limiteVentasMensuales, CUOTA_FIJA_LIMITS.ventasMensualesMax);
  assert.strictEqual(cfSeguro.limiteInventario, CUOTA_FIJA_LIMITS.inventarioMax);
  assert.strictEqual(cfSeguro.estadoVentas, 'SEGURO');
  assert.strictEqual(cfSeguro.estadoInventario, 'SEGURO');

  const cfAlerta = accountingEngine.getResumenCuotaFija({
    periodo,
    invoices: [{ ...invContado, total: 85000 }],
    products: [{ id: 'p1', cost: 1000, stock: 420 }], // 420,000 (84%)
  });
  assert.strictEqual(cfAlerta.estadoVentas, 'ALERTA', '85% de C$ 100,000 debe activar ALERTA');
  assert.strictEqual(cfAlerta.estadoInventario, 'ALERTA', '84% de C$ 500,000 debe activar ALERTA');

  const cfExcedido = accountingEngine.getResumenCuotaFija({
    periodo,
    invoices: [{ ...invContado, total: 105000 }],
    products: [{ id: 'p1', cost: 1000, stock: 550 }], // 550,000
  });
  assert.strictEqual(cfExcedido.estadoVentas, 'EXCEDIDO', '> C$ 100,000 debe marcar EXCEDIDO');
  assert.strictEqual(cfExcedido.estadoInventario, 'EXCEDIDO', '> C$ 500,000 debe marcar EXCEDIDO');

  // Cierre de período guarda snapshot y bloquea altas y anulaciones
  const cierre = accountingEngine.cerrarPeriodo(periodo, 'Admin Principal', 'ADMINISTRADOR', 'Cierre oficial mayo');
  assert.strictEqual(cierre.ok, true, 'Cierre de período debe retornar ok=true');
  assert(cierre.snapshot, 'Cierre debe guardar snapshotCierre');
  const periodoCerrado = accountingEngine.getPeriodos().find((p) => p.periodo === periodo);
  assert.strictEqual(periodoCerrado?.estado, 'CERRADO');
  assert(periodoCerrado?.snapshotCierre, 'Período guardado debe incluir snapshotCierre');

  const capEnCerrado = accountingEngine.registrarMovimientoCapital({
    subtipo: 'APORTE_DUENO',
    fecha: '2026-05-29',
    monto: 500,
    medioPago: 'CAJA',
  });
  assert.strictEqual(capEnCerrado.ok, false, 'No debe permitir movimientos de capital en mes cerrado');

  const anulEnCerrado = accountingEngine.anularMovimiento(retiro.movimiento!.id, 'Intento en mes cerrado', 'Admin');
  assert.strictEqual(anulEnCerrado.ok, false, 'No debe permitir anular movimientos en mes cerrado');

  // Reapertura por administrador registra auditoría y rehabilita anulación segura (sin borrar)
  const reapertura = accountingEngine.abrirPeriodo(periodo, 'Admin Principal', 'ADMINISTRADOR', 'Corrección de recibo');
  assert.strictEqual(reapertura.ok, true);
  const periodoReabierto = accountingEngine.getPeriodos().find((p) => p.periodo === periodo);
  assert.strictEqual(periodoReabierto?.estado, 'ABIERTO');
  assert.strictEqual(periodoReabierto?.reabiertoPor, 'Admin Principal');
  assert.strictEqual(periodoReabierto?.motivoReapertura, 'Corrección de recibo');

  const anulOk = accountingEngine.anularMovimiento(retiro.movimiento!.id, 'Retiro duplicado', 'Admin Principal', {
    onlyCapitalOrManual: true,
  });
  assert.strictEqual(anulOk.ok, true, 'Debe permitir anular movimiento de capital en mes abierto');
  const movAnulado = accountingEngine.getMovimientos({ incluirAnulados: true }).find((m) => m.id === retiro.movimiento!.id);
  assert.strictEqual(movAnulado?.estado, 'ANULADO', 'Nunca se borra el movimiento; debe quedar en estado ANULADO');

  console.log('✅ Todas las pruebas de Contabilidad Invisible (Rubros Fijos + 6 Submódulos) pasaron.');
}

runLegacyCompatibilityTests();
runInvisibleAccountingTests();
