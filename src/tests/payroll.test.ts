import { 
  payrollService, 
  INSS_LABORAL_TASA, 
  INSS_PATRONAL_TASA, 
  INATEC_PATRONAL_TASA, 
  PROVISION_PRESTACIONES_TASA,
  calcularIRLaboralNicaragua,
  calcularHorasExtras,
  TABLA_IR_LEY_822 
} from '../services/payrollService';
import { accountingEngine } from '../services/accountingEngine';
import { Empleado } from '../types';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FALLÓ: ${message}`);
    process.exit(1);
  }
  console.log(`  [PASS] ${message}`);
}

console.log('========================================================');
console.log('SUITE DE PRUEBAS DEL MÓDULO DE PLANILLA Y NÓMINA (NICARAGUA)');
console.log('Leyes: INSS (Ley 974/Decreto 06-2019), INATEC, Ley 822 Art. 23');
console.log('========================================================\n');

// TEST 1: Parámetros y constantes normativas
console.log('Test 1: Verificación de Tasas Legales Oficiales de Nicaragua');
assert(INSS_LABORAL_TASA === 0.07, 'INSS Laboral fijado en 7.00%');
assert(INSS_PATRONAL_TASA === 0.215, 'INSS Patronal fijado en 21.50% (PyMEs <= 50 trabajadores)');
assert(INATEC_PATRONAL_TASA === 0.02, 'INATEC Patronal fijado en 2.00%');
assert(Math.abs(PROVISION_PRESTACIONES_TASA - (1 / 12)) < 0.0001, 'Provisión mensual de prestaciones sociales fijada en 1/12 (8.333%)');

// TEST 2: Cálculo de Horas Extras según Art. 58 Código del Trabajo
console.log('\nTest 2: Horas Extras Legales (240 horas mes, recargo 100% = factor 2.0x)');
const salBase = 24000; // Salario C$ 24,000 / 240 hrs = C$ 100 por hora ordinaria
const horasExtras = 10; // 10 horas extras diurnas = 10 * 100 * 2 = C$ 2,000
const pagoHE = calcularHorasExtras(salBase, horasExtras);
assert(pagoHE === 2000, `Horas extras calculadas exactamente: C$ ${pagoHE} para 10 hrs a C$ 100/hr doble`);

// TEST 3: Retención progresiva IR salarial Ley 822 Art. 23
console.log('\nTest 3: Retención Progresiva IR Salarial Ley 822 Art. 23');

// 3.1: Empleado con salario bajo exento (ej. C$ 8,000 mensual)
// Bruto 8000, INSS 7% = 560, Base mensual = 7440, Base anual = 89,280 <= 100,000 -> Exento
const irExento = calcularIRLaboralNicaragua(8000, 560, 'Mensual');
assert(irExento.irPeriodo === 0, 'Salario anual gravable <= C$ 100,000 está 100% EXENTO de IR (IR = C$ 0.00)');

// 3.2: Empleado en Tramo 2 (100k - 200k anual)
// Salario C$ 15,000 mensual, INSS 7% = C$ 1,050, Base mensual = C$ 13,950
// Base anual = 13,950 * 12 = C$ 167,400
// Exceso = 167,400 - 100,000 = 67,400. 15% de 67,400 = C$ 10,110 anual.
// Mensual = 10,110 / 12 = C$ 842.50
const irTramo2 = calcularIRLaboralNicaragua(15000, 1050, 'Mensual');
assert(irTramo2.irPeriodo === 842.5, `Tramo 2 calculado exactamente: C$ ${irTramo2.irPeriodo} mensual`);

// 3.3: Quincenal para el mismo empleado (debe ser la mitad: 842.50 / 2 = 421.25)
const irQuincenal = calcularIRLaboralNicaragua(15000, 1050, 'Quincenal');
assert(irQuincenal.irPeriodo === 421.25, `Retención IR quincenal exactamente C$ ${irQuincenal.irPeriodo}`);

// 3.4: Empleado en Tramo 3 (200k - 350k anual)
// Salario C$ 25,000 mensual, INSS 7% = C$ 1,750, Base mensual = C$ 23,250
// Base anual = 23,250 * 12 = C$ 279,000
// Impuesto base = 15,000 + 20% sobre (279,000 - 200,000 = 79,000) = 15,000 + 15,800 = 30,800 anual.
// Mensual = 30,800 / 12 = C$ 2,566.67
const irTramo3 = calcularIRLaboralNicaragua(25000, 1750, 'Mensual');
assert(irTramo3.irPeriodo === 2566.67, `Tramo 3 calculado exactamente: C$ ${irTramo3.irPeriodo} mensual`);

// TEST 4: Generación integral de Planilla de Nómina
console.log('\nTest 4: Cálculo completo de Nómina con Empleados Reales');
const testEmployees: Empleado[] = [
  {
    id: 'emp_1',
    dni: '001-150890-0012K',
    nombres: 'María Alejandra',
    apellidos: 'López Ramos',
    cargo: 'Contador General',
    departamento: 'Administración y Finanzas',
    salarioBase: 28500,
    estado: 'Activo',
    fechaIngreso: '2023-01-15',
  },
  {
    id: 'emp_2',
    dni: '001-220492-0045A',
    nombres: 'José Fernando',
    apellidos: 'Torres Benavides',
    cargo: 'Ejecutivo de Ventas',
    departamento: 'Ventas y Comercial',
    salarioBase: 15000,
    estado: 'Activo',
    fechaIngreso: '2023-06-01',
  }
];

const asistenciasMock = [
  { empleadoId: 'emp_2', horasExtras: 10 } // 10 horas extras para emp_2
];

const plaPeriodo = '2026-07';
// Asegurar que el período contable esté abierto para la prueba
accountingEngine.abrirPeriodo(plaPeriodo, 'ADMINISTRADOR', 'ADMINISTRADOR', 'Habilitación para prueba de nómina');

const planillaCalculada = payrollService.calcularPlanilla(
  testEmployees,
  plaPeriodo,
  'MENSUAL',
  asistenciasMock
);

assert(planillaCalculada.detalles !== undefined && planillaCalculada.detalles.length === 2, 'Planilla contiene 2 colaboradores');

// Validar emp_2 con horas extras:
// Salario base 15000, HE = 10 * (15000/240) * 2 = 1250.
// Total devengado = 15000 + 1250 = 16250.
// INSS Laboral 7% = 16250 * 0.07 = 1137.50.
const detEmp2 = planillaCalculada.detalles?.find(d => d.empleadoId === 'emp_2');
assert(detEmp2 !== undefined, 'Detalle de emp_2 presente');
assert(Number(detEmp2!.montoHorasExtras) === 1250, `Horas extras de emp_2 C$ ${detEmp2!.montoHorasExtras}`);
assert(Number(detEmp2!.totalDevengado) === 16250, `Total devengado emp_2 C$ ${detEmp2!.totalDevengado}`);
assert(Number(detEmp2!.inssLaboral) === 1137.5, `INSS laboral emp_2 C$ ${detEmp2!.inssLaboral}`);

// Neto emp_2 = TotalDevengado - Deducciones
assert(Math.abs(Number(detEmp2!.neto) - (Number(detEmp2!.totalDevengado) - Number(detEmp2!.totalDeducciones))) < 0.01, 'Neto coincide exactamente con Devengado - Deducciones');

// TEST 5: Registro automático en Libro Financiero Simplificado
console.log('\nTest 5: Registro de Planilla en Libro Financiero por Categorías');
accountingEngine.registrarMovimientoManual({
  fecha: '2026-07-01',
  tipo: 'INGRESO',
  categoriaId: 'cat_ing_aportes',
  concepto: 'Fondo inicial bancario para nómina',
  monto: 200000,
  medioPago: 'BANCO',
});
const accResult = payrollService.contabilizarPlanilla(planillaCalculada);
assert(accResult.success === true, `Planilla registrada exitosamente con ref #${accResult.asientoId}`);

const movPlanilla = accountingEngine.getMovimientos().find(m => m.numero === accResult.asientoId || m.id === accResult.asientoId);
assert(movPlanilla !== undefined && movPlanilla.monto > 0, `Movimiento de planilla registrado en libro simplificado (Monto: C$ ${movPlanilla?.monto})`);

// TEST 6: Bloqueo en Período Cerrado
console.log('\nTest 6: Bloqueo de Contabilización si el Período está Cerrado');
const periodoCerrado = '2025-01';
accountingEngine.cerrarPeriodo(periodoCerrado, 'ADMINISTRADOR', 'ADMINISTRADOR', 'Cierre anual');

const planillaPeriodoCerrado = {
  ...planillaCalculada,
  id: `pli_cerrada_${Date.now()}`,
  periodo: periodoCerrado,
  fechaProceso: `${periodoCerrado}-15`
};

const accCerradoResult = payrollService.contabilizarPlanilla(planillaPeriodoCerrado);
assert(accCerradoResult.success === false, 'Contabilización rechazada en período contable cerrado');
assert(accCerradoResult.error!.includes('CERRADO'), 'Mensaje de error explícito sobre período cerrado');

// TEST 7: Liquidación Laboral según Art. 45
console.log('\nTest 7: Liquidación y Finiquito Laboral de Nicaragua');
const empLiquidacion = testEmployees[0]; // María López (Ingreso 2023-01-15, salario C$ 28,500)
const liq = payrollService.calcularLiquidacion(
  empLiquidacion,
  '2026-01-15', // Exactamente 3 años trabajados
  'Despido Injustificado',
  10, // 10 días de vacaciones pendientes
  0,
  0
);

// 3 años = 3 meses de salario de indemnización = 28,500 * 3 = 85,500
assert(liq.indemnizacion === 85500, `Indemnización de 3 años calculada en C$ ${liq.indemnizacion}`);
// 10 días de vacaciones = (28,500 / 30) * 10 = 9,500
assert(liq.vacacionesTruncas === 9500, `Vacaciones truncas de 10 días calculadas en C$ ${liq.vacacionesTruncas}`);
assert(liq.montoNeto > 0, `Total finiquito neto positivo C$ ${liq.montoNeto}`);

// TEST 8: Aguinaldo (Décimo Tercer Mes)
console.log('\nTest 8: Cálculo de Aguinaldo Anual (100% Exento de INSS e IR)');
const aguinaldos = payrollService.calcularAguinaldoAnual(testEmployees, '2026');
assert(aguinaldos.length === 2, '2 cálculos de aguinaldo generados');
const aguiEmp1 = aguinaldos.find(a => a.empleadoId === 'emp_1');
assert(aguiEmp1 !== undefined && aguiEmp1.mesesTrabajados === 12, '12 meses completos computados para empleado antiguo');
assert(aguiEmp1!.montoAguinaldo === 28500, `Aguinaldo completo equivale a 1 mes de salario (C$ ${aguiEmp1!.montoAguinaldo})`);

// TEST 9: Exportación CSV
console.log('\nTest 9: Generación de CSV Oficial');
const csv = payrollService.exportarPlanillaCSV(planillaCalculada);
assert(csv.includes('Periodo,Cedula,Empleado'), 'CSV contiene cabeceras normalizadas');
assert(csv.includes('María Alejandra López Ramos'), 'CSV contiene nombre del colaborador');

// TEST 10: Régimen sin inscripción en el INSS (sin obligaciones sociales ni tributarias)
console.log('\nTest 10: Cálculo de Planilla y Liquidación SIN inscripción en el INSS');
payrollService.saveParametros({ inscritoInss: false, calcularProvisiones: false });
const planillaSinInss = payrollService.calcularPlanilla(testEmployees, '2026-08', 'MENSUAL', []);
assert(planillaSinInss.totalInssLaboral === 0, 'INSS Laboral = C$ 0.00 cuando no está inscrito en INSS');
assert(planillaSinInss.totalRetencionIR === 0, 'Retención IR = C$ 0.00 cuando no está inscrito en INSS');
assert(planillaSinInss.totalInssPatronal === 0 && planillaSinInss.totalInatec === 0, 'Aportes patronales (INSS e INATEC) = C$ 0.00');
assert(planillaSinInss.totalProvisiones === 0, 'Provisiones = C$ 0.00 cuando se desactivan');
assert(planillaSinInss.netoPagar === planillaSinInss.totalBruto, `Neto a pagar igual al bruto devengado (C$ ${planillaSinInss.netoPagar})`);

const liqSinInss = payrollService.calcularLiquidacion(empLiquidacion, '2026-01-15', 'Despido Injustificado', 10, 5000, 0);
assert(liqSinInss.inssRetenido === 0 && liqSinInss.irRetenido === 0, 'Liquidación sin retención de INSS ni IR cuando no está inscrito en INSS');

payrollService.resetParametros();
assert(payrollService.getParametros().inscritoInss === true, 'Parámetros restaurados a valores legales (inscritoInss = true)');

// TEST 11: Tipos de planilla (Semanal, Quincenal, Mensual) y cálculo Semanal
console.log('\nTest 11: Tipos de Planilla (Semanal, Quincenal, Mensual)');
const irSemanal = calcularIRLaboralNicaragua(15000, 1050, 'Semanal');
// Mensual = 842.50 -> Semanal (divisor 48) = 842.50 / 4 = 210.625 -> r2 = 210.63
assert(irSemanal.irPeriodo === 210.63, `Retención IR semanal exacta: C$ ${irSemanal.irPeriodo}`);

// Cálculo semanal con INSS activo (emp_2 salario C$ 15,000 -> 25% = C$ 3,750; INSS 7% = C$ 262.50; IR = C$ 210.63)
const asistSemanal = [
  { empleadoId: 'emp_2', fecha: '2026-09-03', estado: 'Falta' }, // Dentro de SEMANA_1 (días 1-7) -> 1 día descontado (C$ 500)
  { empleadoId: 'emp_2', fecha: '2026-09-12', estado: 'Falta' }, // Fuera de SEMANA_1 (semana 2) -> ignorada
];
const planillaSemanal = payrollService.calcularPlanilla(testEmployees, '2026-09', 'SEMANA_1', asistSemanal);
const detSemEmp2 = planillaSemanal.detalles?.find(d => d.empleadoId === 'emp_2');
assert(detSemEmp2 !== undefined, 'Detalle semanal de emp_2 presente');
assert(Number(detSemEmp2!.salarioBase) === 3750, `Salario base semanal emp_2 (25% de 15,000) = C$ ${detSemEmp2!.salarioBase}`);
assert(Number(detSemEmp2!.inssLaboral) === 262.5, `INSS laboral semanal emp_2 = C$ ${detSemEmp2!.inssLaboral}`);
assert(Number(detSemEmp2!.impuestoRenta) === 210.63, `IR salarial semanal emp_2 = C$ ${detSemEmp2!.impuestoRenta}`);
assert(Number(detSemEmp2!.otrasDeducciones) === 500, `Descuento de ausencia filtrado solo a Semana 1 = C$ ${detSemEmp2!.otrasDeducciones}`);

// Cálculo semanal sin inscripción en el INSS
payrollService.saveParametros({
  inscritoInss: false,
  calcularProvisiones: false,
  tiposPlanillaHabilitados: { semanal: true, quincenal: false, mensual: false },
  periodicidadDefault: 'MENSUAL', // Debe ajustarse automáticamente a SEMANA_1 al deshabilitar mensual
});
const paramsSoloSemanal = payrollService.getParametros();
assert(
  paramsSoloSemanal.periodicidadDefault === 'SEMANA_1',
  `Periodicidad por defecto reajustada automáticamente a ${paramsSoloSemanal.periodicidadDefault} cuando solo Semanal está activa`
);
const planillaSemanalSinInss = payrollService.calcularPlanilla(testEmployees, '2026-09', 'SEMANA_1', []);
assert(planillaSemanalSinInss.totalInssLaboral === 0 && planillaSemanalSinInss.totalRetencionIR === 0, 'Planilla semanal sin INSS ni IR cuando no está inscrito');

// Sanitización: si intentan desactivar los 3 tipos, conserva Mensual activo
payrollService.saveParametros({
  tiposPlanillaHabilitados: { semanal: false, quincenal: false, mensual: false },
});
assert(payrollService.getParametros().tiposPlanillaHabilitados.mensual === true, 'Al menos un tipo de planilla permanece habilitado');

payrollService.resetParametros();

console.log('\n========================================================');
console.log('✅ TODAS LAS PRUEBAS DEL MÓDULO DE PLANILLA PASARON CON ÉXITO');
console.log('========================================================');

process.exit(0);
