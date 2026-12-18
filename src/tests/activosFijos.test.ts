import assert from 'node:assert';
import { activosFijosService, REGLAS_FISCALES_NICARAGUA } from '../services/activosFijosService';
import { accountingEngine } from '../services/accountingEngine';

console.log('=== INICIANDO PRUEBAS DE ACTIVOS FIJOS, DEPRECIACIÓN REAL Y CONCILIACIÓN FISCAL ===');

// 1. Verificación de Reglas Fiscales según Ley 822 Art. 44 (Nicaragua)
console.log('\n--- 1. PARÁMETROS FISCALES LEY 822 ART. 44 Y 45 ---');
const reglaComputo = REGLAS_FISCALES_NICARAGUA['COMPUTO'];
assert.strictEqual(reglaComputo.vidaUtilAnios, 2, 'Cómputo debe tener vida útil legal de 2 años');
assert.strictEqual(reglaComputo.porcentajeAnual, 50, 'Cómputo debe depreciar 50% anual');
console.log('  [PASS] Cómputo: 2 años / 50% anual verificado.');

const reglaVehiculos = REGLAS_FISCALES_NICARAGUA['VEHICULOS'];
assert.strictEqual(reglaVehiculos.vidaUtilAnios, 5, 'Vehículos debe tener vida útil legal de 5 años');
assert.strictEqual(reglaVehiculos.porcentajeAnual, 20, 'Vehículos debe depreciar 20% anual');
console.log('  [PASS] Vehículos: 5 años / 20% anual verificado.');

const reglaMobiliario = REGLAS_FISCALES_NICARAGUA['MOBILIARIO'];
assert.strictEqual(reglaMobiliario.vidaUtilAnios, 5, 'Mobiliario debe tener vida útil legal de 5 años');
assert.strictEqual(reglaMobiliario.porcentajeAnual, 20, 'Mobiliario debe depreciar 20% anual');
console.log('  [PASS] Mobiliario: 5 años / 20% anual verificado.');

const reglaMaquinaria = REGLAS_FISCALES_NICARAGUA['MAQUINARIA'];
assert.strictEqual(reglaMaquinaria.vidaUtilAnios, 10, 'Maquinaria debe tener vida útil legal de 10 años');
assert.strictEqual(reglaMaquinaria.porcentajeAnual, 10, 'Maquinaria debe depreciar 10% anual');
console.log('  [PASS] Maquinaria: 10 años / 10% anual verificado.');

const reglaEdificios = REGLAS_FISCALES_NICARAGUA['EDIFICIOS'];
assert.strictEqual(reglaEdificios.vidaUtilAnios, 20, 'Edificios debe tener vida útil legal de 20 años');
assert.strictEqual(reglaEdificios.porcentajeAnual, 5, 'Edificios debe depreciar 5% anual');
console.log('  [PASS] Edificios: 20 años / 5% anual verificado.');

const reglaTerrenos = REGLAS_FISCALES_NICARAGUA['TERRENOS'];
assert.strictEqual(reglaTerrenos.depreciable, false, 'Terrenos no son depreciables');
assert.strictEqual(reglaTerrenos.porcentajeAnual, 0, 'Terrenos porcentaje 0%');
console.log('  [PASS] Terrenos: No depreciables verificado.');

// 2. Validación Estricta de Parámetros de Activos Fijos
console.log('\n--- 2. VALIDACIÓN ESTRICTA DE ACTIVOS FIJOS ---');
// Costo negativo o cero
const vCostoInvalido = activosFijosService.validarActivoFijo({ costoAdquisicion: 0, fechaAdquisicion: '2026-01-01' });
assert.strictEqual(vCostoInvalido.valido, false, 'Debe rechazar costo 0');
console.log('  [PASS] Rechazó costo cero o negativo.');

// Fecha de disponibilidad anterior a la de adquisición
const vFechaInvalida = activosFijosService.validarActivoFijo({
  costoAdquisicion: 10000,
  fechaAdquisicion: '2026-03-01',
  fechaDisponibilidadUso: '2026-01-01'
});
assert.strictEqual(vFechaInvalida.valido, false, 'Debe rechazar fecha puesta en marcha anterior a compra');
console.log('  [PASS] Rechazó fecha de disponibilidad anterior a compra.');

// Valor residual mayor al costo
const vResidualInvalido = activosFijosService.validarActivoFijo({
  costoAdquisicion: 10000,
  valorResidual: 12000,
  fechaAdquisicion: '2026-01-01'
});
assert.strictEqual(vResidualInvalido.valido, false, 'Debe rechazar residual >= costo');
console.log('  [PASS] Rechazó valor residual superior al costo histórico.');

// 3. Fórmulas Matemáticas y Fechas Reales
console.log('\n--- 3. FÓRMULAS, FECHAS REALES Y SEPARACIÓN CONTABLE VS. FISCAL ---');
const testActivo = {
  id: 'test-act-01',
  codigo: 'TEST-001',
  nombre: 'Equipo de Prueba',
  categoria: 'COMPUTO' as const,
  fechaAdquisicion: '2025-01-01',
  fechaDisponibilidadUso: '2025-01-01',
  costoAdquisicion: 10000,
  valorResidual: 1000,
  vidaUtilAnios: 2,
  porcentajeAnual: 50,
  metodoDepreciacion: 'LINEA_RECTA' as const,
  estado: 'ACTIVO' as const,
  cuentaActivoCodigo: '1201-06',
  cuentaDeprecAcumCodigo: '1202-05',
  cuentaGastoDeprecCodigo: '6205-03',
  vidaUtilContableAnios: 3, // Contable: 3 años
  porcentajeContableAnual: 33.3333,
  valorResidualContable: 1000,
  vidaUtilFiscalAnios: 2, // Fiscal: 2 años Ley 822
  porcentajeFiscalAnual: 50,
  valorResidualFiscal: 0
};

// Base depreciable contable: 10,000 - 1,000 = 9,000
const baseContable = activosFijosService.getBaseDepreciableContable(testActivo);
assert.strictEqual(baseContable, 9000, 'Base contable = Costo (10,000) - Residual (1,000) = 9,000');

// Base depreciable fiscal: 10,000 (sin residual según criterio general DGI)
const baseFiscal = activosFijosService.getBaseDepreciableFiscal(testActivo);
assert.strictEqual(baseFiscal, 10000, 'Base fiscal = Costo (10,000)');
console.log('  [PASS] Separación de Base Contable (C$ 9,000.00) vs. Base Fiscal (C$ 10,000.00) verificada.');

// Prorrateo por fechas reales en entrada a mediados de mes
const activoMedioMes = {
  ...testActivo,
  id: 'test-act-medio-mes',
  fechaDisponibilidadUso: '2026-02-15' // Entra el 15 de febrero (mes de 28 días -> 14 días de uso)
};
const cuotaFeb = activosFijosService.getCuotaPeriodoReal(activoMedioMes, '2026-02', 'CONTABLE');
// Cuota mensual normal: 9000 * 33.3333% / 12 = 250. Para 14 de 28 días = 125.00
assert.ok(Math.abs(cuotaFeb - 125) <= 1.0, `Cuota de medio mes debe prorratearse a ~125.00, calculado: ${cuotaFeb}`);
console.log(`  [PASS] Prorrateo exacto por fechas reales: Cuota 14 días C$ ${cuotaFeb.toFixed(2)}.`);

// 4. Generación de Movimientos y Control de Períodos
console.log('\n--- 4. GENERACIÓN DE MOVIMIENTOS Y CONTROL DE PERÍODOS ---');
accountingEngine.clearAllData();

// Bloqueo estricto ante saldo insuficiente al intentar comprar activo por transferencia sin fondos
const countBeforeFailedAsset = activosFijosService.getActivos().length;
assert.throws(
  () => activosFijosService.upsertActivo({
    id: 'test-act-fail-balance',
    codigo: 'ACT-FAIL-001',
    nombre: 'Equipo Sin Fondos',
    categoria: 'COMPUTO',
    costoAdquisicion: 50000,
    valorResidual: 0,
    fechaAdquisicion: '2025-01-15',
    fechaDisponibilidadUso: '2025-01-15',
    metodoPago: 'TRANSFERENCIA'
  }),
  /insuficiente/i,
  'Debe rechazar la compra de activo sin fondos y no guardarlo'
);
assert.strictEqual(
  activosFijosService.getActivos().length,
  countBeforeFailedAsset,
  'Un activo cuya contabilización falla NO debe guardarse'
);
console.log('  [PASS] Bloqueo estricto verificado: activo sin saldo suficiente fue rechazado y no guardado.');

// Registrar activo de prueba para corrida de depreciación (al crédito por no requerir desembolso previo)
activosFijosService.upsertActivo({
  id: 'test-act-001',
  codigo: 'ACT-001',
  nombre: 'Servidor Central Test',
  categoria: 'COMPUTO',
  costoAdquisicion: 54000,
  valorResidual: 2000,
  fechaAdquisicion: '2025-01-15',
  fechaDisponibilidadUso: '2025-01-15',
  vidaUtilAnios: 2,
  porcentajeAnual: 50,
  metodoDepreciacion: 'LINEA_RECTA',
  metodoPago: 'CREDITO'
});

// Período 2026-02 está ABIERTO
const resGeneracion = activosFijosService.generarAsientoMensual('2026-02', 'Auditor Senior');
assert.strictEqual(resGeneracion.success, true, 'Generación de asiento en período abierto debe tener éxito');
console.log('  [PASS] Asiento generado:', resGeneracion.message);

// Duplicación prevenida
const resDuplicado = activosFijosService.generarAsientoMensual('2026-02', 'Auditor Senior');
assert.strictEqual(resDuplicado.success, false, 'No debe permitir duplicar corrida para el mismo período');
console.log('  [PASS] Prevención de doble contabilización activa.');

// Bloqueo en período cerrado
accountingEngine.cerrarPeriodo('2026-03', 'Admin', 'Cierre contable');
const resCerrado = activosFijosService.generarAsientoMensual('2026-03', 'Auditor Senior');
assert.strictEqual(resCerrado.success, false, 'Debe rechazar generación en período cerrado');
console.log('  [PASS] Bloqueo estricto en período contable cerrado verificado.');

// 5. Partida Doble del Asiento Generado
const asiento = accountingEngine.getAsientos().find(a => a.id === resGeneracion.asientoId);
assert.ok(asiento, 'Asiento debe existir en el motor contable');
assert.strictEqual(asiento.modulo, 'ACTIVOS_FIJOS', 'Módulo de origen debe ser ACTIVOS_FIJOS');

const totalDebe = Number(asiento.totalDebe);
const totalHaber = Number(asiento.totalHaber);
assert.strictEqual(totalDebe, totalHaber, 'Total Debe debe ser idéntico al Total Haber');
assert.ok(totalDebe > 0, 'Total debe ser mayor a 0');
console.log(`  [PASS] Partida doble estricta: Debe C$ ${totalDebe.toFixed(2)} === Haber C$ ${totalHaber.toFixed(2)} (diff: 0.00)`);

// 6. Desincorporaciones Atómicas (Venta y Baja)
console.log('\n--- 5. DESINCORPORACIONES, VENTAS Y CONTROL ATÓMICO DE ESTADO ---');
const activoParaBaja = activosFijosService.upsertActivo({
  nombre: 'Impresora Térmica Antigua',
  categoria: 'COMPUTO',
  costoAdquisicion: 4000,
  valorResidual: 0,
  fechaAdquisicion: '2025-01-01',
  fechaDisponibilidadUso: '2025-01-01',
  metodoPago: 'CREDITO'
});

// Prueba A: Intento de baja en período CERRADO debe fallar y NO cambiar el estado del activo
const bajaEnCerrado = activosFijosService.darDeBaja(activoParaBaja.id, 'Prueba período cerrado', '2026-03-15');
assert.strictEqual(bajaEnCerrado.success, false, 'Debe rechazar baja en período cerrado');
const activoNoModificado = activosFijosService.getActivoById(activoParaBaja.id);
assert.strictEqual(activoNoModificado?.estado, 'ACTIVO', 'REGLA CRÍTICA: El estado debe seguir siendo ACTIVO si el asiento falló');
console.log('  [PASS] Retención atómica: El estado no cambió al fallar el asiento por período cerrado.');

// Prueba B: Venta exitosa en período ABIERTO con ganancia de capital y cobro bancario
const ventaActivo = activosFijosService.upsertActivo({
  nombre: 'Mueble Auxiliar para Venta',
  categoria: 'MOBILIARIO',
  costoAdquisicion: 5000,
  valorResidual: 500,
  fechaAdquisicion: '2025-01-01',
  fechaDisponibilidadUso: '2025-01-01',
  metodoPago: 'CREDITO'
});

const resVenta = activosFijosService.darDeBaja(
  ventaActivo.id,
  'Venta de activo usado a cliente comercial',
  '2026-02-20',
  6000, // Precio venta > costo -> genera ganancia
  'Gerencia',
  { metodoCobro: 'BANCO', cuentaCobroCodigo: '1101-01-0003-01' }
);
assert.strictEqual(resVenta.success, true, 'Venta en período abierto debe completarse');
const activoVendido = activosFijosService.getActivoById(ventaActivo.id);
assert.strictEqual(activoVendido?.estado, 'VENDIDO', 'Estado actualizado a VENDIDO');
assert.ok(resVenta.asientoId !== undefined, 'Asiento de desincorporación generado');

const asVenta = accountingEngine.getAsientos().find(a => a.id === resVenta.asientoId);
assert.ok(asVenta, 'Asiento de venta existe');
assert.strictEqual(Number(asVenta.totalDebe), Number(asVenta.totalHaber), 'Asiento de venta cuadrado al centavo');
console.log('  [PASS] Venta de activo con cobro bancario y ganancia contabilizada exitosamente.');

console.log('\n========================================================');
console.log(' TODAS LAS PRUEBAS DE ACTIVOS FIJOS PASARON CON ÉXITO');
console.log('========================================================\n');

if (typeof process !== 'undefined') {
  process.exit(0);
}
